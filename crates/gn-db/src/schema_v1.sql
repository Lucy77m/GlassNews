-- GlassNews Rust v2 — SQLite STRICT Schema v1 (rust-strict-v1)
-- All ordinary tables are STRICT. Timestamps are INTEGER Unix milliseconds UTC.
-- Every report-time bearing table enforces the R17 time_trust / published_at_ms
-- pairing with a CHECK constraint: observed_only/unknown => published_at_ms IS NULL.
-- search_index_fts is an FTS5 virtual table (SQLite does not allow STRICT on virtual tables).

-- domain 9 (bootstrap): metadata, workspace, stability
CREATE TABLE schema_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE TABLE workspace_state (
  id            INTEGER PRIMARY KEY CHECK (id = 1),
  payload_json  TEXT NOT NULL CHECK (json_valid(payload_json)),
  updated_at_ms INTEGER NOT NULL
) STRICT;

CREATE TABLE stability_events (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN (
                  'renderer-gone','child-gone','unresponsive','reader-view-crash','crash-loop',
                  'unclean-exit','integrity-failed','io-fault','snapshot-created','snapshot-restored',
                  'migration-failed','resume-catchup','retention-run','settings-corrupt',
                  'uncaught-exception')),
  severity      TEXT NOT NULL CHECK (severity IN ('info','warn','error')),
  detail_json   TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(detail_json)),
  created_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_stability_events_created ON stability_events(created_at_ms DESC);
CREATE TRIGGER trg_stability_events_trim AFTER INSERT ON stability_events BEGIN
  DELETE FROM stability_events WHERE id IN (
    SELECT id FROM stability_events ORDER BY created_at_ms DESC, rowid DESC LIMIT -1 OFFSET 500
  );
END;

CREATE TABLE health_snapshots (
  id              TEXT PRIMARY KEY,
  taken_at_ms     INTEGER NOT NULL,
  db_bytes        INTEGER NOT NULL,
  wal_bytes       INTEGER NOT NULL,
  row_counts_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(row_counts_json)),
  rss_mb          REAL,
  heap_mb         REAL,
  startup_ms      INTEGER,
  last_sync_ms    INTEGER
) STRICT;
CREATE INDEX idx_health_snapshots_taken ON health_snapshots(taken_at_ms DESC);
CREATE TRIGGER trg_health_snapshots_trim AFTER INSERT ON health_snapshots BEGIN
  DELETE FROM health_snapshots WHERE id IN (
    SELECT id FROM health_snapshots ORDER BY taken_at_ms DESC, rowid DESC LIMIT -1 OFFSET 400
  );
END;

-- domain 1: ingestion & source directory
CREATE TABLE sources (
  id                TEXT PRIMARY KEY,
  url               TEXT NOT NULL,
  platform          TEXT NOT NULL,
  region            TEXT NOT NULL CHECK (region IN ('cn','global')),
  detected_lang     TEXT,
  title             TEXT NOT NULL,
  excerpt           TEXT NOT NULL DEFAULT '',
  author_handle     TEXT,
  time_trust        TEXT NOT NULL CHECK (time_trust IN ('source_published','source_updated','observed_only','unknown')),
  published_at_ms   INTEGER,
  captured_at_ms    INTEGER NOT NULL,
  rank_current      INTEGER,
  rank_prev         INTEGER,
  rank_best         INTEGER,
  engagement_score  REAL NOT NULL DEFAULT 0,
  sentiment         TEXT NOT NULL DEFAULT 'neutral' CHECK (sentiment IN ('positive','negative','neutral','mixed')),
  content_hash      TEXT NOT NULL UNIQUE,
  external_item_id  TEXT,
  comment_rss_url   TEXT,
  audio_url         TEXT,
  audio_mime        TEXT,
  audio_duration_s  INTEGER,
  raw_payload_json  TEXT NOT NULL CHECK (json_valid(raw_payload_json)),
  category          TEXT NOT NULL DEFAULT 'hot',
  source_label      TEXT,
  network_tier      TEXT NOT NULL DEFAULT 'cn-direct',
  is_ai_related     INTEGER NOT NULL DEFAULT 0 CHECK (is_ai_related IN (0,1)),
  ai_tags_json      TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(ai_tags_json)),
  culture_tags_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(culture_tags_json)),
  CHECK (
    (time_trust IN ('source_published','source_updated') AND published_at_ms IS NOT NULL)
    OR (time_trust IN ('observed_only','unknown') AND published_at_ms IS NULL)
  )
) STRICT;
CREATE INDEX idx_sources_platform_published ON sources(platform, published_at_ms DESC);
CREATE INDEX idx_sources_captured ON sources(captured_at_ms DESC);
CREATE INDEX idx_sources_time_trust ON sources(time_trust);

CREATE TABLE source_rank_history (
  id               TEXT PRIMARY KEY,
  source_id        TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  platform         TEXT NOT NULL,
  rank             INTEGER,
  heat_raw         TEXT,
  engagement_score REAL NOT NULL DEFAULT 0,
  observed_at_ms   INTEGER NOT NULL,
  batch_id         TEXT NOT NULL
) STRICT;
CREATE INDEX idx_source_rank_history_source_time ON source_rank_history(source_id, observed_at_ms DESC);
CREATE INDEX idx_source_rank_history_time ON source_rank_history(observed_at_ms DESC);

