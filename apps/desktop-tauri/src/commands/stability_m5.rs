#![forbid(unsafe_code)]
//! M5 stability, crash circuit breaker, retention preview/pruning, DB snapshots,
//! desensitized diagnostic bundle export, read-only `glassnews://` deep links,
//! and Windows portable mode (strictly zero registry writes in portable mode).

use std::fs;
use std::path::PathBuf;

use gn_db::repo::briefings_stats::run_db_diagnostics;
use gn_db::repo::stability::{
    build_diagnostic_bundle, create_db_snapshot, get_health_summary, list_db_snapshots,
    preview_retention, probe_storage_writable, record_stability_event, run_retention,
};
use gn_domain::deeplink::{parse_glassnews_deep_link, DeepLinkEventPayload};
use serde_json::{json, Value};
use tauri_specta::Event;

use crate::dto::JsonPayloadDto;
use crate::events::{DeepLinkOpenEvent, StabilityChangedEvent};
use crate::state::{format_iso_utc, AppState};

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
        .unwrap_or(0)
}

fn json_dto(val: Value) -> JsonPayloadDto {
    JsonPayloadDto {
        payload_json: val.to_string(),
    }
}

/// Return current stability state (`safe`, `unclean`, `suspended`, `fault`).
#[tauri::command]
pub fn stability_get_state_cmd(state: tauri::State<'_, AppState>) -> JsonPayloadDto {
    let s = state.stability_lock();
    json_dto(json!({
        "safe": s.safe,
        "unclean": s.unclean,
        "suspended": s.suspended,
        "fault": s.fault,
        "portable": state.portable,
    }))
}

/// Collect SQLite & runtime health summary (and persist a rolling health snapshot when writable).
#[tauri::command]
pub fn stability_get_health_cmd(state: tauri::State<'_, AppState>) -> Result<JsonPayloadDto, String> {
    let can_write = {
        let s = state.stability_lock();
        !s.safe && s.fault.is_empty()
    };
    let db = state.db_lock();
    let last_sync = state.last_synced_at_ms.load(std::sync::atomic::Ordering::Relaxed);
    let startup_ms = state.startup_ms.load(std::sync::atomic::Ordering::Relaxed);
    let summary = get_health_summary(
        db.conn(),
        db.path(),
        now_ms(),
        0,
        if startup_ms > 0 { Some(startup_ms) } else { None },
        if last_sync > 0 { Some(last_sync) } else { None },
        can_write,
    )
    .map_err(|e| e.to_string())?;
    Ok(json_dto(serde_json::to_value(summary).unwrap_or_else(|_| json!({}))))
}

