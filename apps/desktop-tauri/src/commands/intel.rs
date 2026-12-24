#![forbid(unsafe_code)]
//! M2 deterministic intelligence & zero-login GitHub Explorer Tauri commands.

use std::time::Duration;

use gn_ingest::sources::helpers::now_unix_ms;
use gn_ingest::{fetch_github_board, fetch_github_readme, fetch_github_releases, GitHubQuery, GitHubRepo};
use gn_intel::{
    build_entity_profile, build_front_page_overview, build_topic_provenance_packet,
    get_burst_radar_snapshot, get_report_difference_by_id, get_topic_spread_timeline,
    list_rumor_topics, list_topic_curation_overrides, merge_topics, recluster_recent_topics,
    revert_topic_curation, set_evidence_exclusion, set_topic_rumor_override, split_topic_source,
    EvidenceReference, FrontPageEntry, FrontPageReason, ReportDifference, RumorEvidenceQuote,
    RumorListQuery, TopicCurationOverride, TopicCurationResult,
};
use gn_net::{FetchLimits, RouteMode, DEFAULT_MAX_BYTES, MAX_REDIRECTS};

use crate::dto::intel::{
    BurstRadarJsonDto, EntityProfileJsonDto, EvidenceReferenceDto, FrontPageCoverageDto,
    FrontPageEntryDto, FrontPageOverviewDto, FrontPageReasonDto, GitHubJsonResultDto,
    GitHubQueryDto, ReclusterReportDto, ReportDifferenceDto, RumorEvidenceQuoteDto,
    RumorListQueryDto, RumorListResultDto, TopicCurationOverrideDto, TopicCurationResultDto,
    TopicProvenancePacketJsonDto, TopicRumorItemDto, TopicTimelineJsonDto,
};
use crate::state::{format_iso_utc, non_neg_u32, saturating_u32, AppState};

fn map_evidence_ref(e: EvidenceReference) -> EvidenceReferenceDto {
    EvidenceReferenceDto {
        revision_id: non_neg_u32(e.revision_id).unwrap_or(0),
        source_id: e.source_id,
        label: e.label,
        url: e.url,
        title: e.title,
        excerpt: e.excerpt,
        observed_at: e.observed_at,
        published_at: e.published_at,
        time_basis: e.time_basis,
        snippet: e.snippet,
        value: e.value,
    }
}

fn map_diff(d: ReportDifference) -> ReportDifferenceDto {
    ReportDifferenceDto {
        id: d.id,
        topic_id: d.topic_id,
        kind: d.kind.as_str().to_string(),
        key: d.key,
        before: map_evidence_ref(d.before),
        after: map_evidence_ref(d.after),
        same_source: d.same_source,
        observed_at: d.observed_at,
    }
}

fn map_reason(r: FrontPageReason) -> FrontPageReasonDto {
    FrontPageReasonDto {
        kind: r.kind,
        count: r.count.map(saturating_u32),
        rank: r.rank.and_then(non_neg_u32),
        delta: r.delta.and_then(|v| i32::try_from(v).ok()),
    }
}

fn map_fp_entry(e: FrontPageEntry) -> FrontPageEntryDto {
    FrontPageEntryDto {
        kind: e.kind,
        topic_id: e.topic_id,
        headline: e.headline,
        category: e.category,
        version: non_neg_u32(e.version).unwrap_or(0),
        latest_observed_at: e.latest_observed_at,
        reasons: e.reasons.into_iter().map(map_reason).collect(),
        difference: e.difference.map(map_diff),
    }
}

fn map_rumor_quote(q: RumorEvidenceQuote) -> RumorEvidenceQuoteDto {
    RumorEvidenceQuoteDto {
        source_id: q.source_id,
        label: q.label,
        platform: q.platform,
        url: q.url,
        title: q.title,
        snippet: q.snippet,
        observed_at: q.observed_at,
        published_at: q.published_at,
        time_basis: q.time_basis,
    }
}

fn map_override(o: TopicCurationOverride) -> TopicCurationOverrideDto {
    TopicCurationOverrideDto {
        id: o.id,
        kind: o.kind,
        source_id: o.source_id,
        from_topic_id: o.from_topic_id,
        to_topic_id: o.to_topic_id,
        reason: o.reason,
        active: o.active,
        created_at: o.created_at,
        reverted_at: o.reverted_at,
    }
}

fn map_curation_res(r: TopicCurationResult) -> TopicCurationResultDto {
    TopicCurationResultDto {
        ok: r.ok,
        r#override: r.r#override.map(map_override),
        topic_id: r.topic_id,
        created_topic_id: r.created_topic_id,
        error: r.error,
    }
}

