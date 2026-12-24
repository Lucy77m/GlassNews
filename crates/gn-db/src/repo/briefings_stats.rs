use std::collections::{BTreeMap, BTreeSet, HashMap};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use url::Url;
use uuid::Uuid;

use crate::error::DbError;

/// Daily briefing row (`daily_briefings`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyBriefingRow {
    pub id: String,
    pub date_key: String,
    pub generated_at_ms: i64,
    pub since_ms: Option<i64>,
    pub payload_json: String,
    pub ai_lead: Option<String>,
}

pub fn upsert_daily_briefing(conn: &Connection, row: &DailyBriefingRow) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO daily_briefings (id, date_key, generated_at_ms, since_ms, payload_json, ai_lead)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(date_key) DO UPDATE SET
           generated_at_ms = excluded.generated_at_ms,
           since_ms = excluded.since_ms,
           payload_json = excluded.payload_json,
           ai_lead = excluded.ai_lead",
        params![
            row.id,
            row.date_key,
            row.generated_at_ms,
            row.since_ms,
            row.payload_json,
            row.ai_lead
        ],
    )?;
    Ok(())
}

pub fn get_daily_briefing(
    conn: &Connection,
    date_key: Option<&str>,
) -> Result<Option<DailyBriefingRow>, DbError> {
    if let Some(dk) = date_key.filter(|s| !s.trim().is_empty()) {
        return conn
            .query_row(
                "SELECT id, date_key, generated_at_ms, since_ms, payload_json, ai_lead
                 FROM daily_briefings WHERE date_key = ?1",
                [dk.trim()],
                |r| {
                    Ok(DailyBriefingRow {
                        id: r.get(0)?,
                        date_key: r.get(1)?,
                        generated_at_ms: r.get(2)?,
                        since_ms: r.get(3)?,
                        payload_json: r.get(4)?,
                        ai_lead: r.get(5)?,
                    })
                },
            )
            .optional()
            .map_err(DbError::from_sqlite);
    }
    conn.query_row(
        "SELECT id, date_key, generated_at_ms, since_ms, payload_json, ai_lead
         FROM daily_briefings ORDER BY date_key DESC LIMIT 1",
        [],
        |r| {
            Ok(DailyBriefingRow {
                id: r.get(0)?,
                date_key: r.get(1)?,
                generated_at_ms: r.get(2)?,
                since_ms: r.get(3)?,
                payload_json: r.get(4)?,
                ai_lead: r.get(5)?,
            })
        },
    )
    .optional()
    .map_err(DbError::from_sqlite)
}

