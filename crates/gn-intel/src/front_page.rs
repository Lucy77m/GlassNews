//! R17 deterministic Front Page (5 entries: <=3 headlines + <=2 changes,
//! category cap 2, R18 unverified rumor isolation via `RumorBadgeState::front_page_eligible()`).

use std::collections::{HashMap, HashSet};

use gn_db::GlassNewsDb;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::lifecycle::format_utc_iso;
use crate::report_diff::{
    build_report_difference, diff_revision_pair, normalize_report_text, parse_difference_id,
    score_front_page_headline, DifferenceKind, EvidenceReference, FrontPageScoreInput,
    ReportDifference, RevisionInput,
};
use crate::rumor::RumorState;

const WINDOW_HOURS: i64 = 24;
const DAY_MS: i64 = 24 * 3_600_000;
const STALE_AFTER_MS: i64 = 6 * 3_600_000;
const MAX_ENTRIES: usize = 5;
const MAX_HEADLINES: usize = 3;
const MAX_CHANGES: usize = 2;
const CATEGORY_CAP: usize = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontPageReason {
    pub kind: String,
    pub count: Option<usize>,
    pub rank: Option<i64>,
    pub delta: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontPageEntry {
    pub kind: String, // "headline" | "change"
    pub topic_id: String,
    pub headline: String,
    pub category: Option<String>,
    pub version: i64,
    pub latest_observed_at: String,
    pub reasons: Vec<FrontPageReason>,
    pub difference: Option<ReportDifference>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontPageCoverage {
    pub window_hours: i64,
    pub successful_boards: usize,
    pub failed_boards: usize,
    pub last_successful_at: Option<String>,
    pub partial: bool,
    pub stale: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontPageOverview {
    pub generated_at: String,
    pub has_history: bool,
    pub headlines: Vec<FrontPageEntry>,
    pub changes: Vec<FrontPageEntry>,
    pub coverage: FrontPageCoverage,
}

fn db_time_trust_to_basis(trust: &str) -> String {
    match trust {
        "source_published" => "source-published".to_string(),
        "source_updated" => "source-updated".to_string(),
        _ => "unknown".to_string(),
    }
}

struct ObsRow {
    source_id: String,
    title: String,
    excerpt: String,
    rank: Option<i64>,
    observed_at_ms: i64,
    on_board: bool,
    platform: String,
}

struct TopicAgg {
    topic_id: String,
    headline: String,
    category: Option<String>,
    version: i64,
    has_discovered: bool,
    has_title: bool,
    surge_delta: i64,
    latest_observed_ms: i64,
    rows: Vec<ObsRow>,
}

struct RumorInfo {
    effective: RumorState,
    before_source_id: Option<String>,
    before_snippet: Option<String>,
    after_source_id: Option<String>,
    after_snippet: Option<String>,
    transitioned_at_ms: Option<i64>,
}

/// Build the R17 deterministic Front Page overview (target P95 <= 25ms, gate <= 150ms).
pub fn build_front_page_overview(
    db: &GlassNewsDb,
    category_filter: Option<&str>,
    now_ms: i64,
) -> Result<FrontPageOverview, rusqlite::Error> {
    let window_start_ms = now_ms - WINDOW_HOURS * 3_600_000;
    let cat = category_filter
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all");

    // 1. Coverage from `observation_runs`
    let mut cov_stmt = db.conn().prepare(
        "SELECT board,
                MAX(CASE WHEN status <> 'failed' THEN 1 ELSE 0 END) AS ok,
                MAX(CASE WHEN status <> 'failed' THEN observed_at_ms END) AS last_ok,
                MAX(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
         FROM observation_runs
         WHERE observed_at_ms >= ?1
         GROUP BY board",
    )?;
    let mut successful_boards = 0usize;
    let mut failed_boards = 0usize;
    let mut last_ok_ms: Option<i64> = None;
    for row in cov_stmt.query_map([window_start_ms], |r| {
        Ok((
            r.get::<_, i64>(1)?,
            r.get::<_, Option<i64>>(2)?,
            r.get::<_, i64>(3)?,
        ))
    })? {
        let (ok, last_ok, failed) = row?;
        if ok == 1 {
            successful_boards += 1;
            if let Some(ms) = last_ok {
                last_ok_ms = Some(last_ok_ms.map_or(ms, |prev| prev.max(ms)));
            }
        } else if failed == 1 {
            failed_boards += 1;
        }
    }
    let stale = last_ok_ms.is_none_or(|ms| now_ms - ms > STALE_AFTER_MS);
    let coverage = FrontPageCoverage {
        window_hours: WINDOW_HOURS,
        successful_boards,
        failed_boards,
        last_successful_at: last_ok_ms.map(format_utc_iso),
        partial: successful_boards > 0 && failed_boards > 0,
        stale,
    };

    let has_history: bool = db
        .conn()
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM observation_runs WHERE status <> 'failed' AND observed_at_ms < ?1)",
            [window_start_ms],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0)
        != 0;

    // 2. Load candidate topics from `topic_observations` (or fall back to `topics` if observations haven't run yet)
    let surge_floor = now_ms - 3_600_000;
    let mut agg_map: HashMap<String, TopicAgg> = HashMap::new();
    {
        let sql = if cat.is_some() {
            "SELECT o.topic_id,
                    COALESCE(MAX(CASE WHEN o.eligible = 1 THEN o.seq END), MAX(o.seq)) AS version,
                    MAX(CASE WHEN o.kind = 'discovered' THEN 1 ELSE 0 END) AS has_disc,
                    MAX(CASE WHEN o.kind = 'title' THEN 1 ELSE 0 END) AS has_title,
                    COALESCE(MAX(CASE WHEN o.observed_at_ms >= ?1 AND o.rank_delta > 0 THEN o.rank_delta END), 0) AS surge,
                    MAX(o.observed_at_ms) AS latest_ms,
                    t.headline, t.category
             FROM topic_observations o
             JOIN topics t ON t.id = o.topic_id
             WHERE o.observed_at_ms >= ?2 AND o.observed_at_ms <= ?3 AND t.category = ?4
             GROUP BY o.topic_id"
        } else {
            "SELECT o.topic_id,
                    COALESCE(MAX(CASE WHEN o.eligible = 1 THEN o.seq END), MAX(o.seq)) AS version,
                    MAX(CASE WHEN o.kind = 'discovered' THEN 1 ELSE 0 END) AS has_disc,
                    MAX(CASE WHEN o.kind = 'title' THEN 1 ELSE 0 END) AS has_title,
                    COALESCE(MAX(CASE WHEN o.observed_at_ms >= ?1 AND o.rank_delta > 0 THEN o.rank_delta END), 0) AS surge,
                    MAX(o.observed_at_ms) AS latest_ms,
                    t.headline, t.category
             FROM topic_observations o
             JOIN topics t ON t.id = o.topic_id
             WHERE o.observed_at_ms >= ?2 AND o.observed_at_ms <= ?3
             GROUP BY o.topic_id"
        };
        let mut stmt = db.conn().prepare(sql)?;
        let mapper = |r: &rusqlite::Row<'_>| {
            Ok(TopicAgg {
                topic_id: r.get(0)?,
                version: r.get(1)?,
                has_discovered: r.get::<_, i64>(2)? == 1,
                has_title: r.get::<_, i64>(3)? == 1,
                surge_delta: r.get(4)?,
                latest_observed_ms: r.get(5)?,
                headline: r.get(6)?,
                category: r.get(7)?,
                rows: Vec::new(),
            })
        };
        if let Some(c) = cat {
            for row in stmt.query_map(params![surge_floor, window_start_ms, now_ms, c], mapper)? {
                let agg = row?;
                agg_map.insert(agg.topic_id.clone(), agg);
            }
        } else {
            for row in stmt.query_map(params![surge_floor, window_start_ms, now_ms], mapper)? {
                let agg = row?;
                agg_map.insert(agg.topic_id.clone(), agg);
            }
        }
    }

    // Load current_board keys once
    let mut board_keys: HashSet<(String, String)> = HashSet::new();
    {
        let mut bstmt = db
            .conn()
            .prepare("SELECT platform, source_id FROM current_board")?;
        for row in bstmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
            board_keys.insert(row?);
        }
    }

    // Load latest observation per (topic, source)
    if !agg_map.is_empty() {
        let mut lstmt = db.conn().prepare(
            "SELECT g.topic_id, g.source_id, g.board, g.title, COALESCE(g.excerpt, ''),
                    g.rank, g.observed_at_ms, COALESCE(s.platform, g.board)
             FROM (
               SELECT topic_id, source_id, board, title, excerpt, rank, observed_at_ms, MAX(seq) AS max_seq
               FROM topic_observations
               WHERE observed_at_ms >= ?1 AND observed_at_ms <= ?2
               GROUP BY topic_id, source_id
             ) g
             LEFT JOIN sources s ON s.id = g.source_id",
        )?;
        for row in lstmt.query_map(params![window_start_ms, now_ms], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, Option<i64>>(5)?,
                r.get::<_, i64>(6)?,
                r.get::<_, String>(7)?,
            ))
        })? {
            let (tid, sid, board, title, excerpt, rank, obs_ms, platform) = row?;
            if let Some(agg) = agg_map.get_mut(&tid) {
                let on_board = board_keys.contains(&(board, sid.clone()));
                agg.rows.push(ObsRow {
                    source_id: sid,
                    title,
                    excerpt,
                    rank,
                    observed_at_ms: obs_ms,
                    on_board,
                    platform,
                });
            }
        }
    } else {
        // Fallback when DB has topics/sources directly (e.g. cold start before observation_runs)
        let sql = if cat.is_some() {
            "SELECT id, headline, category, updated_at_ms FROM topics WHERE updated_at_ms >= ?1 AND category = ?2 ORDER BY heat_index DESC LIMIT 80"
        } else {
            "SELECT id, headline, category, updated_at_ms FROM topics WHERE updated_at_ms >= ?1 ORDER BY heat_index DESC LIMIT 80"
        };
        let mut tstmt = db.conn().prepare(sql)?;
        let rows: Vec<(String, String, String, i64)> = if let Some(c) = cat {
            tstmt
                .query_map(params![window_start_ms, c], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
                })?
                .collect::<Result<Vec<_>, _>>()?
        } else {
            tstmt
                .query_map(params![window_start_ms], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
                })?
                .collect::<Result<Vec<_>, _>>()?
        };
        for (tid, headline, category, updated_ms) in rows {
            agg_map.insert(
                tid.clone(),
                TopicAgg {
                    topic_id: tid,
                    headline,
                    category: Some(category),
                    version: 1,
                    has_discovered: true,
                    has_title: false,
                    surge_delta: 0,
                    latest_observed_ms: updated_ms,
                    rows: Vec::new(),
                },
            );
        }
        let mut sstmt = db.conn().prepare(
            "SELECT ts.topic_id, s.id, s.title, s.excerpt, s.rank_current, s.captured_at_ms, s.platform
             FROM topic_sources ts JOIN sources s ON s.id = ts.source_id
             WHERE s.captured_at_ms >= ?1",
        )?;
        for row in sstmt.query_map([window_start_ms], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, Option<i64>>(4)?,
                r.get::<_, i64>(5)?,
                r.get::<_, String>(6)?,
            ))
        })? {
            let (tid, sid, title, excerpt, rank, cap_ms, platform) = row?;
            if let Some(agg) = agg_map.get_mut(&tid) {
                let on_board = board_keys.contains(&(platform.clone(), sid.clone()));
                agg.rows.push(ObsRow {
                    source_id: sid,
                    title,
                    excerpt,
                    rank,
                    observed_at_ms: cap_ms,
                    on_board,
                    platform,
                });
            }
        }
    }

    // 3. Load revision stats, reprint groups, and rumor states
    let mut rev_stats: HashMap<String, (i64, Option<i64>)> = HashMap::new();
    {
        let mut stmt = db.conn().prepare(
            "SELECT topic_id, revision_count, last_revision_at_ms FROM report_revision_stats",
        )?;
        for row in stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, Option<i64>>(2)?,
            ))
        })? {
            let (tid, cnt, last_ms) = row?;
            rev_stats.insert(tid, (cnt, last_ms));
        }
    }

    let mut reprint_groups: HashMap<String, String> = HashMap::new();
    {
        let mut stmt = db
            .conn()
            .prepare("SELECT source_id, reprint_group_key FROM source_provenance")?;
        for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
            let (sid, gk) = row?;
            reprint_groups.insert(sid, gk);
        }
    }

    let mut rumor_map: HashMap<String, RumorInfo> = HashMap::new();
    {
        let mut stmt = db.conn().prepare(
            "SELECT topic_id, COALESCE(user_override_state, auto_state),
                    before_source_id, before_snippet, after_source_id, after_snippet, transitioned_at_ms
             FROM topic_rumor_state",
        )?;
        for row in stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, Option<String>>(5)?,
                r.get::<_, Option<i64>>(6)?,
            ))
        })? {
            let (tid, eff, bs, bsn, as_, asn, trans) = row?;
            rumor_map.insert(
                tid,
                RumorInfo {
                    effective: RumorState::from_db_str(&eff),
                    before_source_id: bs,
                    before_snippet: bsn,
                    after_source_id: as_,
                    after_snippet: asn,
                    transitioned_at_ms: trans,
                },
            );
        }
    }

    // 4. Score headlines — compile-time R18 gate via `RumorBadgeState::front_page_eligible()`!
    let mut headline_candidates: Vec<(f64, i64, FrontPageEntry)> = Vec::new();
    for agg in agg_map.values() {
        if let Some(info) = rumor_map.get(&agg.topic_id) {
            if let Some(badge) = info.effective.to_badge_state() {
                if !badge.front_page_eligible() {
                    continue;
                }
            }
        }
        let on_board: Vec<&ObsRow> = agg.rows.iter().filter(|r| r.on_board).collect();
        let selected: Vec<&ObsRow> = if on_board.is_empty() {
            agg.rows.iter().collect()
        } else {
            on_board
        };
        let mut content_keys = HashSet::new();
        let mut platforms = HashSet::new();
        let mut best_rank: Option<i64> = None;
        let mut latest_ms = agg.latest_observed_ms;
        for r in &selected {
            platforms.insert(r.platform.as_str());
            let key = reprint_groups
                .get(&r.source_id)
                .cloned()
                .unwrap_or_else(|| {
                    let ex = if r.excerpt.is_empty() {
                        &r.title
                    } else {
                        &r.excerpt
                    };
                    format!(
                        "{}|{}",
                        normalize_report_text(&r.title),
                        normalize_report_text(ex)
                    )
                });
            content_keys.insert(key);
            if let Some(rk) = r.rank.filter(|&x| x > 0) {
                best_rank = Some(best_rank.map_or(rk, |b| b.min(rk)));
            }
            if r.observed_at_ms > latest_ms {
                latest_ms = r.observed_at_ms;
            }
        }
        let (rev_count, last_rev_ms) = rev_stats
            .get(&agg.topic_id)
            .copied()
            .unwrap_or((0, None));
        let effective_update = agg.has_discovered || (rev_count > 1 && agg.has_title);
        let score = score_front_page_headline(FrontPageScoreInput {
            coverage_count: content_keys.len().max(1),
            best_rank,
            now_ms,
            latest_revision_ms: last_rev_ms.unwrap_or(latest_ms),
            effective_update,
            surge_delta: agg.surge_delta,
        });
        let mut reasons = Vec::new();
        if platforms.len() >= 2 {
            reasons.push(FrontPageReason {
                kind: "platforms".to_string(),
                count: Some(platforms.len()),
                rank: None,
                delta: None,
            });
        }
        if let Some(rk) = best_rank.filter(|&x| x <= 10) {
            reasons.push(FrontPageReason {
                kind: "topRank".to_string(),
                count: None,
                rank: Some(rk),
                delta: None,
            });
        }
        if agg.surge_delta >= 3 {
            reasons.push(FrontPageReason {
                kind: "rankRise".to_string(),
                count: None,
                rank: None,
                delta: Some(agg.surge_delta),
            });
        }
        if effective_update && reasons.len() < 2 {
            reasons.push(FrontPageReason {
                kind: "newEvent".to_string(),
                count: None,
                rank: None,
                delta: None,
            });
        }
        if reasons.is_empty() {
            reasons.push(FrontPageReason {
                kind: "updated".to_string(),
                count: None,
                rank: None,
                delta: None,
            });
        }
        headline_candidates.push((
            score,
            latest_ms,
            FrontPageEntry {
                kind: "headline".to_string(),
                topic_id: agg.topic_id.clone(),
                headline: agg.headline.clone(),
                category: agg.category.clone(),
                version: agg.version,
                latest_observed_at: format_utc_iso(latest_ms),
                reasons,
                difference: None,
            },
        ));
    }
    headline_candidates.sort_by(|a, b| {
        b.0.total_cmp(&a.0)
            .then_with(|| b.1.cmp(&a.1))
            .then_with(|| a.2.topic_id.cmp(&b.2.topic_id))
    });

    // 5. Detect conservative changes (`report_revisions` + R18 24h rumor transitions)
    let mut change_candidates: Vec<(i64, FrontPageEntry)> = Vec::new();
    if has_history {
        let lookup_start_ms = now_ms - (WINDOW_HOURS * 3_600_000 + 2 * DAY_MS);
        let mut exclusions: HashMap<String, HashSet<String>> = HashMap::new();
        {
            let mut estmt = db
                .conn()
                .prepare("SELECT topic_id, source_id FROM evidence_exclusions")?;
            for row in estmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
                let (tid, sid) = row?;
                exclusions.entry(tid).or_default().insert(sid);
            }
        }

        let mut revs_by_topic: HashMap<String, Vec<(i64, RevisionInput)>> = HashMap::new();
        {
            let mut rstmt = db.conn().prepare(
                "SELECT r.id, r.topic_id, r.source_id, r.observed_at_ms, r.title, r.excerpt,
                        r.url, r.published_at_ms, r.time_trust,
                        COALESCE(s.source_label, s.platform, r.source_id)
                 FROM report_revisions r
                 LEFT JOIN sources s ON s.id = r.source_id
                 WHERE r.observed_at_ms >= ?1 AND r.observed_at_ms <= ?2
                 ORDER BY r.id ASC",
            )?;
            for row in rstmt.query_map(params![lookup_start_ms, now_ms], |r| {
                let obs_ms: i64 = r.get(3)?;
                let pub_ms: Option<i64> = r.get(7)?;
                let trust: String = r.get(8)?;
                Ok((
                    obs_ms,
                    RevisionInput {
                        id: r.get(0)?,
                        topic_id: r.get(1)?,
                        source_id: r.get(2)?,
                        observed_at: format_utc_iso(obs_ms),
                        title: r.get(4)?,
                        excerpt: r.get(5)?,
                        url: r.get(6)?,
                        published_at: pub_ms.map(format_utc_iso),
                        time_basis: db_time_trust_to_basis(&trust),
                        label: r.get(9)?,
                    },
                ))
            })? {
                let (obs_ms, rev) = row?;
                if !agg_map.contains_key(&rev.topic_id) {
                    continue;
                }
                if exclusions
                    .get(&rev.topic_id)
                    .is_some_and(|set| set.contains(&rev.source_id))
                {
                    continue;
                }
                revs_by_topic
                    .entry(rev.topic_id.clone())
                    .or_default()
                    .push((obs_ms, rev));
            }
        }

        let kind_priority = |k: DifferenceKind| -> u8 {
            match k {
                DifferenceKind::Number => 0,
                DifferenceKind::Date => 1,
                DifferenceKind::Status => 2,
            }
        };

        for (tid, revs) in &revs_by_topic {
            if change_candidates.len() >= MAX_ENTRIES || revs.len() < 2 {
                continue;
            }
            let Some(agg) = agg_map.get(tid) else {
                continue;
            };
            let mut best: Option<(u8, i64, ReportDifference)> = None;
            let mut consider = |b_ms: i64, b: &RevisionInput, a_ms: i64, a: &RevisionInput| {
                if a_ms < window_start_ms || a_ms < b_ms {
                    return;
                }
                for pair in diff_revision_pair(b, a) {
                    let diff = build_report_difference(b, a, &pair);
                    let pri = kind_priority(diff.kind);
                    let better = match &best {
                        None => true,
                        Some((bp, bms, bd)) => {
                            pri < *bp
                                || (pri == *bp && a_ms > *bms)
                                || (pri == *bp && a_ms == *bms && diff.id < bd.id)
                        }
                    };
                    if better {
                        best = Some((pri, a_ms, diff));
                    }
                }
            };

            let mut by_source: HashMap<&str, Vec<&(i64, RevisionInput)>> = HashMap::new();
            for item in revs {
                by_source
                    .entry(item.1.source_id.as_str())
                    .or_default()
                    .push(item);
            }
            let mut latest_per_source: Vec<&(i64, RevisionInput)> = Vec::new();
            for list in by_source.values() {
                for i in 1..list.len() {
                    consider(list[i - 1].0, &list[i - 1].1, list[i].0, &list[i].1);
                }
                if let Some(last) = list.last() {
                    latest_per_source.push(*last);
                }
            }
            let cap = latest_per_source.len().min(8);
            for i in 0..cap {
                for j in (i + 1)..cap {
                    let (a, b) = if latest_per_source[i].0 <= latest_per_source[j].0 {
                        (latest_per_source[i], latest_per_source[j])
                    } else {
                        (latest_per_source[j], latest_per_source[i])
                    };
                    consider(a.0, &a.1, b.0, &b.1);
                }
            }

            if let Some((_, obs_ms, diff)) = best {
                let reason_kind = match diff.kind {
                    DifferenceKind::Number => "numberChange",
                    DifferenceKind::Date => "dateChange",
                    DifferenceKind::Status => "statusChange",
                };
                change_candidates.push((
                    obs_ms,
                    FrontPageEntry {
                        kind: "change".to_string(),
                        topic_id: agg.topic_id.clone(),
                        headline: agg.headline.clone(),
                        category: agg.category.clone(),
                        version: agg.version,
                        latest_observed_at: format_utc_iso(obs_ms),
                        reasons: vec![FrontPageReason {
                            kind: reason_kind.to_string(),
                            count: None,
                            rank: None,
                            delta: None,
                        }],
                        difference: Some(diff),
                    },
                ));
            }
        }

        // R18: 24h rumor -> confirmed/debunked transitions with both quotes present
        if change_candidates.len() < MAX_ENTRIES {
            let existing_tids: HashSet<String> = change_candidates
                .iter()
                .map(|(_, e)| e.topic_id.clone())
                .collect();
            for agg in agg_map.values() {
                if change_candidates.len() >= MAX_ENTRIES
                    || existing_tids.contains(&agg.topic_id)
                {
                    continue;
                }
                let Some(rumor) = rumor_map.get(&agg.topic_id) else {
                    continue;
                };
                if !matches!(rumor.effective, RumorState::Confirmed | RumorState::Debunked) {
                    continue;
                }
                let (Some(bs), Some(as_), Some(bsn), Some(asn), Some(trans_ms)) = (
                    rumor.before_source_id.as_deref(),
                    rumor.after_source_id.as_deref(),
                    rumor.before_snippet.as_deref(),
                    rumor.after_snippet.as_deref(),
                    rumor.transitioned_at_ms,
                ) else {
                    continue;
                };
                if trans_ms < window_start_ms {
                    continue;
                }
                if exclusions
                    .get(&agg.topic_id)
                    .is_some_and(|set| set.contains(bs) || set.contains(as_))
                {
                    continue;
                }
                let load_src = |sid: &str, snip: &str, val: &str| -> Option<EvidenceReference> {
                    db.conn()
                        .query_row(
                            "SELECT url, title, excerpt, captured_at_ms, published_at_ms, time_trust,
                                    COALESCE(source_label, platform)
                             FROM sources WHERE id = ?1",
                            [sid],
                            |r| {
                                let cap: i64 = r.get(3)?;
                                let pub_ms: Option<i64> = r.get(4)?;
                                let trust: String = r.get(5)?;
                                Ok(EvidenceReference {
                                    revision_id: 0,
                                    source_id: sid.to_string(),
                                    label: r.get(6)?,
                                    url: r.get(0)?,
                                    title: r.get(1)?,
                                    excerpt: r.get(2)?,
                                    observed_at: format_utc_iso(cap),
                                    published_at: pub_ms.map(format_utc_iso),
                                    time_basis: db_time_trust_to_basis(&trust),
                                    snippet: snip.to_string(),
                                    value: val.to_string(),
                                })
                            },
                        )
                        .optional()
                        .ok()
                        .flatten()
                };
                let after_val = if rumor.effective == RumorState::Debunked {
                    "debunked"
                } else {
                    "confirmed"
                };
                let (Some(b_ref), Some(a_ref)) = (
                    load_src(bs, bsn, "unverified"),
                    load_src(as_, asn, after_val),
                ) else {
                    continue;
                };
                let diff = ReportDifference {
                    id: format!("rumor:{}:{bs}:{as_}:{after_val}", agg.topic_id),
                    topic_id: agg.topic_id.clone(),
                    kind: DifferenceKind::Status,
                    key: format!("rumor:{after_val}"),
                    before: b_ref,
                    after: a_ref,
                    same_source: bs == as_,
                    observed_at: format_utc_iso(trans_ms),
                };
                change_candidates.push((
                    trans_ms,
                    FrontPageEntry {
                        kind: "change".to_string(),
                        topic_id: agg.topic_id.clone(),
                        headline: agg.headline.clone(),
                        category: agg.category.clone(),
                        version: agg.version,
                        latest_observed_at: format_utc_iso(trans_ms),
                        reasons: vec![FrontPageReason {
                            kind: "statusChange".to_string(),
                            count: None,
                            rank: None,
                            delta: None,
                        }],
                        difference: Some(diff),
                    },
                ));
            }
        }
    }

    // 6. Pick final 5 entries (<=3 headlines + <=2 changes, category cap 2)
    let mut picked_headlines = Vec::new();
    let mut picked_changes = Vec::new();
    let mut used = HashSet::new();
    let mut cat_counts: HashMap<String, usize> = HashMap::new();

    fn try_take_headline(
        entry: &FrontPageEntry,
        enforce_cap: bool,
        used: &mut HashSet<String>,
        cat_counts: &mut HashMap<String, usize>,
        picked_headlines: &mut Vec<FrontPageEntry>,
    ) {
        if used.contains(&entry.topic_id) {
            return;
        }
        if enforce_cap {
            if let Some(ref c) = entry.category {
                if *cat_counts.get(c).unwrap_or(&0) >= CATEGORY_CAP {
                    return;
                }
            }
        }
        used.insert(entry.topic_id.clone());
        if let Some(ref c) = entry.category {
            *cat_counts.entry(c.clone()).or_insert(0) += 1;
        }
        picked_headlines.push(entry.clone());
    }

    if !has_history {
        for (_, _, entry) in &headline_candidates {
            if picked_headlines.len() >= MAX_ENTRIES {
                break;
            }
            try_take_headline(
                entry,
                false,
                &mut used,
                &mut cat_counts,
                &mut picked_headlines,
            );
        }
    } else {
        for (_, entry) in &change_candidates {
            if picked_changes.len() >= MAX_CHANGES {
                break;
            }
            if used.insert(entry.topic_id.clone()) {
                picked_changes.push(entry.clone());
            }
        }
        for (_, _, entry) in &headline_candidates {
            if picked_headlines.len() >= MAX_HEADLINES {
                break;
            }
            try_take_headline(
                entry,
                true,
                &mut used,
                &mut cat_counts,
                &mut picked_headlines,
            );
        }
        for (_, _, entry) in &headline_candidates {
            if picked_headlines.len() + picked_changes.len() >= MAX_ENTRIES {
                break;
            }
            try_take_headline(
                entry,
                true,
                &mut used,
                &mut cat_counts,
                &mut picked_headlines,
            );
        }
        for (_, _, entry) in &headline_candidates {
            if picked_headlines.len() + picked_changes.len() >= MAX_ENTRIES {
                break;
            }
            try_take_headline(
                entry,
                false,
                &mut used,
                &mut cat_counts,
                &mut picked_headlines,
            );
        }
        for (_, entry) in &change_candidates {
            if picked_headlines.len() + picked_changes.len() >= MAX_ENTRIES {
                break;
            }
            if used.insert(entry.topic_id.clone()) {
                picked_changes.push(entry.clone());
            }
        }
    }

    Ok(FrontPageOverview {
        generated_at: format_utc_iso(now_ms),
        has_history,
        headlines: picked_headlines,
        changes: picked_changes,
        coverage,
    })
}

