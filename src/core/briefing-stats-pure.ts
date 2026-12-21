/**
 * Pure TS shared core: R21 Zero-AI briefing / weekly-review / reading-stats helpers
 * (local date & ISO week keys, deterministic lead summary, streak, daily buckets,
 * domain breakdown). Zero Node / Electron / linkedom / Buffer / process.
 */
import type {
  DailyBriefingKeywordEntry,
  DailyBriefingReleaseEntry,
  DailyBriefingTopicEntry,
  DailyBriefingWatchedEntry,
} from '../contracts/r8'

export function formatLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function distinctWatchedTopics(updates: DailyBriefingWatchedEntry[]): number {
  return new Set(updates.map(item => item.topicId)).size
}

/** R21 确定性晨报导语（Zero-AI，无模型、无外发）。 */
export function buildDeterministicLeadSummary(params: {
  dateKey: string
  topTopics: DailyBriefingTopicEntry[]
  keywordHits: DailyBriefingKeywordEntry[]
  watchedUpdates: DailyBriefingWatchedEntry[]
  watchedTopicCount?: number
  githubReleases: DailyBriefingReleaseEntry[]
}): string {
  const parts: string[] = []
  if (params.topTopics.length > 0) {
    const leadHeadlines = params.topTopics
      .slice(0, 2)
      .map((t) => `「${t.headline}」`)
      .join('、')
    parts.push(`今日收录 ${params.topTopics.length} 条头版热点，焦点集中在${leadHeadlines}等议题`)
  } else {
    parts.push('当前本地尚无最新热点聚类，建议先同步一次信源')
  }

  const extras: string[] = []
  if (params.keywordHits.length > 0) extras.push(`命中 ${params.keywordHits.length} 条关注关键词`)
  const watchedCount = params.watchedTopicCount ?? distinctWatchedTopics(params.watchedUpdates)
  if (watchedCount > 0) extras.push(`${watchedCount} 条关注议题有新变化`)
  if (params.githubReleases.length > 0) extras.push(`${params.githubReleases.length} 个追踪仓库发布新版`)
  if (extras.length > 0) {
    parts.push(`此外，${extras.join('，')}`)
  }

  return `${parts.join('；')}。`
}

/** 计算 ISO 周键（如 `2026-W51`），以周一为一周起点。 */
export function formatWeekKey(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
}

export function getWeekRange(weekKey?: string, now: Date = new Date()): {
  weekKey: string
  rangeStart: string
  rangeEnd: string
} {
  const target = weekKey?.trim() || formatWeekKey(now)
  const match = target.match(/^(\d{4})-W(\d{2})$/)
  if (!match) {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0)
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)
    return { weekKey: formatWeekKey(now), rangeStart: start.toISOString(), rangeEnd: end.toISOString() }
  }
  const year = Number(match[1])
  const week = Number(match[2])
  // ISO 周：1 月 4 日所在周为第 1 周
  const jan4 = new Date(Date.UTC(year, 0, 4))
  const jan4Day = jan4.getUTCDay() || 7
  const week1Monday = new Date(jan4.getTime() - (jan4Day - 1) * 86_400_000)
  const monday = new Date(week1Monday.getTime() + (week - 1) * 7 * 86_400_000)
  const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate(), 0, 0, 0, 0)
  const end = new Date(start.getTime() + 7 * 86_400_000 - 1)
  return { weekKey: target, rangeStart: start.toISOString(), rangeEnd: end.toISOString() }
}

/** 连续阅读天数：从今天（若今天尚未阅读则从昨天）向前连续计数。 */
export function computeStreakDays(countsByDay: Map<string, number>, now: Date): number {
  let streakDays = 0
  let cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (!countsByDay.has(formatLocalDateKey(cursor))) {
    cursor = new Date(cursor.getTime() - 86_400_000)
  }
  while (countsByDay.has(formatLocalDateKey(cursor))) {
    streakDays += 1
    cursor = new Date(cursor.getTime() - 86_400_000)
  }
  return streakDays
}

export function buildDailyBuckets(
  countsByDay: Map<string, number>,
  windowDays: number,
  now: Date,
): Array<{ date: string; count: number }> {
  const daily: Array<{ date: string; count: number }> = []
  for (let i = windowDays - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)
    const key = formatLocalDateKey(d)
    daily.push({ date: key, count: countsByDay.get(key) ?? 0 })
  }
  return daily
}

/** 域名分布（Top 8）。 */
export function computeDomainBreakdown(readCountByUrl: Map<string, number>): Array<{ domain: string; count: number }> {
  const domainCounts = new Map<string, number>()
  for (const [normalized, count] of readCountByUrl) {
    try {
      const host = new URL(normalized).hostname.replace(/^www\./, '').toLowerCase()
      if (host) domainCounts.set(host, (domainCounts.get(host) ?? 0) + count)
    } catch {
      // ignore malformed URL
    }
  }
  return Array.from(domainCounts.entries())
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain))
    .slice(0, 8)
}
