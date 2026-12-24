#![forbid(unsafe_code)]
//! Source ingestion, adapter status, and channel listing/preview commands.

use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use gn_db::repo::search::{count_search_docs, upsert_search_doc, SearchDoc};
use gn_db::repo::sources::{
    count_sources, count_sources_for_channel, list_source_adapter_states, list_sources_filtered,
    replace_current_board, upsert_source, upsert_source_adapter_state, NewSource,
    SourceAdapterStateRow, SourceDetailRecord,
};
use gn_db::repo::topics::{link_topic_source, list_topics, upsert_topic};
use gn_domain::TimeTrust;
use gn_ingest::sources::helpers::now_unix_ms;
use gn_ingest::{
    default_cn_targets, default_global_targets, fetch_one_target, group_items_m1,
    probe_targets_244, resolve_sync_targets, AdapterFetchReport, DynamicSourceTarget,
    NormalizedFeedItem,
};
use gn_intel::{recluster_recent_topics, record_sync_observations_and_revisions};
use gn_net::{FetchLimits, RouteMode, DEFAULT_MAX_BYTES, MAX_REDIRECTS};
use tauri_specta::Event;
use tokio::sync::Semaphore;

use crate::dto::{
    AdapterSyncResultDto, ChannelItemsQueryDto, ChannelPreviewDto, ChannelPreviewsQueryDto,
    ChannelPreviewsResultDto, SourceAdapterStatusDto, SourceItemDto, SyncAllOptionsDto,
    SyncAllResultDto, SyncStatusOverviewDto,
};
use crate::events::SyncProgressEvent;
use crate::state::{format_iso_utc, non_neg_u32, saturating_u32, AppState};

/// Convert a DB `SourceDetailRecord` into the frontend `SourceItemDto`, strictly
/// preserving R17 time provenance (`observed_only`/`unknown` => empty `publishedAt`).
#[must_use]
pub fn source_detail_to_dto(row: SourceDetailRecord) -> SourceItemDto {
    let time_basis = match row.time_trust {
        TimeTrust::SourcePublished => "source-published",
        TimeTrust::SourceUpdated => "source-updated",
        TimeTrust::ObservedOnly | TimeTrust::Unknown => "unknown",
    }
    .to_string();

    let published_at = match (row.time_trust, row.published_at_ms) {
        (TimeTrust::SourcePublished | TimeTrust::SourceUpdated, Some(ms)) => format_iso_utc(ms),
        _ => String::new(),
    };

    let ai_tags: Vec<String> = serde_json::from_str(&row.ai_tags_json).unwrap_or_default();
    let culture_tags: Vec<String> = serde_json::from_str(&row.culture_tags_json).unwrap_or_default();

    let region = match row.region.as_str() {
        "cn" => "cn",
        "en" => "en",
        _ => "global",
    }
    .to_string();

    SourceItemDto {
        id: row.id,
        platform: row.platform,
        source_label: row.source_label,
        region,
        title: row.title,
        excerpt: row.excerpt,
        url: row.url,
        author_handle: row.author_handle,
        published_at,
        time_basis,
        captured_at: Some(format_iso_utc(row.captured_at_ms)),
        engagement_score: row.engagement_score,
        sentiment: row.sentiment,
        category: Some(row.category),
        is_ai_related: row.is_ai_related,
        ai_tags,
        culture_tags,
        source_rank: row.rank_current.and_then(non_neg_u32),
        best_rank: row.rank_best.and_then(non_neg_u32),
        prev_rank: row.rank_prev.and_then(non_neg_u32),
        network_tier: Some(row.network_tier),
        article_cached: row.article_cached,
        external_item_id: row.external_item_id,
    }
}

