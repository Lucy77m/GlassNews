import type { DatabaseSync } from 'node:sqlite'
import type { AlertBatchEvent, AlertItem } from '../../src/contracts/r8'
import { normalizeReadUrl } from '../../src/lib/read-state-keys'
import {
  formatLocalDateKey,
  generateDailyBriefing,
  getDailyBriefing,
} from './briefing'
import { getDatabase } from './database'

export interface AlertEvaluationSettings {
  boostKeywords: string[]
  domesticOnly?: boolean
  trackedTopicIds?: string[]
  reminders: {
    desktopNotifications: boolean
    mutedUntil: string
    boostKeywordAlerts: boolean
    watchedTopicAlerts: boolean
    githubReleaseAlerts: boolean
    dailyBriefingAlerts: boolean
    quietHoursEnabled: boolean
    quietHoursStart: string
    quietHoursEnd: string
  }
  briefing: {
    enabled: boolean
    scheduleTime: string
    maxTopics: number
    autoOfflineOnGenerate: boolean
  }
}

export interface AlertEvaluationResult {
  batch: AlertBatchEvent | null
  shouldNotifyDesktop: boolean
  generatedBriefingDateKey?: string
}

const MAX_RECENT_ALERTS = 50
const seenAlertIds = new Set<string>()
let recentAlerts: AlertItem[] = []

function parseHHMM(raw: string, fallbackMinutes: number): number {
  const match = String(raw ?? '').trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return fallbackMinutes
  const hours = Number(match[1])
  const mins = Number(match[2])
  if (!Number.isFinite(hours) || !Number.isFinite(mins) || hours < 0 || hours > 23 || mins < 0 || mins > 59) {
    return fallbackMinutes
  }
  return hours * 60 + mins
}

/**
 * Checks whether `now` falls inside the configured local quiet-hours window.
 * Supports both same-day windows (e.g. 13:00-14:00) and overnight windows (e.g. 22:00-08:00).
 */
export function isWithinQuietHours(
  now: Date,
  enabled: boolean,
  startHHMM: string,
  endHHMM: string,
): boolean {
  if (!enabled) return false
  const start = parseHHMM(startHHMM, 22 * 60)
  const end = parseHHMM(endHHMM, 8 * 60)
  if (start === end) return false
  const current = now.getHours() * 60 + now.getMinutes()
  if (start < end) {
    return current >= start && current < end
  }
  return current >= start || current < end
}

export function isAlertMuted(mutedUntil: string, now: Date = new Date()): boolean {
  if (!mutedUntil?.trim()) return false
  const ts = Date.parse(mutedUntil)
  return Number.isFinite(ts) && ts > now.getTime()
}

export function isScheduleTimeReached(scheduleTime: string, now: Date = new Date()): boolean {
  const target = parseHHMM(scheduleTime, 8 * 60)
  const current = now.getHours() * 60 + now.getMinutes()
  return current >= target
}

export function listRecentAlerts(): AlertItem[] {
  return [...recentAlerts]
}

export function dismissAlertItem(id: string): AlertItem[] {
  recentAlerts = recentAlerts.filter((item) => item.id !== id)
  return [...recentAlerts]
}

export function clearAllAlerts(): void {
  recentAlerts = []
}

export function resetAlertStateForTests(): void {
  seenAlertIds.clear()
  recentAlerts = []
}

function recordAlerts(items: AlertItem[]): void {
  if (items.length === 0) return
  const existingIds = new Set(recentAlerts.map((i) => i.id))
  const fresh = items.filter((i) => !existingIds.has(i.id))
  recentAlerts = [...fresh, ...recentAlerts].slice(0, MAX_RECENT_ALERTS)
}

function buildSummary(items: AlertItem[]): { title: string; body: string } {
  if (items.length === 1) {
    const only = items[0]!
    return {
      title: only.title,
      body: only.subtitle || '点击查看详情',
    }
  }
  const byKind = {
    'daily-briefing': 0,
    'boost-keyword': 0,
    'watched-topic': 0,
    'github-release': 0,
  }
  for (const item of items) {
    byKind[item.kind] += 1
  }
  const parts: string[] = []
  if (byKind['daily-briefing'] > 0) parts.push('今日速览已生成')
  if (byKind['boost-keyword'] > 0) parts.push(`${byKind['boost-keyword']} 条关键词命中`)
  if (byKind['watched-topic'] > 0) parts.push(`${byKind['watched-topic']} 条关注议题更新`)
  if (byKind['github-release'] > 0) parts.push(`${byKind['github-release']} 个仓库新版`)

  return {
    title: `GlassNews · ${items.length} 条情报提醒`,
    body: parts.join(' · ') || items[0]!.title,
  }
}

/**
 * Evaluates all lightweight rule-based alert triggers after a sync or startup check.
 * Merges multiple hits into a single calm batch, deduplicates across the session,
 * and respects mutedUntil + quietHours for desktop notifications.
 */
