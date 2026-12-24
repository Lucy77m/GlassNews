#![forbid(unsafe_code)]
//! M3 deep reading, highlights, progress, history, offline cache, local docs,
//! saved searches, audio resume, 12-provider comments, TTS, and Zero-AI copilot commands.

use std::fs;

use gn_db::repo::audio_state::{
    get_audio_state as db_get_audio, list_recent_audio_states as db_recent_audio,
    remove_audio_state as db_remove_audio, save_audio_state as db_save_audio,
};
use gn_db::repo::comments_cache::{
    get_comment_cache, put_comment_cache, CommentCacheRow, DEFAULT_COMMENT_CACHE_TTL_MS,
};
use gn_db::repo::copilot::{
    append_copilot_message, delete_copilot_session as db_delete_copilot, ensure_copilot_session,
    list_copilot_messages as db_list_copilot_msgs, list_copilot_sessions as db_list_copilot_sessions,
};
use gn_db::repo::highlights::{
    create_highlight as db_create_hl, delete_highlight as db_delete_hl,
    list_highlights as db_list_hl, normalize_article_url, update_highlight as db_update_hl,
    CreateHighlightParams, HighlightFilter, UpdateHighlightParams,
};
use gn_db::repo::local_docs::{
    delete_local_doc as db_delete_doc, get_local_doc as db_get_doc,
    import_local_doc as db_import_doc, list_local_docs as db_list_docs,
};
use gn_db::repo::offline_cache::{
    clear_offline_media as db_clear_offline, get_offline_media_stats as db_offline_stats,
    pin_cached_article, unpin_cached_article,
};
use gn_db::repo::reading_history::{
    clear_reading_history as db_clear_hist, list_reading_history_filtered as db_list_hist,
    record_reading_history_with_mode, remove_reading_history as db_remove_hist,
    ReadingHistoryInput,
};
use gn_db::repo::reading_progress::{
    get_reading_progress as db_get_prog, list_reading_progress as db_list_prog,
    save_reading_progress as db_save_prog,
};
use gn_db::repo::saved_searches::{
    delete_saved_search as db_delete_ss, list_saved_searches as db_list_ss,
    save_saved_search as db_save_ss, set_saved_search_pinned as db_pin_ss,
};
use gn_domain::{SecretString, VaultSecretRef};
use gn_ingest::comments::{
    fetch_article_comments as ingest_fetch_article_comments,
    fetch_topic_discussions as ingest_fetch_topic_discussions, ArticleCommentsResult,
    ArticleCommentsTarget, TopicDiscussionsResult,
};
use gn_ingest::sources::helpers::now_unix_ms;
use gn_ingest::tts::{
    synthesize_tts, test_tts_connection, BroadsheetTtsSettings, TtsSynthesizeRequest,
};
use gn_intel::{ask_local_library, get_topic_coverage, LibraryQaInput};
use gn_net::RouteMode;
use gn_vault::SecretVault;
use serde_json::Value;

use crate::commands::reader::read_article;
use crate::dto::{JsonPayloadDto, ReadArticleInputDto};
use crate::state::{format_iso_utc, AppState};

fn payload(v: Value) -> JsonPayloadDto {
    JsonPayloadDto {
        payload_json: v.to_string(),
    }
}

fn read_tts_settings(state: &AppState) -> BroadsheetTtsSettings {
    let Ok(raw) = fs::read_to_string(&state.settings_path) else {
        return BroadsheetTtsSettings::default();
    };
    let Ok(root) = serde_json::from_str::<Value>(&raw) else {
        return BroadsheetTtsSettings::default();
    };
    root.get("tts")
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .unwrap_or_default()
}

fn tts_vault_ref(scope: &str) -> Result<VaultSecretRef, String> {
    let key = match scope.trim() {
        "local" => "tts-api-key:local",
        "cloud" => "tts-api-key:cloud",
        other => return Err(format!("unsupported tts key scope: {other}")),
    };
    VaultSecretRef::parse(key).map_err(|e| e.to_string())
}

fn mask_key(raw: &str) -> String {
    let chars: Vec<char> = raw.trim().chars().collect();
    if chars.len() <= 8 {
        let tail: String = chars.iter().rev().take(2).rev().collect();
        format!("••••{tail}")
    } else {
        let head: String = chars.iter().take(4).collect();
        let tail: String = chars.iter().rev().take(4).rev().collect();
        format!("{head}••••{tail}")
    }
}

