#![forbid(unsafe_code)]
//! Typed Tauri events exported via `tauri-specta`.

use serde::{Deserialize, Serialize};
use specta::Type;
use tauri_specta::Event;

use crate::dto::ReaderWebStateDto;

/// Emitted as sources complete during `sync_backend_all`.
#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct SyncProgressEvent {
    pub phase: String,
    pub completed: u32,
    pub total: u32,
    pub source_id: Option<String>,
    pub ok: Option<bool>,
    pub item_count: Option<u32>,
}

/// Emitted when the isolated 65% Child WebView2 changes visibility, URL, or mute state.
#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct ReaderWebStateEvent {
    pub state: ReaderWebStateDto,
}

/// Emitted when stability state (safe mode, unclean exit, storage fault) changes.
#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct StabilityChangedEvent {
    pub safe: bool,
    pub unclean: bool,
    pub suspended: bool,
    pub fault: String,
}

/// Emitted when a read-only `glassnews://` deep link arrives.
#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct DeepLinkOpenEvent {
    pub payload_json: String,
}
