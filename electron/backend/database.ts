import { ensureColumn } from './migrations/ensure-column'
import { ensureStabilityEventKinds, migrateR24Stability } from './migrations/r24-schema'
import { recordEvent } from './health-snapshot'
import { snapshotBeforeUpgrade } from '../db-snapshot'
import { migrateObservationHistory } from './migrations/r16-schema'
import { migrateReportHistory } from './migrations/r17-schema'
import { migrateProvenanceAndRumors } from './migrations/r18-schema'
import { healInterruptedDossierDrafts, migrateDossiers } from './migrations/r19-schema'
import { healInterruptedCopilotMessages, migrateR20Experience } from './migrations/r20-schema'
import { healInterruptedR21Jobs, migrateR21Ecosystem } from './migrations/r21-schema'
import { migrateR22Discussions } from './migrations/r22-schema'
import { migrateR23PolishAndCuration } from './migrations/r23-schema'
import { migrateR29SignalPrecision } from './migrations/r29-schema'
import { migrateR34KnowledgeLoop } from './migrations/r34-schema'
import { reclassifyV7 } from './reclassify-v7'
import { readSupportedSchemaVersion } from './schema-version'
import { DatabaseSync } from 'node:sqlite'
import { app } from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { migrateGitHub } from './github-storage'

export type DbRow = Record<string, unknown>

let database: DatabaseSync | null = null
let databaseRevision = 0

export function getDatabaseRevision(): number {
  return databaseRevision
}

export function captureDatabaseCancellation(shouldCancel?: () => boolean): () => boolean {
  const revision = databaseRevision
  return () => databaseRevision !== revision || shouldCancel?.() === true
}

// A successful workspace restore can replace data without closing its handle.
export function invalidateDatabaseRevision(): void {
  databaseRevision += 1
}

export function getDatabasePath(): string {
  return join(app.getPath('userData'), 'glassnews.db')
}

