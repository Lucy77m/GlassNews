use std::fmt;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{Connection, OpenFlags, OptionalExtension};

use crate::error::{DbError, SCHEMA_FAMILY, SUPPORTED_SCHEMA_VERSION};

/// Full SQLite `STRICT` Schema v1 DDL (embedded at compile time).
pub const SCHEMA_V1_SQL: &str = include_str!("schema_v1.sql");

/// Detect whether GlassNews is running in Windows Portable mode.
///
/// Portable mode activates when:
/// 1. `GLASSNEWS_PORTABLE` is `"1"` or `"true"`, OR
/// 2. `PORTABLE_EXECUTABLE_DIR` is non-empty, OR
/// 3. The directory containing the running binary holds a `portable.flag` or `.portable` marker.
///
/// In portable mode, protocol/registry writes are strictly forbidden and data defaults
/// to `<portable_dir>\GlassNews-Data`.
#[must_use]
pub fn is_portable_mode() -> bool {
    if let Ok(flag) = std::env::var("GLASSNEWS_PORTABLE") {
        let lower = flag.trim().to_ascii_lowercase();
        if matches!(lower.as_str(), "1" | "true" | "yes") {
            return true;
        }
    }
    if let Ok(dir) = std::env::var("PORTABLE_EXECUTABLE_DIR") {
        if !dir.trim().is_empty() {
            return true;
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            if dir.join("portable.flag").is_file() || dir.join(".portable").is_file() {
                return true;
            }
        }
    }
    false
}

/// Resolve the isolated GlassNews Rust data directory.
///
/// Priority:
/// 1. `GLASSNEWS_RUST_DATA_DIR` override (automation & isolated QA).
/// 2. Portable mode (`<portable_dir>\GlassNews-Data`).
/// 3. Default `%APPDATA%\GlassNews-Rust`.
#[must_use]
pub fn resolve_data_dir() -> PathBuf {
    if let Ok(override_dir) = std::env::var("GLASSNEWS_RUST_DATA_DIR") {
        let trimmed = override_dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    if is_portable_mode() {
        if let Ok(dir) = std::env::var("PORTABLE_EXECUTABLE_DIR") {
            let trimmed = dir.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed).join("GlassNews-Data");
            }
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                return dir.join("GlassNews-Data");
            }
        }
    }
    let appdata = std::env::var("APPDATA").unwrap_or_default();
    PathBuf::from(appdata).join("GlassNews-Rust")
}

/// Default database path: `<data_dir>\data\glassnews.db`.
#[must_use]
pub fn default_db_path() -> PathBuf {
    resolve_data_dir().join("data").join("glassnews.db")
}

/// A configured GlassNews SQLite connection (writer or read-only reader).
pub struct GlassNewsDb {
    conn: Connection,
    path: PathBuf,
    read_only: bool,
}

impl fmt::Debug for GlassNewsDb {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("GlassNewsDb")
            .field("path", &self.path)
            .field("read_only", &self.read_only)
            .finish()
    }
}

fn table_count(conn: &Connection) -> Result<i64, DbError> {
    let count = conn.query_row(
        "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
        [],
        |row| row.get(0),
    )?;
    Ok(count)
}

fn has_schema_meta(conn: &Connection) -> Result<bool, DbError> {
    let exists: i64 = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_meta')",
        [],
        |row| row.get(0),
    )?;
    Ok(exists != 0)
}

fn verify_schema_meta(conn: &Connection) -> Result<(), DbError> {
    if !has_schema_meta(conn)? {
        return Err(DbError::SchemaCorrupt(
            "schema_meta table is missing".to_string(),
        ));
    }

    let family: Option<String> = conn
        .query_row(
            "SELECT value FROM schema_meta WHERE key = 'schema_family'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    let Some(family) = family else {
        return Err(DbError::SchemaCorrupt(
            "schema_family is missing".to_string(),
        ));
    };
    if family != SCHEMA_FAMILY {
        return Err(DbError::UnsupportedSchemaFamily(family));
    }

    let version_raw: Option<String> = conn
        .query_row(
            "SELECT value FROM schema_meta WHERE key = 'schema_version'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    let Some(version_raw) = version_raw else {
        return Err(DbError::SchemaCorrupt(
            "schema_version is missing".to_string(),
        ));
    };
    let version: i64 = version_raw.parse().map_err(|_| {
        DbError::SchemaCorrupt(format!("schema_version is not an integer: {version_raw}"))
    })?;

    if version > SUPPORTED_SCHEMA_VERSION {
        return Err(DbError::SchemaNewerThanSupported {
            found: version,
            supported: SUPPORTED_SCHEMA_VERSION,
        });
    }
    if version < 1 {
        return Err(DbError::SchemaCorrupt(format!(
            "unsupported schema_version: {version}"
        )));
    }

    let user_version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if user_version != version {
        return Err(DbError::SchemaCorrupt(format!(
            "PRAGMA user_version ({user_version}) does not match schema_version ({version})"
        )));
    }
    Ok(())
}

