#![forbid(unsafe_code)]
//! M3 R19 topic dossiers, Typst PDF, zero-JS broadsheet HTML, Markdown Vault,
//! SiYuan loopback direct push, 3:4 PNG cards, and Backup v4 export/import commands.

use std::fs;
use std::path::PathBuf;

use gn_db::repo::backup_v4::{export_backup_v4_to_file, import_backup_json};
use gn_db::repo::dossiers::{
    add_dossier_item, build_dossier_packet_json, create_dossier, delete_dossier, get_dossier,
    list_dossier_drafts, list_dossiers, remove_dossier_item, reorder_dossier_items, update_dossier,
    update_dossier_item_note, AddDossierItemParams, CreateDossierParams, DossierFilter,
    UpdateDossierParams,
};
use gn_domain::{SecretString, VaultSecretRef};
use gn_export::{
    compile_article_pdf, compile_broadsheet_pdf, export_dossier_to_siyuan,
    export_markdown_to_vault, list_siyuan_notebooks, render_broadsheet_html,
    sanitize_windows_filename, save_png_cards, save_text_file_atomic, test_siyuan_connection,
    BroadsheetArticleInput, BroadsheetExportKind, BroadsheetHtmlRequest, BroadsheetSectionEntry,
    PdfArticleBlock, PdfArticleInput, PngCardInput, VaultExportConfig, VaultExportRequest,
    DEFAULT_SIYUAN_BASE_URL,
};
use gn_ingest::sources::helpers::now_unix_ms;
use gn_vault::SecretVault;
use serde_json::Value;

use crate::dto::JsonPayloadDto;
use crate::state::{format_iso_utc, AppState};

fn payload(v: Value) -> JsonPayloadDto {
    JsonPayloadDto {
        payload_json: v.to_string(),
    }
}

fn read_settings_json(state: &AppState) -> Option<String> {
    fs::read_to_string(&state.settings_path).ok()
}

fn read_vault_config(state: &AppState) -> VaultExportConfig {
    let Some(raw) = read_settings_json(state) else {
        return VaultExportConfig::default();
    };
    let Ok(root) = serde_json::from_str::<Value>(&raw) else {
        return VaultExportConfig::default();
    };
    let Some(v) = root.get("vault") else {
        return VaultExportConfig::default();
    };
    VaultExportConfig {
        directory: v.get("directory").and_then(Value::as_str).unwrap_or("").to_string(),
        layout: v.get("layout").and_then(Value::as_str).unwrap_or("subfolders").to_string(),
        articles_dir: v.get("articlesDir").and_then(Value::as_str).unwrap_or("Articles").to_string(),
        briefings_dir: v.get("briefingsDir").and_then(Value::as_str).unwrap_or("Briefings").to_string(),
        topics_dir: v.get("topicsDir").and_then(Value::as_str).unwrap_or("Topics").to_string(),
        dossiers_dir: v.get("dossiersDir").and_then(Value::as_str).map(ToOwned::to_owned),
        conflict_policy: v.get("conflictPolicy").and_then(Value::as_str).unwrap_or("update-owned").to_string(),
    }
}

