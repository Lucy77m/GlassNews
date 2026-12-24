//! R15 deterministic lifecycle micro-badges (`new`/`surging`/`evergreen`),
//! cross-platform spread timeline, cross-region lag, and 24h burst radar.

use std::collections::{HashMap, HashSet};

use gn_db::GlassNewsDb;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LifecycleBadge {
    New,
    Surging,
    Evergreen,
}

impl LifecycleBadge {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::New => "new",
            Self::Surging => "surging",
            Self::Evergreen => "evergreen",
        }
    }
}

#[must_use]
pub fn platform_key_of(platform: &str, source_label: Option<&str>) -> String {
    if platform == "rss" {
        let lbl = source_label.map(str::trim).filter(|s| !s.is_empty());
        format!("rss:{}", lbl.unwrap_or("rss"))
    } else {
        platform.to_string()
    }
}

#[must_use]
pub fn format_utc_iso(ms: i64) -> String {
    let secs = ms.div_euclid(1000);
    let millis = ms.rem_euclid(1000);
    if let Ok(dt) = OffsetDateTime::from_unix_timestamp(secs) {
        if let Ok(base) = dt.format(&time::format_description::well_known::Rfc3339) {
            if let Some(stripped) = base.strip_suffix('Z') {
                return format!("{stripped}.{millis:03}Z");
            }
            return base;
        }
    }
    "1970-01-01T00:00:00.000Z".to_string()
}

#[derive(Debug, Clone, Copy)]
pub struct LifecycleBadgeInput {
    pub first_seen_ms: Option<i64>,
    pub last_seen_ms: Option<i64>,
    pub consecutive_runs: i64,
    pub rank_delta: i64,
    pub recent_platform_count: usize,
}

