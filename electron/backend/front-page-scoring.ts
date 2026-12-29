import { editorialWeight } from '../../src/contracts/editorial-weight'
import type { DatabaseSync } from 'node:sqlite'
import type { TimeBasis, TopicCategory } from '../../src/contracts/glassnews'
import type { DifferenceKind, FrontPageCoverage, FrontPageEntry, FrontPageReason, ReportDifference } from '../../src/contracts/front-page'
import { parseTimeBasis } from './report-history'
import { buildReportDifference, diffRevisionPair, type RevisionInput } from './report-diff'
import { computeClusterLifecycleBadges, platformKeyOf, scoreFrontPageHeadline } from '../../src/core/report-diff-pure'
import { classifyAiCircle } from '../../src/lib/ai-circle'
import { detectCultureSubtags } from '../../src/lib/culture-subtags'
import { isKeywordSubtagCategory, isMatchingKeywordSubtag, normalizeMatchText } from '../../src/core/keyword-subtags-pure'

import { projectCurationTopicText } from '../../src/core/personal-curation-pure'
import { curatedTopicScope, frontPageCuration, observationSourceKeys } from './front-page-curation'

type Curation = ReturnType<typeof frontPageCuration>
export const WINDOW_HOURS = 24
export const DAY_MS = 24 * 3_600_000
const STALE_AFTER_MS = 6 * 3_600_000
export const MAX_ENTRIES = 5
export const MAX_CHANGES = 2
export const CATEGORY_CAP = 2

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
}

type ObservationRow = {
  topicId: string
  sourceId: string
  kind: string
  title: string
  excerpt: string
  publishedAt?: string
  timeBasis: TimeBasis
  rank?: number
  observedAt: string
  articleCached?: boolean
  onBoard: boolean
  platform: string
  sourceLabel?: string
  curationSourceKeys?: readonly string[]
  label: string
  region?: string
  firstSeenAt?: string
  lastSeenAt?: string
  consecutiveRuns?: number
  rankDelta?: number
}

type TopicMetrics = {
  version: number
  hasDiscovered: boolean
  hasTitle: boolean
  surgeDelta: number
  latestObservedAt: string
}

export type TopicAggregate = {
  topicId: string
  headline: string
  summary: string
  aiCircleTier?: string
  aiTagsJson: string
  cultureTagsJson: string
  category?: TopicCategory
  tags: string[]
  rows: ObservationRow[]
  metrics: TopicMetrics
}

export function topicVersion(aggregate: TopicAggregate): number {
  return aggregate.metrics.version
}

export function loadCoverage(db: DatabaseSync, windowStart: string, nowMs: number, curation: Curation): FrontPageCoverage {
  const rows = db.prepare(`
    SELECT board,
      MAX(CASE WHEN status <> 'failed' THEN 1 ELSE 0 END) AS ok,
      MAX(CASE WHEN status <> 'failed' THEN observed_at END) AS last_ok,
      MAX(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
    FROM observation_runs WHERE observed_at >= ? GROUP BY board
  `).all(windowStart) as Array<Record<string, unknown>>
  let successfulBoards = 0
  let failedBoards = 0
  let lastSuccessfulAt: string | undefined
  for (const row of rows) {
    if (curation.mutedBoards.has(String(row.board))) continue
    if (Number(row.ok) === 1) {
      successfulBoards += 1
      const at = row.last_ok ? String(row.last_ok) : undefined
      if (at && (!lastSuccessfulAt || at > lastSuccessfulAt)) lastSuccessfulAt = at
    } else if (Number(row.failed) === 1) {
      failedBoards += 1
    }
  }
  const stale = !lastSuccessfulAt || nowMs - Date.parse(lastSuccessfulAt) > STALE_AFTER_MS
  const failureReasons = loadFailureReasons(db, curation)
  return {
    windowHours: WINDOW_HOURS,
    successfulBoards,
    failedBoards,
    lastSuccessfulAt,
    partial: successfulBoards > 0 && failedBoards > 0,
    stale,
    ...(failureReasons.length ? { failureReasons } : {}),
  }
}

