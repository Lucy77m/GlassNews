#![forbid(unsafe_code)]
//! Window management, external URL opening, and health ping commands.

use tauri::Manager;

use crate::dto::AppPingDto;
use crate::state::AppState;

/// Strong-typed runtime health ping command.
#[tauri::command]
pub fn app_ping(state: tauri::State<'_, AppState>) -> AppPingDto {
    let db_ready = state.db_lock().schema_version().is_ok();
    AppPingDto {
        runtime: "tauri".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        data_dir: state.data_dir.to_string_lossy().into_owned(),
        db_ready,
    }
}

/// Minimize the main desktop window.
#[tauri::command]
pub fn minimize_window(app: tauri::AppHandle) -> Result<(), String> {
    let main = app
        .get_window("main")
        .ok_or_else(|| "main window missing".to_string())?;
    main.minimize().map_err(|err| err.to_string())
}

/// Toggle maximized state of the main desktop window, returning the new state.
#[tauri::command]
pub fn toggle_maximize_window(app: tauri::AppHandle) -> Result<bool, String> {
    let main = app
        .get_window("main")
        .ok_or_else(|| "main window missing".to_string())?;
    let is_max = main.is_maximized().map_err(|err| err.to_string())?;
    if is_max {
        main.unmaximize().map_err(|err| err.to_string())?;
        Ok(false)
    } else {
        main.maximize().map_err(|err| err.to_string())?;
        Ok(true)
    }
}

/// Query whether the main desktop window is currently maximized.
#[tauri::command]
pub fn is_window_maximized(app: tauri::AppHandle) -> Result<bool, String> {
    let main = app
        .get_window("main")
        .ok_or_else(|| "main window missing".to_string())?;
    main.is_maximized().map_err(|err| err.to_string())
}

/// Close the main desktop window.
#[tauri::command]
pub fn close_window(app: tauri::AppHandle) -> Result<(), String> {
    let main = app
        .get_window("main")
        .ok_or_else(|| "main window missing".to_string())?;
    main.close().map_err(|err| err.to_string())
}

/// Open a validated `http://` or `https://` URL in the OS default browser
/// without shell interpolation.
#[tauri::command]
pub fn open_external_url(url: String) -> Result<bool, String> {
    let trimmed = url.trim();
    if trimmed.chars().any(|c| c.is_control() || c == '"') {
        return Err("URL contains disallowed control or quote characters".to_string());
    }
    let parsed = url::Url::parse(trimmed).map_err(|err| format!("invalid URL: {err}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("only http:// and https:// URLs may be opened externally".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", parsed.as_str()])
            .spawn()
            .map_err(|err| format!("open external URL failed: {err}"))?;
        Ok(true)
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = parsed;
        Ok(false)
    }
}
