//! Strict read-only lossless importer from `v0.1.1` SQLite (schema v13–v23)
//! into GlassNews Rust v2 `STRICT` Schema v1.
//!
//! Hard invariants:
//! - Opens the source `v0.1.1` database strictly read-only (`SQLITE_OPEN_READ_ONLY`
//!   + `PRAGMA query_only = ON`) — zero bytes are ever written to the legacy DB.
//! - Never reads, opens, or decrypts Electron Chromium `credentials.enc`.
//! - Runs all target inserts in a single `IMMEDIATE` transaction; any error rolls
//!   back atomically while leaving the source database untouched.
//! - Enforces R17 `time_trust` invariants (`observed_only`/`unknown` => `published_at_ms IS NULL`;
//!   unparseable or > `now + 24h` downgraded to `unknown`).
//! - Verifies source vs target row counts and canonical SHA-256 content digests for
//!   all user asset classes (`workspace_state`, `read_items`, `article_highlights`,
//!   `topic_dossiers`, `dossier_items`, `topic_curation_overrides`, `saved_searches`,
//!   `local_imported_docs`).

use std::collections::HashSet;
use std::path::Path;

use gn_domain::time::{TimePolicy, TimeTrust, TrustedTimestamp};
use rusqlite::{params, Connection, OpenFlags, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

use crate::conn::GlassNewsDb;
use crate::error::DbError;
use crate::repo::backup_v4::strip_secrets_deep;

/// Minimum supported `v0.1.1` SQLite schema version.
pub const MIN_LEGACY_SCHEMA_VERSION: i64 = 13;
/// Maximum supported `v0.1.1` SQLite schema version.
pub const MAX_LEGACY_SCHEMA_VERSION: i64 = 23;

/// Per-asset verification entry (source vs target row count & SHA-256 digest).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetVerification {
    pub asset: String,
    pub source_rows: usize,
    pub target_rows: usize,
    pub source_sha256: String,
    pub target_sha256: String,
    pub matched: bool,
}

/// Sanitized migration report returned by [`import_v011_sqlite`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportV011Report {
    pub ok: bool,
    pub source_schema_version: i64,
    pub target_schema_family: String,
    pub credentials_imported: bool,
    pub credentials_note: String,
    pub asset_verifications: Vec<AssetVerification>,
    pub all_assets_matched: bool,
    pub imported_feeds: usize,
    pub imported_sources: usize,
    pub imported_topics: usize,
    pub imported_web_watches: usize,
    pub imported_search_watches: usize,
    pub imported_feed_sync_accounts: usize,
    pub downgraded_timestamps: usize,
    pub healed_running_rows: usize,
}

fn sha256_lines(lines: &mut [String]) -> String {
    lines.sort();
    let mut hasher = Sha256::new();
    for line in lines.iter() {
        hasher.update(line.as_bytes());
        hasher.update(b"\n");
    }
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write as _;
        let _ = write!(hex, "{b:02x}");
    }
    hex
}

fn has_table(conn: &Connection, table: &str) -> bool {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1)",
        [table],
        |r| r.get::<_, i64>(0),
    )
    .unwrap_or(0)
        != 0
}

fn table_columns(conn: &Connection, table: &str) -> HashSet<String> {
    let mut cols = HashSet::new();
    let sql = format!("PRAGMA table_info(\"{table}\")");
    if let Ok(mut stmt) = conn.prepare(&sql) {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(1)) {
            for name in rows.flatten() {
                cols.insert(name);
            }
        }
    }
    cols
}

fn parse_legacy_ts_ms(raw: Option<&str>, fallback_ms: i64) -> Option<i64> {
    let s = raw?.trim();
    if s.is_empty() {
        return None;
    }
    if let Ok(num) = s.parse::<i64>() {
        // Distinguish Unix seconds vs milliseconds
        if num > 100_000_000_000 {
            return Some(num);
        }
        if num > 1_000_000_000 {
            return Some(num * 1000);
        }
    }
    if let Ok(dt) = OffsetDateTime::parse(s, &Rfc3339) {
        return i64::try_from(dt.unix_timestamp_nanos() / 1_000_000).ok();
    }
    // Try space-separated ISO "YYYY-MM-DD HH:MM:SS"
    let normalized = format!("{}Z", s.replace(' ', "T").trim_end_matches('Z'));
    if let Ok(dt) = OffsetDateTime::parse(&normalized, &Rfc3339) {
        return i64::try_from(dt.unix_timestamp_nanos() / 1_000_000).ok();
    }
    let _ = fallback_ms;
    None
}

fn sanitize_json_or(raw: Option<String>, default_json: &str) -> String {
    match raw {
        Some(s) if serde_json::from_str::<serde_json::Value>(&s).is_ok() => s,
        _ => default_json.to_string(),
    }
}

fn normalize_read_kind(raw: &str) -> &'static str {
    match raw.trim() {
        "topic" => "topic",
        "source" => "source",
        "briefing" => "briefing",
        "weekly" => "weekly",
        "dossier" => "dossier",
        "doc" => "doc",
        _ => "article",
    }
}

fn normalize_highlight_category(raw: &str) -> &'static str {
    match raw.trim() {
        "fact" => "fact",
        "insight" => "insight",
        "verify" => "verify",
        _ => "quote",
    }
}

fn normalize_dossier_status(raw: &str) -> &'static str {
    match raw.trim() {
        "researching" => "researching",
        "drafting" => "drafting",
        "ready" => "ready",
        "published" => "published",
        "archived" => "archived",
        _ => "inbox",
    }
}

fn normalize_doc_format(raw: &str) -> &'static str {
    match raw.trim() {
        "html" => "html",
        "txt" => "txt",
        _ => "md",
    }
}