fn persist_reports(
    state: &AppState,
    reports: &[AdapterFetchReport],
    now_ms: i64,
) -> Result<(Vec<AdapterSyncResultDto>, u32, u32), String> {
    let mut db = state.db_lock();
    let batch_id = format!("sync-{now_ms}");
    let mut adapter_results = Vec::with_capacity(reports.len());
    let mut all_items: Vec<NormalizedFeedItem> = Vec::new();
    let mut id_remap: HashMap<String, String> = HashMap::new();
    let mut total_imported: u32 = 0;

    let topics_count = db
        .with_immediate_transaction(|tx| {
            for report in reports {
                let tier = report
                    .items
                    .first()
                    .map_or_else(|| "cn-direct".to_string(), |i| i.network_tier.clone());
                let state_row = SourceAdapterStateRow {
                    adapter_id: report.source_id.clone(),
                    enabled: true,
                    network_tier: tier,
                    last_synced_at_ms: Some(now_ms),
                    last_success_at_ms: report.ok.then_some(now_ms),
                    last_error: report.error_message.clone(),
                    consecutive_failures: i64::from(!report.ok),
                    item_count: i64::try_from(report.item_count).unwrap_or(0),
                    last_latency_ms: i64::try_from(report.latency_ms).ok(),
                    last_http_status: report.http_status.map(i64::from),
                    error_kind: report.error_kind.clone(),
                };
                upsert_source_adapter_state(tx, &state_row)?;

                let mut board_ids = Vec::with_capacity(report.items.len());
                let mut imported: u32 = 0;
                if report.ok {
                    for item in &report.items {
                        let ai_tags_json = serde_json::to_string(&item.ai_tags)
                            .unwrap_or_else(|_| "[]".to_string());
                        let mut new_src = NewSource::new(
                            &item.id,
                            &item.url,
                            &item.platform,
                            &item.region,
                            &item.title,
                            item.trusted_timestamp(),
                            item.captured_at_ms,
                            &item.content_hash,
                            &item.raw_payload_json,
                        );
                        new_src.excerpt = item.excerpt.clone();
                        new_src.author_handle = item.author_handle.clone();
                        new_src.rank_current = item.rank_current;
                        new_src.rank_best = item.rank_current;
                        new_src.engagement_score = item.engagement_score;
                        new_src.external_item_id = item.external_id.clone();
                        new_src.category = item.category.as_str().to_string();
                        new_src.source_label = Some(item.source_label.clone());
                        new_src.network_tier = item.network_tier.clone();
                        new_src.is_ai_related = item.is_ai_related;
                        new_src.ai_tags_json = ai_tags_json;

                        let canonical_id = upsert_source(tx, &new_src)?;
                        id_remap.insert(item.id.clone(), canonical_id.clone());
                        board_ids.push(canonical_id.clone());
                        imported = imported.saturating_add(1);

                        let mut tags =
                            vec![item.category.as_str().to_string(), item.platform.clone()];
                        tags.extend(item.ai_tags.iter().cloned());
                        let doc = SearchDoc {
                            doc_id: format!("source:{canonical_id}"),
                            kind: "source".to_string(),
                            entity_id: canonical_id.clone(),
                            title: item.title.clone(),
                            body: item.excerpt.clone(),
                            tags: tags.join(" "),
                            translation_text: String::new(),
                            platform: Some(item.platform.clone()),
                            source_label: Some(item.source_label.clone()),
                            url: Some(item.url.clone()),
                            published_at_ms: item.published_at_ms,
                            updated_at_ms: now_ms,
                        };
                        upsert_search_doc(tx, &doc)?;

                        let mut canonical_item = item.clone();
                        canonical_item.id = canonical_id;
                        all_items.push(canonical_item);
                    }
                    replace_current_board(tx, &report.source_id, &batch_id, &board_ids)?;
                }

                total_imported = total_imported.saturating_add(imported);
                adapter_results.push(AdapterSyncResultDto {
                    adapter_id: report.source_id.clone(),
                    ok: report.ok,
                    imported,
                    updated: 0,
                    item_count: saturating_u32(report.item_count),
                    duration_ms: u32::try_from(report.latency_ms).unwrap_or(u32::MAX),
                    http_status: report.http_status.map(u32::from),
                    error_kind: report.error_kind.clone(),
                    error: report.error_message.clone(),
                    route_used: Some("direct".to_string()),
                    blocked_domain_count: Some(u32::from(report.domain_drift)),
                });
            }

            let grouped = group_items_m1(&all_items, now_ms);
            for topic in &grouped {
                upsert_topic(
                    tx,
                    &topic.id,
                    &topic.headline,
                    &topic.neutral_summary,
                    topic.category.as_str(),
                    topic.heat_index,
                    topic.is_ai_related,
                    now_ms,
                )?;
                let mut topic_tags = vec![topic.category.as_str().to_string()];
                if topic.is_ai_related {
                    topic_tags.push("ai".to_string());
                }
                let topic_doc = SearchDoc {
                    doc_id: format!("topic:{}", topic.id),
                    kind: "topic".to_string(),
                    entity_id: topic.id.clone(),
                    title: topic.headline.clone(),
                    body: topic.neutral_summary.clone(),
                    tags: topic_tags.join(" "),
                    translation_text: String::new(),
                    platform: None,
                    source_label: None,
                    url: None,
                    published_at_ms: None,
                    updated_at_ms: now_ms,
                };
                upsert_search_doc(tx, &topic_doc)?;

                for source_id in &topic.source_ids {
                    let real_id = id_remap.get(source_id).unwrap_or(source_id);
                    link_topic_source(tx, &topic.id, real_id, now_ms)?;
                }
            }
            for report in reports {
                let tier = report
                    .items
                    .first()
                    .map_or("cn-direct", |i| i.network_tier.as_str());
                let _ = record_sync_observations_and_revisions(
                    tx,
                    &report.source_id,
                    tier,
                    report.ok,
                    now_ms,
                );
            }
            Ok(saturating_u32(grouped.len()))
        })
        .map_err(|err| format!("{}: {err}", err.code()))?;

    let final_topics_count = match recluster_recent_topics(&mut db, 72, now_ms) {
        Ok(rep) if rep.topics_after > 0 => saturating_u32(rep.topics_after),
        _ => topics_count,
    };

    state.last_synced_at_ms.store(now_ms, Ordering::Relaxed);
    Ok((adapter_results, total_imported, final_topics_count))
}