#[must_use]
pub fn compute_lifecycle_badges(input: LifecycleBadgeInput, now_ms: i64) -> Vec<LifecycleBadge> {
    let mut badges = Vec::new();
    let consecutive = input.consecutive_runs.max(1);
    let age_ms = input
        .first_seen_ms
        .or(input.last_seen_ms)
        .map_or(i64::MAX, |seen| now_ms.saturating_sub(seen));
    if age_ms <= 120 * 60_000 || (consecutive <= 1 && age_ms <= 180 * 60_000) {
        badges.push(LifecycleBadge::New);
    }
    if input.rank_delta >= 5 || input.recent_platform_count >= 2 {
        badges.push(LifecycleBadge::Surging);
    }
    if consecutive >= 6 {
        badges.push(LifecycleBadge::Evergreen);
    }
    badges
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceRankPoint {
    pub observed_at: String,
    pub rank: Option<i64>,
    pub engagement_score: f64,
    pub heat_raw: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicSpreadHop {
    pub platform_key: String,
    pub platform: String,
    pub label: String,
    pub region: String,
    pub first_seen_at: String,
    pub offset_minutes: i64,
    pub best_rank: Option<i64>,
    pub current_rank: Option<i64>,
    pub source_id: String,
    pub url: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrossRegionLag {
    pub from_region: String,
    pub to_region: String,
    pub lag_minutes: i64,
    pub first_origin_at: String,
    pub first_echo_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicTimelineResult {
    pub topic_id: String,
    pub first_seen_at: String,
    pub origin_platform: String,
    pub origin_region: String,
    pub hops: Vec<TopicSpreadHop>,
    pub cross_region_lag: Option<CrossRegionLag>,
    pub rank_series_by_source_id: HashMap<String, Vec<SourceRankPoint>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BurstRadarHourBucket {
    pub hour_label: String,
    pub hour_iso: String,
    pub new_count: usize,
    pub surging_count: usize,
    pub cross_platform_count: usize,
    pub intensity: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BurstRadarItem {
    pub topic_id: String,
    pub headline: String,
    pub category: Option<String>,
    pub heat_index: f64,
    pub source_count: usize,
    pub platform_count: usize,
    pub first_seen_at: String,
    pub updated_at: String,
    pub origin_platform: Option<String>,
    pub origin_region: Option<String>,
    pub origin_label: Option<String>,
    pub lifecycle_badges: Vec<LifecycleBadge>,
    pub max_rank_delta: i64,
    pub spread_minutes: Option<i64>,
    pub cross_region_lag_minutes: Option<i64>,
    pub best_rank: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BurstRadarSnapshot {
    pub generated_at: String,
    pub window_hours: usize,
    pub hourly_matrix: Vec<BurstRadarHourBucket>,
    pub surging_topics: Vec<BurstRadarItem>,
    pub newly_appeared_topics: Vec<BurstRadarItem>,
    pub cross_platform_topics: Vec<BurstRadarItem>,
    pub cross_region_lag_topics: Vec<BurstRadarItem>,
}

#[derive(Debug, Clone)]
struct TimelineSourceRow {
    id: String,
    platform: String,
    source_label: Option<String>,
    region: String,
    title: String,
    url: String,
    rank_current: Option<i64>,
    rank_prev: Option<i64>,
    rank_best: Option<i64>,
    captured_at_ms: i64,
    published_at_ms: Option<i64>,
}

impl TimelineSourceRow {
    fn first_seen_ms(&self) -> i64 {
        self.published_at_ms
            .map_or(self.captured_at_ms, |p| p.min(self.captured_at_ms))
    }

    fn rank_delta(&self) -> i64 {
        match (self.rank_prev, self.rank_current) {
            (Some(prev), Some(curr)) if prev > curr => prev - curr,
            _ => 0,
        }
    }
}

type BuiltTimeline = (String, String, String, Vec<TopicSpreadHop>, Option<CrossRegionLag>);

fn build_timeline_from_rows(
    topic_id: &str,
    rows: &[TimelineSourceRow],
) -> Option<BuiltTimeline> {
    if rows.is_empty() {
        return None;
    }
    let mut groups: HashMap<String, Vec<&TimelineSourceRow>> = HashMap::new();
    for row in rows {
        let key = platform_key_of(&row.platform, row.source_label.as_deref());
        groups.entry(key).or_default().push(row);
    }

    let mut hops_with_ms: Vec<(i64, TopicSpreadHop)> = Vec::new();
    for (platform_key, mut group) in groups {
        group.sort_by(|a, b| {
            a.first_seen_ms()
                .cmp(&b.first_seen_ms())
                .then_with(|| a.id.cmp(&b.id))
        });
        let lead = group[0];
        let first_ms = lead.first_seen_ms();
        let best_rank = group
            .iter()
            .filter_map(|r| r.rank_best.or(r.rank_current))
            .min();
        let label = lead
            .source_label
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&lead.platform)
            .to_string();
        hops_with_ms.push((
            first_ms,
            TopicSpreadHop {
                platform_key,
                platform: lead.platform.clone(),
                label,
                region: lead.region.clone(),
                first_seen_at: format_utc_iso(first_ms),
                offset_minutes: 0,
                best_rank,
                current_rank: lead.rank_current,
                source_id: lead.id.clone(),
                url: lead.url.clone(),
                title: lead.title.clone(),
            },
        ));
    }
    hops_with_ms.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then_with(|| a.1.platform_key.cmp(&b.1.platform_key))
    });
    let origin_ms = hops_with_ms[0].0;
    let origin_platform = hops_with_ms[0].1.platform_key.clone();
    let origin_region = hops_with_ms[0].1.region.clone();
    let first_seen_at = format_utc_iso(origin_ms);

    let hops: Vec<TopicSpreadHop> = hops_with_ms
        .into_iter()
        .map(|(ms, mut hop)| {
            hop.offset_minutes = ((ms - origin_ms).max(0) + 30_000) / 60_000;
            hop
        })
        .collect();

    let mut cn_first: Option<i64> = None;
    let mut en_first: Option<i64> = None;
    for row in rows {
        let ms = row.first_seen_ms();
        if row.region == "cn" {
            cn_first = Some(cn_first.map_or(ms, |c| c.min(ms)));
        } else {
            en_first = Some(en_first.map_or(ms, |e| e.min(ms)));
        }
    }
    let cross_region_lag = match (cn_first, en_first) {
        (Some(cn_ms), Some(en_ms)) => {
            let cn_leads = cn_ms <= en_ms;
            let (from_r, to_r, orig, echo) = if cn_leads {
                ("cn", "en", cn_ms, en_ms)
            } else {
                ("en", "cn", en_ms, cn_ms)
            };
            Some(CrossRegionLag {
                from_region: from_r.to_string(),
                to_region: to_r.to_string(),
                lag_minutes: ((echo - orig).max(0) + 30_000) / 60_000,
                first_origin_at: format_utc_iso(orig),
                first_echo_at: format_utc_iso(echo),
            })
        }
        _ => None,
    };

    let _ = topic_id;
    Some((
        first_seen_at,
        origin_platform,
        origin_region,
        hops,
        cross_region_lag,
    ))
}

/// Build R15 spread timeline + per-source rank history for a topic.
pub fn get_topic_spread_timeline(
    db: &GlassNewsDb,
    topic_id: &str,
    include_rank_series: bool,
) -> Result<Option<TopicTimelineResult>, rusqlite::Error> {
    let mut stmt = db.conn().prepare(
        "SELECT s.id, s.platform, s.source_label, s.region, s.title, s.url,
                s.rank_current, s.rank_prev, s.rank_best, s.captured_at_ms, s.published_at_ms
         FROM sources s
         JOIN topic_sources ts ON ts.source_id = s.id
         WHERE ts.topic_id = ?1
           AND NOT EXISTS (
             SELECT 1 FROM evidence_exclusions e
             WHERE e.topic_id = ts.topic_id AND e.source_id = s.id
           )
         ORDER BY s.captured_at_ms ASC, s.id ASC",
    )?;
    let rows: Vec<TimelineSourceRow> = stmt
        .query_map([topic_id], |r| {
            Ok(TimelineSourceRow {
                id: r.get(0)?,
                platform: r.get(1)?,
                source_label: r.get(2)?,
                region: r.get(3)?,
                title: r.get(4)?,
                url: r.get(5)?,
                rank_current: r.get(6)?,
                rank_prev: r.get(7)?,
                rank_best: r.get(8)?,
                captured_at_ms: r.get(9)?,
                published_at_ms: r.get(10)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let Some((first_seen_at, origin_platform, origin_region, hops, cross_region_lag)) =
        build_timeline_from_rows(topic_id, &rows)
    else {
        return Ok(None);
    };

    let mut rank_series_by_source_id = HashMap::new();
    if include_rank_series {
        let mut hstmt = db.conn().prepare(
            "SELECT observed_at_ms, rank, engagement_score, heat_raw
             FROM source_rank_history
             WHERE source_id = ?1
             ORDER BY observed_at_ms DESC, id DESC
             LIMIT 96",
        )?;
        for row in &rows {
            let mut pts: Vec<SourceRankPoint> = hstmt
                .query_map([&row.id], |hr| {
                    let obs_ms: i64 = hr.get(0)?;
                    Ok(SourceRankPoint {
                        observed_at: format_utc_iso(obs_ms),
                        rank: hr.get(1)?,
                        engagement_score: hr.get(2)?,
                        heat_raw: hr.get(3)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            if !pts.is_empty() {
                pts.reverse();
                rank_series_by_source_id.insert(row.id.clone(), pts);
            }
        }
    }

    Ok(Some(TopicTimelineResult {
        topic_id: topic_id.to_string(),
        first_seen_at,
        origin_platform,
        origin_region,
        hops,
        cross_region_lag,
        rank_series_by_source_id,
    }))
}

/// Build R15 24h (or custom 1..=72h) burst radar snapshot directly from SQLite `STRICT` v1.
pub fn get_burst_radar_snapshot(
    db: &GlassNewsDb,
    window_hours: usize,
    category: Option<&str>,
    now_ms: i64,
) -> Result<BurstRadarSnapshot, rusqlite::Error> {
    let window_hours = window_hours.clamp(1, 72);
    let since_ms = now_ms - (window_hours as i64) * 3_600_000;
    let cat_filter = category
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all");

    let topic_rows: Vec<(String, String, String, f64, i64)> = if let Some(cat) = cat_filter {
        let mut stmt = db.conn().prepare(
            "SELECT id, headline, category, heat_index, updated_at_ms
             FROM topics WHERE updated_at_ms >= ?1 AND category = ?2",
        )?;
        let res: Vec<_> = stmt
            .query_map(params![since_ms, cat], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        res
    } else {
        let mut stmt = db.conn().prepare(
            "SELECT id, headline, category, heat_index, updated_at_ms
             FROM topics WHERE updated_at_ms >= ?1",
        )?;
        let res: Vec<_> = stmt
            .query_map(params![since_ms], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        res
    };

    let mut sources_by_topic: HashMap<String, Vec<TimelineSourceRow>> = HashMap::new();
    if !topic_rows.is_empty() {
        let mut sstmt = db.conn().prepare(
            "SELECT ts.topic_id, s.id, s.platform, s.source_label, s.region, s.title, s.url,
                    s.rank_current, s.rank_prev, s.rank_best, s.captured_at_ms, s.published_at_ms
             FROM topic_sources ts
             JOIN sources s ON s.id = ts.source_id
             JOIN topics t ON t.id = ts.topic_id
             WHERE t.updated_at_ms >= ?1
             ORDER BY s.captured_at_ms ASC, s.id ASC",
        )?;
        let srows = sstmt.query_map([since_ms], |r| {
            Ok((
                r.get::<_, String>(0)?,
                TimelineSourceRow {
                    id: r.get(1)?,
                    platform: r.get(2)?,
                    source_label: r.get(3)?,
                    region: r.get(4)?,
                    title: r.get(5)?,
                    url: r.get(6)?,
                    rank_current: r.get(7)?,
                    rank_prev: r.get(8)?,
                    rank_best: r.get(9)?,
                    captured_at_ms: r.get(10)?,
                    published_at_ms: r.get(11)?,
                },
            ))
        })?;
        for pair in srows {
            let (tid, srow) = pair?;
            sources_by_topic.entry(tid).or_default().push(srow);
        }
    }

    let mut items: Vec<(i64, BurstRadarItem)> = Vec::new();
    for (tid, headline, cat, heat_index, updated_at_ms) in topic_rows {
        let Some(srcs) = sources_by_topic.get(&tid) else {
            continue;
        };
        let Some((first_seen_at, origin_platform, origin_region, hops, cross_lag)) =
            build_timeline_from_rows(&tid, srcs)
        else {
            continue;
        };
        let first_seen_ms = srcs
            .iter()
            .map(TimelineSourceRow::first_seen_ms)
            .min()
            .unwrap_or(updated_at_ms);
        let max_rank_delta = srcs
            .iter()
            .map(TimelineSourceRow::rank_delta)
            .max()
            .unwrap_or(0);
        let mut recent_platforms = HashSet::new();
        for s in srcs {
            if now_ms.saturating_sub(s.first_seen_ms()) <= 120 * 60_000 {
                recent_platforms.insert(platform_key_of(&s.platform, s.source_label.as_deref()));
            }
        }
        let badges = compute_lifecycle_badges(
            LifecycleBadgeInput {
                first_seen_ms: Some(first_seen_ms),
                last_seen_ms: Some(updated_at_ms),
                consecutive_runs: 1,
                rank_delta: max_rank_delta,
                recent_platform_count: recent_platforms.len(),
            },
            now_ms,
        );
        let best_rank = hops.iter().filter_map(|h| h.best_rank).min();
        let spread_minutes = if hops.len() > 1 {
            hops.last().map(|h| h.offset_minutes)
        } else {
            None
        };
        let origin_label = hops.first().map(|h| h.label.clone());
        items.push((
            first_seen_ms,
            BurstRadarItem {
                topic_id: tid,
                headline,
                category: Some(cat),
                heat_index,
                source_count: srcs.len(),
                platform_count: hops.len(),
                first_seen_at,
                updated_at: format_utc_iso(updated_at_ms),
                origin_platform: Some(origin_platform),
                origin_region: Some(origin_region),
                origin_label,
                lifecycle_badges: badges,
                max_rank_delta,
                spread_minutes,
                cross_region_lag_minutes: cross_lag.map(|l| l.lag_minutes),
                best_rank,
            },
        ));
    }

    let current_hour_ms = (now_ms / 3_600_000) * 3_600_000;
    let mut hourly_matrix = Vec::with_capacity(window_hours);
    for idx in (0..window_hours).rev() {
        let hour_start = current_hour_ms - (idx as i64) * 3_600_000;
        let iso = format_utc_iso(hour_start);
        let hour_label = format!("{}:00", iso.get(11..13).unwrap_or("00"));
        hourly_matrix.push(BurstRadarHourBucket {
            hour_label,
            hour_iso: iso,
            new_count: 0,
            surging_count: 0,
            cross_platform_count: 0,
            intensity: 0,
        });
    }
    let oldest_hour_ms = current_hour_ms - ((window_hours - 1) as i64) * 3_600_000;
    for (first_ms, item) in &items {
        if *first_ms < since_ms || *first_ms > now_ms + 3_600_000 {
            continue;
        }
        let b_ms = (*first_ms / 3_600_000) * 3_600_000;
        if b_ms >= oldest_hour_ms {
            let offset = ((b_ms - oldest_hour_ms) / 3_600_000) as usize;
            if let Some(bucket) = hourly_matrix.get_mut(offset) {
                bucket.new_count += 1;
                if item.lifecycle_badges.contains(&LifecycleBadge::Surging) {
                    bucket.surging_count += 1;
                }
                if item.platform_count >= 2 {
                    bucket.cross_platform_count += 1;
                }
            }
        }
    }
    for bucket in &mut hourly_matrix {
        bucket.intensity = (bucket.new_count * 12
            + bucket.surging_count * 18
            + bucket.cross_platform_count * 14)
            .min(100);
    }

    let mut surging: Vec<BurstRadarItem> = items
        .iter()
        .filter(|(_, i)| {
            i.lifecycle_badges.contains(&LifecycleBadge::Surging) || i.max_rank_delta > 0
        })
        .map(|(_, i)| i.clone())
        .collect();
    surging.sort_by(|a, b| {
        b.max_rank_delta
            .cmp(&a.max_rank_delta)
            .then_with(|| b.heat_index.total_cmp(&a.heat_index))
            .then_with(|| a.topic_id.cmp(&b.topic_id))
    });
    surging.truncate(10);

    let mut newly: Vec<(i64, BurstRadarItem)> = items
        .iter()
        .filter(|(_, i)| i.lifecycle_badges.contains(&LifecycleBadge::New))
        .cloned()
        .collect();
    newly.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| b.1.heat_index.total_cmp(&a.1.heat_index))
            .then_with(|| a.1.topic_id.cmp(&b.1.topic_id))
    });
    let newly_appeared_topics: Vec<BurstRadarItem> =
        newly.into_iter().take(10).map(|(_, i)| i).collect();

    let mut cross_platform: Vec<BurstRadarItem> = items
        .iter()
        .filter(|(_, i)| i.platform_count >= 2)
        .map(|(_, i)| i.clone())
        .collect();
    cross_platform.sort_by(|a, b| {
        b.platform_count
            .cmp(&a.platform_count)
            .then_with(|| {
                a.spread_minutes
                    .unwrap_or(i64::MAX)
                    .cmp(&b.spread_minutes.unwrap_or(i64::MAX))
            })
            .then_with(|| b.heat_index.total_cmp(&a.heat_index))
            .then_with(|| a.topic_id.cmp(&b.topic_id))
    });
    cross_platform.truncate(10);

    let mut cross_region: Vec<BurstRadarItem> = items
        .iter()
        .filter(|(_, i)| i.cross_region_lag_minutes.is_some())
        .map(|(_, i)| i.clone())
        .collect();
    cross_region.sort_by(|a, b| {
        b.cross_region_lag_minutes
            .unwrap_or(0)
            .cmp(&a.cross_region_lag_minutes.unwrap_or(0))
            .then_with(|| b.heat_index.total_cmp(&a.heat_index))
            .then_with(|| a.topic_id.cmp(&b.topic_id))
    });
    cross_region.truncate(10);

    Ok(BurstRadarSnapshot {
        generated_at: format_utc_iso(now_ms),
        window_hours,
        hourly_matrix,
        surging_topics: surging,
        newly_appeared_topics,
        cross_platform_topics: cross_platform,
        cross_region_lag_topics: cross_region,
    })
}
