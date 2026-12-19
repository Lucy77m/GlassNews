import type { DatabaseSync } from 'node:sqlite'

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name?: unknown }>
  return rows.some((row) => String(row.name) === column)
}

function addColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  if (!hasColumn(db, table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
}

/**
 * R17 / SQLite v16：时间可信依据与报道版本历史。
 * 幂等增量迁移，兼容 v13/v14/v15；旧来源与旧观测无法证明来源时间，一律按未知处理。
 */
export function migrateReportHistory(db: DatabaseSync): void {
  addColumn(db, 'sources', 'time_basis', 'TEXT')
  addColumn(db, 'sources', 'source_updated_at', 'TEXT')
  addColumn(db, 'topic_observations', 'excerpt', 'TEXT')
  addColumn(db, 'topic_observations', 'time_basis', 'TEXT')
  db.exec(`
    CREATE TABLE IF NOT EXISTS report_revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
      source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
      board TEXT NOT NULL,
      observed_seq INTEGER NOT NULL DEFAULT 0,
      observed_at TEXT NOT NULL,
      title TEXT NOT NULL,
      excerpt TEXT NOT NULL,
      url TEXT NOT NULL,
      published_at TEXT,
      time_basis TEXT NOT NULL DEFAULT 'unknown',
      content_key TEXT NOT NULL,
      recorded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS report_revisions_topic_source ON report_revisions(topic_id, source_id, id);
    CREATE INDEX IF NOT EXISTS report_revisions_observed ON report_revisions(observed_at);
    CREATE INDEX IF NOT EXISTS report_revisions_board ON report_revisions(board, topic_id);
    CREATE TABLE IF NOT EXISTS report_revision_stats (
      topic_id TEXT PRIMARY KEY REFERENCES topics(id) ON DELETE CASCADE,
      revision_count INTEGER NOT NULL DEFAULT 0,
      last_revision_at TEXT
    ) WITHOUT ROWID;
    INSERT OR REPLACE INTO report_revision_stats(topic_id, revision_count, last_revision_at)
      SELECT topic_id, COUNT(*), MAX(recorded_at) FROM report_revisions GROUP BY topic_id;
    CREATE TRIGGER IF NOT EXISTS report_revision_stats_ai AFTER INSERT ON report_revisions BEGIN
      INSERT INTO report_revision_stats(topic_id, revision_count, last_revision_at)
      VALUES (NEW.topic_id, 1, NEW.recorded_at)
      ON CONFLICT(topic_id) DO UPDATE SET
        revision_count = revision_count + 1,
        last_revision_at = MAX(COALESCE(last_revision_at, ''), excluded.last_revision_at);
    END;
    CREATE TRIGGER IF NOT EXISTS report_revision_stats_ad AFTER DELETE ON report_revisions BEGIN
      UPDATE report_revision_stats SET revision_count = MAX(0, revision_count - 1) WHERE topic_id = OLD.topic_id;
    END;
    INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '16');
  `)
}
