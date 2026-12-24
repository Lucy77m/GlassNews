#![forbid(unsafe_code)]
//! M3 temporary cert-pinned LAN HTTPS transfer & `.gnxfer` encrypted migration commands.

use std::fs;

use gn_db::repo::backup_v4::{build_backup_v4, import_backup_json, strip_secrets_deep};
use gn_ingest::sources::helpers::now_unix_ms;
use gn_sync::{
    decode_gnxfer_package, encode_gnxfer_package, start_lan_transfer_server,
    GnxferCredentialSnapshot, GnxferPayload, LocalSyncEntityRecord, LocalSyncEnvelope,
    LAN_TRANSFER_DEFAULT_TTL_MS,
};
use serde_json::Value;

use crate::dto::JsonPayloadDto;
use crate::state::{format_iso_utc, AppState};

fn payload(v: Value) -> JsonPayloadDto {
    JsonPayloadDto {
        payload_json: v.to_string(),
    }
}

fn build_local_sync_envelope(state: &AppState, now_ms: i64) -> LocalSyncEnvelope {
    let now_iso = format_iso_utc(now_ms);
    let mut entities = Vec::new();
    let db = state.db_lock();
    if let Ok(hls) = gn_db::repo::highlights::list_highlights(
        db.conn(),
        &gn_db::repo::highlights::HighlightFilter {
            limit: 500,
            ..Default::default()
        },
    ) {
        for hl in hls {
            entities.push(LocalSyncEntityRecord {
                kind: "highlight".to_string(),
                id: hl.id.clone(),
                updated_at: format_iso_utc(hl.updated_at_ms),
                deleted_at: None,
                device_id: "desktop-rust".to_string(),
                payload: serde_json::json!({
                    "articleUrl": hl.article_url,
                    "articleTitle": hl.article_title,
                    "quoteText": hl.quote_text,
                    "color": hl.color,
                    "category": hl.category,
                    "note": hl.note,
                }),
            });
        }
    }
    if let Ok(dossiers) = gn_db::repo::dossiers::list_dossiers(
        db.conn(),
        &gn_db::repo::dossiers::DossierFilter::default(),
    ) {
        for d in dossiers {
            entities.push(LocalSyncEntityRecord {
                kind: "dossier".to_string(),
                id: d.dossier.id.clone(),
                updated_at: format_iso_utc(d.dossier.updated_at_ms),
                deleted_at: None,
                device_id: "desktop-rust".to_string(),
                payload: serde_json::json!({
                    "title": d.dossier.title,
                    "angleNote": d.dossier.angle_note,
                    "targetPlatform": d.dossier.target_platform,
                    "status": d.dossier.status,
                    "tags": d.dossier.tags,
                    "draftMarkdown": d.dossier.draft_markdown,
                }),
            });
        }
    }
    LocalSyncEnvelope {
        schema: 1,
        device_id: "desktop-rust".to_string(),
        exported_at: now_iso,
        entities,
        tombstones: Vec::new(),
    }
}

#[tauri::command]
pub async fn lan_transfer_start_session_cmd(
    state: tauri::State<'_, AppState>,
) -> Result<JsonPayloadDto, String> {
    {
        let mut guard = state.lan_lock();
        if let Some(mut prev) = guard.take() {
            prev.stop();
        }
    }
    let now_ms = now_unix_ms();
    let envelope = build_local_sync_envelope(&state, now_ms);
    match start_lan_transfer_server(None, envelope, now_ms, LAN_TRANSFER_DEFAULT_TTL_MS).await {
        Ok(handle) => {
            let info = handle.info.clone();
            {
                let mut guard = state.lan_lock();
                *guard = Some(handle);
            }
            Ok(payload(serde_json::json!({
                "ok": true,
                "session": info,
            })))
        }
        Err(err) => Ok(payload(serde_json::json!({
            "ok": false,
            "error": err,
        }))),
    }
}

#[tauri::command]
pub fn lan_transfer_stop_session_cmd(state: tauri::State<'_, AppState>) -> Result<bool, String> {
    let mut guard = state.lan_lock();
    if let Some(mut handle) = guard.take() {
        handle.stop();
    }
    Ok(true)
}

