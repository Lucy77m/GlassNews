import type { DatabaseSync } from 'node:sqlite'
import type {
  ReadingHistoryEntry,
  ReadingHistoryListResult,
  ReadingHistoryQuery,
  RecordReadingHistoryInput,
} from '../../src/contracts/r23'
import { normalizeReadUrl } from '../../src/lib/read-state-keys'
import { getDatabase, type DbRow } from './database'
import { deleteSearchDoc, upsertSearchDoc } from './search-index'

/** 最近阅读本机上限：超出后按 `last_read_at` 裁剪最旧记录。 */
export const READING_HISTORY_MAX_ENTRIES = 2000
const LOCAL_DOC_PREFIX = 'local-doc://'

export interface ReadingHistoryRecordResult {
  ok: boolean
  item?: ReadingHistoryEntry
  error?: string
}

export interface ReadingHistoryMutationResult {
  ok: boolean
  removed?: number
  error?: string
}

function clampText(value: unknown, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen)
}

function clampRatio(value: unknown, fallback = 0): number {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(1, Math.max(0, Math.round(numeric * 10000) / 10000))
}

function isValidHistoryUrl(raw: string): boolean {
  if (!raw || raw.length > 2048) return false
  if (/[\s\u0000-\u001f]/.test(raw)) return false
  if (raw.toLowerCase().startsWith(LOCAL_DOC_PREFIX)) {
    return raw.length > LOCAL_DOC_PREFIX.length
  }
  if (!/^https?:\/\//i.test(raw)) return false
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function normalizeEntryUrl(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.toLowerCase().startsWith(LOCAL_DOC_PREFIX)) {
    return normalizeReadUrl(trimmed) || trimmed
  }
  return normalizeReadUrl(trimmed) || trimmed
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&')
}

function rowToEntry(row: DbRow): ReadingHistoryEntry {
  const entry: ReadingHistoryEntry = {
    normalizedUrl: String(row.normalized_url ?? ''),
    url: String(row.url ?? ''),
    title: String(row.title ?? ''),
    platform: String(row.platform ?? 'manual') || 'manual',
    progressRatio: clampRatio(row.progress_ratio, 0),
    visitCount: Math.max(1, Math.floor(Number(row.visit_count ?? 1) || 1)),
    firstReadAt: String(row.first_read_at ?? ''),
    lastReadAt: String(row.last_read_at ?? ''),
  }
  if (row.source_label != null && String(row.source_label).trim()) {
    entry.sourceLabel = String(row.source_label).trim()
  }
  if (row.topic_id != null && String(row.topic_id).trim()) {
    entry.topicId = String(row.topic_id).trim()
  }
  return entry
}

function buildEntry(entry: ReadingHistoryEntry): RecordReadingHistoryInput {
  return {
    url: entry.url,
    title: entry.title,
    platform: entry.platform,
    ...(entry.sourceLabel ? { sourceLabel: entry.sourceLabel } : {}),
    ...(entry.topicId ? { topicId: entry.topicId } : {}),
    progressRatio: entry.progressRatio,
  }
}

function indexReadingHistory(entry: ReadingHistoryEntry, db: DatabaseSync): void {
  try {
    upsertSearchDoc(
      {
        docId: `reading_history:${entry.normalizedUrl}`,
        kind: 'reading_history',
        entityId: entry.normalizedUrl,
        title: entry.title,
        body: [entry.url, entry.sourceLabel ?? ''].filter(Boolean).join('\n'),
        tags: `reading history 最近阅读 ${entry.platform}`,
        platform: entry.platform,
        sourceLabel: entry.sourceLabel || entry.platform,
        url: entry.url,
        publishedAt: entry.firstReadAt || entry.lastReadAt,
        updatedAt: entry.lastReadAt,
      },
      db,
    )
  } catch {
    // FTS 增量索引失败不影响历史落盘
  }
}

/** Main rows and their search projections change together, also inside a caller's transaction. */
function atomically<T>(db: DatabaseSync, run: () => T): T {
  db.exec('SAVEPOINT gn_reading_history')
  try {
    const result = run()
    db.exec('RELEASE SAVEPOINT gn_reading_history')
    return result
  } catch (error) {
    db.exec('ROLLBACK TO SAVEPOINT gn_reading_history; RELEASE SAVEPOINT gn_reading_history')
    throw error
  }
}

function trimReadingHistory(db: DatabaseSync): void {
  try {
    const expired = db.prepare(
      'SELECT normalized_url FROM reading_history ORDER BY last_read_at DESC, normalized_url DESC LIMIT -1 OFFSET ?',
    ).all(READING_HISTORY_MAX_ENTRIES)
    if (!expired.length) return
    const remove = db.prepare('DELETE FROM reading_history WHERE normalized_url = ?')
    atomically(db, () => {
      for (const { normalized_url } of expired) {
        remove.run(normalized_url)
        deleteSearchDoc(`reading_history:${normalized_url}`, db)
      }
    })
  } catch {
    // 裁剪失败不阻断写入，下次记录时重试
  }
}

export function getReadingHistoryEntry(
  rawUrl: string,
  dbInstance?: DatabaseSync,
): ReadingHistoryEntry | null {
  const normalized = normalizeEntryUrl(String(rawUrl ?? ''))
  if (!normalized) return null
  const db = dbInstance ?? getDatabase()
  const row = db
    .prepare('SELECT * FROM reading_history WHERE normalized_url = ?')
    .get(normalized) as DbRow | undefined
  return row ? rowToEntry(row) : null
}

export function recordReadingHistory(
  input: RecordReadingHistoryInput,
  dbInstance?: DatabaseSync,
  nowIso: string = new Date().toISOString(),
): ReadingHistoryRecordResult {
  const rawUrl = clampText(input?.url, 2048)
  if (!isValidHistoryUrl(rawUrl)) {
    return { ok: false, error: 'invalid_reading_history_url' }
  }
  const db = dbInstance ?? getDatabase()
  const normalizedUrl = normalizeEntryUrl(rawUrl)
  const existing = db
    .prepare('SELECT * FROM reading_history WHERE normalized_url = ?')
    .get(normalizedUrl) as DbRow | undefined
  const previous = existing ? rowToEntry(existing) : null
  const title = clampText(input?.title, 300) || previous?.title || rawUrl
  const platform = clampText(input?.platform, 64) || previous?.platform || 'manual'
  const sourceLabel = clampText(input?.sourceLabel, 80) || previous?.sourceLabel || null
  const topicId = clampText(input?.topicId, 80) || previous?.topicId || null
  const progressRatio =
    input?.progressRatio !== undefined
      ? clampRatio(input.progressRatio, previous?.progressRatio ?? 0)
      : previous?.progressRatio ?? 0
  const firstReadAt = previous?.firstReadAt || nowIso
  const countVisit = input?.countVisit !== false
  const visitCount = previous ? previous.visitCount + (countVisit ? 1 : 0) : 1

  db.prepare(
    `INSERT INTO reading_history (
       normalized_url, url, title, platform, source_label, topic_id,
       progress_ratio, visit_count, first_read_at, last_read_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(normalized_url) DO UPDATE SET
       url = excluded.url,
       title = excluded.title,
       platform = excluded.platform,
       source_label = excluded.source_label,
       topic_id = excluded.topic_id,
       progress_ratio = excluded.progress_ratio,
       visit_count = excluded.visit_count,
       last_read_at = excluded.last_read_at`,
  ).run(
    normalizedUrl,
    rawUrl,
    title,
    platform,
    sourceLabel,
    topicId,
    progressRatio,
    visitCount,
    firstReadAt,
    nowIso,
  )

  const entry: ReadingHistoryEntry = {
    normalizedUrl,
    url: rawUrl,
    title,
    platform,
    ...(sourceLabel ? { sourceLabel } : {}),
    ...(topicId ? { topicId } : {}),
    progressRatio,
    visitCount,
    firstReadAt,
    lastReadAt: nowIso,
  }
  indexReadingHistory(entry, db)
  trimReadingHistory(db)
  return { ok: true, item: entry }
}

export function listReadingHistory(
  query?: ReadingHistoryQuery,
  dbInstance?: DatabaseSync,
): ReadingHistoryListResult {
  const db = dbInstance ?? getDatabase()
  try {
    const where: string[] = []
    const params: Array<string | number> = []
    const q = clampText(query?.query, 200).toLowerCase()
    if (q) {
      const pattern = `%${escapeLikePattern(q)}%`
      where.push(
        "(gn_casefold(title) LIKE ? ESCAPE '\\' OR gn_casefold(url) LIKE ? ESCAPE '\\' OR gn_casefold(platform) LIKE ? ESCAPE '\\' OR gn_casefold(COALESCE(source_label, '')) LIKE ? ESCAPE '\\')",
      )
      params.push(pattern, pattern, pattern, pattern)
    }
    const limitRaw = Number(query?.limit)
    const limit = Number.isFinite(limitRaw)
      ? Math.min(READING_HISTORY_MAX_ENTRIES, Math.max(1, Math.floor(limitRaw)))
      : 100
    const offsetRaw = Number(query?.offset)
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.floor(offsetRaw)) : 0
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    const countRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM reading_history ${whereSql}`)
      .get(...params) as DbRow | undefined
    const rows = db
      .prepare(
        `SELECT * FROM reading_history ${whereSql}
         ORDER BY last_read_at DESC, normalized_url DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as DbRow[]
    return {
      ok: true,
      items: rows.map(rowToEntry),
      total: Number(countRow?.cnt ?? rows.length),
    }
  } catch (error) {
    return {
      ok: false,
      items: [],
      total: 0,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

export function removeReadingHistoryEntry(
  rawUrl: string,
  dbInstance?: DatabaseSync,
): ReadingHistoryMutationResult {
  const normalized = normalizeEntryUrl(String(rawUrl ?? ''))
  if (!normalized) return { ok: false, removed: 0 }
  const db = dbInstance ?? getDatabase()
  try {
    const removed = atomically(db, () => {
      deleteSearchDoc(`reading_history:${normalized}`, db)
      return Number(db.prepare('DELETE FROM reading_history WHERE normalized_url = ?').run(normalized).changes)
    })
    return { ok: removed > 0, removed }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export function clearReadingHistory(dbInstance?: DatabaseSync): ReadingHistoryMutationResult {
  const db = dbInstance ?? getDatabase()
  try {
    // Clear by kind, so projections whose history row is already gone disappear as well.
    const removed = atomically(db, () => {
      db.exec(`DELETE FROM search_index_fts WHERE rowid IN (SELECT fts_rowid FROM search_index_docs WHERE kind = 'reading_history')
        OR substr(doc_id, 1, 16) = 'reading_history:'`)
      db.exec("DELETE FROM search_index_docs WHERE kind = 'reading_history'")
      return Number(db.prepare('DELETE FROM reading_history').run().changes)
    })
    return { ok: true, removed }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export function getReadingHistoryCount(dbInstance?: DatabaseSync): number {
  const db = dbInstance ?? getDatabase()
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM reading_history').get() as DbRow | undefined
  return Number(row?.cnt ?? 0)
}

/** 供测试与诊断导出复用的原始输入构造。 */
export function toReadingHistoryInput(entry: ReadingHistoryEntry): RecordReadingHistoryInput {
  return buildEntry(entry)
}