CREATE TABLE source_adapters_state (
  adapter_id            TEXT PRIMARY KEY,
  enabled               INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  network_tier          TEXT NOT NULL DEFAULT 'cn-direct',
  last_synced_at_ms     INTEGER,
  last_success_at_ms    INTEGER,
  last_error            TEXT,
  consecutive_failures  INTEGER NOT NULL DEFAULT 0,
  item_count            INTEGER NOT NULL DEFAULT 0,
  last_latency_ms       INTEGER,
  avg_latency_ms        INTEGER,
  last_http_status      INTEGER,
  error_kind            TEXT,
  cooldown_until_ms     INTEGER
) STRICT;
CREATE INDEX idx_source_adapters_state_tier ON source_adapters_state(network_tier, enabled);

CREATE TABLE feeds (
  id                     TEXT PRIMARY KEY,
  url                    TEXT NOT NULL UNIQUE,
  title                  TEXT NOT NULL DEFAULT '',
  site_url               TEXT,
  enabled                INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  region                 TEXT NOT NULL DEFAULT 'cn' CHECK (region IN ('cn','global')),
  category               TEXT NOT NULL DEFAULT 'hot',
  source_label           TEXT,
  last_synced_at_ms      INTEGER,
  last_success_at_ms     INTEGER,
  last_error             TEXT,
  consecutive_failures   INTEGER NOT NULL DEFAULT 0,
  etag                   TEXT,
  last_modified          TEXT,
  last_latency_ms        INTEGER,
  avg_latency_ms         INTEGER,
  last_http_status       INTEGER,
  error_kind             TEXT,
  cooldown_until_ms      INTEGER,
  created_at_ms          INTEGER NOT NULL DEFAULT 0,
  updated_at_ms          INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE feed_groups (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  parent_id     TEXT REFERENCES feed_groups(id) ON DELETE SET NULL,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  source        TEXT NOT NULL DEFAULT 'manual',
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_feed_groups_parent ON feed_groups(parent_id, sort_order);

CREATE TABLE feed_group_members (
  group_id      TEXT NOT NULL REFERENCES feed_groups(id) ON DELETE CASCADE,
  feed_id       TEXT NOT NULL REFERENCES feeds(id) ON DELETE CASCADE,
  feed_title    TEXT NOT NULL DEFAULT '',
  created_at_ms INTEGER NOT NULL,
  PRIMARY KEY (group_id, feed_id)
) STRICT;
CREATE INDEX idx_feed_group_members_feed ON feed_group_members(feed_id);

CREATE TABLE current_board (
  platform  TEXT NOT NULL,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  batch     TEXT NOT NULL,
  PRIMARY KEY (platform, source_id)
) STRICT;
CREATE INDEX idx_current_board_source ON current_board(source_id);

-- domain 2: topics, observation & trends
CREATE TABLE topics (
  id                      TEXT PRIMARY KEY,
  headline                TEXT NOT NULL,
  neutral_summary         TEXT NOT NULL DEFAULT '',
  domain_theme            TEXT,
  category                TEXT NOT NULL DEFAULT 'hot',
  tags_json               TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags_json)),
  culture_tags_json       TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(culture_tags_json)),
  is_ai_related           INTEGER NOT NULL DEFAULT 0 CHECK (is_ai_related IN (0,1)),
  ai_tags_json            TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(ai_tags_json)),
  heat_index              REAL NOT NULL DEFAULT 0,
  temperature_gap_score   REAL NOT NULL DEFAULT 0,
  temperature_gap_label   TEXT NOT NULL DEFAULT '',
  sparkline_json          TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(sparkline_json)),
  has_debate              INTEGER NOT NULL DEFAULT 0 CHECK (has_debate IN (0,1)),
  has_swarm               INTEGER NOT NULL DEFAULT 0 CHECK (has_swarm IN (0,1)),
  created_at_ms           INTEGER NOT NULL DEFAULT 0,
  updated_at_ms           INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_topics_category_heat ON topics(category, heat_index DESC);
CREATE INDEX idx_topics_updated_at ON topics(updated_at_ms DESC);

CREATE TABLE topic_sources (
  topic_id     TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  source_id    TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  added_at_ms  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (topic_id, source_id)
) STRICT;
CREATE INDEX idx_topic_sources_source ON topic_sources(source_id, topic_id);

CREATE TABLE topic_identity_map (
  legacy_id TEXT PRIMARY KEY,
  topic_id  TEXT,
  status    TEXT NOT NULL CHECK (status IN ('active','merged','split'))
) STRICT;

CREATE TABLE topic_curation_overrides (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('merge','split')),
  source_id     TEXT,
  from_topic_id TEXT NOT NULL,
  to_topic_id   TEXT NOT NULL,
  reason        TEXT NOT NULL DEFAULT '',
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  payload_json  TEXT CHECK (payload_json IS NULL OR json_valid(payload_json)),
  created_at_ms INTEGER NOT NULL,
  reverted_at_ms INTEGER
) STRICT;
CREATE INDEX idx_topic_curation_active ON topic_curation_overrides(active, created_at_ms DESC);
CREATE INDEX idx_topic_curation_topics ON topic_curation_overrides(from_topic_id, to_topic_id);

