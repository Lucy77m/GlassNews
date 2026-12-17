import type { DatabaseSync } from 'node:sqlite'

export function migrateObservationHistory(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS observation_runs (
      board TEXT NOT NULL, observed_at TEXT NOT NULL, status TEXT NOT NULL,
      tier TEXT NOT NULL, PRIMARY KEY(board, observed_at)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS observation_runs_time ON observation_runs(observed_at);
    CREATE TABLE IF NOT EXISTS topic_observations (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
      source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
      board TEXT NOT NULL, tier TEXT NOT NULL, observed_at TEXT NOT NULL,
      kind TEXT NOT NULL, title TEXT NOT NULL, prior_title TEXT, url TEXT, published_at TEXT, rank INTEGER,
      rank_delta INTEGER, eligible INTEGER NOT NULL,
      UNIQUE(board, source_id, observed_at, kind)
    );
    CREATE INDEX IF NOT EXISTS topic_observations_time ON topic_observations(observed_at);
    CREATE INDEX IF NOT EXISTS topic_observations_topic ON topic_observations(topic_id, seq);
    CREATE INDEX IF NOT EXISTS topic_observations_board ON topic_observations(board, topic_id);
    CREATE INDEX IF NOT EXISTS topic_observations_source ON topic_observations(board, source_id, kind, observed_at);
    CREATE INDEX IF NOT EXISTS topic_observations_pending ON topic_observations(topic_id, seq) WHERE eligible = 1;
    CREATE TABLE IF NOT EXISTS progress_receipts (
      topic_id TEXT PRIMARY KEY REFERENCES topics(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL, confirmed_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS evidence_exclusions (
      topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
      source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
      PRIMARY KEY(topic_id, source_id)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS trend_daily_cache (
      day_start TEXT NOT NULL, day_end TEXT NOT NULL, visibility TEXT NOT NULL,
      totals_json TEXT NOT NULL, drill_down_json TEXT NOT NULL,
      PRIMARY KEY(day_start, day_end, visibility)
    ) WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS trend_invalidate_insert AFTER INSERT ON topic_observations BEGIN
      DELETE FROM trend_daily_cache WHERE NEW.observed_at >= day_start AND NEW.observed_at < day_end;
    END;
    CREATE TRIGGER IF NOT EXISTS trend_invalidate_delete AFTER DELETE ON topic_observations BEGIN
      DELETE FROM trend_daily_cache WHERE OLD.observed_at >= day_start AND OLD.observed_at < day_end;
    END;
    CREATE TRIGGER IF NOT EXISTS trend_invalidate_exclude AFTER INSERT ON evidence_exclusions BEGIN
      DELETE FROM trend_daily_cache WHERE EXISTS (
        SELECT 1 FROM topic_observations o WHERE o.topic_id = NEW.topic_id AND o.source_id = NEW.source_id
          AND o.observed_at >= day_start AND o.observed_at < day_end
      );
    END;
    CREATE TRIGGER IF NOT EXISTS trend_invalidate_include AFTER DELETE ON evidence_exclusions BEGIN
      DELETE FROM trend_daily_cache WHERE EXISTS (
        SELECT 1 FROM topic_observations o WHERE o.topic_id = OLD.topic_id AND o.source_id = OLD.source_id
          AND o.observed_at >= day_start AND o.observed_at < day_end
      );
    END;
    CREATE TRIGGER IF NOT EXISTS trend_invalidate_headline AFTER UPDATE OF headline ON topics
    WHEN OLD.headline <> NEW.headline BEGIN
      DELETE FROM trend_daily_cache WHERE EXISTS (
        SELECT 1 FROM topic_observations o WHERE o.topic_id = NEW.id
          AND o.observed_at >= day_start AND o.observed_at < day_end
      );
    END;
    INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '15');
  `)
}

