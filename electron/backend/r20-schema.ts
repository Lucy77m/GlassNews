import type { DatabaseSync } from 'node:sqlite'

/**
 * R20 / SQLite v19：精读体验、听读、副驾驶与第三数据源持久层。
 * 幂等增量迁移，兼容 v13/v14/v15/v16/v17/v18；工作台备份保持 v4 可选扩展 data.r20。
 */
export function migrateR20Experience(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS web_watch_sources (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      page_url TEXT NOT NULL UNIQUE,
      item_selector TEXT NOT NULL,
      title_selector TEXT NOT NULL,
      link_selector TEXT NOT NULL,
      summary_selector TEXT NOT NULL DEFAULT '',
      date_selector TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'hot',
      region TEXT NOT NULL DEFAULT 'cn',
      enabled INTEGER NOT NULL DEFAULT 1,
      last_synced_at TEXT,
      last_success_at TEXT,
      last_error TEXT,
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      cooldown_until TEXT,
      item_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_web_watch_sources_enabled
      ON web_watch_sources(enabled, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_web_watch_sources_cooldown
      ON web_watch_sources(cooldown_until);

    CREATE TABLE IF NOT EXISTS search_watch_feeds (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      query TEXT NOT NULL,
      exclude_terms_json TEXT NOT NULL DEFAULT '[]',
      provider TEXT NOT NULL DEFAULT 'bing-news-rss',
      custom_template_url TEXT NOT NULL DEFAULT '',
      language TEXT NOT NULL DEFAULT 'zh-CN',
      freshness_days INTEGER NOT NULL DEFAULT 7,
      category TEXT NOT NULL DEFAULT 'hot',
      region TEXT NOT NULL DEFAULT 'cn',
      enabled INTEGER NOT NULL DEFAULT 1,
      daily_quota_limit INTEGER NOT NULL DEFAULT 20,
      daily_requests_used INTEGER NOT NULL DEFAULT 0,
      quota_date TEXT NOT NULL DEFAULT '',
      last_synced_at TEXT,
      last_success_at TEXT,
      last_error TEXT,
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      cooldown_until TEXT,
      item_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_search_watch_feeds_enabled
      ON search_watch_feeds(enabled, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_search_watch_feeds_provider
      ON search_watch_feeds(provider, enabled);

    CREATE TABLE IF NOT EXISTS copilot_sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      scope_kind TEXT NOT NULL DEFAULT 'query',
      scope_entity_id TEXT,
      scope_url TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_copilot_sessions_updated
      ON copilot_sessions(updated_at DESC);

    CREATE TABLE IF NOT EXISTS copilot_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES copilot_sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'local_evidence',
      content TEXT NOT NULL DEFAULT '',
      citations_json TEXT NOT NULL DEFAULT '[]',
      provider_id TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'completed',
      token_budget INTEGER NOT NULL DEFAULT 0,
      tokens_used INTEGER NOT NULL DEFAULT 0,
      usage_estimated INTEGER NOT NULL DEFAULT 0,
      error_code TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_copilot_messages_session_created
      ON copilot_messages(session_id, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_copilot_messages_status
      ON copilot_messages(status);

    INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '19');
  `)
}

/**
 * 启动自愈：上次进程异常退出残留的 running 副驾驶消息统一标记为 aborted，
 * 避免界面永久停留在“生成中”。幂等，可重复调用。
 */
export function healInterruptedCopilotMessages(db: DatabaseSync): void {
  const exists = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'copilot_messages'")
    .get()
  if (!exists) return
  db.exec(
    "UPDATE copilot_messages SET status = 'aborted', error_code = COALESCE(error_code, 'aborted') WHERE status = 'running'",
  )
}