/// Sync all enabled sources (27 `cn-direct` default or 56 `global` default + optional packs),
/// emitting typed `SyncProgressEvent` updates and running `gn-intel` clustering & provenance.
#[tauri::command]
pub async fn sync_backend_all(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    options: Option<SyncAllOptionsDto>,
) -> Result<SyncAllResultDto, String> {
    let _guard = state.sync_lock.lock().await;
    state.syncing.store(true, Ordering::Relaxed);

    let opts = options.unwrap_or_default();
    let network_mode = opts
        .network_mode
        .as_deref()
        .filter(|mode| *mode == "global")
        .unwrap_or("cn-direct")
        .to_string();

    let enabled_ids = opts.enabled_adapter_ids.filter(|ids| !ids.is_empty());
    let enabled_packs = opts.enabled_pack_ids.unwrap_or_default();
    let disabled_pack_sources = opts.disabled_pack_sources.unwrap_or_default();

    let targets: Vec<DynamicSourceTarget> = resolve_sync_targets(
        &network_mode,
        enabled_ids.as_deref(),
        &enabled_packs,
        &disabled_pack_sources,
    );

    let total = saturating_u32(targets.len());
    let _ = SyncProgressEvent {
        phase: "start".to_string(),
        completed: 0,
        total,
        source_id: None,
        ok: None,
        item_count: None,
    }
    .emit(&app);

    let route_overrides = Arc::new(state.routes_lock().clone());
    let default_route = if network_mode == "global" {
        RouteMode::Auto
    } else {
        RouteMode::Direct
    };
    let concurrency = opts.concurrency.unwrap_or(6).clamp(1, 12) as usize;
    let limits = FetchLimits::new(
        DEFAULT_MAX_BYTES,
        MAX_REDIRECTS,
        Duration::from_secs(15),
    );
    let semaphore = Arc::new(Semaphore::new(concurrency));
    let completed_counter = Arc::new(std::sync::atomic::AtomicU32::new(0));
    let mut handles = Vec::with_capacity(targets.len());

    for (index, target) in targets.into_iter().enumerate() {
        let sem = Arc::clone(&semaphore);
        let client = Arc::clone(&state.net);
        let app_clone = app.clone();
        let counter = Arc::clone(&completed_counter);
        let routes = Arc::clone(&route_overrides);
        let limits_copy = limits;
        handles.push(tokio::spawn(async move {
            let _permit = sem.acquire_owned().await;
            let mode = routes.get(&target.id).copied().unwrap_or(default_route);
            let report = fetch_one_target(&target, &client, &limits_copy, mode).await;
            let done = counter.fetch_add(1, Ordering::Relaxed).saturating_add(1);
            let _ = SyncProgressEvent {
                phase: "progress".to_string(),
                completed: done,
                total,
                source_id: Some(report.source_id.clone()),
                ok: Some(report.ok),
                item_count: Some(saturating_u32(report.item_count)),
            }
            .emit(&app_clone);
            (index, report)
        }));
    }

    let mut indexed = Vec::with_capacity(handles.len());
    for handle in handles {
        if let Ok(pair) = handle.await {
            indexed.push(pair);
        }
    }
    indexed.sort_by_key(|(idx, _)| *idx);
    let reports: Vec<AdapterFetchReport> = indexed.into_iter().map(|(_, r)| r).collect();

    let now_ms = now_unix_ms();
    let persist_res = persist_reports(&state, &reports, now_ms);
    state.syncing.store(false, Ordering::Relaxed);

    let (adapter_results, total_imported, clusters) = persist_res?;
    let any_ok = adapter_results.iter().any(|row| row.ok);
    let _ = SyncProgressEvent {
        phase: "complete".to_string(),
        completed: total,
        total,
        source_id: None,
        ok: Some(any_ok),
        item_count: Some(total_imported),
    }
    .emit(&app);

    Ok(SyncAllResultDto {
        ok: any_ok,
        network_mode,
        synced_at: format_iso_utc(now_ms),
        adapter_results,
        total_imported,
        clusters,
        error: if any_ok {
            None
        } else {
            Some("all enabled sources failed to fetch".to_string())
        },
    })
}

