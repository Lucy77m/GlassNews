import type { DatabaseSync } from 'node:sqlite'

/**
 * R19 / SQLite v18：创作者与研究者多素材选题单持久层。
 * 幂等增量迁移，兼容 v13/v14/v15/v16/v17；工作台备份保持 v4 可选扩展。
 */
export function migrateDossiers(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS topic_dossiers (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      angle_note TEXT NOT NULL DEFAULT '',
      target_platform TEXT NOT NULL DEFAULT 'wechat',
      status TEXT NOT NULL DEFAULT 'inbox',
      tags_json TEXT NOT NULL DEFAULT '[]',
      draft_markdown TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_topic_dossiers_updated
      ON topic_dossiers(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_topic_dossiers_status_platform
      ON topic_dossiers(status, target_platform, updated_at DESC);

    CREATE TABLE IF NOT EXISTS dossier_items (
      id TEXT PRIMARY KEY,
      dossier_id TEXT NOT NULL REFERENCES topic_dossiers(id) ON DELETE CASCADE,
      item_kind TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      title TEXT NOT NULL,
      url TEXT,
      excerpt TEXT NOT NULL DEFAULT '',
      user_note TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      added_at TEXT NOT NULL,
      UNIQUE(dossier_id, item_kind, entity_id)
    );
    CREATE INDEX IF NOT EXISTS idx_dossier_items_dossier_sort
      ON dossier_items(dossier_id, sort_order ASC, added_at ASC);
    CREATE INDEX IF NOT EXISTS idx_dossier_items_entity
      ON dossier_items(item_kind, entity_id);

    CREATE TABLE IF NOT EXISTS dossier_drafts (
      id TEXT PRIMARY KEY,
      dossier_id TEXT NOT NULL REFERENCES topic_dossiers(id) ON DELETE CASCADE,
      mode TEXT NOT NULL,
      target_platform TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      provider_kind TEXT NOT NULL,
      model TEXT NOT NULL,
      status TEXT NOT NULL,
      token_budget INTEGER NOT NULL DEFAULT 0,
      tokens_used INTEGER NOT NULL DEFAULT 0,
      usage_estimated INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT,
      error_code TEXT,
      error_message TEXT,
      started_at TEXT NOT NULL,
      completed_at TEXT,
      duration_ms INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_dossier_drafts_dossier_started
      ON dossier_drafts(dossier_id, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_dossier_drafts_status
      ON dossier_drafts(status);

    INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '18');
  `)
}

/**
 * 启动自愈：上次进程意外退出遗留的 running 选题单 AI 草稿统一标记为 aborted。
 */
export function healInterruptedDossierDrafts(db: DatabaseSync): void {
  const exists = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'dossier_drafts'")
    .get()
  if (!exists) return
  db.exec(
    "UPDATE dossier_drafts SET status = 'aborted', error_code = COALESCE(error_code, 'aborted') WHERE status = 'running'",
  )
}