CREATE TABLE observation_runs (
  board           TEXT NOT NULL,
  observed_at_ms  INTEGER NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('completed','partial','failed')),
  tier            TEXT NOT NULL,
  PRIMARY KEY (board, observed_at_ms)
) STRICT;
CREATE INDEX idx_observation_runs_time ON observation_runs(observed_at_ms);

CREATE TABLE topic_observations (
  seq             INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id        TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  source_id       TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  board           TEXT NOT NULL,
  tier            TEXT NOT NULL,
  observed_at_ms  INTEGER NOT NULL,
  kind            TEXT NOT NULL,
  title           TEXT NOT NULL,
  prior_title     TEXT,
  excerpt         TEXT,
  time_trust      TEXT NOT NULL CHECK (time_trust IN ('source_published','source_updated','observed_only','unknown')),
  url             TEXT,
  published_at_ms INTEGER,
  rank            INTEGER,
  rank_delta      INTEGER,
  eligible        INTEGER NOT NULL CHECK (eligible IN (0,1)),
  UNIQUE (board, source_id, observed_at_ms, kind),
  CHECK (
    (time_trust IN ('source_published','source_updated') AND published_at_ms IS NOT NULL)
    OR (time_trust IN ('observed_only','unknown') AND published_at_ms IS NULL)
  )
) STRICT;
CREATE INDEX idx_topic_observations_time ON topic_observations(observed_at_ms);
CREATE INDEX idx_topic_observations_topic ON topic_observations(topic_id, seq);
CREATE INDEX idx_topic_observations_board ON topic_observations(board, topic_id);
CREATE INDEX idx_topic_observations_source ON topic_observations(board, source_id, kind, observed_at_ms);
CREATE INDEX idx_topic_observations_pending ON topic_observations(topic_id, seq) WHERE eligible = 1;