function mapLatestRow(row: Record<string, unknown>): ObservationRow {
  return {
    topicId: String(row.topic_id),
    sourceId: String(row.source_id),
    kind: String(row.kind),
    title: String(row.title),
    excerpt: String(row.excerpt ?? ''),
    publishedAt: row.published_at ? String(row.published_at) : undefined,
    timeBasis: parseTimeBasis(row.time_basis),
    rank: row.rank == null ? undefined : Number(row.rank),
    observedAt: String(row.observed_at),
    articleCached: Boolean(row.article_cached),
    onBoard: Number(row.on_board) === 1,
    platform: String(row.platform ?? ''),
    sourceLabel: row.source_label ? String(row.source_label) : undefined,
    curationSourceKeys: row.boards ? observationSourceKeys(String(row.platform ?? ''), parseJsonStringArray(row.boards)) : undefined,
    label: String(row.label ?? row.platform ?? ''),
    region: row.region ? String(row.region) : undefined,
    firstSeenAt: row.first_seen_at ? String(row.first_seen_at) : undefined,
    lastSeenAt: row.last_seen_at ? String(row.last_seen_at) : undefined,
    consecutiveRuns: row.consecutive_runs == null ? undefined : Number(row.consecutive_runs),
    rankDelta: row.rank_delta == null ? undefined : Number(row.rank_delta),
  }
}

function parseJsonStringArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

function loadFailureReasons(db: DatabaseSync, curation: Curation): string[] {
  const reasons: string[] = []
  try {
    const adapters = db.prepare(
      "SELECT adapter_id, last_error FROM source_adapters_state WHERE enabled = 1 AND last_error IS NOT NULL AND TRIM(last_error) <> '' AND adapter_id NOT IN (SELECT value FROM json_each(?)) ORDER BY adapter_id LIMIT 6",
    ).all(JSON.stringify([...curation.mutedBoards])) as Array<Record<string, unknown>>
    for (const row of adapters) reasons.push(`${String(row.adapter_id)}：${String(row.last_error).slice(0, 120)}`)
  } catch {
    // minimal test schema may omit source_adapters_state
  }
  try {
    const feeds = db.prepare(
      "SELECT COALESCE(NULLIF(title, ''), url) AS label, last_error FROM feeds WHERE enabled = 1 AND last_error IS NOT NULL AND TRIM(last_error) <> '' AND 'feed:' || id NOT IN (SELECT value FROM json_each(?)) ORDER BY url LIMIT 6",
    ).all(JSON.stringify([...curation.mutedBoards])) as Array<Record<string, unknown>>
    for (const row of feeds) reasons.push(`${String(row.label)}：${String(row.last_error).slice(0, 120)}`)
  } catch {
    // minimal test schema may omit feeds
  }
  return reasons
}

/**
 * 候选全集：从 SQLite 时间索引窗口内聚合，不依赖渲染层已加载的列表。
 * 只把每个 (事件, 来源) 的最新观测和每事件指标带入 JS，避免 24h 全量行转换开销。
 */
