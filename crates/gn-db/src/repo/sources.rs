use gn_domain::{TimeTrust, TrustedTimestamp};
use rusqlite::{params, Connection, OptionalExtension};

use crate::error::DbError;

/// New source row to persist.
#[derive(Debug, Clone, PartialEq)]
pub struct NewSource {
    pub id: String,
    pub url: String,
    pub platform: String,
    pub region: String,
    pub detected_lang: Option<String>,
    pub title: String,
    pub excerpt: String,
    pub author_handle: Option<String>,
    pub time_trust: TimeTrust,
    pub published_at_ms: Option<i64>,
    pub captured_at_ms: i64,
    pub rank_current: Option<i64>,
    pub rank_prev: Option<i64>,
    pub rank_best: Option<i64>,
    pub engagement_score: f64,
    pub sentiment: String,
    pub content_hash: String,
    pub external_item_id: Option<String>,
    pub comment_rss_url: Option<String>,
    pub audio_url: Option<String>,
    pub audio_mime: Option<String>,
    pub audio_duration_s: Option<i64>,
    pub raw_payload_json: String,
    pub category: String,
    pub source_label: Option<String>,
    pub network_tier: String,
    pub is_ai_related: bool,
    pub ai_tags_json: String,
    pub culture_tags_json: String,
}

impl NewSource {
    /// Build a source row from a [`TrustedTimestamp`], keeping `time_trust` and
    /// `published_at_ms` consistent by construction.
    #[allow(clippy::too_many_arguments)]
    #[must_use]
    pub fn new(
        id: impl Into<String>,
        url: impl Into<String>,
        platform: impl Into<String>,
        region: impl Into<String>,
        title: impl Into<String>,
        time: TrustedTimestamp,
        captured_ms: i64,
        content_hash: impl Into<String>,
        raw_payload_json: impl Into<String>,
    ) -> Self {
        let title = title.into();
        Self {
            id: id.into(),
            url: url.into(),
            platform: platform.into(),
            region: region.into(),
            detected_lang: None,
            title: title.clone(),
            excerpt: String::new(),
            author_handle: None,
            time_trust: time.time_trust(),
            published_at_ms: time.published_at_ms(),
            captured_at_ms: captured_ms,
            rank_current: None,
            rank_prev: None,
            rank_best: None,
            engagement_score: 0.0,
            sentiment: "neutral".to_string(),
            content_hash: content_hash.into(),
            external_item_id: None,
            comment_rss_url: None,
            audio_url: None,
            audio_mime: None,
            audio_duration_s: None,
            raw_payload_json: raw_payload_json.into(),
            category: "hot".to_string(),
            source_label: None,
            network_tier: "cn-direct".to_string(),
            is_ai_related: false,
            ai_tags_json: "[]".to_string(),
            culture_tags_json: "[]".to_string(),
        }
    }
}

/// Source row read back from SQLite.
#[derive(Debug, Clone, PartialEq)]
pub struct SourceRecord {
    pub id: String,
    pub url: String,
    pub platform: String,
    pub region: String,
    pub title: String,
    pub excerpt: String,
    pub time_trust: TimeTrust,
    pub published_at_ms: Option<i64>,
    pub captured_at_ms: i64,
    pub content_hash: String,
    pub category: String,
    pub source_label: Option<String>,
    pub is_ai_related: bool,
    pub rank_current: Option<i64>,
}