CREATE TABLE topic_snapshots (
  id                     TEXT PRIMARY KEY,
  topic_id               TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  trigger                TEXT NOT NULL,
  created_at_ms          INTEGER NOT NULL,
  heat_index             REAL NOT NULL DEFAULT 0,
  temperature_gap_score  REAL NOT NULL DEFAULT 0,
  cn_sentiment_avg       REAL NOT NULL DEFAULT 0,
  en_sentiment_avg       REAL NOT NULL DEFAULT 0,
  source_ids_json        TEXT NOT NULL CHECK (json_valid(source_ids_json)),
  dominant_narrative     TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE INDEX idx_topic_snapshots_topic_created ON topic_snapshots(topic_id, created_at_ms DESC);

CREATE TABLE topic_changes (
  id               TEXT PRIMARY KEY,
  topic_id         TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  from_snapshot_id TEXT NOT NULL,
  to_snapshot_id   TEXT NOT NULL,
  kind             TEXT NOT NULL,
  summary          TEXT NOT NULL,
  before_value     TEXT,
  after_value      TEXT,
  magnitude        REAL,
  direction        TEXT,
  source_ids_json  TEXT NOT NULL CHECK (json_valid(source_ids_json)),
  evidence_quality TEXT NOT NULL,
  created_at_ms    INTEGER NOT NULL,
  read_at_ms       INTEGER
) STRICT;
CREATE INDEX idx_topic_changes_topic_created ON topic_changes(topic_id, created_at_ms DESC);

CREATE TABLE trend_daily_cache (
  day_start_ms    INTEGER NOT NULL,
  day_end_ms      INTEGER NOT NULL,
  visibility      TEXT NOT NULL,
  totals_json     TEXT NOT NULL CHECK (json_valid(totals_json)),
  drill_down_json TEXT NOT NULL CHECK (json_valid(drill_down_json)),
  PRIMARY KEY (day_start_ms, day_end_ms, visibility)
) STRICT;

-- domain 3: provenance, revisions & rumors
CREATE TABLE report_revisions (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id        TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  source_id       TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  board           TEXT NOT NULL,
  observed_seq    INTEGER NOT NULL DEFAULT 0,
  observed_at_ms  INTEGER NOT NULL,
  title           TEXT NOT NULL,
  excerpt         TEXT NOT NULL DEFAULT '',
  url             TEXT NOT NULL,
  time_trust      TEXT NOT NULL CHECK (time_trust IN ('source_published','source_updated','observed_only','unknown')),
  published_at_ms INTEGER,
  content_key     TEXT NOT NULL,
  recorded_at_ms  INTEGER NOT NULL,
  CHECK (
    (time_trust IN ('source_published','source_updated') AND published_at_ms IS NOT NULL)
    OR (time_trust IN ('observed_only','unknown') AND published_at_ms IS NULL)
  )
) STRICT;
CREATE INDEX idx_report_revisions_topic_source ON report_revisions(topic_id, source_id, id);
CREATE INDEX idx_report_revisions_observed ON report_revisions(observed_at_ms);
CREATE INDEX idx_report_revisions_board ON report_revisions(board, topic_id);

CREATE TABLE report_revision_stats (
  topic_id             TEXT PRIMARY KEY REFERENCES topics(id) ON DELETE CASCADE,
  revision_count       INTEGER NOT NULL DEFAULT 0,
  last_revision_at_ms  INTEGER
) STRICT;

CREATE TABLE source_provenance (
  source_id         TEXT PRIMARY KEY REFERENCES sources(id) ON DELETE CASCADE,
  shingle_sig       TEXT NOT NULL,
  reprint_group_key TEXT NOT NULL,
  is_reprint        INTEGER NOT NULL DEFAULT 0 CHECK (is_reprint IN (0,1)),
  provenance_kind   TEXT NOT NULL DEFAULT 'unknown' CHECK (
                      provenance_kind IN ('primary_clue','earliest_observed','secondary_quote','similar_reprint','unknown')),
  cited_outlet      TEXT,
  cited_domain      TEXT,
  rumor_signal      TEXT NOT NULL DEFAULT 'none',
  rumor_snippet     TEXT,
  computed_at_ms    INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_source_provenance_group ON source_provenance(reprint_group_key);
CREATE INDEX idx_source_provenance_rumor ON source_provenance(rumor_signal);
CREATE INDEX idx_source_provenance_cited ON source_provenance(cited_domain);

CREATE TABLE topic_rumor_state (
  topic_id             TEXT PRIMARY KEY REFERENCES topics(id) ON DELETE CASCADE,
  rumor_domain         TEXT NOT NULL DEFAULT 'general',
  auto_state           TEXT NOT NULL DEFAULT 'none' CHECK (auto_state IN ('none','unverified','corroborated','debunked')),
  user_override_state  TEXT CHECK (user_override_state IS NULL OR user_override_state IN ('unverified','corroborated','debunked')),
  user_override_note   TEXT,
  user_override_at_ms  INTEGER,
  manual_override      INTEGER NOT NULL DEFAULT 0 CHECK (manual_override IN (0,1)),
  before_source_id     TEXT,
  before_snippet       TEXT,
  after_source_id      TEXT,
  after_snippet        TEXT,
  transitioned_at_ms   INTEGER,
  updated_at_ms        INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_topic_rumor_state_filter ON topic_rumor_state(auto_state, rumor_domain, updated_at_ms DESC);
CREATE INDEX idx_topic_rumor_state_timeline ON topic_rumor_state(updated_at_ms DESC, topic_id ASC);

CREATE TABLE evidence_exclusions (
  topic_id  TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  PRIMARY KEY (topic_id, source_id)
) STRICT;

CREATE TABLE progress_receipts (
  topic_id        TEXT PRIMARY KEY REFERENCES topics(id) ON DELETE CASCADE,
  seq             INTEGER NOT NULL,
  confirmed_at_ms INTEGER NOT NULL
) STRICT;

-- domain 4: reading, highlights, audio & comments
CREATE TABLE article_cache (
  url_hash          TEXT PRIMARY KEY,
  url               TEXT NOT NULL UNIQUE,
  title             TEXT NOT NULL,
  byline            TEXT,
  site_name         TEXT,
  time_trust        TEXT NOT NULL DEFAULT 'unknown' CHECK (time_trust IN ('source_published','source_updated','observed_only','unknown')),
  published_at_ms   INTEGER,
  blocks_json       TEXT NOT NULL CHECK (json_valid(blocks_json)),
  plain_text        TEXT NOT NULL DEFAULT '',
  excerpt           TEXT,
  status            TEXT NOT NULL CHECK (status IN ('ok','partial','failed','paywall_or_login_wall')),
  error_message     TEXT,
  content_source    TEXT,
  offline_pinned    INTEGER NOT NULL DEFAULT 0 CHECK (offline_pinned IN (0,1)),
  pin_owner         TEXT,
  refresh_error     TEXT,
  offline_media_json TEXT CHECK (offline_media_json IS NULL OR json_valid(offline_media_json)),
  fetched_at_ms     INTEGER NOT NULL,
  CHECK (
    (time_trust IN ('source_published','source_updated') AND published_at_ms IS NOT NULL)
    OR (time_trust IN ('observed_only','unknown') AND published_at_ms IS NULL)
  )
) STRICT;
CREATE INDEX idx_article_cache_fetched ON article_cache(fetched_at_ms DESC);

CREATE TABLE article_highlights (
  id             TEXT PRIMARY KEY,
  article_url    TEXT NOT NULL,
  normalized_url TEXT NOT NULL,
  article_title  TEXT NOT NULL,
  platform       TEXT NOT NULL DEFAULT '',
  source_label   TEXT,
  block_index    INTEGER NOT NULL,
  start_offset   INTEGER NOT NULL,
  end_offset     INTEGER NOT NULL,
  quote_text     TEXT NOT NULL,
  prefix_text    TEXT NOT NULL DEFAULT '',
  suffix_text    TEXT NOT NULL DEFAULT '',
  color          TEXT NOT NULL DEFAULT 'amber',
  category       TEXT NOT NULL DEFAULT 'quote' CHECK (category IN ('fact','insight','quote','verify')),
  note           TEXT NOT NULL DEFAULT '',
  created_at_ms  INTEGER NOT NULL,
  updated_at_ms  INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_article_highlights_url_created ON article_highlights(normalized_url, created_at_ms DESC);
CREATE INDEX idx_article_highlights_created ON article_highlights(created_at_ms DESC);

CREATE TABLE read_items (
  item_key TEXT PRIMARY KEY,
  kind     TEXT NOT NULL CHECK (kind IN ('topic','source','article','briefing','weekly','dossier','doc')),
  read_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_read_items_read_at ON read_items(read_at_ms DESC);

CREATE TABLE reading_progress (
  normalized_url TEXT PRIMARY KEY,
  article_url    TEXT NOT NULL,
  scroll_ratio   REAL NOT NULL DEFAULT 0,
  block_index    INTEGER NOT NULL DEFAULT 0,
  scroll_top     REAL NOT NULL DEFAULT 0,
  updated_at_ms  INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_reading_progress_updated ON reading_progress(updated_at_ms DESC);

CREATE TABLE reading_history (
  normalized_url TEXT PRIMARY KEY,
  url            TEXT NOT NULL,
  title          TEXT NOT NULL,
  platform       TEXT NOT NULL DEFAULT 'manual',
  source_label   TEXT,
  topic_id       TEXT,
  progress_ratio REAL NOT NULL DEFAULT 0,
  visit_count    INTEGER NOT NULL DEFAULT 1,
  first_read_at_ms INTEGER NOT NULL,
  last_read_at_ms  INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_reading_history_last_read ON reading_history(last_read_at_ms DESC);
CREATE TRIGGER trg_reading_history_trim AFTER INSERT ON reading_history BEGIN
  DELETE FROM reading_history WHERE normalized_url IN (
    SELECT normalized_url FROM reading_history ORDER BY last_read_at_ms DESC, rowid DESC LIMIT -1 OFFSET 2000
  );
END;

CREATE TABLE audio_playback_state (
  audio_url    TEXT PRIMARY KEY,
  kind         TEXT NOT NULL DEFAULT 'article',
  position_sec REAL NOT NULL DEFAULT 0,
  duration_sec REAL NOT NULL DEFAULT 0,
  rate         REAL NOT NULL DEFAULT 1,
  updated_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_audio_playback_state_updated ON audio_playback_state(updated_at_ms DESC);

CREATE TABLE external_comment_cache (
  cache_key     TEXT PRIMARY KEY,
  scope_kind    TEXT NOT NULL,
  target_id     TEXT NOT NULL,
  payload_json  TEXT NOT NULL CHECK (json_valid(payload_json)),
  comment_count INTEGER NOT NULL DEFAULT 0,
  fetched_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_external_comment_cache_expires ON external_comment_cache(expires_at_ms);
CREATE INDEX idx_external_comment_cache_scope ON external_comment_cache(scope_kind, target_id);
CREATE INDEX idx_external_comment_cache_fetched ON external_comment_cache(fetched_at_ms DESC);

CREATE TABLE local_imported_docs (
  id            TEXT PRIMARY KEY,
  doc_url       TEXT NOT NULL UNIQUE,
  file_name     TEXT NOT NULL,
  format        TEXT NOT NULL CHECK (format IN ('md','html','txt')),
  title         TEXT NOT NULL,
  blocks_json   TEXT NOT NULL CHECK (json_valid(blocks_json)),
  plain_text    TEXT NOT NULL,
  byte_size     INTEGER NOT NULL DEFAULT 0,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_local_imported_docs_updated ON local_imported_docs(updated_at_ms DESC);

CREATE TABLE translation_cache (
  engine          TEXT NOT NULL,
  target_lang     TEXT NOT NULL CHECK (target_lang IN ('zh','en','ja','ko')),
  text_hash       TEXT NOT NULL,
  source_lang     TEXT,
  translated_text TEXT NOT NULL,
  created_at_ms   INTEGER NOT NULL,
  last_used_at_ms INTEGER NOT NULL,
  PRIMARY KEY (engine, target_lang, text_hash)
) STRICT;
CREATE INDEX idx_translation_cache_lru ON translation_cache(last_used_at_ms DESC);

CREATE TABLE image_proxy_map (
  token          TEXT PRIMARY KEY CHECK (length(token) = 64),
  url            TEXT NOT NULL,
  mime           TEXT,
  byte_size      INTEGER,
  created_at_ms  INTEGER NOT NULL,
  last_access_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_image_proxy_map_access ON image_proxy_map(last_access_ms DESC);

-- domain 5: dossiers, briefings & search
CREATE TABLE topic_dossiers (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  angle_note      TEXT NOT NULL DEFAULT '',
  target_platform TEXT NOT NULL DEFAULT 'wechat',
  status          TEXT NOT NULL DEFAULT 'inbox' CHECK (status IN ('inbox','researching','drafting','ready','published','archived')),
  tags_json       TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags_json)),
  draft_markdown  TEXT NOT NULL DEFAULT '',
  created_at_ms   INTEGER NOT NULL,
  updated_at_ms   INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_topic_dossiers_updated ON topic_dossiers(updated_at_ms DESC);
CREATE INDEX idx_topic_dossiers_status_platform ON topic_dossiers(status, target_platform, updated_at_ms DESC);

CREATE TABLE dossier_items (
  id          TEXT PRIMARY KEY,
  dossier_id  TEXT NOT NULL REFERENCES topic_dossiers(id) ON DELETE CASCADE,
  item_kind   TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  title       TEXT NOT NULL,
  url         TEXT,
  excerpt     TEXT NOT NULL DEFAULT '',
  user_note   TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  added_at_ms INTEGER NOT NULL,
  UNIQUE (dossier_id, item_kind, entity_id)
) STRICT;
CREATE INDEX idx_dossier_items_dossier_sort ON dossier_items(dossier_id, sort_order ASC, added_at_ms ASC);
CREATE INDEX idx_dossier_items_entity ON dossier_items(item_kind, entity_id);

CREATE TABLE dossier_drafts (
  id              TEXT PRIMARY KEY,
  dossier_id      TEXT NOT NULL REFERENCES topic_dossiers(id) ON DELETE CASCADE,
  mode            TEXT NOT NULL,
  target_platform TEXT NOT NULL,
  provider_id     TEXT NOT NULL,
  provider_kind   TEXT NOT NULL,
  model           TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('running','completed','failed','aborted')),
  token_budget    INTEGER NOT NULL DEFAULT 0,
  tokens_used     INTEGER NOT NULL DEFAULT 0,
  usage_estimated INTEGER NOT NULL DEFAULT 0 CHECK (usage_estimated IN (0,1)),
  payload_json    TEXT CHECK (payload_json IS NULL OR json_valid(payload_json)),
  error_code      TEXT,
  error_message   TEXT,
  started_at_ms   INTEGER NOT NULL,
  completed_at_ms INTEGER,
  duration_ms     INTEGER
) STRICT;
CREATE INDEX idx_dossier_drafts_dossier_started ON dossier_drafts(dossier_id, started_at_ms DESC);
CREATE INDEX idx_dossier_drafts_status ON dossier_drafts(status);

CREATE TABLE daily_briefings (
  id              TEXT PRIMARY KEY,
  date_key        TEXT NOT NULL UNIQUE,
  generated_at_ms INTEGER NOT NULL,
  since_ms        INTEGER,
  payload_json    TEXT NOT NULL CHECK (json_valid(payload_json)),
  ai_lead         TEXT
) STRICT;
CREATE INDEX idx_daily_briefings_date ON daily_briefings(date_key DESC);

CREATE TABLE briefing_article_refs (
  date_key TEXT NOT NULL REFERENCES daily_briefings(date_key) ON DELETE CASCADE,
  url_hash TEXT NOT NULL REFERENCES article_cache(url_hash) ON DELETE CASCADE,
  PRIMARY KEY (date_key, url_hash)
) STRICT;

CREATE TABLE weekly_reviews (
  id            TEXT PRIMARY KEY,
  week_key      TEXT NOT NULL UNIQUE,
  range_start_ms INTEGER NOT NULL,
  range_end_ms  INTEGER NOT NULL,
  generated_at_ms INTEGER NOT NULL,
  payload_json  TEXT NOT NULL CHECK (json_valid(payload_json)),
  topic_ids_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(topic_ids_json))
) STRICT;
CREATE INDEX idx_weekly_reviews_generated ON weekly_reviews(generated_at_ms DESC);

CREATE TABLE saved_searches (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  query         TEXT NOT NULL,
  scope         TEXT NOT NULL DEFAULT 'all',
  filters_json  TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(filters_json)),
  pinned        INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0,1)),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_saved_searches_pinned_updated ON saved_searches(pinned DESC, updated_at_ms DESC);

CREATE TABLE search_index_docs (
  doc_id           TEXT PRIMARY KEY,
  kind             TEXT NOT NULL,
  entity_id        TEXT NOT NULL,
  title            TEXT NOT NULL,
  body             TEXT NOT NULL DEFAULT '',
  tags             TEXT NOT NULL DEFAULT '',
  translation_text TEXT NOT NULL DEFAULT '',
  platform         TEXT,
  source_label     TEXT,
  url              TEXT,
  published_at_ms  INTEGER,
  updated_at_ms    INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_search_index_docs_kind_published ON search_index_docs(kind, published_at_ms DESC);

CREATE VIRTUAL TABLE search_index_fts USING fts5(
  doc_id UNINDEXED,
  title,
  body,
  tags,
  tokenize='trigram'
);

CREATE TABLE index_pending (
  doc_id    TEXT PRIMARY KEY,
  kind      TEXT,
  entity_id TEXT
) STRICT;

-- domain 6: watch sources, rules & automation
CREATE TABLE web_watch_sources (
  id                   TEXT PRIMARY KEY,
  name                 TEXT NOT NULL,
  page_url             TEXT NOT NULL UNIQUE,
  item_selector        TEXT NOT NULL,
  title_selector       TEXT NOT NULL,
  link_selector        TEXT NOT NULL,
  summary_selector     TEXT NOT NULL DEFAULT '',
  date_selector        TEXT NOT NULL DEFAULT '',
  category             TEXT NOT NULL DEFAULT 'hot',
  region               TEXT NOT NULL DEFAULT 'cn',
  enabled              INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  last_synced_at_ms    INTEGER,
  last_success_at_ms   INTEGER,
  last_error           TEXT,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  cooldown_until_ms    INTEGER,
  item_count           INTEGER NOT NULL DEFAULT 0,
  created_at_ms        INTEGER NOT NULL,
  updated_at_ms        INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_web_watch_sources_enabled ON web_watch_sources(enabled, updated_at_ms DESC);
CREATE INDEX idx_web_watch_sources_cooldown ON web_watch_sources(cooldown_until_ms);

CREATE TABLE search_watch_feeds (
  id                    TEXT PRIMARY KEY,
  name                  TEXT NOT NULL,
  query                 TEXT NOT NULL,
  exclude_terms_json    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(exclude_terms_json)),
  provider              TEXT NOT NULL DEFAULT 'bing-news-rss',
  custom_template_url   TEXT NOT NULL DEFAULT '',
  language              TEXT NOT NULL DEFAULT 'zh-CN',
  freshness_days        INTEGER NOT NULL DEFAULT 7,
  category              TEXT NOT NULL DEFAULT 'hot',
  region                TEXT NOT NULL DEFAULT 'cn',
  enabled               INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  daily_quota_limit     INTEGER NOT NULL DEFAULT 20,
  daily_requests_used   INTEGER NOT NULL DEFAULT 0,
  quota_date            TEXT NOT NULL DEFAULT '',
  last_synced_at_ms     INTEGER,
  last_success_at_ms    INTEGER,
  last_error            TEXT,
  consecutive_failures  INTEGER NOT NULL DEFAULT 0,
  cooldown_until_ms     INTEGER,
  item_count            INTEGER NOT NULL DEFAULT 0,
  created_at_ms         INTEGER NOT NULL,
  updated_at_ms         INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_search_watch_feeds_enabled ON search_watch_feeds(enabled, updated_at_ms DESC);
CREATE INDEX idx_search_watch_feeds_provider ON search_watch_feeds(provider, enabled);

CREATE TABLE rule_matches (
  rule_id      TEXT NOT NULL,
  entity_kind  TEXT NOT NULL,
  entity_id    TEXT NOT NULL,
  matched_at_ms INTEGER NOT NULL,
  actions_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(actions_json)),
  PRIMARY KEY (rule_id, entity_kind, entity_id)
) STRICT;
CREATE INDEX idx_rule_matches_rule_time ON rule_matches(rule_id, matched_at_ms DESC);

CREATE TABLE webhook_deliveries (
  id            TEXT PRIMARY KEY,
  dedupe_key    TEXT NOT NULL,
  channel_id    TEXT NOT NULL,
  channel_type  TEXT NOT NULL,
  event_kind    TEXT NOT NULL,
  title         TEXT NOT NULL,
  status        TEXT NOT NULL,
  http_status   INTEGER,
  error_message TEXT,
  delivered_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_webhook_deliveries_dedupe ON webhook_deliveries(dedupe_key, delivered_at_ms DESC);
CREATE INDEX idx_webhook_deliveries_time ON webhook_deliveries(delivered_at_ms DESC);

-- domain 7: ecosystem & local-first cross-device sync
CREATE TABLE feed_sync_accounts (
  id                    TEXT PRIMARY KEY,
  provider              TEXT NOT NULL,
  name                  TEXT NOT NULL,
  base_url              TEXT NOT NULL,
  username              TEXT NOT NULL DEFAULT '',
  vault_ref             TEXT,
  enabled               INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  allow_lan_self_hosted INTEGER NOT NULL DEFAULT 0 CHECK (allow_lan_self_hosted IN (0,1)),
  last_synced_at_ms     INTEGER,
  last_success_at_ms    INTEGER,
  last_error            TEXT,
  consecutive_failures  INTEGER NOT NULL DEFAULT 0,
  cooldown_until_ms     INTEGER,
  item_count            INTEGER NOT NULL DEFAULT 0,
  created_at_ms         INTEGER NOT NULL,
  updated_at_ms         INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_feed_sync_accounts_provider ON feed_sync_accounts(provider, enabled);

CREATE TABLE feed_sync_item_map (
  account_id     TEXT NOT NULL REFERENCES feed_sync_accounts(id) ON DELETE CASCADE,
  remote_id      TEXT NOT NULL,
  local_source_id TEXT,
  remote_state   TEXT NOT NULL DEFAULT 'unread',
  synced_at_ms   INTEGER NOT NULL,
  PRIMARY KEY (account_id, remote_id)
) STRICT;
CREATE INDEX idx_feed_sync_item_map_local ON feed_sync_item_map(local_source_id);

CREATE TABLE feed_sync_outbox (
  id            TEXT PRIMARY KEY,
  account_id    TEXT NOT NULL REFERENCES feed_sync_accounts(id) ON DELETE CASCADE,
  remote_id     TEXT NOT NULL,
  action        TEXT NOT NULL,
  payload_json  TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(payload_json)),
  attempts      INTEGER NOT NULL DEFAULT 0,
  last_error    TEXT,
  created_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_feed_sync_outbox_account_created ON feed_sync_outbox(account_id, created_at_ms ASC);

CREATE TABLE local_sync_tombstones (
  entity_kind   TEXT NOT NULL,
  entity_id     TEXT NOT NULL,
  deleted_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  device_id     TEXT NOT NULL,
  PRIMARY KEY (entity_kind, entity_id)
) STRICT;
CREATE INDEX idx_local_sync_tombstones_deleted ON local_sync_tombstones(deleted_at_ms);
CREATE INDEX idx_local_sync_tombstones_updated ON local_sync_tombstones(updated_at_ms);

CREATE TABLE local_sync_runs (
  id              TEXT PRIMARY KEY,
  mode            TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('running','completed','failed','aborted')),
  started_at_ms   INTEGER NOT NULL,
  completed_at_ms INTEGER,
  stats_json      TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(stats_json)),
  error_message   TEXT
) STRICT;
CREATE INDEX idx_local_sync_runs_started ON local_sync_runs(started_at_ms DESC);

-- domain 8: optional AI & vector cache
CREATE TABLE debate_runs (
  id              TEXT PRIMARY KEY,
  topic_id        TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  provider_id     TEXT NOT NULL,
  provider_kind   TEXT NOT NULL,
  model           TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('running','completed','failed','aborted')),
  started_at_ms   INTEGER NOT NULL,
  completed_at_ms INTEGER,
  duration_ms     INTEGER,
  output_json     TEXT CHECK (output_json IS NULL OR json_valid(output_json)),
  error_code      TEXT,
  error_message   TEXT
) STRICT;
CREATE INDEX idx_debate_runs_topic_created ON debate_runs(topic_id, started_at_ms DESC);
CREATE INDEX idx_debate_runs_status ON debate_runs(status);

CREATE TABLE swarm_runs (
  id              TEXT PRIMARY KEY,
  topic_id        TEXT NOT NULL,
  provider_id     TEXT NOT NULL,
  provider_kind   TEXT NOT NULL,
  model           TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('running','completed','failed','aborted')),
  depth           TEXT NOT NULL DEFAULT 'standard',
  parent_run_id   TEXT,
  shock_hour      INTEGER NOT NULL DEFAULT 0,
  token_budget    INTEGER NOT NULL DEFAULT 0,
  tokens_used     INTEGER NOT NULL DEFAULT 0,
  usage_estimated INTEGER NOT NULL DEFAULT 0 CHECK (usage_estimated IN (0,1)),
  started_at_ms   INTEGER NOT NULL,
  completed_at_ms INTEGER,
  duration_ms     INTEGER,
  payload_json    TEXT CHECK (payload_json IS NULL OR json_valid(payload_json)),
  error_code      TEXT,
  error_message   TEXT
) STRICT;
CREATE INDEX idx_swarm_runs_topic_started ON swarm_runs(topic_id, started_at_ms DESC);
CREATE INDEX idx_swarm_runs_status ON swarm_runs(status);
CREATE INDEX idx_swarm_runs_parent ON swarm_runs(parent_run_id);

CREATE TABLE swarm_interviews (
  id                     TEXT PRIMARY KEY,
  run_id                 TEXT NOT NULL REFERENCES swarm_runs(id) ON DELETE CASCADE,
  cohort_id              TEXT NOT NULL,
  cluster_id             TEXT NOT NULL,
  question               TEXT NOT NULL,
  answer                 TEXT NOT NULL,
  is_synthetic           INTEGER NOT NULL DEFAULT 1 CHECK (is_synthetic = 1),
  cited_source_ids_json  TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(cited_source_ids_json)),
  step_hour              INTEGER NOT NULL DEFAULT 0,
  model                  TEXT NOT NULL DEFAULT '',
  tokens_used            INTEGER,
  usage_estimated        INTEGER,
  token_budget           INTEGER,
  created_at_ms          INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_swarm_interviews_run ON swarm_interviews(run_id, cohort_id, created_at_ms DESC);

CREATE TABLE interview_failed_usage (
  id            TEXT PRIMARY KEY,
  run_id        TEXT REFERENCES swarm_runs(id) ON DELETE CASCADE,
  cohort_id     TEXT,
  tokens        INTEGER,
  estimated     INTEGER,
  budget        INTEGER,
  created_at_ms INTEGER
) STRICT;

CREATE TABLE copilot_sessions (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  scope_kind      TEXT NOT NULL DEFAULT 'query',
  scope_entity_id TEXT,
  scope_url       TEXT,
  created_at_ms   INTEGER NOT NULL,
  updated_at_ms   INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_copilot_sessions_updated ON copilot_sessions(updated_at_ms DESC);

CREATE TABLE copilot_messages (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES copilot_sessions(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('user','assistant','system')),
  mode            TEXT NOT NULL DEFAULT 'local_evidence',
  content         TEXT NOT NULL DEFAULT '',
  citations_json  TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(citations_json)),
  provider_id     TEXT NOT NULL DEFAULT '',
  model           TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('running','completed','failed','aborted')),
  token_budget    INTEGER NOT NULL DEFAULT 0,
  tokens_used     INTEGER NOT NULL DEFAULT 0,
  usage_estimated INTEGER NOT NULL DEFAULT 0 CHECK (usage_estimated IN (0,1)),
  error_code      TEXT,
  error_message   TEXT,
  created_at_ms   INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_copilot_messages_session_created ON copilot_messages(session_id, created_at_ms ASC);
CREATE INDEX idx_copilot_messages_status ON copilot_messages(status);

CREATE TABLE text_embeddings_cache (
  text_hash      TEXT PRIMARY KEY,
  model          TEXT NOT NULL,
  vector_json    TEXT NOT NULL CHECK (json_valid(vector_json)),
  dimensions     INTEGER NOT NULL DEFAULT 0,
  created_at_ms  INTEGER NOT NULL,
  last_used_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_text_embeddings_cache_lru ON text_embeddings_cache(last_used_at_ms DESC);

-- schema metadata lock
INSERT INTO schema_meta (key, value) VALUES ('schema_version', '1');
INSERT INTO schema_meta (key, value) VALUES ('schema_family', 'rust-strict-v1');
PRAGMA user_version = 1;
