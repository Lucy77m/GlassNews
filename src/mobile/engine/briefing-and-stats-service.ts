/**
 * Stage A3 D4 — R21 Zero-AI daily briefing, 7-day weekly review and 7/30-day reading stats
 * for GlassNews Mobile. Deterministic, local-only, no model calls, honest about unknown data.
 */
import {
  buildDailyBuckets,
  buildDeterministicLeadSummary,
  computeDomainBreakdown,
  computeStreakDays,
  formatLocalDateKey,
  formatWeekKey,
  getWeekRange,
} from '@/core'
import type {
  DailyBriefing,
  DailyBriefingKeywordEntry,
  DailyBriefingTopicEntry,
  DailyBriefingWatchedEntry,
} from '@/contracts/r8'
import type {
  ReadingStats,
  WeeklyReview,
  WeeklyReviewPayload,
  WeeklyReviewTopicDigest,
} from '@/contracts/r21'
import type { MobileRepository } from '@/mobile/storage'

function safeNorm(raw: string): string {
  try {
    return new URL(raw).toString()
  } catch {
    return raw.trim()
  }
}

/** 7/30-day local reading statistics: streak, daily buckets, category/domain distribution. */
export async function getMobileReadingStats(
  repo: MobileRepository,
  days: number = 7,
  now: Date = new Date(),
): Promise<ReadingStats> {
  const windowDays = days === 30 ? 30 : 7
  const [readItems, sources, topics, links] = await Promise.all([
    repo.listReadItems(),
    repo.listSources(),
    repo.listTopics(),
    repo.listTopicSources(),
  ])
  const countsByDay = new Map<string, number>()
  for (const item of readItems) {
    const ts = Date.parse(item.read_at)
    if (!Number.isFinite(ts)) continue
    const key = formatLocalDateKey(new Date(ts))
    countsByDay.set(key, (countsByDay.get(key) ?? 0) + 1)
  }
  const nowMs = now.getTime()
  const sumWithin = (window: number): number => {
    let total = 0
    for (const [date, count] of countsByDay) {
      const ts = Date.parse(`${date}T00:00:00`)
      if (Number.isFinite(ts) && ts >= nowMs - window * 86_400_000) total += count
    }
    return total
  }

  const sourceByNormUrl = new Map(sources.map((s) => [s.normalized_url, s]))
  const topicById = new Map(topics.map((t) => [t.id, t]))
  const topicBySourceId = new Map<string, string>()
  for (const l of links) topicBySourceId.set(l.source_id, l.topic_id)

  const readCountByUrl = new Map<string, number>()
  const categoryCounts = new Map<string, number>()
  for (const item of readItems) {
    const norm = safeNorm(item.item_key)
    readCountByUrl.set(norm, (readCountByUrl.get(norm) ?? 0) + 1)
    const source = sourceByNormUrl.get(norm)
    if (source) {
      const topicId = topicBySourceId.get(source.id)
      const category = topicId ? topicById.get(topicId)?.category ?? source.category : source.category
      categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1)
    }
  }

  // Top / noisy sources by click-through over total ingested items.
  const byLabel = new Map<string, { total: number; clicked: number }>()
  for (const source of sources) {
    const label = source.source_label || source.platform
    const agg = byLabel.get(label) ?? { total: 0, clicked: 0 }
    agg.total += 1
    if (readCountByUrl.has(source.normalized_url)) agg.clicked += 1
    byLabel.set(label, agg)
  }
  const topSources = Array.from(byLabel.entries())
    .map(([sourceLabel, agg]) => ({ sourceLabel, count: agg.clicked }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
  const noisySources = Array.from(byLabel.entries())
    .map(([sourceLabel, agg]) => ({
      sourceLabel,
      total: agg.total,
      clicked: agg.clicked,
      clickRate: agg.total > 0 ? Number((agg.clicked / agg.total).toFixed(3)) : 0,
    }))
    .filter((x) => x.total >= 5 && x.clickRate <= 0.05)
    .sort((a, b) => b.total - a.total)
    .slice(0, 8)

  return {
    generatedAt: now.toISOString(),
    windowDays,
    totalRead: readItems.length,
    readToday: countsByDay.get(formatLocalDateKey(now)) ?? 0,
    readLast7d: sumWithin(7),
    readLast30d: sumWithin(30),
    streakDays: computeStreakDays(countsByDay, now),
    daily: buildDailyBuckets(countsByDay, windowDays, now),
    byCategory: Array.from(categoryCounts.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count),
    byDomain: computeDomainBreakdown(readCountByUrl),
    noisySources,
    topSources,
  }
}

function buildTopicEntry(
  topicId: string,
  headline: string,
  category: string,
  heatIndex: number,
  links: Array<{ topic_id: string; source_id: string }>,
  sources: Array<{ id: string; url: string; source_label: string }>,
): DailyBriefingTopicEntry {
  const sourceIds = links.filter((l) => l.topic_id === topicId).map((l) => l.source_id)
  const sourceIdSet = new Set(sourceIds)
  const related = sources.filter((s) => sourceIdSet.has(s.id))
  return {
    topicId,
    headline,
    category,
    sourceCount: related.length,
    heatIndex,
    leadUrl: related[0]?.url ?? '',
    sourceLabels: Array.from(new Set(related.map((s) => s.source_label))).slice(0, 6),
  }
}

/** Zero-AI daily briefing (today's top topics + keyword hits + watched topic updates). */
export async function generateMobileDailyBriefing(
  repo: MobileRepository,
  now: Date = new Date(),
): Promise<DailyBriefing> {
  const nowIso = now.toISOString()
  const dateKey = formatLocalDateKey(now)
  const [topics, links, sources, trackings, settings] = await Promise.all([
    repo.listTopics(),
    repo.listTopicSources(),
    repo.listSources(),
    repo.listTopicTrackings(),
    repo.getSettings(),
  ])
  const sourceLite = sources.map((s) => ({ id: s.id, url: s.url, source_label: s.source_label }))
  const topTopics = topics
    .slice()
    .sort((a, b) => b.heat_index - a.heat_index)
    .slice(0, 5)
    .map((t) => buildTopicEntry(t.id, t.headline, t.category, t.heat_index, links, sourceLite))

  const keywords = settings.spotlightKeywords
  const keywordHits: DailyBriefingKeywordEntry[] = []
  if (keywords.length > 0) {
    for (const source of sources) {
      const hay = `${source.title} ${source.excerpt}`.toLowerCase()
      const hit = keywords.find((k) => k && hay.includes(k.toLowerCase()))
      if (!hit) continue
      keywordHits.push({
        keyword: hit,
        title: source.title,
        url: source.url,
        platform: source.platform,
        ...(source.source_label ? { sourceLabel: source.source_label } : {}),
        publishedAt: source.published_at ?? source.captured_at,
      })
      if (keywordHits.length >= 8) break
    }
  }

  const topicById = new Map(topics.map((t) => [t.id, t]))
  const watchedUpdates: DailyBriefingWatchedEntry[] = trackings.slice(0, 6).map((t) => ({
    topicId: t.topic_id,
    headline: t.headline || topicById.get(t.topic_id)?.headline || t.topic_id,
    changeSummary: '关注议题有新的本地观测更新',
    updatedAt: t.updated_at,
  }))

  const leadSummary = buildDeterministicLeadSummary({
    dateKey,
    topTopics,
    keywordHits,
    watchedUpdates,
    githubReleases: [],
  })

  return {
    id: `briefing-${dateKey}`,
    dateKey,
    generatedAt: nowIso,
    leadSummary,
    topTopics,
    keywordHits,
    watchedUpdates,
    githubReleases: [],
    totalItems: sources.length,
  }
}

/** Generate (and persist) a Zero-AI 7-day weekly review for the given ISO week. */
export async function generateMobileWeeklyReview(
  repo: MobileRepository,
  weekKey?: string,
  now: Date = new Date(),
): Promise<WeeklyReview> {
  const range = getWeekRange(weekKey, now)
  const [topics, links, sources, dossiers, adapterStates, reading, briefing] = await Promise.all([
    repo.listTopics(),
    repo.listTopicSources(),
    repo.listSources(),
    repo.listTopicDossiers(),
    repo.listAdapterStates(),
    getMobileReadingStats(repo, 7, now),
    generateMobileDailyBriefing(repo, now),
  ])
  const sourceLite = sources.map((s) => ({ id: s.id, url: s.url, source_label: s.source_label }))
  const topTopicDigests: WeeklyReviewTopicDigest[] = topics
    .slice()
    .sort((a, b) => b.heat_index - a.heat_index)
    .slice(0, 8)
    .map((t) => {
      const sourceCount = links.filter((l) => l.topic_id === t.id).length
      return {
        topicId: t.id,
        headline: t.headline,
        category: t.category,
        sourceCount,
        heatIndex: t.heat_index,
      }
    })

  const changes: Array<{ label: string; detail: string }> = []
  for (const t of topics.slice(0, 4)) {
    changes.push({ label: t.headline.slice(0, 60), detail: `热度 ${Math.round(t.heat_index)}，本地观测更新于 ${t.updated_at.slice(0, 10)}` })
  }

  const healthy = adapterStates.filter((s) => !s.last_error).length
  const failing = adapterStates.filter((s) => Boolean(s.last_error)).length

  const payload: WeeklyReviewPayload = {
    headline: `${range.weekKey} 本周情报回顾`,
    overview: briefing.leadSummary,
    topTopics: topTopicDigests,
    changes,
    reading,
    dossiers: { total: dossiers.length, updated: dossiers.filter((d) => d.updated_at >= range.rangeStart).length },
    sourceHealth: { total: adapterStates.length, healthy, failing },
    caveats: ['周报全部由本地确定性规则生成，未调用任何 AI 模型。', '来源未提供可核验发布时间时仅展示本机观测时间。'],
  }

  const id = `weekly-${range.weekKey}`
  await repo.upsertWeeklyReview({
    id,
    week_key: range.weekKey,
    range_start: range.rangeStart,
    range_end: range.rangeEnd,
    generated_at: now.toISOString(),
    topic_ids_json: JSON.stringify(topTopicDigests.map((t) => t.topicId)),
    payload_json: JSON.stringify(payload),
  })

  return {
    id,
    weekKey: range.weekKey,
    rangeStart: range.rangeStart,
    rangeEnd: range.rangeEnd,
    generatedAt: now.toISOString(),
    topicIds: topTopicDigests.map((t) => t.topicId),
    payload,
  }
}

export async function getMobileWeeklyReview(
  repo: MobileRepository,
  weekKey?: string,
): Promise<WeeklyReview | null> {
  const key = weekKey ?? formatWeekKey(new Date())
  const row = await repo.getWeeklyReview(key)
  if (!row) return null
  try {
    return {
      id: row.id,
      weekKey: row.week_key,
      rangeStart: row.range_start,
      rangeEnd: row.range_end,
      generatedAt: row.generated_at,
      topicIds: safeJsonArray(row.topic_ids_json),
      payload: JSON.parse(row.payload_json) as WeeklyReviewPayload,
    }
  } catch {
    return null
  }
}

function safeJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}
