/**
 * Stage A3 D4 — R17 deterministic front page + verifiable report-diff + R15 lifecycle badges
 * for GlassNews Mobile. Zero-AI, fully local, no network egress.
 */
import {
  buildReportDifference,
  computeClusterLifecycleBadges,
  diffRevisionPair,
  parseDifferenceId,
  scoreFrontPageHeadline,
  sha256Hex,
  type RevisionInput,
} from '@/core'
import type { TimeBasis, TopicCategory } from '@/contracts/glassnews'
import type {
  FrontPageCoverage,
  FrontPageEntry,
  FrontPageOverview,
  FrontPageReason,
  ReportDifference,
} from '@/contracts/front-page'
import { mapWithConcurrency } from '@/core/map-with-concurrency'
import type {
  MobileReportRevisionRow,
  MobileRepository,
  MobileSourceRow,
  MobileSourceRankHistoryRow,
  MobileTimeBasis,
} from '@/mobile/storage'

const DAY_MS = 24 * 3_600_000

function toContractTimeBasis(basis: MobileTimeBasis): TimeBasis {
  if (basis === 'published') return 'source-published'
  if (basis === 'source_updated') return 'source-updated'
  return 'unknown'
}

function revisionToInput(rev: MobileReportRevisionRow): RevisionInput {
  return {
    id: rev.id,
    topicId: rev.topic_id,
    sourceId: rev.source_id,
    label: rev.label,
    observedAt: rev.observed_at,
    title: rev.title,
    excerpt: rev.excerpt,
    url: rev.url,
    publishedAt: rev.published_at ?? undefined,
    timeBasis: toContractTimeBasis(rev.time_basis),
  }
}

function contentHashOf(title: string, excerpt: string): string {
  return sha256Hex(`${title}\n${excerpt}`).slice(0, 24)
}

function groupByTopic<T extends { topic_id: string }>(rows: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const group = groups.get(row.topic_id)
    if (group) group.push(row)
    else groups.set(row.topic_id, [row])
  }
  return groups
}

// IndexedDB implements topic lookups by reading the entire store. Read each table once.
async function readFrontPageData(repo: MobileRepository) {
  const [topics, links, sources, revisions, ranks] = await Promise.all([
    repo.listTopics(),
    repo.listTopicSources(),
    repo.listSources(),
    repo.listReportRevisions(),
    repo.listSourceRankHistory(),
  ])
  return {
    topics,
    links: groupByTopic(links),
    sourceById: new Map(sources.map((s) => [s.id, s])),
    revisionsByTopic: groupByTopic(revisions),
    ranksByTopic: groupByTopic(ranks),
  }
}

/**
 * Append `report_revisions` for genuinely-changed reports and `source_rank_history` rank snapshots
 * after each `syncMobileAll`. Conservative: a revision is appended only when title/excerpt hash or
 * trusted publish time changes; identical consecutive syncs never append (R17 time honest).
 */
export async function recordMobileReportRevisions(
  repo: MobileRepository,
  nowIso: string = new Date().toISOString(),
): Promise<{ revisions: number; rankSnapshots: number }> {
  const { topics, links, sourceById, revisionsByTopic, ranksByTopic } = await readFrontPageData(repo)
  const pendingRevisions: Array<Omit<MobileReportRevisionRow, 'id'>> = []
  const pendingRanks: Array<Omit<MobileSourceRankHistoryRow, 'id'>> = []

  // Keep insertion order deterministic across SQLite, IndexedDB and the memory driver.
  for (const topic of topics) {
    const previous = new Map((revisionsByTopic.get(topic.id) ?? []).map((r) => [r.source_id, r]))
    const ranks = new Map((ranksByTopic.get(topic.id) ?? []).map((r) => [r.source_id, r]))
    for (const link of links.get(topic.id) ?? []) {
      const source = sourceById.get(link.source_id)
      if (!source) continue
      const hash = contentHashOf(source.title, source.excerpt)
      const last = previous.get(source.id)
      const published = source.time_basis === 'unknown' ? null : source.published_at
      if (!last || last.content_hash !== hash || last.time_basis !== source.time_basis || last.published_at !== published) {
        pendingRevisions.push({
          topic_id: topic.id,
          source_id: source.id,
          label: source.source_label,
          url: source.url,
          title: source.title,
          excerpt: source.excerpt,
          observed_at: source.captured_at,
          published_at: published,
          time_basis: source.time_basis,
          content_hash: hash,
          created_at: nowIso,
        })
      }
      const prior = ranks.get(source.id)
      if (source.source_rank == null || prior?.captured_at === source.captured_at) continue
      pendingRanks.push({
        topic_id: topic.id,
        source_id: source.id,
        platform: source.platform,
        rank: source.source_rank,
        rank_delta: prior?.rank == null ? 0 : prior.rank - source.source_rank,
        captured_at: source.captured_at,
      })
    }
  }

  await mapWithConcurrency(pendingRevisions, 1, (row) => repo.insertReportRevision(row))
  await mapWithConcurrency(pendingRanks, 1, (row) => repo.upsertSourceRankHistory(row))
  return { revisions: pendingRevisions.length, rankSnapshots: pendingRanks.length }
}