/// Sync a single registered source (native adapter, RSS preset, or pack feed) by ID.
#[tauri::command]
pub async fn sync_single_source(
    state: tauri::State<'_, AppState>,
    adapter_id: String,
) -> Result<AdapterSyncResultDto, String> {
    let trimmed = adapter_id.trim().to_string();
    let Some(target) = probe_targets_244()
        .into_iter()
        .find(|t| t.id == trimmed || t.directory_id.as_deref() == Some(trimmed.as_str()))
    else {
        return Ok(AdapterSyncResultDto {
            adapter_id,
            ok: false,
            imported: 0,
            updated: 0,
            item_count: 0,
            duration_ms: 0,
            http_status: None,
            error_kind: Some("unknown_source".to_string()),
            error: Some(format!("未找到信源：{trimmed}")),
            route_used: None,
            blocked_domain_count: None,
        });
    };

    let _guard = state.sync_lock.lock().await;
    state.syncing.store(true, Ordering::Relaxed);
    let default_route = if target.network_tier == "global" {
        RouteMode::Auto
    } else {
        RouteMode::Direct
    };
    let mode = state
        .routes_lock()
        .get(&target.id)
        .copied()
        .unwrap_or(default_route);
    let limits = FetchLimits::new(DEFAULT_MAX_BYTES, MAX_REDIRECTS, Duration::from_secs(15));
    let report = fetch_one_target(&target, &state.net, &limits, mode).await;
    let now_ms = now_unix_ms();
    let res = persist_reports(&state, &[report], now_ms);
    state.syncing.store(false, Ordering::Relaxed);
    let (mut results, _, _) = res?;
    results
        .pop()
        .ok_or_else(|| "single source sync produced no report".to_string())
}

/// Return current backend sync state and database row counts.
#[tauri::command]
pub fn get_sync_status(state: tauri::State<'_, AppState>) -> Result<SyncStatusOverviewDto, String> {
    let db = state.db_lock();
    let total_sources = count_sources(db.conn())
        .map_err(|err| format!("{}: {err}", err.code()))?;
    let total_topics = list_topics(db.conn(), None, 5000)
        .map_err(|err| format!("{}: {err}", err.code()))?
        .len();
    let indexed_docs = count_search_docs(db.conn())
        .map_err(|err| format!("{}: {err}", err.code()))?;

    let last_synced_from_db = list_source_adapter_states(db.conn())
        .unwrap_or_default()
        .into_iter()
        .filter_map(|row| row.last_success_at_ms.or(row.last_synced_at_ms))
        .max();
    let last_synced_at = state
        .last_synced_at_iso()
        .or_else(|| last_synced_from_db.map(format_iso_utc));

    Ok(SyncStatusOverviewDto {
        syncing: state.syncing.load(Ordering::Relaxed),
        last_synced_at,
        total_sources: non_neg_u32(total_sources).unwrap_or(0),
        total_topics: saturating_u32(total_topics),
        indexed_docs: non_neg_u32(indexed_docs).unwrap_or(0),
    })
}

