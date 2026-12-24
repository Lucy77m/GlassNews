//! M5 stability, crash circuit breaker, session sentinel, health snapshots,
//! retention preview/pruning with permanent asset protection, DB snapshots,
//! and desensitized diagnostic bundle generation.

use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::conn::GlassNewsDb;
use crate::error::DbError;

/// Rolling crash circuit-breaker window: 5 minutes.
pub const CRASH_WINDOW_MS: i64 = 300_000;
/// Crashes within `CRASH_WINDOW_MS` required to trip Safe Mode.
pub const CRASH_LOOP_THRESHOLD: usize = 3;
/// Maximum retained database snapshots.
pub const MAX_DB_SNAPSHOTS: usize = 8;

const ALLOWED_EVENT_KINDS: &[&str] = &[
    "renderer-gone",
    "child-gone",
    "unresponsive",
    "reader-view-crash",
    "crash-loop",
    "unclean-exit",
    "integrity-failed",
    "io-fault",
    "snapshot-created",
    "snapshot-restored",
    "migration-failed",
    "resume-catchup",
    "retention-run",
    "settings-corrupt",
    "uncaught-exception",
];

const ALLOWED_SEVERITIES: &[&str] = &["info", "warn", "error"];

/// Format Unix ms as RFC-3339 UTC.
#[must_use]
pub fn format_iso_utc(ms: i64) -> String {
    let nanos = i128::from(ms) * 1_000_000;
    OffsetDateTime::from_unix_timestamp_nanos(nanos)
        .ok()
        .and_then(|dt| dt.format(&Rfc3339).ok())
        .unwrap_or_else(|| "1970-01-01T00:00:00Z".to_string())
}

/// Recent stability event item matching `src/contracts/r24.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StabilityEventItem {
    pub kind: String,
    pub time: String,
    pub severity: String,
}

/// Runtime health summary matching `src/contracts/r24.ts`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthSummary {
    pub counts: BTreeMap<String, i64>,
    pub db_bytes: u64,
    pub wal_bytes: u64,
    pub rss_mb: u64,
    pub events: Vec<StabilityEventItem>,
    pub trend: Vec<u64>,
}

/// Retention preview / execution result matching `src/contracts/r24.ts`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RetentionSummary {
    pub rows: BTreeMap<String, i64>,
    pub bytes: u64,
}

/// Record a bounded, zero-PII stability event.
pub fn record_stability_event(
    conn: &Connection,
    kind: &str,
    severity: &str,
    now_ms: i64,
) -> Result<(), DbError> {
    if !ALLOWED_EVENT_KINDS.contains(&kind) {
        return Err(DbError::InvalidData(format!(
            "unsupported stability event kind: {kind}"
        )));
    }
    let sev = if ALLOWED_SEVERITIES.contains(&severity) {
        severity
    } else {
        "warn"
    };
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO stability_events (id, kind, severity, detail_json, created_at_ms)
         VALUES (?1, ?2, ?3, '{}', ?4)",
        params![id, kind, sev, now_ms],
    )?;
    Ok(())
}

fn file_size_or_zero(path: &Path) -> u64 {
    fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}

/// Collect health summary and optionally persist a rolling health snapshot (cap 400).
pub fn get_health_summary(
    conn: &Connection,
    db_path: &Path,
    now_ms: i64,
    rss_mb: u64,
    startup_ms: Option<i64>,
    last_sync_ms: Option<i64>,
    record_snapshot: bool,
) -> Result<HealthSummary, DbError> {
    let db_bytes = file_size_or_zero(db_path);
    let mut wal_os = db_path.as_os_str().to_os_string();
    wal_os.push("-wal");
    let wal_bytes = file_size_or_zero(Path::new(&wal_os));

    let mut table_stmt = conn.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )?;
    let table_names: Vec<String> = table_stmt
        .query_map([], |r| r.get::<_, String>(0))?
        .filter_map(Result::ok)
        .collect();

    let mut counts = BTreeMap::new();
    for name in table_names {
        if !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
            continue;
        }
        if name.starts_with("search_index_fts_") {
            continue;
        }
        let sql = format!("SELECT count(*) FROM \"{name}\"");
        if let Ok(n) = conn.query_row(&sql, [], |r| r.get::<_, i64>(0)) {
            counts.insert(name, n);
        }
    }

    if record_snapshot {
        let counts_json = serde_json::to_string(&counts).unwrap_or_else(|_| "{}".to_string());
        let snap_id = Uuid::new_v4().to_string();
        let _ = conn.execute(
            "INSERT INTO health_snapshots (
                id, taken_at_ms, db_bytes, wal_bytes, row_counts_json, rss_mb, heap_mb, startup_ms, last_sync_ms
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8)",
            params![
                snap_id,
                now_ms,
                i64::try_from(db_bytes).unwrap_or(i64::MAX),
                i64::try_from(wal_bytes).unwrap_or(i64::MAX),
                counts_json,
                rss_mb as f64,
                startup_ms,
                last_sync_ms,
            ],
        );
    }

    let mut trend_stmt = conn.prepare(
        "SELECT db_bytes + wal_bytes FROM health_snapshots ORDER BY taken_at_ms DESC, rowid DESC LIMIT 40",
    )?;
    let mut trend: Vec<u64> = trend_stmt
        .query_map([], |r| r.get::<_, i64>(0))?
        .filter_map(Result::ok)
        .map(|v| u64::try_from(v.max(0)).unwrap_or(0))
        .collect();
    trend.reverse();

    let mut ev_stmt = conn.prepare(
        "SELECT kind, severity, created_at_ms FROM stability_events ORDER BY created_at_ms DESC, rowid DESC LIMIT 12",
    )?;
    let events: Vec<StabilityEventItem> = ev_stmt
        .query_map([], |r| {
            let kind: String = r.get(0)?;
            let severity: String = r.get(1)?;
            let ts: i64 = r.get(2)?;
            Ok(StabilityEventItem {
                kind,
                severity,
                time: format_iso_utc(ts),
            })
        })?
        .filter_map(Result::ok)
        .collect();

    Ok(HealthSummary {
        counts,
        db_bytes,
        wal_bytes,
        rss_mb,
        events,
        trend,
    })
}

