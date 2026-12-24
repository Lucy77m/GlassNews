use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::DbError;

/// Valid search watch providers (Zero-Key + optional BYOK).
pub const VALID_SEARCH_PROVIDERS: &[&str] = &[
    "bing-news-rss",
    "google-news-rss",
    "custom-rss-template",
    "tavily",
    "brave",
    "deepseek-web",
    "custom-search-api",
];

fn sanitize_category(raw: Option<&str>) -> String {
    match raw.map(str::trim) {
        Some(c @ ("ai" | "hot" | "tech" | "finance" | "society" | "culture" | "sports")) => {
            c.to_string()
        }
        _ => "hot".to_string(),
    }
}

fn sanitize_region(raw: Option<&str>) -> String {
    if raw.map(str::trim) == Some("global") {
        "global".to_string()
    } else {
        "cn".to_string()
    }
}

fn sanitize_provider(raw: Option<&str>) -> String {
    let trimmed = raw.map(str::trim).unwrap_or("bing-news-rss");
    if VALID_SEARCH_PROVIDERS.contains(&trimmed) {
        trimmed.to_string()
    } else {
        "bing-news-rss".to_string()
    }
}

/// Declarative scriptless web watch source (`web_watch_sources`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebWatchSourceRow {
    pub id: String,
    pub name: String,
    pub page_url: String,
    pub item_selector: String,
    pub title_selector: String,
    pub link_selector: String,
    pub summary_selector: String,
    pub date_selector: String,
    pub category: String,
    pub region: String,
    pub enabled: bool,
    pub last_synced_at_ms: Option<i64>,
    pub last_success_at_ms: Option<i64>,
    pub last_error: Option<String>,
    pub consecutive_failures: i64,
    pub cooldown_until_ms: Option<i64>,
    pub item_count: i64,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone)]
pub struct UpsertWebWatchInput {
    pub id: Option<String>,
    pub name: String,
    pub page_url: String,
    pub item_selector: String,
    pub title_selector: String,
    pub link_selector: String,
    pub summary_selector: String,
    pub date_selector: String,
    pub category: Option<String>,
    pub region: Option<String>,
    pub enabled: bool,
}

fn row_to_web_watch(row: &rusqlite::Row<'_>) -> rusqlite::Result<WebWatchSourceRow> {
    Ok(WebWatchSourceRow {
        id: row.get(0)?,
        name: row.get(1)?,
        page_url: row.get(2)?,
        item_selector: row.get(3)?,
        title_selector: row.get(4)?,
        link_selector: row.get(5)?,
        summary_selector: row.get(6)?,
        date_selector: row.get(7)?,
        category: row.get(8)?,
        region: row.get(9)?,
        enabled: row.get::<_, i64>(10)? != 0,
        last_synced_at_ms: row.get(11)?,
        last_success_at_ms: row.get(12)?,
        last_error: row.get(13)?,
        consecutive_failures: row.get(14)?,
        cooldown_until_ms: row.get(15)?,
        item_count: row.get(16)?,
        created_at_ms: row.get(17)?,
        updated_at_ms: row.get(18)?,
    })
}