interface TopicAggregate {
  topicId: string
  headline: string
  category: string
  sources: MobileSourceRow[]
  revisions: MobileReportRevisionRow[]
  bestRank: number | null
  surgeDelta: number
  latestUpdatedMs: number
  version: number
  effectiveUpdate: boolean
  effectiveState: string
  badges: ReturnType<typeof computeClusterLifecycleBadges>
}

async function aggregateTopics(repo: MobileRepository, nowMs: number): Promise<TopicAggregate[]> {
  const [{ topics, links, sourceById, revisionsByTopic, ranksByTopic }, rumorStates] = await Promise.all([
    readFrontPageData(repo),
    repo.listTopicRumorStates(),
  ])
  const rumorByTopic = new Map(rumorStates.map((r) => [r.topic_id, r]))
  const result: TopicAggregate[] = []

  for (const topic of topics) {
    const topicSources = (links.get(topic.id) ?? [])
      .map((l) => sourceById.get(l.source_id))
      .filter((s): s is MobileSourceRow => Boolean(s))
    if (topicSources.length === 0) continue
    const revisions = revisionsByTopic.get(topic.id) ?? []
    const bestRank = topicSources.reduce<number | null>((min, s) => {
      if (s.source_rank == null) return min
      return min == null ? s.source_rank : Math.min(min, s.source_rank)
    }, null)
    const rankHistory = ranksByTopic.get(topic.id) ?? []
    const surgeDelta = rankHistory.reduce((max, h) => Math.max(max, h.rank_delta), 0)
    const latestRevisionMs = revisions.reduce((max, r) => {
      const t = Date.parse(r.observed_at)
      return Number.isFinite(t) ? Math.max(max, t) : max
    }, Date.parse(topic.updated_at) || nowMs)
    const effectiveUpdate = hasEffectiveUpdate(revisions)
    const version = revisions.reduce((max, r) => Math.max(max, r.id), 0)
    const rumorState = rumorByTopic.get(topic.id)?.effective_state ?? 'none'
    const badges = computeClusterLifecycleBadges(
      {
        firstSeenAt: rankHistory[0]?.captured_at,
        sources: topicSources.map((s) => ({
          id: s.id,
          platform: s.platform,
          sourceLabel: s.source_label,
          firstSeenAt: s.captured_at,
          lastSeenAt: s.captured_at,
          rankDelta: bestRank != null && s.source_rank != null ? Math.max(0, bestRank - s.source_rank) : 0,
          publishedAt: s.published_at ?? undefined,
        })),
      },
      nowMs,
    )
    result.push({
      topicId: topic.id,
      headline: topic.headline,
      category: topic.category,
      sources: topicSources,
      revisions,
      bestRank,
      surgeDelta,
      latestUpdatedMs: latestRevisionMs,
      version,
      effectiveUpdate,
      effectiveState: rumorState,
      badges,
    })
  }
  return result
}

function hasEffectiveUpdate(revisions: MobileReportRevisionRow[]): boolean {
  if (revisions.length < 2) return false
  const last = revisions[revisions.length - 1]
  return revisions.some((r) => r.id !== last.id && r.content_hash === last.content_hash) === false
}

/**
 * Build the deterministic R17 front-page overview (≤3 headlines + ≤2 verifiable changes).
 * Pure `unverified` rumors are excluded from headlines. Deterministic weight:
 * dedup coverage 35% / rank 30% / freshness 20% / rank-rise 15%.
 */