impl GlassNewsDb {
    fn configure_writer(&self) -> Result<(), DbError> {
        self.conn.busy_timeout(Duration::from_secs(5))?;
        self.conn
            .pragma_update(None, "foreign_keys", "ON")
            .map_err(DbError::from_sqlite)?;
        let journal_mode: String = self.conn.query_row(
            "PRAGMA journal_mode = WAL",
            [],
            |row| row.get(0),
        )?;
        if !journal_mode.eq_ignore_ascii_case("wal") {
            return Err(DbError::Unavailable(format!(
                "failed to enable WAL journal mode (got {journal_mode})"
            )));
        }
        self.conn
            .pragma_update(None, "synchronous", "NORMAL")
            .map_err(DbError::from_sqlite)?;
        self.conn
            .pragma_update(None, "wal_autocheckpoint", 1000_i64)
            .map_err(DbError::from_sqlite)?;
        self.conn
            .pragma_update(None, "journal_size_limit", 67_108_864_i64)
            .map_err(DbError::from_sqlite)?;
        Ok(())
    }

    fn ensure_schema(&mut self) -> Result<(), DbError> {
        if table_count(&self.conn)? == 0 {
            let tx = self.conn.transaction()?;
            tx.execute_batch(SCHEMA_V1_SQL)?;
            tx.commit()?;
        }
        verify_schema_meta(&self.conn)?;
        self.ensure_dossier_researching_status()?;
        Ok(())
    }

