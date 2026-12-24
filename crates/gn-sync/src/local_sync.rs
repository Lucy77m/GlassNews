//! Local-First cross-device sync (Local Folder & WebDAV) with LWW + Tombstone
//! merge and optional `scrypt` + AES-256-GCM E2E encryption.

use std::fs;
use std::path::Path;
use std::time::Duration;

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use gn_domain::parse_public_url_syntax;
use rand::RngCore;
use reqwest::header::{AUTHORIZATION, CONTENT_TYPE, ETAG, IF_MATCH};
use reqwest::Method;
use scrypt::{scrypt, Params};
use serde::{Deserialize, Serialize};
use url::Url;

use crate::lan_transfer::is_private_lan_ipv4;
use crate::merge::{merge_envelopes, LocalSyncEnvelope, LocalSyncMergeStats};

const SYNC_FILENAME: &str = "glassnews-sync-v1.json";
const SCRYPT_LOG_N: u8 = 14; // N = 16384 (matches Node crypto.scryptSync default)
const SCRYPT_R: u32 = 8;
const SCRYPT_P: u32 = 1;

/// Wire-compatible E2E encrypted sync envelope (`src/contracts/r21.ts::LocalSyncEncryptedEnvelope`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSyncEncryptedEnvelope {
    pub schema: u32,
    pub encrypted: bool,
    pub algorithm: String,
    pub kdf: String,
    pub salt: String,
    pub iv: String,
    pub auth_tag: String,
    pub ciphertext: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSyncRunResult {
    pub ok: bool,
    pub mode: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stats: Option<LocalSyncMergeStats>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uploaded: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub downloaded: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub etag: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skipped_reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn derive_scrypt_key(passphrase: &str, salt: &[u8]) -> Result<[u8; 32], String> {
    if passphrase.len() < 4 {
        return Err("PASSPHRASE_TOO_SHORT".to_string());
    }
    let params = Params::new(SCRYPT_LOG_N, SCRYPT_R, SCRYPT_P, 32)
        .map_err(|e| format!("SCRYPT_PARAMS_ERROR: {e}"))?;
    let mut key = [0_u8; 32];
    scrypt(passphrase.as_bytes(), salt, &params, &mut key)
        .map_err(|e| format!("SCRYPT_DERIVE_ERROR: {e}"))?;
    Ok(key)
}

/// Encrypt a `LocalSyncEnvelope` with `scrypt` + AES-256-GCM (12-byte IV, detached 16-byte authTag).
pub fn encrypt_local_sync_envelope(
    envelope: &LocalSyncEnvelope,
    passphrase: &str,
) -> Result<LocalSyncEncryptedEnvelope, String> {
    let plaintext = serde_json::to_vec(envelope).map_err(|e| e.to_string())?;
    let mut salt = [0_u8; 16];
    let mut iv = [0_u8; 12];
    rand::rngs::OsRng.fill_bytes(&mut salt);
    rand::rngs::OsRng.fill_bytes(&mut iv);
    let key = derive_scrypt_key(passphrase, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    let combined = cipher
        .encrypt(Nonce::from_slice(&iv), plaintext.as_slice())
        .map_err(|e| format!("ENCRYPT_FAILED: {e}"))?;
    if combined.len() < 16 {
        return Err("ENCRYPT_INVALID_OUTPUT".to_string());
    }
    let split = combined.len() - 16;
    let (ct, tag) = combined.split_at(split);
    Ok(LocalSyncEncryptedEnvelope {
        schema: 1,
        encrypted: true,
        algorithm: "aes-256-gcm".to_string(),
        kdf: "scrypt".to_string(),
        salt: BASE64.encode(salt),
        iv: BASE64.encode(iv),
        auth_tag: BASE64.encode(tag),
        ciphertext: BASE64.encode(ct),
    })
}

/// Decrypt a `LocalSyncEncryptedEnvelope` using `scrypt` + AES-256-GCM.
pub fn decrypt_local_sync_envelope(
    enc: &LocalSyncEncryptedEnvelope,
    passphrase: &str,
) -> Result<LocalSyncEnvelope, String> {
    if enc.schema != 1 || !enc.encrypted || enc.algorithm != "aes-256-gcm" || enc.kdf != "scrypt" {
        return Err("UNSUPPORTED_ENCRYPTED_ENVELOPE".to_string());
    }
    let salt = BASE64
        .decode(&enc.salt)
        .map_err(|_| "INVALID_SALT".to_string())?;
    let iv = BASE64
        .decode(&enc.iv)
        .map_err(|_| "INVALID_IV".to_string())?;
    let tag = BASE64
        .decode(&enc.auth_tag)
        .map_err(|_| "INVALID_TAG".to_string())?;
    let ct = BASE64
        .decode(&enc.ciphertext)
        .map_err(|_| "INVALID_CIPHERTEXT".to_string())?;
    if iv.len() != 12 || tag.len() != 16 {
        return Err("INVALID_GCM_PARAMS".to_string());
    }
    let key = derive_scrypt_key(passphrase, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    let mut combined = Vec::with_capacity(ct.len() + tag.len());
    combined.extend_from_slice(&ct);
    combined.extend_from_slice(&tag);
    let plaintext = cipher
        .decrypt(Nonce::from_slice(&iv), combined.as_slice())
        .map_err(|_| "DECRYPT_AUTH_FAILED".to_string())?;
    serde_json::from_slice(&plaintext).map_err(|e| format!("ENVELOPE_JSON_INVALID: {e}"))
}

fn decode_remote_bytes(
    bytes: &[u8],
    passphrase: Option<&str>,
) -> Result<LocalSyncEnvelope, String> {
    let val: serde_json::Value =
        serde_json::from_slice(bytes).map_err(|e| format!("REMOTE_JSON_INVALID: {e}"))?;
    if val.get("encrypted").and_then(serde_json::Value::as_bool) == Some(true) {
        let pass = passphrase
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "no_passphrase".to_string())?;
        let enc: LocalSyncEncryptedEnvelope =
            serde_json::from_value(val).map_err(|e| format!("ENCRYPTED_ENVELOPE_INVALID: {e}"))?;
        decrypt_local_sync_envelope(&enc, pass)
    } else {
        serde_json::from_value(val).map_err(|e| format!("PLAIN_ENVELOPE_INVALID: {e}"))
    }
}

fn encode_sync_bytes(
    envelope: &LocalSyncEnvelope,
    passphrase: Option<&str>,
) -> Result<Vec<u8>, String> {
    if let Some(pass) = passphrase.filter(|s| !s.is_empty()) {
        let enc = encrypt_local_sync_envelope(envelope, pass)?;
        serde_json::to_vec_pretty(&enc).map_err(|e| e.to_string())
    } else {
        serde_json::to_vec_pretty(envelope).map_err(|e| e.to_string())
    }
}

/// Sync a local envelope against a shared folder (atomic write + LWW/tombstone merge).
pub fn sync_local_folder(
    folder: &Path,
    local: &LocalSyncEnvelope,
    passphrase: Option<&str>,
    now_iso: &str,
) -> Result<(LocalSyncEnvelope, LocalSyncRunResult), String> {
    if !folder.exists() {
        fs::create_dir_all(folder).map_err(|e| format!("FOLDER_CREATE_FAILED: {e}"))?;
    }
    let target_file = folder.join(SYNC_FILENAME);
    let (merged, stats, downloaded) = if target_file.is_file() {
        let bytes = fs::read(&target_file).map_err(|e| format!("FOLDER_READ_FAILED: {e}"))?;
        let remote = decode_remote_bytes(&bytes, passphrase)?;
        let (m, s) = merge_envelopes(local, &remote, now_iso);
        (m, s, true)
    } else {
        let (m, s) = merge_envelopes(
            local,
            &LocalSyncEnvelope {
                schema: 1,
                device_id: local.device_id.clone(),
                exported_at: now_iso.to_string(),
                entities: Vec::new(),
                tombstones: Vec::new(),
            },
            now_iso,
        );
        (m, s, false)
    };

    let out_bytes = encode_sync_bytes(&merged, passphrase)?;
    let tmp_file = folder.join(format!("{SYNC_FILENAME}.{}.tmp", std::process::id()));
    fs::write(&tmp_file, &out_bytes).map_err(|e| format!("FOLDER_WRITE_FAILED: {e}"))?;
    if let Err(err) = fs::rename(&tmp_file, &target_file) {
        let _ = fs::remove_file(&tmp_file);
        return Err(format!("FOLDER_RENAME_FAILED: {err}"));
    }

    Ok((
        merged,
        LocalSyncRunResult {
            ok: true,
            mode: "folder".to_string(),
            stats: Some(stats),
            uploaded: Some(true),
            downloaded: Some(downloaded),
            etag: None,
            skipped_reason: None,
            error: None,
        },
    ))
}

/// Validate a WebDAV endpoint URL (public HTTPS/HTTP, or RFC1918/Tailscale LAN when `allow_lan` is true).
/// Cloud metadata (`169.254.169.254`) and link-local addresses are ALWAYS rejected.
pub fn validate_webdav_url(raw: &str, allow_lan: bool) -> Result<Url, String> {
    let parsed = Url::parse(raw.trim()).map_err(|e| format!("INVALID_WEBDAV_URL: {e}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("WEBDAV_SCHEME_FORBIDDEN".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("WEBDAV_USERINFO_FORBIDDEN".to_string());
    }
    if parse_public_url_syntax(parsed.as_str()).is_ok() {
        return Ok(parsed);
    }
    if allow_lan {
        if let Some(host) = parsed.host_str() {
            if is_private_lan_ipv4(host) || host == "127.0.0.1" || host == "localhost" {
                return Ok(parsed);
            }
        }
    }
    Err("WEBDAV_SSRF_BLOCKED".to_string())
}

/// Sync a local envelope against a WebDAV server (`GET` + LWW merge + conditional `PUT`).
#[allow(clippy::too_many_arguments)]
pub async fn sync_webdav(
    base_url: &str,
    remote_path: &str,
    username: &str,
    password: &str,
    allow_lan: bool,
    local: &LocalSyncEnvelope,
    passphrase: Option<&str>,
    now_iso: &str,
) -> Result<(LocalSyncEnvelope, LocalSyncRunResult), String> {
    let base = validate_webdav_url(base_url, allow_lan)?;
    let clean_path = remote_path.trim().trim_start_matches('/');
    let file_rel = if clean_path.is_empty() {
        SYNC_FILENAME.to_string()
    } else if clean_path.ends_with(".json") {
        clean_path.to_string()
    } else {
        format!("{}/{SYNC_FILENAME}", clean_path.trim_end_matches('/'))
    };
    let target_url = format!("{}/{}", base.as_str().trim_end_matches('/'), file_rel);

    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("WEBDAV_CLIENT_ERROR: {e}"))?;

    let basic = format!("Basic {}", BASE64.encode(format!("{username}:{password}")));

    let get_resp = client
        .request(Method::GET, &target_url)
        .header(AUTHORIZATION, &basic)
        .send()
        .await
        .map_err(|e| format!("WEBDAV_GET_FAILED: {e}"))?;

    let (remote_opt, remote_etag) = if get_resp.status().is_success() {
        let etag = get_resp
            .headers()
            .get(ETAG)
            .and_then(|v| v.to_str().ok())
            .map(ToOwned::to_owned);
        let bytes = get_resp
            .bytes()
            .await
            .map_err(|e| format!("WEBDAV_READ_FAILED: {e}"))?;
        let env = decode_remote_bytes(&bytes, passphrase)?;
        (Some(env), etag)
    } else if get_resp.status().as_u16() == 404 {
        (None, None)
    } else {
        return Err(format!("WEBDAV_HTTP_{}", get_resp.status().as_u16()));
    };

    let (merged, stats, downloaded) = if let Some(remote) = remote_opt {
        let (m, s) = merge_envelopes(local, &remote, now_iso);
        (m, s, true)
    } else {
        let (m, s) = merge_envelopes(
            local,
            &LocalSyncEnvelope {
                schema: 1,
                device_id: local.device_id.clone(),
                exported_at: now_iso.to_string(),
                entities: Vec::new(),
                tombstones: Vec::new(),
            },
            now_iso,
        );
        (m, s, false)
    };

    let body = encode_sync_bytes(&merged, passphrase)?;
    let mut put = client
        .request(Method::PUT, &target_url)
        .header(AUTHORIZATION, &basic)
        .header(CONTENT_TYPE, "application/json; charset=utf-8")
        .body(body);
    if let Some(ref et) = remote_etag {
        put = put.header(IF_MATCH, et);
    }
    let put_resp = put
        .send()
        .await
        .map_err(|e| format!("WEBDAV_PUT_FAILED: {e}"))?;
    if !put_resp.status().is_success() {
        return Err(format!("WEBDAV_PUT_HTTP_{}", put_resp.status().as_u16()));
    }
    let new_etag = put_resp
        .headers()
        .get(ETAG)
        .and_then(|v| v.to_str().ok())
        .map(ToOwned::to_owned)
        .or(remote_etag);

    Ok((
        merged,
        LocalSyncRunResult {
            ok: true,
            mode: "webdav".to_string(),
            stats: Some(stats),
            uploaded: Some(true),
            downloaded: Some(downloaded),
            etag: new_etag,
            skipped_reason: None,
            error: None,
        },
    ))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use crate::merge::LocalSyncEntityRecord;

    #[test]
    fn scrypt_aes_gcm_roundtrip_and_wrong_passphrase_rejected() {
        let env = LocalSyncEnvelope {
            schema: 1,
            device_id: "dev-a".to_string(),
            exported_at: "2026-12-20T08:00:00Z".to_string(),
            entities: vec![LocalSyncEntityRecord {
                kind: "bookmark".to_string(),
                id: "b1".to_string(),
                updated_at: "2026-12-20T08:00:00Z".to_string(),
                deleted_at: None,
                device_id: "dev-a".to_string(),
                payload: serde_json::json!({"url": "https://example.com/a"}),
            }],
            tombstones: Vec::new(),
        };
        let enc = encrypt_local_sync_envelope(&env, "correct-horse-pass").unwrap();
        assert!(enc.encrypted);
        assert_eq!(enc.kdf, "scrypt");
        assert_eq!(enc.algorithm, "aes-256-gcm");
        assert!(!enc.ciphertext.contains("example.com"));

        let dec = decrypt_local_sync_envelope(&enc, "correct-horse-pass").unwrap();
        assert_eq!(dec.entities.len(), 1);
        assert_eq!(dec.entities[0].id, "b1");

        assert!(decrypt_local_sync_envelope(&enc, "wrong-pass").is_err());
    }

    #[test]
    fn folder_sync_merges_encrypted_envelopes_across_devices() {
        let dir = tempfile::tempdir().unwrap();
        let dev_a = LocalSyncEnvelope {
            schema: 1,
            device_id: "dev-a".to_string(),
            exported_at: "2026-12-20T08:00:00Z".to_string(),
            entities: vec![LocalSyncEntityRecord {
                kind: "bookmark".to_string(),
                id: "b1".to_string(),
                updated_at: "2026-12-20T08:00:00Z".to_string(),
                deleted_at: None,
                device_id: "dev-a".to_string(),
                payload: serde_json::json!({"title": "A"}),
            }],
            tombstones: Vec::new(),
        };
        let (_, res1) =
            sync_local_folder(dir.path(), &dev_a, Some("sync-pass-123"), "2026-12-20T08:00:00Z")
                .unwrap();
        assert!(res1.ok);

        let dev_b = LocalSyncEnvelope {
            schema: 1,
            device_id: "dev-b".to_string(),
            exported_at: "2026-12-20T09:00:00Z".to_string(),
            entities: vec![LocalSyncEntityRecord {
                kind: "bookmark".to_string(),
                id: "b2".to_string(),
                updated_at: "2026-12-20T09:00:00Z".to_string(),
                deleted_at: None,
                device_id: "dev-b".to_string(),
                payload: serde_json::json!({"title": "B"}),
            }],
            tombstones: Vec::new(),
        };
        let (merged, res2) =
            sync_local_folder(dir.path(), &dev_b, Some("sync-pass-123"), "2026-12-20T09:00:00Z")
                .unwrap();
        assert!(res2.ok);
        assert_eq!(merged.entities.len(), 2);
    }

    #[test]
    fn webdav_url_guard_blocks_metadata_and_private_unless_allowed() {
        assert!(validate_webdav_url("https://dav.example.com/gn", false).is_ok());
        assert!(validate_webdav_url("http://169.254.169.254/latest", true).is_err());
        assert!(validate_webdav_url("http://192.168.1.5/dav", false).is_err());
        assert!(validate_webdav_url("http://192.168.1.5/dav", true).is_ok());
    }
}
