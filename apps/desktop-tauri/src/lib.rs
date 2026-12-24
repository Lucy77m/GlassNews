#![forbid(unsafe_code)]
//! GlassNews Rust v2 Tauri v2 (WebView2) desktop shell.
//!
//! W3 scope: full M1 vertical slice with `tauri-specta` strong-typed commands
//! and events, SQLite `STRICT` v1 persistence, Windows DPAPI vault, 27 `cn-direct`
//! real-time sources, `dom_smoothie` clean reader, `http://gnimg.localhost/<token>`
//! SSRF-verified image proxy, zero-key free direct translation, and isolated 65%
//! Child WebView2 with modal/overlay auto-hide.

mod commands;
mod dto;
mod events;
mod image_protocol;
mod state;
mod webview_reader;

#[cfg(any(debug_assertions, test))]
use specta_typescript::Typescript;
use std::path::PathBuf;
use tauri_specta::{collect_commands, collect_events, Builder};

use crate::events::{ReaderWebStateEvent, SyncProgressEvent};
use crate::image_protocol::register_image_protocol;
use crate::state::AppState;

fn build_specta() -> Builder<tauri::Wry> {
    Builder::<tauri::Wry>::new()
        .commands(collect_commands![
            // Window & ping
            commands::window::app_ping,
            commands::window::minimize_window,
            commands::window::toggle_maximize_window,
            commands::window::is_window_maximized,
            commands::window::close_window,
            commands::window::open_external_url,
            // Sources & channels
            commands::sources::sync_backend_all,
            commands::sources::sync_single_source,
            commands::sources::get_sync_status,
            commands::sources::get_source_statuses,
            commands::sources::get_channel_previews,
            commands::sources::get_channel_items,
            // Topics, FTS5 search & read state
            commands::topics::get_topics,
            commands::topics::get_topic_detail,
            commands::topics::search_library,
            commands::topics::mark_read,
            commands::topics::mark_unread,
            commands::topics::get_read_ids,
            // Reader, free translation & image proxy
            commands::reader::read_article,
            commands::reader::translate_batch,
            commands::reader::proxy_image_data_url,
            // Isolated 65% Child WebView2
            webview_reader::set_reader_webview_url,
            webview_reader::set_reader_webview_visible,
            webview_reader::set_reader_webview_bounds,
            webview_reader::set_reader_webview_muted,
            webview_reader::close_reader_webview,
            webview_reader::clear_reader_webview_session,
            // Settings, workspace & DPAPI vault
            commands::settings_vault::get_settings,
            commands::settings_vault::save_settings,
            commands::settings_vault::get_workspace,
            commands::settings_vault::save_workspace,
            commands::settings_vault::reset_workspace,
            commands::settings_vault::get_credential_summary,
            commands::settings_vault::set_credential,
            commands::settings_vault::delete_credential,
            commands::settings_vault::clear_all_credentials,
        ])
        .events(collect_events![SyncProgressEvent, ReaderWebStateEvent])
}

#[cfg(any(debug_assertions, test))]
fn bindings_output_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("src")
        .join("platform")
        .join("tauri-bindings.ts")
}

/// Application entry point.
pub fn run() {
    let specta_builder = build_specta();

    #[cfg(debug_assertions)]
    {
        if let Err(error) = specta_builder.export(Typescript::default(), bindings_output_path()) {
            eprintln!("tauri-specta export failed: {error}");
        }
    }

    let app_state = match AppState::init() {
        Ok(state) => state,
        Err(error) => {
            eprintln!("failed to initialize GlassNews Rust state: {error}");
            return;
        }
    };

    let app = register_image_protocol(tauri::Builder::default())
        .manage(app_state)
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

/// Returns the resolved isolated data directory.
pub fn resolved_data_dir() -> PathBuf {
    gn_db::resolve_data_dir()
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    /// Regenerate and verify `src/platform/tauri-bindings.ts` directly from `tauri-specta`.
    #[test]
    fn export_typescript_bindings() {
        let builder = build_specta();
        let path = bindings_output_path();
        builder
            .export(Typescript::default(), &path)
            .expect("tauri-specta export must succeed");
        let content = std::fs::read_to_string(&path).expect("bindings file readable");
        assert!(content.contains("syncBackendAll"));
        assert!(content.contains("setReaderWebviewVisible"));
        assert!(content.contains("syncProgressEvent"));
    }
}
