#![forbid(unsafe_code)]
//! GlassNews Rust v2 Tauri v2 (WebView2) desktop shell.
//!
//! W0 scope: workspace skeleton, `tauri-specta` bindings export, `app_ping`
//! round-trip command, `gnimg.localhost` protocol placeholder, and the
//! isolated Child WebView2 visibility PoC.

mod webview_poc;

use serde::{Deserialize, Serialize};
use specta::Type;
#[cfg(debug_assertions)]
use specta_typescript::Typescript;
use std::path::PathBuf;
use tauri_specta::{collect_commands, Builder};

/// Payload returned by the `app_ping` round-trip PoC command.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AppPingDto {
    /// Active runtime identifier (`"tauri"` for this shell).
    pub runtime: String,
    /// Application version from the Rust workspace package metadata.
    pub version: String,
    /// Isolated GlassNews data directory (`%APPDATA%\GlassNews-Rust` by default).
    pub data_dir: String,
    /// M1 database readiness flag; always `false` in W0.
    pub db_ready: bool,
}

fn resolve_data_dir() -> PathBuf {
    if let Ok(override_dir) = std::env::var("GLASSNEWS_RUST_DATA_DIR") {
        let trimmed = override_dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let appdata = std::env::var("APPDATA").unwrap_or_default();
    PathBuf::from(appdata).join("GlassNews-Rust")
}

/// First strong-typed round-trip command (`tauri-specta` binds this to TS).
#[tauri::command]
fn app_ping() -> AppPingDto {
    AppPingDto {
        runtime: "tauri".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        data_dir: resolve_data_dir().to_string_lossy().into_owned(),
        db_ready: false,
    }
}

fn build_specta() -> Builder<tauri::Wry> {
    Builder::<tauri::Wry>::new().commands(collect_commands![
        app_ping,
        webview_poc::set_reader_webview_visible
    ])
}

fn register_image_protocol(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder.register_uri_scheme_protocol("gnimg", |_ctx, _request| {
        // W0 placeholder: honest 404 with CORS header. Real SSRF-verified image
        // proxying is wired in W3 (`gn-net::image_proxy`).
        tauri::http::Response::builder()
            .status(tauri::http::StatusCode::NOT_FOUND)
            .header(
                tauri::http::header::CONTENT_TYPE,
                "text/plain; charset=utf-8",
            )
            .header(tauri::http::header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(tauri::http::header::CACHE_CONTROL, "no-store")
            .body(b"gnimg proxy placeholder (W0)".to_vec())
            .unwrap_or_else(|_| {
                tauri::http::Response::new(b"gnimg proxy placeholder (W0)".to_vec())
            })
    })
}

/// Application entry point.
pub fn run() {
    let specta_builder = build_specta();

    #[cfg(debug_assertions)]
    {
        let bindings_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("src")
            .join("platform")
            .join("tauri-bindings.ts");
        if let Err(error) = specta_builder.export(Typescript::default(), &bindings_path) {
            eprintln!("tauri-specta export failed: {error}");
        }
    }

    let app = register_image_protocol(tauri::Builder::default())
        .invoke_handler(specta_builder.invoke_handler())
        .setup(move |app| {
            if let Err(error) = specta_builder.mount_events(app) {
                eprintln!("tauri-specta mount_events failed: {error}");
            }
            Ok(())
        })
        .build(tauri::generate_context!());

    match app {
        Ok(app) => app.run(|_handle, _event| {}),
        Err(error) => eprintln!("failed to build GlassNews Tauri app: {error}"),
    }
}

/// Returns the resolved isolated data directory (shared with tests/W1).
pub fn resolved_data_dir() -> PathBuf {
    resolve_data_dir()
}
