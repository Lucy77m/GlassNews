import type { DatabaseSync } from 'node:sqlite'
import type { BriefingScheduleSlot, ScheduleRunResult } from '../../src/contracts/r21'
import type { DbRow } from './database'
import { formatLocalDateKey, generateDailyBriefing } from './briefing'
import { formatWeekKey, generateWeeklyReview } from './weekly-review'

export interface ScheduleEmailInput {
  slot: BriefingScheduleSlot
  dateKey: string
  subject: string
  text: string
  html?: string
}

export interface ScheduleEngineOptions {
  slots?: BriefingScheduleSlot[]
  settings?: unknown
  now?: Date
  generateBriefing?: (dateKey: string) => void | Promise<void>
  generateWeekly?: (weekKey: string) => void | Promise<void>
  sendEmail?: (input: ScheduleEmailInput) => Promise<{ ok: boolean; skippedReason?: string; error?: string }>
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export function normalizeScheduleSlots(raw: unknown): BriefingScheduleSlot[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: BriefingScheduleSlot[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const id = typeof rec.id === 'string' ? rec.id.trim().slice(0, 48) : ''
    const time = typeof rec.time === 'string' ? rec.time.trim() : ''
    if (!id || seen.has(id) || !TIME_RE.test(time)) continue
    seen.add(id)
    const days = Array.isArray(rec.days)
      ? Array.from(new Set(rec.days.map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort((a, b) => a - b)
      : [0, 1, 2, 3, 4, 5, 6]
    out.push({
      id,
      time,
      enabled: rec.enabled !== false,
      kind: rec.kind === 'weekly' ? 'weekly' : 'briefing',
      days: days.length > 0 ? days : [0, 1, 2, 3, 4, 5, 6],
      emailEnabled: rec.emailEnabled === true,
    })
    if (out.length >= 24) break
  }
  return out
}

export function slotsFromSettings(rawSettings: unknown): BriefingScheduleSlot[] {
  const root = rawSettings && typeof rawSettings === 'object' ? (rawSettings as Record<string, unknown>) : {}
  const briefing = root.briefing && typeof root.briefing === 'object' ? (root.briefing as Record<string, unknown>) : {}
  const explicit = normalizeScheduleSlots(briefing.scheduleSlots)
  if (explicit.length > 0) return explicit
  if (briefing.enabled === false) return []
  const scheduleTime = typeof briefing.scheduleTime === 'string' && TIME_RE.test(briefing.scheduleTime)
    ? briefing.scheduleTime
    : '08:30'
  return [
    {
      id: 'legacy-daily',
      time: scheduleTime,
      enabled: true,
      kind: 'briefing',
      days: [0, 1, 2, 3, 4, 5, 6],
      emailEnabled: false,
    },
  ]
}

export function isScheduleSlotDue(slot: BriefingScheduleSlot, now: Date): boolean {
  if (!slot.enabled) return false
  if (!slot.days.includes(now.getDay())) return false
  const current = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  return current === slot.time
}

function scheduleDedupeKey(slotId: string, dateKey: string): string {
  return `r21:schedule-run:${slotId}:${dateKey}`
}

/**
 * R21 24h 多时段出版调度：按本地时间匹配档位（`briefing` 晨报 / `weekly` 周报），
 * 以 `slotId+dateKey` 持久化去重（`schema_meta`），重复触发不会重复生成或重复发信。
 */
export async function runDueScheduleSlots(
  db: DatabaseSync,
  options: ScheduleEngineOptions = {},
): Promise<ScheduleRunResult[]> {
  const now = options.now ?? new Date()
  const dateKey = formatLocalDateKey(now)
  const slots = options.slots ? normalizeScheduleSlots(options.slots) : slotsFromSettings(options.settings)
  const results: ScheduleRunResult[] = []
  const runSlot = async (index: number): Promise<void> => {
    if (index >= slots.length) return
    const slot = slots[index]
    const base: ScheduleRunResult = { slotId: slot.id, dateKey, kind: slot.kind, ok: true, executed: false }
    if (!slot.enabled) {
      results.push({ ...base, skippedReason: 'disabled' })
      await runSlot(index + 1)
      return
    }
    if (!isScheduleSlotDue(slot, now)) {
      results.push({ ...base, skippedReason: 'not_due' })
      await runSlot(index + 1)
      return
    }
    const dedupeKey = scheduleDedupeKey(slot.id, dateKey)
    // 先原子占位去重键再执行，防止同分钟并发触发重复生成与重复发信。
    const claim = db.prepare('INSERT OR IGNORE INTO schema_meta(key, value) VALUES (?, ?)').run(dedupeKey, now.toISOString())
    if (Number((claim as { changes?: number | bigint }).changes ?? 0) === 0) {
      results.push({ ...base, skippedReason: 'duplicate' })
      await runSlot(index + 1)
      return
    }
    try {
      if (slot.kind === 'weekly') {
        const weekKey = formatWeekKey(now)
        if (options.generateWeekly) await options.generateWeekly(weekKey)
        else generateWeeklyReview(db, { weekKey, now, persist: true })
      } else if (options.generateBriefing) {
        await options.generateBriefing(dateKey)
      } else {
        generateDailyBriefing({ dateKey, now }, db)
      }
      let emailError: string | undefined
      if (slot.emailEnabled && options.sendEmail) {
        try {
          const emailResult = await options.sendEmail({
            slot,
            dateKey,
            subject: slot.kind === 'weekly' ? `本地情报周报 · ${formatWeekKey(now)}` : `每日晨报 · ${dateKey}`,
            text: slot.kind === 'weekly' ? `GlassNews 本地周报 ${formatWeekKey(now)} 已生成。` : `GlassNews 每日晨报 ${dateKey} 已生成。`,
          })
          if (!emailResult.ok) emailError = emailResult.error ?? emailResult.skippedReason ?? '邮件投递失败'
        } catch (error) {
          emailError = error instanceof Error ? error.message : String(error)
        }
      }
      results.push({ ...base, ok: true, executed: true, ...(emailError ? { error: emailError } : {}) })
    } catch (error) {
      try {
        db.prepare('DELETE FROM schema_meta WHERE key = ?').run(dedupeKey)
      } catch {
        // 回滚占位失败不覆盖原始错误
      }
      results.push({ ...base, ok: false, error: error instanceof Error ? error.message : String(error) })
    }
    await runSlot(index + 1)
  }
  await runSlot(0)
  return results
}

export function listScheduleRunKeys(db: DatabaseSync): Array<{ key: string; executedAt: string }> {
  try {
    const rows = db
      .prepare("SELECT key, value FROM schema_meta WHERE key LIKE 'r21:schedule-run:%' ORDER BY value DESC LIMIT 200")
      .all() as DbRow[]
    return rows.map((row) => ({ key: String(row.key ?? ''), executedAt: String(row.value ?? '') }))
  } catch {
    return []
  }
}
