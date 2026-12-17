import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { TimeBasis } from '../../src/contracts/glassnews'

/** 报道文本标准化：全半角统一、小写、去除标点与空白，用于判断内容是否真正变化。 */
export function normalizeReportText(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, '')
}

export function revisionContentKey(input: {
  title: string
  excerpt: string
  timeBasis: TimeBasis
  publishedAt?: string
}): string {
  const trusted = input.timeBasis === 'source-published' || input.timeBasis === 'source-updated'
  const basis = `${normalizeReportText(input.title)}|${normalizeReportText(input.excerpt)}|${input.timeBasis}|${trusted ? input.publishedAt ?? '' : ''}`
  return createHash('sha256').update(basis).digest('hex').slice(0, 24)
}

export function recordReportRevision(db: DatabaseSync, input: {
  topicId: string
  sourceId: string
  board: string
  observedAt: string
  title: string
  excerpt: string
  url: string
  publishedAt?: string
  timeBasis: TimeBasis
}): number | undefined {
  const contentKey = revisionContentKey(input)
  const latest = db.prepare(
    'SELECT id, content_key FROM report_revisions WHERE topic_id = ? AND source_id = ? ORDER BY id DESC LIMIT 1',
  ).get(input.topicId, input.sourceId) as { id?: unknown; content_key?: unknown } | undefined
  if (latest && String(latest.content_key) === contentKey) return undefined
  const trusted = input.timeBasis === 'source-published' || input.timeBasis === 'source-updated'
  const observedSeq = Number((db.prepare(
    'SELECT MAX(seq) AS seq FROM topic_observations WHERE topic_id = ? AND source_id = ?',
  ).get(input.topicId, input.sourceId) as { seq?: unknown } | undefined)?.seq ?? 0)
  const result = db.prepare(`
    INSERT INTO report_revisions
      (topic_id, source_id, board, observed_seq, observed_at, title, excerpt, url, published_at, time_basis, content_key, recorded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.topicId, input.sourceId, input.board, observedSeq, input.observedAt,
    input.title, input.excerpt, input.url,
    trusted && input.publishedAt ? input.publishedAt : null,
    input.timeBasis, contentKey, input.observedAt,
  )
  return Number(result.lastInsertRowid)
}

export type ReportRevisionRow = {
  id: number
  topicId: string
  sourceId: string
  board: string
  observedSeq: number
  observedAt: string
  title: string
  excerpt: string
  url: string
  publishedAt?: string
  timeBasis: TimeBasis
  contentKey: string
}

export function parseTimeBasis(value: unknown): TimeBasis {
  return value === 'source-published' || value === 'source-updated' ? value : 'unknown'
}

export function mapRevisionRow(row: Record<string, unknown>): ReportRevisionRow {
  return {
    id: Number(row.id),
    topicId: String(row.topic_id),
    sourceId: String(row.source_id),
    board: String(row.board),
    observedSeq: Number(row.observed_seq ?? 0),
    observedAt: String(row.observed_at),
    title: String(row.title),
    excerpt: String(row.excerpt ?? ''),
    url: String(row.url),
    publishedAt: row.published_at ? String(row.published_at) : undefined,
    timeBasis: parseTimeBasis(row.time_basis),
    contentKey: String(row.content_key ?? ''),
  }
}

export function listTopicRevisions(db: DatabaseSync, topicId: string, limit = 200): ReportRevisionRow[] {
  const rows = db.prepare(
    `SELECT * FROM (SELECT * FROM report_revisions WHERE topic_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id ASC`,
  ).all(topicId, limit) as Array<Record<string, unknown>>
  return rows.map(mapRevisionRow)
}
