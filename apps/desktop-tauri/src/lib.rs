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

use crate::events::{
    DeepLinkOpenEvent, ReaderWebStateEvent, StabilityChangedEvent, SyncProgressEvent,
};
use crate::image_protocol::register_image_protocol;
use crate::state::AppState;
use tauri::Manager;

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
            // M2 Intelligence, Curation, Entity Profiles & GitHub Explorer
            commands::intel::get_front_page_overview,
            commands::intel::get_report_difference,
            commands::intel::get_topic_provenance,
            commands::intel::list_rumors,
            commands::intel::set_rumor_override,
            commands::intel::set_topic_evidence_exclusion,
            commands::intel::get_topic_timeline,
            commands::intel::get_burst_radar,
            commands::intel::get_entity_profile,
            commands::intel::list_topic_curations,
            commands::intel::merge_topics_manual,
            commands::intel::split_topic_source_manual,
            commands::intel::revert_topic_curation_manual,
            commands::intel::recluster_recent,
            commands::intel::set_source_proxy_mode,
            commands::intel::github_list_repos,
            commands::intel::github_get_readme,
            commands::intel::github_get_releases,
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
            webview_reader::reader_webview_go_back,
            webview_reader::reader_webview_go_forward,
            webview_reader::reader_webview_scroll_to_top,
            webview_reader::reader_webview_find_in_page,
            webview_reader::reader_webview_stop_find,
            webview_reader::reader_webview_bilingual_toggle,
            webview_reader::reader_webview_bilingual_restore,
            // M3 Deep Reading, Highlights, History, Offline, Local Docs, Saved Searches, Audio, 12 Comments, TTS & Copilot
            commands::reading_m3::list_highlights_cmd,
            commands::reading_m3::create_highlight_cmd,
            commands::reading_m3::update_highlight_cmd,
            commands::reading_m3::delete_highlight_cmd,
            commands::reading_m3::get_reading_progress_cmd,
            commands::reading_m3::save_reading_progress_cmd,
            commands::reading_m3::list_reading_progress_cmd,
            commands::reading_m3::record_reading_history_cmd,
            commands::reading_m3::list_reading_history_cmd,
            commands::reading_m3::remove_reading_history_cmd,
            commands::reading_m3::clear_reading_history_cmd,
            commands::reading_m3::offline_cache_article_cmd,
            commands::reading_m3::offline_unpin_article_cmd,
            commands::reading_m3::offline_media_stats_cmd,
            commands::reading_m3::offline_clear_media_cmd,
            commands::reading_m3::import_local_doc_cmd,
            commands::reading_m3::list_local_docs_cmd,
            commands::reading_m3::get_local_doc_cmd,
            commands::reading_m3::delete_local_doc_cmd,
            commands::reading_m3::list_saved_searches_cmd,
            commands::reading_m3::save_saved_search_cmd,
            commands::reading_m3::delete_saved_search_cmd,
            commands::reading_m3::set_saved_search_pinned_cmd,
            commands::reading_m3::get_audio_state_cmd,
            commands::reading_m3::save_audio_state_cmd,
            commands::reading_m3::recent_audio_states_cmd,
            commands::reading_m3::remove_audio_state_cmd,
            commands::reading_m3::fetch_article_comments_cmd,
            commands::reading_m3::fetch_topic_discussions_cmd,
            commands::reading_m3::tts_synthesize_cmd,
            commands::reading_m3::tts_test_connection_cmd,
            commands::reading_m3::tts_save_api_key_cmd,
            commands::reading_m3::tts_delete_api_key_cmd,
            commands::reading_m3::tts_get_status_cmd,
            commands::reading_m3::copilot_list_sessions_cmd,
            commands::reading_m3::copilot_list_messages_cmd,
            commands::reading_m3::copilot_delete_session_cmd,
            commands::reading_m3::copilot_ask_local_cmd,
            commands::reading_m3::get_topic_coverage_cmd,
            // M3 Dossiers, Typst PDF, Broadsheet HTML, Vault, SiYuan, PNG Cards & Backup v4
            commands::dossiers_export::dossier_list_cmd,
            commands::dossiers_export::dossier_get_cmd,
            commands::dossiers_export::dossier_create_cmd,
            commands::dossiers_export::dossier_update_cmd,
            commands::dossiers_export::dossier_delete_cmd,
            commands::dossiers_export::dossier_add_item_cmd,
            commands::dossiers_export::dossier_remove_item_cmd,
            commands::dossiers_export::dossier_reorder_items_cmd,
            commands::dossiers_export::dossier_update_item_note_cmd,
            commands::dossiers_export::dossier_get_packet_cmd,
            commands::dossiers_export::dossier_list_drafts_cmd,
            commands::dossiers_export::export_article_pdf_cmd,
            commands::dossiers_export::export_broadsheet_html_cmd,
            commands::dossiers_export::export_broadsheet_pdf_cmd,
            commands::dossiers_export::vault_pick_directory_cmd,
            commands::dossiers_export::vault_export_markdown_cmd,
            commands::dossiers_export::vault_save_as_markdown_cmd,
            commands::dossiers_export::save_text_file_cmd,
            commands::dossiers_export::save_png_cards_cmd,
            commands::dossiers_export::siyuan_save_token_cmd,
            commands::dossiers_export::siyuan_delete_token_cmd,
            commands::dossiers_export::siyuan_test_connection_cmd,
            commands::dossiers_export::siyuan_list_notebooks_cmd,
            commands::dossiers_export::siyuan_export_dossier_cmd,
            commands::dossiers_export::backup_export_file_cmd,
            commands::dossiers_export::backup_import_file_cmd,
            // M3 Temporary LAN Transfer & `.gnxfer`
            commands::lan_transfer::lan_transfer_start_session_cmd,
            commands::lan_transfer::lan_transfer_stop_session_cmd,
            commands::lan_transfer::lan_transfer_status_cmd,
            commands::lan_transfer::lan_transfer_export_gnxfer_cmd,
            commands::lan_transfer::lan_transfer_import_gnxfer_cmd,
            // M4 R20 Watches, R21 Sync/OPML/Briefing/SMTP/Stats/Diagnostics, Webhooks, Optional AI, Loopback MCP & v0.1.1 Importer
            commands::ecosystem_m4::web_watch_list_cmd,
            commands::ecosystem_m4::web_watch_save_cmd,
            commands::ecosystem_m4::web_watch_delete_cmd,
            commands::ecosystem_m4::web_watch_preview_cmd,
            commands::ecosystem_m4::web_watch_test_selectors_cmd,
            commands::ecosystem_m4::web_watch_infer_selectors_cmd,
            commands::ecosystem_m4::web_watch_sync_now_cmd,
            commands::ecosystem_m4::search_watch_list_cmd,
            commands::ecosystem_m4::search_watch_save_cmd,
            commands::ecosystem_m4::search_watch_delete_cmd,
            commands::ecosystem_m4::search_watch_sync_now_cmd,
            commands::ecosystem_m4::search_watch_save_api_key_cmd,
            commands::ecosystem_m4::search_watch_delete_api_key_cmd,
            commands::ecosystem_m4::search_watch_list_api_key_status_cmd,
            commands::ecosystem_m4::feed_sync_list_accounts_cmd,
            commands::ecosystem_m4::feed_sync_save_account_cmd,
            commands::ecosystem_m4::feed_sync_delete_account_cmd,
            commands::ecosystem_m4::feed_sync_save_secret_cmd,
            commands::ecosystem_m4::feed_sync_delete_secret_cmd,
            commands::ecosystem_m4::feed_sync_sync_now_cmd,
            commands::ecosystem_m4::opml_import_tree_cmd,
            commands::ecosystem_m4::opml_export_tree_cmd,
            commands::ecosystem_m4::feed_groups_list_cmd,
            commands::ecosystem_m4::feed_groups_assign_cmd,
            commands::ecosystem_m4::list_feeds_cmd,
            commands::ecosystem_m4::local_sync_get_settings_cmd,
            commands::ecosystem_m4::local_sync_save_settings_cmd,
            commands::ecosystem_m4::local_sync_save_passphrase_cmd,
            commands::ecosystem_m4::local_sync_delete_passphrase_cmd,
            commands::ecosystem_m4::local_sync_save_webdav_secret_cmd,
            commands::ecosystem_m4::local_sync_sync_now_cmd,
            commands::ecosystem_m4::local_sync_list_runs_cmd,
            commands::ecosystem_m4::briefing_get_cmd,
            commands::ecosystem_m4::briefing_list_cmd,
            commands::ecosystem_m4::briefing_generate_cmd,
            commands::ecosystem_m4::weekly_review_get_cmd,
            commands::ecosystem_m4::weekly_review_generate_cmd,
            commands::ecosystem_m4::schedule_slots_get_cmd,
            commands::ecosystem_m4::schedule_slots_save_cmd,
            commands::ecosystem_m4::smtp_save_secret_cmd,
            commands::ecosystem_m4::smtp_delete_secret_cmd,
            commands::ecosystem_m4::smtp_send_email_cmd,
            commands::ecosystem_m4::reading_stats_get_cmd,
            commands::ecosystem_m4::batch_mark_read_cmd,
            commands::ecosystem_m4::disable_dead_sources_cmd,
            commands::ecosystem_m4::diagnostics_run_check_cmd,
            commands::ecosystem_m4::diagnostics_vacuum_cmd,
            commands::ecosystem_m4::diagnostics_rebuild_fts_cmd,
            commands::ecosystem_m4::automation_list_rule_matches_cmd,
            commands::ecosystem_m4::automation_save_webhook_secret_cmd,
            commands::ecosystem_m4::automation_delete_webhook_secret_cmd,
            commands::ecosystem_m4::automation_test_webhook_cmd,
            commands::ecosystem_m4::automation_list_deliveries_cmd,
            commands::ecosystem_m4::probe_ollama_cmd,
            commands::ecosystem_m4::probe_provider_models_cmd,
            commands::ecosystem_m4::debate_run_cmd,
            commands::ecosystem_m4::debate_list_runs_cmd,
            commands::ecosystem_m4::debate_get_run_cmd,
            commands::ecosystem_m4::swarm_run_cmd,
            commands::ecosystem_m4::swarm_abort_cmd,
            commands::ecosystem_m4::swarm_list_runs_cmd,
            commands::ecosystem_m4::swarm_get_run_cmd,
            commands::ecosystem_m4::swarm_delete_run_cmd,
            commands::ecosystem_m4::swarm_list_interviews_cmd,
            commands::ecosystem_m4::swarm_ask_interview_cmd,
            commands::ecosystem_m4::swarm_clear_interviews_cmd,
            commands::ecosystem_m4::swarm_failed_usage_cmd,
            commands::ecosystem_m4::copilot_ask_grounded_cmd,
            commands::ecosystem_m4::comment_synthesize_cmd,
            commands::ecosystem_m4::mcp_get_status_cmd,
            commands::ecosystem_m4::mcp_set_config_cmd,
            commands::ecosystem_m4::mcp_rotate_token_cmd,
            commands::ecosystem_m4::mcp_get_client_config_cmd,
            commands::ecosystem_m4::import_v011_sqlite_cmd,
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
            // M5 Stability, Crash Guard, Retention, Snapshots, Diagnostics, Deep-Link & Portable
            commands::stability_m5::stability_get_state_cmd,
            commands::stability_m5::stability_get_health_cmd,
            commands::stability_m5::stability_probe_storage_cmd,
            commands::stability_m5::stability_record_fault_cmd,
            commands::stability_m5::stability_preview_retention_cmd,
            commands::stability_m5::stability_run_retention_cmd,
            commands::stability_m5::stability_list_snapshots_cmd,
            commands::stability_m5::stability_create_snapshot_cmd,
            commands::stability_m5::stability_restore_snapshot_cmd,
            commands::stability_m5::stability_enter_normal_mode_cmd,
            commands::stability_m5::diagnostics_export_bundle_cmd,
            commands::stability_m5::runtime_get_capabilities_cmd,
            commands::stability_m5::open_app_dir_cmd,
            commands::stability_m5::deep_link_get_status_cmd,
            commands::stability_m5::deep_link_set_enabled_cmd,
            commands::stability_m5::deep_link_consume_pending_cmd,
            commands::stability_m5::deep_link_handle_url_cmd,
        ])
        .events(collect_events![
            SyncProgressEvent,
            ReaderWebStateEvent,
            StabilityChangedEvent,
            DeepLinkOpenEvent
        ])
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
        Ok(app) => app.run(|handle, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(state) = handle.try_state::<AppState>() {
                    state.clear_sentinel();
                }
            }
        }),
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