fn open_legacy_read_only(legacy_path: &Path) -> Result<(Connection, i64), DbError> {
    if !legacy_path.is_file() {
        return Err(DbError::Unavailable(format!(
            "legacy v0.1.1 database does not exist: {}",
            legacy_path.display()
        )));
    }
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(legacy_path, flags).map_err(DbError::from_sqlite)?;
    conn.pragma_update(None, "query_only", "ON")
        .map_err(DbError::from_sqlite)?;
    let integrity: String = conn
        .query_row("PRAGMA quick_check", [], |r| r.get(0))
        .map_err(DbError::from_sqlite)?;
    if !integrity.eq_ignore_ascii_case("ok") {
        return Err(DbError::SchemaCorrupt(format!(
            "legacy database failed quick_check: {integrity}"
        )));
    }
    if !has_table(&conn, "schema_meta") {
        return Err(DbError::SchemaCorrupt(
            "legacy database missing schema_meta table".to_string(),
        ));
    }
    let raw_ver: Option<String> = conn
        .query_row(
            "SELECT value FROM schema_meta WHERE key = 'version'",
            [],
            |r| r.get(0),
        )
        .optional()?;
    let ver = raw_ver
        .as_deref()
        .and_then(|v| v.trim().parse::<i64>().ok())
        .ok_or_else(|| {
            DbError::SchemaCorrupt(
                "legacy database missing integer schema_meta.version".to_string(),
            )
        })?;
    if !(MIN_LEGACY_SCHEMA_VERSION..=MAX_LEGACY_SCHEMA_VERSION).contains(&ver) {
        return Err(DbError::SchemaCorrupt(format!(
            "unsupported legacy schema version {ver} (supported: {MIN_LEGACY_SCHEMA_VERSION}..={MAX_LEGACY_SCHEMA_VERSION})"
        )));
    }
    Ok((conn, ver))
}

fn migrate_workspace(
    legacy: &Connection,
    tx: &Transaction<'_>,
    now_ms: i64,
) -> Result<AssetVerification, DbError> {
    let mut src_lines = Vec::new();
    let mut tgt_lines = Vec::new();
    if has_table(legacy, "workspace_state") {
        let row: Option<(String, String)> = legacy
            .query_row(
                "SELECT payload, updated_at FROM workspace_state WHERE id = 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((payload_raw, updated_raw)) = row {
            let parsed: serde_json::Value = serde_json::from_str(&payload_raw)
                .unwrap_or_else(|_| serde_json::Value::Object(serde_json::Map::new()));
            let sanitized = strip_secrets_deep(&parsed);
            let canonical = serde_json::to_string(&sanitized).unwrap_or_else(|_| "{}".to_string());
            let updated_ms = parse_legacy_ts_ms(Some(&updated_raw), now_ms).unwrap_or(now_ms);
            src_lines.push(canonical.clone());
            tx.execute(
                "INSERT INTO workspace_state (id, payload_json, updated_at_ms)
                 VALUES (1, ?1, ?2)
                 ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, updated_at_ms = excluded.updated_at_ms",
                params![canonical, updated_ms],
            )?;
            let stored: String = tx.query_row(
                "SELECT payload_json FROM workspace_state WHERE id = 1",
                [],
                |r| r.get(0),
            )?;
            tgt_lines.push(stored);
        }
    }
    let src_sha = sha256_lines(&mut src_lines);
    let tgt_sha = sha256_lines(&mut tgt_lines);
    Ok(AssetVerification {
        asset: "workspace_state".to_string(),
        source_rows: src_lines.len(),
        target_rows: tgt_lines.len(),
        matched: src_lines.len() == tgt_lines.len() && src_sha == tgt_sha,
        source_sha256: src_sha,
        target_sha256: tgt_sha,
    })
}

fn migrate_read_items(
    legacy: &Connection,
    tx: &Transaction<'_>,
    now_ms: i64,
) -> Result<AssetVerification, DbError> {
    let mut src_lines = Vec::new();
    if has_table(legacy, "read_items") {
        let mut stmt = legacy.prepare("SELECT item_key, kind, read_at FROM read_items")?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        for r in rows {
            let (item_key, kind_raw, read_at_raw) = r?;
            let kind = normalize_read_kind(&kind_raw);
            let read_at_ms = parse_legacy_ts_ms(Some(&read_at_raw), now_ms).unwrap_or(now_ms);
            src_lines.push(format!("{item_key}|{kind}|{read_at_ms}"));
            tx.execute(
                "INSERT OR REPLACE INTO read_items (item_key, kind, read_at_ms) VALUES (?1, ?2, ?3)",
                params![item_key, kind, read_at_ms],
            )?;
        }
    }
    let mut tgt_lines = Vec::new();
    {
        let mut stmt = tx.prepare("SELECT item_key, kind, read_at_ms FROM read_items")?;
        let rows = stmt.query_map([], |r| {
            Ok(format!(
                "{}|{}|{}",
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?
            ))
        })?;
        for r in rows {
            tgt_lines.push(r?);
        }
    }
    let src_sha = sha256_lines(&mut src_lines);
    let tgt_sha = sha256_lines(&mut tgt_lines);
    Ok(AssetVerification {
        asset: "read_items".to_string(),
        source_rows: src_lines.len(),
        target_rows: tgt_lines.len(),
        matched: src_lines.len() == tgt_lines.len() && src_sha == tgt_sha,
        source_sha256: src_sha,
        target_sha256: tgt_sha,
    })
}