/// Probe SQLite integrity (`PRAGMA quick_check`) and storage writability.
#[tauri::command]
pub fn stability_probe_storage_cmd(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> bool {
    let ok = {
        let db = state.db_lock();
        probe_storage_writable(db.conn())
    };
    let ev = {
        let mut s = state.stability_lock();
        if ok {
            s.fault.clear();
        } else {
            s.fault = "storage-probe-failed".to_string();
            let db = state.db_lock();
            let _ = record_stability_event(db.conn(), "io-fault", "error", now_ms());
        }
        StabilityChangedEvent {
            safe: s.safe,
            unclean: s.unclean,
            suspended: s.suspended,
            fault: s.fault.clone(),
        }
    };
    let _ = ev.emit(&app);
    ok
}

/// Record a crash/fault tick against the 5-minute >=3 circuit breaker (enters Safe Mode on trip).
#[tauri::command]
pub fn stability_record_fault_cmd(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    kind: String,
) -> JsonPayloadDto {
    let ts = now_ms();
    let tripped = state.crash_breaker_lock().record_crash(ts);
    {
        let db = state.db_lock();
        let safe_kind = match kind.as_str() {
            "renderer-gone" | "child-gone" | "unresponsive" | "reader-view-crash" | "io-fault"
            | "uncaught-exception" => kind.as_str(),
            _ => "uncaught-exception",
        };
        let _ = record_stability_event(db.conn(), safe_kind, "error", ts);
        if tripped {
            let _ = record_stability_event(db.conn(), "crash-loop", "error", ts);
        }
    }
    let ev = {
        let mut s = state.stability_lock();
        if tripped {
            s.safe = true;
        }
        StabilityChangedEvent {
            safe: s.safe,
            unclean: s.unclean,
            suspended: s.suspended,
            fault: s.fault.clone(),
        }
    };
    let _ = ev.emit(&app);
    json_dto(json!({
        "safe": ev.safe,
        "unclean": ev.unclean,
        "suspended": ev.suspended,
        "fault": ev.fault,
    }))
}

/// Non-destructive preview of retention cleanup (permanent user assets are always protected).
#[tauri::command]
pub fn stability_preview_retention_cmd(
    state: tauri::State<'_, AppState>,
    days: u32,
) -> Result<JsonPayloadDto, String> {
    let db = state.db_lock();
    let summary = preview_retention(db.conn(), days, now_ms()).map_err(|e| e.to_string())?;
    Ok(json_dto(serde_json::to_value(summary).unwrap_or_else(|_| json!({}))))
}

/// Execute retention cleanup (disabled in Safe Mode; protected user assets are never deleted).
#[tauri::command]
pub fn stability_run_retention_cmd(
    state: tauri::State<'_, AppState>,
    days: u32,
) -> Result<bool, String> {
    if state.stability_lock().safe {
        return Ok(false);
    }
    let db = state.db_lock();
    run_retention(db.conn(), days, now_ms()).map_err(|e| e.to_string())?;
    Ok(true)
}

/// List available SQLite migration/safety snapshots (newest first).
#[tauri::command]
pub fn stability_list_snapshots_cmd(state: tauri::State<'_, AppState>) -> Vec<String> {
    let db = state.db_lock();
    list_db_snapshots(db.path())
}

/// Create a verified `VACUUM INTO` snapshot of the current database.
#[tauri::command]
pub fn stability_create_snapshot_cmd(
    state: tauri::State<'_, AppState>,
    reason: Option<String>,
) -> Result<String, String> {
    let db = state.db_lock();
    create_db_snapshot(
        db.conn(),
        db.path(),
        reason.as_deref().unwrap_or("manual"),
        now_ms(),
    )
    .map_err(|e| e.to_string())
}

/// Verify (`PRAGMA quick_check`) and restore a named snapshot into the active database.
#[tauri::command]
pub fn stability_restore_snapshot_cmd(
    state: tauri::State<'_, AppState>,
    name: String,
) -> Result<bool, String> {
    let mut db = state.db_lock();
    db.restore_from_snapshot(&name, now_ms())
        .map_err(|e| e.to_string())?;
    Ok(true)
}

/// Exit Safe Mode, reset crash circuit breaker, clear sentinel, and restart the app.
#[tauri::command]
pub fn stability_enter_normal_mode_cmd(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    skip_restart: Option<bool>,
) -> bool {
    state.crash_breaker_lock().reset();
    {
        let mut s = state.stability_lock();
        s.safe = false;
        s.unclean = false;
        s.fault.clear();
    }
    state.clear_sentinel();
    if skip_restart.unwrap_or(false) {
        return true;
    }
    app.restart();
}

/// Export a fully desensitized diagnostic bundle (JSON + Markdown) with zero secrets or user paths.
#[tauri::command]
pub fn diagnostics_export_bundle_cmd(
    state: tauri::State<'_, AppState>,
    file_path: Option<String>,
) -> JsonPayloadDto {
    let ts = now_ms();
    let settings_summary = fs::read_to_string(&state.settings_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
        .map(|v| {
            json!({
                "language": v.get("language").cloned().unwrap_or(Value::Null),
                "paperTheme": v.get("appearance").and_then(|a| a.get("paperTheme")).cloned().unwrap_or(Value::Null),
                "networkMode": v.get("network").and_then(|n| n.get("mode")).cloned().unwrap_or(Value::Null),
                "motion": v.get("appearance").and_then(|a| a.get("motion")).cloned().unwrap_or(Value::Null),
                "uiScale": v.get("appearance").and_then(|a| a.get("uiScale")).cloned().unwrap_or(Value::Null),
            })
        })
        .unwrap_or_else(|| json!({}));

    let (db_report, health_summary) = {
        let db = state.db_lock();
        let diag = run_db_diagnostics(db.conn(), ts).ok();
        let health = get_health_summary(db.conn(), db.path(), ts, 0, None, None, false).ok();
        (diag, health)
    };
    let stab = {
        let s = state.stability_lock();
        json!({
            "safe": s.safe,
            "unclean": s.unclean,
            "suspended": s.suspended,
            "fault": s.fault,
        })
    };
    let raw_payload = json!({
        "app": "GlassNews",
        "version": env!("CARGO_PKG_VERSION"),
        "license": "MIT",
        "generatedAt": format_iso_utc(ts),
        "environment": {
            "platform": "win32",
            "runtime": "tauri-v2",
            "webview": "WebView2",
            "storageBackend": "sqlite-strict-v1",
            "safeStorageAvailable": true,
            "portable": state.portable,
        },
        "stability": stab,
        "settings": settings_summary,
        "database": db_report,
        "health": health_summary,
    });
    let (json_text, md_text) = build_diagnostic_bundle(&raw_payload);

    let dest: Option<PathBuf> = if let Some(explicit) = file_path.filter(|s| !s.trim().is_empty()) {
        Some(PathBuf::from(explicit))
    } else {
        rfd::FileDialog::new()
            .set_file_name(format!("glassnews-diagnostics-{ts}.json"))
            .add_filter("Diagnostic JSON", &["json"])
            .add_filter("Diagnostic Markdown", &["md"])
            .save_file()
    };
    let Some(path) = dest else {
        return json_dto(json!({ "ok": false, "cancelled": true }));
    };
    let content = if path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("md"))
    {
        md_text
    } else {
        json_text
    };
    match fs::write(&path, content) {
        Ok(()) => json_dto(json!({
            "ok": true,
            "filePath": path.to_string_lossy(),
        })),
        Err(err) => json_dto(json!({
            "ok": false,
            "error": err.to_string(),
        })),
    }
}

/// Query runtime capabilities (packaged vs portable, directories).
#[tauri::command]
pub fn runtime_get_capabilities_cmd(state: tauri::State<'_, AppState>) -> JsonPayloadDto {
    let is_packaged = !cfg!(debug_assertions);
    let data_dir = state.data_dir.to_string_lossy().into_owned();
    let logs_dir = state.data_dir.join("logs").to_string_lossy().into_owned();
    json_dto(json!({
        "isPackaged": is_packaged,
        "isPortable": state.portable,
        "trayEnabled": false,
        "canSetLoginItem": false,
        "platform": "win32",
        "userDataDir": data_dir,
        "logsDir": logs_dir,
    }))
}

/// Open the isolated data or logs directory in Windows Explorer.
#[tauri::command]
pub fn open_app_dir_cmd(state: tauri::State<'_, AppState>, logs: Option<bool>) -> Result<bool, String> {
    let target = if logs.unwrap_or(false) {
        state.data_dir.join("logs")
    } else {
        state.data_dir.clone()
    };
    let _ = fs::create_dir_all(&target);
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(&target)
            .spawn()
            .map_err(|e| format!("failed to open directory: {e}"))?;
        Ok(true)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = target;
        Ok(false)
    }
}