pub fn list_daily_briefings(
    conn: &Connection,
    limit: usize,
) -> Result<Vec<DailyBriefingRow>, DbError> {
    let cap = i64::try_from(limit.clamp(1, 100)).unwrap_or(30);
    let mut stmt = conn.prepare(
        "SELECT id, date_key, generated_at_ms, since_ms, payload_json, ai_lead
         FROM daily_briefings ORDER BY date_key DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([cap], |r| {
        Ok(DailyBriefingRow {
            id: r.get(0)?,
            date_key: r.get(1)?,
            generated_at_ms: r.get(2)?,
            since_ms: r.get(3)?,
            payload_json: r.get(4)?,
            ai_lead: r.get(5)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Weekly review row (`weekly_reviews`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyReviewRow {
    pub id: String,
    pub week_key: String,
    pub range_start_ms: i64,
    pub range_end_ms: i64,
    pub generated_at_ms: i64,
    pub payload_json: String,
    pub topic_ids_json: String,
}

pub fn upsert_weekly_review(conn: &Connection, row: &WeeklyReviewRow) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO weekly_reviews (id, week_key, range_start_ms, range_end_ms, generated_at_ms, payload_json, topic_ids_json)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(week_key) DO UPDATE SET
           range_start_ms = excluded.range_start_ms,
           range_end_ms = excluded.range_end_ms,
           generated_at_ms = excluded.generated_at_ms,
           payload_json = excluded.payload_json,
           topic_ids_json = excluded.topic_ids_json",
        params![
            row.id,
            row.week_key,
            row.range_start_ms,
            row.range_end_ms,
            row.generated_at_ms,
            row.payload_json,
            row.topic_ids_json
        ],
    )?;
    Ok(())
}

pub fn get_weekly_review(
    conn: &Connection,
    week_key: Option<&str>,
) -> Result<Option<WeeklyReviewRow>, DbError> {
    if let Some(wk) = week_key.filter(|s| !s.trim().is_empty()) {
        return conn
            .query_row(
                "SELECT id, week_key, range_start_ms, range_end_ms, generated_at_ms, payload_json, topic_ids_json
                 FROM weekly_reviews WHERE week_key = ?1",
                [wk.trim()],
                |r| {
                    Ok(WeeklyReviewRow {
                        id: r.get(0)?,
                        week_key: r.get(1)?,
                        range_start_ms: r.get(2)?,
                        range_end_ms: r.get(3)?,
                        generated_at_ms: r.get(4)?,
                        payload_json: r.get(5)?,
                        topic_ids_json: r.get(6)?,
                    })
                },
            )
            .optional()
            .map_err(DbError::from_sqlite);
    }
    conn.query_row(
        "SELECT id, week_key, range_start_ms, range_end_ms, generated_at_ms, payload_json, topic_ids_json
         FROM weekly_reviews ORDER BY generated_at_ms DESC LIMIT 1",
        [],
        |r| {
            Ok(WeeklyReviewRow {
                id: r.get(0)?,
                week_key: r.get(1)?,
                range_start_ms: r.get(2)?,
                range_end_ms: r.get(3)?,
                generated_at_ms: r.get(4)?,
                payload_json: r.get(5)?,
                topic_ids_json: r.get(6)?,
            })
        },
    )
    .optional()
    .map_err(DbError::from_sqlite)
}

/// Automation rule match row (`rule_matches`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleMatchRow {
    pub rule_id: String,
    pub entity_kind: String,
    pub entity_id: String,
    pub matched_at_ms: i64,
    pub actions: Vec<String>,
}

pub fn record_rule_match(
    conn: &Connection,
    rule_id: &str,
    entity_kind: &str,
    entity_id: &str,
    actions: &[String],
    now_ms: i64,
) -> Result<bool, DbError> {
    let actions_json = serde_json::to_string(actions).unwrap_or_else(|_| "[]".to_string());
    let inserted = conn.execute(
        "INSERT OR IGNORE INTO rule_matches (rule_id, entity_kind, entity_id, matched_at_ms, actions_json)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![rule_id, entity_kind, entity_id, now_ms, actions_json],
    )?;
    Ok(inserted > 0)
}

pub fn list_rule_matches(
    conn: &Connection,
    rule_id: Option<&str>,
    limit: usize,
) -> Result<Vec<RuleMatchRow>, DbError> {
    let cap = i64::try_from(limit.clamp(1, 200)).unwrap_or(50);
    if let Some(rid) = rule_id.filter(|s| !s.trim().is_empty()) {
        let mut stmt = conn.prepare(
            "SELECT rule_id, entity_kind, entity_id, matched_at_ms, actions_json
             FROM rule_matches WHERE rule_id = ?1 ORDER BY matched_at_ms DESC LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![rid.trim(), cap], |r| {
            let raw: String = r.get(4)?;
            Ok(RuleMatchRow {
                rule_id: r.get(0)?,
                entity_kind: r.get(1)?,
                entity_id: r.get(2)?,
                matched_at_ms: r.get(3)?,
                actions: serde_json::from_str(&raw).unwrap_or_default(),
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        return Ok(out);
    }
    let mut stmt = conn.prepare(
        "SELECT rule_id, entity_kind, entity_id, matched_at_ms, actions_json
         FROM rule_matches ORDER BY matched_at_ms DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([cap], |r| {
        let raw: String = r.get(4)?;
        Ok(RuleMatchRow {
            rule_id: r.get(0)?,
            entity_kind: r.get(1)?,
            entity_id: r.get(2)?,
            matched_at_ms: r.get(3)?,
            actions: serde_json::from_str(&raw).unwrap_or_default(),
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Webhook delivery audit record (`webhook_deliveries` — strictly zero URL/token/secret columns).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebhookDeliveryRow {
    pub id: String,
    pub dedupe_key: String,
    pub channel_id: String,
    pub channel_type: String,
    pub event_kind: String,
    pub title: String,
    pub status: String,
    pub http_status: Option<i64>,
    pub error_message: Option<String>,
    pub delivered_at_ms: i64,
}

#[allow(clippy::too_many_arguments)]
pub fn record_webhook_delivery(
    conn: &Connection,
    dedupe_key: &str,
    channel_id: &str,
    channel_type: &str,
    event_kind: &str,
    title: &str,
    status: &str,
    http_status: Option<i64>,
    error_message: Option<&str>,
    delivered_at_ms: i64,
) -> Result<WebhookDeliveryRow, DbError> {
    let id = format!("whd-{}", Uuid::new_v4());
    conn.execute(
        "INSERT INTO webhook_deliveries (
            id, dedupe_key, channel_id, channel_type, event_kind, title,
            status, http_status, error_message, delivered_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            id,
            dedupe_key,
            channel_id,
            channel_type,
            event_kind,
            title,
            status,
            http_status,
            error_message,
            delivered_at_ms
        ],
    )?;
    Ok(WebhookDeliveryRow {
        id,
        dedupe_key: dedupe_key.to_string(),
        channel_id: channel_id.to_string(),
        channel_type: channel_type.to_string(),
        event_kind: event_kind.to_string(),
        title: title.to_string(),
        status: status.to_string(),
        http_status,
        error_message: error_message.map(ToOwned::to_owned),
        delivered_at_ms,
    })
}

pub fn list_webhook_deliveries(
    conn: &Connection,
    limit: usize,
) -> Result<Vec<WebhookDeliveryRow>, DbError> {
    let cap = i64::try_from(limit.clamp(1, 200)).unwrap_or(50);
    let mut stmt = conn.prepare(
        "SELECT id, dedupe_key, channel_id, channel_type, event_kind, title,
                status, http_status, error_message, delivered_at_ms
         FROM webhook_deliveries ORDER BY delivered_at_ms DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([cap], |r| {
        Ok(WebhookDeliveryRow {
            id: r.get(0)?,
            dedupe_key: r.get(1)?,
            channel_id: r.get(2)?,
            channel_type: r.get(3)?,
            event_kind: r.get(4)?,
            title: r.get(5)?,
            status: r.get(6)?,
            http_status: r.get(7)?,
            error_message: r.get(8)?,
            delivered_at_ms: r.get(9)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn last_webhook_delivery_ms(conn: &Connection, channel_id: &str) -> Result<Option<i64>, DbError> {
    conn.query_row(
        "SELECT MAX(delivered_at_ms) FROM webhook_deliveries WHERE channel_id = ?1 AND status = 'sent'",
        [channel_id],
        |r| r.get(0),
    )
    .map_err(DbError::from_sqlite)
}

/// Reading statistics (pure local SQLite, Zero-AI, Zero-Network).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadingStatsSummary {
    pub generated_at_ms: i64,
    pub window_days: i64,
    pub total_read: i64,
    pub read_today: i64,
    pub read_last_7d: i64,
    pub read_last_30d: i64,
    pub streak_days: i64,
    pub daily: Vec<DailyCount>,
    pub by_category: Vec<CategoryCount>,
    pub by_domain: Vec<DomainCount>,
    pub noisy_sources: Vec<NoisySourceCount>,
    pub top_sources: Vec<TopSourceCount>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyCount {
    pub date: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryCount {
    pub category: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainCount {
    pub domain: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoisySourceCount {
    pub source_label: String,
    pub total: i64,
    pub clicked: i64,
    pub click_rate: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopSourceCount {
    pub source_label: String,
    pub count: i64,
}

fn day_key_from_ms(ms: i64) -> String {
    let secs = ms.div_euclid(1000);
    time::OffsetDateTime::from_unix_timestamp(secs)
        .map(|dt| format!("{:04}-{:02}-{:02}", dt.year(), u8::from(dt.month()), dt.day()))
        .unwrap_or_else(|_| "1970-01-01".to_string())
}

pub fn compute_reading_stats(
    conn: &Connection,
    days: i64,
    now_ms: i64,
) -> Result<ReadingStatsSummary, DbError> {
    let window_days = if days <= 7 { 7 } else { 30 };
    let day_ms = 86_400_000_i64;
    let start_today = now_ms - (now_ms.rem_euclid(day_ms));
    let since_7d = now_ms - 7 * day_ms;
    let since_30d = now_ms - 30 * day_ms;
    let since_window = now_ms - window_days * day_ms;

    let total_read: i64 = conn.query_row("SELECT count(*) FROM read_items", [], |r| r.get(0))?;
    let read_today: i64 = conn.query_row(
        "SELECT count(*) FROM read_items WHERE read_at_ms >= ?1",
        [start_today],
        |r| r.get(0),
    )?;
    let read_last_7d: i64 = conn.query_row(
        "SELECT count(*) FROM read_items WHERE read_at_ms >= ?1",
        [since_7d],
        |r| r.get(0),
    )?;
    let read_last_30d: i64 = conn.query_row(
        "SELECT count(*) FROM read_items WHERE read_at_ms >= ?1",
        [since_30d],
        |r| r.get(0),
    )?;

    let mut daily_map: BTreeMap<String, i64> = BTreeMap::new();
    for offset in (0..window_days).rev() {
        daily_map.insert(day_key_from_ms(now_ms - offset * day_ms), 0);
    }
    let mut active_days: BTreeSet<String> = BTreeSet::new();
    {
        let mut stmt = conn.prepare("SELECT read_at_ms FROM read_items WHERE read_at_ms >= ?1")?;
        let rows = stmt.query_map([since_30d], |r| r.get::<_, i64>(0))?;
        for r in rows {
            let ts = r?;
            let key = day_key_from_ms(ts);
            active_days.insert(key.clone());
            if ts >= since_window {
                if let Some(slot) = daily_map.get_mut(&key) {
                    *slot += 1;
                }
            }
        }
    }

    let mut streak_days = 0_i64;
    for offset in 0..30 {
        let dk = day_key_from_ms(now_ms - offset * day_ms);
        if active_days.contains(&dk) {
            streak_days += 1;
        } else if offset > 0 {
            break;
        }
    }

    let mut by_category_map: HashMap<String, i64> = HashMap::new();
    let mut by_domain_map: HashMap<String, i64> = HashMap::new();
    let mut top_sources_map: HashMap<String, i64> = HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT url, COALESCE(source_label, platform) FROM reading_history WHERE last_read_at_ms >= ?1",
        )?;
        let rows = stmt.query_map([since_window], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })?;
        for r in rows {
            let (url_str, label) = r?;
            if let Ok(parsed) = Url::parse(&url_str) {
                if let Some(host) = parsed.host_str() {
                    *by_domain_map.entry(host.to_string()).or_insert(0) += 1;
                }
            }
            if !label.trim().is_empty() {
                *top_sources_map.entry(label).or_insert(0) += 1;
            }
        }
    }
    {
        let mut stmt = conn.prepare(
            "SELECT s.category, count(*)
             FROM sources s
             JOIN read_items r ON r.item_key = s.url OR r.item_key = s.id
             WHERE r.read_at_ms >= ?1
             GROUP BY s.category",
        )?;
        let rows = stmt.query_map([since_window], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for r in rows {
            let (cat, cnt) = r?;
            *by_category_map.entry(cat).or_insert(0) += cnt;
        }
    }

    let mut noisy_sources = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT COALESCE(source_label, platform) AS lbl, count(*) AS total
             FROM sources WHERE captured_at_ms >= ?1
             GROUP BY lbl HAVING total >= 5 ORDER BY total DESC LIMIT 20",
        )?;
        let rows = stmt.query_map([since_window], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for r in rows {
            let (label, total) = r?;
            let clicked = top_sources_map.get(&label).copied().unwrap_or(0);
            let click_rate = if total > 0 {
                (clicked as f64) / (total as f64)
            } else {
                0.0
            };
            if click_rate < 0.05 {
                noisy_sources.push(NoisySourceCount {
                    source_label: label,
                    total,
                    clicked,
                    click_rate,
                });
            }
        }
    }

    let mut by_category: Vec<CategoryCount> = by_category_map
        .into_iter()
        .map(|(category, count)| CategoryCount { category, count })
        .collect();
    by_category.sort_by_key(|a| std::cmp::Reverse(a.count));

    let mut by_domain: Vec<DomainCount> = by_domain_map
        .into_iter()
        .map(|(domain, count)| DomainCount { domain, count })
        .collect();
    by_domain.sort_by_key(|a| std::cmp::Reverse(a.count));
    by_domain.truncate(15);

    let mut top_sources: Vec<TopSourceCount> = top_sources_map
        .into_iter()
        .map(|(source_label, count)| TopSourceCount { source_label, count })
        .collect();
    top_sources.sort_by_key(|a| std::cmp::Reverse(a.count));
    top_sources.truncate(15);

    let daily = daily_map
        .into_iter()
        .map(|(date, count)| DailyCount { date, count })
        .collect();

    Ok(ReadingStatsSummary {
        generated_at_ms: now_ms,
        window_days,
        total_read,
        read_today,
        read_last_7d,
        read_last_30d,
        streak_days,
        daily,
        by_category,
        by_domain,
        noisy_sources,
        top_sources,
    })
}

/// Sanitized SQLite health & diagnostics report (zero paths, secrets, or user PII).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbDiagnosticsSummary {
    pub ok: bool,
    pub schema_version: i64,
    pub integrity: String,
    pub page_count: i64,
    pub page_size: i64,
    pub freelist_count: i64,
    pub db_bytes: i64,
    pub tables: Vec<TableRowCount>,
    pub fts_docs: i64,
    pub fts_rows: i64,
    pub fts_healthy: bool,
    pub outbox: i64,
    pub outbox_failed: i64,
    pub running_runs: i64,
    pub tombstones: i64,
    pub comment_cache_rows: i64,
    pub comment_cache_expired: i64,
    pub reading_history_rows: i64,
    pub saved_searches_rows: i64,
    pub curation_overrides_active: i64,
    pub local_docs_rows: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableRowCount {
    pub name: String,
    pub rows: i64,
}

fn count_table(conn: &Connection, table: &str) -> i64 {
    let sql = format!("SELECT count(*) FROM \"{table}\"");
    conn.query_row(&sql, [], |r| r.get(0)).unwrap_or(0)
}

pub fn run_db_diagnostics(conn: &Connection, now_ms: i64) -> Result<DbDiagnosticsSummary, DbError> {
    let integrity: String = conn
        .query_row("PRAGMA quick_check", [], |r| r.get(0))
        .unwrap_or_else(|_| "error".to_string());
    let page_count: i64 = conn.query_row("PRAGMA page_count", [], |r| r.get(0)).unwrap_or(0);
    let page_size: i64 = conn.query_row("PRAGMA page_size", [], |r| r.get(0)).unwrap_or(4096);
    let freelist_count: i64 = conn
        .query_row("PRAGMA freelist_count", [], |r| r.get(0))
        .unwrap_or(0);
    let schema_version: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .unwrap_or(1);

    let key_tables = [
        "sources",
        "topics",
        "feeds",
        "article_cache",
        "article_highlights",
        "read_items",
        "topic_dossiers",
        "dossier_items",
        "web_watch_sources",
        "search_watch_feeds",
        "feed_sync_accounts",
        "reading_history",
        "saved_searches",
        "topic_curation_overrides",
        "local_imported_docs",
        "debate_runs",
        "swarm_runs",
    ];
    let tables: Vec<TableRowCount> = key_tables
        .iter()
        .map(|name| TableRowCount {
            name: (*name).to_string(),
            rows: count_table(conn, name),
        })
        .collect();

    let fts_docs = count_table(conn, "search_index_docs");
    let fts_rows = count_table(conn, "search_index_fts");
    let fts_healthy = (fts_docs - fts_rows).abs() <= 5;

    let outbox = count_table(conn, "feed_sync_outbox");
    let outbox_failed: i64 = conn
        .query_row(
            "SELECT count(*) FROM feed_sync_outbox WHERE attempts > 0",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let running_runs: i64 = conn
        .query_row(
            "SELECT count(*) FROM local_sync_runs WHERE status = 'running'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let tombstones = count_table(conn, "local_sync_tombstones");
    let comment_cache_rows = count_table(conn, "external_comment_cache");
    let comment_cache_expired: i64 = conn
        .query_row(
            "SELECT count(*) FROM external_comment_cache WHERE expires_at_ms < ?1",
            [now_ms],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let reading_history_rows = count_table(conn, "reading_history");
    let saved_searches_rows = count_table(conn, "saved_searches");
    let curation_overrides_active: i64 = conn
        .query_row(
            "SELECT count(*) FROM topic_curation_overrides WHERE active = 1",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let local_docs_rows = count_table(conn, "local_imported_docs");

    Ok(DbDiagnosticsSummary {
        ok: integrity.eq_ignore_ascii_case("ok"),
        schema_version,
        integrity,
        page_count,
        page_size,
        freelist_count,
        db_bytes: page_count.saturating_mul(page_size),
        tables,
        fts_docs,
        fts_rows,
        fts_healthy,
        outbox,
        outbox_failed,
        running_runs,
        tombstones,
        comment_cache_rows,
        comment_cache_expired,
        reading_history_rows,
        saved_searches_rows,
        curation_overrides_active,
        local_docs_rows,
    })
}

pub fn rebuild_fts_index(conn: &Connection) -> Result<usize, DbError> {
    conn.execute("DELETE FROM search_index_fts", [])?;
    let rebuilt = conn.execute(
        "INSERT INTO search_index_fts (doc_id, title, body, tags)
         SELECT doc_id, title, body, tags FROM search_index_docs",
        [],
    )?;
    Ok(rebuilt)
}

pub fn disable_dead_sources(conn: &Connection) -> Result<Vec<String>, DbError> {
    let mut disabled = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT adapter_id FROM source_adapters_state WHERE enabled = 1 AND consecutive_failures >= 5",
        )?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        for r in rows {
            disabled.push(r?);
        }
    }
    for id in &disabled {
        conn.execute(
            "UPDATE source_adapters_state SET enabled = 0 WHERE adapter_id = ?1",
            [id],
        )?;
    }
    let mut dead_feeds = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT url FROM feeds WHERE enabled = 1 AND consecutive_failures >= 5",
        )?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        for r in rows {
            dead_feeds.push(r?);
        }
    }
    for url in &dead_feeds {
        conn.execute("UPDATE feeds SET enabled = 0 WHERE url = ?1", [url])?;
        disabled.push(url.clone());
    }
    Ok(disabled)
}