export function evaluatePostSyncAlerts(
  settings: AlertEvaluationSettings,
  options: { sinceAt?: string; now?: Date; db?: DatabaseSync } = {},
): AlertEvaluationResult {
  const now = options.now ?? new Date()
  const db = options.db ?? getDatabase()
  const dateKey = formatLocalDateKey(now)
  const createdAt = now.toISOString()

  let generatedBriefingDateKey: string | undefined
  let todayBriefing = getDailyBriefing(dateKey, db)

  if (
    settings.briefing.enabled &&
    !todayBriefing &&
    isScheduleTimeReached(settings.briefing.scheduleTime, now)
  ) {
    todayBriefing = generateDailyBriefing(
      {
        dateKey,
        sinceAt: options.sinceAt,
        maxTopics: settings.briefing.maxTopics,
        boostKeywords: settings.boostKeywords,
        domesticOnly: settings.domesticOnly,
        trackedTopicIds: settings.trackedTopicIds,
        now,
      },
      db,
    )
    generatedBriefingDateKey = dateKey
  }

  // Always evaluate rule hits against a fresh read-only snapshot so newly synced items
  // after today's briefing was generated still trigger keyword/watched/release alerts.
  const snapshot = generatedBriefingDateKey && todayBriefing
    ? todayBriefing
    : generateDailyBriefing(
        {
          dateKey,
          sinceAt: options.sinceAt,
          maxTopics: settings.briefing.maxTopics,
          boostKeywords: settings.boostKeywords,
        domesticOnly: settings.domesticOnly,
          trackedTopicIds: settings.trackedTopicIds,
          now,
          persist: false,
        },
        db,
      )

  const candidates: AlertItem[] = []

  if (generatedBriefingDateKey && todayBriefing && settings.reminders.dailyBriefingAlerts) {
    const id = `daily-briefing:${generatedBriefingDateKey}`
    if (!seenAlertIds.has(id)) {
      candidates.push({
        id,
        kind: 'daily-briefing',
        title: `今日速览已生成 · ${generatedBriefingDateKey}`,
        subtitle: todayBriefing.leadSummary,
        targetView: 'briefing',
        targetId: todayBriefing.id,
        createdAt,
      })
    }
  }

  if (settings.reminders.boostKeywordAlerts) {
    for (const hit of snapshot.keywordHits.slice(0, 5)) {
      const key = normalizeReadUrl(hit.url) || hit.url
      const id = `boost-keyword:${hit.keyword.toLowerCase()}:${key}`
      if (seenAlertIds.has(id)) continue
      candidates.push({
        id,
        kind: 'boost-keyword',
        title: `关键词「${hit.keyword}」：${hit.title}`,
        subtitle: hit.sourceLabel || hit.platform,
        targetView: hit.topicId ? 'realtime' : 'channels',
        targetId: hit.topicId,
        targetUrl: hit.url,
        targetPlatform: hit.platform,
        targetSourceLabel: hit.sourceLabel,
        createdAt,
      })
    }
  }

  if (settings.reminders.watchedTopicAlerts) {
    for (const upd of snapshot.watchedUpdates.slice(0, 5)) {
      const id = `watched-topic:${upd.topicId}:${upd.updatedAt}`
      if (seenAlertIds.has(id)) continue
      candidates.push({
        id,
        kind: 'watched-topic',
        title: `关注议题更新：${upd.headline}`,
        subtitle: upd.changeSummary,
        targetView: 'watchlist',
        targetId: upd.topicId,
        createdAt,
      })
    }
  }

  if (settings.reminders.githubReleaseAlerts) {
    for (const rel of snapshot.githubReleases.slice(0, 5)) {
      const id = `github-release:${rel.repoKey}:${rel.tagName}`
      if (seenAlertIds.has(id)) continue
      candidates.push({
        id,
        kind: 'github-release',
        title: `${rel.fullName} 发布 ${rel.tagName}`,
        subtitle: rel.title,
        targetView: 'github',
        targetId: rel.repoKey,
        targetUrl: rel.url,
        createdAt,
      })
    }
  }

  if (candidates.length === 0) {
    return {
      batch: null,
      shouldNotifyDesktop: false,
      generatedBriefingDateKey,
    }
  }

  for (const item of candidates) {
    seenAlertIds.add(item.id)
  }
  recordAlerts(candidates)

  const summary = buildSummary(candidates)
  const batch: AlertBatchEvent = {
    batchId: `batch-${now.getTime()}`,
    summaryTitle: summary.title,
    summaryBody: summary.body,
    items: candidates,
    createdAt,
  }

  const quiet = isWithinQuietHours(
    now,
    settings.reminders.quietHoursEnabled,
    settings.reminders.quietHoursStart,
    settings.reminders.quietHoursEnd,
  )
  const muted = isAlertMuted(settings.reminders.mutedUntil, now)
  const shouldNotifyDesktop =
    settings.reminders.desktopNotifications && !quiet && !muted

  return {
    batch,
    shouldNotifyDesktop,
    generatedBriefingDateKey,
  }
}