/// Insert a new source row. Violations of the `time_trust` CHECK constraint
/// (e.g. `observed_only` with a non-NULL `published_at_ms`) are rejected by
/// SQLite itself with [`DbError::ConstraintViolation`].
pub fn insert_source(conn: &Connection, src: &NewSource) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO sources (
            id, url, platform, region, detected_lang, title, excerpt, author_handle,
            time_trust, published_at_ms, captured_at_ms, rank_current, rank_prev, rank_best,
            engagement_score, sentiment, content_hash, external_item_id, comment_rss_url,
            audio_url, audio_mime, audio_duration_s, raw_payload_json, category, source_label,
            network_tier, is_ai_related, ai_tags_json, culture_tags_json
        ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
            ?9, ?10, ?11, ?12, ?13, ?14,
            ?15, ?16, ?17, ?18, ?19,
            ?20, ?21, ?22, ?23, ?24, ?25,
            ?26, ?27, ?28, ?29
        )",
        params![
            src.id,
            src.url,
            src.platform,
            src.region,
            src.detected_lang,
            src.title,
            src.excerpt,
            src.author_handle,
            src.time_trust.as_str(),
            src.published_at_ms,
            src.captured_at_ms,
            src.rank_current,
            src.rank_prev,
            src.rank_best,
            src.engagement_score,
            src.sentiment,
            src.content_hash,
            src.external_item_id,
            src.comment_rss_url,
            src.audio_url,
            src.audio_mime,
            src.audio_duration_s,
            src.raw_payload_json,
            src.category,
            src.source_label,
            src.network_tier,
            i64::from(src.is_ai_related),
            src.ai_tags_json,
            src.culture_tags_json,
        ],
    )?;
    Ok(())
}

fn map_source_row(row: &rusqlite::Row<'_>) -> Result<SourceRecord, rusqlite::Error> {
    let trust_raw: String = row.get(6)?;
    let time_trust = TimeTrust::from_sql(&trust_raw).ok_or_else(|| {
        rusqlite::Error::FromSqlConversionFailure(
            6,
            rusqlite::types::Type::Text,
            Box::new(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                format!("invalid time_trust value: {trust_raw}"),
            )),
        )
    })?;
    Ok(SourceRecord {
        id: row.get(0)?,
        url: row.get(1)?,
        platform: row.get(2)?,
        region: row.get(3)?,
        title: row.get(4)?,
        excerpt: row.get(5)?,
        time_trust,
        published_at_ms: row.get(7)?,
        captured_at_ms: row.get(8)?,
        content_hash: row.get(9)?,
        category: row.get(10)?,
        source_label: row.get(11)?,
        is_ai_related: row.get::<_, i64>(12)? != 0,
        rank_current: row.get(13)?,
    })
}

const SOURCE_COLUMNS: &str = "id, url, platform, region, title, excerpt, time_trust, published_at_ms, \
     captured_at_ms, content_hash, category, source_label, is_ai_related, rank_current";

/// Fetch one source by id.
pub fn get_source(conn: &Connection, id: &str) -> Result<Option<SourceRecord>, DbError> {
    let sql = format!("SELECT {SOURCE_COLUMNS} FROM sources WHERE id = ?1");
    let row = conn
        .query_row(&sql, [id], map_source_row)
        .optional()?;
    Ok(row)
}