export function loadTopicAggregates(
  db: DatabaseSync, scope: ReturnType<typeof curatedTopicScope>, windowStart: string, nowIso: string, nowMs: number, curation: Curation,
): Map<string, TopicAggregate> {
  const needsTopics = /(?:^|[^\w])t\./.test(scope.sql)
  const topicJoin = needsTopics ? 'JOIN topics t ON t.id = o.topic_id' : ''
  const surgeFloor = new Date(nowMs - 3_600_000).toISOString()
  const deniedBoards = [...curation.mutedBoards]
  const ruleArgs = deniedBoards.length ? [JSON.stringify(deniedBoards)] : []
  const allowedBoard = deniedBoards.length ? 'AND o.board NOT IN (SELECT value FROM json_each(?))' : ''
  const affected = deniedBoards.length ? db.prepare(
    `SELECT DISTINCT o.topic_id FROM topic_observations o ${topicJoin}
     WHERE o.observed_at >= ? AND o.observed_at <= ? AND (${scope.sql})
       AND o.board IN (SELECT value FROM json_each(?))`,
  ).all(windowStart, nowIso, ...scope.values, ...ruleArgs) as Array<{topic_id: string}> : []
  const affectedTopicIds = new Set(affected.map(row => row.topic_id))
  const includeSourceKeys = Boolean(curation.demoted.size)

  const dispatch = db.prepare(`
    SELECT o.topic_id,
      COALESCE(MAX(CASE WHEN o.eligible = 1 THEN o.seq END), MAX(o.seq)) AS version,
      MAX(CASE WHEN o.kind = 'discovered' THEN 1 ELSE 0 END) AS has_discovered,
      MAX(CASE WHEN o.kind = 'title' THEN 1 ELSE 0 END) AS has_title,
      MAX(CASE WHEN o.observed_at >= ? AND o.rank_delta > 0 THEN o.rank_delta END) AS surge_delta,
      MAX(o.observed_at) AS latest_observed_at
    FROM topic_observations o
    ${topicJoin}
    WHERE o.observed_at >= ? AND o.observed_at <= ? AND (${scope.sql}) ${allowedBoard}
    GROUP BY o.topic_id
  `).all(surgeFloor, windowStart, nowIso, ...scope.values, ...ruleArgs) as Array<Record<string, unknown>>

  const map = new Map<string, TopicAggregate>()
  for (const row of dispatch) {
    const topicId = String(row.topic_id)
    map.set(topicId, {
      topicId,
      headline: '',
      summary: '',
      aiTagsJson: '[]',
      cultureTagsJson: '[]',
      category: undefined,
      tags: [],
      rows: [],
      metrics: {
        version: Number(row.version ?? 0),
        hasDiscovered: Number(row.has_discovered) === 1,
        hasTitle: Number(row.has_title) === 1,
        surgeDelta: Number(row.surge_delta ?? 0),
        latestObservedAt: row.latest_observed_at ? String(row.latest_observed_at) : windowStart,
      },
    })
  }
  if (!map.size) return map

  // 当前榜单键集合提前一次载入，避免对每个分组执行相关 EXISTS 子查询。
  const boardKeys = new Set<string>()
  try {
    for (const row of db.prepare('SELECT platform, source_id FROM current_board').all() as Array<Record<string, unknown>>) {
      boardKeys.add(`${String(row.platform ?? '')}\u0000${String(row.source_id ?? '')}`)
    }
  } catch {
    // 旧测试库可能没有 current_board 视图
  }

  // SQLite bare-column aggregate: unqualified columns come from the row holding MAX(seq).
  // 先在仅观测表上按 (topic, source) 聚合，再对 1 万分组做元数据 JOIN，避免对 4 万原始行逐一 JOIN。
  const latestRows = db.prepare(`
    SELECT g.topic_id, g.source_id, g.board, g.kind, g.title, g.excerpt, g.published_at, g.time_basis,
           g.rank, g.observed_at, g.latest_seq, g.boards,
           s.article_cached, s.source_label AS label, s.platform AS platform, s.source_label AS source_label, s.region AS region,
           s.first_seen_at AS first_seen_at, s.last_seen_at AS last_seen_at,
           s.consecutive_runs AS consecutive_runs, ${deniedBoards.length ? 'g.rank_delta' : 's.rank_delta'} AS rank_delta,
           tp.category AS category, tp.headline AS topic_headline, tp.neutral_summary AS topic_summary, tp.tags_json AS topic_tags_json,
           tp.ai_circle_tier AS ai_circle_tier, tp.ai_tags_json AS topic_ai_tags_json,
           tp.culture_tags_json AS topic_culture_tags_json
    FROM (
      SELECT o.topic_id, o.source_id, o.board, o.kind, o.title, o.excerpt, o.published_at, o.time_basis,
             o.rank, o.rank_delta, o.observed_at, MAX(o.seq) AS latest_seq,
             ${includeSourceKeys ? 'JSON_GROUP_ARRAY(DISTINCT o.board)' : 'NULL'} AS boards
      FROM topic_observations o
      ${topicJoin}
      WHERE o.observed_at >= ? AND o.observed_at <= ? AND (${scope.sql}) ${allowedBoard}
      GROUP BY o.topic_id, o.source_id
    ) g
    LEFT JOIN sources s ON s.id = g.source_id
    LEFT JOIN topics tp ON tp.id = g.topic_id
  `).all(windowStart, nowIso, ...scope.values, ...ruleArgs) as Array<Record<string, unknown>>

  for (const raw of latestRows) {
    raw.on_board = boardKeys.has(`${String(raw.board ?? '')}\u0000${String(raw.source_id ?? '')}`) ? 1 : 0
    const aggregate = map.get(String(raw.topic_id))
    if (!aggregate) continue
    if (!aggregate.headline) {
      aggregate.headline = String(raw.topic_headline ?? raw.title)
      aggregate.summary = String(raw.topic_summary ?? raw.excerpt ?? '')
      aggregate.tags = parseJsonStringArray(raw.topic_tags_json)
      aggregate.aiCircleTier = raw.ai_circle_tier ? String(raw.ai_circle_tier) : undefined
      aggregate.aiTagsJson = String(raw.topic_ai_tags_json ?? '[]')
      aggregate.cultureTagsJson = String(raw.topic_culture_tags_json ?? '[]')
      aggregate.category = raw.category ? String(raw.category) as TopicCategory : undefined
    }
    aggregate.rows.push(mapLatestRow(raw))
  }
  for (const aggregate of map.values()) {
    if (affectedTopicIds.has(aggregate.topicId)) {
      const remaining = [...aggregate.rows].sort((a, b) => b.observedAt.localeCompare(a.observedAt) || a.sourceId.localeCompare(b.sourceId))
      const projected = projectCurationTopicText(aggregate.headline, aggregate.tags, remaining)
      aggregate.headline = projected.headline
      aggregate.summary = projected.neutralSummary
      aggregate.tags = projected.tags
    }
    if (!aggregate.headline) aggregate.headline = aggregate.rows[0]?.title ?? aggregate.topicId
    if (!aggregate.summary) aggregate.summary = aggregate.rows[0]?.excerpt ?? ''
  }
  return map
}