    fn ensure_dossier_researching_status(&mut self) -> Result<(), DbError> {
        let ddl: Option<String> = self
            .conn
            .query_row(
                "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'topic_dossiers'",
                [],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(sql) = ddl {
            if !sql.contains("researching") {
                self.conn.pragma_update(None, "foreign_keys", "OFF")?;
                let res = (|| -> Result<(), DbError> {
                    let tx = self.conn.transaction()?;
                    tx.execute_batch(
                        "CREATE TABLE topic_dossiers_new (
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
                         INSERT INTO topic_dossiers_new SELECT id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at_ms, updated_at_ms FROM topic_dossiers;
                         DROP TABLE topic_dossiers;
                         ALTER TABLE topic_dossiers_new RENAME TO topic_dossiers;
                         CREATE INDEX idx_topic_dossiers_updated ON topic_dossiers(updated_at_ms DESC);
                         CREATE INDEX idx_topic_dossiers_status_platform ON topic_dossiers(status, target_platform, updated_at_ms DESC);",
                    )?;
                    tx.commit()?;
                    Ok(())
                })();
                let _ = self.conn.pragma_update(None, "foreign_keys", "ON");
                res?;
            }
        }
        Ok(())
    }

    /// Open (creating if needed) a writer connection with the required WAL and
    /// integrity pragmas, initializing `STRICT` Schema v1 on an empty file.
    pub fn open_writer(path: impl AsRef<Path>) -> Result<Self, DbError> {
        let path = path.as_ref().to_path_buf();
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)
                    .map_err(|err| DbError::Unavailable(err.to_string()))?;
            }
        }
        let conn = Connection::open(&path)?;
        let mut db = Self {
            conn,
            path,
            read_only: false,
        };
        db.configure_writer()?;
        db.ensure_schema()?;
        Ok(db)
    }

    /// Open the default database under the isolated Rust data directory for
    /// writing.
    pub fn open_default_writer() -> Result<Self, DbError> {
        Self::open_writer(default_db_path())
    }

    /// Open an existing schema-v1 database strictly read-only.
    ///
    /// Never touches WAL configuration (`journal_mode`) and sets
    /// `query_only = ON`, so it can never mutate the database.
    pub fn open_read_only(path: impl AsRef<Path>) -> Result<Self, DbError> {
        let path = path.as_ref().to_path_buf();
        if !path.is_file() {
            return Err(DbError::Unavailable(format!(
                "database file does not exist: {}",
                path.display()
            )));
        }
        let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
        let conn = Connection::open_with_flags(&path, flags).map_err(DbError::from_sqlite)?;
        conn.busy_timeout(Duration::from_millis(250))?;
        conn.pragma_update(None, "foreign_keys", "ON")
            .map_err(DbError::from_sqlite)?;
        conn.pragma_update(None, "query_only", "ON")
            .map_err(DbError::from_sqlite)?;
        let db = Self {
            conn,
            path,
            read_only: true,
        };
        verify_schema_meta(&db.conn)?;
        Ok(db)
    }

    /// Open the default database strictly read-only.
    pub fn open_default_read_only() -> Result<Self, DbError> {
        Self::open_read_only(default_db_path())
    }

    /// Borrow the underlying connection for repository functions.
    #[must_use]
    pub fn conn(&self) -> &Connection {
        &self.conn
    }

    /// Mutably borrow the underlying connection (e.g. for transactions).
    #[must_use]
    pub fn conn_mut(&mut self) -> &mut Connection {
        &mut self.conn
    }

    /// Database file path.
    #[must_use]
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Whether this handle was opened in strict read-only mode.
    #[must_use]
    pub fn is_read_only(&self) -> bool {
        self.read_only
    }

    /// Read the locked `schema_version` from `schema_meta`.
    pub fn schema_version(&self) -> Result<i64, DbError> {
        let raw: String = self.conn.query_row(
            "SELECT value FROM schema_meta WHERE key = 'schema_version'",
            [],
            |row| row.get(0),
        )?;
        raw.parse::<i64>()
            .map_err(|_| DbError::SchemaCorrupt(format!("invalid schema_version: {raw}")))
    }

    /// Read the locked `schema_family` from `schema_meta`.
    pub fn schema_family(&self) -> Result<String, DbError> {
        let value: String = self.conn.query_row(
            "SELECT value FROM schema_meta WHERE key = 'schema_family'",
            [],
            |row| row.get(0),
        )?;
        Ok(value)
    }

    /// Names of all ordinary tables in the database.
    pub fn table_names(&self) -> Result<Vec<String>, DbError> {
        let mut stmt = self.conn.prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        let mut names = Vec::new();
        for row in rows {
            names.push(row?);
        }
        Ok(names)
    }

    /// Run a closure inside an immediate transaction.
    pub fn with_immediate_transaction<T>(
        &mut self,
        f: impl FnOnce(&rusqlite::Transaction<'_>) -> Result<T, DbError>,
    ) -> Result<T, DbError> {
        let tx = self
            .conn
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let value = f(&tx)?;
        tx.commit()?;
        Ok(value)
    }

    /// Safely replace this open writer database with a verified snapshot file and reopen it.
    pub fn restore_from_snapshot(&mut self, snapshot_name: &str, now_ms: i64) -> Result<(), DbError> {
        if self.read_only {
            return Err(DbError::Unavailable(
                "cannot restore snapshot on a read-only database".to_string(),
            ));
        }
        let target_path = self.path.clone();
        let snapshot_path = crate::repo::stability::validate_snapshot_path(&target_path, snapshot_name)?;
        // Create a pre-restore safety snapshot before swapping.
        let _ = crate::repo::stability::create_db_snapshot(&self.conn, &target_path, "pre-restore", now_ms);
        let _ = self.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");

        // Replace the active connection with an in-memory placeholder to release file locks on Windows.
        let mem = Connection::open_in_memory()?;
        let old_conn = std::mem::replace(&mut self.conn, mem);
        drop(old_conn);

        let mut wal_os = target_path.as_os_str().to_os_string();
        wal_os.push("-wal");
        let mut shm_os = target_path.as_os_str().to_os_string();
        shm_os.push("-shm");
        let _ = fs::remove_file(Path::new(&wal_os));
        let _ = fs::remove_file(Path::new(&shm_os));

        fs::copy(&snapshot_path, &target_path)
            .map_err(|err| DbError::Unavailable(format!("restore copy failed: {err}")))?;

        let reopened = Self::open_writer(&target_path)?;
        self.conn = reopened.conn;
        let _ = crate::repo::stability::record_stability_event(
            &self.conn,
            "snapshot-restored",
            "info",
            now_ms,
        );
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn creates_full_strict_schema_and_pragmas() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("data").join("glassnews.db")).unwrap();
        assert_eq!(db.schema_version().unwrap(), 1);
        assert_eq!(db.schema_family().unwrap(), "rust-strict-v1");
        assert!(!db.is_read_only());

        // Required writer pragmas.
        let fk: i64 = db
            .conn()
            .query_row("PRAGMA foreign_keys", [], |row| row.get(0))
            .unwrap();
        assert_eq!(fk, 1);
        let journal: String = db
            .conn()
            .query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .unwrap();
        assert_eq!(journal.to_ascii_lowercase(), "wal");
        let sync: i64 = db
            .conn()
            .query_row("PRAGMA synchronous", [], |row| row.get(0))
            .unwrap();
        assert_eq!(sync, 1);
        let autocheckpoint: i64 = db
            .conn()
            .query_row("PRAGMA wal_autocheckpoint", [], |row| row.get(0))
            .unwrap();
        assert_eq!(autocheckpoint, 1000);
        let journal_limit: i64 = db
            .conn()
            .query_row("PRAGMA journal_size_limit", [], |row| row.get(0))
            .unwrap();
        assert_eq!(journal_limit, 67_108_864);

        let tables = db.table_names().unwrap();
        for required in [
            // domain 1
            "sources",
            "source_rank_history",
            "source_adapters_state",
            "feeds",
            "feed_groups",
            "feed_group_members",
            "current_board",
            // domain 2
            "topics",
            "topic_sources",
            "topic_identity_map",
            "topic_curation_overrides",
            "observation_runs",
            "topic_observations",
            "topic_snapshots",
            "topic_changes",
            "trend_daily_cache",
            // domain 3
            "report_revisions",
            "report_revision_stats",
            "source_provenance",
            "topic_rumor_state",
            "evidence_exclusions",
            "progress_receipts",
            // domain 4
            "article_cache",
            "article_highlights",
            "read_items",
            "reading_progress",
            "reading_history",
            "audio_playback_state",
            "external_comment_cache",
            "local_imported_docs",
            "translation_cache",
            "image_proxy_map",
            // domain 5
            "topic_dossiers",
            "dossier_items",
            "dossier_drafts",
            "daily_briefings",
            "briefing_article_refs",
            "weekly_reviews",
            "saved_searches",
            "search_index_docs",
            "search_index_fts",
            "index_pending",
            // domain 6
            "web_watch_sources",
            "search_watch_feeds",
            "rule_matches",
            "webhook_deliveries",
            // domain 7
            "feed_sync_accounts",
            "feed_sync_item_map",
            "feed_sync_outbox",
            "local_sync_tombstones",
            "local_sync_runs",
            // domain 8
            "debate_runs",
            "swarm_runs",
            "swarm_interviews",
            "interview_failed_usage",
            "copilot_sessions",
            "copilot_messages",
            "text_embeddings_cache",
            // domain 9
            "schema_meta",
            "workspace_state",
            "stability_events",
            "health_snapshots",
        ] {
            assert!(tables.iter().any(|name| name == required), "missing table {required}");
        }

        // Every ordinary table must be STRICT; only the FTS5 virtual table and
        // its internal shadow tables are exempt.
        for table in &tables {
            if table == "search_index_fts" || table.starts_with("search_index_fts_") {
                continue;
            }
            let sql: String = db
                .conn()
                .query_row(
                    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?1",
                    [table],
                    |row| row.get(0),
                )
                .unwrap();
            assert!(
                sql.to_ascii_uppercase().contains("STRICT"),
                "table {table} is not STRICT"
            );
        }
    }

    #[test]
    fn sensitive_tables_have_no_secret_columns() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("glassnews.db")).unwrap();
        for table in [
            "sources",
            "web_watch_sources",
            "search_watch_feeds",
            "webhook_deliveries",
            "feed_sync_accounts",
            "feed_sync_outbox",
            "workspace_state",
        ] {
            let mut stmt = db
                .conn()
                .prepare(&format!("PRAGMA table_info({table})"))
                .unwrap();
            let names: Vec<String> = stmt
                .query_map([], |row| row.get::<_, String>(1))
                .unwrap()
                .map(|name| name.unwrap().to_ascii_lowercase())
                .collect();
            assert!(!names.is_empty(), "table {table} not found");
            for column in &names {
                for forbidden in [
                    "api_key",
                    "apikey",
                    "password",
                    "secret",
                    "cookie",
                    "webhook_url",
                ] {
                    assert!(
                        !column.contains(forbidden),
                        "table {table} has forbidden column {column}"
                    );
                }
            }
        }
    }

    #[test]
    fn key_guardrail_constraints_are_enforced() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("glassnews.db")).unwrap();
        // article_highlights.category CHECK.
        let bad_category = db.conn().execute(
            "INSERT INTO article_highlights (
                id, article_url, normalized_url, article_title, block_index, start_offset,
                end_offset, quote_text, category, created_at_ms, updated_at_ms
             ) VALUES ('h1', 'https://e.com/a', 'https://e.com/a', 't', 0, 0, 1, 'q', 'bogus', 1, 1)",
            [],
        );
        assert!(bad_category.is_err());
        // swarm_interviews.is_synthetic must stay 1.
        db.conn()
            .execute(
                "INSERT INTO swarm_runs (id, topic_id, provider_id, provider_kind, model, status, started_at_ms)
                 VALUES ('run1', 'topic1', 'p', 'k', 'm', 'completed', 1)",
                [],
            )
            .unwrap();
        let synthetic_zero = db.conn().execute(
            "INSERT INTO swarm_interviews (
                id, run_id, cohort_id, cluster_id, question, answer, is_synthetic, created_at_ms
             ) VALUES ('i1', 'run1', 'c', 'cl', 'q', 'a', 0, 1)",
            [],
        );
        assert!(synthetic_zero.is_err());
        // stability_events rolling cap (500) and health_snapshots cap (400).
        {
            let tx = db.conn().unchecked_transaction().unwrap();
            for i in 0..510 {
                tx.execute(
                    "INSERT INTO stability_events (id, kind, severity, created_at_ms)
                     VALUES (?1, 'io-fault', 'info', ?2)",
                    rusqlite::params![format!("e{i}"), i],
                )
                .unwrap();
            }
            for i in 0..410 {
                tx.execute(
                    "INSERT INTO health_snapshots (id, taken_at_ms, db_bytes, wal_bytes)
                     VALUES (?1, ?2, 1, 0)",
                    rusqlite::params![format!("s{i}"), i],
                )
                .unwrap();
            }
            tx.commit().unwrap();
        }
        let events: i64 = db
            .conn()
            .query_row("SELECT count(*) FROM stability_events", [], |row| row.get(0))
            .unwrap();
        let snapshots: i64 = db
            .conn()
            .query_row("SELECT count(*) FROM health_snapshots", [], |row| row.get(0))
            .unwrap();
        assert_eq!(events, 500);
        assert_eq!(snapshots, 400);
    }

    #[test]
    fn read_only_connection_never_writes_or_changes_wal() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("glassnews.db");
        {
            let db = GlassNewsDb::open_writer(&path).unwrap();
            db.conn()
                .execute(
                    "INSERT INTO workspace_state(id, payload_json, updated_at_ms) VALUES (1, '{\"ok\":true}', 7)",
                    [],
                )
                .unwrap();
        }
        let ro = GlassNewsDb::open_read_only(&path).unwrap();
        assert!(ro.is_read_only());
        let payload: String = ro
            .conn()
            .query_row("SELECT payload_json FROM workspace_state WHERE id = 1", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(payload, "{\"ok\":true}");
        // Read-only connection must reject writes.
        let write = ro
            .conn()
            .execute(
                "INSERT INTO workspace_state(id, payload_json, updated_at_ms) VALUES (1, '{}', 8)",
                [],
            );
        assert!(write.is_err());
        // Journal mode stays WAL and data is unchanged.
        let journal: String = ro
            .conn()
            .query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .unwrap();
        assert_eq!(journal.to_ascii_lowercase(), "wal");
    }

    #[test]
    fn read_only_errors_for_missing_and_newer_schema() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("missing.db");
        let err = GlassNewsDb::open_read_only(&missing).unwrap_err();
        assert_eq!(err.code(), "DB_UNAVAILABLE");
        assert_eq!(err, err.clone());

        let path = dir.path().join("future.db");
        {
            let db = GlassNewsDb::open_writer(&path).unwrap();
            db.conn()
                .execute(
                    "UPDATE schema_meta SET value = '2' WHERE key = 'schema_version'",
                    [],
                )
                .unwrap();
        }
        let err = GlassNewsDb::open_read_only(&path).unwrap_err();
        assert_eq!(err.code(), "SCHEMA_NEWER_THAN_SUPPORTED");
        assert_eq!(
            err,
            DbError::SchemaNewerThanSupported {
                found: 2,
                supported: 1
            }
        );

        // Writer opening a newer schema is also rejected.
        let err = GlassNewsDb::open_writer(&path).unwrap_err();
        assert_eq!(err.code(), "SCHEMA_NEWER_THAN_SUPPORTED");
    }
}
