//! Deterministic Zero-AI Daily Briefing, 7-day Weekly Review, and 24h schedule slots.

use gn_db::repo::briefings_stats::{
    compute_reading_stats, upsert_daily_briefing, upsert_weekly_review, DailyBriefingRow,
    ReadingStatsSummary, WeeklyReviewRow,
};
use gn_db::repo::dossiers::list_dossiers;
use gn_db::repo::sources::list_source_adapter_states;
use gn_db::repo::topics::{list_topic_source_ids, list_topics_for_view};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use time::format_description::well_known::Rfc3339;
use time::{Date, Duration as TimeDuration, OffsetDateTime, Weekday};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyReviewTopicDigest {
    pub topic_id: String,
    pub headline: String,
    pub category: String,
    pub source_count: usize,
    pub heat_index: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_rumor: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyChangeItem {
    pub label: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyDossierStats {
    pub total: usize,
    pub updated: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklySourceHealth {
    pub total: usize,
    pub healthy: usize,
    pub failing: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyReviewPayload {
    pub headline: String,
    pub overview: String,
    pub top_topics: Vec<WeeklyReviewTopicDigest>,
    pub changes: Vec<WeeklyChangeItem>,
    pub reading: ReadingStatsSummary,
    pub dossiers: WeeklyDossierStats,
    pub source_health: WeeklySourceHealth,
    pub caveats: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyReviewDoc {
    pub id: String,
    pub week_key: String,
    pub range_start: String,
    pub range_end: String,
    pub generated_at: String,
    pub topic_ids: Vec<String>,
    pub payload: WeeklyReviewPayload,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyBriefingTopicItem {
    pub topic_id: String,
    pub headline: String,
    pub summary: String,
    pub category: String,
    pub heat_index: f64,
    pub source_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyBriefingDoc {
    pub id: String,
    pub date_key: String,
    pub generated_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub since_at: Option<String>,
    pub lead_summary: String,
    pub top_topics: Vec<DailyBriefingTopicItem>,
    pub keyword_hits: Vec<String>,
    pub watched_updates: Vec<String>,
    pub github_releases: Vec<String>,
    pub total_items: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BriefingScheduleSlot {
    pub id: String,
    pub time: String,
    pub enabled: bool,
    pub kind: String,
    pub days: Vec<u8>,
    pub email_enabled: bool,
}

fn ms_to_iso(ms: i64) -> String {
    OffsetDateTime::from_unix_timestamp_nanos(i128::from(ms) * 1_000_000)
        .ok()
        .and_then(|dt| dt.format(&Rfc3339).ok())
        .unwrap_or_else(|| "1970-01-01T00:00:00Z".to_string())
}

/// Compute ISO-8601 week key (`YYYY-Www`) and `[start_ms, end_ms]` for a Unix timestamp.
#[must_use]
pub fn resolve_iso_week(week_key: Option<&str>, now_ms: i64) -> (String, i64, i64) {
    if let Some(raw) = week_key.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some((y_str, w_str)) = raw.split_once("-W") {
            if let (Ok(year), Ok(week)) = (y_str.parse::<i32>(), w_str.parse::<u8>()) {
                if let Ok(monday) = Date::from_iso_week_date(year, week, Weekday::Monday) {
                    let start = monday.midnight().assume_utc();
                    let end = start + TimeDuration::days(7) - TimeDuration::milliseconds(1);
                    return (
                        format!("{year:04}-W{week:02}"),
                        (start.unix_timestamp_nanos() / 1_000_000) as i64,
                        (end.unix_timestamp_nanos() / 1_000_000) as i64,
                    );
                }
            }
        }
    }
    let dt = OffsetDateTime::from_unix_timestamp(now_ms.div_euclid(1000))
        .unwrap_or(OffsetDateTime::UNIX_EPOCH);
    let (year, week, _) = dt.date().to_iso_week_date();
    let monday = Date::from_iso_week_date(year, week, Weekday::Monday)
        .unwrap_or(dt.date())
        .midnight()
        .assume_utc();
    let end = monday + TimeDuration::days(7) - TimeDuration::milliseconds(1);
    (
        format!("{year:04}-W{week:02}"),
        (monday.unix_timestamp_nanos() / 1_000_000) as i64,
        (end.unix_timestamp_nanos() / 1_000_000) as i64,
    )
}

/// Pure Zero-AI read-only Weekly Review computation (does not write DB when `persist = false`).
pub fn build_weekly_review(
    conn: &Connection,
    week_key: Option<&str>,
    max_topics: usize,
    now_ms: i64,
    persist: bool,
) -> Result<WeeklyReviewDoc, String> {
    let (wk, start_ms, end_ms) = resolve_iso_week(week_key, now_ms);
    let cap = max_topics.clamp(3, 20);
    let topics = list_topics_for_view(conn, None, 120).map_err(|e| e.to_string())?;
    let mut top_topics = Vec::new();
    let mut topic_ids = Vec::new();

    for t in topics {
        if top_topics.len() >= cap {
            break;
        }
        let src_ids = list_topic_source_ids(conn, &t.id).unwrap_or_default();
        topic_ids.push(t.id.clone());
        top_topics.push(WeeklyReviewTopicDigest {
            topic_id: t.id,
            headline: t.headline,
            category: t.category,
            source_count: src_ids.len(),
            heat_index: t.heat_index,
            is_rumor: None,
        });
    }

    let reading = compute_reading_stats(conn, 7, now_ms).map_err(|e| e.to_string())?;
    let dossiers_all =
        list_dossiers(conn, &gn_db::repo::dossiers::DossierFilter::default()).unwrap_or_default();
    let dossiers_updated = dossiers_all
        .iter()
        .filter(|d| d.dossier.updated_at_ms >= start_ms && d.dossier.updated_at_ms <= end_ms)
        .count();

    let adapters = list_source_adapter_states(conn).unwrap_or_default();
    let failing = adapters.iter().filter(|a| a.consecutive_failures > 0).count();
    let healthy = adapters.len().saturating_sub(failing);

    let overview = format!(
        "本周（{wk}）本地共沉淀 {} 条重点议题、7 日阅读 {} 篇、更新选题单 {} 个，信源健康 {}/{}。",
        top_topics.len(),
        reading.read_last_7d,
        dossiers_updated,
        healthy,
        adapters.len()
    );

    let payload = WeeklyReviewPayload {
        headline: format!("GlassNews 周度情报复盘 · {wk}"),
        overview,
        top_topics,
        changes: Vec::new(),
        reading,
        dossiers: WeeklyDossierStats {
            total: dossiers_all.len(),
            updated: dossiers_updated,
        },
        source_health: WeeklySourceHealth {
            total: adapters.len(),
            healthy,
            failing,
        },
        caveats: vec![
            "本报告由本地 SQLite 数据确定性生成（零 AI、零外发），事实请以原帖出处为准。"
                .to_string(),
        ],
    };

    let doc = WeeklyReviewDoc {
        id: format!("weekly:{wk}"),
        week_key: wk.clone(),
        range_start: ms_to_iso(start_ms),
        range_end: ms_to_iso(end_ms),
        generated_at: ms_to_iso(now_ms),
        topic_ids: topic_ids.clone(),
        payload,
    };

    if persist {
        let row = WeeklyReviewRow {
            id: doc.id.clone(),
            week_key: wk,
            range_start_ms: start_ms,
            range_end_ms: end_ms,
            generated_at_ms: now_ms,
            payload_json: serde_json::to_string(&doc.payload).map_err(|e| e.to_string())?,
            topic_ids_json: serde_json::to_string(&topic_ids).map_err(|e| e.to_string())?,
        };
        upsert_weekly_review(conn, &row).map_err(|e| e.to_string())?;
    }

    Ok(doc)
}

/// Generate and persist a deterministic Zero-AI Daily Briefing.
pub fn generate_daily_briefing(
    conn: &Connection,
    date_key: Option<&str>,
    since_ms: Option<i64>,
    max_topics: usize,
    now_ms: i64,
) -> Result<DailyBriefingDoc, String> {
    let dk = date_key
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| {
            let dt = OffsetDateTime::from_unix_timestamp(now_ms.div_euclid(1000))
                .unwrap_or(OffsetDateTime::UNIX_EPOCH);
            format!("{:04}-{:02}-{:02}", dt.year(), u8::from(dt.month()), dt.day())
        });
    let cap = max_topics.clamp(3, 30);
    let topics = list_topics_for_view(conn, None, cap).map_err(|e| e.to_string())?;
    let mut top_topics = Vec::with_capacity(topics.len());
    for t in topics {
        let src_count = list_topic_source_ids(conn, &t.id).map_or(0, |v| v.len());
        top_topics.push(DailyBriefingTopicItem {
            topic_id: t.id,
            headline: t.headline,
            summary: t.neutral_summary,
            category: t.category,
            heat_index: t.heat_index,
            source_count: src_count,
        });
    }
    let total_items = top_topics.len();
    let lead_summary = format!(
        "{dk} 确定性晨报：共收录 {total_items} 条本地实时重点议题（零 AI、零 Key 生成）。"
    );
    let doc = DailyBriefingDoc {
        id: format!("briefing:{dk}"),
        date_key: dk.clone(),
        generated_at: ms_to_iso(now_ms),
        since_at: since_ms.map(ms_to_iso),
        lead_summary,
        top_topics,
        keyword_hits: Vec::new(),
        watched_updates: Vec::new(),
        github_releases: Vec::new(),
        total_items,
    };

    let row = DailyBriefingRow {
        id: doc.id.clone(),
        date_key: dk,
        generated_at_ms: now_ms,
        since_ms,
        payload_json: serde_json::to_string(&doc).map_err(|e| e.to_string())?,
        ai_lead: None,
    };
    upsert_daily_briefing(conn, &row).map_err(|e| e.to_string())?;
    Ok(doc)
}

/// Evaluate which 24h schedule slots are due for the given weekday (0=Sun..6=Sat) and `HH:MM`.
#[must_use]
pub fn due_schedule_slots(
    slots: &[BriefingScheduleSlot],
    weekday_sun0: u8,
    hhmm: &str,
) -> Vec<BriefingScheduleSlot> {
    slots
        .iter()
        .filter(|s| {
            s.enabled
                && s.time.trim() == hhmm.trim()
                && (s.days.is_empty() || s.days.contains(&weekday_sun0))
        })
        .cloned()
        .collect()
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use gn_db::GlassNewsDb;

    #[test]
    fn generates_zero_ai_daily_and_weekly_reviews_within_budget() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("brief.db")).unwrap();
        let now_ms = 1_797_757_200_000_i64;
        let daily = generate_daily_briefing(db.conn(), Some("2026-12-20"), None, 10, now_ms).unwrap();
        assert_eq!(daily.date_key, "2026-12-20");

        let started = std::time::Instant::now();
        let weekly = build_weekly_review(db.conn(), Some("2026-W51"), 10, now_ms, true).unwrap();
        assert!(started.elapsed().as_millis() < 180);
        assert_eq!(weekly.week_key, "2026-W51");
    }
}
