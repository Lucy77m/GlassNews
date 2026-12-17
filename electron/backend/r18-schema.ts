import type { DatabaseSync } from 'node:sqlite'

/**
 * R18 / SQLite v17：统一信息溯源、相似转载分组与传闻证实状态层。
 * 幂等增量迁移，兼容 v13/v14/v15/v16；工作台备份保持 v4。
 */
export function migrateProvenanceAndRumors(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS source_provenance (
      source_id TEXT PRIMARY KEY REFERENCES sources(id) ON DELETE CASCADE,
      shingle_sig TEXT NOT NULL,
      reprint_group_key TEXT NOT NULL,
      is_reprint INTEGER NOT NULL DEFAULT 0,
      provenance_kind TEXT NOT NULL DEFAULT 'unknown',
      cited_outlet TEXT,
      cited_domain TEXT,
      rumor_signal TEXT NOT NULL DEFAULT 'none',
      rumor_snippet TEXT,
      computed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_source_provenance_group ON source_provenance(reprint_group_key);
    CREATE INDEX IF NOT EXISTS idx_source_provenance_rumor ON source_provenance(rumor_signal);
    CREATE INDEX IF NOT EXISTS idx_source_provenance_cited ON source_provenance(cited_domain);

    CREATE TABLE IF NOT EXISTS topic_rumor_state (
      topic_id TEXT PRIMARY KEY REFERENCES topics(id) ON DELETE CASCADE,
      rumor_domain TEXT NOT NULL DEFAULT 'general',
      auto_state TEXT NOT NULL DEFAULT 'none',
      user_override_state TEXT,
      user_override_note TEXT,
      user_override_at TEXT,
      before_source_id TEXT,
      before_snippet TEXT,
      after_source_id TEXT,
      after_snippet TEXT,
      transitioned_at TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_topic_rumor_state_filter
      ON topic_rumor_state(auto_state, rumor_domain, updated_at DESC);

    INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '17');
  `)
}
