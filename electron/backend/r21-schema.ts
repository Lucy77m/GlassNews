import type { DatabaseSync } from 'node:sqlite'

/**
 * R21 / SQLite v20：生态互联、Local-First 跨设备同步、播客断点、本地周报与向量缓存持久层。
 * 幂等增量迁移，兼容 v13–v19；工作台备份保持 v4 并可选扩展 data.r21。
 */
export function migrateR21Ecosystem(db: DatabaseSync): void {
  ensureColumn(db, 'sources', 'audio_url', 'TEXT')
  ensureColumn(db, 'sources', 'audio_mime', 'TEXT')
  ensureColumn(db, 'sources', 'audio_duration_sec', 'INTEGER')

  db.exec(`
    CREATE TABLE IF NOT EXISTS feed_groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      parent_id TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'manual',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_feed_groups_parent
      ON feed_groups(parent_id, sort_order);

    CREATE TABLE IF NOT EXISTS feed_group_members (
      group_id TEXT NOT NULL REFERENCES feed_groups(id) ON DELETE CASCADE,
      feed_url TEXT NOT NULL,
      feed_title TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      PRIMARY KEY (group_id, feed_url)
    );
    CREATE INDEX IF NOT EXISTS idx_feed_group_members_url
      ON feed_group_members(feed_url);

    CREATE TABLE IF NOT EXISTS feed_sync_accounts (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      name TEXT NOT NULL,
      base_url TEXT NOT NULL,
      username TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      allow_lan_self_hosted INTEGER NOT NULL DEFAULT 0,
      last_synced_at TEXT,
      last_success_at TEXT,
      last_error TEXT,
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      cooldown_until TEXT,
      item_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_feed_sync_accounts_enabled
      ON feed_sync_accounts(enabled, updated_at DESC);

    CREATE TABLE IF NOT EXISTS feed_sync_item_map (
      account_id TEXT NOT NULL REFERENCES feed_sync_accounts(id) ON DELETE CASCADE,
      remote_id TEXT NOT NULL,
      local_source_id TEXT,
      remote_state TEXT NOT NULL DEFAULT 'unread',
      synced_at TEXT NOT NULL,
      PRIMARY KEY (account_id, remote_id)
    );
    CREATE INDEX IF NOT EXISTS idx_feed_sync_item_map_local
      ON feed_sync_item_map(local_source_id);

    CREATE TABLE IF NOT EXISTS feed_sync_outbox (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES feed_sync_accounts(id) ON DELETE CASCADE,
      remote_id TEXT NOT NULL,
      action TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_feed_sync_outbox_account_created
      ON feed_sync_outbox(account_id, created_at ASC);

    CREATE TABLE IF NOT EXISTS audio_playback_state (
      audio_url TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'article',
      position_sec REAL NOT NULL DEFAULT 0,
      duration_sec REAL NOT NULL DEFAULT 0,
      rate REAL NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audio_playback_state_updated
      ON audio_playback_state(updated_at DESC);

    CREATE TABLE IF NOT EXISTS weekly_reviews (
      id TEXT PRIMARY KEY,
      week_key TEXT NOT NULL UNIQUE,
      range_start TEXT NOT NULL,
      range_end TEXT NOT NULL,
      generated_at TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      topic_ids_json TEXT NOT NULL DEFAULT '[]'
    );
    CREATE INDEX IF NOT EXISTS idx_weekly_reviews_generated
      ON weekly_reviews(generated_at DESC);

    CREATE TABLE IF NOT EXISTS local_sync_tombstones (
      entity_kind TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      deleted_at TEXT NOT NULL,
      device_id TEXT NOT NULL,
      PRIMARY KEY (entity_kind, entity_id)
    );
    CREATE INDEX IF NOT EXISTS idx_local_sync_tombstones_deleted
      ON local_sync_tombstones(deleted_at);

    CREATE TABLE IF NOT EXISTS local_sync_runs (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      completed_at TEXT,
      stats_json TEXT NOT NULL DEFAULT '{}',
      error_message TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_local_sync_runs_started
      ON local_sync_runs(started_at DESC);

    CREATE TABLE IF NOT EXISTS text_embeddings_cache (
      text_hash TEXT PRIMARY KEY,
      model TEXT NOT NULL,
      vector_json TEXT NOT NULL,
      dimensions INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      last_used_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_text_embeddings_cache_lru
      ON text_embeddings_cache(last_used_at DESC);

    INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '20');
  `)
}

/**
 * 启动自愈：上次进程异常退出残留的 running 本地同步运行统一标记为 aborted。
 * 幂等，可重复调用。
 */
export function healInterruptedR21Jobs(db: DatabaseSync): void {
  const exists = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'local_sync_runs'")
    .get()
  if (!exists) return
  db.exec(
    "UPDATE local_sync_runs SET status = 'aborted', completed_at = COALESCE(completed_at, started_at), error_message = COALESCE(error_message, 'aborted') WHERE status = 'running'",
  )
}

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<Record<string, unknown>>
  const exists = columns.some((row) => String(row.name) === column)
  if (!exists) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}