/// List sources ordered by capture time (newest first).
pub fn list_sources(conn: &Connection, limit: usize) -> Result<Vec<SourceRecord>, DbError> {
    let sql = format!(
        "SELECT {SOURCE_COLUMNS} FROM sources ORDER BY captured_at_ms DESC, id ASC LIMIT ?1"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([i64::try_from(limit).unwrap_or(i64::MAX)], map_source_row)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// Count all source rows.
pub fn count_sources(conn: &Connection) -> Result<i64, DbError> {
    let count = conn.query_row("SELECT count(*) FROM sources", [], |row| row.get(0))?;
    Ok(count)
}

/// Insert or update a source row keyed by unique `content_hash`, returning the
/// canonical `id` stored in SQLite.
pub fn upsert_source(conn: &Connection, src: &NewSource) -> Result<String, DbError> {
    conn.execute(
        "INSERT INTO sources (
            id, url, platform, region, detected_lang, title, excerpt, author_handle,
            time_trust, published_at_ms, captured_at_ms, rank_current, rank_prev, rank_best,
            engagement_score, sentiment, content_hash, external_item_id, comment_rss_url,
            audio_url, audio_mime, audio_duration_s, raw_payload_json, category, source_label,
            network_tier, is_ai_related, ai_tags_json, culture_tags_json
        ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
            ?9, ?10, ?11, ?12, ?13, ?14,
            ?15, ?16, ?17, ?18, ?19,
            ?20, ?21, ?22, ?23, ?24, ?25,
            ?26, ?27, ?28, ?29
        )
        ON CONFLICT(content_hash) DO UPDATE SET
            url = excluded.url,
            title = excluded.title,
            excerpt = excluded.excerpt,
            author_handle = COALESCE(excluded.author_handle, sources.author_handle),
            time_trust = excluded.time_trust,
            published_at_ms = excluded.published_at_ms,
            captured_at_ms = excluded.captured_at_ms,
            rank_prev = sources.rank_current,
            rank_current = excluded.rank_current,
            rank_best = CASE
                WHEN sources.rank_best IS NULL THEN excluded.rank_current
                WHEN excluded.rank_current IS NULL THEN sources.rank_best
                WHEN excluded.rank_current < sources.rank_best THEN excluded.rank_current
                ELSE sources.rank_best
            END,
            engagement_score = excluded.engagement_score,
            raw_payload_json = excluded.raw_payload_json,
            category = excluded.category,
            source_label = COALESCE(excluded.source_label, sources.source_label),
            network_tier = excluded.network_tier,
            is_ai_related = excluded.is_ai_related,
            ai_tags_json = excluded.ai_tags_json,
            culture_tags_json = excluded.culture_tags_json",
        params![
            src.id,
            src.url,
            src.platform,
            src.region,
            src.detected_lang,
            src.title,
            src.excerpt,
            src.author_handle,
            src.time_trust.as_str(),
            src.published_at_ms,
            src.captured_at_ms,
            src.rank_current,
            src.rank_prev,
            src.rank_best.or(src.rank_current),
            src.engagement_score,
            src.sentiment,
            src.content_hash,
            src.external_item_id,
            src.comment_rss_url,
            src.audio_url,
            src.audio_mime,
            src.audio_duration_s,
            src.raw_payload_json,
            src.category,
            src.source_label,
            src.network_tier,
            i64::from(src.is_ai_related),
            src.ai_tags_json,
            src.culture_tags_json,
        ],
    )?;
    let canonical_id: String = conn.query_row(
        "SELECT id FROM sources WHERE content_hash = ?1",
        [&src.content_hash],
        |row| row.get(0),
    )?;
    Ok(canonical_id)
}

/// Fetch the newest source row matching a URL.
pub fn get_source_by_url(conn: &Connection, url: &str) -> Result<Option<SourceRecord>, DbError> {
    let sql = format!(
        "SELECT {SOURCE_COLUMNS} FROM sources WHERE url = ?1 ORDER BY captured_at_ms DESC LIMIT 1"
    );
    let row = conn.query_row(&sql, [url], map_source_row).optional()?;
    Ok(row)
}

/// List sources optionally filtered by category (`"all"` returns all rows, `"ai"`
/// matches either `category = 'ai'` or `is_ai_related = 1`).
pub fn list_sources_by_category(
    conn: &Connection,
    category: Option<&str>,
    limit: usize,
) -> Result<Vec<SourceRecord>, DbError> {
    let limit = i64::try_from(limit).unwrap_or(i64::MAX);
    let mut out = Vec::new();
    match category.map(str::trim).filter(|c| !c.is_empty() && *c != "all") {
        None => {
            let sql = format!(
                "SELECT {SOURCE_COLUMNS} FROM sources ORDER BY captured_at_ms DESC, COALESCE(rank_current, 999999) ASC, id ASC LIMIT ?1"
            );
            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map([limit], map_source_row)?;
            for row in rows {
                out.push(row?);
            }
        }
        Some("ai") => {
            let sql = format!(
                "SELECT {SOURCE_COLUMNS} FROM sources WHERE category = 'ai' OR is_ai_related = 1 ORDER BY captured_at_ms DESC, COALESCE(rank_current, 999999) ASC, id ASC LIMIT ?1"
            );
            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map([limit], map_source_row)?;
            for row in rows {
                out.push(row?);
            }
        }
        Some(cat) => {
            let sql = format!(
                "SELECT {SOURCE_COLUMNS} FROM sources WHERE category = ?1 ORDER BY captured_at_ms DESC, COALESCE(rank_current, 999999) ASC, id ASC LIMIT ?2"
            );
            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(params![cat, limit], map_source_row)?;
            for row in rows {
                out.push(row?);
            }
        }
    }
    Ok(out)
}

/// Per-adapter sync telemetry persisted in `source_adapters_state`.
#[derive(Debug, Clone, PartialEq)]
pub struct SourceAdapterStateRow {
    pub adapter_id: String,
    pub enabled: bool,
    pub network_tier: String,
    pub last_synced_at_ms: Option<i64>,
    pub last_success_at_ms: Option<i64>,
    pub last_error: Option<String>,
    pub consecutive_failures: i64,
    pub item_count: i64,
    pub last_latency_ms: Option<i64>,
    pub last_http_status: Option<i64>,
    pub error_kind: Option<String>,
}

/// Insert or update a row in `source_adapters_state`.
pub fn upsert_source_adapter_state(
    conn: &Connection,
    row: &SourceAdapterStateRow,
) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO source_adapters_state (
            adapter_id, enabled, network_tier, last_synced_at_ms, last_success_at_ms,
            last_error, consecutive_failures, item_count, last_latency_ms, avg_latency_ms,
            last_http_status, error_kind
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?10, ?11)
        ON CONFLICT(adapter_id) DO UPDATE SET
            enabled = excluded.enabled,
            network_tier = excluded.network_tier,
            last_synced_at_ms = excluded.last_synced_at_ms,
            last_success_at_ms = COALESCE(excluded.last_success_at_ms, source_adapters_state.last_success_at_ms),
            last_error = excluded.last_error,
            consecutive_failures = CASE
                WHEN excluded.last_error IS NULL THEN 0
                ELSE source_adapters_state.consecutive_failures + 1
            END,
            item_count = excluded.item_count,
            last_latency_ms = excluded.last_latency_ms,
            avg_latency_ms = CASE
                WHEN source_adapters_state.avg_latency_ms IS NULL THEN excluded.last_latency_ms
                WHEN excluded.last_latency_ms IS NULL THEN source_adapters_state.avg_latency_ms
                ELSE (source_adapters_state.avg_latency_ms + excluded.last_latency_ms) / 2
            END,
            last_http_status = excluded.last_http_status,
            error_kind = excluded.error_kind",
        params![
            row.adapter_id,
            i64::from(row.enabled),
            row.network_tier,
            row.last_synced_at_ms,
            row.last_success_at_ms,
            row.last_error,
            row.consecutive_failures,
            row.item_count,
            row.last_latency_ms,
            row.last_http_status,
            row.error_kind,
        ],
    )?;
    Ok(())
}