pub fn list_web_watches(
    conn: &Connection,
    enabled_only: bool,
    limit: usize,
) -> Result<Vec<WebWatchSourceRow>, DbError> {
    let cap = i64::try_from(limit.clamp(1, 200)).unwrap_or(50);
    let sql = if enabled_only {
        "SELECT id, name, page_url, item_selector, title_selector, link_selector,
                summary_selector, date_selector, category, region, enabled,
                last_synced_at_ms, last_success_at_ms, last_error, consecutive_failures,
                cooldown_until_ms, item_count, created_at_ms, updated_at_ms
         FROM web_watch_sources WHERE enabled = 1 ORDER BY updated_at_ms DESC LIMIT ?1"
    } else {
        "SELECT id, name, page_url, item_selector, title_selector, link_selector,
                summary_selector, date_selector, category, region, enabled,
                last_synced_at_ms, last_success_at_ms, last_error, consecutive_failures,
                cooldown_until_ms, item_count, created_at_ms, updated_at_ms
         FROM web_watch_sources ORDER BY updated_at_ms DESC LIMIT ?1"
    };
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map([cap], row_to_web_watch)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn get_web_watch(conn: &Connection, id: &str) -> Result<Option<WebWatchSourceRow>, DbError> {
    conn.query_row(
        "SELECT id, name, page_url, item_selector, title_selector, link_selector,
                summary_selector, date_selector, category, region, enabled,
                last_synced_at_ms, last_success_at_ms, last_error, consecutive_failures,
                cooldown_until_ms, item_count, created_at_ms, updated_at_ms
         FROM web_watch_sources WHERE id = ?1",
        [id],
        row_to_web_watch,
    )
    .optional()
    .map_err(DbError::from_sqlite)
}

pub fn upsert_web_watch(
    conn: &Connection,
    input: &UpsertWebWatchInput,
    now_ms: i64,
) -> Result<WebWatchSourceRow, DbError> {
    let id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map_or_else(|| format!("ww-{}", Uuid::new_v4()), ToOwned::to_owned);
    let existing = get_web_watch(conn, &id)?;
    let created_at = existing.as_ref().map_or(now_ms, |r| r.created_at_ms);
    let category = sanitize_category(input.category.as_deref());
    let region = sanitize_region(input.region.as_deref());
    let enabled_int = i64::from(input.enabled);
    conn.execute(
        "INSERT INTO web_watch_sources (
            id, name, page_url, item_selector, title_selector, link_selector,
            summary_selector, date_selector, category, region, enabled,
            created_at_ms, updated_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            page_url = excluded.page_url,
            item_selector = excluded.item_selector,
            title_selector = excluded.title_selector,
            link_selector = excluded.link_selector,
            summary_selector = excluded.summary_selector,
            date_selector = excluded.date_selector,
            category = excluded.category,
            region = excluded.region,
            enabled = excluded.enabled,
            updated_at_ms = excluded.updated_at_ms",
        params![
            id,
            input.name.trim(),
            input.page_url.trim(),
            input.item_selector.trim(),
            input.title_selector.trim(),
            input.link_selector.trim(),
            input.summary_selector.trim(),
            input.date_selector.trim(),
            category,
            region,
            enabled_int,
            created_at,
            now_ms,
        ],
    )?;
    get_web_watch(conn, &id)?
        .ok_or_else(|| DbError::Unavailable("failed to load upserted web_watch_source".to_string()))
}

pub fn update_web_watch_sync_state(
    conn: &Connection,
    id: &str,
    ok: bool,
    item_count: i64,
    error: Option<&str>,
    cooldown_until_ms: Option<i64>,
    now_ms: i64,
) -> Result<(), DbError> {
    if ok {
        conn.execute(
            "UPDATE web_watch_sources
             SET last_synced_at_ms = ?2, last_success_at_ms = ?2, last_error = NULL,
                 consecutive_failures = 0, cooldown_until_ms = NULL, item_count = ?3,
                 updated_at_ms = ?2
             WHERE id = ?1",
            params![id, now_ms, item_count],
        )?;
    } else {
        conn.execute(
            "UPDATE web_watch_sources
             SET last_synced_at_ms = ?2, last_error = ?3,
                 consecutive_failures = consecutive_failures + 1,
                 cooldown_until_ms = ?4, updated_at_ms = ?2
             WHERE id = ?1",
            params![id, now_ms, error, cooldown_until_ms],
        )?;
    }
    Ok(())
}

pub fn delete_web_watch(conn: &Connection, id: &str) -> Result<bool, DbError> {
    let rows = conn.execute("DELETE FROM web_watch_sources WHERE id = ?1", [id])?;
    Ok(rows > 0)
}

/// Topic search watch feed (`search_watch_feeds`) — strictly zero API key columns.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchWatchFeedRow {
    pub id: String,
    pub name: String,
    pub query: String,
    pub exclude_terms: Vec<String>,
    pub provider: String,
    pub custom_template_url: String,
    pub language: String,
    pub freshness_days: i64,
    pub category: String,
    pub region: String,
    pub enabled: bool,
    pub daily_quota_limit: i64,
    pub daily_requests_used: i64,
    pub quota_date: String,
    pub last_synced_at_ms: Option<i64>,
    pub last_success_at_ms: Option<i64>,
    pub last_error: Option<String>,
    pub consecutive_failures: i64,
    pub cooldown_until_ms: Option<i64>,
    pub item_count: i64,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone)]