fn hl_to_json(h: &gn_db::repo::highlights::HighlightRow) -> Value {
    serde_json::json!({
        "id": h.id,
        "articleUrl": h.article_url,
        "normalizedUrl": h.normalized_url,
        "articleTitle": h.article_title,
        "platform": h.platform,
        "sourceLabel": h.source_label,
        "blockIndex": h.block_index,
        "startOffset": h.start_offset,
        "endOffset": h.end_offset,
        "quoteText": h.quote_text,
        "prefixText": h.prefix_text,
        "suffixText": h.suffix_text,
        "color": h.color,
        "category": h.category,
        "note": h.note,
        "createdAt": format_iso_utc(h.created_at_ms),
        "updatedAt": format_iso_utc(h.updated_at_ms),
    })
}

fn progress_to_json(p: &gn_db::repo::reading_progress::ReadingProgressRow) -> Value {
    serde_json::json!({
        "normalizedUrl": p.normalized_url,
        "articleUrl": p.article_url,
        "scrollRatio": p.scroll_ratio,
        "blockIndex": p.block_index,
        "scrollTop": p.scroll_top,
        "updatedAt": format_iso_utc(p.updated_at_ms),
    })
}

fn history_to_json(h: &gn_db::repo::reading_history::ReadingHistoryEntry) -> Value {
    serde_json::json!({
        "normalizedUrl": h.normalized_url,
        "url": h.url,
        "title": h.title,
        "platform": h.platform,
        "sourceLabel": h.source_label,
        "topicId": h.topic_id,
        "progressRatio": h.progress_ratio,
        "visitCount": h.visit_count,
        "firstReadAt": format_iso_utc(h.first_read_at_ms),
        "lastReadAt": format_iso_utc(h.last_read_at_ms),
    })
}

fn audio_to_json(a: &gn_db::repo::audio_state::AudioPlaybackRow) -> Value {
    serde_json::json!({
        "audioUrl": a.audio_url,
        "kind": a.kind,
        "positionSec": a.position_sec,
        "durationSec": a.duration_sec,
        "rate": a.rate,
        "updatedAt": format_iso_utc(a.updated_at_ms),
    })
}

/* ---------- Highlights ---------- */

#[tauri::command]
pub fn list_highlights_cmd(
    state: tauri::State<'_, AppState>,
    filter_json: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let filter_val = filter_json
        .as_deref()
        .and_then(|s| serde_json::from_str::<Value>(s).ok())
        .unwrap_or(Value::Null);
    let filter = HighlightFilter {
        article_url: filter_val.get("articleUrl").and_then(Value::as_str).map(ToOwned::to_owned),
        color: filter_val.get("color").and_then(Value::as_str).map(ToOwned::to_owned),
        category: filter_val.get("category").and_then(Value::as_str).map(ToOwned::to_owned),
        query: filter_val.get("query").and_then(Value::as_str).map(ToOwned::to_owned),
        limit: filter_val.get("limit").and_then(Value::as_u64).unwrap_or(200) as usize,
    };
    let db = state.db_lock();
    let rows = db_list_hl(db.conn(), &filter).map_err(|e| e.to_string())?;
    let arr: Vec<Value> = rows.iter().map(hl_to_json).collect();
    Ok(payload(Value::Array(arr)))
}

#[tauri::command]
pub fn create_highlight_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let v: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let params = CreateHighlightParams {
        article_url: v.get("articleUrl").and_then(Value::as_str).unwrap_or("").to_string(),
        article_title: v.get("articleTitle").and_then(Value::as_str).unwrap_or("").to_string(),
        platform: v.get("platform").and_then(Value::as_str).map(ToOwned::to_owned),
        source_label: v.get("sourceLabel").and_then(Value::as_str).map(ToOwned::to_owned),
        block_index: v.get("blockIndex").and_then(Value::as_i64).unwrap_or(0),
        start_offset: v.get("startOffset").and_then(Value::as_i64).unwrap_or(0),
        end_offset: v.get("endOffset").and_then(Value::as_i64).unwrap_or(0),
        quote_text: v.get("quoteText").and_then(Value::as_str).unwrap_or("").to_string(),
        prefix_text: v.get("prefixText").and_then(Value::as_str).map(ToOwned::to_owned),
        suffix_text: v.get("suffixText").and_then(Value::as_str).map(ToOwned::to_owned),
        color: v.get("color").and_then(Value::as_str).map(ToOwned::to_owned),
        category: v.get("category").and_then(Value::as_str).map(ToOwned::to_owned),
        note: v.get("note").and_then(Value::as_str).map(ToOwned::to_owned),
        now_ms: now_unix_ms(),
    };
    let db = state.db_lock();
    let row = db_create_hl(db.conn(), &params).map_err(|e| e.to_string())?;
    Ok(payload(hl_to_json(&row)))
}

