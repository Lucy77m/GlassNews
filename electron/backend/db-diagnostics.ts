import type { DatabaseSync } from 'node:sqlite'
import { existsSync, statSync } from 'node:fs'
import type { DbDiagnosticsReport } from '../../src/contracts/r21'
import type { DbRow } from './database'

function safeGet<T = DbRow>(db: DatabaseSync, sql: string, ...params: Array<string | number | null>): T | undefined {
  try {
    return db.prepare(sql).get(...params) as T | undefined
  } catch {
    return undefined
  }
}

function safeAll<T = DbRow>(db: DatabaseSync, sql: string, ...params: Array<string | number | null>): T[] {
  try {
    return db.prepare(sql).all(...params) as T[]
  } catch {
    return []
  }
}

function tableCount(db: DatabaseSync, table: string): number {
  const row = safeGet<{ n?: number }>(db, `SELECT COUNT(*) AS n FROM "${table.replace(/"/g, '""')}"`)
  return Number(row?.n ?? 0)
}

/**
 * R21 SQLite 体检：schema 版本、`PRAGMA integrity_check`、页统计、表行数、FTS5 健康与同步队列状态。
 */
export function runDbDiagnostics(
  db: DatabaseSync,
  options: { dbPath?: string } = {},
): DbDiagnosticsReport {
  const generatedAt = new Date().toISOString()
  const versionRow = safeGet<{ value?: string }>(db, "SELECT value FROM schema_meta WHERE key = 'version'")
  const schemaVersion = Number(versionRow?.value ?? 0) || 0
  const integrityRow = safeGet<{ integrity_check?: string }>(db, 'PRAGMA integrity_check')
  const integrity = String(integrityRow?.integrity_check ?? 'unknown')
  const pageCount = Number(safeGet<{ page_count?: number }>(db, 'PRAGMA page_count')?.page_count ?? 0)
  const pageSize = Number(safeGet<{ page_size?: number }>(db, 'PRAGMA page_size')?.page_size ?? 0)
  const freelistCount = Number(safeGet<{ freelist_count?: number }>(db, 'PRAGMA freelist_count')?.freelist_count ?? 0)

  let dbBytes = 0
  if (options.dbPath && existsSync(options.dbPath)) {
    try {
      dbBytes = statSync(options.dbPath).size
    } catch {
      dbBytes = 0
    }
  }

  const tableNames = safeAll<{ name: string }>(
    db,
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'search_index_fts_%' ORDER BY name",
  )
    .map((r) => String(r.name ?? ''))
    .filter((name) => name && !name.startsWith('search_index_fts_'))
  const tables = tableNames.slice(0, 80).map((name) => ({ name, rows: tableCount(db, name) }))

  const docs = tableCount(db, 'search_index_docs')
  const ftsRows = tableCount(db, 'search_index_fts')
  let ftsHealthy = true
  try {
    db.exec("INSERT INTO search_index_fts(search_index_fts) VALUES('integrity-check')")
  } catch {
    ftsHealthy = false
  }

  const outbox = tableCount(db, 'feed_sync_outbox')
  const outboxFailedRow = safeGet<{ n?: number }>(
    db,
    'SELECT COUNT(*) AS n FROM feed_sync_outbox WHERE attempts > 0 OR last_error IS NOT NULL',
  )
  const runningRunsRow = safeGet<{ n?: number }>(
    db,
    "SELECT COUNT(*) AS n FROM local_sync_runs WHERE status = 'running'",
  )
  const tombstones = tableCount(db, 'local_sync_tombstones')
  const commentCacheRows = tableCount(db, 'external_comment_cache')
  const commentCacheExpiredRow = safeGet<{ n?: number }>(
    db,
    'SELECT COUNT(*) AS n FROM external_comment_cache WHERE expires_at <= ?',
    new Date(generatedAt).toISOString(),
  )
  const lastVacuumRow = safeGet<{ value?: string }>(db, "SELECT value FROM schema_meta WHERE key = 'r21:last_vacuum_at'")
  const r23Summary = {
    readingHistory: tableCount(db, 'reading_history'),
    savedSearches: tableCount(db, 'saved_searches'),
    topicCurationOverrides: tableCount(db, 'topic_curation_overrides'),
    activeTopicCurationOverrides: Number(
      safeGet<{ n?: number }>(db, 'SELECT COUNT(*) AS n FROM topic_curation_overrides WHERE active = 1')?.n ?? 0,
    ),
    localImportedDocs: tableCount(db, 'local_imported_docs'),
  }

  return {
    ok: integrity === 'ok',
    generatedAt,
    schemaVersion,
    integrity,
    pageCount,
    pageSize,
    freelistCount,
    dbBytes,
    tables,
    fts: { docs, ftsRows, healthy: ftsHealthy && docs === ftsRows },
    syncQueue: {
      outbox,
      outboxFailed: Number(outboxFailedRow?.n ?? 0),
      runningRuns: Number(runningRunsRow?.n ?? 0),
      tombstones,
    },
    commentCache: {
      rows: commentCacheRows,
      expired: Number(commentCacheExpiredRow?.n ?? 0),
    },
    r23: r23Summary,
    ...(lastVacuumRow?.value ? { lastVacuumAt: String(lastVacuumRow.value) } : {}),
  }
}

/** `VACUUM` 压缩数据库并记录最近一次维护时间。 */
export function vacuumDatabase(db: DatabaseSync, options: { dbPath?: string } = {}): DbDiagnosticsReport {
  const nowIso = new Date().toISOString()
  db.exec('VACUUM;')
  try {
    db.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('r21:last_vacuum_at', ?)").run(nowIso)
  } catch {
    // ignore
  }
  return runDbDiagnostics(db, options)
}

/** 重建本地 FTS5 搜索索引。 */
export function rebuildFtsIndex(db: DatabaseSync): { ok: boolean; rebuilt: number } {
  try {
    db.exec('DELETE FROM search_index_fts;')
    db.exec('UPDATE search_index_docs SET fts_rowid = NULL;')
    const docs = safeAll<{ doc_id: string; title: string; body: string; tags: string }>(
      db,
      'SELECT doc_id, title, body, tags FROM search_index_docs',
    )
    const insert = db.prepare('INSERT INTO search_index_fts (doc_id, title, body, tags) VALUES (?, ?, ?, ?)')
    const updateRowid = db.prepare('UPDATE search_index_docs SET fts_rowid = ? WHERE doc_id = ?')
    let rebuilt = 0
    for (const doc of docs) {
      const docId = String(doc.doc_id ?? '')
      const inserted = insert.run(docId, String(doc.title ?? ''), String(doc.body ?? ''), String(doc.tags ?? ''))
      updateRowid.run(Number(inserted.lastInsertRowid), docId)
      rebuilt += 1
    }
    return { ok: true, rebuilt }
  } catch {
    return { ok: false, rebuilt: 0 }
  }
}
