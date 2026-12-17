import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  BurstRadarHourBucket,
  BurstRadarItem,
  BurstRadarOptions,
  BurstRadarSnapshot,
  CrossRegionLag,
  LifecycleBadge,
  SourceRankPoint,
  TopicSpreadHop,
  TopicSpreadTimeline,
  TopicTimelineResult,
} from '../../src/contracts/lifecycle'
import type { Platform, RegionTag, TopicCategory } from '../../src/contracts/glassnews'
import type { DbRow } from './database'

const RANK_HISTORY_LIMIT = 96
const RANK_HISTORY_THROTTLE_MS = 10 * 60_000

export interface BoardObservation {
  sourceId: string
  rank?: number | null
  heatRaw?: string | null
  engagementScore?: number
}

export type PreviousBoard = Map<string, { rank?: number }>

const toNumber = (value: unknown): number | undefined => {
  if (value == null) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

export function platformKeyOf(platform: string, sourceLabel?: string | null): string {
  if (platform === 'rss') return `rss:${sourceLabel?.trim() || 'rss'}`
  return platform
}

function normalizeRegion(region: unknown, detectedLang?: unknown): 'cn' | 'en' {
  if (region === 'cn') return 'cn'
  if (region === 'en') return 'en'
  return detectedLang === 'zh' ? 'cn' : 'en'
}

function sourceFirstSeen(row: DbRow): string {
  return String(row.first_seen_at ?? row.captured_at ?? row.published_at ?? new Date(0).toISOString())
}

/** 在覆盖 current_board 前抓取上一轮在榜集合与旧排名。 */
export function captureAdapterBoard(db: DatabaseSync, platform: string): PreviousBoard {
  const map: PreviousBoard = new Map()
  try {
    const rows = db
      .prepare(
        `SELECT b.source_id, s.source_rank
         FROM current_board b LEFT JOIN sources s ON s.id = b.source_id
         WHERE b.platform = ?`,
      )
      .all(platform) as DbRow[]
    for (const row of rows) {
      const id = String(row.source_id ?? '')
      if (!id) continue
      map.set(id, { rank: toNumber(row.source_rank) })
    }
  } catch {
    // 老库或事务外读取失败时按无上一轮处理
  }
  return map
}

function writeRankHistory(
  db: DatabaseSync,
  sourceId: string,
  platform: string,
  observation: BoardObservation,
  nowIso: string,
  batchId: string,
): void {
  const last = db
    .prepare(
      `SELECT rank, observed_at FROM source_rank_history
       WHERE source_id = ? ORDER BY observed_at DESC, id DESC LIMIT 1`,
    )
    .get(sourceId) as DbRow | undefined
  const rank = observation.rank ?? null
  if (last) {
    const lastRank = toNumber(last.rank) ?? null
    const lastObserved = Date.parse(String(last.observed_at ?? ''))
    const elapsed = Date.parse(nowIso) - lastObserved
    const withinThrottle = Number.isFinite(elapsed) && elapsed < RANK_HISTORY_THROTTLE_MS
    if (lastRank === rank && withinThrottle) return
  }
  db.prepare(
    `INSERT INTO source_rank_history
      (id, source_id, platform, rank, heat_raw, engagement_score, observed_at, batch_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `srh_${randomUUID()}`,
    sourceId,
    platform,
    rank,
    observation.heatRaw ?? null,
    Number(observation.engagementScore ?? 0),
    nowIso,
    batchId,
  )
  const count = Number(
    (db.prepare('SELECT COUNT(*) AS n FROM source_rank_history WHERE source_id = ?').get(sourceId) as DbRow | undefined)?.n ?? 0,
  )
  if (count > RANK_HISTORY_LIMIT) {
    db.prepare(
      `DELETE FROM source_rank_history WHERE source_id = ? AND id NOT IN (
         SELECT id FROM source_rank_history WHERE source_id = ?
         ORDER BY observed_at DESC, id DESC LIMIT ?
       )`,
    ).run(sourceId, sourceId, RANK_HISTORY_LIMIT)
  }
}

function applyObservation(
  db: DatabaseSync,
  observation: BoardObservation,
  previousRank: { rank?: number } | undefined,
  platform: string,
  nowIso: string,
  batchId: string,
): void {
  const row = db
    .prepare(
      `SELECT first_seen_at, last_seen_at, consecutive_runs, best_rank
       FROM sources WHERE id = ?`,
    )
    .get(observation.sourceId) as DbRow | undefined
  if (!row) return
  const currentRank = observation.rank ?? null
  const oldBest = toNumber(row.best_rank) ?? null
  const nextBest = currentRank != null
    ? oldBest != null ? Math.min(oldBest, currentRank) : currentRank
    : oldBest
  const oldFirst = row.first_seen_at ? String(row.first_seen_at) : null
  const stayedOnBoard = Boolean(previousRank)
  const prevRank = stayedOnBoard ? previousRank?.rank ?? null : null
  const delta = stayedOnBoard && prevRank != null && currentRank != null ? prevRank - currentRank : null
  const consecutive = stayedOnBoard ? Math.max(1, Number(row.consecutive_runs ?? 1)) + 1 : 1
  const firstSeen = stayedOnBoard ? oldFirst ?? nowIso : oldFirst ?? nowIso
  db.prepare(
    `UPDATE sources
     SET first_seen_at = ?, last_seen_at = ?, consecutive_runs = ?,
         best_rank = ?, prev_rank = ?, rank_delta = ?
     WHERE id = ?`,
  ).run(firstSeen, nowIso, consecutive, nextBest, prevRank, delta, observation.sourceId)
  writeRankHistory(db, observation.sourceId, platform, observation, nowIso, batchId)
}

/**
 * 在一个同步事务批内记录榜单观测：连榜递增、离榜重登重置为 1、维护 prev/best/rank_delta。
 */
export function recordAdapterBoardObservation(
  db: DatabaseSync,
  adapterId: string,
  observedItems: BoardObservation[],
  batchId: string,
  nowIso: string,
  previousBoard?: PreviousBoard,
): void {
  const previous = previousBoard ?? new Map<string, { rank?: number }>()
  for (const item of observedItems) {
    if (!item?.sourceId) continue
    applyObservation(db, item, previous.get(item.sourceId), adapterId, nowIso, batchId)
  }
}

/** 兼容别名：RSS 订阅同样按 current_board 记录生命周期。 */
export const recordFeedBoardObservation = recordAdapterBoardObservation

export function computeLifecycleBadges(
  input: {
    firstSeenAt?: string
    lastSeenAt?: string
    consecutiveRuns?: number
    rankDelta?: number
    recentPlatformCount?: number
  },
  nowMs = Date.now(),
): LifecycleBadge[] {
  const badges: LifecycleBadge[] = []
  const consecutive = Math.max(1, Number(input.consecutiveRuns ?? 1))
  const seenRaw = input.firstSeenAt ?? input.lastSeenAt
  const seenMs = seenRaw ? Date.parse(seenRaw) : NaN
  const age = Number.isFinite(seenMs) ? nowMs - seenMs : Number.POSITIVE_INFINITY
  const isNew = age <= 120 * 60_000 || (consecutive <= 1 && age <= 180 * 60_000)
  if (isNew) badges.push('new')
  const isSurging = Number(input.rankDelta ?? 0) >= 5 || Number(input.recentPlatformCount ?? 0) >= 2
  if (isSurging) badges.push('surging')
  if (consecutive >= 6) badges.push('evergreen')
  return badges
}

export interface ClusterLifecycleInput {
  firstSeenAt?: string
  sources: Array<{
    id?: string
    platform?: string
    sourceLabel?: string | null
    firstSeenAt?: string
    lastSeenAt?: string
    consecutiveRuns?: number
    rankDelta?: number
    publishedAt?: string
  }>
}

export function computeClusterLifecycleBadges(
  input: ClusterLifecycleInput,
  nowMs = Date.now(),
): LifecycleBadge[] {
  const seenTimes = input.sources
    .map((source) => Date.parse(source.firstSeenAt ?? source.lastSeenAt ?? source.publishedAt ?? ''))
    .filter((value) => Number.isFinite(value))
  const firstSeenMs = input.firstSeenAt ? Date.parse(input.firstSeenAt) : Math.min(...seenTimes)
  const firstSeenAt = Number.isFinite(firstSeenMs) ? new Date(firstSeenMs).toISOString() : undefined
  const consecutive = Math.max(1, ...input.sources.map((source) => Number(source.consecutiveRuns ?? 1)))
  const maxRankDelta = Math.max(0, ...input.sources.map((source) => Number(source.rankDelta ?? 0)))
  const recentPlatformKeys = new Set<string>()
  for (const source of input.sources) {
    const seen = Date.parse(source.firstSeenAt ?? '')
    if (Number.isFinite(seen) && nowMs - seen <= 120 * 60_000) {
      recentPlatformKeys.add(platformKeyOf(source.platform ?? 'rss', source.sourceLabel))
    }
  }
  return computeLifecycleBadges(
    {
      firstSeenAt,
      lastSeenAt: input.sources[0]?.lastSeenAt,
      consecutiveRuns: consecutive,
      rankDelta: maxRankDelta,
      recentPlatformCount: recentPlatformKeys.size,
    },
    nowMs,
  )
}

export interface TimelineSourceRow extends DbRow {
  id: string
  platform: string
  source_label?: string | null
  region?: string | null
  detected_lang?: string | null
  title: string
  url: string
  source_rank?: number | null
  best_rank?: number | null
  first_seen_at?: string | null
  captured_at?: string | null
  published_at?: string | null
}

function loadTopicSources(db: DatabaseSync, topicId: string): TimelineSourceRow[] {
  return db
    .prepare(
      `SELECT s.id, s.platform, s.source_label, s.region, s.detected_lang, s.title, s.url,
              s.source_rank, s.best_rank, s.first_seen_at, s.last_seen_at, s.captured_at, s.published_at, s.network_tier,
              s.consecutive_runs, s.prev_rank, s.rank_delta
       FROM sources s JOIN topic_sources ts ON ts.source_id = s.id
       WHERE ts.topic_id = ?
       ORDER BY COALESCE(s.first_seen_at, s.captured_at, s.published_at) ASC, s.id ASC`,
    )
    .all(topicId) as unknown as TimelineSourceRow[]
}

function buildTimelineFromRows(topicId: string, rows: TimelineSourceRow[]): TopicSpreadTimeline | null {
  if (rows.length === 0) return null
  const groups = new Map<string, TimelineSourceRow[]>()
  for (const row of rows) {
    const key = platformKeyOf(row.platform, row.source_label)
    const list = groups.get(key) ?? []
    list.push(row)
    groups.set(key, list)
  }
  const hops: TopicSpreadHop[] = []
  for (const [platformKey, group] of groups) {
    const sorted = [...group].sort((a, b) => {
      const diff = Date.parse(sourceFirstSeen(a)) - Date.parse(sourceFirstSeen(b))
      return diff !== 0 ? diff : String(a.id).localeCompare(String(b.id))
    })
    const lead = sorted[0]!
    const firstSeenAt = sourceFirstSeen(lead)
    const ranks = group
      .map((row) => toNumber(row.best_rank) ?? toNumber(row.source_rank))
      .filter((value): value is number => value != null)
    const bestRank = ranks.length ? Math.min(...ranks) : undefined
    hops.push({
      platformKey,
      platform: lead.platform as Platform,
      label: lead.source_label?.trim() || lead.platform,
      region: (lead.region ?? 'global') as RegionTag,
      firstSeenAt,
      offsetMinutes: 0,
      bestRank,
      currentRank: toNumber(lead.source_rank),
      sourceId: String(lead.id),
      url: String(lead.url),
      title: String(lead.title),
    })
  }
  hops.sort((a, b) => {
    const diff = Date.parse(a.firstSeenAt) - Date.parse(b.firstSeenAt)
    return diff !== 0 ? diff : a.platformKey.localeCompare(b.platformKey)
  })
  const origin = hops[0]!
  const originMs = Date.parse(origin.firstSeenAt)
  for (const hop of hops) {
    const ms = Date.parse(hop.firstSeenAt)
    hop.offsetMinutes = Number.isFinite(ms) && Number.isFinite(originMs)
      ? Math.max(0, Math.round((ms - originMs) / 60_000))
      : 0
  }
  let cnFirst: { at: string; ms: number } | undefined
  let enFirst: { at: string; ms: number } | undefined
  for (const row of rows) {
    const side = normalizeRegion(row.region, row.detected_lang)
    const at = sourceFirstSeen(row)
    const ms = Date.parse(at)
    if (!Number.isFinite(ms)) continue
    if (side === 'cn' && (!cnFirst || ms < cnFirst.ms)) cnFirst = { at, ms }
    if (side === 'en' && (!enFirst || ms < enFirst.ms)) enFirst = { at, ms }
  }
  let crossRegionLag: CrossRegionLag | undefined
  if (cnFirst && enFirst) {
    const cnLeads = cnFirst.ms <= enFirst.ms
    const fromRegion = cnLeads ? 'cn' : 'en'
    const toRegion = cnLeads ? 'en' : 'cn'
    const originPoint = cnLeads ? cnFirst : enFirst
    const echoPoint = cnLeads ? enFirst : cnFirst
    crossRegionLag = {
      fromRegion,
      toRegion,
      lagMinutes: Math.max(0, Math.round((echoPoint.ms - originPoint.ms) / 60_000)),
      firstOriginAt: originPoint.at,
      firstEchoAt: echoPoint.at,
    }
  }
  return {
    topicId,
    firstSeenAt: origin.firstSeenAt,
    originPlatform: origin.platformKey,
    originRegion: origin.region,
    hops,
    ...(crossRegionLag ? { crossRegionLag } : {}),
  }
}

export function getSourceRankHistory(
  sourceId: string,
  limit: number,
  db: DatabaseSync,
): SourceRankPoint[] {
  const rows = db
    .prepare(
      `SELECT observed_at, rank, engagement_score, heat_raw FROM source_rank_history
       WHERE source_id = ? ORDER BY observed_at DESC, id DESC LIMIT ?`,
    )
    .all(sourceId, Math.max(1, Math.min(RANK_HISTORY_LIMIT, Math.round(limit)))) as DbRow[]
  return rows.reverse().map((row) => ({
    observedAt: String(row.observed_at),
    ...(row.rank == null ? {} : { rank: Number(row.rank) }),
    engagementScore: Number(row.engagement_score ?? 0),
    ...(row.heat_raw ? { heatRaw: String(row.heat_raw) } : {}),
  }))
}

export function getTopicSpreadTimeline(
  topicId: string,
  db: DatabaseSync,
  options: { includeRankSeries?: boolean; domesticOnly?: boolean; exclude?: boolean } = {},
): TopicTimelineResult | null {
  const excluded = options.exclude
    ? new Set(db.prepare('SELECT source_id FROM evidence_exclusions WHERE topic_id = ?').all(topicId).map((row) => row.source_id))
    : new Set()
  const rows = loadTopicSources(db, topicId).filter((row) =>
    !excluded.has(row.id) && (!options.domesticOnly || row.network_tier !== 'global'))
  const timeline = buildTimelineFromRows(topicId, rows)
  if (!timeline) return null
  const rankSeriesBySourceId: Record<string, SourceRankPoint[]> = {}
  if (options.includeRankSeries !== false) {
    for (const row of rows) {
      const series = getSourceRankHistory(String(row.id), RANK_HISTORY_LIMIT, db)
      if (series.length > 0) rankSeriesBySourceId[String(row.id)] = series
    }
  }
  return { ...timeline, rankSeriesBySourceId }
}

function topicDisplay(row: DbRow): { headline: string; category?: Exclude<TopicCategory, 'all'>; heatIndex: number; updatedAt: string } {
  return {
    headline: String(row.headline ?? ''),
    category: row.category ? (String(row.category) as Exclude<TopicCategory, 'all'>) : undefined,
    heatIndex: Number(row.heat_index ?? 0),
    updatedAt: String(row.updated_at ?? new Date(0).toISOString()),
  }
}

export function buildRadarItem(row: DbRow, sources: TimelineSourceRow[], nowMs: number): BurstRadarItem | null {
  const timeline = buildTimelineFromRows(String(row.id), sources)
  if (!timeline) return null
  const display = topicDisplay(row)
  const maxRankDelta = Math.max(0, ...sources.map((source) => Number((source as unknown as DbRow).rank_delta ?? 0)))
  const badges = computeClusterLifecycleBadges(
    {
      firstSeenAt: timeline.firstSeenAt,
      sources: sources.map((source) => ({
        id: String(source.id),
        platform: source.platform,
        sourceLabel: source.source_label,
        firstSeenAt: sourceFirstSeen(source),
        lastSeenAt: source.last_seen_at ? String(source.last_seen_at) : undefined,
        consecutiveRuns: Number((source as unknown as DbRow).consecutive_runs ?? 1),
        rankDelta: toNumber((source as unknown as DbRow).rank_delta),
        publishedAt: String(source.published_at ?? ''),
      })),
    },
    nowMs,
  )
  const bestRanks = hopsBestRanks(timeline.hops)
  const lastHop = timeline.hops[timeline.hops.length - 1]
  return {
    topicId: String(row.id),
    headline: display.headline,
    ...(display.category ? { category: display.category } : {}),
    heatIndex: display.heatIndex,
    sourceCount: sources.length,
    platformCount: timeline.hops.length,
    firstSeenAt: timeline.firstSeenAt,
    updatedAt: display.updatedAt,
    originPlatform: timeline.originPlatform,
    originRegion: timeline.originRegion,
    originLabel: timeline.hops[0]?.label,
    lifecycleBadges: badges,
    maxRankDelta,
    ...(lastHop && timeline.hops.length > 1 ? { spreadMinutes: lastHop.offsetMinutes } : {}),
    ...(timeline.crossRegionLag ? { crossRegionLagMinutes: timeline.crossRegionLag.lagMinutes } : {}),
    ...(bestRanks != null ? { bestRank: bestRanks } : {}),
  }
}

function hopsBestRanks(hops: TopicSpreadHop[]): number | undefined {
  const ranks = hops.map((hop) => hop.bestRank).filter((value): value is number => value != null)
  return ranks.length ? Math.min(...ranks) : undefined
}

export function getBurstRadarSnapshot(
  options: BurstRadarOptions,
  db: DatabaseSync,
  nowMs = Date.now(),
): BurstRadarSnapshot {
  const windowHours = Math.max(1, Math.min(72, Math.round(options.windowHours ?? 24)))
  const sinceMs = nowMs - windowHours * 3_600_000
  const sinceIso = new Date(sinceMs).toISOString()
  const category = options.category && options.category !== 'all' ? options.category : undefined
  const topicRows = (category
    ? db.prepare('SELECT * FROM topics WHERE updated_at >= ? AND category = ?').all(sinceIso, category)
    : db.prepare('SELECT * FROM topics WHERE updated_at >= ?').all(sinceIso)) as DbRow[]
  const sourcesByTopic = new Map<string, TimelineSourceRow[]>()
  if (topicRows.length > 0) {
    const ids = JSON.stringify(topicRows.map((row) => String(row.id)))
    const sourceRows = db
      .prepare(
        `SELECT ts.topic_id, s.id, s.platform, s.source_label, s.region, s.detected_lang, s.title, s.url,
                s.source_rank, s.best_rank, s.first_seen_at, s.last_seen_at, s.captured_at, s.published_at,
                s.consecutive_runs, s.prev_rank, s.rank_delta
         FROM topic_sources ts JOIN sources s ON s.id = ts.source_id
         WHERE ts.topic_id IN (SELECT value FROM json_each(?))
         ORDER BY COALESCE(s.first_seen_at, s.captured_at, s.published_at) ASC, s.id ASC`,
      )
      .all(ids) as DbRow[]
    for (const row of sourceRows) {
      const key = String(row.topic_id)
      const list = sourcesByTopic.get(key) ?? []
      list.push(row as unknown as TimelineSourceRow)
      sourcesByTopic.set(key, list)
    }
  }
  const items: BurstRadarItem[] = []
  for (const row of topicRows) {
    const item = buildRadarItem(row, sourcesByTopic.get(String(row.id)) ?? [], nowMs)
    if (item) items.push(item)
  }

  const surgingTopics = items
    .filter((item) => item.lifecycleBadges.includes('surging') || item.maxRankDelta > 0)
    .sort((a, b) => b.maxRankDelta - a.maxRankDelta || b.heatIndex - a.heatIndex || a.topicId.localeCompare(b.topicId))
    .slice(0, 10)
  const newlyAppearedTopics = items
    .filter((item) => item.lifecycleBadges.includes('new'))
    .sort((a, b) => Date.parse(b.firstSeenAt) - Date.parse(a.firstSeenAt) || b.heatIndex - a.heatIndex || a.topicId.localeCompare(b.topicId))
    .slice(0, 10)
  const crossPlatformTopics = items
    .filter((item) => item.platformCount >= 2)
    .sort((a, b) =>
      b.platformCount - a.platformCount ||
      (a.spreadMinutes ?? Number.MAX_SAFE_INTEGER) - (b.spreadMinutes ?? Number.MAX_SAFE_INTEGER) ||
      b.heatIndex - a.heatIndex ||
      a.topicId.localeCompare(b.topicId))
    .slice(0, 10)
  const crossRegionLagTopics = items
    .filter((item) => item.crossRegionLagMinutes != null)
    .sort((a, b) => (b.crossRegionLagMinutes ?? 0) - (a.crossRegionLagMinutes ?? 0) || b.heatIndex - a.heatIndex || a.topicId.localeCompare(b.topicId))
    .slice(0, 10)

  const currentHourMs = Math.floor(nowMs / 3_600_000) * 3_600_000
  const hourlyMatrix: BurstRadarHourBucket[] = []
  for (let index = windowHours - 1; index >= 0; index -= 1) {
    const hourStart = currentHourMs - index * 3_600_000
    hourlyMatrix.push({
      hourIso: new Date(hourStart).toISOString(),
      hourLabel: `${new Date(hourStart).toISOString().slice(11, 13)}:00`,
      newCount: 0,
      surgingCount: 0,
      crossPlatformCount: 0,
      intensity: 0,
    })
  }
  for (const item of items) {
    const firstMs = Date.parse(item.firstSeenAt)
    if (!Number.isFinite(firstMs) || firstMs < sinceMs || firstMs > nowMs + 3_600_000) continue
    const bucketMs = Math.floor(firstMs / 3_600_000) * 3_600_000
    const bucket = hourlyMatrix.find((entry) => Date.parse(entry.hourIso) === bucketMs)
    if (!bucket) continue
    bucket.newCount += 1
    if (item.lifecycleBadges.includes('surging')) bucket.surgingCount += 1
    if (item.platformCount >= 2) bucket.crossPlatformCount += 1
  }
  for (const bucket of hourlyMatrix) {
    bucket.intensity = Math.min(
      100,
      bucket.newCount * 12 + bucket.surgingCount * 18 + bucket.crossPlatformCount * 14,
    )
  }

  return {
    generatedAt: new Date(nowMs).toISOString(),
    windowHours,
    hourlyMatrix,
    surgingTopics,
    newlyAppearedTopics,
    crossPlatformTopics,
    crossRegionLagTopics,
  }
}
