import type { DatabaseSync } from 'node:sqlite'

/**
 * R22 / SQLite v21：合规外部真实评论缓存与来源外部 ID / 评论源列。
 * 幂等增量迁移，兼容 v13–v20；`external_comment_cache` 属可再生公网缓存，绝不写入 Backup v4。
 */
export function migrateR22Discussions(db: DatabaseSync): void {
  ensureColumn(db, 'sources', 'external_item_id', 'TEXT')
  ensureColumn(db, 'sources', 'comment_rss_url', 'TEXT')

  db.exec(`
    CREATE TABLE IF NOT EXISTS external_comment_cache (
      cache_key TEXT PRIMARY KEY,
      scope_kind TEXT NOT NULL,
      target_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      comment_count INTEGER NOT NULL DEFAULT 0,
      fetched_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_external_comment_cache_expires
      ON external_comment_cache(expires_at);
    CREATE INDEX IF NOT EXISTS idx_external_comment_cache_scope
      ON external_comment_cache(scope_kind, target_id);
    CREATE INDEX IF NOT EXISTS idx_external_comment_cache_fetched
      ON external_comment_cache(fetched_at DESC);

    INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '21');
  `)
}

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<Record<string, unknown>>
  const exists = columns.some((row) => String(row.name) === column)
  if (!exists) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}
