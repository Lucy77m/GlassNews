import type { DatabaseSync } from 'node:sqlite'

export function migrateR24Stability(db: DatabaseSync) {
  db.exec(`
CREATE TABLE IF NOT EXISTS stability_events (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN (
    'renderer-gone','child-gone','unresponsive','reader-view-crash','crash-loop',
    'unclean-exit','integrity-failed','io-fault','snapshot-created','snapshot-restored',
    'migration-failed','resume-catchup','retention-run','settings-corrupt',
    'uncaught-exception')),
  severity TEXT NOT NULL CHECK (severity IN ('info','warn','error')),
  detail_json TEXT NOT NULL DEFAULT '{}',   -- 入库前硬脱敏，禁止路径/Token
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stability_events_created ON stability_events(created_at DESC);

CREATE TABLE IF NOT EXISTS health_snapshots (
  id TEXT PRIMARY KEY,
  taken_at TEXT NOT NULL,
  db_bytes INTEGER NOT NULL, wal_bytes INTEGER NOT NULL,
  row_counts_json TEXT NOT NULL DEFAULT '{}',
  rss_mb REAL, heap_mb REAL, startup_ms INTEGER, last_sync_ms INTEGER
);
CREATE INDEX IF NOT EXISTS idx_health_snapshots_taken ON health_snapshots(taken_at DESC);
INSERT OR REPLACE INTO schema_meta(key,value) VALUES ('version','23');
  `)
}

/**
 * R27 C-01 兼容扩展（schema 仍为 v23）：为既有 v23 库的 stability_events.kind CHECK
 * 增补 'settings-corrupt'，仅重建该表并保留全部既有行；已含该值时零操作。
 */
export function ensureStabilityEventKinds(db: DatabaseSync) {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'stability_events'")
    .get() as { sql?: string } | undefined
  if (!row?.sql || (row.sql.includes("'settings-corrupt'") && row.sql.includes("'uncaught-exception'"))) return
  db.exec(`
    ALTER TABLE stability_events RENAME TO stability_events_legacy;
    CREATE TABLE stability_events (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN (
        'renderer-gone','child-gone','unresponsive','reader-view-crash','crash-loop',
        'unclean-exit','integrity-failed','io-fault','snapshot-created','snapshot-restored',
        'migration-failed','resume-catchup','retention-run','settings-corrupt',
        'uncaught-exception')),
      severity TEXT NOT NULL CHECK (severity IN ('info','warn','error')),
      detail_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    INSERT INTO stability_events (id,kind,severity,detail_json,created_at)
      SELECT id,kind,severity,detail_json,created_at FROM stability_events_legacy;
    DROP TABLE stability_events_legacy;
    CREATE INDEX IF NOT EXISTS idx_stability_events_created ON stability_events(created_at DESC);
  `)
}

export function trimDiagnostics(db: DatabaseSync) {  db.exec(`
    DELETE FROM stability_events WHERE rowid IN
      (SELECT rowid FROM stability_events ORDER BY created_at DESC,rowid DESC LIMIT -1 OFFSET 500);
    DELETE FROM health_snapshots WHERE rowid IN
      (SELECT rowid FROM health_snapshots ORDER BY taken_at DESC,rowid DESC LIMIT -1 OFFSET 400);
  `)
}