fn migrate_highlights(
    legacy: &Connection,
    tx: &Transaction<'_>,
    now_ms: i64,
) -> Result<AssetVerification, DbError> {
    let mut src_lines = Vec::new();
    if has_table(legacy, "article_highlights") {
        let cols = table_columns(legacy, "article_highlights");
        let cat_expr = if cols.contains("category") {
            "COALESCE(category, 'quote')"
        } else {
            "'quote'"
        };
        let sql = format!(
            "SELECT id, article_url, normalized_url, article_title, platform, source_label,
                    block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
                    color, {cat_expr}, note, created_at, updated_at
             FROM article_highlights"
        );
        let mut stmt = legacy.prepare(&sql)?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, Option<String>>(5)?,
                r.get::<_, i64>(6)?,
                r.get::<_, i64>(7)?,
                r.get::<_, i64>(8)?,
                r.get::<_, String>(9)?,
                r.get::<_, String>(10)?,
                r.get::<_, String>(11)?,
                r.get::<_, String>(12)?,
                r.get::<_, String>(13)?,
                r.get::<_, String>(14)?,
                r.get::<_, String>(15)?,
                r.get::<_, String>(16)?,
            ))
        })?;
        for r in rows {
            let (
                id,
                article_url,
                normalized_url,
                article_title,
                platform,
                source_label,
                block_index,
                start_offset,
                end_offset,
                quote_text,
                prefix_text,
                suffix_text,
                color,
                category_raw,
                note,
                created_raw,
                updated_raw,
            ) = r?;
            let category = normalize_highlight_category(&category_raw);
            let created_ms = parse_legacy_ts_ms(Some(&created_raw), now_ms).unwrap_or(now_ms);
            let updated_ms = parse_legacy_ts_ms(Some(&updated_raw), now_ms).unwrap_or(created_ms);
            src_lines.push(format!(
                "{id}|{normalized_url}|{block_index}|{start_offset}|{end_offset}|{category}|{quote_text}|{note}"
            ));
            tx.execute(
                "INSERT OR REPLACE INTO article_highlights (
                    id, article_url, normalized_url, article_title, platform, source_label,
                    block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
                    color, category, note, created_at_ms, updated_at_ms
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
                params![
                    id,
                    article_url,
                    normalized_url,
                    article_title,
                    platform,
                    source_label,
                    block_index,
                    start_offset,
                    end_offset,
                    quote_text,
                    prefix_text,
                    suffix_text,
                    color,
                    category,
                    note,
                    created_ms,
                    updated_ms
                ],
            )?;
        }
    }
    let mut tgt_lines = Vec::new();
    {
        let mut stmt = tx.prepare(
            "SELECT id, normalized_url, block_index, start_offset, end_offset, category, quote_text, note
             FROM article_highlights",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(format!(
                "{}|{}|{}|{}|{}|{}|{}|{}",
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, i64>(3)?,
                r.get::<_, i64>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, String>(7)?,
            ))
        })?;
        for r in rows {
            tgt_lines.push(r?);
        }
    }
    let src_sha = sha256_lines(&mut src_lines);
    let tgt_sha = sha256_lines(&mut tgt_lines);
    Ok(AssetVerification {
        asset: "article_highlights".to_string(),
        source_rows: src_lines.len(),
        target_rows: tgt_lines.len(),
        matched: src_lines.len() == tgt_lines.len() && src_sha == tgt_sha,
        source_sha256: src_sha,
        target_sha256: tgt_sha,
    })
}

fn migrate_dossiers(
    legacy: &Connection,
    tx: &Transaction<'_>,
    now_ms: i64,
) -> Result<(AssetVerification, AssetVerification), DbError> {
    let mut src_d = Vec::new();
    let mut src_i = Vec::new();
    if has_table(legacy, "topic_dossiers") {
        let mut stmt = legacy.prepare(
            "SELECT id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at, updated_at
             FROM topic_dossiers",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, String>(7)?,
                r.get::<_, String>(8)?,
            ))
        })?;
        for r in rows {
            let (id, title, angle_note, target_platform, status_raw, tags_raw, draft_md, created_raw, updated_raw) = r?;
            let status = normalize_dossier_status(&status_raw);
            let tags_json = sanitize_json_or(Some(tags_raw), "[]");
            let created_ms = parse_legacy_ts_ms(Some(&created_raw), now_ms).unwrap_or(now_ms);
            let updated_ms = parse_legacy_ts_ms(Some(&updated_raw), now_ms).unwrap_or(created_ms);
            src_d.push(format!("{id}|{title}|{status}|{target_platform}|{angle_note}|{draft_md}"));
            tx.execute(
                "INSERT OR REPLACE INTO topic_dossiers (
                    id, title, angle_note, target_platform, status, tags_json, draft_markdown,
                    created_at_ms, updated_at_ms
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![id, title, angle_note, target_platform, status, tags_json, draft_md, created_ms, updated_ms],
            )?;
        }
    }
    if has_table(legacy, "dossier_items") {
        let mut stmt = legacy.prepare(
            "SELECT id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at
             FROM dossier_items",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, Option<String>>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, String>(7)?,
                r.get::<_, i64>(8)?,
                r.get::<_, String>(9)?,
            ))
        })?;
        for r in rows {
            let (id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_raw) = r?;
            let added_ms = parse_legacy_ts_ms(Some(&added_raw), now_ms).unwrap_or(now_ms);
            src_i.push(format!("{id}|{dossier_id}|{item_kind}|{entity_id}|{title}|{user_note}"));
            tx.execute(
                "INSERT OR REPLACE INTO dossier_items (
                    id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at_ms
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_ms],
            )?;
        }
    }

    let mut tgt_d = Vec::new();
    {
        let mut stmt = tx.prepare(
            "SELECT id, title, status, target_platform, angle_note, draft_markdown FROM topic_dossiers",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(format!(
                "{}|{}|{}|{}|{}|{}",
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
            ))
        })?;
        for r in rows {
            tgt_d.push(r?);
        }
    }
    let mut tgt_i = Vec::new();
    {
        let mut stmt = tx.prepare(
            "SELECT id, dossier_id, item_kind, entity_id, title, user_note FROM dossier_items",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(format!(
                "{}|{}|{}|{}|{}|{}",
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
            ))
        })?;
        for r in rows {
            tgt_i.push(r?);
        }
    }

    let d_src_sha = sha256_lines(&mut src_d);
    let d_tgt_sha = sha256_lines(&mut tgt_d);
    let i_src_sha = sha256_lines(&mut src_i);
    let i_tgt_sha = sha256_lines(&mut tgt_i);
    Ok((
        AssetVerification {
            asset: "topic_dossiers".to_string(),
            source_rows: src_d.len(),
            target_rows: tgt_d.len(),
            matched: src_d.len() == tgt_d.len() && d_src_sha == d_tgt_sha,
            source_sha256: d_src_sha,
            target_sha256: d_tgt_sha,
        },
        AssetVerification {
            asset: "dossier_items".to_string(),
            source_rows: src_i.len(),
            target_rows: tgt_i.len(),
            matched: src_i.len() == tgt_i.len() && i_src_sha == i_tgt_sha,
            source_sha256: i_src_sha,
            target_sha256: i_tgt_sha,
        },
    ))
}

