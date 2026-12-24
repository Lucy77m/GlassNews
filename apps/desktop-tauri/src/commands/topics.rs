#![forbid(unsafe_code)]
//! Topics, FTS5 search, and read-state commands.

use std::collections::HashSet;
use std::time::Instant;

use gn_db::repo::read_items::{get_read_ids as db_get_read_ids, mark_read as db_mark_read, unmark_read};
use gn_db::repo::search::{count_search_docs, search_library_detailed};
use gn_db::repo::sources::list_sources_for_topic;
use gn_db::repo::topics::{get_topic, list_topics_paged, TopicRecord};
use gn_ingest::sources::helpers::now_unix_ms;

use crate::commands::sources::source_detail_to_dto;
use crate::dto::{
    PlatformStanceDto, SearchLibraryHitDto, SearchLibraryQueryDto, SearchLibraryResultDto,
    SourceItemDto, StanceQuoteDto, TopicClusterDto, TopicDetailDto, TopicsQueryDto,
};
use crate::state::{format_iso_utc, non_neg_u32, saturating_u32, AppState};

fn build_stances(sources: &[SourceItemDto], region_filter: &str) -> Vec<PlatformStanceDto> {
    let matching: Vec<&SourceItemDto> = sources
        .iter()
        .filter(|src| {
            if region_filter == "cn" {
                src.region == "cn"
            } else {
                src.region != "cn"
            }
        })
        .collect();
    if matching.is_empty() {
        return Vec::new();
    }
    let total = matching.len() as f64;
    let mut seen_platforms = HashSet::new();
    let mut out = Vec::new();
    for src in matching {
        if !seen_platforms.insert(src.platform.clone()) {
            continue;
        }
        let summary = if src.excerpt.is_empty() {
            src.title.clone()
        } else {
            src.excerpt.chars().take(120).collect()
        };
        out.push(PlatformStanceDto {
            source_label: src.source_label.clone(),
            platform: src.platform.clone(),
            region: src.region.clone(),
            sentiment_score: 0.0,
            heat_share: (1.0 / total).clamp(0.0, 1.0),
            stance_summary: summary,
            representative_quotes: vec![StanceQuoteDto {
                text: src.title.clone(),
                source_id: src.id.clone(),
                url: src.url.clone(),
            }],
        });
    }
    out
}

fn hydrate_topic_cluster(
    db: &gn_db::GlassNewsDb,
    topic: TopicRecord,
) -> Result<TopicClusterDto, String> {
    let raw_sources = list_sources_for_topic(db.conn(), &topic.id)
        .map_err(|err| format!("{}: {err}", err.code()))?;
    let sources: Vec<SourceItemDto> = raw_sources.into_iter().map(source_detail_to_dto).collect();

    let mut ai_tags = Vec::new();
    let mut culture_tags = Vec::new();
    let mut platforms = HashSet::new();
    for src in &sources {
        platforms.insert(src.platform.as_str());
        for tag in &src.ai_tags {
            if !ai_tags.contains(tag) {
                ai_tags.push(tag.clone());
            }
        }
        for tag in &src.culture_tags {
            if !culture_tags.contains(tag) {
                culture_tags.push(tag.clone());
            }
        }
    }

    let mut tags = vec![topic.category.clone()];
    for tag in &ai_tags {
        if !tags.contains(tag) {
            tags.push(tag.clone());
        }
    }

    let cn_stances = build_stances(&sources, "cn");
    let en_stances = build_stances(&sources, "global");
    let heat = topic.heat_index.clamp(0.0, 100.0);

    Ok(TopicClusterDto {
        id: topic.id,
        headline: topic.headline,
        neutral_summary: topic.neutral_summary,
        category: Some(topic.category),
        is_ai_related: topic.is_ai_related,
        ai_tags,
        culture_tags,
        tags,
        heat_index: heat,
        temperature_gap_score: 0.0,
        temperature_gap_label: "国内焦点".to_string(),
        sparkline_24h: vec![heat],
        cn_stances,
        en_stances,
        platform_count: saturating_u32(platforms.len()),
        sources,
        has_debate: false,
        has_swarm: false,
        updated_at: format_iso_utc(topic.updated_at_ms),
    })
}

/// List grouped topics ordered by heat index with pagination.
#[tauri::command]
pub fn get_topics(
    state: tauri::State<'_, AppState>,
    query: Option<TopicsQueryDto>,
) -> Result<Vec<TopicClusterDto>, String> {
    let q = query.unwrap_or_default();
    let offset = q.offset.unwrap_or(0) as usize;
    let limit = q.limit.unwrap_or(200).clamp(1, 1000) as usize;
    let db = state.db_lock();
    let topics = list_topics_paged(db.conn(), q.category.as_deref(), offset, limit)
        .map_err(|err| format!("{}: {err}", err.code()))?;
    let mut out = Vec::with_capacity(topics.len());
    for topic in topics {
        let cluster = hydrate_topic_cluster(&db, topic)?;
        if !cluster.sources.is_empty() {
            out.push(cluster);
        }
    }
    Ok(out)
}