pub struct UpsertSearchWatchInput {
    pub id: Option<String>,
    pub name: String,
    pub query: String,
    pub exclude_terms: Vec<String>,
    pub provider: Option<String>,
    pub custom_template_url: String,
    pub language: Option<String>,
    pub freshness_days: Option<i64>,
    pub category: Option<String>,
    pub region: Option<String>,
    pub enabled: bool,
    pub daily_quota_limit: Option<i64>,
}

fn row_to_search_watch(row: &rusqlite::Row<'_>) -> rusqlite::Result<SearchWatchFeedRow> {
    let exclude_raw: String = row.get(3)?;
    let exclude_terms: Vec<String> = serde_json::from_str(&exclude_raw).unwrap_or_default();
    Ok(SearchWatchFeedRow {
        id: row.get(0)?,
        name: row.get(1)?,
        query: row.get(2)?,
        exclude_terms,
        provider: row.get(4)?,
        custom_template_url: row.get(5)?,
        language: row.get(6)?,
        freshness_days: row.get(7)?,
        category: row.get(8)?,
        region: row.get(9)?,
        enabled: row.get::<_, i64>(10)? != 0,
        daily_quota_limit: row.get(11)?,
        daily_requests_used: row.get(12)?,
        quota_date: row.get(13)?,
        last_synced_at_ms: row.get(14)?,
        last_success_at_ms: row.get(15)?,
        last_error: row.get(16)?,
        consecutive_failures: row.get(17)?,
        cooldown_until_ms: row.get(18)?,
        item_count: row.get(19)?,
        created_at_ms: row.get(20)?,
        updated_at_ms: row.get(21)?,
    })
}

pub fn list_search_watches(
    conn: &Connection,
    provider: Option<&str>,
    enabled_only: bool,
    limit: usize,
) -> Result<Vec<SearchWatchFeedRow>, DbError> {
    let cap = i64::try_from(limit.clamp(1, 200)).unwrap_or(50);
    let mut sql = String::from(
        "SELECT id, name, query, exclude_terms_json, provider, custom_template_url,
                language, freshness_days, category, region, enabled,
                daily_quota_limit, daily_requests_used, quota_date,
                last_synced_at_ms, last_success_at_ms, last_error, consecutive_failures,
                cooldown_until_ms, item_count, created_at_ms, updated_at_ms
         FROM search_watch_feeds WHERE 1 = 1",
    );
    if enabled_only {
        sql.push_str(" AND enabled = 1");
    }
    if let Some(prov) = provider.filter(|p| !p.trim().is_empty()) {
        sql.push_str(" AND provider = ?1 ORDER BY updated_at_ms DESC LIMIT ?2");
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params![prov.trim(), cap], row_to_search_watch)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        return Ok(out);
    }
    sql.push_str(" ORDER BY updated_at_ms DESC LIMIT ?1");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([cap], row_to_search_watch)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn get_search_watch(conn: &Connection, id: &str) -> Result<Option<SearchWatchFeedRow>, DbError> {
    conn.query_row(
        "SELECT id, name, query, exclude_terms_json, provider, custom_template_url,
                language, freshness_days, category, region, enabled,
                daily_quota_limit, daily_requests_used, quota_date,
                last_synced_at_ms, last_success_at_ms, last_error, consecutive_failures,
                cooldown_until_ms, item_count, created_at_ms, updated_at_ms
         FROM search_watch_feeds WHERE id = ?1",
        [id],
        row_to_search_watch,
    )
    .optional()
    .map_err(DbError::from_sqlite)
}