/// Lookup one report difference by ID (`topicId|kind|key|beforeId|afterId`).
pub fn get_report_difference_by_id(
    db: &GlassNewsDb,
    topic_id: &str,
    difference_id: &str,
) -> Result<Option<ReportDifference>, rusqlite::Error> {
    let Some(parsed) = parse_difference_id(difference_id) else {
        return Ok(None);
    };
    if parsed.topic_id != topic_id {
        return Ok(None);
    }
    let load_rev = |id: i64| -> Result<Option<RevisionInput>, rusqlite::Error> {
        db.conn()
            .query_row(
                "SELECT r.id, r.topic_id, r.source_id, r.observed_at_ms, r.title, r.excerpt,
                        r.url, r.published_at_ms, r.time_trust,
                        COALESCE(s.source_label, s.platform, r.source_id)
                 FROM report_revisions r
                 LEFT JOIN sources s ON s.id = r.source_id
                 WHERE r.id = ?1",
                [id],
                |r| {
                    let obs_ms: i64 = r.get(3)?;
                    let pub_ms: Option<i64> = r.get(7)?;
                    let trust: String = r.get(8)?;
                    Ok(RevisionInput {
                        id: r.get(0)?,
                        topic_id: r.get(1)?,
                        source_id: r.get(2)?,
                        observed_at: format_utc_iso(obs_ms),
                        title: r.get(4)?,
                        excerpt: r.get(5)?,
                        url: r.get(6)?,
                        published_at: pub_ms.map(format_utc_iso),
                        time_basis: db_time_trust_to_basis(&trust),
                        label: r.get(9)?,
                    })
                },
            )
            .optional()
    };
    let (Some(before), Some(after)) = (load_rev(parsed.before_id)?, load_rev(parsed.after_id)?)
    else {
        return Ok(None);
    };
    if before.topic_id != topic_id || after.topic_id != topic_id {
        return Ok(None);
    }
    let excluded: i64 = db.conn().query_row(
        "SELECT EXISTS(SELECT 1 FROM evidence_exclusions WHERE topic_id = ?1 AND source_id IN (?2, ?3))",
        params![topic_id, before.source_id, after.source_id],
        |r| r.get(0),
    )?;
    if excluded != 0 {
        return Ok(None);
    }
    let matched = diff_revision_pair(&before, &after)
        .into_iter()
        .find(|d| d.kind == parsed.kind && d.key == parsed.key);
    Ok(matched.map(|pair| build_report_difference(&before, &after, &pair)))
}
