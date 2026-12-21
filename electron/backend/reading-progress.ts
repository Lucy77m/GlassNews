import type { DatabaseSync } from 'node:sqlite'
import type { ReadingProgress, ReadingProgressWriteInput } from '../../src/contracts/r8'
import { normalizeReadUrl } from '../../src/lib/read-state-keys'
import { getDatabase, type DbRow } from './database'

function rowToProgress(row: DbRow): ReadingProgress {
  return {
    normalizedUrl: String(row.normalized_url ?? ''),
    articleUrl: String(row.article_url ?? ''),
    scrollRatio: Math.min(1, Math.max(0, Number(row.scroll_ratio ?? 0))),
    blockIndex: Math.max(0, Math.floor(Number(row.block_index ?? 0))),
    scrollTop: Math.max(0, Number(row.scroll_top ?? 0)),
    updatedAt: String(row.updated_at ?? ''),
  }
}

export function getReadingProgress(
  articleUrl: string,
  dbInstance?: DatabaseSync,
): ReadingProgress | null {
  const trimmed = String(articleUrl ?? '').trim()
  const normalized = normalizeReadUrl(trimmed) || trimmed
  if (!normalized) return null
  const db = dbInstance ?? getDatabase()
  const row = db
    .prepare(
      `SELECT normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at
       FROM reading_progress
       WHERE normalized_url = ?`,
    )
    .get(normalized) as DbRow | undefined
  return row ? rowToProgress(row) : null
}

type ProgressAction = Extract<ReadingProgressWriteInput, { action: string }>

function applyReadingProgressAction(input: ProgressAction, db: DatabaseSync, nowIso: string): ReadingProgress | null {
  const normalized = normalizeReadUrl(input.articleUrl)
  if (!normalized || typeof input.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(input.expectedUpdatedAt))) return null
  const columns = 'normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at'
  // Compare the actual current revision so a stale card cannot erase a newer session.
  const where = 'WHERE normalized_url = ? AND updated_at = ? RETURNING ' + columns
  const key: [string, string] = [normalized, input.expectedUpdatedAt]
  const row = input.action === 'remove' ? db.prepare('DELETE FROM reading_progress ' + where).get(...key)
    : input.action === 'complete' ? db.prepare('UPDATE reading_progress SET scroll_ratio = 1, updated_at = ? ' + where).get(nowIso, ...key)
    : undefined
  return row ? rowToProgress(row) : null
}

export function saveReadingProgress(
  input: ReadingProgressWriteInput,
  dbInstance?: DatabaseSync,
  nowIso: string = new Date().toISOString(),
): ReadingProgress | null {
  if (!input || typeof input !== 'object' || typeof input.articleUrl !== 'string') return null
  if ('action' in input) return applyReadingProgressAction(input, dbInstance ?? getDatabase(), nowIso)
  const articleUrl = input.articleUrl.trim()
  const normalizedUrl = normalizeReadUrl(articleUrl) || articleUrl
  if (!normalizedUrl) return null

  const scrollRatio = Number.isFinite(input.scrollRatio)
    ? Math.min(1, Math.max(0, Math.round(input.scrollRatio * 1000) / 1000))
    : 0
  const blockIndex = Number.isFinite(input.blockIndex)
    ? Math.max(0, Math.floor(input.blockIndex))
    : 0
  const scrollTop = Number.isFinite(input.scrollTop)
    ? Math.max(0, Math.round(input.scrollTop))
    : 0

  const db = dbInstance ?? getDatabase()
  db.prepare(
    `INSERT INTO reading_progress (normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(normalized_url) DO UPDATE SET
       article_url = excluded.article_url,
       scroll_ratio = excluded.scroll_ratio,
       block_index = excluded.block_index,
       scroll_top = excluded.scroll_top,
       updated_at = excluded.updated_at`,
  ).run(normalizedUrl, articleUrl, scrollRatio, blockIndex, scrollTop, nowIso)

  return {
    normalizedUrl,
    articleUrl,
    scrollRatio,
    blockIndex,
    scrollTop,
    updatedAt: nowIso,
  }
}

export function listReadingProgress(
  limit = 100,
  dbInstance?: DatabaseSync,
): ReadingProgress[] {
  const db = dbInstance ?? getDatabase()
  const safeLimit = Math.min(500, Math.max(1, Math.round(limit)))
  const rows = db
    .prepare(
      `SELECT normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at
       FROM reading_progress
       ORDER BY updated_at DESC
       LIMIT ?`,
    )
    .all(safeLimit) as DbRow[]
  return rows.map(rowToProgress)
}

export function deleteReadingProgress(
  articleUrl: string,
  dbInstance?: DatabaseSync,
): boolean {
  const trimmed = String(articleUrl ?? '').trim()
  const normalized = normalizeReadUrl(trimmed) || trimmed
  if (!normalized) return false
  const db = dbInstance ?? getDatabase()
  const res = db
    .prepare('DELETE FROM reading_progress WHERE normalized_url = ?')
    .run(normalized)
  return Number(res.changes ?? 0) > 0
}
