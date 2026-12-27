import type { DatabaseSync } from 'node:sqlite'
import { ensureColumn } from './ensure-column'

function getColumns(db: DatabaseSync, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name?: unknown }>
  return new Set(rows.map((row) => String(row.name ?? '')))
}

function getTableSql(db: DatabaseSync, table: string): string {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table) as { sql?: unknown } | undefined
  return String(row?.sql ?? '')
}

/**
 * R34 / SQLite v25：
 * 1. 安全重建 `local_imported_docs`（保留全部存量行），将 `format` 约束扩展至
 *    `('md', 'html', 'txt', 'pdf', 'eml')`，并新增 `author`、`published_at`、
 *    `page_count`、`source_meta_json`；
 * 2. 为 `article_highlights` 幂等追加 4 个间隔回顾列与复习查询索引；
 * 3. 兼容 v13–v24 幂等升级，Backup 保持 v4。
 */
export function migrateR34KnowledgeLoop(db: DatabaseSync): void {
  const tableSql = getTableSql(db, 'local_imported_docs')
  const existingCols = tableSql ? getColumns(db, 'local_imported_docs') : new Set<string>()
  const hasExtendedFormats = tableSql.includes("'pdf'") && tableSql.includes("'eml'")
  const hasAllDocCols =
    existingCols.has('author') &&
    existingCols.has('published_at') &&
    existingCols.has('page_count') &&
    existingCols.has('source_meta_json')

  if (!tableSql) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS local_imported_docs (
        id TEXT PRIMARY KEY,
        doc_url TEXT NOT NULL UNIQUE,
        file_name TEXT NOT NULL,
        format TEXT NOT NULL CHECK (format IN ('md', 'html', 'txt', 'pdf', 'eml')),
        title TEXT NOT NULL,
        blocks_json TEXT NOT NULL,
        plain_text TEXT NOT NULL,
        byte_size INTEGER NOT NULL DEFAULT 0,
        author TEXT,
        published_at TEXT,
        page_count INTEGER,
        source_meta_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `)
  } else if (!hasExtendedFormats || !hasAllDocCols) {
    db.exec(`
      DROP TABLE IF EXISTS local_imported_docs__r34_new;
      CREATE TABLE local_imported_docs__r34_new (
        id TEXT PRIMARY KEY,
        doc_url TEXT NOT NULL UNIQUE,
        file_name TEXT NOT NULL,
        format TEXT NOT NULL CHECK (format IN ('md', 'html', 'txt', 'pdf', 'eml')),
        title TEXT NOT NULL,
        blocks_json TEXT NOT NULL,
        plain_text TEXT NOT NULL,
        byte_size INTEGER NOT NULL DEFAULT 0,
        author TEXT,
        published_at TEXT,
        page_count INTEGER,
        source_meta_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `)
    const selectAuthor = existingCols.has('author') ? 'author' : 'NULL'
    const selectPublishedAt = existingCols.has('published_at') ? 'published_at' : 'NULL'
    const selectPageCount = existingCols.has('page_count') ? 'page_count' : 'NULL'
    const selectMeta = existingCols.has('source_meta_json') ? "COALESCE(source_meta_json, '{}')" : "'{}'"
    db.exec(`
      INSERT INTO local_imported_docs__r34_new
        (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, author, published_at, page_count, source_meta_json, created_at, updated_at)
      SELECT
        id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size,
        ${selectAuthor}, ${selectPublishedAt}, ${selectPageCount}, ${selectMeta},
        created_at, updated_at
      FROM local_imported_docs;
      DROP TABLE local_imported_docs;
      ALTER TABLE local_imported_docs__r34_new RENAME TO local_imported_docs;
    `)
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_local_imported_docs_updated
      ON local_imported_docs(updated_at DESC);
  `)

  ensureColumn(db, 'article_highlights', 'review_count', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'article_highlights', 'last_reviewed_at', 'TEXT')
  ensureColumn(db, 'article_highlights', 'next_review_at', 'TEXT')
  ensureColumn(db, 'article_highlights', 'review_muted', 'INTEGER NOT NULL DEFAULT 0')

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_article_highlights_review
      ON article_highlights(review_muted, next_review_at, created_at DESC);
    INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '25');
  `)
}
