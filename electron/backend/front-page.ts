import type { DatabaseSync } from 'node:sqlite'
import type { FrontPageEntry, FrontPageQuery, FrontPageOverview, ReportDifference } from '../../src/contracts/front-page'
import { readTrackedTopicIdsFromWorkspace } from './briefing'
import { withoutMergedTopics } from './merged-topics'
import { progressScope } from './progress'
import { parseTimeBasis } from './report-history'
import { buildReportDifference, diffRevisionPair, parseDifferenceId, type RevisionInput } from './report-diff'
import { platformKeyOf } from '../../src/core/report-diff-pure'
import { hasSurgingEvidence } from '../../src/core/state-honesty-pure'

import { areCurationSourcesDemoted, prepareCurationKeywordMatch } from '../../src/core/personal-curation-pure'
import { asRecord } from '../desktop-settings'
import { curatedTopicScope, frontPageCuration, sourceIsMuted } from './front-page-curation'

import {
  WINDOW_HOURS,
  DAY_MS,
  MAX_ENTRIES,
  MAX_CHANGES,
  CATEGORY_CAP,
  type TopicAggregate,
  topicVersion,
  loadCoverage,
  loadTopicAggregates,
  aggregateMatchesSubtag,
  aggregateLifecycleBadges,
  type HeadlineCandidate,
  loadRevisionStats,
  headlineScore,
  type ChangeCandidate,
  mapRevision,
  topicChangeCandidate,
  readTopicIds,
  loadReprintGroupMap,
  loadRumorStateMap
} from './front-page-scoring'

