import type { DatabaseSync } from 'node:sqlite'

/**
 * R23 / SQLite v22：最近阅读历史、已保存搜索、人工合并/拆分纠偏、本地导入文档与批注语义分类。
 * 幂等增量迁移，兼容 v13–v21；`reading_history` 仅本地保存，绝不写入 Backup v4。
 */
export function migrateR23PolishAndCuration(db: DatabaseSync): void {
  ensureColumn(db, 'article_highlights', 'category', "TEXT NOT NULL DEFAULT 'quote'")

  db.exec(`
    CREATE TABLE IF NOT EXISTS reading_history (
      normalized_url TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      title TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'manual',
      source_label TEXT,
      topic_id TEXT,
      progress_ratio REAL NOT NULL DEFAULT 0,
      visit_count INTEGER NOT NULL DEFAULT 1,
      first_read_at TEXT NOT NULL,
      last_read_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_reading_history_last_read
      ON reading_history(last_read_at DESC);

    CREATE TABLE IF NOT EXISTS saved_searches (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      query TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'all',
      filters_json TEXT NOT NULL DEFAULT '{}',
      pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_saved_searches_pinned_updated
      ON saved_searches(pinned DESC, updated_at DESC);

    CREATE TABLE IF NOT EXISTS topic_curation_overrides (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('merge', 'split')),
      source_id TEXT,
      from_topic_id TEXT NOT NULL,
      to_topic_id TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      reverted_at TEXT,
      payload_json TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_topic_curation_active
      ON topic_curation_overrides(active, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_topic_curation_topics
      ON topic_curation_overrides(from_topic_id, to_topic_id);

    CREATE TABLE IF NOT EXISTS local_imported_docs (
      id TEXT PRIMARY KEY,
      doc_url TEXT NOT NULL UNIQUE,
      file_name TEXT NOT NULL,
      format TEXT NOT NULL CHECK (format IN ('md', 'html', 'txt')),
      title TEXT NOT NULL,
      blocks_json TEXT NOT NULL,
      plain_text TEXT NOT NULL,
      byte_size INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_local_imported_docs_updated
      ON local_imported_docs(updated_at DESC);

    INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '22');
  `)

  // v22 增量：人工纠偏 payload（记录被合并迁移的 source，用于可撤销还原）。
  ensureColumn(db, 'topic_curation_overrides', 'payload_json', 'TEXT')
}

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<Record<string, unknown>>
  const exists = columns.some((row) => String(row.name) === column)
  if (!exists) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}