export function aggregateMatchesSubtag(aggregate: TopicAggregate, category: TopicCategory, subtag: string, nowMs: number): boolean {
  if (isKeywordSubtagCategory(category)) {
    const text = [aggregate.headline, aggregate.summary, ...aggregate.rows.flatMap((row) => [row.title, row.excerpt])].join(' ')
    return isMatchingKeywordSubtag(category, subtag, normalizeMatchText(text))
  }
  if (category === 'hot') {
    if (subtag === 'domestic') return aggregate.rows.some((row) => row.region === 'cn')
    if (subtag === 'global') return aggregate.rows.some((row) => row.region === 'en' || row.region === 'global')
    if (subtag === 'breaking') {
      const age = nowMs - Date.parse(aggregate.metrics.latestObservedAt)
      return age >= 0 && age <= 2 * 3_600_000
    }
    if (subtag !== 'cross-platform') return false
    const platforms = new Set(aggregate.rows.map((row) => platformKeyOf(row.platform || 'rss', row.sourceLabel ?? row.label)))
    return platforms.size >= 2
  }
  if (category === 'ai') {
    if (parseJsonStringArray(aggregate.aiTagsJson).includes(subtag)) return true
    return classifyAiCircle({ title: aggregate.headline, excerpt: aggregate.summary, category: 'ai' }).aiTags.some((tag) => tag === subtag)
  }
  if (category === 'culture') {
    if (parseJsonStringArray(aggregate.cultureTagsJson).includes(subtag)) return true
    const text = [aggregate.headline, aggregate.summary, ...aggregate.rows.flatMap((row) => [row.title, row.excerpt])].join(' ')
    return detectCultureSubtags(text).some((tag) => tag === subtag)
  }
  return false
}

export function aggregateLifecycleBadges(aggregate: TopicAggregate, nowMs: number) {
  const seenTimes = aggregate.rows
    .map((row) => Date.parse(row.firstSeenAt ?? row.observedAt))
    .filter((value) => Number.isFinite(value))
  const firstSeenAt = seenTimes.length ? new Date(Math.min(...seenTimes)).toISOString() : undefined
  return computeClusterLifecycleBadges({
    firstSeenAt,
    sources: aggregate.rows.map((row) => ({
      platform: row.platform || 'rss',
      sourceLabel: row.sourceLabel ?? row.label,
      firstSeenAt: row.firstSeenAt ?? row.observedAt,
      lastSeenAt: row.lastSeenAt,
      consecutiveRuns: row.consecutiveRuns,
      rankDelta: row.rankDelta,
      publishedAt: row.publishedAt,
    })),
  }, nowMs)
}

export type HeadlineCandidate = {
  entry: FrontPageEntry
  score: number
  latestAt: string
}

type RevisionStat = { revisionCount: number; lastRevisionAt?: string }

export function loadRevisionStats(db: DatabaseSync, curation: Curation): Map<string, RevisionStat> {
  const map = new Map<string, RevisionStat>()
  const rows = (curation.mutedBoards.size
    ? db.prepare(`SELECT topic_id, count(*) AS revision_count, max(observed_at) AS last_revision_at
         FROM report_revisions WHERE board NOT IN (SELECT value FROM json_each(?)) GROUP BY topic_id`).all(JSON.stringify([...curation.mutedBoards]))
    : db.prepare('SELECT topic_id, revision_count, last_revision_at FROM report_revision_stats').all()) as Array<Record<string, unknown>>
  for (const row of rows) {
    map.set(String(row.topic_id), {
      revisionCount: Number(row.revision_count ?? 0),
      ...(row.last_revision_at ? { lastRevisionAt: String(row.last_revision_at) } : {}),
    })
  }
  return map
}

