//! R16/R23 Zero-AI deterministic 7/30-day entity archive over SQLite `STRICT` v1.

use std::collections::{HashMap, HashSet};

use gn_db::GlassNewsDb;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use crate::lifecycle::format_utc_iso;
use crate::ontology::resolve_entity_aliases;
use crate::report_diff::{diff_revision_pair, DifferenceKind, RevisionInput};
use crate::rumor::RumorState;

const DAY_MS: i64 = 24 * 60 * 60 * 1000;
const MAX_TOPICS: usize = 200;
const MAX_DIFF_SCAN: usize = 40;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityProfileDailyPoint {
    pub day: String,
    pub topic_count: usize,
    pub source_count: usize,
    pub heat: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityProfileTopicRef {
    pub topic_id: String,
    pub headline: String,
    pub category: Option<String>,
    pub heat_index: f64,
    pub updated_at: String,
    pub source_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityProfileRumorItem {
    pub topic_id: String,
    pub headline: String,
    pub state: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityProfileRumorSummary {
    pub unverified: usize,
    pub confirmed: usize,
    pub debunked: usize,
    pub disputed: usize,
    pub market_signal: usize,
    pub items: Vec<EntityProfileRumorItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityProfileDiffSample {
    pub topic_id: String,
    pub headline: String,
    pub kind: String,
    pub summary: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityProfileDifferenceSummary {
    pub total: usize,
    pub numeric: usize,
    pub date: usize,
    pub status: usize,
    pub samples: Vec<EntityProfileDiffSample>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityProfileCoverage {
    pub average_blindspot_count: f64,
    pub average_temperature_gap: f64,
    pub cn_sentiment_avg: f64,
    pub en_sentiment_avg: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityProfileGitHubRepo {
    pub key: String,
    pub full_name: String,
    pub url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityProfileResult {
    pub entity: String,
    pub aliases: Vec<String>,
    pub days: u32,
    pub generated_at: String,
    pub topic_count: usize,
    pub source_count: usize,
    pub daily: Vec<EntityProfileDailyPoint>,
    pub topics: Vec<EntityProfileTopicRef>,
    pub rumors: EntityProfileRumorSummary,
    pub differences: EntityProfileDifferenceSummary,
    pub coverage: EntityProfileCoverage,
    pub github_repos: Vec<EntityProfileGitHubRepo>,
    pub dossier_ids: Vec<String>,
}

fn day_key_from_ms(ms: i64) -> String {
    let dt = OffsetDateTime::from_unix_timestamp(ms.div_euclid(1000))
        .unwrap_or(OffsetDateTime::UNIX_EPOCH);
    format!("{:04}-{:02}-{:02}", dt.year(), u8::from(dt.month()), dt.day())
}

fn build_day_buckets(days: u32, now_ms: i64) -> Vec<EntityProfileDailyPoint> {
    let mut out = Vec::with_capacity(days as usize);
    for i in (0..days).rev() {
        let day = day_key_from_ms(now_ms - i64::from(i) * DAY_MS);
        out.push(EntityProfileDailyPoint {
            day,
            topic_count: 0,
            source_count: 0,
            heat: 0,
        });
    }
    out
}

fn round2(v: f64) -> f64 {
    if v.is_finite() {
        (v * 100.0).round() / 100.0
    } else {
        0.0
    }
}

/// Build a deterministic 7-day or 30-day entity archive (Zero-AI).
pub fn build_entity_profile(
    db: &GlassNewsDb,
    entity_raw: &str,
    days: u32,
    now_ms: i64,
) -> Result<EntityProfileResult, rusqlite::Error> {
    let entity: String = entity_raw.trim().chars().take(120).collect();
    let days = if days == 7 { 7 } else { 30 };
    let mut daily = build_day_buckets(days, now_ms);

    if entity.is_empty() {
        return Ok(EntityProfileResult {
            entity,
            aliases: Vec::new(),
            days,
            generated_at: format_utc_iso(now_ms),
            topic_count: 0,
            source_count: 0,
            daily,
            topics: Vec::new(),
            rumors: EntityProfileRumorSummary::default(),
            differences: EntityProfileDifferenceSummary::default(),
            coverage: EntityProfileCoverage::default(),
            github_repos: Vec::new(),
            dossier_ids: Vec::new(),
        });
    }

    let aliases = resolve_entity_aliases(&entity);
    let terms: Vec<String> = aliases.iter().map(|a| a.to_lowercase()).collect();
    let window_start_ms = now_ms - i64::from(days) * DAY_MS;

    // Fetch topics in window and match aliases in Rust (handles Unicode casefolding cleanly).
    let mut tstmt = db.conn().prepare(
        "SELECT t.id, t.headline, t.category, t.tags_json, t.heat_index, t.temperature_gap_score,
                t.updated_at_ms,
                (SELECT COUNT(*) FROM topic_sources ts WHERE ts.topic_id = t.id) AS sc
         FROM topics t
         WHERE t.updated_at_ms >= ?1
         ORDER BY t.heat_index DESC, t.updated_at_ms DESC",
    )?;
    let mut topics = Vec::new();
    let mut temp_gaps = Vec::new();
    let mut day_idx: HashMap<String, usize> = daily
        .iter()
        .enumerate()
        .map(|(i, p)| (p.day.clone(), i))
        .collect();

    for row in tstmt.query_map([window_start_ms], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, f64>(4)?,
            r.get::<_, f64>(5)?,
            r.get::<_, i64>(6)?,
            r.get::<_, i64>(7)?,
        ))
    })? {
        let (id, headline, category, tags_json, heat_index, gap, updated_ms, sc) = row?;
        let hay = format!("{} {}", headline.to_lowercase(), tags_json.to_lowercase());
        if !terms.iter().any(|term| hay.contains(term.as_str())) {
            continue;
        }
        let sc_usize = usize::try_from(sc.max(0)).unwrap_or(0);
        let day = day_key_from_ms(updated_ms);
        if let Some(&idx) = day_idx.get(&day) {
            daily[idx].topic_count += 1;
            daily[idx].source_count += sc_usize;
            daily[idx].heat += heat_index.round() as i64;
        }
        temp_gaps.push(gap);
        topics.push(EntityProfileTopicRef {
            topic_id: id,
            headline,
            category: Some(category),
            heat_index,
            updated_at: format_utc_iso(updated_ms),
            source_count: sc_usize,
        });
        if topics.len() >= MAX_TOPICS {
            break;
        }
    }
    let _ = &mut day_idx;

    let mut source_ids = HashSet::new();
    let mut dossier_ids_set = HashSet::new();
    let mut rumors = EntityProfileRumorSummary::default();
    let mut differences = EntityProfileDifferenceSummary::default();
    let mut cn_sents = Vec::new();
    let mut en_sents = Vec::new();

    let mut src_stmt = db
        .conn()
        .prepare("SELECT source_id FROM topic_sources WHERE topic_id = ?1")?;
    let mut rumor_stmt = db.conn().prepare(
        "SELECT COALESCE(user_override_state, auto_state) FROM topic_rumor_state WHERE topic_id = ?1",
    )?;
    let mut rev_stmt = db.conn().prepare(
        "SELECT id, source_id, board, observed_at_ms, title, excerpt, url, published_at_ms, time_trust
         FROM report_revisions
         WHERE topic_id = ?1
         ORDER BY observed_at_ms ASC, id ASC
         LIMIT 40",
    )?;
    let mut snap_stmt = db.conn().prepare(
        "SELECT cn_sentiment_avg, en_sentiment_avg FROM topic_snapshots
         WHERE topic_id = ?1 ORDER BY created_at_ms DESC LIMIT 1",
    )?;
    let mut dos_stmt = db.conn().prepare(
        "SELECT DISTINCT dossier_id FROM dossier_items WHERE item_kind = 'topic' AND entity_id = ?1",
    )?;

    for (idx, topic) in topics.iter().enumerate() {
        for sid in src_stmt.query_map([&topic.topic_id], |r| r.get::<_, String>(0))? {
            source_ids.insert(sid?);
        }
        for did in dos_stmt.query_map([&topic.topic_id], |r| r.get::<_, String>(0))? {
            dossier_ids_set.insert(did?);
        }
        if let Ok(state_str) = rumor_stmt.query_row([&topic.topic_id], |r| r.get::<_, String>(0)) {
            let st = RumorState::from_db_str(&state_str);
            match st {
                RumorState::Unverified => rumors.unverified += 1,
                RumorState::Confirmed => rumors.confirmed += 1,
                RumorState::Debunked => rumors.debunked += 1,
                RumorState::Disputed => rumors.disputed += 1,
                RumorState::MarketSignal => rumors.market_signal += 1,
                RumorState::None => {}
            }
            if st != RumorState::None && rumors.items.len() < 30 {
                rumors.items.push(EntityProfileRumorItem {
                    topic_id: topic.topic_id.clone(),
                    headline: topic.headline.clone(),
                    state: st.as_contract_str().to_string(),
                });
            }
        }
        if let Ok((cn, en)) =
            snap_stmt.query_row([&topic.topic_id], |r| Ok((r.get::<_, f64>(0)?, r.get::<_, f64>(1)?)))
        {
            cn_sents.push(cn);
            en_sents.push(en);
        }
        if idx < MAX_DIFF_SCAN {
            let revs: Vec<RevisionInput> = rev_stmt
                .query_map(params![&topic.topic_id], |r| {
                    let obs_ms: i64 = r.get(3)?;
                    let pub_ms: Option<i64> = r.get(7)?;
                    let trust: String = r.get(8)?;
                    Ok(RevisionInput {
                        id: r.get(0)?,
                        topic_id: topic.topic_id.clone(),
                        source_id: r.get(1)?,
                        label: r.get(2)?,
                        observed_at: format_utc_iso(obs_ms),
                        title: r.get(4)?,
                        excerpt: r.get(5)?,
                        url: r.get(6)?,
                        published_at: pub_ms.map(format_utc_iso),
                        time_basis: match trust.as_str() {
                            "source_published" => "source-published".to_string(),
                            "source_updated" => "source-updated".to_string(),
                            _ => "unknown".to_string(),
                        },
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            for i in 1..revs.len() {
                for diff in diff_revision_pair(&revs[i - 1], &revs[i]) {
                    differences.total += 1;
                    match diff.kind {
                        DifferenceKind::Number => differences.numeric += 1,
                        DifferenceKind::Date => differences.date += 1,
                        DifferenceKind::Status => differences.status += 1,
                    }
                    if differences.samples.len() < 20 {
                        differences.samples.push(EntityProfileDiffSample {
                            topic_id: topic.topic_id.clone(),
                            headline: topic.headline.clone(),
                            kind: diff.kind.as_str().to_string(),
                            summary: format!(
                                "{}: {} → {}",
                                diff.key, diff.before_value, diff.after_value
                            ),
                        });
                    }
                }
            }
        }
    }

    let avg_gap = if temp_gaps.is_empty() {
        0.0
    } else {
        round2(temp_gaps.iter().sum::<f64>() / temp_gaps.len() as f64)
    };
    let avg_cn = if cn_sents.is_empty() {
        0.0
    } else {
        round2(cn_sents.iter().sum::<f64>() / cn_sents.len() as f64)
    };
    let avg_en = if en_sents.is_empty() {
        0.0
    } else {
        round2(en_sents.iter().sum::<f64>() / en_sents.len() as f64)
    };
    let mut dossier_ids: Vec<String> = dossier_ids_set.into_iter().collect();
    dossier_ids.sort();

    Ok(EntityProfileResult {
        entity,
        aliases,
        days,
        generated_at: format_utc_iso(now_ms),
        topic_count: topics.len(),
        source_count: source_ids.len(),
        daily,
        topics,
        rumors,
        differences,
        coverage: EntityProfileCoverage {
            average_blindspot_count: 0.0,
            average_temperature_gap: avg_gap,
            cn_sentiment_avg: avg_cn,
            en_sentiment_avg: avg_en,
        },
        github_repos: Vec::new(),
        dossier_ids,
    })
}