#[tauri::command]
pub fn get_front_page_overview(
    state: tauri::State<'_, AppState>,
    category: Option<String>,
) -> Result<FrontPageOverviewDto, String> {
    let db = state.db_lock();
    let now_ms = now_unix_ms();
    let ov = build_front_page_overview(&db, category.as_deref(), now_ms)
        .map_err(|e| format!("front_page_error: {e}"))?;
    Ok(FrontPageOverviewDto {
        generated_at: ov.generated_at,
        has_history: ov.has_history,
        headlines: ov.headlines.into_iter().map(map_fp_entry).collect(),
        changes: ov.changes.into_iter().map(map_fp_entry).collect(),
        coverage: FrontPageCoverageDto {
            window_hours: non_neg_u32(ov.coverage.window_hours).unwrap_or(24),
            successful_boards: saturating_u32(ov.coverage.successful_boards),
            failed_boards: saturating_u32(ov.coverage.failed_boards),
            last_successful_at: ov.coverage.last_successful_at,
            partial: ov.coverage.partial,
            stale: ov.coverage.stale,
        },
    })
}

#[tauri::command]
pub fn get_report_difference(
    state: tauri::State<'_, AppState>,
    topic_id: String,
    difference_id: String,
) -> Result<Option<ReportDifferenceDto>, String> {
    let db = state.db_lock();
    let diff = get_report_difference_by_id(&db, &topic_id, &difference_id)
        .map_err(|e| format!("report_diff_error: {e}"))?;
    Ok(diff.map(map_diff))
}

#[tauri::command]
pub fn get_topic_provenance(
    state: tauri::State<'_, AppState>,
    topic_id: String,
) -> Result<Option<TopicProvenancePacketJsonDto>, String> {
    let db = state.db_lock();
    let now_ms = now_unix_ms();
    let Some(pkt) = build_topic_provenance_packet(&db, &topic_id, now_ms)
        .map_err(|e| format!("provenance_error: {e}"))?
    else {
        return Ok(None);
    };
    let payload_json =
        serde_json::to_string(&pkt).map_err(|e| format!("serialize provenance failed: {e}"))?;
    Ok(Some(TopicProvenancePacketJsonDto { payload_json }))
}

#[tauri::command]
pub fn list_rumors(
    state: tauri::State<'_, AppState>,
    query: Option<RumorListQueryDto>,
) -> Result<RumorListResultDto, String> {
    let db = state.db_lock();
    let q = query.unwrap_or_default();
    let res = list_rumor_topics(
        &db,
        &RumorListQuery {
            domain: q.domain,
            status: q.status,
            hours: q.hours.map(i64::from),
            search: q.search,
            limit: q.limit.map(|v| v as usize),
        },
        now_unix_ms(),
    )
    .map_err(|e| format!("list_rumors_error: {e}"))?;

    let counts_by_status_json =
        serde_json::to_string(&res.counts_by_status).unwrap_or_else(|_| "{}".to_string());
    let counts_by_domain_json =
        serde_json::to_string(&res.counts_by_domain).unwrap_or_else(|_| "{}".to_string());

    Ok(RumorListResultDto {
        generated_at: res.generated_at,
        disclaimer: res.disclaimer,
        total: saturating_u32(res.total),
        counts_by_status_json,
        counts_by_domain_json,
        items: res
            .items
            .into_iter()
            .map(|i| TopicRumorItemDto {
                topic_id: i.topic_id,
                headline: i.headline,
                summary: i.summary,
                category: i.category,
                rumor_domain: i.rumor_domain,
                auto_state: i.auto_state,
                effective_state: i.effective_state,
                user_override_state: i.user_override_state,
                user_override_note: i.user_override_note,
                user_override_at: i.user_override_at,
                independent_source_count: saturating_u32(i.independent_source_count),
                total_source_count: saturating_u32(i.total_source_count),
                reprint_collapsed_count: saturating_u32(i.reprint_collapsed_count),
                before_evidence: i.before_evidence.map(map_rumor_quote),
                after_evidence: i.after_evidence.map(map_rumor_quote),
                transitioned_at: i.transitioned_at,
                updated_at: i.updated_at,
                top_url: i.top_url,
                top_source_label: i.top_source_label,
            })
            .collect(),
    })
}