export function migrateDatabase(databaseInstance: DatabaseSync): void {
  readSupportedSchemaVersion(databaseInstance)
  databaseInstance.exec('BEGIN')
  try {
    databaseInstance.exec(`CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS feeds (id TEXT PRIMARY KEY, url TEXT NOT NULL UNIQUE, title TEXT, enabled INTEGER NOT NULL DEFAULT 1, last_synced_at TEXT, last_error TEXT); CREATE TABLE IF NOT EXISTS sources (id TEXT PRIMARY KEY, url TEXT NOT NULL, platform TEXT NOT NULL, region TEXT NOT NULL, detected_lang TEXT, title TEXT NOT NULL, excerpt TEXT NOT NULL, author_handle TEXT, published_at TEXT NOT NULL, captured_at TEXT NOT NULL, engagement_score REAL NOT NULL DEFAULT 0, sentiment TEXT NOT NULL, content_hash TEXT NOT NULL UNIQUE, raw_payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS topics (id TEXT PRIMARY KEY, headline TEXT NOT NULL, neutral_summary TEXT NOT NULL, domain_theme TEXT, tags_json TEXT NOT NULL, heat_index REAL NOT NULL, temperature_gap_score REAL NOT NULL, temperature_gap_label TEXT NOT NULL, sparkline_json TEXT NOT NULL, has_debate INTEGER NOT NULL DEFAULT 0, has_swarm INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS topic_sources (topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE, source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE, PRIMARY KEY (topic_id, source_id)); CREATE TABLE IF NOT EXISTS workspace_state (id INTEGER PRIMARY KEY CHECK (id = 1), payload TEXT NOT NULL, updated_at TEXT NOT NULL);`)
    const row = databaseInstance.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as DbRow | undefined
    // Read the starting schema once. The strictly ordered migrations write their version inside this transaction.
    const startingSchemaVersion = Number(row?.value ?? 0)
    if (startingSchemaVersion < 2) {
      databaseInstance.exec(`CREATE TABLE IF NOT EXISTS topic_snapshots (id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE, trigger TEXT NOT NULL, created_at TEXT NOT NULL, heat_index REAL NOT NULL, temperature_gap_score REAL NOT NULL, cn_sentiment_avg REAL NOT NULL, en_sentiment_avg REAL NOT NULL, source_ids_json TEXT NOT NULL, dominant_narrative TEXT NOT NULL); CREATE TABLE IF NOT EXISTS topic_changes (id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE, from_snapshot_id TEXT NOT NULL, to_snapshot_id TEXT NOT NULL, kind TEXT NOT NULL, summary TEXT NOT NULL, before_value TEXT, after_value TEXT, magnitude REAL, direction TEXT, source_ids_json TEXT NOT NULL, evidence_quality TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT); CREATE INDEX IF NOT EXISTS idx_topic_snapshots_topic_created ON topic_snapshots(topic_id, created_at DESC); CREATE INDEX IF NOT EXISTS idx_topic_changes_topic_created ON topic_changes(topic_id, created_at DESC);`)
      databaseInstance.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '2')").run()
    }
    if (startingSchemaVersion < 3) {
      databaseInstance.exec(`CREATE TABLE IF NOT EXISTS debate_runs (id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE, provider_id TEXT NOT NULL, provider_kind TEXT NOT NULL, model TEXT NOT NULL, status TEXT NOT NULL, started_at TEXT NOT NULL, completed_at TEXT, duration_ms INTEGER, output_json TEXT, error_code TEXT, error_message TEXT); CREATE INDEX IF NOT EXISTS idx_debate_runs_topic_created ON debate_runs(topic_id, started_at DESC); CREATE INDEX IF NOT EXISTS idx_debate_runs_status ON debate_runs(status);`)
      databaseInstance.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '3')").run()
    }
    if (startingSchemaVersion < 4) {
      ensureColumn(databaseInstance, 'sources', 'category', 'TEXT')
      ensureColumn(databaseInstance, 'sources', 'source_rank', 'INTEGER')
      ensureColumn(databaseInstance, 'sources', 'heat_raw', 'TEXT')
      ensureColumn(databaseInstance, 'sources', 'network_tier', 'TEXT')
      ensureColumn(databaseInstance, 'sources', 'article_cached', 'INTEGER NOT NULL DEFAULT 0')
      ensureColumn(databaseInstance, 'topics', 'category', 'TEXT')
      databaseInstance.exec(`
        CREATE TABLE IF NOT EXISTS source_adapters_state (
          adapter_id TEXT PRIMARY KEY,
          enabled INTEGER NOT NULL DEFAULT 1,
          network_tier TEXT NOT NULL DEFAULT 'cn-direct',
          last_synced_at TEXT,
          last_success_at TEXT,
          last_error TEXT,
          consecutive_failures INTEGER NOT NULL DEFAULT 0,
          item_count INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS article_cache (
          url_hash TEXT PRIMARY KEY,
          url TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          byline TEXT,
          site_name TEXT,
          published_at TEXT,
          blocks_json TEXT NOT NULL,
          plain_text TEXT NOT NULL,
          excerpt TEXT,
          status TEXT NOT NULL,
          error_message TEXT,
          fetched_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sources_platform_published ON sources(platform, published_at DESC);
        CREATE INDEX IF NOT EXISTS idx_sources_category_published ON sources(category, published_at DESC);
        CREATE INDEX IF NOT EXISTS idx_topics_category_heat ON topics(category, heat_index DESC);
        CREATE INDEX IF NOT EXISTS idx_article_cache_fetched ON article_cache(fetched_at DESC);
      `)
      databaseInstance.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '4')").run()
    }
    if (startingSchemaVersion < 5) {
      ensureColumn(databaseInstance, 'sources', 'is_ai_related', 'INTEGER NOT NULL DEFAULT 0')
      ensureColumn(databaseInstance, 'sources', 'ai_tags_json', "TEXT NOT NULL DEFAULT '[]'")
      ensureColumn(databaseInstance, 'topics', 'is_ai_related', 'INTEGER NOT NULL DEFAULT 0')
      ensureColumn(databaseInstance, 'topics', 'ai_tags_json', "TEXT NOT NULL DEFAULT '[]'")
      databaseInstance.exec(`
        CREATE INDEX IF NOT EXISTS idx_sources_ai_related ON sources(is_ai_related, published_at DESC);
        CREATE INDEX IF NOT EXISTS idx_topics_ai_related ON topics(is_ai_related, heat_index DESC);
      `)
      databaseInstance.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '5')").run()
    }
    if (startingSchemaVersion < 6) {
      ensureColumn(databaseInstance, 'article_cache', 'content_source', 'TEXT')
      databaseInstance.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '6')").run()
    }
    if (startingSchemaVersion < 7) {
      ensureColumn(databaseInstance, 'sources', 'source_label', 'TEXT')
      ensureColumn(databaseInstance, 'sources', 'culture_tags_json', "TEXT NOT NULL DEFAULT '[]'")
      ensureColumn(databaseInstance, 'topics', 'culture_tags_json', "TEXT NOT NULL DEFAULT '[]'")
      databaseInstance.prepare("INSERT OR REPLACE INTO schema_meta(key,value) VALUES ('version','7')").run()
    }
    reclassifyV7(databaseInstance)
    if (startingSchemaVersion < 8) {
      migrateGitHub(databaseInstance)
    }
    if (startingSchemaVersion < 9) {
      databaseInstance.exec(`
        CREATE TABLE IF NOT EXISTS read_items (
          item_key TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          read_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_read_items_read_at ON read_items(read_at DESC);
      `)
      databaseInstance.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '9')").run()
    }
    if (startingSchemaVersion < 10) {
      ensureColumn(databaseInstance, 'article_cache', 'offline_pinned', 'INTEGER NOT NULL DEFAULT 0')
      ensureColumn(databaseInstance, 'article_cache', 'offline_media_json', 'TEXT')
      databaseInstance.exec(`
        CREATE TABLE IF NOT EXISTS article_highlights (
          id TEXT PRIMARY KEY,
          article_url TEXT NOT NULL,
          normalized_url TEXT NOT NULL,
          article_title TEXT NOT NULL,
          platform TEXT NOT NULL DEFAULT '',
          source_label TEXT,
          block_index INTEGER NOT NULL,
          start_offset INTEGER NOT NULL,
          end_offset INTEGER NOT NULL,
          quote_text TEXT NOT NULL,
          prefix_text TEXT NOT NULL DEFAULT '',
          suffix_text TEXT NOT NULL DEFAULT '',
          color TEXT NOT NULL DEFAULT 'amber',
          note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_article_highlights_url_created ON article_highlights(normalized_url, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_article_highlights_created ON article_highlights(created_at DESC);

        CREATE TABLE IF NOT EXISTS reading_progress (
          normalized_url TEXT PRIMARY KEY,
          article_url TEXT NOT NULL,
          scroll_ratio REAL NOT NULL DEFAULT 0,
          block_index INTEGER NOT NULL DEFAULT 0,
          scroll_top REAL NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_reading_progress_updated ON reading_progress(updated_at DESC);

        CREATE TABLE IF NOT EXISTS daily_briefings (
          id TEXT PRIMARY KEY,
          date_key TEXT NOT NULL UNIQUE,
          generated_at TEXT NOT NULL,
          since_at TEXT,
          payload_json TEXT NOT NULL,
          ai_lead TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_daily_briefings_date ON daily_briefings(date_key DESC);

        CREATE TABLE IF NOT EXISTS search_index_docs (
          doc_id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL DEFAULT '',
          tags TEXT NOT NULL DEFAULT '',
          translation_text TEXT NOT NULL DEFAULT '',
          platform TEXT,
          source_label TEXT,
          url TEXT,
          published_at TEXT,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_search_index_docs_kind_published ON search_index_docs(kind, published_at DESC);

        CREATE VIRTUAL TABLE IF NOT EXISTS search_index_fts USING fts5(
          doc_id UNINDEXED,
          title,
          body,
          tags,
          tokenize='trigram'
        );
      `)
      databaseInstance.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '10')").run()
    }
    if (startingSchemaVersion < 11) {
      for (const table of ['source_adapters_state', 'feeds']) {
        ensureColumn(databaseInstance, table, 'last_latency_ms', 'INTEGER')
        ensureColumn(databaseInstance, table, 'avg_latency_ms', 'INTEGER')
        ensureColumn(databaseInstance, table, 'last_http_status', 'INTEGER')
        ensureColumn(databaseInstance, table, 'error_kind', 'TEXT')
        ensureColumn(databaseInstance, table, 'cooldown_until', 'TEXT')
      }
      ensureColumn(databaseInstance, 'feeds', 'last_success_at', 'TEXT')
      ensureColumn(databaseInstance, 'feeds', 'consecutive_failures', 'INTEGER NOT NULL DEFAULT 0')
      ensureColumn(databaseInstance, 'feeds', 'etag', 'TEXT')
      ensureColumn(databaseInstance, 'feeds', 'last_modified', 'TEXT')
      databaseInstance.exec('CREATE INDEX IF NOT EXISTS idx_topics_updated_at ON topics(updated_at DESC)')
      databaseInstance.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '11')").run()
    }
    if (startingSchemaVersion < 12) {
      databaseInstance.exec(`
        CREATE TABLE IF NOT EXISTS swarm_runs (
          id TEXT PRIMARY KEY,
          topic_id TEXT NOT NULL,
          provider_id TEXT NOT NULL,
          provider_kind TEXT NOT NULL,
          model TEXT NOT NULL,
          status TEXT NOT NULL,
          depth TEXT NOT NULL DEFAULT 'standard',
          parent_run_id TEXT,
          shock_hour INTEGER NOT NULL DEFAULT 0,
          token_budget INTEGER NOT NULL DEFAULT 0,
          tokens_used INTEGER NOT NULL DEFAULT 0,
          usage_estimated INTEGER NOT NULL DEFAULT 0,
          started_at TEXT NOT NULL,
          completed_at TEXT,
          duration_ms INTEGER,
          payload_json TEXT,
          error_code TEXT,
          error_message TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_swarm_runs_topic_started ON swarm_runs(topic_id, started_at DESC);
        CREATE INDEX IF NOT EXISTS idx_swarm_runs_status ON swarm_runs(status);
        CREATE INDEX IF NOT EXISTS idx_swarm_runs_parent ON swarm_runs(parent_run_id);

        CREATE TABLE IF NOT EXISTS swarm_interviews (
          id TEXT PRIMARY KEY,
          run_id TEXT NOT NULL,
          cohort_id TEXT NOT NULL,
          cluster_id TEXT NOT NULL,
          question TEXT NOT NULL,
          answer TEXT NOT NULL,
          cited_source_ids_json TEXT NOT NULL DEFAULT '[]',
          step_hour INTEGER NOT NULL DEFAULT 0,
          model TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_swarm_interviews_run ON swarm_interviews(run_id, cohort_id, created_at DESC);
      `)
      databaseInstance.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '12')").run()
    }
    if (startingSchemaVersion < 13) {
      for (const [table, name, type] of [
        ['article_cache','pin_owner','TEXT'], ['article_cache','refresh_error','TEXT'],
        ['swarm_interviews','tokens_used','INTEGER'], ['swarm_interviews','usage_estimated','INTEGER'],
        ['swarm_interviews','token_budget','INTEGER'],
      ]) ensureColumn(databaseInstance, table, name, type)
      databaseInstance.exec(`
        CREATE INDEX IF NOT EXISTS idx_source_topics ON topic_sources(source_id,topic_id);
        CREATE TABLE IF NOT EXISTS feed_sources (
          feed_id TEXT REFERENCES feeds(id) ON DELETE CASCADE,
          source_id TEXT REFERENCES sources(id) ON DELETE CASCADE, PRIMARY KEY(feed_id,source_id));
        CREATE INDEX IF NOT EXISTS idx_feed_sources_source ON feed_sources(source_id);
        INSERT OR IGNORE INTO feed_sources SELECT f.id,s.id FROM feeds f JOIN sources s ON s.source_label=f.title
          WHERE s.platform='rss' AND f.title IN (SELECT title FROM feeds GROUP BY title HAVING count(*)=1);
        CREATE TABLE IF NOT EXISTS current_board (
          platform TEXT, source_id TEXT REFERENCES sources(id) ON DELETE CASCADE,
          batch TEXT NOT NULL, PRIMARY KEY(platform,source_id));
        CREATE TABLE IF NOT EXISTS briefing_article_refs (
          date_key TEXT REFERENCES daily_briefings(date_key) ON DELETE CASCADE,
          url_hash TEXT REFERENCES article_cache(url_hash) ON DELETE CASCADE, PRIMARY KEY(date_key,url_hash));
        CREATE TABLE IF NOT EXISTS topic_identity_map (legacy_id TEXT PRIMARY KEY, topic_id TEXT, status TEXT NOT NULL);
        UPDATE article_cache SET pin_owner='legacy' WHERE offline_pinned=1 AND pin_owner IS NULL;
        INSERT OR REPLACE INTO schema_meta(key,value) VALUES ('version','13');
      `)
    }
    if (startingSchemaVersion < 14) {
      for (const [name, type] of [
        ['first_seen_at', 'TEXT'],
        ['last_seen_at', 'TEXT'],
        ['consecutive_runs', 'INTEGER NOT NULL DEFAULT 1'],
        ['best_rank', 'INTEGER'],
        ['prev_rank', 'INTEGER'],
        ['rank_delta', 'INTEGER'],
      ] as const) ensureColumn(databaseInstance, 'sources', name, type)
      databaseInstance.exec(`
        UPDATE sources
        SET first_seen_at = COALESCE(first_seen_at, captured_at, published_at),
            last_seen_at  = COALESCE(last_seen_at, captured_at, published_at),
            best_rank     = COALESCE(best_rank, source_rank),
            consecutive_runs = COALESCE(consecutive_runs, 1)
        WHERE first_seen_at IS NULL OR last_seen_at IS NULL;
        CREATE TABLE IF NOT EXISTS source_rank_history (
          id TEXT PRIMARY KEY,
          source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
          platform TEXT NOT NULL,
          rank INTEGER,
          heat_raw TEXT,
          engagement_score REAL NOT NULL DEFAULT 0,
          observed_at TEXT NOT NULL,
          batch_id TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_source_rank_history_source_time
          ON source_rank_history(source_id, observed_at DESC);
        CREATE INDEX IF NOT EXISTS idx_source_rank_history_time
          ON source_rank_history(observed_at DESC);
        CREATE TABLE IF NOT EXISTS rule_matches (
          rule_id TEXT NOT NULL,
          entity_kind TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          matched_at TEXT NOT NULL,
          actions_json TEXT NOT NULL DEFAULT '[]',
          PRIMARY KEY (rule_id, entity_kind, entity_id)
        );
        CREATE INDEX IF NOT EXISTS idx_rule_matches_rule_time
          ON rule_matches(rule_id, matched_at DESC);
        CREATE TABLE IF NOT EXISTS webhook_deliveries (
          id TEXT PRIMARY KEY,
          dedupe_key TEXT NOT NULL,
          channel_id TEXT NOT NULL,
          channel_type TEXT NOT NULL,
          event_kind TEXT NOT NULL,
          title TEXT NOT NULL,
          status TEXT NOT NULL,
          http_status INTEGER,
          error_message TEXT,
          delivered_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_dedupe
          ON webhook_deliveries(dedupe_key, delivered_at DESC);
        CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_time
          ON webhook_deliveries(delivered_at DESC);
        INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '14');
      `)
    }
    if (startingSchemaVersion < 15) { migrateObservationHistory(databaseInstance) }
    if (startingSchemaVersion < 16) { migrateReportHistory(databaseInstance) }
    if (startingSchemaVersion < 17) { migrateProvenanceAndRumors(databaseInstance) }
    if (startingSchemaVersion < 18) { migrateDossiers(databaseInstance) }
    if (startingSchemaVersion < 19) { migrateR20Experience(databaseInstance) }
    if (startingSchemaVersion < 20) { migrateR21Ecosystem(databaseInstance) }
    if (startingSchemaVersion < 21) { migrateR22Discussions(databaseInstance) }
    if (startingSchemaVersion < 22) { migrateR23PolishAndCuration(databaseInstance) }
    if (startingSchemaVersion < 23) { migrateR24Stability(databaseInstance) }
    if (startingSchemaVersion < 24) { migrateR29SignalPrecision(databaseInstance) }
    if (startingSchemaVersion < 25) { migrateR34KnowledgeLoop(databaseInstance) }
    ensureStabilityEventKinds(databaseInstance)
    databaseInstance.exec(`
      UPDATE debate_runs SET status='failed', error_code='interrupted',error_message='上次运行意外中断' WHERE status='running';
      UPDATE topics SET has_debate = CASE WHEN EXISTS(SELECT 1 FROM debate_runs WHERE topic_id=topics.id AND status='completed') THEN 1 ELSE 0 END
      WHERE has_debate <> CASE WHEN EXISTS(SELECT 1 FROM debate_runs WHERE topic_id=topics.id AND status='completed') THEN 1 ELSE 0 END;
    `)
    // 每次启动自愈：上次进程被强杀遗留的 running 一律标记为 aborted，绝不留幽灵运行态；
    // 同时把有可回溯推演的议题 has_swarm 对齐（幂等，仅更新不一致行，一致库零写入）。
    databaseInstance.exec("UPDATE swarm_runs SET status = 'aborted', error_code = COALESCE(error_code, 'aborted') WHERE status = 'running'")
    healInterruptedDossierDrafts(databaseInstance)
    healInterruptedCopilotMessages(databaseInstance)
    healInterruptedR21Jobs(databaseInstance)
    databaseInstance.exec(`
      UPDATE topics SET has_swarm = CASE
        WHEN EXISTS (
          SELECT 1 FROM swarm_runs run
          WHERE run.topic_id = topics.id
            AND (run.status IN ('completed', 'aborted')
                 OR (run.status = 'failed' AND run.payload_json IS NOT NULL AND run.payload_json <> ''))
        ) THEN 1 ELSE 0 END
      WHERE has_swarm <> CASE
        WHEN EXISTS (
          SELECT 1 FROM swarm_runs run
          WHERE run.topic_id = topics.id
            AND (run.status IN ('completed', 'aborted')
                 OR (run.status = 'failed' AND run.payload_json IS NOT NULL AND run.payload_json <> ''))
        ) THEN 1 ELSE 0 END
    `)
    databaseInstance.exec('CREATE TABLE IF NOT EXISTS interview_failed_usage (id TEXT PRIMARY KEY, run_id TEXT REFERENCES swarm_runs(id) ON DELETE CASCADE, cohort_id TEXT, tokens INTEGER, estimated INTEGER, budget INTEGER, created_at TEXT)')
    databaseInstance.exec('CREATE TABLE IF NOT EXISTS index_pending(doc_id TEXT PRIMARY KEY,kind TEXT,entity_id TEXT)')
    databaseInstance.exec(`
      CREATE INDEX IF NOT EXISTS idx_topic_rumor_state_timeline ON topic_rumor_state(updated_at DESC, topic_id ASC);
      CREATE INDEX IF NOT EXISTS idx_external_comment_cache_target ON external_comment_cache(target_id);
      CREATE INDEX IF NOT EXISTS idx_search_index_docs_url ON search_index_docs(url);
      CREATE INDEX IF NOT EXISTS idx_search_index_docs_entity ON search_index_docs(entity_id);
    `)
    for (const [table,kind,key] of [['topics','topic','id'],['sources','source','id'],['debate_runs','debate','id'],['github_tracked_repos','github','key']]) {
      for (const event of ['INSERT','UPDATE','DELETE']) {
        const id = (event==='DELETE'?'OLD':'NEW')+'.'+key
        const when = event==='UPDATE' && table==='topics'
          ? 'WHEN NEW.headline IS NOT OLD.headline OR NEW.neutral_summary IS NOT OLD.neutral_summary OR NEW.tags_json IS NOT OLD.tags_json OR NEW.updated_at IS NOT OLD.updated_at OR NEW.category IS NOT OLD.category' : ''
        databaseInstance.exec(`CREATE TRIGGER IF NOT EXISTS queue_${table}_${event} AFTER ${event} ON ${table} ${when}
          BEGIN INSERT INTO index_pending VALUES ('${kind}:'||${id},'${kind}',${id}) ON CONFLICT(doc_id) DO NOTHING; END`)
      }
    }
    databaseInstance.exec('COMMIT')
  } catch (error) {
    databaseInstance.exec('ROLLBACK')
    throw error
  }
}


export function getDatabase(): DatabaseSync {
  if (database) return database
  const path = getDatabasePath()
  const dir = dirname(path)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  database = new DatabaseSync(path)
  try {
    // Before the first pragma that writes to the file.
    readSupportedSchemaVersion(database)
    database.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL; PRAGMA wal_autocheckpoint = 1000; PRAGMA journal_size_limit = 67108864;')
    const created = snapshotBeforeUpgrade(database, path)
    database.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
    migrateDatabase(database)
    if (created) recordEvent(database, 'snapshot-created')
  } catch (error) {
    closeDatabase()
    throw error
  }
  return database
}

export function closeDatabase(): void {
  if (!database) return
  database.close()
  database = null
  invalidateDatabaseRevision()
}

export function resetDatabaseForTests(): void {
  closeDatabase()
}