#[tauri::command]
pub fn lan_transfer_status_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let now_ms = now_unix_ms();
    let mut guard = state.lan_lock();
    if let Some(handle) = guard.as_ref() {
        if now_ms >= handle.expires_at_ms {
            if let Some(mut expired) = guard.take() {
                expired.stop();
            }
            return Ok(payload(serde_json::json!({ "active": false, "syncCount": 0 })));
        }
        return Ok(payload(serde_json::json!({
            "active": true,
            "session": handle.info,
            "syncCount": handle.sync_count(),
        })));
    }
    Ok(payload(serde_json::json!({ "active": false, "syncCount": 0 })))
}

#[tauri::command]
pub fn lan_transfer_export_gnxfer_cmd(
    state: tauri::State<'_, AppState>,
    passphrase: String,
    include_credentials: Option<bool>,
) -> Result<JsonPayloadDto, String> {
    let now_ms = now_unix_ms();
    let include_creds = include_credentials.unwrap_or(false);
    let settings_raw = fs::read_to_string(&state.settings_path).ok();
    let backup = {
        let db = state.db_lock();
        build_backup_v4(
            db.conn(),
            settings_raw.as_deref(),
            env!("CARGO_PKG_VERSION"),
            now_ms,
        )
        .map_err(|e| e.to_string())?
    };
    let clean_settings = settings_raw
        .as_deref()
        .and_then(|s| serde_json::from_str::<Value>(s).ok())
        .map(|v| strip_secrets_deep(&v));
    let backup_val = serde_json::to_value(&backup).unwrap_or(Value::Null);
    let clean_data = strip_secrets_deep(&serde_json::json!({ "backupV4": backup_val }));
    let gnxfer = GnxferPayload {
        schema: 1,
        exported_at: format_iso_utc(now_ms),
        source: Some("desktop".to_string()),
        settings: clean_settings,
        data: Some(clean_data),
        credentials: if include_creds {
            Some(GnxferCredentialSnapshot::default())
        } else {
            None
        },
    };
    match encode_gnxfer_package(&gnxfer, &passphrase, include_creds) {
        Ok(pkg) => Ok(payload(serde_json::json!({
            "ok": true,
            "packageText": pkg,
            "byteSize": pkg.len(),
            "includeCredentials": include_creds,
        }))),
        Err(err) => Ok(payload(serde_json::json!({
            "ok": false,
            "byteSize": 0,
            "error": err,
        }))),
    }
}

#[tauri::command]
pub fn lan_transfer_import_gnxfer_cmd(
    state: tauri::State<'_, AppState>,
    package_text: String,
    passphrase: String,
) -> Result<JsonPayloadDto, String> {
    let decoded = match decode_gnxfer_package(&package_text, &passphrase) {
        Ok(p) => p,
        Err(err) => return Ok(payload(serde_json::json!({ "ok": false, "error": err }))),
    };
    let now_ms = now_unix_ms();
    let mut backup_imported = false;
    let mut imported_record_count = 0_usize;
    if let Some(backup_val) = decoded.data.as_ref().and_then(|d| d.get("backupV4")) {
        if let Ok(raw) = serde_json::to_string(backup_val) {
            let mut db = state.db_lock();
            if let Ok(outcome) = import_backup_json(db.conn_mut(), &raw, now_ms) {
                backup_imported = true;
                imported_record_count = outcome.counts.article_highlights
                    + outcome.counts.read_items
                    + outcome.counts.reading_progress
                    + outcome.counts.feeds;
            }
        }
    }
    let mut imported_settings = false;
    if let Some(settings_val) = decoded.settings.as_ref() {
        let cleaned = strip_secrets_deep(settings_val);
        if let Ok(s) = serde_json::to_string_pretty(&cleaned) {
            if gn_export::save_text_file_atomic(&state.settings_path, &s).is_ok() {
                imported_settings = true;
            }
        }
    }
    Ok(payload(serde_json::json!({
        "ok": true,
        "includeCredentials": decoded.credentials.is_some(),
        "backupImported": backup_imported,
        "importedSettings": imported_settings,
        "importedRecordCount": imported_record_count,
        "credentialsApplied": { "webdav": false, "feedSync": 0, "byok": 0 },
    })))
}
