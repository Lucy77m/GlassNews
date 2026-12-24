//! R21 Bidirectional RSS sync client for self-hosted FreshRSS (Google Reader API)
//! and Miniflux v1 API.
//!
//! Credentials live exclusively in `gn-vault` (`feed-sync-secret:<accountId>`) and
//! are never stored in SQLite or settings.

use std::time::Duration;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use gn_db::repo::feeds_sync::{
    delete_feed_sync_outbox_item, list_feed_sync_outbox, mark_feed_sync_outbox_failure,
    upsert_feed, upsert_feed_group, upsert_feed_sync_item_map, FeedSyncAccountRow,
};
use gn_domain::parse_public_url_syntax;
use reqwest::header::{AUTHORIZATION, CONTENT_TYPE};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use url::Url;

use crate::lan_transfer::is_private_lan_ipv4;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedSyncSecretPayload {
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub api_token: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedSyncRunOutcome {
    pub ok: bool,
    pub account_id: String,
    pub provider: String,
    pub flushed_outbox: usize,
    pub imported: usize,
    pub updated: usize,
    pub marked_read: usize,
    pub marked_starred: usize,
    pub groups: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skipped_reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Validate a FreshRSS / Miniflux base URL (public HTTPS/HTTP, or LAN when `allow_lan` is true).
/// Cloud metadata (`169.254.169.254`) and link-local addresses are ALWAYS blocked.
pub fn validate_feed_sync_base_url(raw: &str, allow_lan: bool) -> Result<Url, String> {
    let parsed = Url::parse(raw.trim()).map_err(|e| format!("INVALID_SYNC_URL: {e}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("SYNC_SCHEME_FORBIDDEN".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("SYNC_USERINFO_FORBIDDEN".to_string());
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
    Err("SYNC_SSRF_BLOCKED".to_string())
}

/// Perform a bidirectional sync pass against FreshRSS or Miniflux.
pub async fn sync_feed_account(
    conn: &Connection,
    account: &FeedSyncAccountRow,
    secret: &FeedSyncSecretPayload,
    now_ms: i64,
) -> FeedSyncRunOutcome {
    if !account.enabled {
        return FeedSyncRunOutcome {
            ok: false,
            account_id: account.id.clone(),
            provider: account.provider.clone(),
            flushed_outbox: 0,
            imported: 0,
            updated: 0,
            marked_read: 0,
            marked_starred: 0,
            groups: 0,
            skipped_reason: Some("disabled".to_string()),
            error: None,
        };
    }

    let base = match validate_feed_sync_base_url(&account.base_url, account.allow_lan_self_hosted) {
        Ok(u) => u.as_str().trim_end_matches('/').to_string(),
        Err(err) => {
            return FeedSyncRunOutcome {
                ok: false,
                account_id: account.id.clone(),
                provider: account.provider.clone(),
                flushed_outbox: 0,
                imported: 0,
                updated: 0,
                marked_read: 0,
                marked_starred: 0,
                groups: 0,
                skipped_reason: None,
                error: Some(err),
            };
        }
    };

    let client = match reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(15))
        .build()
    {
        Ok(c) => c,
        Err(err) => {
            return FeedSyncRunOutcome {
                ok: false,
                account_id: account.id.clone(),
                provider: account.provider.clone(),
                flushed_outbox: 0,
                imported: 0,
                updated: 0,
                marked_read: 0,
                marked_starred: 0,
                groups: 0,
                skipped_reason: None,
                error: Some(err.to_string()),
            };
        }
    };

    let res = if account.provider == "miniflux" {
        sync_miniflux(&client, conn, account, &base, secret, now_ms).await
    } else {
        sync_freshrss(&client, conn, account, &base, secret, now_ms).await
    };

    match res {
        Ok(outcome) => outcome,
        Err(err) => FeedSyncRunOutcome {
            ok: false,
            account_id: account.id.clone(),
            provider: account.provider.clone(),
            flushed_outbox: 0,
            imported: 0,
            updated: 0,
            marked_read: 0,
            marked_starred: 0,
            groups: 0,
            skipped_reason: None,
            error: Some(err),
        },
    }
}

async fn sync_miniflux(
    client: &reqwest::Client,
    conn: &Connection,
    account: &FeedSyncAccountRow,
    base: &str,
    secret: &FeedSyncSecretPayload,
    now_ms: i64,
) -> Result<FeedSyncRunOutcome, String> {
    let auth_header: (&str, String) = if let Some(tok) =
        secret.api_token.as_deref().map(str::trim).filter(|s| !s.is_empty())
    {
        ("X-Auth-Token", tok.to_string())
    } else if let Some(pwd) = secret.password.as_deref().filter(|s| !s.is_empty()) {
        (
            "Authorization",
            format!("Basic {}", BASE64.encode(format!("{}:{pwd}", account.username))),
        )
    } else {
        return Err("missing_secret".to_string());
    };

    // 1. Flush outbox
    let outbox = list_feed_sync_outbox(conn, &account.id).map_err(|e| e.to_string())?;
    let mut flushed = 0_usize;
    let mut marked_read = 0_usize;
    let mut marked_starred = 0_usize;
    for item in outbox {
        let Ok(entry_id) = item.remote_id.parse::<i64>() else {
            let _ = delete_feed_sync_outbox_item(conn, &item.id);
            continue;
        };
        let req_res = if item.action == "read" || item.action == "unread" {
            let status = if item.action == "read" { "read" } else { "unread" };
            client
                .put(format!("{base}/v1/entries"))
                .header(auth_header.0, &auth_header.1)
                .header(CONTENT_TYPE, "application/json")
                .body(serde_json::json!({ "entry_ids": [entry_id], "status": status }).to_string())
                .send()
                .await
        } else {
            client
                .put(format!("{base}/v1/entries/{entry_id}/bookmark"))
                .header(auth_header.0, &auth_header.1)
                .send()
                .await
        };
        match req_res {
            Ok(r) if r.status().is_success() => {
                let _ = delete_feed_sync_outbox_item(conn, &item.id);
                flushed += 1;
                if item.action == "read" {
                    marked_read += 1;
                } else if item.action == "star" {
                    marked_starred += 1;
                }
            }
            Ok(r) => {
                let _ = mark_feed_sync_outbox_failure(
                    conn,
                    &item.id,
                    &format!("HTTP {}", r.status().as_u16()),
                );
            }
            Err(err) => {
                let _ = mark_feed_sync_outbox_failure(conn, &item.id, &err.to_string());
            }
        }
    }

    // 2. Fetch feeds & categories
    let feeds_resp = client
        .get(format!("{base}/v1/feeds"))
        .header(auth_header.0, &auth_header.1)
        .send()
        .await
        .map_err(|e| format!("MINIFLUX_FEEDS_ERR: {e}"))?;
    if !feeds_resp.status().is_success() {
        return Err(format!("MINIFLUX_HTTP_{}", feeds_resp.status().as_u16()));
    }
    let feeds_json: Value = serde_json::from_slice(
        &feeds_resp.bytes().await.map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    let mut groups = 0_usize;
    let mut imported = 0_usize;
    if let Some(arr) = feeds_json.as_array() {
        for f in arr {
            let feed_url = f.get("feed_url").and_then(Value::as_str).unwrap_or_default();
            let title = f.get("title").and_then(Value::as_str).unwrap_or(feed_url);
            if parse_public_url_syntax(feed_url).is_ok() {
                let _ = upsert_feed(
                    conn,
                    feed_url,
                    title,
                    f.get("site_url").and_then(Value::as_str),
                    "global",
                    "hot",
                    true,
                    now_ms,
                );
                imported += 1;
            }
            if let Some(cat_title) = f
                .get("category")
                .and_then(|c| c.get("title"))
                .and_then(Value::as_str)
            {
                let _ = upsert_feed_group(conn, None, cat_title, None, 0, "sync", now_ms);
                groups += 1;
            }
        }
    }

    // 3. Fetch latest unread entries
    let entries_resp = client
        .get(format!("{base}/v1/entries?limit=100&order=published_at&direction=desc"))
        .header(auth_header.0, &auth_header.1)
        .send()
        .await
        .map_err(|e| format!("MINIFLUX_ENTRIES_ERR: {e}"))?;
    let mut updated = 0_usize;
    if entries_resp.status().is_success() {
        if let Ok(bytes) = entries_resp.bytes().await {
            if let Ok(json) = serde_json::from_slice::<Value>(&bytes) {
                if let Some(entries) = json.get("entries").and_then(Value::as_array) {
                    for e in entries {
                        let rid = e
                            .get("id")
                            .and_then(Value::as_i64)
                            .map(|n| n.to_string())
                            .unwrap_or_default();
                        let state = e.get("status").and_then(Value::as_str).unwrap_or("unread");
                        if !rid.is_empty() {
                            let _ = upsert_feed_sync_item_map(
                                conn,
                                &account.id,
                                &rid,
                                None,
                                state,
                                now_ms,
                            );
                            updated += 1;
                        }
                    }
                }
            }
        }
    }

    Ok(FeedSyncRunOutcome {
        ok: true,
        account_id: account.id.clone(),
        provider: "miniflux".to_string(),
        flushed_outbox: flushed,
        imported,
        updated,
        marked_read,
        marked_starred,
        groups,
        skipped_reason: None,
        error: None,
    })
}

async fn sync_freshrss(
    client: &reqwest::Client,
    conn: &Connection,
    account: &FeedSyncAccountRow,
    base: &str,
    secret: &FeedSyncSecretPayload,
    now_ms: i64,
) -> Result<FeedSyncRunOutcome, String> {
    let auth_token = if let Some(tok) =
        secret.api_token.as_deref().map(str::trim).filter(|s| !s.is_empty())
    {
        tok.to_string()
    } else if let Some(pwd) = secret.password.as_deref().filter(|s| !s.is_empty()) {
        // FreshRSS Google Reader ClientLogin
        let form_body = format!(
            "Email={}&Passwd={}",
            percent_encoding::utf8_percent_encode(
                account.username.as_str(),
                percent_encoding::NON_ALPHANUMERIC
            ),
            percent_encoding::utf8_percent_encode(pwd, percent_encoding::NON_ALPHANUMERIC)
        );
        let resp = client
            .post(format!("{base}/accounts/ClientLogin"))
            .header(CONTENT_TYPE, "application/x-www-form-urlencoded")
            .body(form_body)
            .send()
            .await
            .map_err(|e| format!("FRESHRSS_LOGIN_ERR: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("FRESHRSS_AUTH_HTTP_{}", resp.status().as_u16()));
        }
        let body = resp.text().await.map_err(|e| e.to_string())?;
        body.lines()
            .find_map(|l| l.strip_prefix("Auth=").map(str::trim))
            .map(ToOwned::to_owned)
            .ok_or_else(|| "FRESHRSS_AUTH_TOKEN_MISSING".to_string())?
    } else {
        return Err("missing_secret".to_string());
    };

    let auth_val = format!("GoogleLogin auth={auth_token}");

    // 1. Flush outbox via edit-tag
    let outbox = list_feed_sync_outbox(conn, &account.id).map_err(|e| e.to_string())?;
    let mut flushed = 0_usize;
    let mut marked_read = 0_usize;
    let mut marked_starred = 0_usize;
    for item in outbox {
        let (param_key, tag_val) = match item.action.as_str() {
            "read" => ("a", "user/-/state/com.google/read"),
            "unread" => ("r", "user/-/state/com.google/read"),
            "star" => ("a", "user/-/state/com.google/starred"),
            _ => ("r", "user/-/state/com.google/starred"),
        };
        let form_body = format!(
            "i={}&{}={}",
            percent_encoding::utf8_percent_encode(
                item.remote_id.as_str(),
                percent_encoding::NON_ALPHANUMERIC
            ),
            param_key,
            percent_encoding::utf8_percent_encode(tag_val, percent_encoding::NON_ALPHANUMERIC)
        );
        let req_res = client
            .post(format!("{base}/reader/api/0/edit-tag"))
            .header(AUTHORIZATION, &auth_val)
            .header(CONTENT_TYPE, "application/x-www-form-urlencoded")
            .body(form_body)
            .send()
            .await;
        match req_res {
            Ok(r) if r.status().is_success() => {
                let _ = delete_feed_sync_outbox_item(conn, &item.id);
                flushed += 1;
                if item.action == "read" {
                    marked_read += 1;
                } else if item.action == "star" {
                    marked_starred += 1;
                }
            }
            Ok(r) => {
                let _ = mark_feed_sync_outbox_failure(
                    conn,
                    &item.id,
                    &format!("HTTP {}", r.status().as_u16()),
                );
            }
            Err(err) => {
                let _ = mark_feed_sync_outbox_failure(conn, &item.id, &err.to_string());
            }
        }
    }

    // 2. Fetch subscriptions
    let subs_resp = client
        .get(format!("{base}/reader/api/0/subscription/list?output=json"))
        .header(AUTHORIZATION, &auth_val)
        .send()
        .await
        .map_err(|e| format!("FRESHRSS_SUBS_ERR: {e}"))?;
    if !subs_resp.status().is_success() {
        return Err(format!("FRESHRSS_HTTP_{}", subs_resp.status().as_u16()));
    }
    let subs_json: Value = serde_json::from_slice(
        &subs_resp.bytes().await.map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    let mut imported = 0_usize;
    let mut groups = 0_usize;
    if let Some(subs) = subs_json.get("subscriptions").and_then(Value::as_array) {
        for sub in subs {
            let url = sub.get("url").and_then(Value::as_str).unwrap_or_default();
            let title = sub.get("title").and_then(Value::as_str).unwrap_or(url);
            if parse_public_url_syntax(url).is_ok() {
                let _ = upsert_feed(
                    conn,
                    url,
                    title,
                    sub.get("htmlUrl").and_then(Value::as_str),
                    "global",
                    "hot",
                    true,
                    now_ms,
                );
                imported += 1;
            }
            if let Some(cats) = sub.get("categories").and_then(Value::as_array) {
                for cat in cats {
                    if let Some(lbl) = cat.get("label").and_then(Value::as_str) {
                        let _ = upsert_feed_group(conn, None, lbl, None, 0, "sync", now_ms);
                        groups += 1;
                    }
                }
            }
        }
    }

    Ok(FeedSyncRunOutcome {
        ok: true,
        account_id: account.id.clone(),
        provider: "freshrss".to_string(),
        flushed_outbox: flushed,
        imported,
        updated: 0,
        marked_read,
        marked_starred,
        groups,
        skipped_reason: None,
        error: None,
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn feed_sync_url_guard_enforces_ssrf_and_lan_policy() {
        assert!(validate_feed_sync_base_url("https://rss.example.com/api/greader.php", false).is_ok());
        assert!(validate_feed_sync_base_url("http://169.254.169.254/", true).is_err());
        assert!(validate_feed_sync_base_url("http://192.168.1.20:8080/api", false).is_err());
        assert!(validate_feed_sync_base_url("http://192.168.1.20:8080/api", true).is_ok());
    }
}