/// Replace the `current_board` snapshot for a platform.
pub fn replace_current_board(
    conn: &Connection,
    platform: &str,
    batch: &str,
    source_ids: &[String],
) -> Result<(), DbError> {
    conn.execute("DELETE FROM current_board WHERE platform = ?1", [platform])?;
    for source_id in source_ids {
        conn.execute(
            "INSERT OR IGNORE INTO current_board (platform, source_id, batch) VALUES (?1, ?2, ?3)",
            params![platform, source_id, batch],
        )?;
    }
    Ok(())
}

/// Rich source row returned to desktop views (includes rank, engagement, tags,
/// and cached-article status).
#[derive(Debug, Clone, PartialEq)]
pub struct SourceDetailRecord {
    pub id: String,
    pub url: String,
    pub platform: String,
    pub region: String,
    pub title: String,
    pub excerpt: String,
    pub author_handle: Option<String>,
    pub time_trust: TimeTrust,
    pub published_at_ms: Option<i64>,
    pub captured_at_ms: i64,
    pub rank_current: Option<i64>,
    pub rank_prev: Option<i64>,
    pub rank_best: Option<i64>,
    pub engagement_score: f64,
    pub sentiment: String,
    pub external_item_id: Option<String>,
    pub category: String,
    pub source_label: Option<String>,
    pub network_tier: String,
    pub is_ai_related: bool,
    pub ai_tags_json: String,
    pub culture_tags_json: String,
    pub article_cached: bool,
}

const SOURCE_DETAIL_COLUMNS: &str = "s.id, s.url, s.platform, s.region, s.title, s.excerpt, \
    s.author_handle, s.time_trust, s.published_at_ms, s.captured_at_ms, \
    s.rank_current, s.rank_prev, s.rank_best, s.engagement_score, s.sentiment, \
    s.external_item_id, s.category, s.source_label, s.network_tier, s.is_ai_related, \
    s.ai_tags_json, s.culture_tags_json, \
    EXISTS(SELECT 1 FROM article_cache ac WHERE ac.url = s.url AND ac.status = 'ok')";