/// Check whether `glassnews://` is currently registered in HKCU (read-only; never writes registry).
#[cfg(target_os = "windows")]
fn is_hkcu_protocol_registered() -> bool {
    std::process::Command::new("reg.exe")
        .args(["query", r"HKCU\Software\Classes\glassnews"])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

#[cfg(not(target_os = "windows"))]
fn is_hkcu_protocol_registered() -> bool {
    false
}

/// Register or unregister `glassnews://` in HKCU. Strictly forbidden in portable mode.
#[cfg(target_os = "windows")]
fn apply_hkcu_protocol_registration(enabled: bool) -> bool {
    if enabled {
        let Ok(exe) = std::env::current_exe() else {
            return false;
        };
        let cmd = format!("\"{}\" \"%1\"", exe.display());
        let ok1 = std::process::Command::new("reg.exe")
            .args([
                "add",
                r"HKCU\Software\Classes\glassnews",
                "/ve",
                "/d",
                "URL:GlassNews Read-Only Protocol",
                "/f",
            ])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
        let ok2 = std::process::Command::new("reg.exe")
            .args([
                "add",
                r"HKCU\Software\Classes\glassnews",
                "/v",
                "URL Protocol",
                "/d",
                "",
                "/f",
            ])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
        let ok3 = std::process::Command::new("reg.exe")
            .args([
                "add",
                r"HKCU\Software\Classes\glassnews\shell\open\command",
                "/ve",
                "/d",
                &cmd,
                "/f",
            ])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
        ok1 && ok2 && ok3
    } else {
        let _ = std::process::Command::new("reg.exe")
            .args(["delete", r"HKCU\Software\Classes\glassnews", "/f"])
            .output();
        false
    }
}

#[cfg(not(target_os = "windows"))]
fn apply_hkcu_protocol_registration(_enabled: bool) -> bool {
    false
}

/// Query `glassnews://` deep-link protocol status (portable mode never registers).
#[tauri::command]
pub fn deep_link_get_status_cmd(state: tauri::State<'_, AppState>) -> JsonPayloadDto {
    if state.portable {
        return json_dto(json!({
            "portable": true,
            "supported": false,
            "enabled": false,
            "registered": false,
        }));
    }
    let registered = is_hkcu_protocol_registered();
    let enabled = state.deep_link_enabled.load(std::sync::atomic::Ordering::Relaxed);
    json_dto(json!({
        "portable": false,
        "supported": true,
        "enabled": enabled,
        "registered": registered,
    }))
}

/// Toggle `glassnews://` deep-link registration. Strictly a no-op (zero registry writes) in portable mode.
#[tauri::command]
pub fn deep_link_set_enabled_cmd(
    state: tauri::State<'_, AppState>,
    enabled: bool,
) -> JsonPayloadDto {
    if state.portable {
        return json_dto(json!({
            "portable": true,
            "supported": false,
            "enabled": false,
            "registered": false,
        }));
    }
    state
        .deep_link_enabled
        .store(enabled, std::sync::atomic::Ordering::Relaxed);
    let registered = apply_hkcu_protocol_registration(enabled);
    json_dto(json!({
        "portable": false,
        "supported": true,
        "enabled": enabled,
        "registered": registered,
    }))
}

/// Drain queued `glassnews://` deep links received before the renderer mounted.
#[tauri::command]
pub fn deep_link_consume_pending_cmd(state: tauri::State<'_, AppState>) -> JsonPayloadDto {
    let mut queue = state.deep_links_lock();
    let drained: Vec<DeepLinkEventPayload> = queue.drain(..).collect();
    json_dto(serde_json::to_value(drained).unwrap_or_else(|_| json!([])))
}

/// Validate and dispatch a read-only `glassnews://` deep link into the app.
#[tauri::command]
pub fn deep_link_handle_url_cmd(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    raw_url: String,
) -> Result<JsonPayloadDto, String> {
    let route = parse_glassnews_deep_link(&raw_url)?;
    let payload = DeepLinkEventPayload {
        route,
        raw_url: raw_url.trim().to_string(),
        received_at: format_iso_utc(now_ms()),
    };
    let payload_json = serde_json::to_string(&payload).map_err(|e| e.to_string())?;
    {
        let mut queue = state.deep_links_lock();
        if queue.len() >= 30 {
            queue.remove(0);
        }
        queue.push(payload.clone());
    }
    let _ = DeepLinkOpenEvent {
        payload_json: payload_json.clone(),
    }
    .emit(&app);
    Ok(JsonPayloadDto { payload_json })
}
