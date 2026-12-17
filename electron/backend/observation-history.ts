import type { DatabaseSync } from 'node:sqlite'
import type { NetworkMode, SourceItem } from '../../src/contracts/glassnews'
import type { ProgressKind } from '../../src/contracts/progress'
import type { PreviousBoard } from './lifecycle'
import { readTrackedTopicIdsFromWorkspace } from './briefing'
import { parseTimeBasis, recordReportRevision } from './report-history'
import { toUrlReadKey } from '../../src/lib/read-state-keys'

export type ObservedSource = {
  topicId: string
  sourceId: string
  source: SourceItem
  priorTitle?: string
  publishedAt?: string
}

export function recordObservationRun(
  db: DatabaseSync, board: string, at: string, tier: NetworkMode, status: 'success' | 'failed' | 'unchanged',
): void {
  db.prepare('INSERT OR IGNORE INTO observation_runs VALUES (?, ?, ?, ?)').run(board, at, status, tier)
}

function significantTitle(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, '')
}

export function recordTopicObservations(
  db: DatabaseSync, board: string, at: string, tier: NetworkMode,
  observations: ObservedSource[], previous: PreviousBoard,
): void {
  const established = Boolean(db.prepare(
    "SELECT 1 FROM observation_runs WHERE board = ? AND status IN ('success', 'unchanged') LIMIT 1",
  ).get(board))
  const seen = db.prepare('SELECT 1 FROM topic_observations WHERE topic_id = ? LIMIT 1')
  const seenBoard = db.prepare('SELECT 1 FROM topic_observations WHERE board = ? AND topic_id = ? LIMIT 1')
  const sawOtherSource = db.prepare('SELECT 1 FROM topic_sources WHERE topic_id = ? AND source_id <> ? LIMIT 1')
  const read = db.prepare("SELECT 1 FROM read_items WHERE item_key IN ('topic:' || ?, ?)")
  const latestSample = db.prepare(`
    SELECT 1 FROM topic_observations WHERE board = ? AND source_id = ? AND kind = 'sample'
    AND observed_at >= ? LIMIT 1
  `)
  const recent = new Date(Date.parse(at) - 30 * 60_000).toISOString()
  const tracked = new Set(readTrackedTopicIdsFromWorkspace(db))
  const insert = db.prepare(`
    INSERT OR IGNORE INTO topic_observations
      (topic_id, source_id, board, tier, observed_at, kind, title, prior_title, url, published_at, rank, rank_delta, eligible, excerpt, time_basis)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  for (const { source, sourceId, topicId, priorTitle, publishedAt } of observations) {
    const rank = source.sourceRank ?? null
    const oldRank = previous.get(sourceId)?.rank
    const delta = rank !== null && oldRank != null ? oldRank - rank : null
    const known = Boolean(seen.get(topicId))
    const timeBasis = parseTimeBasis(source.timeBasis)
    const trusted = timeBasis === 'source-published' || timeBasis === 'source-updated'
    const publishedIso = trusted && publishedAt && Number.isFinite(Date.parse(publishedAt))
      ? new Date(publishedAt).toISOString() : null
    const kinds: Array<[ProgressKind, boolean]> = []
    if (!latestSample.get(board, sourceId, recent) || (delta !== null && delta !== 0)) kinds.push(['sample', false])
    if (!known && priorTitle === undefined && !sawOtherSource.get(topicId, sourceId)) {
      kinds.push(['discovered', established])
    } else if (known && !seenBoard.get(board, topicId)) {
      kinds.push(['platform', established && (tracked.has(topicId) || Boolean(read.get(topicId, toUrlReadKey(source.url))))])
    }
    if (priorTitle !== undefined && significantTitle(priorTitle) !== significantTitle(source.title)) {
      kinds.push(['title', established])
    }
    if (delta !== null && delta >= 5) kinds.push(['surge', false])
    for (const [kind, eligible] of kinds) {
      insert.run(topicId, sourceId, board, tier, at, kind, source.title,
        kind === 'title' ? priorTitle ?? null : null, source.url, publishedIso,
        rank, delta, Number(eligible), source.excerpt || source.title, timeBasis)
    }
    recordReportRevision(db, {
      topicId, sourceId, board, observedAt: at,
      title: source.title, excerpt: source.excerpt || source.title, url: source.url,
      publishedAt: publishedIso ?? undefined, timeBasis,
    })
  }
  recordObservationRun(db, board, at, tier, 'success')
}