fn map_source_detail_row(row: &rusqlite::Row<'_>) -> Result<SourceDetailRecord, rusqlite::Error> {
    let trust_raw: String = row.get(7)?;
    let time_trust = TimeTrust::from_sql(&trust_raw).ok_or_else(|| {
        rusqlite::Error::FromSqlConversionFailure(
            7,
            rusqlite::types::Type::Text,
            Box::new(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                format!("invalid time_trust value: {trust_raw}"),
            )),
        )
    })?;
    Ok(SourceDetailRecord {
        id: row.get(0)?,
        url: row.get(1)?,
        platform: row.get(2)?,
        region: row.get(3)?,
        title: row.get(4)?,
        excerpt: row.get(5)?,
        author_handle: row.get(6)?,
        time_trust,
        published_at_ms: row.get(8)?,
        captured_at_ms: row.get(9)?,
        rank_current: row.get(10)?,
        rank_prev: row.get(11)?,
        rank_best: row.get(12)?,
        engagement_score: row.get(13)?,
        sentiment: row.get(14)?,
        external_item_id: row.get(15)?,
        category: row.get(16)?,
        source_label: row.get(17)?,
        network_tier: row.get(18)?,
        is_ai_related: row.get::<_, i64>(19)? != 0,
        ai_tags_json: row.get(20)?,
        culture_tags_json: row.get(21)?,
        article_cached: row.get::<_, i64>(22)? != 0,
    })
}