export function buildFrontPageOverview(
  db: DatabaseSync,
  settings: unknown,
  query: FrontPageQuery = {},
  now = new Date(),
  personalCuration = true,
): FrontPageOverview {
  const nowMs = now.getTime()
  const windowStart = new Date(nowMs - WINDOW_HOURS * 3_600_000).toISOString()
  const nowIso = now.toISOString()
  const curation = frontPageCuration(settings, query, personalCuration)
  const root = asRecord(settings)
  const sources = asRecord(root.sources)
  const wordList = (raw: unknown) => Array.isArray(raw) ? raw.slice(0, 100).filter((word): word is string => typeof word === 'string') : []
  const mutedWords = wordList(sources.mutedKeywords)
  const boostWords = wordList(sources.boostKeywords)
  const matchKeywords = personalCuration && (mutedWords.length > 0 || boostWords.length > 0)
    ? prepareCurationKeywordMatch(mutedWords, boostWords) : undefined
  // The general progress scope applies word exclusions per observation. The front page
  // instead matches the retained whole topic, like the live wire and the new title chips.
  const scope = curatedTopicScope(progressScope(personalCuration ? { ...root, sources: { ...sources, mutedKeywords: [] } } : settings,
    { category: query.category, track: query.track }, false, db), curation)
  scope.sql += ` AND (${withoutMergedTopics(db, 'o.topic_id')})`
  const coverage = loadCoverage(db, windowStart, nowMs, curation)
  const hasHistory = Boolean(db.prepare(
    "SELECT 1 FROM observation_runs WHERE status IN ('success', 'unchanged') AND observed_at < ? AND board NOT IN (SELECT value FROM json_each(?)) LIMIT 1",
  ).get(windowStart, JSON.stringify([...curation.mutedBoards])))
  const aggregates = loadTopicAggregates(db, scope, windowStart, nowIso, nowMs, curation)
  const boostedTopics = new Set<string>()
  const demotedTopics = new Set<string>()
  if (matchKeywords) for (const [topicId, aggregate] of aggregates) {
    const { muted, boosted } = matchKeywords({
      headline: aggregate.headline, neutralSummary: aggregate.summary, tags: aggregate.tags, sources: aggregate.rows,
    })
    if (muted) aggregates.delete(topicId)
    else if (boosted) boostedTopics.add(topicId)
  }
  if (curation.demoted.size) {
    for (const [topicId, aggregate] of aggregates) {
      if (areCurationSourcesDemoted(aggregate.rows, curation.demoted, curation.muted)) demotedTopics.add(topicId)
    }
  }
  // R29：头版跟随当前列表筛选条件动态重算（泛 AI / 地区 / 生命周期 / 子标签 / 仅看未读）。
  if (query.category === 'ai' && query.includeBroadAi !== true) {
    for (const [topicId, aggregate] of aggregates) {
      if (aggregate.aiCircleTier === 'broad') aggregates.delete(topicId)
    }
  }
  if (query.regionFilter === 'cn' || query.regionFilter === 'en') {
    const region = query.regionFilter
    for (const [topicId, aggregate] of aggregates) {
      aggregate.rows = aggregate.rows.filter((row) => row.region === region)
      if (aggregate.rows.length === 0) aggregates.delete(topicId)
    }
  }
  if (query.lifecycleFilter && query.lifecycleFilter !== 'all') {
    for (const [topicId, aggregate] of aggregates) {
      const badges = aggregateLifecycleBadges(aggregate, nowMs)
      const maxRankDelta = Math.max(0, ...aggregate.rows.map((row) => Number(row.rankDelta ?? 0)))
      const platforms = new Set(aggregate.rows.map((row) => platformKeyOf(row.platform || 'rss', row.sourceLabel ?? row.label)))
      const keep = query.lifecycleFilter === 'new'
        ? badges.includes('new')
        : query.lifecycleFilter === 'surging'
          ? hasSurgingEvidence({ lifecycleBadges: badges, maxRankDelta })
          : platforms.size >= 2
      if (!keep) aggregates.delete(topicId)
    }
  }
  if (query.subfilter && query.subfilter !== 'all' && query.category) {
    const subfilter = query.subfilter
    for (const [topicId, aggregate] of aggregates) {
      if (!aggregateMatchesSubtag(aggregate, query.category, subfilter, nowMs)) aggregates.delete(topicId)
    }
  }
  if (query.unreadOnly === true) {
    const readTopics = readTopicIds(db)
    for (const id of query.readTopicIds ?? []) readTopics.add(id)
    for (const readId of readTopics) aggregates.delete(readId)
  }
  const stats = loadRevisionStats(db, curation)
  const reprintGroupMap = loadReprintGroupMap(db)
  const rumorStateMap = loadRumorStateMap(db)
  const headlines: HeadlineCandidate[] = []
  for (const aggregate of aggregates.values()) {
    const rumorState = rumorStateMap.get(aggregate.topicId)
    // R18: 未证实传闻隔离，不进入头版要闻
    if (rumorState?.effectiveState === 'unverified') continue
    headlines.push(headlineScore(aggregate, windowStart, nowMs, stats.get(aggregate.topicId), reprintGroupMap, asRecord(root.reading).preferEditorialOverHotboard === true))
  }
  headlines.sort((a, b) => Number(boostedTopics.has(b.entry.topicId)) - Number(boostedTopics.has(a.entry.topicId))
    || b.score - a.score || b.latestAt.localeCompare(a.latestAt) || a.entry.topicId.localeCompare(b.entry.topicId))

  const changes: ChangeCandidate[] = []
  let lowPriorityChanges = 0
  function hasOpenChangeSlot(topicId: string) {
    return (demotedTopics.has(topicId) ? lowPriorityChanges : changes.length - lowPriorityChanges) < MAX_ENTRIES
  }
  function addChange(candidate: ChangeCandidate) {
    if (!hasOpenChangeSlot(candidate.entry.topicId)) return
    changes.push(candidate)
    if (demotedTopics.has(candidate.entry.topicId)) lowPriorityChanges += 1
  }
  if (hasHistory) {
    const tracked = new Set(readTrackedTopicIdsFromWorkspace(db))
    const readTopics = readTopicIds(db)
    const lookupStart = new Date(nowMs - (WINDOW_HOURS * 3_600_000 + 2 * DAY_MS)).toISOString()
    const revisionRows = db.prepare(`
      SELECT r.* FROM report_revisions r
      WHERE r.observed_at >= ? AND r.observed_at <= ? AND r.board NOT IN (SELECT value FROM json_each(?))
      ORDER BY r.id ASC
    `).all(lookupStart, nowIso, JSON.stringify([...curation.mutedBoards])) as Array<Record<string, unknown>>
    const labelCache = new Map<string, string>()
    const labelStatement = db.prepare('SELECT COALESCE(source_label, platform) AS label FROM sources WHERE id = ?')
    const labelFor = (sourceId: string): string => {
      let label = labelCache.get(sourceId)
      if (label === undefined) {
        label = String((labelStatement.get(sourceId) as { label?: unknown } | undefined)?.label ?? sourceId)
        labelCache.set(sourceId, label)
      }
      return label
    }
    const revisionsByTopic = new Map<string, RevisionInput[]>()
    for (const row of revisionRows) {
      const topicId = String(row.topic_id)
      if (!aggregates.has(topicId)) continue
      const list = revisionsByTopic.get(topicId) ?? []
      list.push(mapRevision(row))
      revisionsByTopic.set(topicId, list)
    }
    const excludedByTopic = new Map<string, Set<string>>()
    for (const row of db.prepare('SELECT topic_id, source_id FROM evidence_exclusions').all() as Array<Record<string, unknown>>) {
      const topicId = String(row.topic_id)
      const set = excludedByTopic.get(topicId) ?? new Set<string>()
      set.add(String(row.source_id))
      excludedByTopic.set(topicId, set)
    }
    const pending: Array<{ aggregate: TopicAggregate; revisions: RevisionInput[]; excluded: Set<string>; focused: boolean; latestAt: string }> = []
    for (const aggregate of aggregates.values()) {
      const revisions = revisionsByTopic.get(aggregate.topicId)
      if (!revisions || revisions.length < 2) continue
      const focused = Boolean(query.track) || tracked.has(aggregate.topicId) || readTopics.has(aggregate.topicId)
      pending.push({
        aggregate, revisions, excluded: excludedByTopic.get(aggregate.topicId) ?? new Set<string>(),
        focused, latestAt: revisions[revisions.length - 1]?.observedAt ?? '',
      })
    }
    pending.sort((a, b) => Number(demotedTopics.has(a.aggregate.topicId)) - Number(demotedTopics.has(b.aggregate.topicId))
      || Number(boostedTopics.has(b.aggregate.topicId)) - Number(boostedTopics.has(a.aggregate.topicId))
      || Number(b.focused) - Number(a.focused) || b.latestAt.localeCompare(a.latestAt) || a.aggregate.topicId.localeCompare(b.aggregate.topicId))
    for (const item of pending) {
      if (changes.length - lowPriorityChanges >= MAX_ENTRIES) break
      if (!hasOpenChangeSlot(item.aggregate.topicId)) continue
      for (const candidate of topicChangeCandidate(item.aggregate, item.revisions, item.excluded, windowStart, item.focused, labelFor)) addChange(candidate)
    }

    // R18: 24h 内发生传闻证实/辟谣转态且双向原句齐全时，允许进入头版变化位
    if (changes.length - lowPriorityChanges < MAX_ENTRIES) {
      const changedTopicIds = new Set(changes.map((c) => c.entry.topicId))
      const sourceMetaStmt = db.prepare('SELECT id, platform, url, title, excerpt, published_at, captured_at, time_basis, COALESCE(source_label, platform) AS label FROM sources WHERE id = ?')
      for (const aggregate of aggregates.values()) {
        if (changes.length - lowPriorityChanges >= MAX_ENTRIES) break
        if (changedTopicIds.has(aggregate.topicId) || !hasOpenChangeSlot(aggregate.topicId)) continue
        const rumor = rumorStateMap.get(aggregate.topicId)
        if (!rumor || (rumor.effectiveState !== 'confirmed' && rumor.effectiveState !== 'debunked')) continue
        if (!rumor.beforeSourceId || !rumor.afterSourceId || !rumor.beforeSnippet || !rumor.afterSnippet) continue
        if (!rumor.transitionedAt || rumor.transitionedAt < windowStart) continue
        const excluded = excludedByTopic.get(aggregate.topicId)
        if (excluded?.has(rumor.beforeSourceId) || excluded?.has(rumor.afterSourceId)) continue
        const bRow = sourceMetaStmt.get(rumor.beforeSourceId) as Record<string, unknown> | undefined
        const aRow = sourceMetaStmt.get(rumor.afterSourceId) as Record<string, unknown> | undefined
        if (!bRow || !aRow) continue
        if (sourceIsMuted(db, rumor.beforeSourceId, String(bRow.platform ?? ''), curation) ||
            sourceIsMuted(db, rumor.afterSourceId, String(aRow.platform ?? ''), curation)) continue
        const afterValue = rumor.effectiveState === 'debunked' ? 'debunked' : 'confirmed'
        const diff: ReportDifference = {
          id: `rumor:${aggregate.topicId}:${rumor.beforeSourceId}:${rumor.afterSourceId}:${afterValue}`,
          topicId: aggregate.topicId,
          kind: 'status',
          key: `rumor:${afterValue}`,
          sameSource: rumor.beforeSourceId === rumor.afterSourceId,
          observedAt: rumor.transitionedAt,
          before: {
            revisionId: 0,
            sourceId: rumor.beforeSourceId,
            label: String(bRow.label ?? rumor.beforeSourceId),
            url: String(bRow.url ?? ''),
            title: String(bRow.title ?? ''),
            excerpt: String(bRow.excerpt ?? ''),
            observedAt: String(bRow.captured_at ?? bRow.published_at ?? rumor.transitionedAt),
            publishedAt: bRow.published_at ? String(bRow.published_at) : undefined,
            timeBasis: parseTimeBasis(bRow.time_basis),
            snippet: rumor.beforeSnippet,
            value: 'unverified',
          },
          after: {
            revisionId: 0,
            sourceId: rumor.afterSourceId,
            label: String(aRow.label ?? rumor.afterSourceId),
            url: String(aRow.url ?? ''),
            title: String(aRow.title ?? ''),
            excerpt: String(aRow.excerpt ?? ''),
            observedAt: String(aRow.captured_at ?? aRow.published_at ?? rumor.transitionedAt),
            publishedAt: aRow.published_at ? String(aRow.published_at) : undefined,
            timeBasis: parseTimeBasis(aRow.time_basis),
            snippet: rumor.afterSnippet,
            value: afterValue,
          },
        }
        addChange({
          focused: Boolean(query.track) || tracked.has(aggregate.topicId) || readTopics.has(aggregate.topicId),
          observedAt: rumor.transitionedAt,
          entry: {
            kind: 'change',
            topicId: aggregate.topicId,
            headline: aggregate.headline,
            category: aggregate.category,
            version: topicVersion(aggregate),
            latestObservedAt: rumor.transitionedAt,
            reasons: [{ kind: 'statusChange' }],
            difference: diff,
          },
        })
      }
    }
  }

  const pickedHeadlines: FrontPageEntry[] = []
  const pickedChanges: FrontPageEntry[] = []
  const used = new Set<string>()
  const categoryCount = new Map<string, number>()

  const takeHeadline = (candidate: HeadlineCandidate, enforceCap: boolean): boolean => {
    if (used.has(candidate.entry.topicId)) return false
    const category = candidate.entry.category
    if (enforceCap && category && (categoryCount.get(category) ?? 0) >= CATEGORY_CAP) return false
    used.add(candidate.entry.topicId)
    if (category) categoryCount.set(category, (categoryCount.get(category) ?? 0) + 1)
    pickedHeadlines.push(candidate.entry)
    return true
  }
  const takeChange = (candidate: ChangeCandidate): boolean => {
    if (used.has(candidate.entry.topicId)) return false
    used.add(candidate.entry.topicId)
    pickedChanges.push(candidate.entry)
    return true
  }

  const atLimit = () => pickedHeadlines.length + pickedChanges.length >= MAX_ENTRIES
  function pickTier(tierHeadlines: HeadlineCandidate[], tierChanges: ChangeCandidate[]) {
    if (!hasHistory) {
      for (const candidate of tierHeadlines) {
        if (atLimit()) break
        takeHeadline(candidate, false)
      }
      return
    }
    for (const candidate of tierChanges) {
      if (atLimit() || pickedChanges.length >= MAX_CHANGES) break
      takeChange(candidate)
    }
    for (const enforceCap of [true, false]) {
      for (const candidate of tierHeadlines) {
        if (atLimit()) break
        takeHeadline(candidate, enforceCap)
      }
    }
    for (const candidate of tierChanges) {
      if (atLimit()) break
      takeChange(candidate)
    }
  }
  const heads = [[], []] as [HeadlineCandidate[], HeadlineCandidate[]]
  const diffs = [[], []] as [ChangeCandidate[], ChangeCandidate[]]
  for (const candidate of headlines) heads[demotedTopics.has(candidate.entry.topicId) ? 1 : 0].push(candidate)
  for (const candidate of changes) diffs[demotedTopics.has(candidate.entry.topicId) ? 1 : 0].push(candidate)
  pickTier(heads[0], diffs[0])
  if (!atLimit()) pickTier(heads[1], diffs[1])

  return {
    generatedAt: nowIso,
    hasHistory,
    headlines: pickedHeadlines,
    changes: pickedChanges,
    coverage,
  }
}