#[tauri::command]
pub fn update_highlight_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let v: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let params = UpdateHighlightParams {
        id: v.get("id").and_then(Value::as_str).unwrap_or("").to_string(),
        color: v.get("color").and_then(Value::as_str).map(ToOwned::to_owned),
        category: v.get("category").and_then(Value::as_str).map(ToOwned::to_owned),
        note: v.get("note").and_then(Value::as_str).map(ToOwned::to_owned),
        now_ms: now_unix_ms(),
    };
    let db = state.db_lock();
    let row = db_update_hl(db.conn(), &params).map_err(|e| e.to_string())?;
    Ok(payload(row.as_ref().map(hl_to_json).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn delete_highlight_cmd(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<bool, String> {
    let db = state.db_lock();
    db_delete_hl(db.conn(), &id).map_err(|e| e.to_string())
}

/* ---------- Reading Progress ---------- */

#[tauri::command]
pub fn get_reading_progress_cmd(
    state: tauri::State<'_, AppState>,
    article_url: String,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let row = db_get_prog(db.conn(), &article_url).map_err(|e| e.to_string())?;
    Ok(payload(row.as_ref().map(progress_to_json).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn save_reading_progress_cmd(
    state: tauri::State<'_, AppState>,
    article_url: String,
    scroll_ratio: f64,
    block_index: i32,
    scroll_top: f64,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let row = db_save_prog(
        db.conn(),
        &article_url,
        scroll_ratio,
        i64::from(block_index),
        scroll_top,
        now_unix_ms(),
    )
    .map_err(|e| e.to_string())?;
    Ok(payload(row.as_ref().map(progress_to_json).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn list_reading_progress_cmd(
    state: tauri::State<'_, AppState>,
    limit: Option<u32>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = db_list_prog(db.conn(), limit.unwrap_or(100) as usize).map_err(|e| e.to_string())?;
    Ok(payload(Value::Array(rows.iter().map(progress_to_json).collect())))
}

/* ---------- Reading History ---------- */

#[tauri::command]
pub fn record_reading_history_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let v: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let url = v.get("url").and_then(Value::as_str).unwrap_or("").trim().to_string();
    if url.is_empty() {
        return Ok(payload(serde_json::json!({"ok": false, "error": "URL 不能为空"})));
    }
    let count_visit = v.get("countVisit").and_then(Value::as_bool).unwrap_or(true);
    let input = ReadingHistoryInput {
        normalized_url: normalize_article_url(&url),
        url,
        title: v.get("title").and_then(Value::as_str).unwrap_or("").to_string(),
        platform: v.get("platform").and_then(Value::as_str).unwrap_or("manual").to_string(),
        source_label: v.get("sourceLabel").and_then(Value::as_str).map(ToOwned::to_owned),
        topic_id: v.get("topicId").and_then(Value::as_str).map(ToOwned::to_owned),
        progress_ratio: v.get("progressRatio").and_then(Value::as_f64).unwrap_or(0.0),
        now_ms: now_unix_ms(),
    };
    let db = state.db_lock();
    let item = record_reading_history_with_mode(db.conn(), &input, count_visit)
        .map_err(|e| e.to_string())?;
    Ok(payload(serde_json::json!({ "ok": true, "item": history_to_json(&item) })))
}

#[tauri::command]
pub fn list_reading_history_cmd(
    state: tauri::State<'_, AppState>,
    query: Option<String>,
    limit: Option<u32>,
    offset: Option<u32>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let (items, total) = db_list_hist(
        db.conn(),
        query.as_deref(),
        limit.unwrap_or(100) as usize,
        offset.unwrap_or(0) as usize,
    )
    .map_err(|e| e.to_string())?;
    Ok(payload(serde_json::json!({
        "ok": true,
        "items": items.iter().map(history_to_json).collect::<Vec<_>>(),
        "total": total,
    })))
}

#[tauri::command]
pub fn remove_reading_history_cmd(
    state: tauri::State<'_, AppState>,
    url: String,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let removed = db_remove_hist(db.conn(), &url).map_err(|e| e.to_string())?;
    Ok(payload(serde_json::json!({ "ok": true, "removed": removed })))
}

#[tauri::command]
pub fn clear_reading_history_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let removed = db_clear_hist(db.conn()).map_err(|e| e.to_string())?;
    Ok(payload(serde_json::json!({ "ok": true, "removed": removed })))
}

/* ---------- Offline Cache ---------- */

#[tauri::command]
pub async fn offline_cache_article_cmd(
    state: tauri::State<'_, AppState>,
    input: ReadArticleInputDto,
) -> Result<JsonPayloadDto, String> {
    let url = input.url.clone();
    let doc = read_article(state.clone(), input).await?;
    let pinned = {
        let db = state.db_lock();
        pin_cached_article(db.conn(), &doc.url, None).unwrap_or(false)
    };
    Ok(payload(serde_json::json!({
        "ok": doc.status == "ok" || pinned,
        "articleUrl": url,
        "normalizedUrl": normalize_article_url(&doc.url),
        "pinned": pinned,
        "mediaCount": 0,
        "mediaBytes": doc.plain_text.len(),
        "savedAt": doc.fetched_at,
        "error": doc.error,
    })))
}

#[tauri::command]
pub fn offline_unpin_article_cmd(
    state: tauri::State<'_, AppState>,
    article_url: String,
) -> Result<bool, String> {
    let db = state.db_lock();
    unpin_cached_article(db.conn(), &article_url).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn offline_media_stats_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let stats = db_offline_stats(db.conn(), &state.data_dir).map_err(|e| e.to_string())?;
    Ok(payload(serde_json::json!({
        "fileCount": stats.file_count,
        "totalBytes": stats.total_bytes,
        "limitMb": stats.limit_mb,
        "pinnedArticleCount": stats.pinned_article_count,
    })))
}

#[tauri::command]
pub fn offline_clear_media_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let (deleted_files, freed_bytes, stats) =
        db_clear_offline(db.conn(), &state.data_dir).map_err(|e| e.to_string())?;
    Ok(payload(serde_json::json!({
        "deletedFiles": deleted_files,
        "freedBytes": freed_bytes,
        "stats": {
            "fileCount": stats.file_count,
            "totalBytes": stats.total_bytes,
            "limitMb": stats.limit_mb,
            "pinnedArticleCount": stats.pinned_article_count,
        }
    })))
}

/* ---------- Local Imported Docs ---------- */

#[tauri::command]
pub fn import_local_doc_cmd(
    state: tauri::State<'_, AppState>,
    file_name: String,
    content: String,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    match db_import_doc(db.conn(), &file_name, &content, now_unix_ms()) {
        Ok(meta) => Ok(payload(serde_json::json!({
            "ok": true,
            "doc": {
                "id": meta.id,
                "docUrl": meta.doc_url,
                "fileName": meta.file_name,
                "format": meta.format,
                "title": meta.title,
                "byteSize": meta.byte_size,
                "createdAt": format_iso_utc(meta.created_at_ms),
                "updatedAt": format_iso_utc(meta.updated_at_ms),
            }
        }))),
        Err(e) => Ok(payload(serde_json::json!({ "ok": false, "error": e.to_string() }))),
    }
}

#[tauri::command]
pub fn list_local_docs_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = db_list_docs(db.conn()).map_err(|e| e.to_string())?;
    let arr: Vec<Value> = rows
        .into_iter()
        .map(|m| {
            serde_json::json!({
                "id": m.id,
                "docUrl": m.doc_url,
                "fileName": m.file_name,
                "format": m.format,
                "title": m.title,
                "byteSize": m.byte_size,
                "createdAt": format_iso_utc(m.created_at_ms),
                "updatedAt": format_iso_utc(m.updated_at_ms),
            })
        })
        .collect();
    Ok(payload(Value::Array(arr)))
}

#[tauri::command]
pub fn get_local_doc_cmd(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let doc = db_get_doc(db.conn(), &id).map_err(|e| e.to_string())?;
    let val = match doc {
        Some(d) => {
            let blocks: Value = serde_json::from_str(&d.blocks_json).unwrap_or(Value::Array(vec![]));
            serde_json::json!({
                "id": d.meta.id,
                "docUrl": d.meta.doc_url,
                "fileName": d.meta.file_name,
                "format": d.meta.format,
                "title": d.meta.title,
                "byteSize": d.meta.byte_size,
                "createdAt": format_iso_utc(d.meta.created_at_ms),
                "updatedAt": format_iso_utc(d.meta.updated_at_ms),
                "blocks": blocks,
                "plainText": d.plain_text,
            })
        }
        None => Value::Null,
    };
    Ok(payload(val))
}

#[tauri::command]
pub fn delete_local_doc_cmd(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<bool, String> {
    let db = state.db_lock();
    db_delete_doc(db.conn(), &id).map_err(|e| e.to_string())
}

/* ---------- Saved Searches ---------- */

#[tauri::command]
pub fn list_saved_searches_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = db_list_ss(db.conn()).map_err(|e| e.to_string())?;
    let arr: Vec<Value> = rows
        .into_iter()
        .map(|s| {
            let filters: Value = serde_json::from_str(&s.filters_json).unwrap_or(serde_json::json!({}));
            serde_json::json!({
                "id": s.id,
                "name": s.name,
                "query": s.query,
                "scope": s.scope,
                "filters": filters,
                "pinned": s.pinned,
                "createdAt": format_iso_utc(s.created_at_ms),
                "updatedAt": format_iso_utc(s.updated_at_ms),
            })
        })
        .collect();
    Ok(payload(Value::Array(arr)))
}

#[tauri::command]
pub fn save_saved_search_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let v: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let filters_str = v.get("filters").map(|f| f.to_string());
    let db = state.db_lock();
    match db_save_ss(
        db.conn(),
        v.get("id").and_then(Value::as_str),
        v.get("name").and_then(Value::as_str).unwrap_or(""),
        v.get("query").and_then(Value::as_str).unwrap_or(""),
        v.get("scope").and_then(Value::as_str),
        filters_str.as_deref(),
        v.get("pinned").and_then(Value::as_bool).unwrap_or(false),
        now_unix_ms(),
    ) {
        Ok(s) => {
            let filters: Value = serde_json::from_str(&s.filters_json).unwrap_or(serde_json::json!({}));
            Ok(payload(serde_json::json!({
                "ok": true,
                "item": {
                    "id": s.id,
                    "name": s.name,
                    "query": s.query,
                    "scope": s.scope,
                    "filters": filters,
                    "pinned": s.pinned,
                    "createdAt": format_iso_utc(s.created_at_ms),
                    "updatedAt": format_iso_utc(s.updated_at_ms),
                }
            })))
        }
        Err(e) => Ok(payload(serde_json::json!({ "ok": false, "error": e.to_string() }))),
    }
}

#[tauri::command]
pub fn delete_saved_search_cmd(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<bool, String> {
    let db = state.db_lock();
    db_delete_ss(db.conn(), &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_saved_search_pinned_cmd(
    state: tauri::State<'_, AppState>,
    id: String,
    pinned: bool,
) -> Result<bool, String> {
    let db = state.db_lock();
    db_pin_ss(db.conn(), &id, pinned, now_unix_ms()).map_err(|e| e.to_string())
}

/* ---------- Audio / Podcast Resume ---------- */

#[tauri::command]
pub fn get_audio_state_cmd(
    state: tauri::State<'_, AppState>,
    audio_url: String,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let row = db_get_audio(db.conn(), &audio_url).map_err(|e| e.to_string())?;
    Ok(payload(row.as_ref().map(audio_to_json).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn save_audio_state_cmd(
    state: tauri::State<'_, AppState>,
    audio_url: String,
    kind: String,
    position_sec: f64,
    duration_sec: f64,
    rate: f64,
) -> Result<bool, String> {
    let db = state.db_lock();
    let _ = db_save_audio(
        db.conn(),
        &audio_url,
        &kind,
        position_sec,
        duration_sec,
        rate,
        now_unix_ms(),
    )
    .map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub fn recent_audio_states_cmd(
    state: tauri::State<'_, AppState>,
    kind: Option<String>,
    limit: Option<u32>,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = db_recent_audio(db.conn(), kind.as_deref(), limit.unwrap_or(24) as usize)
        .map_err(|e| e.to_string())?;
    Ok(payload(Value::Array(rows.iter().map(audio_to_json).collect())))
}

#[tauri::command]
pub fn remove_audio_state_cmd(
    state: tauri::State<'_, AppState>,
    audio_url: String,
) -> Result<bool, String> {
    let db = state.db_lock();
    db_remove_audio(db.conn(), &audio_url).map_err(|e| e.to_string())
}

/* ---------- 12 Public Comment Providers + TTL Cache ---------- */

#[tauri::command]
pub async fn fetch_article_comments_cmd(
    state: tauri::State<'_, AppState>,
    request_json: String,
) -> Result<JsonPayloadDto, String> {
    let v: Value = serde_json::from_str(&request_json).map_err(|e| e.to_string())?;
    let url = v.get("url").and_then(Value::as_str).unwrap_or("").trim().to_string();
    let force_refresh = v.get("forceRefresh").and_then(Value::as_bool).unwrap_or(false);
    let allow_live = v.get("allowLiveFetch").and_then(Value::as_bool).unwrap_or(true);
    let search_hn = v.get("searchHackerNews").and_then(Value::as_bool).unwrap_or(false);
    let cache_key = format!("article:{}:hn={}", normalize_article_url(&url), if search_hn { 1 } else { 0 });
    let now_ms = now_unix_ms();

    if !force_refresh {
        let cached = {
            let db = state.db_lock();
            get_comment_cache(db.conn(), &cache_key, now_ms).ok().flatten()
        };
        if let Some(row) = cached {
            if let Ok(mut parsed) = serde_json::from_str::<ArticleCommentsResult>(&row.payload_json) {
                parsed.from_cache = true;
                for src in &mut parsed.sources {
                    src.from_cache = true;
                }
                return Ok(payload(serde_json::to_value(parsed).unwrap_or(Value::Null)));
            }
        }
    }

    if !allow_live {
        return Ok(payload(serde_json::json!({
            "ok": true,
            "scope": "article",
            "targetId": url,
            "url": url,
            "title": v.get("title").and_then(Value::as_str).unwrap_or(""),
            "sources": [],
            "comments": [],
            "totalCount": 0,
            "fromCache": true,
            "fetchedAt": format_iso_utc(now_ms),
            "noticeCode": "cache_miss",
            "noticeMessage": "本地评论缓存未命中（只读缓存模式）",
        })));
    }

    let target = ArticleCommentsTarget {
        url,
        title: v.get("title").and_then(Value::as_str).map(ToOwned::to_owned),
        source_id: v.get("sourceId").and_then(Value::as_str).map(ToOwned::to_owned),
        platform: v.get("platform").and_then(Value::as_str).map(ToOwned::to_owned),
        external_item_id: v.get("externalItemId").and_then(Value::as_str).map(ToOwned::to_owned),
        comment_rss_url: v.get("commentRssUrl").and_then(Value::as_str).map(ToOwned::to_owned),
        source_label: v.get("sourceLabel").and_then(Value::as_str).map(ToOwned::to_owned),
        search_hacker_news: search_hn,
    };

    let result = ingest_fetch_article_comments(&state.net, &target, RouteMode::Auto, now_ms).await;
    let serialized = serde_json::to_string(&result).unwrap_or_else(|_| "{}".to_string());
    {
        let db = state.db_lock();
        let _ = put_comment_cache(
            db.conn(),
            &CommentCacheRow {
                cache_key,
                scope_kind: "article".to_string(),
                target_id: result.target_id.clone(),
                payload_json: serialized.clone(),
                comment_count: i64::try_from(result.total_count).unwrap_or(0),
                fetched_at_ms: now_ms,
                expires_at_ms: now_ms + DEFAULT_COMMENT_CACHE_TTL_MS,
            },
        );
    }
    Ok(JsonPayloadDto {
        payload_json: serialized,
    })
}

#[tauri::command]
pub async fn fetch_topic_discussions_cmd(
    state: tauri::State<'_, AppState>,
    topic_id: String,
    force_refresh: Option<bool>,
    search_hacker_news: Option<bool>,
    allow_live_fetch: Option<bool>,
) -> Result<JsonPayloadDto, String> {
    let force = force_refresh.unwrap_or(false);
    let search_hn = search_hacker_news.unwrap_or(false);
    let allow_live = allow_live_fetch.unwrap_or(true);
    let now_ms = now_unix_ms();
    let cache_key = format!("topic:{topic_id}:hn={}", if search_hn { 1 } else { 0 });

    if !force {
        let cached = {
            let db = state.db_lock();
            get_comment_cache(db.conn(), &cache_key, now_ms).ok().flatten()
        };
        if let Some(row) = cached {
            if let Ok(mut parsed) = serde_json::from_str::<TopicDiscussionsResult>(&row.payload_json) {
                parsed.from_cache = true;
                for src in &mut parsed.sources {
                    src.from_cache = true;
                }
                return Ok(payload(serde_json::to_value(parsed).unwrap_or(Value::Null)));
            }
        }
    }

    let (headline, targets) = {
        let db = state.db_lock();
        let hl: String = db
            .conn()
            .query_row("SELECT headline FROM topics WHERE id = ?1", [&topic_id], |r| r.get(0))
            .unwrap_or_else(|_| topic_id.clone());
        let mut out = Vec::new();
        if let Ok(mut stmt) = db.conn().prepare(
            "SELECT s.id, s.url, s.title, s.platform, s.external_item_id, s.comment_rss_url, s.source_label
             FROM sources s
             JOIN topic_sources ts ON ts.source_id = s.id
             WHERE ts.topic_id = ?1
             ORDER BY s.captured_at_ms DESC LIMIT 12",
        ) {
            if let Ok(rows) = stmt.query_map([&topic_id], |r| {
                Ok(ArticleCommentsTarget {
                    source_id: Some(r.get(0)?),
                    url: r.get(1)?,
                    title: Some(r.get(2)?),
                    platform: Some(r.get(3)?),
                    external_item_id: r.get(4)?,
                    comment_rss_url: r.get(5)?,
                    source_label: r.get(6)?,
                    search_hacker_news: false,
                })
            }) {
                for row in rows.flatten() {
                    out.push(row);
                }
            }
        }
        (hl, out)
    };

    if !allow_live {
        return Ok(payload(serde_json::json!({
            "ok": true,
            "scope": "topic",
            "topicId": topic_id,
            "headline": headline,
            "sources": [],
            "comments": [],
            "totalCount": 0,
            "fromCache": true,
            "fetchedAt": format_iso_utc(now_ms),
            "noticeCode": "cache_miss",
            "noticeMessage": "本地评论缓存未命中（只读缓存模式）",
        })));
    }

    let result = ingest_fetch_topic_discussions(
        &state.net,
        &topic_id,
        &headline,
        &targets,
        search_hn,
        RouteMode::Auto,
        now_ms,
    )
    .await;
    let serialized = serde_json::to_string(&result).unwrap_or_else(|_| "{}".to_string());
    {
        let db = state.db_lock();
        let _ = put_comment_cache(
            db.conn(),
            &CommentCacheRow {
                cache_key,
                scope_kind: "topic".to_string(),
                target_id: topic_id,
                payload_json: serialized.clone(),
                comment_count: i64::try_from(result.total_count).unwrap_or(0),
                fetched_at_ms: now_ms,
                expires_at_ms: now_ms + DEFAULT_COMMENT_CACHE_TTL_MS,
            },
        );
    }
    Ok(JsonPayloadDto {
        payload_json: serialized,
    })
}

/* ---------- TTS (SAPI / local / openai / edge) ---------- */

#[tauri::command]
pub async fn tts_synthesize_cmd(
    state: tauri::State<'_, AppState>,
    request_json: String,
) -> Result<JsonPayloadDto, String> {
    let req: TtsSynthesizeRequest = serde_json::from_str(&request_json).map_err(|e| e.to_string())?;
    let settings = read_tts_settings(&state);
    let local_key = tts_vault_ref("local")
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .map(|s| s.expose_secret().to_string());
    let cloud_key = tts_vault_ref("cloud")
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .map(|s| s.expose_secret().to_string());
    let res = synthesize_tts(
        &state.net,
        &req,
        &settings,
        local_key.as_deref(),
        cloud_key.as_deref(),
    )
    .await;
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub async fn tts_test_connection_cmd(
    state: tauri::State<'_, AppState>,
    engine: Option<String>,
    base_url: Option<String>,
    allow_lan: Option<bool>,
) -> Result<JsonPayloadDto, String> {
    let mut settings = read_tts_settings(&state);
    let eng = engine
        .as_deref()
        .or(settings.engine.as_deref())
        .unwrap_or("system")
        .to_string();
    if let Some(u) = base_url.filter(|s| !s.trim().is_empty()) {
        if eng == "local-tts" {
            settings.local_base_url = Some(u);
        } else if eng == "openai-tts" {
            settings.cloud_base_url = Some(u);
        }
    }
    if let Some(lan) = allow_lan {
        settings.allow_lan_local_tts = Some(lan);
    }
    let local_key = tts_vault_ref("local")
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .map(|s| s.expose_secret().to_string());
    let cloud_key = tts_vault_ref("cloud")
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .map(|s| s.expose_secret().to_string());
    let res = test_tts_connection(
        &state.net,
        &eng,
        &settings,
        local_key.as_deref(),
        cloud_key.as_deref(),
    )
    .await;
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn tts_save_api_key_cmd(
    state: tauri::State<'_, AppState>,
    scope: String,
    api_key: String,
) -> Result<JsonPayloadDto, String> {
    let key_ref = tts_vault_ref(&scope)?;
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        return Ok(payload(serde_json::json!({ "ok": false, "error": "API Key 不能为空" })));
    }
    state
        .vault
        .set_secret(&key_ref, &SecretString::new(trimmed))
        .map_err(|e| e.to_string())?;
    Ok(payload(serde_json::json!({ "ok": true, "masked": mask_key(trimmed) })))
}

#[tauri::command]
pub fn tts_delete_api_key_cmd(
    state: tauri::State<'_, AppState>,
    scope: String,
) -> Result<bool, String> {
    let key_ref = tts_vault_ref(&scope)?;
    state.vault.delete_secret(&key_ref).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn tts_get_status_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let has_local = tts_vault_ref("local")
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .is_some();
    let has_cloud = tts_vault_ref("cloud")
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .is_some();
    Ok(payload(serde_json::json!({
        "hasLocalKeyConfigured": has_local,
        "hasCloudKeyConfigured": has_cloud,
    })))
}

/* ---------- Zero-AI Local Evidence Copilot & Coverage Blindspots ---------- */

#[tauri::command]
pub fn copilot_list_sessions_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = db_list_copilot_sessions(db.conn(), 50).map_err(|e| e.to_string())?;
    let arr: Vec<Value> = rows
        .into_iter()
        .map(|s| {
            serde_json::json!({
                "id": s.id,
                "title": s.title,
                "scopeKind": s.scope_kind,
                "scopeEntityId": s.scope_entity_id,
                "scopeUrl": s.scope_url,
                "createdAt": format_iso_utc(s.created_at_ms),
                "updatedAt": format_iso_utc(s.updated_at_ms),
                "messageCount": s.message_count,
            })
        })
        .collect();
    Ok(payload(Value::Array(arr)))
}

#[tauri::command]
pub fn copilot_list_messages_cmd(
    state: tauri::State<'_, AppState>,
    session_id: String,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = db_list_copilot_msgs(db.conn(), &session_id).map_err(|e| e.to_string())?;
    let arr: Vec<Value> = rows
        .into_iter()
        .map(|m| {
            let citations: Value = serde_json::from_str(&m.citations_json).unwrap_or(Value::Array(vec![]));
            serde_json::json!({
                "id": m.id,
                "sessionId": m.session_id,
                "role": m.role,
                "mode": m.mode,
                "content": m.content,
                "citations": citations,
                "providerId": m.provider_id,
                "model": m.model,
                "status": m.status,
                "tokenBudget": m.token_budget,
                "tokensUsed": m.tokens_used,
                "usageEstimated": m.usage_estimated,
                "errorCode": m.error_code,
                "errorMessage": m.error_message,
                "createdAt": format_iso_utc(m.created_at_ms),
            })
        })
        .collect();
    Ok(payload(Value::Array(arr)))
}

#[tauri::command]
pub fn copilot_delete_session_cmd(
    state: tauri::State<'_, AppState>,
    session_id: String,
) -> Result<bool, String> {
    let db = state.db_lock();
    db_delete_copilot(db.conn(), &session_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn copilot_ask_local_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let v: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let query = v.get("query").and_then(Value::as_str).unwrap_or("").to_string();
    let scope_kind = v.get("scopeKind").and_then(Value::as_str).unwrap_or("query");
    let scope_entity_id = v.get("scopeEntityId").and_then(Value::as_str);
    let scope_url = v.get("scopeUrl").and_then(Value::as_str);
    let selection_text = v.get("selectionText").and_then(Value::as_str).map(ToOwned::to_owned);
    let session_id = v.get("sessionId").and_then(Value::as_str);
    let now_ms = now_unix_ms();

    let db = state.db_lock();
    let session = ensure_copilot_session(
        db.conn(),
        session_id,
        &query,
        scope_kind,
        scope_entity_id,
        scope_url,
        now_ms,
    )
    .map_err(|e| e.to_string())?;

    let _ = append_copilot_message(
        db.conn(),
        &session.id,
        "user",
        "local_evidence",
        &query,
        "[]",
        "local",
        "deterministic-rules",
        "completed",
        now_ms,
    );

    let result = ask_local_library(
        db.conn(),
        &LibraryQaInput {
            query,
            scope_kind: Some(scope_kind.to_string()),
            scope_entity_id: scope_entity_id.map(ToOwned::to_owned),
            scope_url: scope_url.map(ToOwned::to_owned),
            selection_text,
        },
        now_ms,
    );
    let citations_json = serde_json::to_string(&result.citations).unwrap_or_else(|_| "[]".to_string());
    let msg = append_copilot_message(
        db.conn(),
        &session.id,
        "assistant",
        "local_evidence",
        &result.answer,
        &citations_json,
        "local",
        "deterministic-rules",
        "completed",
        now_ms + 1,
    )
    .map_err(|e| e.to_string())?;

    Ok(payload(serde_json::json!({
        "ok": true,
        "session": {
            "id": session.id,
            "title": session.title,
            "scopeKind": session.scope_kind,
            "scopeEntityId": session.scope_entity_id,
            "scopeUrl": session.scope_url,
            "createdAt": format_iso_utc(session.created_at_ms),
            "updatedAt": format_iso_utc(now_ms + 1),
        },
        "message": {
            "id": msg.id,
            "sessionId": msg.session_id,
            "role": msg.role,
            "mode": msg.mode,
            "content": msg.content,
            "citations": result.citations,
            "providerId": msg.provider_id,
            "model": msg.model,
            "status": msg.status,
            "tokenBudget": 0,
            "tokensUsed": 0,
            "usageEstimated": false,
            "createdAt": format_iso_utc(msg.created_at_ms),
        },
        "result": result,
    })))
}

#[tauri::command]
pub fn get_topic_coverage_cmd(
    state: tauri::State<'_, AppState>,
    topic_id: String,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let cov = get_topic_coverage(db.conn(), &topic_id, now_unix_ms());
    Ok(payload(
        cov.and_then(|c| serde_json::to_value(c).ok())
            .unwrap_or(Value::Null),
    ))
}