/// List all sources linked to a topic (ordered by addition time and rank).
pub fn list_sources_for_topic(
    conn: &Connection,
    topic_id: &str,
) -> Result<Vec<SourceDetailRecord>, DbError> {
    let sql = format!(
        "SELECT {SOURCE_DETAIL_COLUMNS}
         FROM topic_sources ts
         JOIN sources s ON s.id = ts.source_id
         WHERE ts.topic_id = ?1
         ORDER BY COALESCE(s.rank_current, 999999) ASC, ts.added_at_ms ASC, s.id ASC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([topic_id], map_source_detail_row)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// List sources filtered by optional platform / source_label / category with pagination.
pub fn list_sources_filtered(
    conn: &Connection,
    platform: Option<&str>,
    source_label: Option<&str>,
    category: Option<&str>,
    offset: usize,
    limit: usize,
) -> Result<Vec<SourceDetailRecord>, DbError> {
    let mut clauses: Vec<String> = Vec::new();
    let mut values: Vec<rusqlite::types::Value> = Vec::new();

    if let Some(p) = platform.map(str::trim).filter(|s| !s.is_empty()) {
        values.push(rusqlite::types::Value::Text(p.to_string()));
        clauses.push(format!("s.platform = ?{}", values.len()));
    }
    if let Some(lbl) = source_label.map(str::trim).filter(|s| !s.is_empty()) {
        values.push(rusqlite::types::Value::Text(lbl.to_string()));
        clauses.push(format!("s.source_label = ?{}", values.len()));
    }
    match category.map(str::trim).filter(|c| !c.is_empty() && *c != "all") {
        None => {}
        Some("ai") => {
            clauses.push("(s.category = 'ai' OR s.is_ai_related = 1)".to_string());
        }
        Some(cat) => {
            values.push(rusqlite::types::Value::Text(cat.to_string()));
            clauses.push(format!("s.category = ?{}", values.len()));
        }
    }

    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };
    values.push(rusqlite::types::Value::Integer(
        i64::try_from(limit).unwrap_or(i64::MAX),
    ));
    let limit_idx = values.len();
    values.push(rusqlite::types::Value::Integer(
        i64::try_from(offset).unwrap_or(0),
    ));
    let offset_idx = values.len();

    let sql = format!(
        "SELECT {SOURCE_DETAIL_COLUMNS}
         FROM sources s
         {where_sql}
         ORDER BY COALESCE(s.rank_current, 999999) ASC, s.captured_at_ms DESC, s.id ASC
         LIMIT ?{limit_idx} OFFSET ?{offset_idx}"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(values.iter()), map_source_detail_row)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// Count sources matching optional platform and source_label.
pub fn count_sources_for_channel(
    conn: &Connection,
    platform: Option<&str>,
    source_label: Option<&str>,
) -> Result<i64, DbError> {
    let mut clauses: Vec<String> = Vec::new();
    let mut values: Vec<rusqlite::types::Value> = Vec::new();
    if let Some(p) = platform.map(str::trim).filter(|s| !s.is_empty()) {
        values.push(rusqlite::types::Value::Text(p.to_string()));
        clauses.push(format!("platform = ?{}", values.len()));
    }
    if let Some(lbl) = source_label.map(str::trim).filter(|s| !s.is_empty()) {
        values.push(rusqlite::types::Value::Text(lbl.to_string()));
        clauses.push(format!("source_label = ?{}", values.len()));
    }
    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };
    let sql = format!("SELECT count(*) FROM sources {where_sql}");
    let count: i64 = conn.query_row(&sql, rusqlite::params_from_iter(values.iter()), |row| {
        row.get(0)
    })?;
    Ok(count)
}

/// List all persisted adapter state rows from `source_adapters_state`.
pub fn list_source_adapter_states(conn: &Connection) -> Result<Vec<SourceAdapterStateRow>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT adapter_id, enabled, network_tier, last_synced_at_ms, last_success_at_ms,
                last_error, consecutive_failures, item_count, last_latency_ms,
                last_http_status, error_kind
         FROM source_adapters_state
         ORDER BY adapter_id ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(SourceAdapterStateRow {
            adapter_id: row.get(0)?,
            enabled: row.get::<_, i64>(1)? != 0,
            network_tier: row.get(2)?,
            last_synced_at_ms: row.get(3)?,
            last_success_at_ms: row.get(4)?,
            last_error: row.get(5)?,
            consecutive_failures: row.get(6)?,
            item_count: row.get(7)?,
            last_latency_ms: row.get(8)?,
            last_http_status: row.get(9)?,
            error_kind: row.get(10)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use proptest::prelude::*;
    use proptest::test_runner::TestRunner;

    use super::*;
    use crate::conn::GlassNewsDb;

    fn sample_source(id: &str, time: TrustedTimestamp) -> NewSource {
        NewSource::new(
            id,
            format!("https://example.com/{id}"),
            "cls",
            "cn",
            format!("Title {id}"),
            time,
            1_765_000_000_000,
            format!("hash-{id}"),
            "{\"raw\":true}",
        )
    }

    #[test]
    fn inserts_reads_and_lists_sources() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("db.sqlite")).unwrap();
        let observed = sample_source("s-obs", TrustedTimestamp::ObservedOnly { captured_ms: 1_765_000_000_000 });
        let published = sample_source("s-pub", TrustedTimestamp::SourcePublished(1_764_999_000_000));
        insert_source(db.conn(), &observed).unwrap();
        insert_source(db.conn(), &published).unwrap();
        assert_eq!(count_sources(db.conn()).unwrap(), 2);
        let loaded = get_source(db.conn(), "s-obs").unwrap().unwrap();
        assert_eq!(loaded.time_trust, TimeTrust::ObservedOnly);
        assert_eq!(loaded.published_at_ms, None);
        assert_eq!(loaded.title, "Title s-obs");
        let pub_loaded = get_source(db.conn(), "s-pub").unwrap().unwrap();
        assert_eq!(pub_loaded.time_trust, TimeTrust::SourcePublished);
        assert_eq!(pub_loaded.published_at_ms, Some(1_764_999_000_000));
        assert_eq!(list_sources(db.conn(), 10).unwrap().len(), 2);
        assert!(get_source(db.conn(), "missing").unwrap().is_none());
    }

    #[test]
    fn time_trust_check_rejects_inconsistent_rows() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("db.sqlite")).unwrap();

        // observed_only with a published_at_ms must be rejected by SQLite.
        let mut bad_obs = sample_source(
            "bad-obs",
            TrustedTimestamp::ObservedOnly { captured_ms: 100 },
        );
        bad_obs.published_at_ms = Some(999);
        let err = insert_source(db.conn(), &bad_obs).unwrap_err();
        assert_eq!(err.code(), "DB_CONSTRAINT_VIOLATION");
        assert!(err.to_string().to_ascii_lowercase().contains("check"));

        // source_published without published_at_ms must be rejected.
        let mut bad_pub = sample_source("bad-pub", TrustedTimestamp::SourcePublished(999));
        bad_pub.published_at_ms = None;
        let err = insert_source(db.conn(), &bad_pub).unwrap_err();
        assert_eq!(err.code(), "DB_CONSTRAINT_VIOLATION");

        // unknown with a published_at_ms must be rejected.
        let mut bad_unknown = sample_source("bad-unknown", TrustedTimestamp::Unknown { captured_ms: 100 });
        bad_unknown.published_at_ms = Some(123);
        assert_eq!(
            insert_source(db.conn(), &bad_unknown).unwrap_err().code(),
            "DB_CONSTRAINT_VIOLATION"
        );

        // Invalid time_trust strings and malformed JSON are also rejected.
        let raw = db.conn().execute(
            "INSERT INTO sources (id, url, platform, region, title, time_trust, captured_at_ms, content_hash, raw_payload_json)
             VALUES ('bad-trust', 'https://e.com', 'cls', 'cn', 't', 'made_up', 1, 'h1', '{}')",
            [],
        );
        assert!(raw.is_err());
        let bad_json = db.conn().execute(
            "INSERT INTO sources (id, url, platform, region, title, time_trust, captured_at_ms, content_hash, raw_payload_json)
             VALUES ('bad-json', 'https://e.com', 'cls', 'cn', 't', 'unknown', 1, 'h2', 'not-json')",
            [],
        );
        assert!(bad_json.is_err());

        assert_eq!(count_sources(db.conn()).unwrap(), 0);
    }

    #[test]
    fn proptest_time_trust_check_matches_row_consistency() {
        use std::sync::atomic::{AtomicU64, Ordering};
        static COUNTER: AtomicU64 = AtomicU64::new(0);

        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("db.sqlite")).unwrap();
        let mut runner = TestRunner::default();
        let strategy = (0u8..6u8, prop::option::of(any::<i64>()));
        runner
            .run(&strategy, |(trust_idx, published)| {
                let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
                let id = format!("src-{trust_idx}-{seq}");
                let (trust, is_consistent) = match trust_idx {
                    0 => (TimeTrust::SourcePublished, published.is_some()),
                    1 => (TimeTrust::SourceUpdated, published.is_some()),
                    2 => (TimeTrust::ObservedOnly, published.is_none()),
                    3 => (TimeTrust::Unknown, published.is_none()),
                    _ => (TimeTrust::ObservedOnly, published.is_none()),
                };
                let row = SourceRowRaw {
                    id: id.clone(),
                    trust,
                    published,
                };
                let result = insert_raw(&db, &row);
                match (is_consistent, result) {
                    (true, Ok(())) => Ok(()),
                    (false, Err(err)) if err.code() == "DB_CONSTRAINT_VIOLATION" => Ok(()),
                    (true, Err(err)) => Err(proptest::test_runner::TestCaseError::fail(format!(
                        "expected insert to succeed: {err}"
                    ))),
                    (false, Ok(())) => Err(proptest::test_runner::TestCaseError::fail(
                        "expected CHECK violation",
                    )),
                    (false, Err(err)) => Err(proptest::test_runner::TestCaseError::fail(format!(
                        "unexpected error code {}",
                        err.code()
                    ))),
                }
            })
            .unwrap();
    }

    struct SourceRowRaw {
        id: String,
        trust: TimeTrust,
        published: Option<i64>,
    }

    fn insert_raw(db: &GlassNewsDb, row: &SourceRowRaw) -> Result<(), DbError> {
        db.conn().execute(
            "INSERT INTO sources (id, url, platform, region, title, time_trust, published_at_ms, captured_at_ms, content_hash, raw_payload_json)
             VALUES (?1, ?2, 'cls', 'cn', 'title', ?3, ?4, 100, ?5, '{}')",
            params![
                row.id,
                format!("https://example.com/{}", row.id),
                row.trust.as_str(),
                row.published,
                format!("hash-{}", row.id),
            ],
        )?;
        Ok(())
    }
}