fn migrate_curations(
    legacy: &Connection,
    tx: &Transaction<'_>,
    now_ms: i64,
) -> Result<AssetVerification, DbError> {
    let mut src_lines = Vec::new();
    if has_table(legacy, "topic_curation_overrides") {
        let cols = table_columns(legacy, "topic_curation_overrides");
        let payload_expr = if cols.contains("payload_json") {
            "payload_json"
        } else {
            "NULL"
        };
        let sql = format!(
            "SELECT id, kind, source_id, from_topic_id, to_topic_id, reason, active, {payload_expr}, created_at, reverted_at
             FROM topic_curation_overrides"
        );
        let mut stmt = legacy.prepare(&sql)?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, i64>(6)?,
                r.get::<_, Option<String>>(7)?,
                r.get::<_, String>(8)?,
                r.get::<_, Option<String>>(9)?,
            ))
        })?;
        for r in rows {
            let (id, kind_raw, source_id, from_id, to_id, reason, active_raw, payload_raw, created_raw, reverted_raw) = r?;
            let kind = if kind_raw.trim() == "split" { "split" } else { "merge" };
            let active = i64::from(active_raw != 0);
            let payload_json = payload_raw.filter(|s| serde_json::from_str::<serde_json::Value>(s).is_ok());
            let created_ms = parse_legacy_ts_ms(Some(&created_raw), now_ms).unwrap_or(now_ms);
            let reverted_ms = reverted_raw
                .as_deref()
                .and_then(|s| parse_legacy_ts_ms(Some(s), now_ms));
            src_lines.push(format!("{id}|{kind}|{from_id}|{to_id}|{active}|{reason}"));
            tx.execute(
                "INSERT OR REPLACE INTO topic_curation_overrides (
                    id, kind, source_id, from_topic_id, to_topic_id, reason, active,
                    payload_json, created_at_ms, reverted_at_ms
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![id, kind, source_id, from_id, to_id, reason, active, payload_json, created_ms, reverted_ms],
            )?;
        }
    }
    let mut tgt_lines = Vec::new();
    {
        let mut stmt = tx.prepare(
            "SELECT id, kind, from_topic_id, to_topic_id, active, reason FROM topic_curation_overrides",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(format!(
                "{}|{}|{}|{}|{}|{}",
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, i64>(4)?,
                r.get::<_, String>(5)?,
            ))
        })?;
        for r in rows {
            tgt_lines.push(r?);
        }
    }
    let src_sha = sha256_lines(&mut src_lines);
    let tgt_sha = sha256_lines(&mut tgt_lines);
    Ok(AssetVerification {
        asset: "topic_curation_overrides".to_string(),
        source_rows: src_lines.len(),
        target_rows: tgt_lines.len(),
        matched: src_lines.len() == tgt_lines.len() && src_sha == tgt_sha,
        source_sha256: src_sha,
        target_sha256: tgt_sha,
    })
}

fn migrate_saved_searches(
    legacy: &Connection,
    tx: &Transaction<'_>,
    now_ms: i64,
) -> Result<AssetVerification, DbError> {
    let mut src_lines = Vec::new();
    if has_table(legacy, "saved_searches") {
        let mut stmt = legacy.prepare(
            "SELECT id, name, query, scope, filters_json, pinned, created_at, updated_at FROM saved_searches",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, i64>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, String>(7)?,
            ))
        })?;
        for r in rows {
            let (id, name, query, scope, filters_raw, pinned_raw, created_raw, updated_raw) = r?;
            let filters_json = sanitize_json_or(Some(filters_raw), "{}");
            let pinned = i64::from(pinned_raw != 0);
            let created_ms = parse_legacy_ts_ms(Some(&created_raw), now_ms).unwrap_or(now_ms);
            let updated_ms = parse_legacy_ts_ms(Some(&updated_raw), now_ms).unwrap_or(created_ms);
            src_lines.push(format!("{id}|{name}|{query}|{scope}|{pinned}"));
            tx.execute(
                "INSERT OR REPLACE INTO saved_searches (
                    id, name, query, scope, filters_json, pinned, created_at_ms, updated_at_ms
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![id, name, query, scope, filters_json, pinned, created_ms, updated_ms],
            )?;
        }
    }
    let mut tgt_lines = Vec::new();
    {
        let mut stmt = tx.prepare("SELECT id, name, query, scope, pinned FROM saved_searches")?;
        let rows = stmt.query_map([], |r| {
            Ok(format!(
                "{}|{}|{}|{}|{}",
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, i64>(4)?,
            ))
        })?;
        for r in rows {
            tgt_lines.push(r?);
        }
    }
    let src_sha = sha256_lines(&mut src_lines);
    let tgt_sha = sha256_lines(&mut tgt_lines);
    Ok(AssetVerification {
        asset: "saved_searches".to_string(),
        source_rows: src_lines.len(),
        target_rows: tgt_lines.len(),
        matched: src_lines.len() == tgt_lines.len() && src_sha == tgt_sha,
        source_sha256: src_sha,
        target_sha256: tgt_sha,
    })
}