/// Fetch one topic cluster and its attached sources by topic ID.
#[tauri::command]
pub fn get_topic_detail(
    state: tauri::State<'_, AppState>,
    topic_id: String,
) -> Result<Option<TopicDetailDto>, String> {
    let db = state.db_lock();
    let Some(topic) = get_topic(db.conn(), topic_id.trim())
        .map_err(|err| format!("{}: {err}", err.code()))?
    else {
        return Ok(None);
    };
    let cluster = hydrate_topic_cluster(&db, topic)?;
    Ok(Some(TopicDetailDto { cluster }))
}

fn scope_to_kind(scope: Option<&str>) -> Option<&'static str> {
    match scope.map(str::trim) {
        Some("topics") => Some("topic"),
        Some("sources") => Some("source"),
        Some("articles") => Some("article"),
        Some("saved") => Some("saved"),
        Some("highlights") => Some("highlight"),
        Some("github") => Some("github"),
        Some("debates") => Some("debate"),
        _ => None,
    }
}

fn time_range_to_since_ms(range: Option<&str>, now_ms: i64) -> Option<i64> {
    let hours: i64 = match range.map(str::trim) {
        Some("24h") => 24,
        Some("7d") => 24 * 7,
        Some("30d") => 24 * 30,
        _ => return None,
    };
    Some(now_ms.saturating_sub(hours * 3_600_000))
}

/// Local SQLite FTS5 / escaped-LIKE library search backing `Ctrl+K`.
#[tauri::command]
pub fn search_library(
    state: tauri::State<'_, AppState>,
    query: SearchLibraryQueryDto,
) -> Result<SearchLibraryResultDto, String> {
    let started = Instant::now();
    let now_ms = now_unix_ms();
    let limit = query.limit.unwrap_or(30).clamp(1, 200) as usize;
    let kind_filter = scope_to_kind(query.scope.as_deref());
    let since_ms = time_range_to_since_ms(query.time_range.as_deref(), now_ms);

    let db = state.db_lock();
    let total_indexed = count_search_docs(db.conn())
        .map_err(|err| format!("{}: {err}", err.code()))?;
    let (hits, mode) = search_library_detailed(
        db.conn(),
        &query.query,
        kind_filter,
        query.platform.as_deref(),
        since_ms,
        limit,
    )
    .map_err(|err| format!("{}: {err}", err.code()))?;

    let took_ms = started.elapsed().as_secs_f64() * 1000.0;
    let dto_hits = hits
        .into_iter()
        .enumerate()
        .map(|(index, h)| {
            let snippet = if h.body.is_empty() {
                h.title.clone()
            } else {
                h.body.chars().take(180).collect()
            };
            SearchLibraryHitDto {
                doc_id: h.doc_id,
                kind: h.kind,
                entity_id: h.entity_id,
                title: h.title,
                snippet,
                platform: h.platform,
                source_label: h.source_label,
                url: h.url,
                published_at: h.published_at_ms.map(format_iso_utc),
                updated_at: format_iso_utc(h.updated_at_ms),
                score: 1.0 / ((index + 1) as f64),
            }
        })
        .collect();

    Ok(SearchLibraryResultDto {
        query: query.query,
        mode: mode.to_string(),
        hits: dto_hits,
        total_indexed: non_neg_u32(total_indexed).unwrap_or(0),
        took_ms,
    })
}

/// Mark item keys as read (idempotent) and return the persisted keys.
#[tauri::command]
pub fn mark_read(
    state: tauri::State<'_, AppState>,
    keys: Vec<String>,
    kind: Option<String>,
) -> Result<Vec<String>, String> {
    let resolved_kind = match kind.as_deref() {
        Some("topic" | "source" | "article") => kind.as_deref().unwrap_or("article"),
        _ => "article",
    };
    let now_ms = now_unix_ms();
    let mut db = state.db_lock();
    db.with_immediate_transaction(|tx| {
        for key in &keys {
            let trimmed = key.trim();
            if !trimmed.is_empty() {
                db_mark_read(tx, trimmed, resolved_kind, now_ms)?;
            }
        }
        Ok(())
    })
    .map_err(|err| format!("{}: {err}", err.code()))?;
    Ok(keys)
}

/// Unmark item keys from read state.
#[tauri::command]
pub fn mark_unread(
    state: tauri::State<'_, AppState>,
    keys: Vec<String>,
) -> Result<Vec<String>, String> {
    let mut db = state.db_lock();
    db.with_immediate_transaction(|tx| {
        for key in &keys {
            let trimmed = key.trim();
            if !trimmed.is_empty() {
                let _ = unmark_read(tx, trimmed)?;
            }
        }
        Ok(())
    })
    .map_err(|err| format!("{}: {err}", err.code()))?;
    Ok(keys)
}

/// List all read item keys, optionally filtered by `kind`.
#[tauri::command]
pub fn get_read_ids(
    state: tauri::State<'_, AppState>,
    kind: Option<String>,
) -> Result<Vec<String>, String> {
    let db = state.db_lock();
    db_get_read_ids(db.conn(), kind.as_deref())
        .map_err(|err| format!("{}: {err}", err.code()))
}
