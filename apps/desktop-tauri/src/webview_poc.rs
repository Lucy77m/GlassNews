#![forbid(unsafe_code)]
//! 65% column isolated Child WebView2 visibility PoC.
//!
//! The child webview uses a dedicated 16-byte `profileIdentifier`, so its
//! cookies/storage are fully isolated from the main window webview. It is
//! mounted on demand from an async command (never from `setup`, which
//! deadlocks WebView2 on Windows) and toggled through
//! `set_reader_webview_visible` to prove that overlays can hide it (avoiding
//! Win32 child HWND Z-order occlusion) and restore it afterward.

use tauri::{LogicalPosition, LogicalSize, Manager, WebviewUrl};

/// Label of the isolated reader-origin child webview.
pub const READER_WEBVIEW_LABEL: &str = "reader-origin";

/// Fixed 16-byte isolation identifier for the reader-origin profile.
/// Deterministic ASCII bytes of "gn-reader-origin" (never shared with main).
pub const READER_PROFILE_IDENTIFIER: [u8; 16] = *b"gn-reader-origin";

/// PoC page loaded inside the isolated reader webview.
const READER_POC_URL: &str = "https://example.com/";

/// Mounts the hidden 65%-column child webview inside the main window.
/// Must be called off the main thread (e.g. from an async command).
fn ensure_reader_webview(app: &tauri::AppHandle) -> Result<(), String> {
    if app.get_webview(READER_WEBVIEW_LABEL).is_some() {
        return Ok(());
    }
    let main = app
        .get_webview_window("main")
        .ok_or_else(|| "main window missing".to_string())?;

    let scale = main.scale_factor().map_err(|error| error.to_string())?;
    let physical = main.inner_size().map_err(|error| error.to_string())?;
    let logical = physical.to_logical::<f64>(scale);
    let reader_width = logical.width * 0.65;
    let reader_x = logical.width - reader_width;

    let parent_window = main.as_ref().window();
    let url = READER_POC_URL
        .parse::<tauri::Url>()
        .map_err(|error| error.to_string())?;
    let webview = parent_window
        .add_child(
            tauri::webview::WebviewBuilder::new(READER_WEBVIEW_LABEL, WebviewUrl::External(url))
                .profile_identifier(READER_PROFILE_IDENTIFIER)
                .auto_resize(),
            LogicalPosition::new(reader_x, 0.0),
            LogicalSize::new(reader_width, logical.height),
        )
        .map_err(|error| error.to_string())?;
    webview.hide().map_err(|error| error.to_string())?;
    Ok(())
}

/// Shows or hides the isolated child webview (overlay avoidance PoC).
/// On first `visible = true` the child webview is mounted on demand.
/// Hiding an unmounted webview is an idempotent no-op returning `false`.
#[tauri::command]
pub async fn set_reader_webview_visible(
    app: tauri::AppHandle,
    visible: bool,
) -> Result<bool, String> {
    if visible {
        ensure_reader_webview(&app)?;
        let webview = app
            .get_webview(READER_WEBVIEW_LABEL)
            .ok_or_else(|| "reader-origin child webview is not mounted".to_string())?;
        webview.show().map_err(|error| error.to_string())?;
    } else if let Some(webview) = app.get_webview(READER_WEBVIEW_LABEL) {
        webview.hide().map_err(|error| error.to_string())?;
    }
    Ok(visible)
}