pub fn upsert_search_watch(
    conn: &Connection,
    input: &UpsertSearchWatchInput,
    now_ms: i64,
) -> Result<SearchWatchFeedRow, DbError> {
    let id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map_or_else(|| format!("sw-{}", Uuid::new_v4()), ToOwned::to_owned);
    let existing = get_search_watch(conn, &id)?;
    let created_at = existing.as_ref().map_or(now_ms, |r| r.created_at_ms);
    let clean_exclude: Vec<String> = input
        .exclude_terms
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .take(20)
        .collect();
    let exclude_json = serde_json::to_string(&clean_exclude).unwrap_or_else(|_| "[]".to_string());
    let provider = sanitize_provider(input.provider.as_deref());
    let language = input
        .language
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("zh-CN")
        .to_string();
    let freshness_days = input.freshness_days.unwrap_or(7).clamp(1, 30);
    let category = sanitize_category(input.category.as_deref());
    let region = sanitize_region(input.region.as_deref());
    let daily_quota_limit = input.daily_quota_limit.unwrap_or(20).clamp(1, 200);
    let enabled_int = i64::from(input.enabled);

    conn.execute(
        "INSERT INTO search_watch_feeds (
            id, name, query, exclude_terms_json, provider, custom_template_url,
            language, freshness_days, category, region, enabled, daily_quota_limit,
            created_at_ms, updated_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            query = excluded.query,
            exclude_terms_json = excluded.exclude_terms_json,
            provider = excluded.provider,
            custom_template_url = excluded.custom_template_url,
            language = excluded.language,
            freshness_days = excluded.freshness_days,
            category = excluded.category,
            region = excluded.region,
            enabled = excluded.enabled,
            daily_quota_limit = excluded.daily_quota_limit,
            updated_at_ms = excluded.updated_at_ms",
        params![
            id,
            input.name.trim(),
            input.query.trim(),
            exclude_json,
            provider,
            input.custom_template_url.trim(),
            language,
            freshness_days,
            category,
            region,
            enabled_int,
            daily_quota_limit,
            created_at,
            now_ms,
        ],
    )?;
    get_search_watch(conn, &id)?
        .ok_or_else(|| DbError::Unavailable("failed to load upserted search_watch_feed".to_string()))
}

#[allow(clippy::too_many_arguments)]
pub fn update_search_watch_sync_state(
    conn: &Connection,
    id: &str,
    ok: bool,
    item_count: i64,
    quota_date: &str,
    daily_requests_used: i64,
    error: Option<&str>,
    cooldown_until_ms: Option<i64>,
    now_ms: i64,
) -> Result<(), DbError> {
    if ok {
        conn.execute(
            "UPDATE search_watch_feeds
             SET last_synced_at_ms = ?2, last_success_at_ms = ?2, last_error = NULL,
                 consecutive_failures = 0, cooldown_until_ms = NULL, item_count = ?3,
                 quota_date = ?4, daily_requests_used = ?5, updated_at_ms = ?2
             WHERE id = ?1",
            params![id, now_ms, item_count, quota_date, daily_requests_used],
        )?;
    } else {
        conn.execute(
            "UPDATE search_watch_feeds
             SET last_synced_at_ms = ?2, last_error = ?3,
                 consecutive_failures = consecutive_failures + 1,
                 cooldown_until_ms = ?4, quota_date = ?5, daily_requests_used = ?6,
                 updated_at_ms = ?2
             WHERE id = ?1",
            params![
                id,
                now_ms,
                error,
                cooldown_until_ms,
                quota_date,
                daily_requests_used
            ],
        )?;
    }
    Ok(())
}

pub fn delete_search_watch(conn: &Connection, id: &str) -> Result<bool, DbError> {
    let rows = conn.execute("DELETE FROM search_watch_feeds WHERE id = ?1", [id])?;
    Ok(rows > 0)
}