function headlineContentKey(title: string, excerpt: string): string {
  return `${title.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, '')}|${excerpt.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, '')}`
}

export function headlineScore(
  aggregate: TopicAggregate,
  windowStart: string,
  nowMs: number,
  stats: RevisionStat | undefined,
  reprintGroupBySource?: ReadonlyMap<string, string>,
  preferEditorial = false,
): HeadlineCandidate {
  const onBoard = aggregate.rows.filter((row) => row.onBoard)
  const selected = onBoard.length ? onBoard : aggregate.rows
  const contentKeys = new Set<string>()
  const platforms = new Set<string>()
  let bestRank: number | undefined
  let latestObservedAt = ''
  for (const row of selected) {
    platforms.add(row.platform)
    const reprintKey = reprintGroupBySource?.get(row.sourceId)
    contentKeys.add(reprintKey || headlineContentKey(row.title, row.excerpt || row.title))
    if (row.rank != null && row.rank > 0 && (bestRank === undefined || row.rank < bestRank)) bestRank = row.rank
    if (row.observedAt > latestObservedAt) latestObservedAt = row.observedAt
  }
  const { version, hasDiscovered: newEvent, hasTitle: contentUpdated, surgeDelta, latestObservedAt: topicLatest } = aggregate.metrics
  if (topicLatest > latestObservedAt) latestObservedAt = topicLatest

  const revisionCount = stats?.revisionCount ?? 0
  const latestRevisionAt = stats?.lastRevisionAt ?? latestObservedAt
  const effectiveUpdate = newEvent || (revisionCount > 1 && contentUpdated)

  const score = scoreFrontPageHeadline({
    coverageCount: contentKeys.size,
    bestRank,
    nowMs,
    latestRevisionMs: Date.parse(latestRevisionAt),
    effectiveUpdate,
    surgeDelta,
  })

  const reasons: FrontPageReason[] = []
  if (platforms.size >= 2) reasons.push({ kind: 'platforms', count: platforms.size })
  if (bestRank != null && bestRank <= 10) reasons.push({ kind: 'topRank', rank: bestRank })
  if (surgeDelta >= 3) reasons.push({ kind: 'rankRise', delta: surgeDelta })
  if (effectiveUpdate && reasons.length < 2) reasons.push({ kind: 'newEvent' })
  if (!reasons.length) reasons.push({ kind: 'updated' })

  return {
    score: Number((score * editorialWeight(aggregate.rows, preferEditorial)).toFixed(6)),
    latestAt: latestObservedAt || windowStart,
    entry: {
      kind: 'headline',
      topicId: aggregate.topicId,
      headline: aggregate.headline,
      category: aggregate.category,
      version,
      latestObservedAt: latestObservedAt || windowStart,
      reasons,
    },
  }
}

export type ChangeCandidate = {
  entry: FrontPageEntry
  focused: boolean
  observedAt: string
}

export function mapRevision(row: Record<string, unknown>): RevisionInput {
  return {
    id: Number(row.id),
    topicId: String(row.topic_id),
    sourceId: String(row.source_id),
    label: String(row.label ?? row.source_id),
    observedAt: String(row.observed_at),
    title: String(row.title),
    excerpt: String(row.excerpt ?? ''),
    url: String(row.url),
    publishedAt: row.published_at ? String(row.published_at) : undefined,
    timeBasis: parseTimeBasis(row.time_basis),
  }
}

const KIND_PRIORITY: Record<DifferenceKind, number> = { number: 0, date: 1, status: 2 }

