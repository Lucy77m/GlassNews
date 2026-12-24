//! SQLite `STRICT` v1 persistence and query layer for `gn-intel`:
//! - Provenance & rumor persistence (`source_provenance`, `topic_rumor_state`)
//! - `TopicProvenancePacket` builder + `list_rumor_topics` + `set_topic_rumor_override`
//! - `evidence_exclusions`, `progress_receipts`, `topic_observations`, `report_revisions`
//! - Full deterministic `recluster_recent_topics` pipeline using `CandidateIndex` + curation replay

use std::collections::{HashMap, HashSet};

use gn_db::GlassNewsDb;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::clustering::{
    CandidateIndex, ClusterMatchCandidate, ClusterMatchSource, DEFAULT_SIMILARITY_THRESHOLD,
};
use crate::curation::apply_active_curation_overrides;
use crate::lifecycle::format_utc_iso;
use crate::provenance::{
    compute_topic_provenance_records, ProvenanceKind, ProvenanceSourceInput, RumorSignal,
    SourceProvenanceRecord, RUMOR_NEUTRAL_DISCLAIMER,
};
use crate::report_diff::{collect_topic_differences, normalize_report_text, RevisionInput};
use crate::rumor::{
    classify_rumor_domain, classify_source_rumor_signal, resolve_rumor_transition, RumorDomain,
    RumorSignalItem, RumorState,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReprintGroupSummary {
    pub reprint_group_key: String,
    pub representative_source_id: String,
    pub reprint_count: usize,
    pub member_source_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RumorEvidenceQuote {
    pub source_id: String,
    pub label: String,
    pub platform: String,
    pub url: String,
    pub title: String,
    pub snippet: String,
    pub observed_at: String,
    pub published_at: Option<String>,
    pub time_basis: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProvenanceTimelineEntry {
    pub source_id: String,
    pub platform: String,
    pub source_label: String,
    pub region: String,
    pub title: String,
    pub url: String,
    pub observed_at: String,
    pub published_at: Option<String>,
    pub time_basis: String,
    pub provenance_kind: String,
    pub is_reprint: bool,
    pub reprint_group_key: String,
    pub cited_outlet: Option<String>,
    pub cited_domain: Option<String>,
    pub rumor_signal: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifiableQuoteItem {
    pub kind: String,
    pub key: String,
    pub before_value: Option<String>,
    pub after_value: Option<String>,
    pub before_snippet: Option<String>,
    pub after_snippet: Option<String>,
    pub before_url: Option<String>,
    pub after_url: Option<String>,
    pub before_label: Option<String>,
    pub after_label: Option<String>,
    pub region: Option<String>,
    pub quote: Option<String>,
    pub url: Option<String>,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicProvenancePrimary {
    pub independent_source_count: usize,
    pub total_source_count: usize,
    pub reprint_collapsed_count: usize,
    pub primary_clues: Vec<ProvenanceTimelineEntry>,
    pub reprint_groups: Vec<ReprintGroupSummary>,
    pub timeline: Vec<ProvenanceTimelineEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicProvenanceContrast {
    pub verifiable_differences: Vec<VerifiableQuoteItem>,
    pub multi_perspective_quotes: Vec<VerifiableQuoteItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicProvenanceRumorSection {
    pub rumor_domain: String,
    pub auto_state: String,
    pub effective_state: String,
    pub user_override_state: Option<String>,
    pub user_override_note: Option<String>,
    pub transitioned_at: Option<String>,
    pub before_evidence: Option<RumorEvidenceQuote>,
    pub after_evidence: Option<RumorEvidenceQuote>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicProvenanceMeta {
    pub excluded_source_ids: Vec<String>,
    pub generated_at: String,
    pub disclaimer: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicProvenancePacket {
    pub topic_id: String,
    pub headline: String,
    pub category: String,
    pub updated_at: String,
    pub primary_and_timeline: TopicProvenancePrimary,
    pub verifiable_quotes_and_contrast: TopicProvenanceContrast,
    pub rumor_verification: TopicProvenanceRumorSection,
    pub coverage_meta: TopicProvenanceMeta,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicRumorItem {
    pub topic_id: String,
    pub headline: String,
    pub summary: String,
    pub category: String,
    pub rumor_domain: String,
    pub auto_state: String,
    pub effective_state: String,
    pub user_override_state: Option<String>,
    pub user_override_note: Option<String>,
    pub user_override_at: Option<String>,
    pub independent_source_count: usize,
    pub total_source_count: usize,
    pub reprint_collapsed_count: usize,
    pub before_evidence: Option<RumorEvidenceQuote>,
    pub after_evidence: Option<RumorEvidenceQuote>,
    pub transitioned_at: Option<String>,
    pub updated_at: String,
    pub top_url: Option<String>,
    pub top_source_label: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct RumorListQuery {
    pub domain: Option<String>,
    pub status: Option<String>,
    pub hours: Option<i64>,
    pub search: Option<String>,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RumorListResult {
    pub generated_at: String,
    pub disclaimer: String,
    pub total: usize,
    pub counts_by_status: HashMap<String, usize>,
    pub counts_by_domain: HashMap<String, usize>,
    pub items: Vec<TopicRumorItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReclusterReport {
    pub scanned_sources: usize,
    pub topics_before: usize,
    pub topics_after: usize,
    pub merged_sources: usize,
    pub curation_overrides_replayed: usize,
    pub provenance_refreshed: usize,
}

fn trust_to_basis(trust: &str) -> String {
    match trust {
        "source_published" => "source-published".to_string(),
        "source_updated" => "source-updated".to_string(),
        _ => "unknown".to_string(),
    }
}

/// Persist `source_provenance` rows idempotently.
pub fn save_source_provenance_records(
    conn: &rusqlite::Connection,
    records: &[SourceProvenanceRecord],
) -> Result<(), rusqlite::Error> {
    if records.is_empty() {
        return Ok(());
    }
    let mut stmt = conn.prepare(
        "INSERT OR REPLACE INTO source_provenance (
           source_id, shingle_sig, reprint_group_key, is_reprint, provenance_kind,
           cited_outlet, cited_domain, rumor_signal, rumor_snippet, computed_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
    )?;
    for r in records {
        stmt.execute(params![
            r.source_id,
            r.shingle_sig,
            r.reprint_group_key,
            i64::from(r.is_reprint),
            r.provenance_kind.as_db_str(),
            r.cited_outlet,
            r.cited_domain,
            r.rumor_signal.as_str(),
            r.rumor_snippet,
            r.computed_at_ms,
        ])?;
    }
    Ok(())
}

/// Compute and persist `source_provenance` and `topic_rumor_state` for one topic
/// while preserving any existing user manual override.
pub fn compute_and_store_topic_provenance_and_rumor(
    conn: &rusqlite::Connection,
    topic_id: &str,
    now_ms: i64,
) -> Result<Option<(RumorState, RumorDomain)>, rusqlite::Error> {
    let topic_row: Option<(String, String, String)> = conn
        .query_row(
            "SELECT headline, neutral_summary, category FROM topics WHERE id = ?1",
            [topic_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let Some((headline, summary, category)) = topic_row else {
        return Ok(None);
    };

    let mut sstmt = conn.prepare(
        "SELECT s.id, s.url, s.platform, s.source_label, s.title, s.excerpt,
                s.published_at_ms, s.captured_at_ms, s.time_trust,
                EXISTS(SELECT 1 FROM article_cache ac WHERE ac.url = s.url AND ac.status = 'ok')
         FROM topic_sources ts
         JOIN sources s ON s.id = ts.source_id
         WHERE ts.topic_id = ?1
         ORDER BY COALESCE(s.published_at_ms, s.captured_at_ms) ASC, s.id ASC",
    )?;
    let sources: Vec<ProvenanceSourceInput> = sstmt
        .query_map([topic_id], |r| {
            let trust: String = r.get(8)?;
            let cached: i64 = r.get(9)?;
            Ok(ProvenanceSourceInput {
                id: r.get(0)?,
                url: r.get(1)?,
                platform: r.get(2)?,
                source_label: r.get(3)?,
                title: r.get(4)?,
                excerpt: r.get(5)?,
                published_at_ms: r.get(6)?,
                captured_at_ms: r.get(7)?,
                time_trusted: trust == "source_published" || trust == "source_updated",
                article_cached: cached != 0,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    drop(sstmt);

    let prov_records = compute_topic_provenance_records(
        topic_id,
        &sources,
        classify_source_rumor_signal,
        now_ms,
    );
    save_source_provenance_records(conn, &prov_records)?;

    let mut estmt =
        conn.prepare("SELECT source_id FROM evidence_exclusions WHERE topic_id = ?1")?;
    let excluded: HashSet<String> = estmt
        .query_map([topic_id], |r| r.get::<_, String>(0))?
        .collect::<Result<HashSet<_>, _>>()?;
    drop(estmt);

    let signal_items: Vec<RumorSignalItem> = prov_records
        .iter()
        .zip(sources.iter())
        .filter(|(_, src)| !excluded.contains(&src.id))
        .map(|(rec, src)| RumorSignalItem {
            source_id: src.id.clone(),
            title: src.title.clone(),
            signal: rec.rumor_signal,
            rumor_snippet: rec.rumor_snippet.clone(),
            captured_at_ms: Some(src.captured_at_ms),
            published_at_ms: src.published_at_ms,
        })
        .collect();

    let transition = resolve_rumor_transition(&signal_items, now_ms);
    let domain = classify_rumor_domain(&category, &headline, &summary);

    conn.execute(
        "INSERT INTO topic_rumor_state (
           topic_id, rumor_domain, auto_state, before_source_id, before_snippet,
           after_source_id, after_snippet, transitioned_at_ms, updated_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(topic_id) DO UPDATE SET
           rumor_domain = excluded.rumor_domain,
           auto_state = excluded.auto_state,
           before_source_id = excluded.before_source_id,
           before_snippet = excluded.before_snippet,
           after_source_id = excluded.after_source_id,
           after_snippet = excluded.after_snippet,
           transitioned_at_ms = excluded.transitioned_at_ms,
           updated_at_ms = excluded.updated_at_ms",
        params![
            topic_id,
            domain.as_str(),
            transition.auto_state.as_db_str(),
            transition.before_source_id,
            transition.before_snippet,
            transition.after_source_id,
            transition.after_snippet,
            transition.transitioned_at_ms,
            now_ms,
        ],
    )?;

    Ok(Some((transition.auto_state, domain)))
}

/// Build the full R18 provenance packet for one topic (`get_topic_provenance`, P95 <= 100ms).
pub fn build_topic_provenance_packet(
    db: &GlassNewsDb,
    topic_id: &str,
    now_ms: i64,
) -> Result<Option<TopicProvenancePacket>, rusqlite::Error> {
    let topic_row: Option<(String, String, i64)> = db
        .conn()
        .query_row(
            "SELECT headline, category, updated_at_ms FROM topics WHERE id = ?1",
            [topic_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let Some((headline, category, updated_ms)) = topic_row else {
        return Ok(None);
    };

    let mut estmt = db
        .conn()
        .prepare("SELECT source_id FROM evidence_exclusions WHERE topic_id = ?1")?;
    let excluded: HashSet<String> = estmt
        .query_map([topic_id], |r| r.get::<_, String>(0))?
        .collect::<Result<HashSet<_>, _>>()?;
    drop(estmt);

    let mut sstmt = db.conn().prepare(
        "SELECT s.id, s.url, s.platform, s.region, s.source_label, s.title, s.excerpt,
                s.published_at_ms, s.captured_at_ms, s.time_trust,
                p.reprint_group_key, p.is_reprint, p.provenance_kind,
                p.cited_outlet, p.cited_domain, p.rumor_signal
         FROM topic_sources ts
         JOIN sources s ON s.id = ts.source_id
         LEFT JOIN source_provenance p ON p.source_id = s.id
         WHERE ts.topic_id = ?1
         ORDER BY COALESCE(s.published_at_ms, s.captured_at_ms) ASC, s.id ASC",
    )?;

    let mut timeline = Vec::new();
    let mut group_order: Vec<String> = Vec::new();
    let mut group_map: HashMap<String, (String, Vec<String>)> = HashMap::new();
    let mut reprint_collapsed_count = 0usize;

    for row in sstmt.query_map([topic_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, Option<String>>(4)?,
            r.get::<_, String>(5)?,
            r.get::<_, Option<i64>>(7)?,
            r.get::<_, i64>(8)?,
            r.get::<_, String>(9)?,
            r.get::<_, Option<String>>(10)?,
            r.get::<_, Option<i64>>(11)?,
            r.get::<_, Option<String>>(12)?,
            r.get::<_, Option<String>>(13)?,
            r.get::<_, Option<String>>(14)?,
            r.get::<_, Option<String>>(15)?,
        ))
    })? {
        let (
            sid, url, platform, region, slabel, title, pub_ms, cap_ms, trust, rkey, is_rep,
            pkind_db, cited_outlet, cited_domain, rsig,
        ) = row?;
        if excluded.contains(&sid) {
            continue;
        }
        let is_reprint = is_rep.unwrap_or(0) == 1;
        if is_reprint {
            reprint_collapsed_count += 1;
        }
        let gk = rkey.unwrap_or_else(|| format!("{topic_id}:single:{sid}"));
        if !group_map.contains_key(&gk) {
            group_order.push(gk.clone());
        }
        let entry = group_map
            .entry(gk.clone())
            .or_insert_with(|| (sid.clone(), Vec::new()));
        if !is_reprint {
            entry.0 = sid.clone();
        }
        entry.1.push(sid.clone());

        let pkind = ProvenanceKind::from_db_str(pkind_db.as_deref().unwrap_or("unknown"));
        let trusted = trust == "source_published" || trust == "source_updated";
        timeline.push(ProvenanceTimelineEntry {
            source_id: sid,
            source_label: slabel.unwrap_or_else(|| platform.clone()),
            platform,
            region,
            title,
            url,
            observed_at: format_utc_iso(cap_ms),
            published_at: if trusted {
                pub_ms.map(format_utc_iso)
            } else {
                None
            },
            time_basis: trust_to_basis(&trust),
            provenance_kind: pkind.as_contract_str().to_string(),
            is_reprint,
            reprint_group_key: gk,
            cited_outlet,
            cited_domain,
            rumor_signal: RumorSignal::parse(rsig.as_deref().unwrap_or("none"))
                .as_str()
                .to_string(),
        });
    }

    let reprint_groups: Vec<ReprintGroupSummary> = group_order
        .into_iter()
        .filter_map(|gk| {
            let (rep_id, members) = group_map.remove(&gk)?;
            let count = members.len().saturating_sub(1);
            Some(ReprintGroupSummary {
                reprint_group_key: gk,
                representative_source_id: rep_id,
                reprint_count: count,
                member_source_ids: members,
            })
        })
        .collect();

    let primary_clues: Vec<ProvenanceTimelineEntry> = timeline
        .iter()
        .filter(|t| {
            !t.is_reprint
                && (t.provenance_kind == "primary_clue"
                    || t.provenance_kind == "earliest_observed")
        })
        .cloned()
        .collect();

    // Verifiable differences from `report_revisions`
    let mut rev_stmt = db.conn().prepare(
        "SELECT r.id, r.topic_id, r.source_id, r.observed_at_ms, r.title, r.excerpt, r.url,
                r.published_at_ms, r.time_trust, COALESCE(s.source_label, s.platform, r.source_id)
         FROM report_revisions r
         LEFT JOIN sources s ON s.id = r.source_id
         WHERE r.topic_id = ?1
         ORDER BY r.observed_at_ms ASC, r.id ASC
         LIMIT 60",
    )?;
    let revs: Vec<RevisionInput> = rev_stmt
        .query_map([topic_id], |r| {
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
                time_basis: trust_to_basis(&trust),
                label: r.get(9)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .filter(|r| !excluded.contains(&r.source_id))
        .collect();

    let verifiable_differences: Vec<VerifiableQuoteItem> = collect_topic_differences(&revs, 12)
        .into_iter()
        .map(|d| VerifiableQuoteItem {
            kind: d.kind.as_str().to_string(),
            key: d.key,
            before_value: Some(d.before.value),
            after_value: Some(d.after.value),
            before_snippet: Some(d.before.snippet),
            after_snippet: Some(d.after.snippet),
            before_url: Some(d.before.url),
            after_url: Some(d.after.url),
            before_label: Some(d.before.label),
            after_label: Some(d.after.label),
            region: None,
            quote: None,
            url: None,
            label: None,
        })
        .collect();

    let multi_perspective_quotes: Vec<VerifiableQuoteItem> = timeline
        .iter()
        .filter(|t| !t.is_reprint)
        .take(8)
        .map(|t| VerifiableQuoteItem {
            kind: "perspective".to_string(),
            key: format!("{}:{}", t.region, t.platform),
            before_value: None,
            after_value: None,
            before_snippet: None,
            after_snippet: None,
            before_url: None,
            after_url: None,
            before_label: None,
            after_label: None,
            region: Some(t.region.clone()),
            quote: Some(t.title.clone()),
            url: Some(t.url.clone()),
            label: Some(t.source_label.clone()),
        })
        .collect();

    // Rumor section
    #[allow(clippy::type_complexity)]
    let rumor_row: Option<(
        String,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<i64>,
    )> = db
        .conn()
        .query_row(
            "SELECT rumor_domain, auto_state, user_override_state, user_override_note,
                    before_source_id, before_snippet, after_source_id, after_snippet, transitioned_at_ms
             FROM topic_rumor_state WHERE topic_id = ?1",
            [topic_id],
            |r| {
                Ok((
                    r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?,
                    r.get(7)?, r.get(8)?,
                ))
            },
        )
        .optional()?;

    let find_quote = |sid_opt: Option<&str>, snip_opt: Option<&str>| -> Option<RumorEvidenceQuote> {
        let sid = sid_opt?;
        if excluded.contains(sid) {
            return None;
        }
        let matched = timeline.iter().find(|t| t.source_id == sid)?;
        Some(RumorEvidenceQuote {
            source_id: sid.to_string(),
            label: matched.source_label.clone(),
            platform: matched.platform.clone(),
            url: matched.url.clone(),
            title: matched.title.clone(),
            snippet: snip_opt
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| matched.title.clone()),
            observed_at: matched.observed_at.clone(),
            published_at: matched.published_at.clone(),
            time_basis: matched.time_basis.clone(),
        })
    };

    let (
        rumor_domain,
        auto_state,
        effective_state,
        user_override_state,
        user_override_note,
        transitioned_at,
        before_evidence,
        after_evidence,
    ) = if let Some((dom, auto_s, ov_s, ov_n, bs, bsn, as_, asn, trans_ms)) = rumor_row {
        let auto = RumorState::from_db_str(&auto_s);
        let ov = ov_s.as_deref().map(RumorState::from_db_str);
        let be = find_quote(bs.as_deref(), bsn.as_deref());
        let ae = find_quote(as_.as_deref(), asn.as_deref());
        let resolved_auto = if matches!(auto, RumorState::Confirmed | RumorState::Debunked)
            && (be.is_none() || ae.is_none())
        {
            RumorState::Unverified
        } else {
            auto
        };
        let eff = ov.unwrap_or(resolved_auto);
        (
            dom,
            resolved_auto.as_contract_str().to_string(),
            eff.as_contract_str().to_string(),
            ov.map(|s| s.as_contract_str().to_string()),
            ov_n,
            trans_ms.map(format_utc_iso),
            be,
            ae,
        )
    } else {
        (
            "general".to_string(),
            "none".to_string(),
            "none".to_string(),
            None,
            None,
            None,
            None,
            None,
        )
    };

    let mut excluded_list: Vec<String> = excluded.into_iter().collect();
    excluded_list.sort();

    Ok(Some(TopicProvenancePacket {
        topic_id: topic_id.to_string(),
        headline,
        category,
        updated_at: format_utc_iso(updated_ms),
        primary_and_timeline: TopicProvenancePrimary {
            independent_source_count: reprint_groups.len(),
            total_source_count: timeline.len(),
            reprint_collapsed_count,
            primary_clues,
            reprint_groups,
            timeline,
        },
        verifiable_quotes_and_contrast: TopicProvenanceContrast {
            verifiable_differences,
            multi_perspective_quotes,
        },
        rumor_verification: TopicProvenanceRumorSection {
            rumor_domain,
            auto_state,
            effective_state,
            user_override_state,
            user_override_note,
            transitioned_at,
            before_evidence,
            after_evidence,
        },
        coverage_meta: TopicProvenanceMeta {
            excluded_source_ids: excluded_list,
            generated_at: format_utc_iso(now_ms),
            disclaimer: RUMOR_NEUTRAL_DISCLAIMER.to_string(),
        },
    }))
}

/// Set or clear a user manual rumor state override for a topic.
pub fn set_topic_rumor_override(
    db: &GlassNewsDb,
    topic_id: &str,
    state: Option<&str>,
    note: Option<&str>,
    now_ms: i64,
) -> Result<bool, rusqlite::Error> {
    let exists: i64 = db.conn().query_row(
        "SELECT EXISTS(SELECT 1 FROM topics WHERE id = ?1)",
        [topic_id],
        |r| r.get(0),
    )?;
    if exists == 0 {
        return Ok(false);
    }
    let has_row: i64 = db.conn().query_row(
        "SELECT EXISTS(SELECT 1 FROM topic_rumor_state WHERE topic_id = ?1)",
        [topic_id],
        |r| r.get(0),
    )?;
    if has_row == 0 {
        compute_and_store_topic_provenance_and_rumor(db.conn(), topic_id, now_ms)?;
    }

    match state {
        None | Some("") => {
            db.conn().execute(
                "UPDATE topic_rumor_state
                 SET user_override_state = NULL, user_override_note = NULL,
                     user_override_at_ms = NULL, manual_override = 0, updated_at_ms = ?1
                 WHERE topic_id = ?2",
                params![now_ms, topic_id],
            )?;
        }
        Some(raw) => {
            let db_state = RumorState::from_db_str(raw).as_db_str();
            let clean_note = note.map(str::trim).filter(|s| !s.is_empty());
            db.conn().execute(
                "UPDATE topic_rumor_state
                 SET user_override_state = ?1, user_override_note = ?2,
                     user_override_at_ms = ?3, manual_override = 1, updated_at_ms = ?3
                 WHERE topic_id = ?4",
                params![db_state, clean_note, now_ms, topic_id],
            )?;
        }
    }
    Ok(true)
}

/// List rumor watch room entries (P95 <= 150ms).
pub fn list_rumor_topics(
    db: &GlassNewsDb,
    query: &RumorListQuery,
    now_ms: i64,
) -> Result<RumorListResult, rusqlite::Error> {
    let hours = query.hours.unwrap_or(72).clamp(1, 720);
    let limit = query.limit.unwrap_or(60).clamp(1, 200);
    let since_ms = now_ms - hours * 3_600_000;
    let search_lower = query
        .search
        .as_deref()
        .map(|s| s.trim().to_lowercase())
        .unwrap_or_default();

    let mut stmt = db.conn().prepare(
        "SELECT r.topic_id, r.rumor_domain, r.auto_state, r.user_override_state,
                r.user_override_note, r.user_override_at_ms, r.before_source_id,
                r.before_snippet, r.after_source_id, r.after_snippet,
                r.transitioned_at_ms, r.updated_at_ms,
                t.headline, t.neutral_summary, t.category
         FROM topic_rumor_state r
         JOIN topics t ON t.id = r.topic_id
         WHERE COALESCE(r.user_override_state, r.auto_state) <> 'none'
           AND r.updated_at_ms >= ?1
         ORDER BY r.updated_at_ms DESC, r.topic_id ASC
         LIMIT 400",
    )?;

    let mut counts_by_status: HashMap<String, usize> = [
        ("unverified", 0),
        ("confirmed", 0),
        ("debunked", 0),
        ("disputed", 0),
        ("market_signal", 0),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v))
    .collect();
    let mut counts_by_domain: HashMap<String, usize> = [
        ("tech-ai", 0),
        ("finance-biz", 0),
        ("society", 0),
        ("ent-gossip", 0),
        ("sports", 0),
        ("general", 0),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v))
    .collect();

    let rows: Vec<_> = stmt
        .query_map([since_ms], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, Option<i64>>(5)?,
                r.get::<_, Option<String>>(6)?,
                r.get::<_, Option<String>>(7)?,
                r.get::<_, Option<String>>(8)?,
                r.get::<_, Option<String>>(9)?,
                r.get::<_, Option<i64>>(10)?,
                r.get::<_, i64>(11)?,
                r.get::<_, String>(12)?,
                r.get::<_, String>(13)?,
                r.get::<_, String>(14)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    let mut items = Vec::new();
    let mut stats_stmt = db.conn().prepare(
        "SELECT ts.source_id, s.url, COALESCE(s.source_label, s.platform),
                COALESCE(p.reprint_group_key, ts.source_id), COALESCE(p.is_reprint, 0)
         FROM topic_sources ts
         JOIN sources s ON s.id = ts.source_id
         LEFT JOIN source_provenance p ON p.source_id = ts.source_id
         WHERE ts.topic_id = ?1",
    )?;
    let mut src_stmt = db.conn().prepare(
        "SELECT id, url, platform, COALESCE(source_label, platform), title,
                captured_at_ms, published_at_ms, time_trust
         FROM sources WHERE id = ?1",
    )?;

    for (
        tid, dom, auto_s, ov_s, ov_n, ov_ms, bs, bsn, as_, asn, trans_ms, upd_ms, headline,
        summary, category,
    ) in rows
    {
        let auto = RumorState::from_db_str(&auto_s);
        let ov = ov_s.as_deref().map(RumorState::from_db_str);
        let eff = ov.unwrap_or(auto);
        if eff == RumorState::None {
            continue;
        }
        if !search_lower.is_empty()
            && !headline.to_lowercase().contains(&search_lower)
            && !summary.to_lowercase().contains(&search_lower)
        {
            continue;
        }
        let eff_str = eff.as_contract_str().to_string();
        *counts_by_status.entry(eff_str.clone()).or_insert(0) += 1;
        *counts_by_domain.entry(dom.clone()).or_insert(0) += 1;

        if let Some(ref want_dom) = query.domain {
            if want_dom != "all" && want_dom != &dom {
                continue;
            }
        }
        if let Some(ref want_st) = query.status {
            if want_st != "all" && want_st != &eff_str {
                continue;
            }
        }

        let srows: Vec<(String, String, String, String, i64)> = stats_stmt
            .query_map([&tid], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        let groups: HashSet<&str> = srows.iter().map(|s| s.3.as_str()).collect();
        let reprint_collapsed = srows.iter().filter(|s| s.4 == 1).count();
        let top_url = srows.first().map(|s| s.1.clone());
        let top_source_label = srows.first().map(|s| s.2.clone());

        let mut load_ev = |sid_opt: Option<&str>, snip_opt: Option<&str>| -> Option<RumorEvidenceQuote> {
            let sid = sid_opt?;
            src_stmt
                .query_row([sid], |r| {
                    let cap: i64 = r.get(5)?;
                    let pub_ms: Option<i64> = r.get(6)?;
                    let trust: String = r.get(7)?;
                    let title: String = r.get(4)?;
                    let trusted = trust == "source_published" || trust == "source_updated";
                    Ok(RumorEvidenceQuote {
                        source_id: r.get(0)?,
                        url: r.get(1)?,
                        platform: r.get(2)?,
                        label: r.get(3)?,
                        snippet: snip_opt
                            .map(ToOwned::to_owned)
                            .unwrap_or_else(|| title.clone()),
                        title,
                        observed_at: format_utc_iso(cap),
                        published_at: if trusted {
                            pub_ms.map(format_utc_iso)
                        } else {
                            None
                        },
                        time_basis: trust_to_basis(&trust),
                    })
                })
                .optional()
                .ok()
                .flatten()
        };
        let before_evidence = load_ev(bs.as_deref(), bsn.as_deref());
        let after_evidence = load_ev(as_.as_deref(), asn.as_deref());

        items.push(TopicRumorItem {
            topic_id: tid,
            headline,
            summary,
            category,
            rumor_domain: dom,
            auto_state: auto.as_contract_str().to_string(),
            effective_state: eff_str,
            user_override_state: ov.map(|s| s.as_contract_str().to_string()),
            user_override_note: ov_n,
            user_override_at: ov_ms.map(format_utc_iso),
            independent_source_count: groups.len(),
            total_source_count: srows.len(),
            reprint_collapsed_count: reprint_collapsed,
            before_evidence,
            after_evidence,
            transitioned_at: trans_ms.map(format_utc_iso),
            updated_at: format_utc_iso(upd_ms),
            top_url,
            top_source_label,
        });
    }

    let total = items.len();
    items.truncate(limit);
    Ok(RumorListResult {
        generated_at: format_utc_iso(now_ms),
        disclaimer: RUMOR_NEUTRAL_DISCLAIMER.to_string(),
        total,
        counts_by_status,
        counts_by_domain,
        items,
    })
}

/// Toggle exclusion of one source from a topic's evidence chain.
pub fn set_evidence_exclusion(
    db: &GlassNewsDb,
    topic_id: &str,
    source_id: &str,
    excluded: bool,
) -> Result<(), rusqlite::Error> {
    if excluded {
        db.conn().execute(
            "INSERT OR IGNORE INTO evidence_exclusions (topic_id, source_id) VALUES (?1, ?2)",
            params![topic_id, source_id],
        )?;
    } else {
        db.conn().execute(
            "DELETE FROM evidence_exclusions WHERE topic_id = ?1 AND source_id = ?2",
            params![topic_id, source_id],
        )?;
    }
    Ok(())
}

/// Record observation run + per-source observations & report revisions after a sync.
pub fn record_sync_observations_and_revisions(
    conn: &rusqlite::Connection,
    board: &str,
    tier: &str,
    ok: bool,
    now_ms: i64,
) -> Result<usize, rusqlite::Error> {
    let status = if ok { "completed" } else { "failed" };
    conn.execute(
        "INSERT OR REPLACE INTO observation_runs (board, observed_at_ms, status, tier)
         VALUES (?1, ?2, ?3, ?4)",
        params![board, now_ms, status, tier],
    )?;
    if !ok {
        return Ok(0);
    }

    let mut stmt = conn.prepare(
        "SELECT ts.topic_id, s.id, s.title, s.excerpt, s.url, s.time_trust, s.published_at_ms,
                s.rank_current, s.rank_prev
         FROM sources s
         JOIN topic_sources ts ON ts.source_id = s.id
         WHERE s.platform = ?1",
    )?;
    #[allow(clippy::type_complexity)]
    let rows: Vec<(String, String, String, String, String, String, Option<i64>, Option<i64>, Option<i64>)> = stmt
        .query_map([board], |r| {
            Ok((
                r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?,
                r.get(7)?, r.get(8)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    let mut written = 0usize;
    for (tid, sid, title, excerpt, url, trust, pub_ms, rank, prev_rank) in rows {
        let rank_delta = match (prev_rank, rank) {
            (Some(p), Some(c)) if p > c => Some(p - c),
            _ => None,
        };
        let kind = if rank_delta.is_some_and(|d| d >= 5) {
            "surge"
        } else {
            "discovered"
        };
        conn.execute(
            "INSERT OR IGNORE INTO topic_observations (
               topic_id, source_id, board, tier, observed_at_ms, kind, title, prior_title,
               excerpt, time_trust, url, published_at_ms, rank, rank_delta, eligible
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8, ?9, ?10, ?11, ?12, ?13, 1)",
            params![tid, sid, board, tier, now_ms, kind, title, excerpt, trust, url, pub_ms, rank, rank_delta],
        )?;

        let content_key = format!(
            "{}|{}|{}",
            normalize_report_text(&title),
            normalize_report_text(&excerpt),
            pub_ms.unwrap_or(0)
        );
        let last_key: Option<String> = conn
            .query_row(
                "SELECT content_key FROM report_revisions
                 WHERE topic_id = ?1 AND source_id = ?2
                 ORDER BY id DESC LIMIT 1",
                params![tid, sid],
                |r| r.get(0),
            )
            .optional()?;
        if last_key.as_deref() != Some(content_key.as_str()) {
            conn.execute(
                "INSERT INTO report_revisions (
                   topic_id, source_id, board, observed_seq, observed_at_ms, title, excerpt,
                   url, time_trust, published_at_ms, content_key, recorded_at_ms
                 ) VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?4)",
                params![tid, sid, board, now_ms, title, excerpt, url, trust, pub_ms, content_key],
            )?;
            conn.execute(
                "INSERT INTO report_revision_stats (topic_id, revision_count, last_revision_at_ms)
                 VALUES (?1, 1, ?2)
                 ON CONFLICT(topic_id) DO UPDATE SET
                   revision_count = revision_count + 1,
                   last_revision_at_ms = excluded.last_revision_at_ms",
                params![tid, now_ms],
            )?;
            written += 1;
        }
    }
    Ok(written)
}

/// Deterministic incremental recluster of recent topics using `CandidateIndex` +
/// curation override replay + provenance/rumor refresh.
pub fn recluster_recent_topics(
    db: &mut GlassNewsDb,
    window_hours: i64,
    now_ms: i64,
) -> Result<ReclusterReport, gn_db::DbError> {
    let window_hours = window_hours.clamp(6, 168);
    let since_ms = now_ms - window_hours * 3_600_000;

    db.with_immediate_transaction(|tx| {
        let topics_before: i64 = tx.query_row(
            "SELECT COUNT(*) FROM topics WHERE updated_at_ms >= ?1",
            [since_ms],
            |r| r.get(0),
        )?;

        let mut stmt = tx.prepare(
            "SELECT s.id, s.title, s.excerpt, s.url, s.platform, s.source_label,
                    s.category, s.captured_at_ms, s.published_at_ms, s.engagement_score,
                    s.is_ai_related, s.ai_tags_json, ts.topic_id
             FROM sources s
             LEFT JOIN topic_sources ts ON ts.source_id = s.id
             WHERE s.captured_at_ms >= ?1
             ORDER BY s.captured_at_ms ASC, s.id ASC",
        )?;
        let rows: Vec<_> = stmt
            .query_map([since_ms], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, i64>(7)?,
                    r.get::<_, Option<i64>>(8)?,
                    r.get::<_, f64>(9)?,
                    r.get::<_, i64>(10)?,
                    r.get::<_, String>(11)?,
                    r.get::<_, Option<String>>(12)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);

        let scanned_sources = rows.len();
        let mut index = CandidateIndex::new(Vec::new(), window_hours);
        let mut merged_sources = 0usize;
        let mut touched_topics = HashSet::new();

        for (
            sid, title, excerpt, url, platform, slabel, category, cap_ms, pub_ms, _eng, is_ai,
            ai_tags_json, old_tid,
        ) in rows
        {
            let src = ClusterMatchSource {
                title: title.clone(),
                excerpt: excerpt.clone(),
                url: Some(url.clone()),
                published_at_ms: Some(pub_ms.unwrap_or(cap_ms)),
                publisher: Some(slabel.unwrap_or_else(|| platform.clone())),
            };

            let target_tid = if let Some((matched_tid, _score)) =
                index.match_source(&src, DEFAULT_SIMILARITY_THRESHOLD)
            {
                index.append_source(&matched_tid, src);
                if old_tid.as_deref() != Some(matched_tid.as_str()) {
                    merged_sources += 1;
                }
                matched_tid
            } else {
                let tid = old_tid
                    .clone()
                    .unwrap_or_else(|| format!("topic-{}", &Uuid::new_v4().to_string()[..12]));
                tx.execute(
                    "INSERT OR IGNORE INTO topics (
                       id, headline, neutral_summary, domain_theme, category, tags_json,
                       culture_tags_json, is_ai_related, ai_tags_json, heat_index,
                       temperature_gap_score, temperature_gap_label, sparkline_json,
                       has_debate, has_swarm, created_at_ms, updated_at_ms
                     ) VALUES (?1, ?2, ?3, NULL, ?4, '[]', '[]', ?5, ?6, 20, 0, '', '[20]', 0, 0, ?7, ?7)",
                    params![tid, title, excerpt, category, is_ai, ai_tags_json, cap_ms],
                )?;
                index.upsert(ClusterMatchCandidate {
                    id: tid.clone(),
                    headline: title,
                    neutral_summary: excerpt,
                    updated_at_ms: Some(pub_ms.unwrap_or(cap_ms)),
                    source_urls: vec![url],
                    representatives: vec![src],
                });
                tid
            };

            if old_tid.as_deref() != Some(target_tid.as_str()) {
                tx.execute("DELETE FROM topic_sources WHERE source_id = ?1", [&sid])?;
                tx.execute(
                    "INSERT OR IGNORE INTO topic_sources (topic_id, source_id, added_at_ms) VALUES (?1, ?2, ?3)",
                    params![target_tid, sid, now_ms],
                )?;
            }
            touched_topics.insert(target_tid);
        }

        // Remove orphaned empty topics in window
        tx.execute(
            "DELETE FROM topics WHERE updated_at_ms >= ?1 AND NOT EXISTS (SELECT 1 FROM topic_sources ts WHERE ts.topic_id = topics.id)",
            [since_ms],
        )?;

        let curation_overrides_replayed = apply_active_curation_overrides(tx, now_ms)?;

        let mut provenance_refreshed = 0usize;
        for tid in &touched_topics {
            if compute_and_store_topic_provenance_and_rumor(tx, tid, now_ms)?.is_some() {
                provenance_refreshed += 1;
            }
        }

        let topics_after: i64 = tx.query_row(
            "SELECT COUNT(*) FROM topics WHERE updated_at_ms >= ?1",
            [since_ms],
            |r| r.get(0),
        )?;

        Ok(ReclusterReport {
            scanned_sources,
            topics_before: usize::try_from(topics_before.max(0)).unwrap_or(0),
            topics_after: usize::try_from(topics_after.max(0)).unwrap_or(0),
            merged_sources,
            curation_overrides_replayed,
            provenance_refreshed,
        })
    })
}