export async function buildMobileFrontPageOverview(
  repo: MobileRepository,
  options: { now?: Date; windowHours?: number } = {},
): Promise<FrontPageOverview> {
  const now = options.now ?? new Date()
  const nowMs = now.getTime()
  const nowIso = now.toISOString()
  const windowHours = options.windowHours ?? 24
  const [aggs, adapterStates] = await Promise.all([aggregateTopics(repo, nowMs), repo.listAdapterStates()])

  const scored = aggs
    .map((a) => ({
      agg: a,
      score: scoreFrontPageHeadline({
        coverageCount: a.sources.length,
        bestRank: a.bestRank,
        nowMs,
        latestRevisionMs: a.latestUpdatedMs,
        effectiveUpdate: a.effectiveUpdate,
        surgeDelta: a.surgeDelta,
      }),
    }))
    .sort(
      (x, y) =>
        y.score - x.score ||
        y.agg.latestUpdatedMs - x.agg.latestUpdatedMs ||
        x.agg.topicId.localeCompare(y.agg.topicId),
    )

  const headlineAggs = scored
    .filter((s) => s.agg.effectiveState !== 'unverified')
    .slice(0, 3)
    .map((s) => s.agg)

  const headlines: FrontPageEntry[] = headlineAggs.map((a) => {
    const reasons: FrontPageReason[] = []
    if (a.sources.length > 1) reasons.push({ kind: 'platforms', count: new Set(a.sources.map((s) => s.source_label || s.platform)).size })
    if (a.bestRank != null) reasons.push({ kind: 'topRank', rank: a.bestRank })
    if (a.surgeDelta > 0) reasons.push({ kind: 'rankRise', delta: a.surgeDelta })
    if (a.effectiveUpdate) reasons.push({ kind: 'updated' })
    if (a.badges.includes('new')) reasons.push({ kind: 'newEvent' })
    return {
      kind: 'headline',
      topicId: a.topicId,
      headline: a.headline,
      category: a.category as TopicCategory,
      version: a.version,
      latestObservedAt: new Date(a.latestUpdatedMs).toISOString(),
      reasons,
    }
  })

  const headlineIds = new Set(headlines.map((h) => h.topicId))
  const changes: FrontPageEntry[] = []
  for (const a of scored.map((s) => s.agg)) {
    if (changes.length >= 2) break
    if (headlineIds.has(a.topicId)) continue
    const diff = firstDifference(a.revisions)
    if (!diff) continue
    changes.push({
      kind: 'change',
      topicId: a.topicId,
      headline: a.headline,
      category: a.category as TopicCategory,
      version: a.version,
      latestObservedAt: diff.observedAt,
      reasons: [{ kind: diff.kind === 'number' ? 'numberChange' : diff.kind === 'date' ? 'dateChange' : 'statusChange' }],
      difference: diff,
    })
    headlineIds.add(a.topicId)
  }

  const successful = adapterStates.filter((s) => Boolean(s.last_success_at))
  const failed = adapterStates.filter((s) => Boolean(s.last_error) && s.consecutive_failures > 0)
  const lastSuccessfulAt = successful.reduce<string | undefined>((max, s) => {
    const v = s.last_success_at ?? undefined
    return v && (!max || v > max) ? v : max
  }, undefined)
  const stale = !lastSuccessfulAt || Date.parse(lastSuccessfulAt) < nowMs - DAY_MS
  const coverage: FrontPageCoverage = {
    windowHours,
    successfulBoards: successful.length,
    failedBoards: failed.length,
    lastSuccessfulAt,
    partial: failed.length > 0 && successful.length > 0,
    stale,
  }

  return {
    generatedAt: nowIso,
    hasHistory: aggs.some((a) => a.revisions.length > 0),
    headlines,
    changes,
    coverage,
  }
}

function firstDifference(revisions: MobileReportRevisionRow[]): ReportDifference | null {
  const bySource = new Map<string, MobileReportRevisionRow[]>()
  for (const rev of revisions) {
    const list = bySource.get(rev.source_id) ?? []
    list.push(rev)
    bySource.set(rev.source_id, list)
  }
  for (const list of bySource.values()) {
    if (list.length < 2) continue
    const before = list[list.length - 2]
    const after = list[list.length - 1]
    const diffs = diffRevisionPair(revisionToInput(before), revisionToInput(after))
    if (diffs.length > 0) {
      return buildReportDifference(revisionToInput(before), revisionToInput(after), diffs[0])
    }
  }
  return null
}

/** All verifiable differences for a topic (each回溯前后版本原句与来源链接). */
export async function getMobileTopicDifferences(
  repo: MobileRepository,
  topicId: string,
): Promise<ReportDifference[]> {
  const revisions = await repo.listReportRevisions(topicId)
  const bySource = new Map<string, MobileReportRevisionRow[]>()
  for (const rev of revisions) {
    const list = bySource.get(rev.source_id) ?? []
    list.push(rev)
    bySource.set(rev.source_id, list)
  }
  const out: ReportDifference[] = []
  for (const list of bySource.values()) {
    for (let i = 1; i < list.length; i += 1) {
      const before = list[i - 1]
      const after = list[i]
      const diffs = diffRevisionPair(revisionToInput(before), revisionToInput(after))
      for (const d of diffs) out.push(buildReportDifference(revisionToInput(before), revisionToInput(after), d))
    }
  }
  return out
}

/** Resolve a single difference by id (only if both revisions still exist locally). */
export async function getMobileReportDifference(
  repo: MobileRepository,
  topicId: string,
  differenceId: string,
): Promise<ReportDifference | null> {
  const parsed = parseDifferenceId(differenceId)
  if (!parsed || parsed.topicId !== topicId) return null
  const diffs = await getMobileTopicDifferences(repo, topicId)
  return diffs.find((d) => d.id === differenceId) ?? null
}
