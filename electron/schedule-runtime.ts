import { asRecord } from './desktop-settings'
import { getDatabase, type DbRow } from './backend/database'
import { runDueScheduleSlots } from './backend/schedule-engine'
import type { ScheduleRunResult } from '../src/contracts/r21'
import { sendSmtpMail } from './backend/smtp-client'
import { buildBroadsheetHtml } from './backend/broadsheet-html-exporter'
import { sanitizeSmtpSettings } from '../src/contracts/r21-settings'
import { readSmtpSecret, readStoredSettings } from './settings-service'
import { isExportDeepLinkEnabled } from './deep-link-format'

let scheduleTickInFlight = false

/**
 * R21 后台定时出版运行时：读取用户设置中的 24h 档位与 SMTP 配置，
 * 到点生成晨报/周报并按需经纯 TS SMTP 投递（静默时段、速率限制与去重全部生效）。
 */
export async function runScheduleTick(now: Date = new Date()): Promise<ScheduleRunResult[]> {
  if (scheduleTickInFlight) return []
  scheduleTickInFlight = true
  try {
    const rawSettings = readStoredSettings()
    const db = getDatabase()
    const root = asRecord(rawSettings)
    const smtp = sanitizeSmtpSettings(asRecord(root.briefing).smtp)
    const reminders = asRecord(root.reminders)
    return await runDueScheduleSlots(db, {
      settings: rawSettings,
      now,
      sendEmail: async ({ slot, dateKey, subject, text }) => {
        const password = readSmtpSecret()
        if (!smtp.enabled) return { ok: false, skippedReason: 'disabled' }
        if (!password) return { ok: false, skippedReason: 'missing_secret', error: '未配置 SMTP 密码' }
        const includeDeepLink = isExportDeepLinkEnabled(rawSettings)
        const htmlResult = buildBroadsheetHtml(
          db,
          slot.kind === 'weekly' ? { kind: 'weekly', includeDeepLink } : { kind: 'daily', dateKey, includeDeepLink },
          { now },
        )
        const lastRow = db.prepare("SELECT value FROM schema_meta WHERE key = 'r21:smtp-last-sent'").get() as DbRow | undefined
        const lastSentAt = lastRow?.value ? Date.parse(String(lastRow.value)) : 0
        const result = await sendSmtpMail(
          {
            ...smtp,
            password,
            quietHours: {
              enabled: reminders.quietHoursEnabled !== false,
              start: String(reminders.quietHoursStart ?? '22:00'),
              end: String(reminders.quietHoursEnd ?? '08:00'),
            },
            rateLimitMs: 60_000,
          },
          { subject, text, ...(htmlResult.ok && htmlResult.html ? { html: htmlResult.html } : {}) },
          { now, lastSentAt: Number.isFinite(lastSentAt) ? lastSentAt : 0 },
        )
        if (result.ok) {
          db.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('r21:smtp-last-sent', ?)").run(now.toISOString())
        }
        return result
      },
    })
  } finally {
    scheduleTickInFlight = false
  }
}