fn read_siyuan_base_url(state: &AppState, override_url: Option<&str>) -> String {
    if let Some(u) = override_url.map(str::trim).filter(|s| !s.is_empty()) {
        return u.to_string();
    }
    if let Some(raw) = read_settings_json(state) {
        if let Ok(root) = serde_json::from_str::<Value>(&raw) {
            if let Some(u) = root
                .get("vault")
                .and_then(|v| v.get("siyuan"))
                .and_then(|s| s.get("baseUrl"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                return u.to_string();
            }
        }
    }
    DEFAULT_SIYUAN_BASE_URL.to_string()
}

fn siyuan_vault_ref() -> Result<VaultSecretRef, String> {
    VaultSecretRef::parse("siyuan-api-token").map_err(|e| e.to_string())
}

fn dossier_to_json(d: &gn_db::repo::dossiers::TopicDossierRow) -> Value {
    serde_json::json!({
        "id": d.id,
        "title": d.title,
        "angleNote": d.angle_note,
        "targetPlatform": d.target_platform,
        "status": d.status,
        "tags": d.tags,
        "draftMarkdown": d.draft_markdown,
        "createdAt": format_iso_utc(d.created_at_ms),
        "updatedAt": format_iso_utc(d.updated_at_ms),
    })
}

fn item_to_json(i: &gn_db::repo::dossiers::DossierItemRow) -> Value {
    serde_json::json!({
        "id": i.id,
        "dossierId": i.dossier_id,
        "itemKind": i.item_kind,
        "entityId": i.entity_id,
        "title": i.title,
        "url": i.url,
        "excerpt": i.excerpt,
        "userNote": i.user_note,
        "sortOrder": i.sort_order,
        "addedAt": format_iso_utc(i.added_at_ms),
    })
}

/* ---------- R19 Topic Dossiers ---------- */

#[tauri::command]
pub fn dossier_list_cmd(
    state: tauri::State<'_, AppState>,
    filter_json: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let v = filter_json
        .as_deref()
        .and_then(|s| serde_json::from_str::<Value>(s).ok())
        .unwrap_or(Value::Null);
    let filter = DossierFilter {
        status: v.get("status").and_then(Value::as_str).map(ToOwned::to_owned),
        target_platform: v.get("targetPlatform").and_then(Value::as_str).map(ToOwned::to_owned),
        query: v.get("query").and_then(Value::as_str).map(ToOwned::to_owned),
        limit: v.get("limit").and_then(Value::as_u64).unwrap_or(100) as usize,
    };
    let db = state.db_lock();
    let rows = list_dossiers(db.conn(), &filter).map_err(|e| e.to_string())?;
    let arr: Vec<Value> = rows
        .into_iter()
        .map(|s| {
            serde_json::json!({
                "id": s.dossier.id,
                "title": s.dossier.title,
                "angleNote": s.dossier.angle_note,
                "targetPlatform": s.dossier.target_platform,
                "status": s.dossier.status,
                "tags": s.dossier.tags,
                "draftMarkdown": s.dossier.draft_markdown,
                "createdAt": format_iso_utc(s.dossier.created_at_ms),
                "updatedAt": format_iso_utc(s.dossier.updated_at_ms),
                "itemCount": s.item_count,
                "topicCount": s.topic_count,
                "savedCount": s.saved_count,
                "highlightCount": s.highlight_count,
                "noteCount": s.note_count,
                "draftCount": s.draft_count,
            })
        })
        .collect();
    Ok(payload(Value::Array(arr)))
}

#[tauri::command]
pub fn dossier_get_cmd(
    state: tauri::State<'_, AppState>,
    dossier_id: String,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let row = get_dossier(db.conn(), &dossier_id).map_err(|e| e.to_string())?;
    Ok(payload(row.as_ref().map(dossier_to_json).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn dossier_create_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let v: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let tags = v
        .get("tags")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(ToOwned::to_owned)
                .collect()
        })
        .unwrap_or_default();
    let db = state.db_lock();
    let row = create_dossier(
        db.conn(),
        &CreateDossierParams {
            title: v.get("title").and_then(Value::as_str).unwrap_or("").to_string(),
            angle_note: v.get("angleNote").and_then(Value::as_str).map(ToOwned::to_owned),
            target_platform: v.get("targetPlatform").and_then(Value::as_str).map(ToOwned::to_owned),
            status: v.get("status").and_then(Value::as_str).map(ToOwned::to_owned),
            tags,
            draft_markdown: v.get("draftMarkdown").and_then(Value::as_str).map(ToOwned::to_owned),
            now_ms: now_unix_ms(),
        },
    )
    .map_err(|e| e.to_string())?;
    Ok(payload(dossier_to_json(&row)))
}

#[tauri::command]
pub fn dossier_update_cmd(
    state: tauri::State<'_, AppState>,
    dossier_id: String,
    patch_json: String,
) -> Result<JsonPayloadDto, String> {
    let v: Value = serde_json::from_str(&patch_json).map_err(|e| e.to_string())?;
    let tags = v.get("tags").and_then(Value::as_array).map(|arr| {
        arr.iter()
            .filter_map(Value::as_str)
            .map(ToOwned::to_owned)
            .collect()
    });
    let db = state.db_lock();
    let row = update_dossier(
        db.conn(),
        &dossier_id,
        &UpdateDossierParams {
            title: v.get("title").and_then(Value::as_str).map(ToOwned::to_owned),
            angle_note: v.get("angleNote").and_then(Value::as_str).map(ToOwned::to_owned),
            target_platform: v.get("targetPlatform").and_then(Value::as_str).map(ToOwned::to_owned),
            status: v.get("status").and_then(Value::as_str).map(ToOwned::to_owned),
            tags,
            draft_markdown: v.get("draftMarkdown").and_then(Value::as_str).map(ToOwned::to_owned),
            now_ms: now_unix_ms(),
        },
    )
    .map_err(|e| e.to_string())?;
    Ok(payload(row.as_ref().map(dossier_to_json).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn dossier_delete_cmd(
    state: tauri::State<'_, AppState>,
    dossier_id: String,
) -> Result<bool, String> {
    let db = state.db_lock();
    delete_dossier(db.conn(), &dossier_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn dossier_add_item_cmd(
    state: tauri::State<'_, AppState>,
    dossier_id: String,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let v: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let db = state.db_lock();
    let item = add_dossier_item(
        db.conn(),
        &dossier_id,
        &AddDossierItemParams {
            item_kind: v.get("itemKind").and_then(Value::as_str).unwrap_or("note").to_string(),
            entity_id: v.get("entityId").and_then(Value::as_str).unwrap_or("").to_string(),
            title: v.get("title").and_then(Value::as_str).unwrap_or("").to_string(),
            url: v.get("url").and_then(Value::as_str).map(ToOwned::to_owned),
            excerpt: v.get("excerpt").and_then(Value::as_str).map(ToOwned::to_owned),
            user_note: v.get("userNote").and_then(Value::as_str).map(ToOwned::to_owned),
            now_ms: now_unix_ms(),
        },
    )
    .map_err(|e| e.to_string())?;
    Ok(payload(item.as_ref().map(item_to_json).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn dossier_remove_item_cmd(
    state: tauri::State<'_, AppState>,
    dossier_id: String,
    item_id: String,
) -> Result<bool, String> {
    let db = state.db_lock();
    remove_dossier_item(db.conn(), &dossier_id, &item_id, now_unix_ms()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn dossier_reorder_items_cmd(
    state: tauri::State<'_, AppState>,
    dossier_id: String,
    item_ids: Vec<String>,
) -> Result<bool, String> {
    let db = state.db_lock();
    reorder_dossier_items(db.conn(), &dossier_id, &item_ids, now_unix_ms())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn dossier_update_item_note_cmd(
    state: tauri::State<'_, AppState>,
    dossier_id: String,
    item_id: String,
    user_note: String,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let item = update_dossier_item_note(db.conn(), &dossier_id, &item_id, &user_note, now_unix_ms())
        .map_err(|e| e.to_string())?;
    Ok(payload(item.as_ref().map(item_to_json).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn dossier_get_packet_cmd(
    state: tauri::State<'_, AppState>,
    dossier_id: String,
) -> Result<Option<JsonPayloadDto>, String> {
    let db = state.db_lock();
    let packet = build_dossier_packet_json(db.conn(), &dossier_id, now_unix_ms())
        .map_err(|e| e.to_string())?;
    Ok(packet.map(|p| JsonPayloadDto { payload_json: p }))
}

#[tauri::command]
pub fn dossier_list_drafts_cmd(
    state: tauri::State<'_, AppState>,
    dossier_id: String,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let rows = list_dossier_drafts(db.conn(), &dossier_id).map_err(|e| e.to_string())?;
    let arr: Vec<Value> = rows
        .into_iter()
        .map(|dr| {
            serde_json::json!({
                "id": dr.id,
                "dossierId": dr.dossier_id,
                "mode": dr.mode,
                "targetPlatform": dr.target_platform,
                "providerId": dr.provider_id,
                "providerKind": dr.provider_kind,
                "model": dr.model,
                "status": dr.status,
                "tokenBudget": dr.token_budget,
                "tokensUsed": dr.tokens_used,
                "usageEstimated": dr.usage_estimated,
                "payloadJson": dr.payload_json,
                "errorCode": dr.error_code,
                "errorMessage": dr.error_message,
                "startedAt": format_iso_utc(dr.started_at_ms),
                "completedAt": dr.completed_at_ms.map(format_iso_utc),
                "durationMs": dr.duration_ms,
            })
        })
        .collect();
    Ok(payload(Value::Array(arr)))
}

/* ---------- Typst PDF & Broadsheet HTML ---------- */

#[tauri::command]
pub fn export_article_pdf_cmd(
    state: tauri::State<'_, AppState>,
    input_json: String,
) -> Result<JsonPayloadDto, String> {
    let v: Value = serde_json::from_str(&input_json).map_err(|e| e.to_string())?;
    let title = v.get("title").and_then(Value::as_str).unwrap_or("GlassNews Article").to_string();
    let subtitle = v.get("subtitle").and_then(Value::as_str).map(ToOwned::to_owned);
    let source_url = v.get("sourceUrl").and_then(Value::as_str).map(ToOwned::to_owned);
    let paper_theme = v.get("paperTheme").and_then(Value::as_str).map(ToOwned::to_owned);
    let blocks: Vec<PdfArticleBlock> = v
        .get("blocks")
        .and_then(|b| serde_json::from_value(b.clone()).ok())
        .unwrap_or_default();

    let pdf_bytes = match compile_article_pdf(&PdfArticleInput {
        title: title.clone(),
        subtitle,
        source_url,
        paper_theme,
        blocks,
    }) {
        Ok(b) => b,
        Err(err) => return Ok(payload(serde_json::json!({ "ok": false, "error": err }))),
    };

    let target_path: PathBuf = match v
        .get("filePath")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(p) => PathBuf::from(p),
        None => {
            let safe = sanitize_windows_filename(&title, "glassnews-article");
            let picked = rfd::FileDialog::new()
                .set_file_name(format!("{safe}.pdf"))
                .add_filter("PDF", &["pdf"])
                .save_file();
            match picked {
                Some(p) => p,
                None => {
                    // If dialog canceled by user, report canceled cleanly.
                    return Ok(payload(serde_json::json!({
                        "ok": false,
                        "canceled": true,
                        "error": "已取消保存"
                    })));
                }
            }
        }
    };

    if let Some(parent) = target_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = &state.data_dir;
    if let Err(e) = fs::write(&target_path, &pdf_bytes) {
        return Ok(payload(serde_json::json!({ "ok": false, "error": e.to_string() })));
    }
    Ok(payload(serde_json::json!({
        "ok": true,
        "filePath": target_path.to_string_lossy(),
        "bytes": pdf_bytes.len(),
    })))
}

#[tauri::command]
pub fn export_broadsheet_html_cmd(
    state: tauri::State<'_, AppState>,
    request_json: String,
) -> Result<JsonPayloadDto, String> {
    let v: Value = serde_json::from_str(&request_json).map_err(|e| e.to_string())?;
    let kind_str = v.get("kind").and_then(Value::as_str).unwrap_or("daily");
    let kind = match kind_str {
        "weekly" => BroadsheetExportKind::Weekly,
        "article" => BroadsheetExportKind::Article,
        _ => BroadsheetExportKind::Daily,
    };
    let paper_theme = v.get("paperTheme").and_then(Value::as_str).map(ToOwned::to_owned);
    let language = v.get("language").and_then(Value::as_str).map(ToOwned::to_owned);
    let include_deep_link = v.get("includeDeepLink").and_then(Value::as_bool).unwrap_or(true);

    let (title, subtitle, entries, article) = {
        let db = state.db_lock();
        if kind == BroadsheetExportKind::Article {
            let url = v.get("articleUrl").and_then(Value::as_str).unwrap_or("");
            let cached = gn_db::repo::article_cache::get_article_cache_by_url(db.conn(), url)
                .ok()
                .flatten();
            let art_title = cached
                .as_ref()
                .map(|c| c.title.clone())
                .unwrap_or_else(|| "GlassNews 精读文章".to_string());
            let paragraphs: Vec<String> = cached
                .as_ref()
                .map(|c| {
                    c.plain_text
                        .split("\n\n")
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(ToOwned::to_owned)
                        .collect()
                })
                .unwrap_or_default();
            (
                art_title.clone(),
                cached.as_ref().and_then(|c| c.site_name.clone()).unwrap_or_default(),
                Vec::new(),
                Some(BroadsheetArticleInput {
                    title: art_title,
                    subtitle: cached.and_then(|c| c.byline),
                    paragraphs,
                    source_url: if url.is_empty() { None } else { Some(url.to_string()) },
                }),
            )
        } else {
            let topics = gn_db::repo::topics::list_topics_for_view(db.conn(), None, 20)
                .unwrap_or_default();
            let entries: Vec<BroadsheetSectionEntry> = topics
                .into_iter()
                .map(|t| BroadsheetSectionEntry {
                    title: t.headline,
                    meta: format!("{} · 热度 {:.0}", t.category, t.heat_index),
                    summary: t.neutral_summary,
                    url: None,
                })
                .collect();
            let label = if kind == BroadsheetExportKind::Weekly {
                "GlassNews 七日周报"
            } else {
                "GlassNews 今日编辑大报"
            };
            (label.to_string(), format_iso_utc(now_unix_ms()), entries, None)
        }
    };

    let res = render_broadsheet_html(&BroadsheetHtmlRequest {
        kind,
        title,
        subtitle,
        paper_theme,
        language,
        include_deep_link,
        deep_link: None,
        entries,
        article,
    });
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn export_broadsheet_pdf_cmd(
    state: tauri::State<'_, AppState>,
    request_json: String,
) -> Result<JsonPayloadDto, String> {
    let v: Value = serde_json::from_str(&request_json).map_err(|e| e.to_string())?;
    let paper_theme = v.get("paperTheme").and_then(Value::as_str);
    let entries: Vec<(String, String, String)> = {
        let db = state.db_lock();
        gn_db::repo::topics::list_topics_for_view(db.conn(), None, 20)
            .unwrap_or_default()
            .into_iter()
            .map(|t| {
                (
                    t.headline,
                    format!("{} · 热度 {:.0}", t.category, t.heat_index),
                    t.neutral_summary,
                )
            })
            .collect()
    };
    let headline = "GlassNews 编辑大报";
    let subtitle = format_iso_utc(now_unix_ms());
    let pdf_bytes = match compile_broadsheet_pdf(headline, &subtitle, &entries, paper_theme) {
        Ok(b) => b,
        Err(err) => return Ok(payload(serde_json::json!({ "ok": false, "error": err }))),
    };
    let target_path = match v
        .get("filePath")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(p) => PathBuf::from(p),
        None => match rfd::FileDialog::new()
            .set_file_name("glassnews-broadsheet.pdf")
            .add_filter("PDF", &["pdf"])
            .save_file()
        {
            Some(p) => p,
            None => return Ok(payload(serde_json::json!({ "ok": false, "error": "已取消保存" }))),
        },
    };
    if let Err(e) = fs::write(&target_path, &pdf_bytes) {
        return Ok(payload(serde_json::json!({ "ok": false, "error": e.to_string() })));
    }
    Ok(payload(serde_json::json!({
        "ok": true,
        "filePath": target_path.to_string_lossy(),
        "bytes": pdf_bytes.len(),
    })))
}

/* ---------- Vault, Save-As, and 3:4 PNG Cards ---------- */

#[tauri::command]
pub fn vault_pick_directory_cmd() -> Result<JsonPayloadDto, String> {
    match rfd::FileDialog::new().pick_folder() {
        Some(dir) => Ok(payload(serde_json::json!({
            "ok": true,
            "canceled": false,
            "directory": dir.to_string_lossy(),
        }))),
        None => Ok(payload(serde_json::json!({
            "ok": false,
            "canceled": true,
        }))),
    }
}

#[tauri::command]
pub fn vault_export_markdown_cmd(
    state: tauri::State<'_, AppState>,
    request_json: String,
) -> Result<JsonPayloadDto, String> {
    let req: VaultExportRequest = serde_json::from_str(&request_json).map_err(|e| e.to_string())?;
    let cfg = read_vault_config(&state);
    let res = export_markdown_to_vault(&req, &cfg);
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub fn vault_save_as_markdown_cmd(
    title: String,
    markdown: String,
    suggested_filename: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let stem = sanitize_windows_filename(
        suggested_filename.as_deref().unwrap_or(&title),
        "glassnews-note",
    );
    let Some(path) = rfd::FileDialog::new()
        .set_file_name(format!("{stem}.md"))
        .add_filter("Markdown", &["md"])
        .save_file()
    else {
        return Ok(payload(serde_json::json!({ "ok": false, "canceled": true })));
    };
    match save_text_file_atomic(&path, &markdown) {
        Ok(()) => Ok(payload(serde_json::json!({
            "ok": true,
            "canceled": false,
            "filePath": path.to_string_lossy(),
            "action": "saved-as",
        }))),
        Err(err) => Ok(payload(serde_json::json!({ "ok": false, "error": err }))),
    }
}

#[tauri::command]
pub fn save_text_file_cmd(
    title: String,
    content: String,
    suggested_filename: String,
    filter_name: String,
    extensions: Vec<String>,
) -> Result<JsonPayloadDto, String> {
    let mut dialog = rfd::FileDialog::new()
        .set_title(&title)
        .set_file_name(&suggested_filename);
    if !extensions.is_empty() {
        let ext_refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
        dialog = dialog.add_filter(&filter_name, &ext_refs);
    }
    let Some(path) = dialog.save_file() else {
        return Ok(payload(serde_json::json!({ "ok": false, "canceled": true })));
    };
    match save_text_file_atomic(&path, &content) {
        Ok(()) => Ok(payload(serde_json::json!({
            "ok": true,
            "canceled": false,
            "filePath": path.to_string_lossy(),
            "action": "saved-as",
        }))),
        Err(err) => Ok(payload(serde_json::json!({ "ok": false, "error": err }))),
    }
}

#[tauri::command]
pub fn save_png_cards_cmd(
    folder_hint: String,
    cards_json: String,
) -> Result<JsonPayloadDto, String> {
    let cards: Vec<PngCardInput> = serde_json::from_str(&cards_json).map_err(|e| e.to_string())?;
    let Some(dir) = rfd::FileDialog::new()
        .set_title(&folder_hint)
        .pick_folder()
    else {
        return Ok(payload(serde_json::json!({
            "ok": false,
            "canceled": true,
            "savedCount": 0,
            "files": [],
        })));
    };
    let res = save_png_cards(&dir, &cards);
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

/* ---------- SiYuan Loopback Direct Push ---------- */

#[tauri::command]
pub fn siyuan_save_token_cmd(
    state: tauri::State<'_, AppState>,
    token: String,
) -> Result<JsonPayloadDto, String> {
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return Ok(payload(serde_json::json!({ "ok": false, "error": "思源 API Token 不能为空" })));
    }
    let key_ref = siyuan_vault_ref()?;
    state
        .vault
        .set_secret(&key_ref, &SecretString::new(trimmed))
        .map_err(|e| e.to_string())?;
    let chars: Vec<char> = trimmed.chars().collect();
    let masked = if chars.len() <= 8 {
        "••••".to_string()
    } else {
        let head: String = chars.iter().take(4).collect();
        let tail: String = chars.iter().rev().take(4).rev().collect();
        format!("{head}••••{tail}")
    };
    Ok(payload(serde_json::json!({ "ok": true, "masked": masked })))
}

#[tauri::command]
pub fn siyuan_delete_token_cmd(state: tauri::State<'_, AppState>) -> Result<bool, String> {
    let key_ref = siyuan_vault_ref()?;
    state.vault.delete_secret(&key_ref).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn siyuan_test_connection_cmd(
    state: tauri::State<'_, AppState>,
    base_url: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let url = read_siyuan_base_url(&state, base_url.as_deref());
    let token = siyuan_vault_ref()
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .map(|s| s.expose_secret().to_string());
    let res = test_siyuan_connection(&url, token.as_deref()).await;
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

#[tauri::command]
pub async fn siyuan_list_notebooks_cmd(
    state: tauri::State<'_, AppState>,
    base_url: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let url = read_siyuan_base_url(&state, base_url.as_deref());
    let token = siyuan_vault_ref()
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .map(|s| s.expose_secret().to_string());
    match list_siyuan_notebooks(&url, token.as_deref()).await {
        Ok(notebooks) => Ok(payload(serde_json::json!({ "ok": true, "notebooks": notebooks }))),
        Err(err) => Ok(payload(serde_json::json!({ "ok": false, "notebooks": [], "error": err }))),
    }
}

#[tauri::command]
pub async fn siyuan_export_dossier_cmd(
    state: tauri::State<'_, AppState>,
    dossier_id: String,
    markdown: Option<String>,
    base_url: Option<String>,
    notebook_id: Option<String>,
    base_path: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let (title, md) = {
        let db = state.db_lock();
        let Some(d) = get_dossier(db.conn(), &dossier_id).map_err(|e| e.to_string())? else {
            return Ok(payload(serde_json::json!({ "ok": false, "error": "选题单不存在" })));
        };
        let body = markdown.filter(|s| !s.trim().is_empty()).unwrap_or(d.draft_markdown);
        (d.title, body)
    };
    let url = read_siyuan_base_url(&state, base_url.as_deref());
    let nb_id = notebook_id.unwrap_or_default();
    let token = siyuan_vault_ref()
        .ok()
        .and_then(|r| state.vault.get_secret(&r).ok().flatten())
        .map(|s| s.expose_secret().to_string());
    let res = export_dossier_to_siyuan(
        &url,
        token.as_deref(),
        &nb_id,
        base_path.as_deref(),
        &title,
        &md,
    )
    .await;
    Ok(payload(serde_json::to_value(res).unwrap_or(Value::Null)))
}

/* ---------- Backup v4 Export / Import ---------- */

#[tauri::command]
pub fn backup_export_file_cmd(
    state: tauri::State<'_, AppState>,
    file_path: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let target: PathBuf = match file_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) => PathBuf::from(p),
        None => match rfd::FileDialog::new()
            .set_file_name("glassnews-backup-v4.json")
            .add_filter("GlassNews Backup v4", &["json"])
            .save_file()
        {
            Some(p) => p,
            None => return Ok(payload(serde_json::json!({ "ok": false, "canceled": true }))),
        },
    };
    let settings = read_settings_json(&state);
    let db = state.db_lock();
    match export_backup_v4_to_file(
        db.conn(),
        settings.as_deref(),
        env!("CARGO_PKG_VERSION"),
        &target,
        now_unix_ms(),
    ) {
        Ok((bytes, counts)) => Ok(payload(serde_json::json!({
            "ok": true,
            "canceled": false,
            "filePath": target.to_string_lossy(),
            "bytes": bytes,
            "counts": counts,
        }))),
        Err(e) => Ok(payload(serde_json::json!({ "ok": false, "error": e.to_string() }))),
    }
}

#[tauri::command]
pub fn backup_import_file_cmd(
    state: tauri::State<'_, AppState>,
    file_path: Option<String>,
) -> Result<JsonPayloadDto, String> {
    let target: PathBuf = match file_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) => PathBuf::from(p),
        None => match rfd::FileDialog::new()
            .add_filter("GlassNews Backup", &["json"])
            .pick_file()
        {
            Some(p) => p,
            None => return Ok(payload(serde_json::json!({ "ok": false, "canceled": true }))),
        },
    };
    let raw = match fs::read_to_string(&target) {
        Ok(s) => s,
        Err(e) => return Ok(payload(serde_json::json!({ "ok": false, "error": e.to_string() }))),
    };
    let outcome = {
        let mut db = state.db_lock();
        import_backup_json(db.conn_mut(), &raw, now_unix_ms())
    };
    match outcome {
        Ok(res) => {
            if let Some(settings_json) = res.sanitized_settings_json.as_deref() {
                let _ = save_text_file_atomic(&state.settings_path, settings_json);
            }
            Ok(payload(serde_json::json!({
                "ok": true,
                "canceled": false,
                "filePath": target.to_string_lossy(),
                "restoredAt": res.restored_at,
                "counts": res.counts,
                "rolledBack": false,
            })))
        }
        Err(e) => Ok(payload(serde_json::json!({
            "ok": false,
            "rolledBack": true,
            "error": e.to_string(),
        }))),
    }
}