/// Return live status rows for registered sources (27 `cn-direct` or 56 `global`)
/// merged with persisted `source_adapters_state` telemetry.
#[tauri::command]
pub fn get_source_statuses(
    state: tauri::State<'_, AppState>,
    network_mode: Option<String>,
) -> Result<Vec<SourceAdapterStatusDto>, String> {
    let db = state.db_lock();
    let persisted = list_source_adapter_states(db.conn())
        .map_err(|err| format!("{}: {err}", err.code()))?;
    let by_id: HashMap<String, SourceAdapterStateRow> = persisted
        .into_iter()
        .map(|row| (row.adapter_id.clone(), row))
        .collect();

    let targets = if network_mode.as_deref() == Some("global") {
        default_global_targets()
    } else {
        default_cn_targets()
    };

    let mut out = Vec::with_capacity(targets.len());
    for target in targets {
        let row = by_id.get(&target.id);
        out.push(SourceAdapterStatusDto {
            adapter_id: target.id,
            label: target.label,
            network_tier: target.network_tier,
            default_category: target.category.as_str().to_string(),
            enabled: row.map_or(target.default_enabled, |r| r.enabled),
            has_full_text: target.has_full_text,
            last_synced_at: row.and_then(|r| r.last_synced_at_ms).map(format_iso_utc),
            last_success_at: row.and_then(|r| r.last_success_at_ms).map(format_iso_utc),
            last_error: row.and_then(|r| r.last_error.clone()),
            consecutive_failures: row
                .and_then(|r| non_neg_u32(r.consecutive_failures))
                .unwrap_or(0),
            item_count: row.and_then(|r| non_neg_u32(r.item_count)).unwrap_or(0),
            last_latency_ms: row.and_then(|r| r.last_latency_ms).and_then(non_neg_u32),
            last_http_status: row.and_then(|r| r.last_http_status).and_then(non_neg_u32),
            error_kind: row.and_then(|r| r.error_kind.clone()),
        });
    }
    Ok(out)
}

/// Return preview headline lists for requested newsstand channels.
#[tauri::command]
pub fn get_channel_previews(
    state: tauri::State<'_, AppState>,
    query: ChannelPreviewsQueryDto,
) -> Result<ChannelPreviewsResultDto, String> {
    let db = state.db_lock();
    let per_limit = query.limit.unwrap_or(5).clamp(1, 10) as usize;
    let states = list_source_adapter_states(db.conn()).unwrap_or_default();
    let state_by_id: HashMap<String, SourceAdapterStateRow> = states
        .into_iter()
        .map(|row| (row.adapter_id.clone(), row))
        .collect();

    let mut previews = Vec::with_capacity(query.channels.len());
    for target in query.channels {
        let rows = list_sources_filtered(
            db.conn(),
            Some(&target.platform),
            target.source_label.as_deref(),
            None,
            0,
            per_limit,
        )
        .map_err(|err| format!("{}: {err}", err.code()))?;

        let total = count_sources_for_channel(
            db.conn(),
            Some(&target.platform),
            target.source_label.as_deref(),
        )
        .unwrap_or(0);

        let adapter_state = state_by_id.get(&target.platform);
        let last_updated_at = adapter_state
            .and_then(|s| s.last_success_at_ms.or(s.last_synced_at_ms))
            .map(format_iso_utc);
        let error = adapter_state.and_then(|s| s.last_error.clone());

        previews.push(ChannelPreviewDto {
            feed_id: target.feed_id,
            platform: target.platform,
            source_label: target.source_label,
            items: rows.into_iter().map(source_detail_to_dto).collect(),
            item_count: non_neg_u32(total).unwrap_or(0),
            last_updated_at,
            error,
        });
    }

    Ok(ChannelPreviewsResultDto {
        previews,
        generated_at: format_iso_utc(now_unix_ms()),
    })
}

/// List source items for a channel/platform/category with offset & limit.
#[tauri::command]
pub fn get_channel_items(
    state: tauri::State<'_, AppState>,
    query: ChannelItemsQueryDto,
) -> Result<Vec<SourceItemDto>, String> {
    let db = state.db_lock();
    let offset = query.offset.unwrap_or(0) as usize;
    let limit = query.limit.unwrap_or(60).clamp(1, 500) as usize;
    let rows = list_sources_filtered(
        db.conn(),
        query.platform.as_deref(),
        query.source_label.as_deref(),
        query.category.as_deref(),
        offset,
        limit,
    )
    .map_err(|err| format!("{}: {err}", err.code()))?;
    Ok(rows.into_iter().map(source_detail_to_dto).collect())
}
