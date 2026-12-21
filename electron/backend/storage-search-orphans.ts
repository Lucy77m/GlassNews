import type { DatabaseSync } from 'node:sqlite'
import type { DbRow } from './database'

/** Prune search projections only, never the owning reading records. Call within the pruning transaction. */
export function pruneOrphanSearchDocs(db: DatabaseSync, savedUrls: ReadonlySet<string>) {
  const names = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name))
  if (!names.has('search_index_docs') || !names.has('search_index_fts')) return
  const deleteFts = db.prepare('DELETE FROM search_index_fts WHERE rowid = ?')
  const deleteDoc = db.prepare('DELETE FROM search_index_docs WHERE doc_id = ?')
  const remove = (row: DbRow) => {
    if (typeof row.doc_id !== 'string') return
    if (row.fts_rowid != null) deleteFts.run(Number(row.fts_rowid))
    deleteDoc.run(row.doc_id)
  }

  // Only static table/column names. In particular, two comment caches can have the same target_id.
  const owners = [
    ['source', 'sources', 'id', 'd.entity_id'],
    ['topic', 'topics', 'id', 'd.entity_id'],
    ['article', 'article_cache', 'url_hash', 'd.entity_id'],
    ['highlight', 'article_highlights', 'id', 'd.entity_id'],
    ['dossier', 'topic_dossiers', 'id', 'd.entity_id'],
    ['comment', 'external_comment_cache', 'cache_key', 'substr(d.doc_id, 9)'],
    ['local_doc', 'local_imported_docs', 'id', 'd.entity_id'],
  ] as const
  for (const [kind, table, column, key] of owners) {
    if (!names.has(table)) continue
    const rows = db.prepare(`SELECT d.doc_id, d.fts_rowid FROM search_index_docs d
      WHERE d.kind = ? AND NOT EXISTS (SELECT 1 FROM ${table} o WHERE o.${column} = ${key})`).all(kind)
    for (const row of rows) remove(row)
  }

  for (const row of db.prepare("SELECT doc_id, entity_id, fts_rowid FROM search_index_docs WHERE kind = 'saved'").all()) {
    if (typeof row.entity_id === 'string' && !savedUrls.has(row.entity_id)) remove(row)
  }
}