#[tauri::command]
pub fn set_rumor_override(
    state: tauri::State<'_, AppState>,
    topic_id: String,
    rumor_state: Option<String>,
    note: Option<String>,
) -> Result<bool, String> {
    let db = state.db_lock();
    set_topic_rumor_override(
        &db,
        &topic_id,
        rumor_state.as_deref(),
        note.as_deref(),
        now_unix_ms(),
    )
    .map_err(|e| format!("rumor_override_error: {e}"))
}

#[tauri::command]
pub fn set_topic_evidence_exclusion(
    state: tauri::State<'_, AppState>,
    topic_id: String,
    source_id: String,
    excluded: bool,
) -> Result<bool, String> {
    let db = state.db_lock();
    set_evidence_exclusion(&db, &topic_id, &source_id, excluded)
        .map_err(|e| format!("evidence_exclusion_error: {e}"))?;
    Ok(true)
}

#[tauri::command]
pub fn get_topic_timeline(
    state: tauri::State<'_, AppState>,
    topic_id: String,
) -> Result<Option<TopicTimelineJsonDto>, String> {
    let db = state.db_lock();
    let Some(tl) = get_topic_spread_timeline(&db, &topic_id, true)
        .map_err(|e| format!("timeline_error: {e}"))?
    else {
        return Ok(None);
    };
    let payload_json =
        serde_json::to_string(&tl).map_err(|e| format!("serialize timeline failed: {e}"))?;
    Ok(Some(TopicTimelineJsonDto { payload_json }))
}

#[tauri::command]
pub fn get_burst_radar(
    state: tauri::State<'_, AppState>,
    window_hours: Option<u32>,
    category: Option<String>,
) -> Result<BurstRadarJsonDto, String> {
    let db = state.db_lock();
    let snap = get_burst_radar_snapshot(
        &db,
        window_hours.unwrap_or(24) as usize,
        category.as_deref(),
        now_unix_ms(),
    )
    .map_err(|e| format!("burst_radar_error: {e}"))?;
    let payload_json =
        serde_json::to_string(&snap).map_err(|e| format!("serialize radar failed: {e}"))?;
    Ok(BurstRadarJsonDto { payload_json })
}

#[tauri::command]
pub fn get_entity_profile(
    state: tauri::State<'_, AppState>,
    entity: String,
    days: Option<u32>,
) -> Result<EntityProfileJsonDto, String> {
    let db = state.db_lock();
    let profile = build_entity_profile(&db, &entity, days.unwrap_or(30), now_unix_ms())
        .map_err(|e| format!("entity_profile_error: {e}"))?;
    let payload_json =
        serde_json::to_string(&profile).map_err(|e| format!("serialize entity profile failed: {e}"))?;
    Ok(EntityProfileJsonDto { payload_json })
}

