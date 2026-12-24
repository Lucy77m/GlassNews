#![forbid(unsafe_code)]
//! M4 commands: R20 Web Watch & Search Watch, R21 FreshRSS/Miniflux/OPML/WebDAV/Local Sync,
//! Daily Briefing & Weekly Review & 24h Schedule & SMTP, Reading Stats & Diagnostics & Batch Triage,
//! Automation Rules & 9-Channel Webhooks, Optional AI (`gn-ai`), Local Loopback MCP (`gn-mcp`),
//! and strict read-only `v0.1.1` SQLite v23 lossless importer.

use std::fs;
use std::path::PathBuf;

use gn_ai::{
    format_comment_synthesis_response, probe_ollama, probe_provider_models, run_debate,
    run_grounded_synthesis, run_swarm, run_swarm_interview, AiProviderTarget, DebateInput,
    GroundedEvidenceItem, SwarmInterviewInput, SwarmRunInput,
};
use gn_db::repo::ai_runs::{
    clear_swarm_interviews, delete_swarm_run, get_debate_run, get_swarm_run, list_debate_runs,
    list_failed_interview_usage, list_swarm_interviews, list_swarm_runs,
};
use gn_db::repo::briefings_stats::{
    compute_reading_stats, disable_dead_sources, get_daily_briefing, get_weekly_review,
    list_daily_briefings, list_rule_matches, list_webhook_deliveries, rebuild_fts_index,
    run_db_diagnostics,
};
use gn_db::repo::feeds_sync::{
    assign_feed_to_group, delete_feed_sync_account, get_feed_sync_account,
    list_feed_group_members, list_feed_groups, list_feed_sync_accounts, list_feeds,
    list_local_sync_runs, record_local_sync_run, update_feed_sync_account_state, upsert_feed,
    upsert_feed_group, upsert_feed_sync_account, LocalSyncRunRow, UpsertFeedSyncAccountInput,
};
use gn_db::repo::read_items::mark_read;
use gn_db::repo::sources::{upsert_source, NewSource};
use gn_db::repo::watches::{
    delete_search_watch, delete_web_watch, get_search_watch, get_web_watch, list_search_watches,
    list_web_watches, update_search_watch_sync_state, update_web_watch_sync_state,
    upsert_search_watch, upsert_web_watch, SearchWatchFeedRow, UpsertSearchWatchInput,
    UpsertWebWatchInput, WebWatchSourceRow,
};
use gn_db::import_v011_sqlite;
use gn_domain::{SecretString, VaultSecretRef};
use gn_ingest::search_watch::{
    is_byok_search_provider, sync_search_watch_feed, validate_custom_search_template,
    BYOK_SEARCH_PROVIDERS,
};
use gn_ingest::sources::helpers::now_unix_ms;
use gn_ingest::web_watch::{
    fetch_web_watch_preview, infer_web_watch_selectors_from_html, sync_web_watch_source,
    test_web_watch_selectors_html,
};
use gn_intel::{ask_local_library, LibraryQaInput};
use gn_mcp::{start_loopback_http_server, McpGateConfig};
use gn_net::RouteMode;
use gn_sync::{
    build_weekly_review, dispatch_webhook_digest, export_opml_tree_from_db,
    generate_daily_briefing, import_opml_tree_to_db, mask_webhook_endpoint, send_smtp_email,
    sync_feed_account, sync_local_folder, sync_webdav, FeedSyncSecretPayload, LocalSyncEnvelope,
    SmtpConfig, SmtpSendRequest, WebhookChannelOptions, WebhookDigestPayload, WebhookSecretPayload,
};
use gn_vault::SecretVault;
use serde_json::{json, Value};

use crate::dto::JsonPayloadDto;
use crate::state::{format_iso_utc, AppState};

fn payload(v: Value) -> JsonPayloadDto {
    JsonPayloadDto {
        payload_json: v.to_string(),
    }
}

fn read_settings(state: &AppState) -> Value {
    fs::read_to_string(&state.settings_path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| json!({}))
}

fn write_settings(state: &AppState, val: &Value) -> Result<(), String> {
    if let Some(parent) = state.settings_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(val).map_err(|e| e.to_string())?;
    fs::write(&state.settings_path, text).map_err(|e| e.to_string())
}

fn mask_secret(raw: &str) -> String {
    let chars: Vec<char> = raw.trim().chars().collect();
    if chars.len() <= 8 {
        "••••".to_string()
    } else {
        let head: String = chars.iter().take(4).collect();
        let tail: String = chars.iter().rev().take(4).rev().collect();
        format!("{head}••••{tail}")
    }
}

fn web_watch_to_json(row: &WebWatchSourceRow) -> Value {
    json!({
        "id": row.id,
        "name": row.name,
        "pageUrl": row.page_url,
        "itemSelector": row.item_selector,
        "titleSelector": row.title_selector,
        "linkSelector": row.link_selector,
        "summarySelector": row.summary_selector,
        "dateSelector": row.date_selector,
        "category": row.category,
        "region": row.region,
        "enabled": row.enabled,
        "lastSyncedAt": row.last_synced_at_ms.map(format_iso_utc),
        "lastSuccessAt": row.last_success_at_ms.map(format_iso_utc),
        "lastError": row.last_error,
        "consecutiveFailures": row.consecutive_failures,
        "cooldownUntil": row.cooldown_until_ms.map(format_iso_utc),
        "itemCount": row.item_count,
        "createdAt": format_iso_utc(row.created_at_ms),
        "updatedAt": format_iso_utc(row.updated_at_ms)
    })
}

fn search_watch_to_json(row: &SearchWatchFeedRow) -> Value {
    json!({
        "id": row.id,
        "name": row.name,
        "query": row.query,
        "excludeTerms": row.exclude_terms,
        "provider": row.provider,
        "customTemplateUrl": row.custom_template_url,
        "language": row.language,
        "freshnessDays": row.freshness_days,
        "category": row.category,
        "region": row.region,
        "enabled": row.enabled,
        "dailyQuotaLimit": row.daily_quota_limit,
        "dailyRequestsUsed": row.daily_requests_used,
        "quotaDate": row.quota_date,
        "lastSyncedAt": row.last_synced_at_ms.map(format_iso_utc),
        "lastSuccessAt": row.last_success_at_ms.map(format_iso_utc),
        "lastError": row.last_error,
        "consecutiveFailures": row.consecutive_failures,
        "cooldownUntil": row.cooldown_until_ms.map(format_iso_utc),
        "itemCount": row.item_count,
        "createdAt": format_iso_utc(row.created_at_ms),
        "updatedAt": format_iso_utc(row.updated_at_ms)
    })
}

// ============================================================================
// R20 Web Watch commands
// ============================================================================

#[tauri::command]
pub fn web_watch_list_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = list_web_watches(db.conn(), false, 100).map_err(|e| e.to_string())?;
    let out: Vec<Value> = rows.iter().map(web_watch_to_json).collect();
    Ok(payload(Value::Array(out)))
}

#[tauri::command]
pub fn web_watch_save_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let val: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let page_url = val.get("pageUrl").and_then(Value::as_str).unwrap_or("").trim();
    if gn_domain::parse_public_url_syntax(page_url).is_err() {
        return Ok(payload(json!({ "ok": false, "error": "INVALID_PAGE_URL" })));
    }
    let input = UpsertWebWatchInput {
        id: val.get("id").and_then(Value::as_str).map(ToOwned::to_owned),
        name: val.get("name").and_then(Value::as_str).unwrap_or(page_url).to_string(),
        page_url: page_url.to_string(),
        item_selector: val.get("itemSelector").and_then(Value::as_str).unwrap_or("article").to_string(),
        title_selector: val.get("titleSelector").and_then(Value::as_str).unwrap_or("a").to_string(),
        link_selector: val.get("linkSelector").and_then(Value::as_str).unwrap_or("a").to_string(),
        summary_selector: val.get("summarySelector").and_then(Value::as_str).unwrap_or("").to_string(),
        date_selector: val.get("dateSelector").and_then(Value::as_str).unwrap_or("").to_string(),
        category: val.get("category").and_then(Value::as_str).map(ToOwned::to_owned),
        region: val.get("region").and_then(Value::as_str).map(ToOwned::to_owned),
        enabled: val.get("enabled").and_then(Value::as_bool).unwrap_or(true),
    };
    let db = state.db_lock();
    match upsert_web_watch(db.conn(), &input, now_unix_ms()) {
        Ok(row) => Ok(payload(json!({ "ok": true, "source": web_watch_to_json(&row) }))),
        Err(err) => Ok(payload(json!({ "ok": false, "error": err.to_string() }))),
    }
}