export function topicChangeCandidate(
  aggregate: TopicAggregate, allRevisions: RevisionInput[], excluded: ReadonlySet<string>, windowStart: string,
  focused: boolean, labelFor: (sourceId: string) => string,
): ChangeCandidate[] {
  const revisions = allRevisions.filter((revision) => !excluded.has(revision.sourceId))
  if (revisions.length < 2) return []

  const found = new Map<string, { diff: ReportDifference; observedAt: string }>()
  const record = (before: RevisionInput, after: RevisionInput) => {
    if (after.observedAt < windowStart) return
    if (Date.parse(after.observedAt) < Date.parse(before.observedAt)) return
    const pairs = diffRevisionPair(before, after)
    if (!pairs.length) return
    const labelledBefore = { ...before, label: labelFor(before.sourceId) }
    const labelledAfter = { ...after, label: labelFor(after.sourceId) }
    for (const pair of pairs) {
      const difference = buildReportDifference(labelledBefore, labelledAfter, pair)
      const dedupeKey = `${difference.kind}|${difference.key}|${pair.beforeValue}|${pair.afterValue}`
      const existing = found.get(dedupeKey)
      if (!existing || difference.observedAt > existing.observedAt) found.set(dedupeKey, { diff: difference, observedAt: difference.observedAt })
    }
  }

  const bySource = new Map<string, RevisionInput[]>()
  for (const revision of revisions) {
    const list = bySource.get(revision.sourceId) ?? []
    list.push(revision)
    bySource.set(revision.sourceId, list)
  }
  const latestPerSource: RevisionInput[] = []
  for (const list of bySource.values()) {
    for (let i = 1; i < list.length; i += 1) record(list[i - 1], list[i])
    latestPerSource.push(list[list.length - 1])
  }
  // 同题新稿：仅比较不同来源的最近版本（限制组合数量，避免 O(n²) 放大）。
  const recentLatest = latestPerSource.slice(0, 8)
  for (let i = 0; i < recentLatest.length; i += 1) {
    for (let j = i + 1; j < recentLatest.length; j += 1) {
      const a = recentLatest[i]
      const b = recentLatest[j]
      const earlier = Date.parse(a.observedAt) <= Date.parse(b.observedAt) ? a : b
      const later = earlier === a ? b : a
      record(earlier, later)
    }
  }

  const best = [...found.values()]
    .sort((a, b) => KIND_PRIORITY[a.diff.kind] - KIND_PRIORITY[b.diff.kind] || b.observedAt.localeCompare(a.observedAt) || a.diff.id.localeCompare(b.diff.id))[0]
  if (!best) return []
  const reasonKind = best.diff.kind === 'number' ? 'numberChange' : best.diff.kind === 'date' ? 'dateChange' : 'statusChange'
  return [{
    focused,
    observedAt: best.observedAt,
    entry: {
      kind: 'change',
      topicId: aggregate.topicId,
      headline: aggregate.headline,
      category: aggregate.category,
      version: topicVersion(aggregate),
      latestObservedAt: best.observedAt,
      reasons: [{ kind: reasonKind }],
      difference: best.diff,
    },
  }]
}

export function readTopicIds(db: DatabaseSync): Set<string> {
  const ids = new Set<string>()
  try {
    const rows = db.prepare("SELECT item_key FROM read_items WHERE item_key LIKE 'topic:%'").all() as Array<Record<string, unknown>>
    for (const row of rows) ids.add(String(row.item_key).slice('topic:'.length))
  } catch {
    // read_items may be absent in minimal test schemas
  }
  return ids
}

type RumorStateRow = {
  effectiveState: string
  beforeSourceId?: string
  beforeSnippet?: string
  afterSourceId?: string
  afterSnippet?: string
  transitionedAt?: string
}

export function loadReprintGroupMap(db: DatabaseSync): Map<string, string> {
  const map = new Map<string, string>()
  try {
    const rows = db.prepare('SELECT source_id, reprint_group_key FROM source_provenance WHERE reprint_group_key IS NOT NULL').all() as Array<Record<string, unknown>>
    for (const row of rows) {
      if (row.source_id && row.reprint_group_key) map.set(String(row.source_id), String(row.reprint_group_key))
    }
  } catch {
    // 兼容未迁移到 v17 的最小测试库
  }
  return map
}

export function loadRumorStateMap(db: DatabaseSync): Map<string, RumorStateRow> {
  const map = new Map<string, RumorStateRow>()
  try {
    const rows = db.prepare(`
      SELECT topic_id, COALESCE(user_override_state, auto_state) AS effective_state,
             before_source_id, before_snippet, after_source_id, after_snippet, transitioned_at
      FROM topic_rumor_state
    `).all() as Array<Record<string, unknown>>
    for (const row of rows) {
      map.set(String(row.topic_id), {
        effectiveState: String(row.effective_state ?? 'none'),
        beforeSourceId: row.before_source_id ? String(row.before_source_id) : undefined,
        beforeSnippet: row.before_snippet ? String(row.before_snippet) : undefined,
        afterSourceId: row.after_source_id ? String(row.after_source_id) : undefined,
        afterSnippet: row.after_snippet ? String(row.after_snippet) : undefined,
        transitionedAt: row.transitioned_at ? String(row.transitioned_at) : undefined,
      })
    }
  } catch {
    // 兼容未迁移到 v17 的最小测试库
  }
  return map
}