#[tauri::command]
pub fn list_topic_curations(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<TopicCurationOverrideDto>, String> {
    let db = state.db_lock();
    let rows = list_topic_curation_overrides(&db)
        .map_err(|e| format!("list_curation_error: {e}"))?;
    Ok(rows.into_iter().map(map_override).collect())
}

#[tauri::command]
pub fn merge_topics_manual(
    state: tauri::State<'_, AppState>,
    source_topic_id: String,
    target_topic_id: String,
    reason: Option<String>,
) -> Result<TopicCurationResultDto, String> {
    let mut db = state.db_lock();
    let res = merge_topics(
        &mut db,
        &source_topic_id,
        &target_topic_id,
        reason.as_deref().unwrap_or(""),
        now_unix_ms(),
    );
    Ok(map_curation_res(res))
}

#[tauri::command]
pub fn split_topic_source_manual(
    state: tauri::State<'_, AppState>,
    topic_id: String,
    source_id: String,
    new_headline: Option<String>,
) -> Result<TopicCurationResultDto, String> {
    let mut db = state.db_lock();
    let res = split_topic_source(
        &mut db,
        &topic_id,
        &source_id,
        new_headline.as_deref(),
        now_unix_ms(),
    );
    Ok(map_curation_res(res))
}

#[tauri::command]
pub fn revert_topic_curation_manual(
    state: tauri::State<'_, AppState>,
    override_id: String,
) -> Result<TopicCurationResultDto, String> {
    let mut db = state.db_lock();
    let res = revert_topic_curation(&mut db, &override_id, now_unix_ms());
    Ok(map_curation_res(res))
}

#[tauri::command]
pub fn recluster_recent(
    state: tauri::State<'_, AppState>,
    window_hours: Option<u32>,
) -> Result<ReclusterReportDto, String> {
    let mut db = state.db_lock();
    let rep = recluster_recent_topics(&mut db, i64::from(window_hours.unwrap_or(72)), now_unix_ms())
        .map_err(|e| format!("{}: {e}", e.code()))?;
    Ok(ReclusterReportDto {
        scanned_sources: saturating_u32(rep.scanned_sources),
        topics_before: saturating_u32(rep.topics_before),
        topics_after: saturating_u32(rep.topics_after),
        merged_sources: saturating_u32(rep.merged_sources),
        curation_overrides_replayed: saturating_u32(rep.curation_overrides_replayed),
        provenance_refreshed: saturating_u32(rep.provenance_refreshed),
    })
}

#[tauri::command]
pub fn set_source_proxy_mode(
    state: tauri::State<'_, AppState>,
    source_id: String,
    mode: String,
) -> Result<bool, String> {
    let route = match mode.trim().to_ascii_lowercase().as_str() {
        "direct" => RouteMode::Direct,
        "proxy" => RouteMode::Proxy,
        _ => RouteMode::Auto,
    };
    state.routes_lock().insert(source_id.trim().to_string(), route);
    Ok(true)
}

#[tauri::command]
pub async fn github_list_repos(
    state: tauri::State<'_, AppState>,
    query: GitHubQueryDto,
) -> Result<GitHubJsonResultDto, String> {
    let limits = FetchLimits::new(DEFAULT_MAX_BYTES, MAX_REDIRECTS, Duration::from_secs(12));
    let q = GitHubQuery {
        board: query.board,
        period: query.period,
        days: query.days,
        language: query.language,
        topic: query.topic,
        keyword: query.keyword,
        min_stars: u64::from(query.min_stars),
        hide_guides: query.hide_guides,
    };
    let now_ms = now_unix_ms();
    match fetch_github_board(&state.net, &limits, RouteMode::Auto, &q, None, now_ms).await {
        Ok((repos, is_fallback)) => {
            let payload_json = serde_json::to_string(&repos).ok();
            Ok(GitHubJsonResultDto {
                ok: true,
                state: if is_fallback {
                    "fallback".to_string()
                } else {
                    "live".to_string()
                },
                payload_json,
                fetched_at: Some(format_iso_utc(now_ms)),
                message: None,
            })
        }
        Err(err) => Ok(GitHubJsonResultDto {
            ok: false,
            state: "error".to_string(),
            payload_json: None,
            fetched_at: None,
            message: Some(err.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn github_get_readme(
    state: tauri::State<'_, AppState>,
    repo_name: String,
    branch: Option<String>,
) -> Result<GitHubJsonResultDto, String> {
    let limits = FetchLimits::new(DEFAULT_MAX_BYTES, MAX_REDIRECTS, Duration::from_secs(12));
    let repo = GitHubRepo {
        name: repo_name,
        description: String::new(),
        language: None,
        stars: 0,
        forks: None,
        gain: None,
        license: None,
        updated_at: None,
        branch,
        topics: Vec::new(),
    };
    let now_ms = now_unix_ms();
    match fetch_github_readme(&state.net, &limits, RouteMode::Auto, &repo).await {
        Ok(readme) => {
            let payload_json = serde_json::to_string(&readme).ok();
            Ok(GitHubJsonResultDto {
                ok: true,
                state: "live".to_string(),
                payload_json,
                fetched_at: Some(format_iso_utc(now_ms)),
                message: None,
            })
        }
        Err(err) => Ok(GitHubJsonResultDto {
            ok: false,
            state: "error".to_string(),
            payload_json: None,
            fetched_at: None,
            message: Some(err.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn github_get_releases(
    state: tauri::State<'_, AppState>,
    repo_name: String,
) -> Result<GitHubJsonResultDto, String> {
    let limits = FetchLimits::new(DEFAULT_MAX_BYTES, MAX_REDIRECTS, Duration::from_secs(12));
    let now_ms = now_unix_ms();
    match fetch_github_releases(&state.net, &limits, RouteMode::Auto, &repo_name).await {
        Ok(releases) => {
            let payload_json = serde_json::to_string(&releases).ok();
            Ok(GitHubJsonResultDto {
                ok: true,
                state: "live".to_string(),
                payload_json,
                fetched_at: Some(format_iso_utc(now_ms)),
                message: None,
            })
        }
        Err(err) => Ok(GitHubJsonResultDto {
            ok: false,
            state: "error".to_string(),
            payload_json: None,
            fetched_at: None,
            message: Some(err.to_string()),
        }),
    }
}