#[tauri::command]
pub fn web_watch_delete_cmd(state: tauri::State<'_, AppState>, id: String) -> Result<bool, String> {
    let db = state.db_lock();
    delete_web_watch(db.conn(), &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn web_watch_preview_cmd(
    state: tauri::State<'_, AppState>,
    page_url: String,
) -> Result<JsonPayloadDto, String> {
    let res = fetch_web_watch_preview(&state.net, &page_url, RouteMode::Auto).await;
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub async fn web_watch_test_selectors_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let val: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let page_url = val.get("pageUrl").and_then(Value::as_str).unwrap_or("");
    let limits = gn_net::FetchLimits::new(2 * 1024 * 1024, gn_net::MAX_REDIRECTS, std::time::Duration::from_secs(12));
    let opts = gn_net::RequestOptions::get_with_headers(Vec::new());
    let resp = match gn_ingest::sources::helpers::fetch_ok(&state.net, page_url, &limits, RouteMode::Auto, &opts).await {
        Ok(r) => r,
        Err(err) => return Ok(payload(json!({ "ok": false, "matchedCount": 0, "totalCandidates": 0, "coverage": 0, "items": [], "warnings": [], "error": err.to_string() }))),
    };
    let html = gn_ingest::sources::helpers::decode_response_text(&resp.bytes, resp.content_type.as_deref());
    let res = test_web_watch_selectors_html(
        &html,
        resp.final_url.as_str(),
        val.get("itemSelector").and_then(Value::as_str).unwrap_or(""),
        val.get("titleSelector").and_then(Value::as_str).unwrap_or(""),
        val.get("linkSelector").and_then(Value::as_str).unwrap_or(""),
        val.get("summarySelector").and_then(Value::as_str).unwrap_or(""),
        val.get("dateSelector").and_then(Value::as_str).unwrap_or(""),
    );
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub async fn web_watch_infer_selectors_cmd(
    state: tauri::State<'_, AppState>,
    page_url: String,
    point_paths: Vec<String>,
) -> Result<JsonPayloadDto, String> {
    let limits = gn_net::FetchLimits::new(2 * 1024 * 1024, gn_net::MAX_REDIRECTS, std::time::Duration::from_secs(12));
    let opts = gn_net::RequestOptions::get_with_headers(Vec::new());
    let resp = match gn_ingest::sources::helpers::fetch_ok(&state.net, &page_url, &limits, RouteMode::Auto, &opts).await {
        Ok(r) => r,
        Err(err) => return Ok(payload(json!({ "ok": false, "matchedCount": 0, "totalCandidates": 0, "coverage": 0, "items": [], "warnings": [], "error": err.to_string() }))),
    };
    let html = gn_ingest::sources::helpers::decode_response_text(&resp.bytes, resp.content_type.as_deref());
    let res = infer_web_watch_selectors_from_html(&html, resp.final_url.as_str(), &point_paths);
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub async fn web_watch_sync_now_cmd(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<JsonPayloadDto, String> {
    let watch = {
        let db = state.db_lock();
        get_web_watch(db.conn(), &id).map_err(|e| e.to_string())?
    };
    let Some(w) = watch else {
        return Ok(payload(json!({ "ok": false, "feedId": id, "provider": "web-watch", "imported": 0, "updated": 0, "error": "NOT_FOUND" })));
    };
    if !w.enabled {
        return Ok(payload(json!({ "ok": false, "feedId": id, "provider": "web-watch", "imported": 0, "updated": 0, "skippedReason": "disabled" })));
    }
    let now_ms = now_unix_ms();
    match sync_web_watch_source(
        &state.net,
        &w.id,
        &w.name,
        &w.page_url,
        &w.item_selector,
        &w.title_selector,
        &w.link_selector,
        &w.summary_selector,
        &w.date_selector,
        &w.category,
        &w.region,
        RouteMode::Auto,
    )
    .await
    {
        Ok(items) => {
            let db = state.db_lock();
            let mut imported = 0_usize;
            for item in &items {
                let mut src = NewSource::new(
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
                src.excerpt = item.excerpt.clone();
                src.category = item.category.as_str().to_string();
                src.source_label = Some(item.source_label.clone());
                src.network_tier = item.network_tier.clone();
                if upsert_source(db.conn(), &src).is_ok() {
                    imported += 1;
                }
            }
            let _ = update_web_watch_sync_state(db.conn(), &w.id, true, i64::try_from(items.len()).unwrap_or(0), None, None, now_ms);
            Ok(payload(json!({ "ok": true, "feedId": w.id, "provider": "web-watch", "imported": imported, "updated": 0, "itemCount": items.len() })))
        }
        Err(err) => {
            let db = state.db_lock();
            let _ = update_web_watch_sync_state(db.conn(), &w.id, false, 0, Some(&err), Some(now_ms + 300_000), now_ms);
            Ok(payload(json!({ "ok": false, "feedId": w.id, "provider": "web-watch", "imported": 0, "updated": 0, "error": err })))
        }
    }
}

// ============================================================================
// R20 Search Watch commands
// ============================================================================

#[tauri::command]
pub fn search_watch_list_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = list_search_watches(db.conn(), None, false, 100).map_err(|e| e.to_string())?;
    let out: Vec<Value> = rows.iter().map(search_watch_to_json).collect();
    Ok(payload(Value::Array(out)))
}

#[tauri::command]
pub fn search_watch_save_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let val: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let provider = val.get("provider").and_then(Value::as_str).unwrap_or("bing-news-rss");
    let tpl = val.get("customTemplateUrl").and_then(Value::as_str).unwrap_or("");
    if provider == "custom-rss-template" || !tpl.trim().is_empty() {
        if let Err(err) = validate_custom_search_template(tpl) {
            return Ok(payload(json!({ "ok": false, "error": err })));
        }
    }
    let input = UpsertSearchWatchInput {
        id: val.get("id").and_then(Value::as_str).map(ToOwned::to_owned),
        name: val.get("name").and_then(Value::as_str).unwrap_or("").to_string(),
        query: val.get("query").and_then(Value::as_str).unwrap_or("").to_string(),
        exclude_terms: val.get("excludeTerms").and_then(Value::as_array).map(|a| a.iter().filter_map(|v| v.as_str().map(ToOwned::to_owned)).collect()).unwrap_or_default(),
        provider: Some(provider.to_string()),
        custom_template_url: tpl.to_string(),
        language: val.get("language").and_then(Value::as_str).map(ToOwned::to_owned),
        freshness_days: val.get("freshnessDays").and_then(Value::as_i64),
        category: val.get("category").and_then(Value::as_str).map(ToOwned::to_owned),
        region: val.get("region").and_then(Value::as_str).map(ToOwned::to_owned),
        enabled: val.get("enabled").and_then(Value::as_bool).unwrap_or(true),
        daily_quota_limit: val.get("dailyQuotaLimit").and_then(Value::as_i64),
    };
    let db = state.db_lock();
    match upsert_search_watch(db.conn(), &input, now_unix_ms()) {
        Ok(row) => Ok(payload(json!({ "ok": true, "feed": search_watch_to_json(&row) }))),
        Err(err) => Ok(payload(json!({ "ok": false, "error": err.to_string() }))),
    }
}

#[tauri::command]
pub fn search_watch_delete_cmd(state: tauri::State<'_, AppState>, id: String) -> Result<bool, String> {
    let db = state.db_lock();
    delete_search_watch(db.conn(), &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn search_watch_sync_now_cmd(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<JsonPayloadDto, String> {
    let feed = {
        let db = state.db_lock();
        get_search_watch(db.conn(), &id).map_err(|e| e.to_string())?
    };
    let Some(f) = feed else {
        return Ok(payload(json!({ "ok": false, "feedId": id, "provider": "bing-news-rss", "imported": 0, "updated": 0, "error": "NOT_FOUND" })));
    };
    if !f.enabled {
        return Ok(payload(json!({ "ok": false, "feedId": id, "provider": f.provider, "imported": 0, "updated": 0, "skippedReason": "disabled" })));
    }
    let now_ms = now_unix_ms();
    let today = format_iso_utc(now_ms).chars().take(10).collect::<String>();
    let used_today = if f.quota_date == today { f.daily_requests_used } else { 0 };
    if used_today >= f.daily_quota_limit {
        return Ok(payload(json!({ "ok": false, "feedId": f.id, "provider": f.provider, "imported": 0, "updated": 0, "skippedReason": "quota_exceeded", "quotaRemaining": 0 })));
    }

    let api_key = if is_byok_search_provider(&f.provider) {
        let key_name = format!("search-api-key:{}", f.provider);
        VaultSecretRef::parse(&key_name)
            .ok()
            .and_then(|r| state.vault.get_secret(&r).ok().flatten())
            .map(|s| s.expose_secret().to_string())
    } else {
        None
    };

    match sync_search_watch_feed(
        &state.net,
        &f.id,
        &f.name,
        &f.provider,
        &f.query,
        &f.exclude_terms,
        &f.custom_template_url,
        &f.language,
        f.freshness_days,
        &f.category,
        &f.region,
        api_key.as_deref(),
        RouteMode::Auto,
    )
    .await
    {
        Ok(items) => {
            let db = state.db_lock();
            let mut imported = 0_usize;
            for item in &items {
                let mut src = NewSource::new(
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
                src.excerpt = item.excerpt.clone();
                src.category = item.category.as_str().to_string();
                src.source_label = Some(item.source_label.clone());
                src.network_tier = item.network_tier.clone();
                if upsert_source(db.conn(), &src).is_ok() {
                    imported += 1;
                }
            }
            let next_used = used_today + 1;
            let _ = update_search_watch_sync_state(db.conn(), &f.id, true, i64::try_from(items.len()).unwrap_or(0), &today, next_used, None, None, now_ms);
            Ok(payload(json!({ "ok": true, "feedId": f.id, "provider": f.provider, "imported": imported, "updated": 0, "itemCount": items.len(), "quotaRemaining": (f.daily_quota_limit - next_used).max(0) })))
        }
        Err(err) => {
            let db = state.db_lock();
            let _ = update_search_watch_sync_state(db.conn(), &f.id, false, 0, &today, used_today, Some(&err), Some(now_ms + 300_000), now_ms);
            Ok(payload(json!({ "ok": false, "feedId": f.id, "provider": f.provider, "imported": 0, "updated": 0, "error": err })))
        }
    }
}

#[tauri::command]
pub fn search_watch_save_api_key_cmd(
    state: tauri::State<'_, AppState>,
    provider: String,
    api_key: String,
) -> Result<JsonPayloadDto, String> {
    let key_ref = VaultSecretRef::parse(&format!("search-api-key:{}", provider.trim()))
        .map_err(|e| e.to_string())?;
    state
        .vault
        .set_secret(&key_ref, &SecretString::new(api_key.trim()))
        .map_err(|e| e.to_string())?;
    Ok(payload(json!({ "ok": true, "masked": mask_secret(&api_key) })))
}

#[tauri::command]
pub fn search_watch_delete_api_key_cmd(
    state: tauri::State<'_, AppState>,
    provider: String,
) -> Result<bool, String> {
    let key_ref = VaultSecretRef::parse(&format!("search-api-key:{}", provider.trim()))
        .map_err(|e| e.to_string())?;
    state.vault.delete_secret(&key_ref).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn search_watch_list_api_key_status_cmd(
    state: tauri::State<'_, AppState>,
) -> Result<JsonPayloadDto, String> {
    let items: Vec<Value> = BYOK_SEARCH_PROVIDERS
        .iter()
        .map(|p| {
            let configured = VaultSecretRef::parse(&format!("search-api-key:{p}"))
                .ok()
                .and_then(|r| state.vault.has_secret(&r).ok())
                .unwrap_or(false);
            json!({ "provider": p, "configured": configured })
        })
        .collect();
    Ok(payload(Value::Array(items)))
}

// ============================================================================
// R21 Feed Sync (FreshRSS / Miniflux), OPML 2.0 & Feed Groups
// ============================================================================

#[tauri::command]
pub fn feed_sync_list_accounts_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = list_feed_sync_accounts(db.conn(), false, 100).map_err(|e| e.to_string())?;
    let out: Vec<Value> = rows
        .iter()
        .map(|a| {
            let has_secret = VaultSecretRef::parse(&format!("feed-sync-secret:{}", a.id))
                .ok()
                .and_then(|r| state.vault.has_secret(&r).ok())
                .unwrap_or(false);
            json!({
                "id": a.id,
                "provider": a.provider,
                "name": a.name,
                "baseUrl": a.base_url,
                "username": a.username,
                "enabled": a.enabled,
                "allowLanSelfHosted": a.allow_lan_self_hosted,
                "hasSecretConfigured": has_secret,
                "lastSyncedAt": a.last_synced_at_ms.map(format_iso_utc),
                "lastSuccessAt": a.last_success_at_ms.map(format_iso_utc),
                "lastError": a.last_error,
                "consecutiveFailures": a.consecutive_failures,
                "itemCount": a.item_count,
                "createdAt": format_iso_utc(a.created_at_ms),
                "updatedAt": format_iso_utc(a.updated_at_ms)
            })
        })
        .collect();
    Ok(payload(Value::Array(out)))
}

#[tauri::command]
pub fn feed_sync_save_account_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let val: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let allow_lan = val.get("allowLanSelfHosted").and_then(Value::as_bool).unwrap_or(false);
    let base_url = val.get("baseUrl").and_then(Value::as_str).unwrap_or("");
    if let Err(err) = gn_sync::validate_feed_sync_base_url(base_url, allow_lan) {
        return Ok(payload(json!({ "ok": false, "error": err })));
    }
    let input = UpsertFeedSyncAccountInput {
        id: val.get("id").and_then(Value::as_str).map(ToOwned::to_owned),
        provider: val.get("provider").and_then(Value::as_str).unwrap_or("freshrss").to_string(),
        name: val.get("name").and_then(Value::as_str).unwrap_or("").to_string(),
        base_url: base_url.to_string(),
        username: val.get("username").and_then(Value::as_str).unwrap_or("").to_string(),
        enabled: val.get("enabled").and_then(Value::as_bool).unwrap_or(true),
        allow_lan_self_hosted: allow_lan,
    };
    let db = state.db_lock();
    match upsert_feed_sync_account(db.conn(), &input, now_unix_ms()) {
        Ok(a) => Ok(payload(json!({ "ok": true, "account": a }))),
        Err(err) => Ok(payload(json!({ "ok": false, "error": err.to_string() }))),
    }
}

#[tauri::command]
pub fn feed_sync_delete_account_cmd(state: tauri::State<'_, AppState>, id: String) -> Result<bool, String> {
    if let Ok(key_ref) = VaultSecretRef::parse(&format!("feed-sync-secret:{}", id.trim())) {
        let _ = state.vault.delete_secret(&key_ref);
    }
    let db = state.db_lock();
    delete_feed_sync_account(db.conn(), &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn feed_sync_save_secret_cmd(
    state: tauri::State<'_, AppState>,
    account_id: String,
    secret_json: String,
) -> Result<JsonPayloadDto, String> {
    let key_ref = VaultSecretRef::parse(&format!("feed-sync-secret:{}", account_id.trim()))
        .map_err(|e| e.to_string())?;
    state
        .vault
        .set_secret(&key_ref, &SecretString::new(secret_json))
        .map_err(|e| e.to_string())?;
    Ok(payload(json!({ "ok": true, "masked": "••••" })))
}

#[tauri::command]
pub fn feed_sync_delete_secret_cmd(
    state: tauri::State<'_, AppState>,
    account_id: String,
) -> Result<bool, String> {
    let key_ref = VaultSecretRef::parse(&format!("feed-sync-secret:{}", account_id.trim()))
        .map_err(|e| e.to_string())?;
    state.vault.delete_secret(&key_ref).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn feed_sync_sync_now_cmd(
    state: tauri::State<'_, AppState>,
    account_id: String,
) -> Result<JsonPayloadDto, String> {
    let account = {
        let db = state.db_lock();
        get_feed_sync_account(db.conn(), &account_id).map_err(|e| e.to_string())?
    };
    let Some(acc) = account else {
        return Ok(payload(json!({ "ok": false, "accountId": account_id, "provider": "freshrss", "flushedOutbox": 0, "imported": 0, "updated": 0, "markedRead": 0, "markedStarred": 0, "groups": 0, "error": "NOT_FOUND" })));
    };
    let secret: FeedSyncSecretPayload = VaultSecretRef::parse(&format!("feed-sync-secret:{}", acc.id))
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .and_then(|s| serde_json::from_str(s.expose_secret()).ok())
        .unwrap_or_default();
    let now_ms = now_unix_ms();
    let db_path = state.data_dir.join("data").join("glassnews.db");
    let handle = tokio::runtime::Handle::current();
    let outcome = tokio::task::spawn_blocking(move || -> Result<gn_sync::FeedSyncRunOutcome, String> {
        let db = gn_db::GlassNewsDb::open_writer(&db_path).map_err(|e| e.to_string())?;
        let outcome = handle.block_on(sync_feed_account(db.conn(), &acc, &secret, now_ms));
        let _ = update_feed_sync_account_state(
            db.conn(),
            &acc.id,
            outcome.ok,
            i64::try_from(outcome.imported + outcome.updated).unwrap_or(0),
            outcome.error.as_deref(),
            (!outcome.ok).then_some(now_ms + 300_000),
            now_ms,
        );
        Ok(outcome)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(payload(serde_json::to_value(outcome).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn opml_import_tree_cmd(
    state: tauri::State<'_, AppState>,
    xml: String,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    match import_opml_tree_to_db(db.conn(), &xml, now_unix_ms()) {
        Ok((total_feeds, folders)) => {
            Ok(payload(json!({ "ok": true, "totalFeeds": total_feeds, "folders": folders })))
        }
        Err(err) => Ok(payload(json!({ "ok": false, "totalFeeds": 0, "folders": 0, "error": err }))),
    }
}

#[tauri::command]
pub fn opml_export_tree_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    match export_opml_tree_from_db(db.conn()) {
        Ok(xml) => Ok(payload(json!({ "ok": true, "xml": xml }))),
        Err(err) => Ok(payload(json!({ "ok": false, "error": err }))),
    }
}

#[tauri::command]
pub fn feed_groups_list_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let groups = list_feed_groups(db.conn()).map_err(|e| e.to_string())?;
    let members = list_feed_group_members(db.conn()).map_err(|e| e.to_string())?;
    Ok(payload(json!({ "groups": groups, "members": members })))
}

#[tauri::command]
pub fn feed_groups_assign_cmd(
    state: tauri::State<'_, AppState>,
    group_name: String,
    feed_url: String,
    feed_title: String,
) -> Result<JsonPayloadDto, String> {
    let now_ms = now_unix_ms();
    let db = state.db_lock();
    let group = upsert_feed_group(db.conn(), None, &group_name, None, 0, "manual", now_ms)
        .map_err(|e| e.to_string())?;
    let feed = upsert_feed(db.conn(), &feed_url, &feed_title, None, "global", "hot", true, now_ms)
        .map_err(|e| e.to_string())?;
    assign_feed_to_group(db.conn(), &group.id, &feed.id, &feed_title, now_ms)
        .map_err(|e| e.to_string())?;
    Ok(payload(json!({ "ok": true, "groupId": group.id })))
}

#[tauri::command]
pub fn list_feeds_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = list_feeds(db.conn()).map_err(|e| e.to_string())?;
    Ok(payload(serde_json::to_value(rows).unwrap_or(Value::Null)))
}

// ============================================================================
// R21 Local-First Cross-Device Sync (Folder / WebDAV + scrypt / AES-256-GCM)
// ============================================================================

#[tauri::command]
pub fn local_sync_get_settings_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let settings = read_settings(&state);
    let mut sync = settings.get("sync").cloned().unwrap_or_else(|| {
        json!({
            "enabled": false,
            "mode": "folder",
            "folderPath": "",
            "passphraseProtected": false,
            "deviceName": "GlassNews Desktop"
        })
    });
    let has_pass = VaultSecretRef::parse("sync-passphrase:default")
        .ok()
        .and_then(|r| state.vault.has_secret(&r).ok())
        .unwrap_or(false);
    let has_wd = VaultSecretRef::parse("webdav-sync-secret:default")
        .ok()
        .and_then(|r| state.vault.has_secret(&r).ok())
        .unwrap_or(false);
    if let Some(obj) = sync.as_object_mut() {
        obj.insert("hasPassphraseConfigured".to_string(), Value::Bool(has_pass));
        if let Some(Value::Object(wd)) = obj.get_mut("webdav") {
            wd.insert("hasSecretConfigured".to_string(), Value::Bool(has_wd));
        }
    }
    Ok(payload(sync))
}

#[tauri::command]
pub fn local_sync_save_settings_cmd(
    state: tauri::State<'_, AppState>,
    patch_json: String,
) -> Result<JsonPayloadDto, String> {
    let patch: Value = serde_json::from_str(&patch_json).map_err(|e| e.to_string())?;
    let mut settings = read_settings(&state);
    if let Some(root) = settings.as_object_mut() {
        let sync = root.entry("sync").or_insert_with(|| json!({}));
        if let (Some(dst), Some(src)) = (sync.as_object_mut(), patch.as_object()) {
            for (k, v) in src {
                dst.insert(k.clone(), v.clone());
            }
        }
    }
    write_settings(&state, &settings)?;
    Ok(payload(json!({ "ok": true, "settings": settings.get("sync").cloned().unwrap_or(Value::Null) })))
}

#[tauri::command]
pub fn local_sync_save_passphrase_cmd(
    state: tauri::State<'_, AppState>,
    passphrase: String,
) -> Result<JsonPayloadDto, String> {
    let key_ref = VaultSecretRef::parse("sync-passphrase:default").map_err(|e| e.to_string())?;
    state.vault.set_secret(&key_ref, &SecretString::new(passphrase)).map_err(|e| e.to_string())?;
    Ok(payload(json!({ "ok": true })))
}

#[tauri::command]
pub fn local_sync_delete_passphrase_cmd(state: tauri::State<'_, AppState>) -> Result<bool, String> {
    let key_ref = VaultSecretRef::parse("sync-passphrase:default").map_err(|e| e.to_string())?;
    state.vault.delete_secret(&key_ref).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn local_sync_save_webdav_secret_cmd(
    state: tauri::State<'_, AppState>,
    secret: String,
) -> Result<JsonPayloadDto, String> {
    let key_ref = VaultSecretRef::parse("webdav-sync-secret:default").map_err(|e| e.to_string())?;
    state.vault.set_secret(&key_ref, &SecretString::new(secret)).map_err(|e| e.to_string())?;
    Ok(payload(json!({ "ok": true })))
}

#[tauri::command]
pub async fn local_sync_sync_now_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let settings = read_settings(&state);
    let sync_cfg = settings.get("sync").cloned().unwrap_or_else(|| json!({}));
    if sync_cfg.get("enabled").and_then(Value::as_bool) != Some(true) {
        return Ok(payload(json!({ "ok": false, "mode": "folder", "skippedReason": "disabled" })));
    }
    let mode = sync_cfg.get("mode").and_then(Value::as_str).unwrap_or("folder");
    let now_ms = now_unix_ms();
    let now_iso = format_iso_utc(now_ms);
    let passphrase = if sync_cfg.get("passphraseProtected").and_then(Value::as_bool).unwrap_or(false) {
        VaultSecretRef::parse("sync-passphrase:default")
            .ok()
            .and_then(|r| state.vault.get_secret(&r).ok().flatten())
            .map(|s| s.expose_secret().to_string())
    } else {
        None
    };

    let local_env = LocalSyncEnvelope {
        schema: 1,
        device_id: sync_cfg.get("deviceName").and_then(Value::as_str).unwrap_or("GlassNews Desktop").to_string(),
        exported_at: now_iso.clone(),
        entities: Vec::new(),
        tombstones: Vec::new(),
    };

    let run_id = format!("lsr-{}", now_ms);
    let outcome = if mode == "webdav" {
        let wd = sync_cfg.get("webdav").cloned().unwrap_or_else(|| json!({}));
        let url = wd.get("url").and_then(Value::as_str).unwrap_or("");
        let remote_path = wd.get("remotePath").and_then(Value::as_str).unwrap_or("");
        let username = wd.get("username").and_then(Value::as_str).unwrap_or("");
        let allow_lan = wd.get("allowLanSelfHosted").and_then(Value::as_bool).unwrap_or(false);
        let password = VaultSecretRef::parse("webdav-sync-secret:default")
            .ok()
            .and_then(|r| state.vault.get_secret(&r).ok().flatten())
            .map(|s| s.expose_secret().to_string())
            .unwrap_or_default();
        sync_webdav(url, remote_path, username, &password, allow_lan, &local_env, passphrase.as_deref(), &now_iso).await
    } else {
        let folder = sync_cfg.get("folderPath").and_then(Value::as_str).unwrap_or("");
        if folder.trim().is_empty() {
            return Ok(payload(json!({ "ok": false, "mode": "folder", "skippedReason": "not_configured" })));
        }
        sync_local_folder(std::path::Path::new(folder), &local_env, passphrase.as_deref(), &now_iso)
    };

    let db = state.db_lock();
    match outcome {
        Ok((_merged, res)) => {
            let _ = record_local_sync_run(
                db.conn(),
                &LocalSyncRunRow {
                    id: run_id,
                    mode: mode.to_string(),
                    status: "completed".to_string(),
                    started_at_ms: now_ms,
                    completed_at_ms: Some(now_unix_ms()),
                    stats_json: serde_json::to_string(&res.stats).unwrap_or_else(|_| "{}".to_string()),
                    error_message: None,
                },
            );
            Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
        }
        Err(err) => {
            let _ = record_local_sync_run(
                db.conn(),
                &LocalSyncRunRow {
                    id: run_id,
                    mode: mode.to_string(),
                    status: "failed".to_string(),
                    started_at_ms: now_ms,
                    completed_at_ms: Some(now_unix_ms()),
                    stats_json: "{}".to_string(),
                    error_message: Some(err.clone()),
                },
            );
            Ok(payload(json!({ "ok": false, "mode": mode, "error": err })))
        }
    }
}

#[tauri::command]
pub fn local_sync_list_runs_cmd(
    state: tauri::State<'_, AppState>,
    limit: Option<u32>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = list_local_sync_runs(db.conn(), limit.unwrap_or(20) as usize).map_err(|e| e.to_string())?;
    Ok(payload(serde_json::to_value(rows).unwrap_or(Value::Null)))
}

// ============================================================================
// R21 Daily Briefing, Weekly Review, 24h Schedule, SMTP, Stats & Diagnostics
// ============================================================================

#[tauri::command]
pub fn briefing_get_cmd(
    state: tauri::State<'_, AppState>,
    date_key: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let row = get_daily_briefing(db.conn(), date_key.as_deref()).map_err(|e| e.to_string())?;
    let val = row
        .and_then(|r| serde_json::from_str::<Value>(&r.payload_json).ok())
        .unwrap_or(Value::Null);
    Ok(payload(val))
}

#[tauri::command]
pub fn briefing_list_cmd(
    state: tauri::State<'_, AppState>,
    limit: Option<u32>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = list_daily_briefings(db.conn(), limit.unwrap_or(30) as usize).map_err(|e| e.to_string())?;
    let out: Vec<Value> = rows
        .into_iter()
        .map(|r| json!({ "id": r.id, "dateKey": r.date_key, "generatedAt": format_iso_utc(r.generated_at_ms) }))
        .collect();
    Ok(payload(Value::Array(out)))
}

#[tauri::command]
pub fn briefing_generate_cmd(
    state: tauri::State<'_, AppState>,
    date_key: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let doc = generate_daily_briefing(db.conn(), date_key.as_deref(), None, 12, now_unix_ms())?;
    Ok(payload(serde_json::to_value(doc).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn weekly_review_get_cmd(
    state: tauri::State<'_, AppState>,
    week_key: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let row = get_weekly_review(db.conn(), week_key.as_deref()).map_err(|e| e.to_string())?;
    let Some(r) = row else {
        return Ok(payload(Value::Null));
    };
    let payload_val: Value = serde_json::from_str(&r.payload_json).unwrap_or(Value::Null);
    let topic_ids: Vec<String> = serde_json::from_str(&r.topic_ids_json).unwrap_or_default();
    Ok(payload(json!({
        "id": r.id,
        "weekKey": r.week_key,
        "rangeStart": format_iso_utc(r.range_start_ms),
        "rangeEnd": format_iso_utc(r.range_end_ms),
        "generatedAt": format_iso_utc(r.generated_at_ms),
        "topicIds": topic_ids,
        "payload": payload_val
    })))
}

#[tauri::command]
pub fn weekly_review_generate_cmd(
    state: tauri::State<'_, AppState>,
    week_key: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    match build_weekly_review(db.conn(), week_key.as_deref(), 10, now_unix_ms(), true) {
        Ok(doc) => Ok(payload(json!({ "ok": true, "review": doc }))),
        Err(err) => Ok(payload(json!({ "ok": false, "error": err }))),
    }
}

#[tauri::command]
pub fn schedule_slots_get_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let settings = read_settings(&state);
    let slots = settings
        .pointer("/briefing/scheduleSlots")
        .cloned()
        .unwrap_or_else(|| json!([]));
    Ok(payload(slots))
}

#[tauri::command]
pub fn schedule_slots_save_cmd(
    state: tauri::State<'_, AppState>,
    slots_json: String,
) -> Result<JsonPayloadDto, String> {
    let slots: Value = serde_json::from_str(&slots_json).map_err(|e| e.to_string())?;
    let mut settings = read_settings(&state);
    if let Some(root) = settings.as_object_mut() {
        let briefing = root.entry("briefing").or_insert_with(|| json!({}));
        if let Some(bobj) = briefing.as_object_mut() {
            bobj.insert("scheduleSlots".to_string(), slots.clone());
        }
    }
    write_settings(&state, &settings)?;
    Ok(payload(json!({ "ok": true, "slots": slots })))
}

#[tauri::command]
pub fn smtp_save_secret_cmd(
    state: tauri::State<'_, AppState>,
    password: String,
) -> Result<JsonPayloadDto, String> {
    let key_ref = VaultSecretRef::parse("smtp-secret:default").map_err(|e| e.to_string())?;
    state.vault.set_secret(&key_ref, &SecretString::new(password)).map_err(|e| e.to_string())?;
    Ok(payload(json!({ "ok": true })))
}

#[tauri::command]
pub fn smtp_delete_secret_cmd(state: tauri::State<'_, AppState>) -> Result<bool, String> {
    let key_ref = VaultSecretRef::parse("smtp-secret:default").map_err(|e| e.to_string())?;
    state.vault.delete_secret(&key_ref).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn smtp_send_email_cmd(
    state: tauri::State<'_, AppState>,
    request_json: String,
) -> Result<JsonPayloadDto, String> {
    let req: SmtpSendRequest = serde_json::from_str(&request_json).map_err(|e| e.to_string())?;
    let settings = read_settings(&state);
    let smtp_val = settings.pointer("/briefing/smtp").cloned().unwrap_or_else(|| json!({}));
    let cfg = SmtpConfig {
        enabled: smtp_val.get("enabled").and_then(Value::as_bool).unwrap_or(false),
        host: smtp_val.get("host").and_then(Value::as_str).unwrap_or("").to_string(),
        port: smtp_val.get("port").and_then(Value::as_u64).unwrap_or(465) as u16,
        security: smtp_val.get("security").and_then(Value::as_str).unwrap_or("tls").to_string(),
        username: smtp_val.get("username").and_then(Value::as_str).unwrap_or("").to_string(),
        from: smtp_val.get("from").and_then(Value::as_str).unwrap_or("").to_string(),
        to: smtp_val.get("to").and_then(Value::as_array).map(|a| a.iter().filter_map(|v| v.as_str().map(ToOwned::to_owned)).collect()).unwrap_or_default(),
        subject_prefix: smtp_val.get("subjectPrefix").and_then(Value::as_str).unwrap_or("[GlassNews]").to_string(),
    };
    let password = VaultSecretRef::parse("smtp-secret:default")
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .map(|s| s.expose_secret().to_string());
    let res = send_smtp_email(&cfg, password.as_deref(), &req).await;
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn reading_stats_get_cmd(
    state: tauri::State<'_, AppState>,
    days: Option<u32>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let stats = compute_reading_stats(db.conn(), i64::from(days.unwrap_or(30)), now_unix_ms())
        .map_err(|e| e.to_string())?;
    Ok(payload(json!({
        "generatedAt": format_iso_utc(stats.generated_at_ms),
        "windowDays": stats.window_days,
        "totalRead": stats.total_read,
        "readToday": stats.read_today,
        "readLast7d": stats.read_last_7d,
        "readLast30d": stats.read_last_30d,
        "streakDays": stats.streak_days,
        "daily": stats.daily,
        "byCategory": stats.by_category,
        "byDomain": stats.by_domain,
        "noisySources": stats.noisy_sources,
        "topSources": stats.top_sources
    })))
}

#[tauri::command]
pub fn batch_mark_read_cmd(
    state: tauri::State<'_, AppState>,
    item_keys: Vec<String>,
) -> Result<JsonPayloadDto, String> {
    let now_ms = now_unix_ms();
    let db = state.db_lock();
    let mut affected = 0_usize;
    for k in &item_keys {
        if mark_read(db.conn(), k, "article", now_ms).is_ok() {
            affected += 1;
        }
    }
    Ok(payload(json!({ "ok": true, "affected": affected })))
}

#[tauri::command]
pub fn disable_dead_sources_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let disabled = disable_dead_sources(db.conn()).map_err(|e| e.to_string())?;
    Ok(payload(json!({ "ok": true, "disabled": disabled })))
}

#[tauri::command]
pub fn diagnostics_run_check_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let now_ms = now_unix_ms();
    let db = state.db_lock();
    let d = run_db_diagnostics(db.conn(), now_ms).map_err(|e| e.to_string())?;
    Ok(payload(json!({
        "ok": d.ok,
        "generatedAt": format_iso_utc(now_ms),
        "schemaVersion": d.schema_version,
        "integrity": d.integrity,
        "pageCount": d.page_count,
        "pageSize": d.page_size,
        "freelistCount": d.freelist_count,
        "dbBytes": d.db_bytes,
        "tables": d.tables,
        "fts": { "docs": d.fts_docs, "ftsRows": d.fts_rows, "healthy": d.fts_healthy },
        "syncQueue": { "outbox": d.outbox, "outboxFailed": d.outbox_failed, "runningRuns": d.running_runs, "tombstones": d.tombstones },
        "commentCache": { "rows": d.comment_cache_rows, "expired": d.comment_cache_expired }
    })))
}

#[tauri::command]
pub fn diagnostics_vacuum_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    {
        let db = state.db_lock();
        db.conn().execute_batch("VACUUM;").map_err(|e| e.to_string())?;
    }
    diagnostics_run_check_cmd(state)
}

#[tauri::command]
pub fn diagnostics_rebuild_fts_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rebuilt = rebuild_fts_index(db.conn()).map_err(|e| e.to_string())?;
    Ok(payload(json!({ "ok": true, "rebuilt": rebuilt })))
}

// ============================================================================
// Automation Rules & 9-Channel Webhooks
// ============================================================================

#[tauri::command]
pub fn automation_list_rule_matches_cmd(
    state: tauri::State<'_, AppState>,
    rule_id: Option<String>,
    limit: Option<u32>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = list_rule_matches(db.conn(), rule_id.as_deref(), limit.unwrap_or(50) as usize)
        .map_err(|e| e.to_string())?;
    let out: Vec<Value> = rows
        .into_iter()
        .map(|r| json!({ "ruleId": r.rule_id, "entityKind": r.entity_kind, "entityId": r.entity_id, "matchedAt": format_iso_utc(r.matched_at_ms), "actions": r.actions }))
        .collect();
    Ok(payload(Value::Array(out)))
}

#[tauri::command]
pub fn automation_save_webhook_secret_cmd(
    state: tauri::State<'_, AppState>,
    channel_id: String,
    payload_json: String,
) -> Result<JsonPayloadDto, String> {
    let parsed: WebhookSecretPayload = serde_json::from_str(&payload_json).map_err(|e| e.to_string())?;
    if gn_domain::parse_public_url_syntax(&parsed.url).is_err() {
        return Ok(payload(json!({ "ok": false, "error": "WEBHOOK_SSRF_BLOCKED" })));
    }
    let key_ref = VaultSecretRef::parse(&format!("webhook-secret:{}", channel_id.trim()))
        .map_err(|e| e.to_string())?;
    state.vault.set_secret(&key_ref, &SecretString::new(payload_json)).map_err(|e| e.to_string())?;
    Ok(payload(json!({ "ok": true, "maskedEndpoint": mask_webhook_endpoint(&parsed.url) })))
}

#[tauri::command]
pub fn automation_delete_webhook_secret_cmd(
    state: tauri::State<'_, AppState>,
    channel_id: String,
) -> Result<bool, String> {
    let key_ref = VaultSecretRef::parse(&format!("webhook-secret:{}", channel_id.trim()))
        .map_err(|e| e.to_string())?;
    state.vault.delete_secret(&key_ref).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn automation_test_webhook_cmd(
    state: tauri::State<'_, AppState>,
    channel_id: String,
) -> Result<JsonPayloadDto, String> {
    let settings = read_settings(&state);
    let ch = settings
        .pointer("/automation/webhooks")
        .and_then(Value::as_array)
        .and_then(|arr| arr.iter().find(|c| c.get("id").and_then(Value::as_str) == Some(channel_id.as_str())))
        .cloned();
    let ch_type = ch.as_ref().and_then(|c| c.get("type").and_then(Value::as_str)).unwrap_or("generic");
    let opts: Option<WebhookChannelOptions> = ch
        .as_ref()
        .and_then(|c| c.get("options"))
        .and_then(|o| serde_json::from_value(o.clone()).ok());
    let key_ref = VaultSecretRef::parse(&format!("webhook-secret:{}", channel_id.trim()))
        .map_err(|e| e.to_string())?;
    let Some(secret_str) = state.vault.get_secret(&key_ref).map_err(|e| e.to_string())? else {
        return Ok(payload(json!({ "ok": false, "error": "CHANNEL_NOT_CONFIGURED" })));
    };
    let secret: WebhookSecretPayload = serde_json::from_str(secret_str.expose_secret()).map_err(|e| e.to_string())?;
    let digest = WebhookDigestPayload {
        event_kind: "test".to_string(),
        title: "GlassNews Rust v2 Webhook 连通性测试".to_string(),
        summary: Some("来自 GlassNews 本机桌面端的纯 HTTP 测试摘要（零凭据外泄）。".to_string()),
        items: Vec::new(),
    };
    let db_path = state.data_dir.join("data").join("glassnews.db");
    let net = std::sync::Arc::clone(&state.net);
    let ch_type_owned = ch_type.to_string();
    let handle = tokio::runtime::Handle::current();
    let res = tokio::task::spawn_blocking(move || -> Result<gn_sync::WebhookDispatchResult, String> {
        let db = gn_db::GlassNewsDb::open_writer(&db_path).map_err(|e| e.to_string())?;
        Ok(handle.block_on(dispatch_webhook_digest(
            db.conn(),
            &net,
            &channel_id,
            &ch_type_owned,
            &secret,
            opts.as_ref(),
            &digest,
            now_unix_ms(),
        )))
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn automation_list_deliveries_cmd(
    state: tauri::State<'_, AppState>,
    limit: Option<u32>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = list_webhook_deliveries(db.conn(), limit.unwrap_or(50) as usize).map_err(|e| e.to_string())?;
    let out: Vec<Value> = rows
        .into_iter()
        .map(|r| json!({
            "id": r.id,
            "dedupeKey": r.dedupe_key,
            "channelId": r.channel_id,
            "channelType": r.channel_type,
            "eventKind": r.event_kind,
            "title": r.title,
            "status": r.status,
            "httpStatus": r.http_status,
            "errorMessage": r.error_message,
            "deliveredAt": format_iso_utc(r.delivered_at_ms)
        }))
        .collect();
    Ok(payload(Value::Array(out)))
}

// ============================================================================
// Optional AI (`gn-ai`): Ollama/Model probe, Debate, Swarm, Grounded Copilot & Dossier AI
// ============================================================================

#[tauri::command]
pub async fn probe_ollama_cmd(base_url: String) -> Result<JsonPayloadDto, String> {
    let res = probe_ollama(&base_url).await;
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub async fn probe_provider_models_cmd(
    state: tauri::State<'_, AppState>,
    provider_id: String,
    kind: String,
    base_url: String,
) -> Result<JsonPayloadDto, String> {
    let api_key = VaultSecretRef::parse(&format!("byok-api-key:{}", provider_id.trim()))
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .map(|s| s.expose_secret().to_string());
    let res = probe_provider_models(&kind, &base_url, api_key.as_deref()).await;
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub async fn debate_run_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let val: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let provider_id = val.get("providerId").and_then(Value::as_str).unwrap_or("").to_string();
    let api_key = VaultSecretRef::parse(&format!("byok-api-key:{}", provider_id.trim()))
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .map(|s| s.expose_secret().to_string());
    let input = DebateInput {
        cluster_id: val.get("clusterId").and_then(Value::as_str).unwrap_or("").to_string(),
        provider: AiProviderTarget {
            provider_id,
            kind: val.get("kind").and_then(Value::as_str).unwrap_or("openai-compatible").to_string(),
            base_url: val.get("baseUrl").and_then(Value::as_str).unwrap_or("").to_string(),
            model: val.get("model").and_then(Value::as_str).unwrap_or("").to_string(),
        },
        max_rounds: val.get("maxRounds").and_then(Value::as_u64).unwrap_or(2) as u8,
        include_cached_comments: val.get("includeCachedComments").and_then(Value::as_bool).unwrap_or(false),
    };
    let db_path = state.data_dir.join("data").join("glassnews.db");
    let abort = state.ai_abort.clone();
    let handle = tokio::runtime::Handle::current();
    let res = tokio::task::spawn_blocking(move || -> Result<gn_ai::DebateRunResult, String> {
        let db = gn_db::GlassNewsDb::open_writer(&db_path).map_err(|e| e.to_string())?;
        Ok(handle.block_on(run_debate(db.conn(), &input, api_key.as_deref(), &abort, now_unix_ms())))
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn debate_list_runs_cmd(
    state: tauri::State<'_, AppState>,
    topic_id: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = list_debate_runs(db.conn(), topic_id.as_deref(), 50).map_err(|e| e.to_string())?;
    Ok(payload(serde_json::to_value(rows).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn debate_get_run_cmd(state: tauri::State<'_, AppState>, run_id: String) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let row = get_debate_run(db.conn(), &run_id).map_err(|e| e.to_string())?;
    Ok(payload(serde_json::to_value(row).unwrap_or(Value::Null)))
}

#[tauri::command]
pub async fn swarm_run_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let val: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let provider_id = val.get("providerId").and_then(Value::as_str).unwrap_or("").to_string();
    let api_key = VaultSecretRef::parse(&format!("byok-api-key:{}", provider_id.trim()))
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .map(|s| s.expose_secret().to_string());
    let settings = read_settings(&state);
    let budget = settings
        .pointer("/byok/swarmTokenBudget")
        .and_then(Value::as_u64)
        .unwrap_or(8000) as u32;
    let input = SwarmRunInput {
        cluster_id: val.get("clusterId").and_then(Value::as_str).unwrap_or("").to_string(),
        provider: AiProviderTarget {
            provider_id,
            kind: val.get("kind").and_then(Value::as_str).unwrap_or("openai-compatible").to_string(),
            base_url: val.get("baseUrl").and_then(Value::as_str).unwrap_or("").to_string(),
            model: val.get("model").and_then(Value::as_str).unwrap_or("").to_string(),
        },
        depth: val.get("depth").and_then(Value::as_str).unwrap_or("standard").to_string(),
        token_budget: budget,
        parent_run_id: val.get("parentRunId").and_then(Value::as_str).map(ToOwned::to_owned),
        shock_hour: val.get("shockHour").and_then(Value::as_i64).unwrap_or(0),
    };
    let db_path = state.data_dir.join("data").join("glassnews.db");
    let abort = state.ai_abort.clone();
    let handle = tokio::runtime::Handle::current();
    let res = tokio::task::spawn_blocking(move || -> Result<gn_ai::SwarmRunOutcome, String> {
        let db = gn_db::GlassNewsDb::open_writer(&db_path).map_err(|e| e.to_string())?;
        Ok(handle.block_on(run_swarm(db.conn(), &input, api_key.as_deref(), &abort, now_unix_ms())))
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn swarm_abort_cmd(state: tauri::State<'_, AppState>, run_id: Option<String>) -> Result<bool, String> {
    if let Some(rid) = run_id.as_deref().filter(|s| !s.trim().is_empty()) {
        Ok(state.ai_abort.abort(rid))
    } else {
        Ok(state.ai_abort.abort_all())
    }
}

#[tauri::command]
pub fn swarm_list_runs_cmd(
    state: tauri::State<'_, AppState>,
    topic_id: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = list_swarm_runs(db.conn(), topic_id.as_deref(), 50).map_err(|e| e.to_string())?;
    Ok(payload(serde_json::to_value(rows).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn swarm_get_run_cmd(state: tauri::State<'_, AppState>, run_id: String) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let row = get_swarm_run(db.conn(), &run_id).map_err(|e| e.to_string())?;
    Ok(payload(serde_json::to_value(row).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn swarm_delete_run_cmd(state: tauri::State<'_, AppState>, run_id: String) -> Result<bool, String> {
    let db = state.db_lock();
    delete_swarm_run(db.conn(), &run_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn swarm_list_interviews_cmd(
    state: tauri::State<'_, AppState>,
    run_id: String,
    cohort_id: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = list_swarm_interviews(db.conn(), &run_id, cohort_id.as_deref()).map_err(|e| e.to_string())?;
    Ok(payload(serde_json::to_value(rows).unwrap_or(Value::Null)))
}

#[tauri::command]
pub async fn swarm_ask_interview_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let val: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let provider_id = val.get("providerId").and_then(Value::as_str).unwrap_or("").to_string();
    let api_key = VaultSecretRef::parse(&format!("byok-api-key:{}", provider_id.trim()))
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .map(|s| s.expose_secret().to_string());
    let input = SwarmInterviewInput {
        cluster_id: val.get("clusterId").and_then(Value::as_str).unwrap_or("").to_string(),
        run_id: val.get("runId").and_then(Value::as_str).unwrap_or("").to_string(),
        cohort_id: val.get("cohortId").and_then(Value::as_str).unwrap_or("c-public").to_string(),
        question: val.get("question").and_then(Value::as_str).unwrap_or("").to_string(),
        step_hour: val.get("stepHour").and_then(Value::as_i64).unwrap_or(0),
        provider: AiProviderTarget {
            provider_id,
            kind: val.get("kind").and_then(Value::as_str).unwrap_or("openai-compatible").to_string(),
            base_url: val.get("baseUrl").and_then(Value::as_str).unwrap_or("").to_string(),
            model: val.get("model").and_then(Value::as_str).unwrap_or("").to_string(),
        },
        token_budget: 4000,
    };
    let db_path = state.data_dir.join("data").join("glassnews.db");
    let abort = state.ai_abort.clone();
    let handle = tokio::runtime::Handle::current();
    let res = tokio::task::spawn_blocking(move || -> Result<gn_ai::SwarmInterviewOutcome, String> {
        let db = gn_db::GlassNewsDb::open_writer(&db_path).map_err(|e| e.to_string())?;
        Ok(handle.block_on(run_swarm_interview(db.conn(), &input, api_key.as_deref(), &abort, now_unix_ms())))
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn swarm_clear_interviews_cmd(
    state: tauri::State<'_, AppState>,
    run_id: String,
    cohort_id: Option<String>,
) -> Result<bool, String> {
    let db = state.db_lock();
    clear_swarm_interviews(db.conn(), &run_id, cohort_id.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn swarm_failed_usage_cmd(
    state: tauri::State<'_, AppState>,
    run_id: String,
    cohort_id: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = list_failed_interview_usage(db.conn(), &run_id, cohort_id.as_deref()).map_err(|e| e.to_string())?;
    Ok(payload(serde_json::to_value(rows).unwrap_or(Value::Null)))
}

fn resolve_configured_ai_target(
    state: &AppState,
    provider_id_override: Option<&str>,
) -> Option<(AiProviderTarget, Option<String>)> {
    let settings = read_settings(state);
    let providers = settings.pointer("/byok/providers").and_then(Value::as_array)?;
    let chosen = if let Some(pid) = provider_id_override.filter(|s| !s.trim().is_empty()) {
        providers.iter().find(|p| p.get("id").and_then(Value::as_str) == Some(pid))
    } else {
        providers.iter().find(|p| p.get("enabled").and_then(Value::as_bool) == Some(true))
    }?;
    let pid = chosen.get("id").and_then(Value::as_str)?.to_string();
    let kind = chosen.get("kind").and_then(Value::as_str).unwrap_or("openai-compatible").to_string();
    let base_url = chosen.get("baseUrl").and_then(Value::as_str).unwrap_or("").to_string();
    let model = chosen
        .get("models")
        .and_then(Value::as_array)
        .and_then(|a| a.first())
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    if base_url.is_empty() || model.is_empty() {
        return None;
    }
    let api_key = VaultSecretRef::parse(&format!("byok-api-key:{pid}"))
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .map(|s| s.expose_secret().to_string());
    Some((AiProviderTarget { provider_id: pid, kind, base_url, model }, api_key))
}

#[tauri::command]
pub async fn copilot_ask_grounded_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let val: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let query = val.get("query").and_then(Value::as_str).unwrap_or("").to_string();
    let provider_id = val.get("providerId").and_then(Value::as_str);
    let Some((target, api_key)) = resolve_configured_ai_target(&state, provider_id) else {
        return Ok(payload(json!({ "ok": false, "errorCode": "MODEL_REQUIRED", "errorMessage": "未配置可用 BYOK 或 Ollama 模型" })));
    };
    let qa = {
        let db = state.db_lock();
        ask_local_library(
            db.conn(),
            &LibraryQaInput {
                query: query.clone(),
                scope_kind: val.get("scopeKind").and_then(Value::as_str).map(ToOwned::to_owned),
                scope_entity_id: val.get("scopeEntityId").and_then(Value::as_str).map(ToOwned::to_owned),
                scope_url: val.get("scopeUrl").and_then(Value::as_str).map(ToOwned::to_owned),
                selection_text: val.get("selectionText").and_then(Value::as_str).map(ToOwned::to_owned),
            },
            now_unix_ms(),
        )
    };
    let evidence: Vec<GroundedEvidenceItem> = qa
        .citations
        .iter()
        .map(|c| GroundedEvidenceItem {
            anchor: c.id.clone(),
            title: c.title.clone(),
            excerpt: c.excerpt.clone(),
            source_label: c.source_label.clone(),
        })
        .collect();
    let res = run_grounded_synthesis(
        "copilot:grounded",
        "Answer neutrally in Chinese based strictly on the provided local evidence.",
        &query,
        &evidence,
        &target,
        api_key.as_deref(),
        6000,
        &state.ai_abort,
    )
    .await;
    Ok(payload(json!({
        "ok": res.ok,
        "localResult": qa,
        "assistantContent": res.content,
        "citedAnchors": res.cited_anchors,
        "errorCode": res.error_code,
        "errorMessage": res.error_message
    })))
}

#[tauri::command]
pub async fn comment_synthesize_cmd(
    state: tauri::State<'_, AppState>,
    target_label: String,
    comments_json: String,
) -> Result<JsonPayloadDto, String> {
    let Some((target, api_key)) = resolve_configured_ai_target(&state, None) else {
        return Ok(payload(json!({
            "ok": false, "status": "failed", "errorCode": "no_provider",
            "errorMessage": "未配置可用 BYOK 或 Ollama 模型", "disclaimer": "", "summary": "",
            "viewpoints": [], "citations": [], "citedCommentIds": [],
            "promptTokens": 0, "completionTokens": 0, "usageEstimated": false, "durationMs": 0
        })));
    };
    let comments: Vec<Value> = serde_json::from_str(&comments_json).unwrap_or_default();
    let evidence: Vec<GroundedEvidenceItem> = comments
        .iter()
        .take(20)
        .enumerate()
        .map(|(i, c)| GroundedEvidenceItem {
            anchor: format!("S{}", i + 1),
            title: c.get("author").and_then(Value::as_str).unwrap_or("reader").to_string(),
            excerpt: c.get("body").and_then(Value::as_str).unwrap_or("").to_string(),
            source_label: c.get("platform").and_then(Value::as_str).map(ToOwned::to_owned),
        })
        .collect();
    let res = run_grounded_synthesis(
        "comments:synthesize",
        "Summarize the distinct viewpoints from these cached public reader comments neutrally in Chinese.",
        &format!("提炼关于「{target_label}」的网友主要观点分歧"),
        &evidence,
        &target,
        api_key.as_deref(),
        4000,
        &state.ai_abort,
    )
    .await;
    Ok(payload(format_comment_synthesis_response(&res, &target_label)))
}

// ============================================================================
// Local Loopback MCP Control & `v0.1.1` SQLite v23 Lossless Importer
// ============================================================================

fn build_mcp_status(state: &AppState) -> Value {
    let settings = read_settings(state);
    let api = settings.get("agentApi").cloned().unwrap_or_else(|| json!({}));
    let enabled = api.get("enabled").and_then(Value::as_bool).unwrap_or(false);
    let port = api.get("port").and_then(Value::as_u64).unwrap_or(18421) as u16;
    let allow_writes = api.get("allowWrites").and_then(Value::as_bool).unwrap_or(false);
    let allow_ai = api.get("allowAiExecution").and_then(Value::as_bool).unwrap_or(false);
    let allow_webhook = api.get("allowWebhookPush").and_then(Value::as_bool).unwrap_or(false);
    let running = state.mcp_lock().is_some();
    let token_opt = VaultSecretRef::parse("local-agent-token")
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten());
    let token_configured = token_opt.is_some();
    let masked = token_opt.as_ref().map(|s| mask_secret(s.expose_secret()));
    json!({
        "enabled": enabled,
        "running": running,
        "port": port,
        "url": format!("http://127.0.0.1:{port}/mcp"),
        "tokenConfigured": token_configured,
        "maskedToken": masked,
        "allowWrites": allow_writes,
        "allowAiExecution": allow_ai,
        "allowWebhookPush": allow_webhook
    })
}

#[tauri::command]
pub fn mcp_get_status_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    Ok(payload(build_mcp_status(&state)))
}

#[tauri::command]
pub async fn mcp_set_config_cmd(
    state: tauri::State<'_, AppState>,
    patch_json: String,
) -> Result<JsonPayloadDto, String> {
    let patch: Value = serde_json::from_str(&patch_json).map_err(|e| e.to_string())?;
    let mut settings = read_settings(&state);
    if let Some(root) = settings.as_object_mut() {
        let api = root.entry("agentApi").or_insert_with(|| json!({}));
        if let (Some(dst), Some(src)) = (api.as_object_mut(), patch.as_object()) {
            for (k, v) in src {
                dst.insert(k.clone(), v.clone());
            }
        }
    }
    write_settings(&state, &settings)?;

    // Stop any existing loopback server first
    {
        let mut guard = state.mcp_lock();
        if let Some(mut handle) = guard.take() {
            handle.stop();
        }
    }

    let api = settings.get("agentApi").cloned().unwrap_or_else(|| json!({}));
    let enabled = api.get("enabled").and_then(Value::as_bool).unwrap_or(false);
    if enabled {
        let port = api.get("port").and_then(Value::as_u64).unwrap_or(18421) as u16;
        let key_ref = VaultSecretRef::parse("local-agent-token").map_err(|e| e.to_string())?;
        let token = match state.vault.get_secret(&key_ref).map_err(|e| e.to_string())? {
            Some(existing) if existing.len() >= 16 => existing.expose_secret().to_string(),
            _ => {
                let fresh = format!("gn_{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
                state.vault.set_secret(&key_ref, &SecretString::new(fresh.clone())).map_err(|e| e.to_string())?;
                fresh
            }
        };
        let gates = McpGateConfig {
            desktop_running: true,
            allow_writes: api.get("allowWrites").and_then(Value::as_bool).unwrap_or(false),
            allow_webhook_push: api.get("allowWebhookPush").and_then(Value::as_bool).unwrap_or(false),
            allow_ai_execution: api.get("allowAiExecution").and_then(Value::as_bool).unwrap_or(false),
        };
        match start_loopback_http_server(state.data_dir.clone(), port, token, gates).await {
            Ok(handle) => {
                *state.mcp_lock() = Some(handle);
            }
            Err(err) => {
                return Ok(payload(json!({ "ok": false, "status": build_mcp_status(&state), "error": err })));
            }
        }
    }
    Ok(payload(json!({ "ok": true, "status": build_mcp_status(&state) })))
}

#[tauri::command]
pub async fn mcp_rotate_token_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let key_ref = VaultSecretRef::parse("local-agent-token").map_err(|e| e.to_string())?;
    let fresh = format!("gn_{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
    state.vault.set_secret(&key_ref, &SecretString::new(fresh)).map_err(|e| e.to_string())?;
    mcp_set_config_cmd(state, "{}".to_string()).await
}

#[tauri::command]
pub fn mcp_get_client_config_cmd(
    state: tauri::State<'_, AppState>,
    kind: String,
) -> Result<JsonPayloadDto, String> {
    let status = build_mcp_status(&state);
    let url = status.get("url").and_then(Value::as_str).unwrap_or("http://127.0.0.1:18421/mcp");
    let token = VaultSecretRef::parse("local-agent-token")
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .map(|s| s.expose_secret().to_string())
        .unwrap_or_else(|| "<GENERATE_TOKEN_IN_SETTINGS>".to_string());
    let snippet = json!({
        "mcpServers": {
            "glassnews": {
                "command": "glassnews",
                "args": ["mcp"],
                "url": url,
                "headers": { "Authorization": format!("Bearer {token}") }
            }
        }
    });
    let text = serde_json::to_string_pretty(&snippet).unwrap_or_else(|_| "{}".to_string());
    Ok(payload(json!({ "ok": true, "kind": kind, "text": text })))
}

#[tauri::command]
pub fn import_v011_sqlite_cmd(
    state: tauri::State<'_, AppState>,
    legacy_db_path: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let picked = if let Some(p) = legacy_db_path.filter(|s| !s.trim().is_empty()) {
        PathBuf::from(p)
    } else {
        let Some(p) = rfd::FileDialog::new()
            .set_title("选择 GlassNews v0.1.1 数据库 (glassnews.db，严格只读导入)")
            .add_filter("SQLite Database", &["db", "sqlite", "sqlite3"])
            .pick_file()
        else {
            return Ok(payload(json!({ "ok": false, "canceled": true })));
        };
        p
    };
    let mut db = state.db_lock();
    match import_v011_sqlite(&picked, &mut db, now_unix_ms()) {
        Ok(report) => Ok(payload(serde_json::to_value(report).unwrap_or(Value::Null))),
        Err(err) => Ok(payload(json!({ "ok": false, "error": format!("{}: {err}", err.code()) }))),
    }
}