/// Probe both SQLite integrity (`PRAGMA quick_check`) and storage writability
/// using a rolled-back savepoint so healthy storage is never polluted.
pub fn probe_storage_writable(conn: &Connection) -> bool {
    let integrity: Result<String, _> = conn.query_row("PRAGMA quick_check", [], |r| r.get(0));
    if !matches!(integrity, Ok(ref s) if s.eq_ignore_ascii_case("ok")) {
        return false;
    }
    if conn.execute_batch("SAVEPOINT gn_storage_probe;").is_err() {
        return false;
    }
    let write_ok = conn
        .execute(
            "INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('__gn_probe', '1')",
            [],
        )
        .is_ok();
    let _ = conn.execute_batch("ROLLBACK TO SAVEPOINT gn_storage_probe; RELEASE SAVEPOINT gn_storage_probe;");
    write_ok
}

fn normalize_url_key(raw: &str) -> String {
    raw.trim().trim_end_matches('/').to_ascii_lowercase()
}

struct ProtectedAssets {
    source_ids: HashSet<String>,
    topic_ids: HashSet<String>,
    urls: HashSet<String>,
}

fn collect_json_strings(val: &Value, keys: &[&str], out: &mut HashSet<String>, normalize_url: bool) {
    match val {
        Value::Object(map) => {
            for (k, v) in map {
                if keys.iter().any(|target| k.eq_ignore_ascii_case(target)) {
                    match v {
                        Value::String(s) if !s.trim().is_empty() => {
                            out.insert(if normalize_url {
                                normalize_url_key(s)
                            } else {
                                s.trim().to_string()
                            });
                        }
                        Value::Array(items) => {
                            for item in items {
                                if let Some(s) = item.as_str() {
                                    if !s.trim().is_empty() {
                                        out.insert(if normalize_url {
                                            normalize_url_key(s)
                                        } else {
                                            s.trim().to_string()
                                        });
                                    }
                                } else if let Some(obj) = item.as_object() {
                                    for field in ["id", "topicId", "sourceId", "url", "articleUrl"] {
                                        if let Some(s) = obj.get(field).and_then(Value::as_str) {
                                            if !s.trim().is_empty() {
                                                let is_url = field.to_ascii_lowercase().contains("url");
                                                if is_url == normalize_url {
                                                    out.insert(if normalize_url {
                                                        normalize_url_key(s)
                                                    } else {
                                                        s.trim().to_string()
                                                    });
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        _ => {}
                    }
                }
                collect_json_strings(v, keys, out, normalize_url);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                collect_json_strings(item, keys, out, normalize_url);
            }
        }
        _ => {}
    }
}

/// Collect all permanently retention-protected user assets:
/// `topic_dossiers`, `dossier_items`, `article_highlights`,
/// `topic_curation_overrides`, `local_imported_docs`, `offline_pinned` snapshots,
/// and workspace favorites/saved bookmarks.
fn collect_protected_assets(conn: &Connection) -> Result<ProtectedAssets, DbError> {
    let mut source_ids = HashSet::new();
    let mut topic_ids = HashSet::new();
    let mut urls = HashSet::new();

    // 1. Dossier items (topics, sources, articles/URLs).
    {
        let mut stmt = conn.prepare("SELECT item_kind, entity_id, url FROM dossier_items")?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
            ))
        })?;
        for row in rows.flatten() {
            let (kind, entity_id, url) = row;
            if kind == "topic" {
                topic_ids.insert(entity_id);
            } else if kind == "source" {
                source_ids.insert(entity_id);
            } else if !entity_id.is_empty() {
                topic_ids.insert(entity_id.clone());
                source_ids.insert(entity_id);
            }
            if let Some(u) = url {
                if !u.trim().is_empty() {
                    urls.insert(normalize_url_key(&u));
                }
            }
        }
    }

    // 2. Article highlights.
    {
        let mut stmt = conn.prepare("SELECT article_url, normalized_url FROM article_highlights")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        for (a, n) in rows.flatten() {
            urls.insert(normalize_url_key(&a));
            urls.insert(normalize_url_key(&n));
        }
    }

    // 3. Topic curation overrides (reversible merge/split).
    {
        let mut stmt = conn.prepare(
            "SELECT source_id, from_topic_id, to_topic_id FROM topic_curation_overrides",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, Option<String>>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        for (src, from_t, to_t) in rows.flatten() {
            if let Some(s) = src {
                if !s.is_empty() {
                    source_ids.insert(s);
                }
            }
            if !from_t.is_empty() {
                topic_ids.insert(from_t);
            }
            if !to_t.is_empty() {
                topic_ids.insert(to_t);
            }
        }
    }

    // 4. Local imported documents.
    {
        let mut stmt = conn.prepare("SELECT doc_url FROM local_imported_docs")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        for doc_url in rows.flatten() {
            urls.insert(normalize_url_key(&doc_url));
        }
    }

    // 5. Offline pinned snapshots.
    {
        let mut stmt = conn.prepare("SELECT url FROM article_cache WHERE offline_pinned = 1")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        for u in rows.flatten() {
            urls.insert(normalize_url_key(&u));
        }
    }

    // 6. Workspace favorites / saved bookmarks / tracked topics.
    if let Ok(payload_raw) = conn.query_row(
        "SELECT payload_json FROM workspace_state WHERE id = 1",
        [],
        |r| r.get::<_, String>(0),
    ) {
        if let Ok(val) = serde_json::from_str::<Value>(&payload_raw) {
            collect_json_strings(
                &val,
                &[
                    "favoriteTopicIds",
                    "savedTopicIds",
                    "pinnedTopicIds",
                    "followedTopicIds",
                    "trackedTopicIds",
                ],
                &mut topic_ids,
                false,
            );
            collect_json_strings(
                &val,
                &["favoriteSourceIds", "savedSourceIds"],
                &mut source_ids,
                false,
            );
            collect_json_strings(
                &val,
                &[
                    "savedUrls",
                    "bookmarkedUrls",
                    "favoriteUrls",
                    "savedItems",
                    "bookmarks",
                ],
                &mut urls,
                true,
            );
        }
    }

    // Protect all sources belonging to a protected topic.
    if !topic_ids.is_empty() {
        let mut stmt = conn.prepare("SELECT topic_id, source_id FROM topic_sources")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        for (tid, sid) in rows.flatten() {
            if topic_ids.contains(&tid) {
                source_ids.insert(sid);
            }
        }
    }

    Ok(ProtectedAssets {
        source_ids,
        topic_ids,
        urls,
    })
}

fn execute_retention_inner(
    conn: &Connection,
    days: u32,
    now_ms: i64,
) -> Result<RetentionSummary, DbError> {
    if days == 0 || days > 3650 {
        return Err(DbError::InvalidData(format!(
            "retention days must be between 1 and 3650 (got {days})"
        )));
    }
    let cutoff_ms = now_ms.saturating_sub(i64::from(days) * 86_400_000);
    let read_cutoff_ms = now_ms.saturating_sub(i64::from(days.max(90)) * 86_400_000);

    let page_size: i64 = conn.query_row("PRAGMA page_size", [], |r| r.get(0)).unwrap_or(4096);
    let freelist_before: i64 = conn
        .query_row("PRAGMA freelist_count", [], |r| r.get(0))
        .unwrap_or(0);

    let protected = collect_protected_assets(conn)?;
    let mut rows = BTreeMap::<String, i64>::new();

    // 1. Daily briefings older than max(days, 90).
    let deleted_briefings = i64::try_from(conn.execute(
        "DELETE FROM daily_briefings WHERE generated_at_ms < ?1",
        [read_cutoff_ms],
    )?)
    .unwrap_or(0);
    let _ = conn.execute(
        "UPDATE article_cache SET offline_pinned = 0, pin_owner = NULL
         WHERE pin_owner = 'briefing'
           AND NOT EXISTS (SELECT 1 FROM briefing_article_refs r WHERE r.url_hash = article_cache.url_hash)",
        [],
    );

    // 2. Expired unprotected sources.
    let mut deleted_sources = 0_i64;
    let expired_sources: Vec<(String, String)> = {
        let mut stmt = conn.prepare(
            "SELECT id, url FROM sources WHERE COALESCE(captured_at_ms, published_at_ms, 0) < ?1",
        )?;
        let rows = stmt
            .query_map([cutoff_ms], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?
            .filter_map(Result::ok)
            .collect();
        rows
    };
    for (id, url) in expired_sources {
        if protected.source_ids.contains(&id) || protected.urls.contains(&normalize_url_key(&url)) {
            continue;
        }
        deleted_sources += i64::try_from(conn.execute("DELETE FROM sources WHERE id = ?1", [&id])?).unwrap_or(0);
    }

    // 3. Orphan unprotected topics.
    let mut deleted_topics = 0_i64;
    let orphan_topics: Vec<String> = {
        let mut stmt = conn.prepare(
            "SELECT id FROM topics
             WHERE updated_at_ms < ?1
               AND id NOT IN (SELECT DISTINCT topic_id FROM topic_sources)",
        )?;
        let rows = stmt
            .query_map([cutoff_ms], |r| r.get::<_, String>(0))?
            .filter_map(Result::ok)
            .collect();
        rows
    };
    for tid in orphan_topics {
        if protected.topic_ids.contains(&tid) {
            continue;
        }
        deleted_topics += i64::try_from(conn.execute("DELETE FROM topics WHERE id = ?1", [&tid])?).unwrap_or(0);
    }

    // 4. Unpinned expired article_cache rows.
    let mut deleted_articles = 0_i64;
    let expired_articles: Vec<(String, String)> = {
        let mut stmt = conn.prepare(
            "SELECT url_hash, url FROM article_cache
             WHERE offline_pinned = 0 AND fetched_at_ms < ?1",
        )?;
        let rows = stmt
            .query_map([cutoff_ms], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?
            .filter_map(Result::ok)
            .collect();
        rows
    };
    for (url_hash, url) in expired_articles {
        if protected.urls.contains(&normalize_url_key(&url)) {
            continue;
        }
        deleted_articles +=
            i64::try_from(conn.execute("DELETE FROM article_cache WHERE url_hash = ?1", [&url_hash])?)
                .unwrap_or(0);
    }

    // 5. Auxiliary ephemeral/log tables (never touching dossiers, highlights, curations, local_docs).
    let deleted_read_items = i64::try_from(conn.execute(
        "DELETE FROM read_items WHERE read_at_ms < ?1",
        [read_cutoff_ms],
    )?)
    .unwrap_or(0);
    let deleted_reading_progress = i64::try_from(conn.execute(
        "DELETE FROM reading_progress WHERE updated_at_ms < ?1",
        [read_cutoff_ms],
    )?)
    .unwrap_or(0);
    let deleted_rank_history = i64::try_from(conn.execute(
        "DELETE FROM source_rank_history WHERE observed_at_ms < ?1",
        [cutoff_ms],
    )?)
    .unwrap_or(0);
    let deleted_rule_matches = i64::try_from(conn.execute(
        "DELETE FROM rule_matches WHERE matched_at_ms < ?1",
        [cutoff_ms],
    )?)
    .unwrap_or(0);
    let deleted_webhook_deliveries = i64::try_from(conn.execute(
        "DELETE FROM webhook_deliveries WHERE delivered_at_ms < ?1",
        [cutoff_ms],
    )?)
    .unwrap_or(0);
    let deleted_comments_cache = i64::try_from(conn.execute(
        "DELETE FROM external_comment_cache WHERE expires_at_ms < ?1 OR fetched_at_ms < ?2",
        params![now_ms, cutoff_ms],
    )?)
    .unwrap_or(0);
    let deleted_reading_history = i64::try_from(conn.execute(
        "DELETE FROM reading_history WHERE last_read_at_ms < ?1",
        [read_cutoff_ms],
    )?)
    .unwrap_or(0);
    let deleted_embeddings = i64::try_from(conn.execute(
        "DELETE FROM text_embeddings_cache WHERE last_used_at_ms < ?1",
        [cutoff_ms],
    )?)
    .unwrap_or(0);
    let deleted_sync_runs = i64::try_from(conn.execute(
        "DELETE FROM local_sync_runs WHERE started_at_ms < ?1",
        [cutoff_ms],
    )?)
    .unwrap_or(0);
    let deleted_tombstones = i64::try_from(conn.execute(
        "DELETE FROM local_sync_tombstones WHERE deleted_at_ms < ?1",
        [read_cutoff_ms],
    )?)
    .unwrap_or(0);

    rows.insert("deletedSources".to_string(), deleted_sources);
    rows.insert("deletedTopics".to_string(), deleted_topics);
    rows.insert("deletedArticleCache".to_string(), deleted_articles);
    rows.insert("deletedReadItems".to_string(), deleted_read_items);
    rows.insert("deletedDailyBriefings".to_string(), deleted_briefings);
    rows.insert("deletedReadingProgress".to_string(), deleted_reading_progress);
    rows.insert("deletedRankHistory".to_string(), deleted_rank_history);
    rows.insert("deletedRuleMatches".to_string(), deleted_rule_matches);
    rows.insert(
        "deletedWebhookDeliveries".to_string(),
        deleted_webhook_deliveries,
    );
    rows.insert(
        "deletedExternalCommentCache".to_string(),
        deleted_comments_cache,
    );
    rows.insert(
        "deletedReadingHistory".to_string(),
        deleted_reading_history,
    );
    rows.insert("deletedTextEmbeddings".to_string(), deleted_embeddings);
    rows.insert("deletedLocalSyncRuns".to_string(), deleted_sync_runs);
    rows.insert("deletedLocalSyncTombstones".to_string(), deleted_tombstones);

    let freelist_after: i64 = conn
        .query_row("PRAGMA freelist_count", [], |r| r.get(0))
        .unwrap_or(freelist_before);
    let freed_pages = (freelist_after - freelist_before).max(0);
    let total_deleted: i64 = rows.values().copied().sum();
    let est_bytes = if freed_pages > 0 {
        u64::try_from(freed_pages.saturating_mul(page_size)).unwrap_or(0)
    } else {
        u64::try_from(total_deleted.max(0).saturating_mul(512)).unwrap_or(0)
    };

    Ok(RetentionSummary {
        rows,
        bytes: est_bytes,
    })
}

/// Non-destructive preview of retention cleanup (executed inside a rolled-back savepoint).
pub fn preview_retention(
    conn: &Connection,
    days: u32,
    now_ms: i64,
) -> Result<RetentionSummary, DbError> {
    conn.execute_batch("SAVEPOINT gn_retention_preview;")?;
    let res = execute_retention_inner(conn, days, now_ms);
    let _ = conn.execute_batch(
        "ROLLBACK TO SAVEPOINT gn_retention_preview; RELEASE SAVEPOINT gn_retention_preview;",
    );
    res
}

/// Commit retention cleanup, keeping all permanently protected user assets intact.
pub fn run_retention(
    conn: &Connection,
    days: u32,
    now_ms: i64,
) -> Result<RetentionSummary, DbError> {
    conn.execute_batch("SAVEPOINT gn_retention_run;")?;
    match execute_retention_inner(conn, days, now_ms) {
        Ok(summary) => {
            conn.execute_batch("RELEASE SAVEPOINT gn_retention_run;")?;
            let _ = record_stability_event(conn, "retention-run", "info", now_ms);
            let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
            Ok(summary)
        }
        Err(err) => {
            let _ = conn.execute_batch(
                "ROLLBACK TO SAVEPOINT gn_retention_run; RELEASE SAVEPOINT gn_retention_run;",
            );
            Err(err)
        }
    }
}

/// Snapshots directory next to `glassnews.db`.
#[must_use]
pub fn snapshots_dir(db_path: &Path) -> PathBuf {
    db_path
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("snapshots")
}

/// Validate a snapshot filename strictly (no path traversal or odd characters).
#[must_use]
pub fn is_valid_snapshot_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 120
        && name.ends_with(".db")
        && !name.contains("..")
        && !name.contains('/')
        && !name.contains('\\')
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
}

/// Create a consistent SQLite snapshot via `VACUUM INTO` and trim old snapshots beyond `MAX_DB_SNAPSHOTS`.
pub fn create_db_snapshot(
    conn: &Connection,
    db_path: &Path,
    reason: &str,
    now_ms: i64,
) -> Result<String, DbError> {
    let dir = snapshots_dir(db_path);
    fs::create_dir_all(&dir).map_err(|e| DbError::Unavailable(e.to_string()))?;
    let safe_reason: String = reason
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(24)
        .collect();
    let tag = if safe_reason.is_empty() {
        "manual"
    } else {
        safe_reason.as_str()
    };
    let filename = format!("glassnews-v1-{now_ms}-{tag}.db");
    let target = dir.join(&filename);
    if target.exists() {
        let _ = fs::remove_file(&target);
    }
    let target_str = target
        .to_str()
        .ok_or_else(|| DbError::InvalidData("snapshot path is not valid UTF-8".to_string()))?;
    conn.execute("VACUUM INTO ?1", [target_str])?;
    let _ = record_stability_event(conn, "snapshot-created", "info", now_ms);

    // Prune oldest snapshots beyond cap.
    let mut existing = list_db_snapshots(db_path);
    if existing.len() > MAX_DB_SNAPSHOTS {
        for old in existing.drain(MAX_DB_SNAPSHOTS..) {
            let _ = fs::remove_file(dir.join(old));
        }
    }
    Ok(filename)
}

/// List valid snapshot filenames sorted newest first.
#[must_use]
pub fn list_db_snapshots(db_path: &Path) -> Vec<String> {
    let dir = snapshots_dir(db_path);
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .filter_map(Result::ok)
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|name| is_valid_snapshot_name(name))
        .collect();
    names.sort_by(|a, b| b.cmp(a));
    names
}

/// Verify a snapshot file before restoration: exists, valid `rust-strict-v1`, passes `PRAGMA quick_check`.
pub fn validate_snapshot_path(db_path: &Path, name: &str) -> Result<PathBuf, DbError> {
    if !is_valid_snapshot_name(name) {
        return Err(DbError::InvalidData(format!("invalid snapshot name: {name}")));
    }
    let candidate = snapshots_dir(db_path).join(name);
    if !candidate.is_file() {
        return Err(DbError::InvalidData(format!("snapshot not found: {name}")));
    }
    let ro = GlassNewsDb::open_read_only(&candidate)?;
    let check: String = ro
        .conn()
        .query_row("PRAGMA quick_check", [], |r| r.get(0))?;
    if !check.eq_ignore_ascii_case("ok") {
        return Err(DbError::SchemaCorrupt(format!(
            "snapshot failed quick_check: {check}"
        )));
    }
    Ok(candidate)
}

/// Rolling 5-minute crash circuit breaker (persisted under `<data_dir>/.crash-window.json`).
#[derive(Debug, Clone)]
pub struct CrashCircuitBreaker {
    path: PathBuf,
    timestamps: Vec<i64>,
}

impl CrashCircuitBreaker {
    /// Load persisted crash timestamps from `<data_dir>/.crash-window.json`.
    #[must_use]
    pub fn load(data_dir: &Path) -> Self {
        let path = data_dir.join(".crash-window.json");
        let timestamps = fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Vec<i64>>(&raw).ok())
            .unwrap_or_default();
        Self { path, timestamps }
    }

    /// Record a crash/fault at `now_ms`. Returns `true` when >= 3 crashes occurred in the last 5 min.
    pub fn record_crash(&mut self, now_ms: i64) -> bool {
        self.timestamps
            .retain(|&ts| now_ms.saturating_sub(ts) <= CRASH_WINDOW_MS && ts <= now_ms);
        self.timestamps.push(now_ms);
        self.persist();
        self.timestamps.len() >= CRASH_LOOP_THRESHOLD
    }

    /// Clear crash timestamps (e.g., when explicitly exiting safe mode into normal mode).
    pub fn reset(&mut self) {
        self.timestamps.clear();
        let _ = fs::remove_file(&self.path);
    }

    /// Number of crashes currently in the active 5-minute window at `now_ms`.
    #[must_use]
    pub fn recent_count(&self, now_ms: i64) -> usize {
        self.timestamps
            .iter()
            .filter(|&&ts| now_ms.saturating_sub(ts) <= CRASH_WINDOW_MS && ts <= now_ms)
            .count()
    }

    fn persist(&self) {
        if let Some(parent) = self.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string(&self.timestamps) {
            let _ = fs::write(&self.path, json);
        }
    }
}

/// Unclean-exit session sentinel (`.session-running`).
#[derive(Debug, Clone)]
pub struct SessionSentinel {
    path: PathBuf,
    unclean_previous_exit: bool,
}

impl SessionSentinel {
    /// Create or inspect `.session-running`. Returns `unclean_previous_exit = true` if left behind.
    pub fn start(data_dir: &Path, now_ms: i64) -> Result<Self, String> {
        fs::create_dir_all(data_dir).map_err(|e| e.to_string())?;
        let path = data_dir.join(".session-running");
        let unclean_previous_exit = path.exists();
        fs::write(&path, now_ms.to_string()).map_err(|e| e.to_string())?;
        Ok(Self {
            path,
            unclean_previous_exit,
        })
    }

    #[must_use]
    pub fn was_unclean(&self) -> bool {
        self.unclean_previous_exit
    }

    /// Remove sentinel cleanly on normal shutdown or planned relaunch.
    pub fn clear(&self) {
        let _ = fs::remove_file(&self.path);
    }
}

/// Scrub OS user home paths so diagnostic bundles never expose local usernames or directories.
#[must_use]
pub fn sanitize_user_paths(input: &str) -> String {
    let mut out = input.to_string();
    for var in ["USERPROFILE", "HOME", "APPDATA", "LOCALAPPDATA"] {
        if let Ok(val) = std::env::var(var) {
            let trimmed = val.trim();
            if trimmed.len() >= 3 {
                out = out.replace(trimmed, "<user>");
                let slash = trimmed.replace('\\', "/");
                out = out.replace(&slash, "<user>");
            }
        }
    }
    // Generic scrub for C:\Users\<name>, C:/Users/<name>, /Users/<name>, /home/<name>.
    scrub_prefixed_segment(&mut out, ":\\Users\\", '\\');
    scrub_prefixed_segment(&mut out, ":/Users/", '/');
    scrub_prefixed_segment(&mut out, "/home/", '/');
    scrub_prefixed_segment(&mut out, "/Users/", '/');
    out
}

fn scrub_prefixed_segment(text: &mut String, marker: &str, sep: char) {
    let mut search_from = 0_usize;
    while let Some(rel) = text[search_from..].find(marker) {
        let start = search_from + rel;
        let prefix_start = if marker.starts_with(':') && start > 0 {
            let prev = text.as_bytes()[start - 1];
            if prev.is_ascii_alphabetic() {
                start - 1
            } else {
                start
            }
        } else {
            start
        };
        let after_marker = start + marker.len();
        let end = text[after_marker..]
            .find(|c: char| c == sep || c.is_whitespace() || matches!(c, '"' | '\'' | ',' | '}' | ']'))
            .map(|offset| after_marker + offset)
            .unwrap_or(text.len());
        text.replace_range(prefix_start..end, "<user>");
        search_from = prefix_start + "<user>".len();
    }
}

fn is_sensitive_diag_key(key: &str) -> bool {
    let k = key.to_ascii_lowercase();
    for needle in [
        "apikey",
        "api_key",
        "api-key",
        "secret",
        "token",
        "password",
        "passwd",
        "passphrase",
        "credential",
        "authorization",
        "cookie",
        "webhook_url",
        "webhookurl",
        "signing_secret",
        "auth_header",
    ] {
        if k.contains(needle)
            && !matches!(
                k.as_str(),
                "tokenbudget"
                    | "tokensused"
                    | "token_budget"
                    | "tokens_used"
                    | "tokenconfigured"
                    | "hassecretconfigured"
                    | "hastokenconfigured"
            )
        {
            return true;
        }
    }
    false
}

fn looks_like_secret_text(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    lower.contains("bearer ")
        || raw.contains("sk-")
        || raw.contains("ghp_")
        || raw.contains("github_pat_")
        || raw.contains("glpat-")
        || raw.contains("AIza")
        || lower.contains("open.feishu.cn/open-apis/bot/v2/hook/")
        || lower.contains("oapi.dingtalk.com/robot/send")
        || lower.contains("qyapi.weixin.qq.com/cgi-bin/webhook/send")
        || lower.contains("api.telegram.org/bot")
        || lower.contains("discord.com/api/webhooks/")
        || lower.contains("hooks.slack.com/services/")
}

/// Recursively redact secrets and user paths inside any JSON value for diagnostic export.
#[must_use]
pub fn redact_diagnostic_value(value: &Value) -> Value {
    match value {
        Value::String(s) => {
            if looks_like_secret_text(s) {
                Value::String("••••".to_string())
            } else {
                Value::String(sanitize_user_paths(s))
            }
        }
        Value::Array(arr) => Value::Array(arr.iter().map(redact_diagnostic_value).collect()),
        Value::Object(obj) => {
            let mut out = Map::new();
            for (k, v) in obj {
                if is_sensitive_diag_key(k) {
                    out.insert(k.clone(), Value::String("••••".to_string()));
                } else {
                    out.insert(k.clone(), redact_diagnostic_value(v));
                }
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

/// Build a desensitized JSON + Markdown diagnostic bundle with zero secrets or user paths.
#[must_use]
pub fn build_diagnostic_bundle(raw_payload: &Value) -> (String, String) {
    let redacted = redact_diagnostic_value(raw_payload);
    let json = sanitize_user_paths(
        &serde_json::to_string_pretty(&redacted).unwrap_or_else(|_| "{}".to_string()),
    );
    let version = redacted
        .get("version")
        .and_then(Value::as_str)
        .unwrap_or("0.1.1");
    let generated_at = redacted
        .get("generatedAt")
        .and_then(Value::as_str)
        .unwrap_or("");
    let platform = redacted
        .get("environment")
        .and_then(|e| e.get("platform"))
        .and_then(Value::as_str)
        .unwrap_or("win32");
    let portable = redacted
        .get("environment")
        .and_then(|e| e.get("portable"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let integrity = redacted
        .get("database")
        .and_then(|d| d.get("integrity"))
        .and_then(Value::as_str)
        .unwrap_or("unknown");
    let md = format!(
        "# GlassNews Diagnostic Bundle (Desensitized)\n\n\
         - Version: {version}\n\
         - Generated: {generated_at}\n\
         - Platform: {platform} (portable={portable})\n\
         - SQLite quick_check: {integrity}\n\n\
         ```json\n{json}\n```\n"
    );
    (json, md)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use serde_json::json;

    #[test]
    fn crash_breaker_trips_at_three_within_five_minutes_and_expires() {
        let dir = tempfile::tempdir().unwrap();
        let mut breaker = CrashCircuitBreaker::load(dir.path());
        assert!(!breaker.record_crash(1_000));
        assert!(!breaker.record_crash(60_000));
        assert!(breaker.record_crash(120_000));
        assert_eq!(breaker.recent_count(120_000), 3);

        // Reload from disk preserves window.
        let mut reloaded = CrashCircuitBreaker::load(dir.path());
        assert_eq!(reloaded.recent_count(120_000), 3);
        // After 5+ minutes old crashes expire.
        assert!(!reloaded.record_crash(500_000));
        assert_eq!(reloaded.recent_count(500_000), 1);

        reloaded.reset();
        assert_eq!(reloaded.recent_count(500_000), 0);
    }

    #[test]
    fn session_sentinel_detects_unclean_exit_and_clears_cleanly() {
        let dir = tempfile::tempdir().unwrap();
        let first = SessionSentinel::start(dir.path(), 100).unwrap();
        assert!(!first.was_unclean());
        // Simulate crash without calling clear().
        let second = SessionSentinel::start(dir.path(), 200).unwrap();
        assert!(second.was_unclean());
        second.clear();
        let third = SessionSentinel::start(dir.path(), 300).unwrap();
        assert!(!third.was_unclean());
        third.clear();
    }

    #[test]
    fn retention_preview_and_run_protect_user_assets() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("glassnews.db")).unwrap();
        let now_ms = 1_750_000_000_000_i64;
        let old_ms = now_ms - 60 * 86_400_000;

        // Insert two old sources: one unprotected, one pinned by a dossier & highlight.
        db.conn()
            .execute(
                "INSERT INTO sources (id, url, platform, region, title, time_trust, captured_at_ms, content_hash, raw_payload_json)
                 VALUES ('src_old', 'https://example.com/old', 'weibo', 'cn', 'Old', 'observed_only', ?1, 'h1', '{}'),
                        ('src_keep', 'https://example.com/keep', 'weibo', 'cn', 'Keep', 'observed_only', ?1, 'h2', '{}')",
                [old_ms],
            )
            .unwrap();
        db.conn()
            .execute(
                "INSERT INTO topic_dossiers (id, title, created_at_ms, updated_at_ms)
                 VALUES ('dos1', 'Dossier', ?1, ?1)",
                [old_ms],
            )
            .unwrap();
        db.conn()
            .execute(
                "INSERT INTO dossier_items (id, dossier_id, item_kind, entity_id, title, url, added_at_ms)
                 VALUES ('di1', 'dos1', 'source', 'src_keep', 'Keep', 'https://example.com/keep', ?1)",
                [old_ms],
            )
            .unwrap();
        db.conn()
            .execute(
                "INSERT INTO article_cache (url_hash, url, title, blocks_json, status, offline_pinned, fetched_at_ms)
                 VALUES ('u1', 'https://example.com/old', 'Old', '[]', 'ok', 0, ?1),
                        ('u2', 'https://example.com/pinned', 'Pin', '[]', 'ok', 1, ?1)",
                [old_ms],
            )
            .unwrap();
        db.conn()
            .execute(
                "INSERT INTO local_imported_docs (id, doc_url, file_name, format, title, blocks_json, plain_text, created_at_ms, updated_at_ms)
                 VALUES ('doc1', 'glassnews://local/doc1', 'note.md', 'md', 'Note', '[]', 'hi', ?1, ?1)",
                [old_ms],
            )
            .unwrap();

        // Preview must not delete anything.
        let preview = preview_retention(db.conn(), 30, now_ms).unwrap();
        assert_eq!(preview.rows.get("deletedSources").copied(), Some(1));
        assert_eq!(preview.rows.get("deletedArticleCache").copied(), Some(1));
        let count_after_preview: i64 = db
            .conn()
            .query_row("SELECT count(*) FROM sources", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count_after_preview, 2);

        // Run deletes only unprotected expired rows.
        let ran = run_retention(db.conn(), 30, now_ms).unwrap();
        assert_eq!(ran.rows.get("deletedSources").copied(), Some(1));
        let remaining_src: String = db
            .conn()
            .query_row("SELECT id FROM sources", [], |r| r.get(0))
            .unwrap();
        assert_eq!(remaining_src, "src_keep");
        let pinned_left: i64 = db
            .conn()
            .query_row("SELECT count(*) FROM article_cache WHERE offline_pinned = 1", [], |r| r.get(0))
            .unwrap();
        assert_eq!(pinned_left, 1);
        let local_docs_left: i64 = db
            .conn()
            .query_row("SELECT count(*) FROM local_imported_docs", [], |r| r.get(0))
            .unwrap();
        assert_eq!(local_docs_left, 1);
    }

    #[test]
    fn snapshots_create_list_validate_and_reject_traversal() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("data").join("glassnews.db");
        let db = GlassNewsDb::open_writer(&db_path).unwrap();
        assert!(probe_storage_writable(db.conn()));

        let snap = create_db_snapshot(db.conn(), &db_path, "pre-upgrade", 1_750_000_000_000).unwrap();
        assert!(is_valid_snapshot_name(&snap));
        let listed = list_db_snapshots(&db_path);
        assert_eq!(listed, vec![snap.clone()]);

        let valid_path = validate_snapshot_path(&db_path, &snap).unwrap();
        assert!(valid_path.is_file());
        assert!(validate_snapshot_path(&db_path, "../evil.db").is_err());
        assert!(validate_snapshot_path(&db_path, "missing.db").is_err());

        let summary = get_health_summary(db.conn(), &db_path, 1_750_000_000_500, 64, Some(300), None, true).unwrap();
        assert!(!summary.trend.is_empty());
        assert!(summary.events.iter().any(|e| e.kind == "snapshot-created"));
    }

    #[test]
    fn diagnostic_bundle_redacts_secrets_and_user_paths() {
        let dirty = json!({
            "version": "0.1.1",
            "generatedAt": "2026-12-25T00:00:00Z",
            "environment": { "platform": "win32", "portable": false },
            "apiKey": "sk-secret-99999",
            "webhookUrl": "https://open.feishu.cn/open-apis/bot/v2/hook/secret123",
            "note": "opened C:\\Users\\Alice\\AppData\\Roaming\\GlassNews-Rust\\glassnews.db",
            "posix": "/home/bob/secrets",
            "database": { "integrity": "ok" }
        });
        let (json_str, md) = build_diagnostic_bundle(&dirty);
        assert!(!json_str.contains("sk-secret-99999"));
        assert!(!json_str.contains("secret123"));
        assert!(!json_str.contains("Alice"));
        assert!(!json_str.contains("bob"));
        assert!(json_str.contains("<user>"));
        assert!(md.contains("SQLite quick_check: ok"));
    }
}