export function getReportDifferenceById(
  db: DatabaseSync, topicId: string, differenceId: string, settings?: unknown, personalCuration = true,
): ReportDifference | null {
  const parsed = parseDifferenceId(differenceId)
  if (!parsed || parsed.topicId !== topicId) return null
  const curation = frontPageCuration(personalCuration ? settings : undefined)
  if (curation.excludedTopics.has(topicId)) return null
  const load = (id: number): RevisionInput | undefined => {
    const row = db.prepare(`
      SELECT r.*, s.platform, COALESCE(s.source_label, s.platform) AS label
      FROM report_revisions r JOIN sources s ON s.id = r.source_id WHERE r.id = ?
    `).get(id) as Record<string, unknown> | undefined
    if (!row || String(row.topic_id) !== topicId || curation.mutedBoards.has(String(row.board))) return undefined
    if (sourceIsMuted(db, String(row.source_id), String(row.platform), curation)) return undefined
    return mapRevision(row)
  }
  const before = load(parsed.beforeId)
  const after = load(parsed.afterId)
  if (!before || !after) return null
  const excluded = db.prepare('SELECT 1 FROM evidence_exclusions WHERE topic_id = ? AND source_id IN (?, ?) LIMIT 1')
    .get(topicId, before.sourceId, after.sourceId)
  if (excluded) return null
  const pair = diffRevisionPair(before, after).find((item) => item.kind === parsed.kind && item.key === parsed.key)
  if (!pair) return null
  return buildReportDifference(before, after, pair)
}