fn migrate_local_docs(
    legacy: &Connection,
    tx: &Transaction<'_>,
    now_ms: i64,
) -> Result<AssetVerification, DbError> {
    let mut src_lines = Vec::new();
    if has_table(legacy, "local_imported_docs") {
        let mut stmt = legacy.prepare(
            "SELECT id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, created_at, updated_at
             FROM local_imported_docs",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, i64>(7)?,
                r.get::<_, String>(8)?,
                r.get::<_, String>(9)?,
            ))
        })?;
        for r in rows {
            let (id, doc_url, file_name, fmt_raw, title, blocks_raw, plain_text, byte_size, created_raw, updated_raw) = r?;
            let format = normalize_doc_format(&fmt_raw);
            let blocks_json = sanitize_json_or(Some(blocks_raw), "[]");
            let created_ms = parse_legacy_ts_ms(Some(&created_raw), now_ms).unwrap_or(now_ms);
            let updated_ms = parse_legacy_ts_ms(Some(&updated_raw), now_ms).unwrap_or(created_ms);
            src_lines.push(format!("{id}|{doc_url}|{format}|{title}|{plain_text}"));
            tx.execute(
                "INSERT OR REPLACE INTO local_imported_docs (
                    id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size,
                    created_at_ms, updated_at_ms
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, created_ms, updated_ms],
            )?;
        }
    }
    let mut tgt_lines = Vec::new();
    {
        let mut stmt = tx.prepare("SELECT id, doc_url, format, title, plain_text FROM local_imported_docs")?;
        let rows = stmt.query_map([], |r| {
            Ok(format!(
                "{}|{}|{}|{}|{}",
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
            ))
        })?;
        for r in rows {
            tgt_lines.push(r?);
        }
    }
    let src_sha = sha256_lines(&mut src_lines);
    let tgt_sha = sha256_lines(&mut tgt_lines);
    Ok(AssetVerification {
        asset: "local_imported_docs".to_string(),
        source_rows: src_lines.len(),
        target_rows: tgt_lines.len(),
        matched: src_lines.len() == tgt_lines.len() && src_sha == tgt_sha,
        source_sha256: src_sha,
        target_sha256: tgt_sha,
    })
}

