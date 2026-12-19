/**
 * Stage A3 D4 — R21 Zero-AI daily briefing, 7-day weekly review and 7/30-day reading stats
 * for GlassNews Mobile. Deterministic, local-only, no model calls, honest about unknown data.
 */
import {
  buildDailyBuckets,
  computeDomainBreakdown,
  computeStreakDays,
  formatLocalDateKey,
  formatWeekKey,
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
import { ensureMobileLocale, translateMobile } from '@/mobile/i18n/mobile-i18n-loader'
import type { MobileRepository } from '@/mobile/storage'
import type { MobileTranslateFn } from '@/mobile/views/time-format'
import {
  isInBriefingWindow,
  localBriefingDay,
  localBriefingWeek,
  provenBriefingUpdates,
  sourceBriefingTimes,
  type BriefingWindow,
} from './briefing-evidence'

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
  const asOf = now.getTime()
  const eligibleReads = readItems.filter((item) => Date.parse(item.read_at) <= asOf)
  for (const item of eligibleReads) {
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
  for (const item of eligibleReads) {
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
    totalRead: eligibleReads.length,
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

async function readPeriodEvidence(repo: MobileRepository, window: BriefingWindow) {
  const [topics, links, sources, trackings, settings, revisions] = await Promise.all([
    repo.listTopics(),
    repo.listTopicSources(),
    repo.listSources(),
    repo.listTopicTrackings(),
    repo.getSettings(),
    repo.listReportRevisions(),
  ])
  await ensureMobileLocale(settings.locale)
  const t: MobileTranslateFn = (key, vars) => translateMobile(settings.locale, key, vars)
  const basisTime = sourceBriefingTimes(revisions)
  const periodSources = sources.filter((source) => isInBriefingWindow(basisTime(source), window))
  const eligibleSources = new Set(periodSources.map((source) => source.id))
  const periodLinks = links.filter((link) => eligibleSources.has(link.source_id))
  const eligibleTopics = new Set(periodLinks.map((link) => link.topic_id))
  const topicsById = new Map(topics.map((item) => [item.id, item]))
  return {
    t,
    periodSources,
    periodLinks,
    rankedTopics: topics.filter((item) => eligibleTopics.has(item.id)).sort((a, b) => b.heat_index - a.heat_index),
    topicsById,
    basisTime,
    changes: provenBriefingUpdates(revisions, window),
    trackings,
    spotlightKeywords: settings.spotlightKeywords,
  }
}

/** Zero-AI daily briefing: today's evidenced reports and actually changed tracked topics. */
export async function generateMobileDailyBriefing(
  repo: MobileRepository,
  now: Date = new Date(),
): Promise<DailyBriefing> {
  const nowIso = now.toISOString()
  const dateKey = formatLocalDateKey(now)
  const { t, periodSources, periodLinks, rankedTopics, topicsById, basisTime, changes, trackings, spotlightKeywords } =
    await readPeriodEvidence(repo, localBriefingDay(now))
  const headlines = rankedTopics
    .slice(0, 5)
    .map((item) => buildTopicEntry(item.id, item.headline, item.category, item.heat_index, periodLinks, periodSources))

  const keywordHits: DailyBriefingKeywordEntry[] = []
  if (spotlightKeywords.length > 0) {
    for (const source of periodSources) {
      const hay = `${source.title} ${source.excerpt}`.toLowerCase()
      const hit = spotlightKeywords.find((k) => k && hay.includes(k.toLowerCase()))
      if (!hit) continue
      keywordHits.push({
        keyword: hit,
        title: source.title,
        url: source.url,
        platform: source.platform,
        ...(source.source_label ? { sourceLabel: source.source_label } : {}),
        publishedAt: basisTime(source),
      })
      if (keywordHits.length >= 8) break
    }
  }

  const watchedUpdates: DailyBriefingWatchedEntry[] = trackings
    .filter((item) => item.status === 'tracking' && changes.has(item.topic_id))
    .slice(0, 6)
    .map((item) => ({
      topicId: item.topic_id,
      headline: item.headline || topicsById.get(item.topic_id)?.headline || item.topic_id,
      changeSummary: t('mobile.a3.briefing.contentChange'),
      updatedAt: changes.get(item.topic_id)!,
    }))
  const leadSummary = [
    headlines.length > 0 ? t('mobile.a3.briefing.dailyEvidence', { count: headlines.length })
      : t('mobile.a3.briefing.dailyEmpty'),
    keywordHits.length > 0 ? t('mobile.a3.briefing.keywordEvidence', { count: keywordHits.length }) : '',
    watchedUpdates.length > 0 ? t('mobile.a3.briefing.watchEvidence', { count: watchedUpdates.length }) : '',
  ].filter(Boolean).join(' ')

  return {
    id: `briefing-${dateKey}`,
    dateKey,
    generatedAt: nowIso,
    leadSummary,
    topTopics: headlines,
    keywordHits,
    watchedUpdates,
    githubReleases: [],
    totalItems: periodSources.length,
  }
}

/** Generate (and persist) a Zero-AI 7-day weekly review for the given ISO week. */
export async function generateMobileWeeklyReview(
  repo: MobileRepository,
  weekKey?: string,
  now: Date = new Date(),
): Promise<WeeklyReview> {
  const window = localBriefingWeek(weekKey, now)
  const cutoff = new Date(Math.min(window.end - 1, window.asOf))
  const [{ t, periodLinks, rankedTopics, topicsById, changes }, dossiers, allAdapterStates, reading] = await Promise.all([
    readPeriodEvidence(repo, window),
    repo.listTopicDossiers(),
    repo.listAdapterStates(),
    getMobileReadingStats(repo, 7, cutoff),
  ])
  const periodCounts = new Map<string, number>()
  for (const link of periodLinks) periodCounts.set(link.topic_id, (periodCounts.get(link.topic_id) ?? 0) + 1)
  const topTopicDigests: WeeklyReviewTopicDigest[] = rankedTopics
    .slice(0, 8)
    .map((item) => ({
      topicId: item.id,
      headline: item.headline,
      category: item.category,
      sourceCount: periodCounts.get(item.id) ?? 0,
      heatIndex: item.heat_index,
    }))
  const observedChanges = [...changes].filter(([id]) => topicsById.has(id))
    .sort(([, a], [, b]) => Date.parse(b) - Date.parse(a))
    .slice(0, 4)
    .map(([id]) => ({ label: topicsById.get(id)!.headline.slice(0, 60), detail: t('mobile.a3.briefing.contentChange') }))
  const adapterStates = allAdapterStates.filter((state) => isInBriefingWindow(state.last_synced_at, window))
  const healthy = adapterStates.filter((s) => !s.last_error).length
  const failing = adapterStates.filter((s) => Boolean(s.last_error)).length

  const payload: WeeklyReviewPayload = {
    headline: t('mobile.a3.briefing.weeklyHeadline', { week: window.weekKey }),
    overview: topTopicDigests.length > 0
      ? t('mobile.a3.briefing.weeklyEvidence', { count: topTopicDigests.length })
      : t('mobile.a3.briefing.weeklyEmpty'),
    topTopics: topTopicDigests,
    changes: observedChanges,
    reading,
    dossiers: {
      total: dossiers.filter((item) => Date.parse(item.created_at) <= cutoff.getTime()).length,
      updated: dossiers.filter((item) => isInBriefingWindow(item.updated_at, window)).length,
    },
    sourceHealth: { total: adapterStates.length, healthy, failing },
    caveats: [t('mobile.a3.briefing.zeroAi'), t('mobile.a3.briefing.observedCaveat')],
  }

  const rangeStart = new Date(window.start).toISOString()
  const rangeEnd = new Date(window.end - 1).toISOString()
  const id = `weekly-${window.weekKey}`
  await repo.upsertWeeklyReview({
    id,
    week_key: window.weekKey,
    range_start: rangeStart,
    range_end: rangeEnd,
    generated_at: now.toISOString(),
    topic_ids_json: JSON.stringify(topTopicDigests.map((t) => t.topicId)),
    payload_json: JSON.stringify(payload),
  })

  return {
    id,
    weekKey: window.weekKey,
    rangeStart,
    rangeEnd,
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
