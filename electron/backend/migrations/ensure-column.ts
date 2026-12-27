import type { DatabaseSync } from 'node:sqlite'

const latency = {
  last_latency_ms: 'INTEGER',
  avg_latency_ms: 'INTEGER',
  last_http_status: 'INTEGER',
  error_kind: 'TEXT',
  cooldown_until: 'TEXT',
}
const classification = {
  category: 'TEXT',
  is_ai_related: 'INTEGER NOT NULL DEFAULT 0',
  ai_tags_json: "TEXT NOT NULL DEFAULT '[]'",
  culture_tags_json: "TEXT NOT NULL DEFAULT '[]'",
}

// Bind each identifier to its historical DDL. SQLite cannot bind identifiers
// or column definitions as query parameters.
const migrations: Record<string, Record<string, string>> = {
  sources: {
    ...classification,
    source_rank: 'INTEGER',
    heat_raw: 'TEXT',
    network_tier: 'TEXT',
    article_cached: 'INTEGER NOT NULL DEFAULT 0',
    source_label: 'TEXT',
    first_seen_at: 'TEXT',
    last_seen_at: 'TEXT',
    consecutive_runs: 'INTEGER NOT NULL DEFAULT 1',
    best_rank: 'INTEGER',
    prev_rank: 'INTEGER',
    rank_delta: 'INTEGER',
    audio_url: 'TEXT',
    audio_mime: 'TEXT',
    audio_duration_sec: 'INTEGER',
    external_item_id: 'TEXT',
    comment_rss_url: 'TEXT',
    ai_circle_tier: "TEXT NOT NULL DEFAULT 'none'",
  },
  topics: {
    ...classification,
    ai_circle_tier: "TEXT NOT NULL DEFAULT 'none'",
  },
  article_cache: {
    content_source: 'TEXT',
    offline_pinned: 'INTEGER NOT NULL DEFAULT 0',
    offline_media_json: 'TEXT',
    pin_owner: 'TEXT',
    refresh_error: 'TEXT',
  },
  source_adapters_state: latency,
  feeds: {
    ...latency,
    last_success_at: 'TEXT',
    consecutive_failures: 'INTEGER NOT NULL DEFAULT 0',
    etag: 'TEXT',
    last_modified: 'TEXT',
  },
  swarm_interviews: { tokens_used: 'INTEGER', usage_estimated: 'INTEGER', token_budget: 'INTEGER' },
  article_highlights: {
    category: "TEXT NOT NULL DEFAULT 'quote'",
    review_count: 'INTEGER NOT NULL DEFAULT 0',
    last_reviewed_at: 'TEXT',
    next_review_at: 'TEXT',
    review_muted: 'INTEGER NOT NULL DEFAULT 0',
  },
  topic_curation_overrides: { payload_json: 'TEXT' },
  search_index_docs: { fts_rowid: 'INTEGER' },
}

export function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  if (typeof table !== 'string' || typeof column !== 'string' ||
      !Object.hasOwn(migrations, table) || !Object.hasOwn(migrations[table], column) ||
      migrations[table][column] !== definition) {
    throw new Error('Unknown migration column or definition')
  }
  const columns = db.prepare(`PRAGMA table_info(${table})`).all()
  if (!columns.some(row => row.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}