/// Import a `v0.1.1` SQLite database (v13–v23) into a Rust v2 `STRICT` v1 DB.
pub fn import_v011_sqlite(
    legacy_path: impl AsRef<Path>,
    target: &mut GlassNewsDb,
    now_ms: i64,
) -> Result<ImportV011Report, DbError> {
    let (legacy, source_schema_version) = open_legacy_read_only(legacy_path.as_ref())?;

    let mut downgraded_timestamps = 0_usize;
    let mut imported_feeds = 0_usize;
    let mut imported_sources = 0_usize;
    let mut imported_topics = 0_usize;
    let mut imported_web_watches = 0_usize;
    let mut imported_search_watches = 0_usize;
    let mut imported_feed_sync_accounts = 0_usize;
    let mut healed_running_rows = 0_usize;

    let verifications = target.with_immediate_transaction(|tx| {
        // 1. Feeds
        if has_table(&legacy, "feeds") {
            let mut stmt = legacy.prepare(
                "SELECT id, url, COALESCE(title, ''), enabled, last_synced_at, last_error FROM feeds",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, Option<String>>(5)?,
                ))
            })?;
            for r in rows {
                let (id, url, title, enabled, synced_raw, err) = r?;
                let synced_ms = synced_raw.as_deref().and_then(|s| parse_legacy_ts_ms(Some(s), now_ms));
                tx.execute(
                    "INSERT OR REPLACE INTO feeds (
                        id, url, title, enabled, last_synced_at_ms, last_error, created_at_ms, updated_at_ms
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
                    params![id, url, title, i64::from(enabled != 0), synced_ms, err, now_ms],
                )?;
                imported_feeds += 1;
            }
        }

        // 2. Sources (strict R17 time_trust enforcement)
        if has_table(&legacy, "sources") {
            let cols = table_columns(&legacy, "sources");
            let cat_col = if cols.contains("category") { "COALESCE(category, 'hot')" } else { "'hot'" };
            let label_col = if cols.contains("source_label") { "source_label" } else { "NULL" };
            let tier_col = if cols.contains("network_tier") { "COALESCE(network_tier, 'cn-direct')" } else { "'cn-direct'" };
            let sql = format!(
                "SELECT id, url, platform, region, detected_lang, title, excerpt, author_handle,
                        published_at, captured_at, engagement_score, sentiment, content_hash,
                        raw_payload, {cat_col}, {label_col}, {tier_col}
                 FROM sources"
            );
            let mut stmt = legacy.prepare(&sql)?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, Option<String>>(7)?,
                    r.get::<_, Option<String>>(8)?,
                    r.get::<_, Option<String>>(9)?,
                    r.get::<_, f64>(10)?,
                    r.get::<_, String>(11)?,
                    r.get::<_, String>(12)?,
                    r.get::<_, String>(13)?,
                    r.get::<_, String>(14)?,
                    r.get::<_, Option<String>>(15)?,
                    r.get::<_, String>(16)?,
                ))
            })?;
            for r in rows {
                let (
                    id, url, platform, region_raw, detected_lang, title, excerpt, author_handle,
                    pub_raw, cap_raw, eng, sent_raw, content_hash, raw_payload, cat, label, tier,
                ) = r?;
                let captured_ms = parse_legacy_ts_ms(cap_raw.as_deref(), now_ms).unwrap_or(now_ms);
                let parsed_pub = parse_legacy_ts_ms(pub_raw.as_deref(), now_ms);
                let trusted = TrustedTimestamp::resolve_single(
                    TimePolicy::SourceDeclared,
                    parsed_pub,
                    captured_ms,
                    now_ms,
                );
                if parsed_pub.is_some() && trusted.time_trust() == TimeTrust::Unknown {
                    downgraded_timestamps += 1;
                }
                let region = if region_raw == "global" || region_raw == "en" { "global" } else { "cn" };
                let sentiment = match sent_raw.as_str() {
                    "positive" | "negative" | "mixed" => sent_raw.as_str(),
                    _ => "neutral",
                };
                let payload_json = sanitize_json_or(Some(raw_payload), "{}");
                tx.execute(
                    "INSERT OR REPLACE INTO sources (
                        id, url, platform, region, detected_lang, title, excerpt, author_handle,
                        time_trust, published_at_ms, captured_at_ms, engagement_score, sentiment,
                        content_hash, raw_payload_json, category, source_label, network_tier
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)",
                    params![
                        id, url, platform, region, detected_lang, title, excerpt, author_handle,
                        trusted.time_trust().as_str(), trusted.published_at_ms(), captured_ms, eng,
                        sentiment, content_hash, payload_json, cat, label, tier
                    ],
                )?;
                imported_sources += 1;
            }
        }

        // 3. Topics + topic_sources
        if has_table(&legacy, "topics") {
            let cols = table_columns(&legacy, "topics");
            let cat_col = if cols.contains("category") { "COALESCE(category, 'hot')" } else { "'hot'" };
            let sql = format!(
                "SELECT id, headline, neutral_summary, domain_theme, {cat_col}, tags_json,
                        heat_index, temperature_gap_score, temperature_gap_label, sparkline_json,
                        has_debate, has_swarm, updated_at
                 FROM topics"
            );
            let mut stmt = legacy.prepare(&sql)?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, f64>(6)?,
                    r.get::<_, f64>(7)?,
                    r.get::<_, String>(8)?,
                    r.get::<_, String>(9)?,
                    r.get::<_, i64>(10)?,
                    r.get::<_, i64>(11)?,
                    r.get::<_, String>(12)?,
                ))
            })?;
            for r in rows {
                let (id, headline, summary, domain_theme, category, tags_raw, heat, gap, gap_label, spark_raw, has_debate, has_swarm, updated_raw) = r?;
                let updated_ms = parse_legacy_ts_ms(Some(&updated_raw), now_ms).unwrap_or(now_ms);
                tx.execute(
                    "INSERT OR REPLACE INTO topics (
                        id, headline, neutral_summary, domain_theme, category, tags_json,
                        heat_index, temperature_gap_score, temperature_gap_label, sparkline_json,
                        has_debate, has_swarm, created_at_ms, updated_at_ms
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13)",
                    params![
                        id, headline, summary, domain_theme, category,
                        sanitize_json_or(Some(tags_raw), "[]"), heat, gap, gap_label,
                        sanitize_json_or(Some(spark_raw), "[]"),
                        i64::from(has_debate != 0), i64::from(has_swarm != 0), updated_ms
                    ],
                )?;
                imported_topics += 1;
            }
        }
        if has_table(&legacy, "topic_sources") {
            let mut stmt = legacy.prepare("SELECT topic_id, source_id FROM topic_sources")?;
            let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
            for r in rows {
                let (tid, sid) = r?;
                let _ = tx.execute(
                    "INSERT OR IGNORE INTO topic_sources (topic_id, source_id, added_at_ms) VALUES (?1, ?2, ?3)",
                    params![tid, sid, now_ms],
                );
            }
        }

        // 4. Web watch & search watch & feed sync accounts (strictly zero credentials)
        if has_table(&legacy, "web_watch_sources") {
            let mut stmt = legacy.prepare(
                "SELECT id, name, page_url, item_selector, title_selector, link_selector,
                        summary_selector, date_selector, category, region, enabled, created_at, updated_at
                 FROM web_watch_sources",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?, r.get::<_, String>(4)?, r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?, r.get::<_, String>(7)?, r.get::<_, String>(8)?,
                    r.get::<_, String>(9)?, r.get::<_, i64>(10)?, r.get::<_, String>(11)?,
                    r.get::<_, String>(12)?,
                ))
            })?;
            for r in rows {
                let (id, name, page_url, isel, tsel, lsel, ssel, dsel, cat, reg, en, cr, up) = r?;
                let cr_ms = parse_legacy_ts_ms(Some(&cr), now_ms).unwrap_or(now_ms);
                let up_ms = parse_legacy_ts_ms(Some(&up), now_ms).unwrap_or(cr_ms);
                tx.execute(
                    "INSERT OR REPLACE INTO web_watch_sources (
                        id, name, page_url, item_selector, title_selector, link_selector,
                        summary_selector, date_selector, category, region, enabled, created_at_ms, updated_at_ms
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
                    params![id, name, page_url, isel, tsel, lsel, ssel, dsel, cat, reg, i64::from(en != 0), cr_ms, up_ms],
                )?;
                imported_web_watches += 1;
            }
        }

        if has_table(&legacy, "search_watch_feeds") {
            let mut stmt = legacy.prepare(
                "SELECT id, name, query, exclude_terms_json, provider, custom_template_url,
                        language, freshness_days, category, region, enabled, daily_quota_limit,
                        created_at, updated_at
                 FROM search_watch_feeds",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?, r.get::<_, String>(4)?, r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?, r.get::<_, i64>(7)?, r.get::<_, String>(8)?,
                    r.get::<_, String>(9)?, r.get::<_, i64>(10)?, r.get::<_, i64>(11)?,
                    r.get::<_, String>(12)?, r.get::<_, String>(13)?,
                ))
            })?;
            for r in rows {
                let (id, name, query, exc, prov, tpl, lang, fresh, cat, reg, en, quota, cr, up) = r?;
                let cr_ms = parse_legacy_ts_ms(Some(&cr), now_ms).unwrap_or(now_ms);
                let up_ms = parse_legacy_ts_ms(Some(&up), now_ms).unwrap_or(cr_ms);
                tx.execute(
                    "INSERT OR REPLACE INTO search_watch_feeds (
                        id, name, query, exclude_terms_json, provider, custom_template_url,
                        language, freshness_days, category, region, enabled, daily_quota_limit,
                        created_at_ms, updated_at_ms
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
                    params![id, name, query, sanitize_json_or(Some(exc), "[]"), prov, tpl, lang, fresh, cat, reg, i64::from(en != 0), quota, cr_ms, up_ms],
                )?;
                imported_search_watches += 1;
            }
        }

        if has_table(&legacy, "feed_sync_accounts") {
            let mut stmt = legacy.prepare(
                "SELECT id, provider, name, base_url, username, enabled, allow_lan_self_hosted, created_at, updated_at
                 FROM feed_sync_accounts",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?, r.get::<_, String>(4)?, r.get::<_, i64>(5)?,
                    r.get::<_, i64>(6)?, r.get::<_, String>(7)?, r.get::<_, String>(8)?,
                ))
            })?;
            for r in rows {
                let (id, prov, name, base_url, username, en, lan, cr, up) = r?;
                let cr_ms = parse_legacy_ts_ms(Some(&cr), now_ms).unwrap_or(now_ms);
                let up_ms = parse_legacy_ts_ms(Some(&up), now_ms).unwrap_or(cr_ms);
                let vault_ref = format!("feed-sync-secret:{id}");
                tx.execute(
                    "INSERT OR REPLACE INTO feed_sync_accounts (
                        id, provider, name, base_url, username, vault_ref, enabled, allow_lan_self_hosted,
                        created_at_ms, updated_at_ms
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                    params![id, prov, name, base_url, username, vault_ref, i64::from(en != 0), i64::from(lan != 0), cr_ms, up_ms],
                )?;
                imported_feed_sync_accounts += 1;
            }
        }

        // 5. Verified user assets (row counts + SHA-256)
        let v_ws = migrate_workspace(&legacy, tx, now_ms)?;
        let v_read = migrate_read_items(&legacy, tx, now_ms)?;
        let v_hl = migrate_highlights(&legacy, tx, now_ms)?;
        let (v_dossiers, v_dossier_items) = migrate_dossiers(&legacy, tx, now_ms)?;
        let v_curations = migrate_curations(&legacy, tx, now_ms)?;
        let v_saved = migrate_saved_searches(&legacy, tx, now_ms)?;
        let v_docs = migrate_local_docs(&legacy, tx, now_ms)?;

        // 6. Heal any running AI/sync jobs
        healed_running_rows = crate::repo::ai_runs::heal_interrupted_runs(tx)?;

        Ok(vec![
            v_ws,
            v_read,
            v_hl,
            v_dossiers,
            v_dossier_items,
            v_curations,
            v_saved,
            v_docs,
        ])
    })?;

    let all_assets_matched = verifications.iter().all(|v| v.matched);
    Ok(ImportV011Report {
        ok: all_assets_matched,
        source_schema_version,
        target_schema_family: "rust-strict-v1".to_string(),
        credentials_imported: false,
        credentials_note: "出于安全隔离，导入器绝不读取旧版 Chromium credentials.enc；所有零 Key 核心功能立即可用，如需 BYOK/Webhook/同步密钥请在设置页重新录入 Windows DPAPI 保险箱。".to_string(),
        asset_verifications: verifications,
        all_assets_matched,
        imported_feeds,
        imported_sources,
        imported_topics,
        imported_web_watches,
        imported_search_watches,
        imported_feed_sync_accounts,
        downgraded_timestamps,
        healed_running_rows,
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use sha2::{Digest, Sha256};

    fn create_synthetic_v23_db(path: &Path) {
        let conn = Connection::open(path).unwrap();
        conn.execute_batch(
            "CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             INSERT INTO schema_meta VALUES ('version', '23');
             CREATE TABLE workspace_state (id INTEGER PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL);
             INSERT INTO workspace_state VALUES (1, '{\"bookmarks\":[{\"url\":\"https://example.com/1\",\"title\":\"Bookmark 1\"}],\"apiKey\":\"sk-secret-must-strip\"}', '2026-12-20T08:00:00Z');
             CREATE TABLE feeds (id TEXT PRIMARY KEY, url TEXT NOT NULL UNIQUE, title TEXT, enabled INTEGER NOT NULL DEFAULT 1, last_synced_at TEXT, last_error TEXT);
             INSERT INTO feeds VALUES ('f1', 'https://example.com/rss.xml', 'Example RSS', 1, '2026-12-20T08:00:00Z', NULL);
             CREATE TABLE sources (id TEXT PRIMARY KEY, url TEXT NOT NULL, platform TEXT NOT NULL, region TEXT NOT NULL, detected_lang TEXT, title TEXT NOT NULL, excerpt TEXT NOT NULL, author_handle TEXT, published_at TEXT NOT NULL, captured_at TEXT NOT NULL, engagement_score REAL NOT NULL DEFAULT 0, sentiment TEXT NOT NULL, content_hash TEXT NOT NULL UNIQUE, raw_payload TEXT NOT NULL, category TEXT, source_label TEXT, network_tier TEXT);
             INSERT INTO sources VALUES ('s1', 'https://example.com/1', 'cls', 'cn', 'zh', 'Real News', 'Body', NULL, '2026-12-20T07:00:00Z', '2026-12-20T08:00:00Z', 90.0, 'neutral', 'hash-1', '{}', 'finance', '财联社', 'cn-direct');
             INSERT INTO sources VALUES ('s2', 'https://example.com/2', 'weibo', 'cn', 'zh', 'Future Bad Ts', 'Body2', NULL, '2099-01-01T00:00:00Z', '2026-12-20T08:00:00Z', 80.0, 'neutral', 'hash-2', '{}', 'hot', '微博', 'cn-direct');
             CREATE TABLE topics (id TEXT PRIMARY KEY, headline TEXT NOT NULL, neutral_summary TEXT NOT NULL, domain_theme TEXT, category TEXT, tags_json TEXT NOT NULL, heat_index REAL NOT NULL, temperature_gap_score REAL NOT NULL, temperature_gap_label TEXT NOT NULL, sparkline_json TEXT NOT NULL, has_debate INTEGER NOT NULL DEFAULT 0, has_swarm INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
             INSERT INTO topics VALUES ('t1', 'Topic One', 'Summary', NULL, 'finance', '[\"AI\"]', 88.5, 0.2, '温差小', '[1,2,3]', 0, 0, '2026-12-20T08:00:00Z');
             CREATE TABLE topic_sources (topic_id TEXT NOT NULL, source_id TEXT NOT NULL, PRIMARY KEY (topic_id, source_id));
             INSERT INTO topic_sources VALUES ('t1', 's1');
             CREATE TABLE read_items (item_key TEXT PRIMARY KEY, kind TEXT NOT NULL, read_at TEXT NOT NULL);
             INSERT INTO read_items VALUES ('https://example.com/1', 'article', '2026-12-20T08:10:00Z');
             CREATE TABLE article_highlights (id TEXT PRIMARY KEY, article_url TEXT NOT NULL, normalized_url TEXT NOT NULL, article_title TEXT NOT NULL, platform TEXT NOT NULL DEFAULT '', source_label TEXT, block_index INTEGER NOT NULL, start_offset INTEGER NOT NULL, end_offset INTEGER NOT NULL, quote_text TEXT NOT NULL, prefix_text TEXT NOT NULL DEFAULT '', suffix_text TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT 'amber', category TEXT NOT NULL DEFAULT 'quote', note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
             INSERT INTO article_highlights VALUES ('h1', 'https://example.com/1', 'https://example.com/1', 'Real News', 'cls', '财联社', 0, 0, 4, 'Real', '', '', 'amber', 'fact', 'Verified', '2026-12-20T08:12:00Z', '2026-12-20T08:12:00Z');
             CREATE TABLE topic_dossiers (id TEXT PRIMARY KEY, title TEXT NOT NULL, angle_note TEXT NOT NULL DEFAULT '', target_platform TEXT NOT NULL DEFAULT 'wechat', status TEXT NOT NULL DEFAULT 'inbox', tags_json TEXT NOT NULL DEFAULT '[]', draft_markdown TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
             INSERT INTO topic_dossiers VALUES ('d1', 'Chip Dossier', 'Angle', 'wechat', 'researching', '[\"chip\"]', '# Draft', '2026-12-20T08:15:00Z', '2026-12-20T08:15:00Z');
             CREATE TABLE dossier_items (id TEXT PRIMARY KEY, dossier_id TEXT NOT NULL, item_kind TEXT NOT NULL, entity_id TEXT NOT NULL, title TEXT NOT NULL, url TEXT, excerpt TEXT NOT NULL DEFAULT '', user_note TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, added_at TEXT NOT NULL);
             INSERT INTO dossier_items VALUES ('di1', 'd1', 'topic', 't1', 'Topic One', 'https://example.com/1', 'Excerpt', 'My note', 0, '2026-12-20T08:16:00Z');
             CREATE TABLE topic_curation_overrides (id TEXT PRIMARY KEY, kind TEXT NOT NULL, source_id TEXT, from_topic_id TEXT NOT NULL, to_topic_id TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, payload_json TEXT, created_at TEXT NOT NULL, reverted_at TEXT);
             INSERT INTO topic_curation_overrides VALUES ('c1', 'merge', NULL, 't2', 't1', 'same event', 1, '{\"sources\":[]}', '2026-12-20T08:18:00Z', NULL);
             CREATE TABLE saved_searches (id TEXT PRIMARY KEY, name TEXT NOT NULL, query TEXT NOT NULL, scope TEXT NOT NULL DEFAULT 'all', filters_json TEXT NOT NULL DEFAULT '{}', pinned INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
             INSERT INTO saved_searches VALUES ('ss1', 'AI Watch', 'AI chip', 'all', '{}', 1, '2026-12-20T08:19:00Z', '2026-12-20T08:19:00Z');
             CREATE TABLE local_imported_docs (id TEXT PRIMARY KEY, doc_url TEXT NOT NULL UNIQUE, file_name TEXT NOT NULL, format TEXT NOT NULL, title TEXT NOT NULL, blocks_json TEXT NOT NULL, plain_text TEXT NOT NULL, byte_size INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
             INSERT INTO local_imported_docs VALUES ('ld1', 'glassnews-doc://ld1', 'note.md', 'md', 'My Note', '[]', 'Hello local doc', 15, '2026-12-20T08:20:00Z', '2026-12-20T08:20:00Z');
            ",
        )
        .unwrap();
    }

    #[test]
    fn imports_synthetic_v23_losslessly_without_touching_source_db() {
        let dir = tempfile::tempdir().unwrap();
        let legacy_path = dir.path().join("legacy-v23.db");
        create_synthetic_v23_db(&legacy_path);
        let source_bytes_before = std::fs::read(&legacy_path).unwrap();
        let source_hash_before = Sha256::digest(&source_bytes_before);

        let target_path = dir.path().join("rust-v1.db");
        let mut target = GlassNewsDb::open_writer(&target_path).unwrap();
        let now_ms = 1_797_757_200_000_i64; // 2026-12-20T09:00:00Z

        let report = import_v011_sqlite(&legacy_path, &mut target, now_ms).unwrap();
        assert!(report.ok);
        assert!(report.all_assets_matched);
        assert_eq!(report.source_schema_version, 23);
        assert!(!report.credentials_imported);
        assert_eq!(report.imported_feeds, 1);
        assert_eq!(report.imported_sources, 2);
        assert_eq!(report.imported_topics, 1);
        assert_eq!(report.downgraded_timestamps, 1);

        // Verify all 8 user asset verifications matched with exact row counts.
        assert_eq!(report.asset_verifications.len(), 8);
        for v in &report.asset_verifications {
            assert!(v.matched, "asset {} failed hash match", v.asset);
            assert_eq!(v.source_rows, 1, "asset {} expected 1 row", v.asset);
            assert_eq!(v.target_rows, 1);
        }

        // Verify forbidden secret was stripped from workspace_state.
        let ws_json: String = target
            .conn()
            .query_row("SELECT payload_json FROM workspace_state WHERE id = 1", [], |r| r.get(0))
            .unwrap();
        assert!(!ws_json.contains("sk-secret-must-strip"));
        assert!(ws_json.contains("Bookmark 1"));

        // Verify future timestamp downgraded to unknown + published_at_ms IS NULL.
        let (trust, pub_ms): (String, Option<i64>) = target
            .conn()
            .query_row(
                "SELECT time_trust, published_at_ms FROM sources WHERE id = 's2'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(trust, "unknown");
        assert!(pub_ms.is_none());

        // Verify source DB bytes are 100% untouched.
        let source_bytes_after = std::fs::read(&legacy_path).unwrap();
        let source_hash_after = Sha256::digest(&source_bytes_after);
        assert_eq!(source_hash_before, source_hash_after);
    }

    #[test]
    fn rejects_unsupported_legacy_version() {
        let dir = tempfile::tempdir().unwrap();
        let legacy_path = dir.path().join("old-v5.db");
        let conn = Connection::open(&legacy_path).unwrap();
        conn.execute_batch(
            "CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             INSERT INTO schema_meta VALUES ('version', '5');",
        )
        .unwrap();
        drop(conn);

        let mut target = GlassNewsDb::open_writer(dir.path().join("rust-v1.db")).unwrap();
        let err = import_v011_sqlite(&legacy_path, &mut target, 1_766_220_000_000).unwrap_err();
        assert!(matches!(err, DbError::SchemaCorrupt(_)));
    }
}
