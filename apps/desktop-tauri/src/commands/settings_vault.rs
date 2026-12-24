#![forbid(unsafe_code)]
//! Settings JSON file, SQLite `workspace_state`, and Windows DPAPI credential vault commands.
//!
//! Security boundary:
//! - Credentials are encrypted solely via `gn-vault` (`CryptProtectData` DPAPI on Windows)
//!   into `<data_dir>\vault\*.dpapi`.
//! - Plaintext API keys are NEVER written to `settings.json`, SQLite, `vault/index.json`,
//!   logs, or returned over IPC.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

use gn_db::repo::workspace::{delete_workspace_state, load_workspace_state, save_workspace_state};
use gn_domain::{SecretString, VaultSecretRef};
use gn_ingest::sources::helpers::now_unix_ms;
use gn_vault::SecretVault;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::dto::CredentialSummaryDto;
use crate::state::{format_iso_utc, AppState};

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct VaultIndexEntry {
    masked: String,
    updated_at: String,
}

fn atomic_write_bytes(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("create dir failed: {err}"))?;
    }
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    let tmp_path = path.with_file_name(format!("{file_name}.{}.{}.tmp", std::process::id(), seq));
    fs::write(&tmp_path, bytes).map_err(|err| format!("write temp failed: {err}"))?;
    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("atomic rename failed: {err}"));
    }
    Ok(())
}

fn mask_secret(raw: &str) -> String {
    let trimmed = raw.trim();
    let chars: Vec<char> = trimmed.chars().collect();
    if chars.len() <= 8 {
        let tail: String = chars.iter().rev().take(2).rev().collect();
        return format!("••••{tail}");
    }
    let head: String = chars.iter().take(4).collect();
    let tail: String = chars.iter().rev().take(4).rev().collect();
    format!("{head}••••{tail}")
}

fn provider_vault_ref(provider_id: &str) -> Result<VaultSecretRef, String> {
    let trimmed = provider_id.trim();
    if trimmed.is_empty() {
        return Err("provider_id cannot be empty".to_string());
    }
    let full = format!("byok-api-key:{trimmed}");
    VaultSecretRef::parse(&full).map_err(|err| format!("invalid provider_id: {err}"))
}

fn load_vault_index(path: &Path) -> BTreeMap<String, VaultIndexEntry> {
    let Ok(raw) = fs::read_to_string(path) else {
        return BTreeMap::new();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn save_vault_index(
    path: &Path,
    index: &BTreeMap<String, VaultIndexEntry>,
) -> Result<(), String> {
    let json =
        serde_json::to_vec_pretty(index).map_err(|err| format!("serialize vault index: {err}"))?;
    atomic_write_bytes(path, &json)
}

fn contains_forbidden_secret_key(val: &Value) -> bool {
    match val {
        Value::Object(map) => {
            for (key, child) in map {
                let lower = key.to_ascii_lowercase();
                if matches!(
                    lower.as_str(),
                    "apikey" | "api_key" | "secret" | "password" | "cookie" | "webhookurl" | "webhook_url"
                ) {
                    if let Value::String(s) = child {
                        if !s.trim().is_empty() {
                            return true;
                        }
                    }
                }
                if contains_forbidden_secret_key(child) {
                    return true;
                }
            }
            false
        }
        Value::Array(items) => items.iter().any(contains_forbidden_secret_key),
        _ => false,
    }
}

/// Load persisted settings JSON string from `<data_dir>/settings.json`.
#[tauri::command]
pub fn get_settings(state: tauri::State<'_, AppState>) -> Result<Option<String>, String> {
    match fs::read_to_string(&state.settings_path) {
        Ok(raw) => {
            let _: Value = serde_json::from_str(&raw)
                .map_err(|err| format!("corrupt settings.json: {err}"))?;
            Ok(Some(raw))
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(format!("read settings failed: {err}")),
    }
}

/// Validate and atomically save settings JSON to `<data_dir>/settings.json`.
#[tauri::command]
pub fn save_settings(
    state: tauri::State<'_, AppState>,
    payload_json: String,
) -> Result<bool, String> {
    let parsed: Value = serde_json::from_str(&payload_json)
        .map_err(|err| format!("invalid settings JSON: {err}"))?;
    if !parsed.is_object() {
        return Err("settings payload must be a JSON object".to_string());
    }
    if contains_forbidden_secret_key(&parsed) {
        return Err("settings must never contain plaintext API keys or secrets".to_string());
    }
    let pretty = serde_json::to_vec_pretty(&parsed)
        .map_err(|err| format!("format settings JSON failed: {err}"))?;
    atomic_write_bytes(&state.settings_path, &pretty)?;
    Ok(true)
}

/// Load persisted workspace JSON string from SQLite `workspace_state`.
#[tauri::command]
pub fn get_workspace(state: tauri::State<'_, AppState>) -> Result<Option<String>, String> {
    let db = state.db_lock();
    let loaded = load_workspace_state(db.conn())
        .map_err(|err| format!("{}: {err}", err.code()))?;
    Ok(loaded.map(|(json, _)| json))
}

/// Persist workspace JSON string into SQLite `workspace_state`.
#[tauri::command]
pub fn save_workspace(
    state: tauri::State<'_, AppState>,
    payload_json: String,
) -> Result<bool, String> {
    let parsed: Value = serde_json::from_str(&payload_json)
        .map_err(|err| format!("invalid workspace JSON: {err}"))?;
    if !parsed.is_object() {
        return Err("workspace payload must be a JSON object".to_string());
    }
    let db = state.db_lock();
    save_workspace_state(db.conn(), &payload_json, now_unix_ms())
        .map_err(|err| format!("{}: {err}", err.code()))?;
    Ok(true)
}

/// Clear the stored workspace row.
#[tauri::command]
pub fn reset_workspace(state: tauri::State<'_, AppState>) -> Result<bool, String> {
    let db = state.db_lock();
    let _ = delete_workspace_state(db.conn())
        .map_err(|err| format!("{}: {err}", err.code()))?;
    Ok(true)
}

/// Return masked summaries for all DPAPI-stored provider credentials.
#[tauri::command]
pub fn get_credential_summary(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<CredentialSummaryDto>, String> {
    let index = load_vault_index(&state.vault_index_path);
    let mut out = Vec::new();
    for (provider_id, entry) in index {
        let Ok(key_ref) = provider_vault_ref(&provider_id) else {
            continue;
        };
        if state.vault.has_secret(&key_ref).unwrap_or(false) {
            out.push(CredentialSummaryDto {
                provider_id,
                configured: true,
                masked: entry.masked,
                updated_at: entry.updated_at,
                storage: "safeStorage".to_string(),
            });
        }
    }
    Ok(out)
}

/// Encrypt and persist a provider API key into the Windows DPAPI vault.
#[tauri::command]
pub fn set_credential(
    state: tauri::State<'_, AppState>,
    provider_id: String,
    api_key: String,
) -> Result<CredentialSummaryDto, String> {
    let trimmed_key = api_key.trim();
    if trimmed_key.is_empty() {
        return Err("API key cannot be empty".to_string());
    }
    let key_ref = provider_vault_ref(&provider_id)?;
    let secret = SecretString::new(trimmed_key);
    state
        .vault
        .set_secret(&key_ref, &secret)
        .map_err(|err| format!("dpapi vault write failed: {err}"))?;

    let updated_at = format_iso_utc(now_unix_ms());
    let masked = mask_secret(trimmed_key);
    let mut index = load_vault_index(&state.vault_index_path);
    index.insert(
        provider_id.trim().to_string(),
        VaultIndexEntry {
            masked: masked.clone(),
            updated_at: updated_at.clone(),
        },
    );
    save_vault_index(&state.vault_index_path, &index)?;

    Ok(CredentialSummaryDto {
        provider_id: provider_id.trim().to_string(),
        configured: true,
        masked,
        updated_at,
        storage: "safeStorage".to_string(),
    })
}

/// Delete a single provider credential from the Windows DPAPI vault.
#[tauri::command]
pub fn delete_credential(
    state: tauri::State<'_, AppState>,
    provider_id: String,
) -> Result<bool, String> {
    let key_ref = provider_vault_ref(&provider_id)?;
    let _ = state
        .vault
        .delete_secret(&key_ref)
        .map_err(|err| format!("dpapi vault delete failed: {err}"))?;

    let mut index = load_vault_index(&state.vault_index_path);
    index.remove(provider_id.trim());
    save_vault_index(&state.vault_index_path, &index)?;
    Ok(true)
}

/// Delete all tracked BYOK provider credentials from the Windows DPAPI vault.
#[tauri::command]
pub fn clear_all_credentials(state: tauri::State<'_, AppState>) -> Result<bool, String> {
    let index = load_vault_index(&state.vault_index_path);
    for provider_id in index.keys() {
        if let Ok(key_ref) = provider_vault_ref(provider_id) {
            let _ = state.vault.delete_secret(&key_ref);
        }
    }
    save_vault_index(&state.vault_index_path, &BTreeMap::new())?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn masks_secrets_without_exposing_middle() {
        assert_eq!(mask_secret("sk-1234567890abcdef"), "sk-1••••cdef");
        assert_eq!(mask_secret("short"), "••••rt");
    }

    #[test]
    fn detects_forbidden_secret_keys_in_settings() {
        let ok_json = serde_json::json!({ "appearance": { "paperTheme": "studio-white" } });
        assert!(!contains_forbidden_secret_key(&ok_json));
        let bad_json = serde_json::json!({ "byok": { "apiKey": "sk-secret" } });
        assert!(contains_forbidden_secret_key(&bad_json));
    }
}
