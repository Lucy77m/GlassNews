//! 9-channel pure HTTP Webhook formatters & SSRF-verified dispatcher.
//!
//! Supported channels: `feishu`, `dingtalk`, `wecom`, `telegram`, `bark`,
//! `ntfy`, `discord`, `slack`, `generic`.
//!
//! Hard guardrails:
//! - Webhook URL, signing secret, and auth headers live exclusively in `gn-vault`
//!   (`webhook-secret:<channelId>`) and NEVER appear in SQLite, settings, or logs.
//! - Outbound URLs pass strict public SSRF verification (`parse_public_url_syntax`,
//!   `RoutingClient` with 0 redirects).
//! - 15-second per-channel cooldown enforced against `webhook_deliveries`.

use std::time::Duration;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use gn_db::repo::briefings_stats::{last_webhook_delivery_ms, record_webhook_delivery};
use gn_domain::parse_public_url_syntax;
use gn_net::{FetchLimits, RequestOptions, RouteMode, RoutingClient};
use hmac::{Hmac, Mac};
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

type HmacSha256 = Hmac<Sha256>;

/// Per-channel push cooldown (15 seconds).
pub const WEBHOOK_COOLDOWN_MS: i64 = 15_000;

/// All 9 supported Webhook channel types.
pub const WEBHOOK_CHANNEL_TYPES: &[&str] = &[
    "feishu",
    "dingtalk",
    "wecom",
    "telegram",
    "bark",
    "ntfy",
    "discord",
    "slack",
    "generic",
];

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebhookChannelOptions {
    pub telegram_chat_id: Option<String>,
    pub bark_group: Option<String>,
    pub bark_level: Option<String>,
    pub ntfy_topic: Option<String>,
    pub ntfy_priority: Option<u8>,
    pub use_proxy: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebhookSecretPayload {
    pub url: String,
    #[serde(default)]
    pub signing_secret: Option<String>,
    #[serde(default)]
    pub auth_header: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebhookDigestItem {
    pub title: String,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub source_label: Option<String>,
    #[serde(default)]
    pub summary: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebhookDigestPayload {
    pub event_kind: String,
    pub title: String,
    #[serde(default)]
    pub summary: Option<String>,
    #[serde(default)]
    pub items: Vec<WebhookDigestItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebhookDispatchResult {
    pub ok: bool,
    pub status: String, // "sent" | "failed" | "skipped" | "blocked"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub http_status: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cooldown_remaining_ms: Option<i64>,
}

/// Mask a webhook URL for safe display (keeps only scheme + host + `••••`).
#[must_use]
pub fn mask_webhook_endpoint(raw_url: &str) -> String {
    match url::Url::parse(raw_url.trim()) {
        Ok(u) => format!("{}://{}/••••", u.scheme(), u.host_str().unwrap_or("unknown")),
        Err(_) => "••••".to_string(),
    }
}

fn format_markdown_lines(digest: &WebhookDigestPayload) -> String {
    let mut lines = vec![format!("**{}**", digest.title.trim())];
    if let Some(ref s) = digest.summary {
        if !s.trim().is_empty() {
            lines.push(s.trim().to_string());
        }
    }
    for (idx, item) in digest.items.iter().take(8).enumerate() {
        let mut line = format!("{}. {}", idx + 1, item.title.trim());
        if let Some(ref u) = item.url {
            if parse_public_url_syntax(u).is_ok() {
                line.push_str(&format!(" ({u})"));
            }
        }
        lines.push(line);
    }
    lines.join("\n")
}

fn sign_feishu(timestamp_sec: i64, secret: &str) -> Option<String> {
    let string_to_sign = format!("{timestamp_sec}\n{secret}");
    let mut mac = HmacSha256::new_from_slice(string_to_sign.as_bytes()).ok()?;
    mac.update(b"");
    Some(BASE64.encode(mac.finalize().into_bytes()))
}

fn sign_dingtalk(timestamp_ms: i64, secret: &str) -> Option<String> {
    let string_to_sign = format!("{timestamp_ms}\n{secret}");
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).ok()?;
    mac.update(string_to_sign.as_bytes());
    let b64 = BASE64.encode(mac.finalize().into_bytes());
    Some(utf8_percent_encode(&b64, NON_ALPHANUMERIC).to_string())
}

pub type BuiltWebhookRequest = (String, Vec<(String, String)>, Value);

/// Build `(target_url, extra_headers, json_body)` for any of the 9 supported Webhook channels.
pub fn build_webhook_request(
    channel_type: &str,
    secret: &WebhookSecretPayload,
    options: Option<&WebhookChannelOptions>,
    digest: &WebhookDigestPayload,
    now_ms: i64,
) -> Result<BuiltWebhookRequest, String> {
    let base_url = secret.url.trim();
    parse_public_url_syntax(base_url).map_err(|e| format!("WEBHOOK_SSRF_BLOCKED: {e}"))?;

    let text = format_markdown_lines(digest);
    let mut target_url = base_url.to_string();
    let mut headers = Vec::new();
    if let Some(ref ah) = secret.auth_header {
        if !ah.trim().is_empty() {
            headers.push(("Authorization".to_string(), ah.trim().to_string()));
        }
    }

    let body = match channel_type.trim() {
        "feishu" => {
            let mut payload = json!({
                "msg_type": "text",
                "content": { "text": text }
            });
            if let Some(ref sig_secret) = secret.signing_secret {
                if !sig_secret.trim().is_empty() {
                    let ts = now_ms / 1000;
                    if let Some(sign) = sign_feishu(ts, sig_secret.trim()) {
                        payload["timestamp"] = json!(ts.to_string());
                        payload["sign"] = json!(sign);
                    }
                }
            }
            payload
        }
        "dingtalk" => {
            if let Some(ref sig_secret) = secret.signing_secret {
                if !sig_secret.trim().is_empty() {
                    if let Some(sign) = sign_dingtalk(now_ms, sig_secret.trim()) {
                        let sep = if target_url.contains('?') { '&' } else { '?' };
                        target_url = format!("{target_url}{sep}timestamp={now_ms}&sign={sign}");
                    }
                }
            }
            json!({
                "msgtype": "markdown",
                "markdown": { "title": digest.title.trim(), "text": text }
            })
        }
        "wecom" => json!({
            "msgtype": "markdown",
            "markdown": { "content": text }
        }),
        "telegram" => json!({
            "chat_id": options.and_then(|o| o.telegram_chat_id.as_deref()).unwrap_or(""),
            "text": text,
            "disable_web_page_preview": true
        }),
        "bark" => json!({
            "title": digest.title.trim(),
            "body": text,
            "group": options.and_then(|o| o.bark_group.as_deref()).unwrap_or("GlassNews"),
            "level": options.and_then(|o| o.bark_level.as_deref()).unwrap_or("active")
        }),
        "ntfy" => json!({
            "topic": options.and_then(|o| o.ntfy_topic.as_deref()).unwrap_or("glassnews"),
            "title": digest.title.trim(),
            "message": text,
            "priority": options.and_then(|o| o.ntfy_priority).unwrap_or(3)
        }),
        "discord" => json!({
            "content": text.chars().take(1900).collect::<String>()
        }),
        "slack" => json!({
            "text": text
        }),
        _ => json!({
            "eventKind": digest.event_kind,
            "title": digest.title,
            "summary": digest.summary,
            "items": digest.items,
            "generatedAtMs": now_ms
        }),
    };

    Ok((target_url, headers, body))
}

/// Dispatch a Webhook digest with 15s cooldown, strict SSRF verification, and DB audit.
#[allow(clippy::too_many_arguments)]
pub async fn dispatch_webhook_digest(
    conn: &Connection,
    client: &RoutingClient,
    channel_id: &str,
    channel_type: &str,
    secret: &WebhookSecretPayload,
    options: Option<&WebhookChannelOptions>,
    digest: &WebhookDigestPayload,
    now_ms: i64,
) -> WebhookDispatchResult {
    let mut hasher = Sha256::new();
    hasher.update(format!("{channel_id}|{}|{}", digest.event_kind, digest.title).as_bytes());
    let dedupe_key = format!("{:x}", hasher.finalize());

    if let Ok(Some(last_ms)) = last_webhook_delivery_ms(conn, channel_id) {
        let elapsed = now_ms.saturating_sub(last_ms);
        if elapsed < WEBHOOK_COOLDOWN_MS {
            let remaining = WEBHOOK_COOLDOWN_MS - elapsed;
            let _ = record_webhook_delivery(
                conn,
                &dedupe_key,
                channel_id,
                channel_type,
                &digest.event_kind,
                &digest.title,
                "blocked",
                Some(429),
                Some("WEBHOOK_RATE_LIMITED"),
                now_ms,
            );
            return WebhookDispatchResult {
                ok: false,
                status: "blocked".to_string(),
                http_status: Some(429),
                error: Some("WEBHOOK_RATE_LIMITED".to_string()),
                cooldown_remaining_ms: Some(remaining),
            };
        }
    }

    let (target_url, headers, body_json) =
        match build_webhook_request(channel_type, secret, options, digest, now_ms) {
            Ok(v) => v,
            Err(err) => {
                let _ = record_webhook_delivery(
                    conn,
                    &dedupe_key,
                    channel_id,
                    channel_type,
                    &digest.event_kind,
                    &digest.title,
                    "blocked",
                    None,
                    Some(&err),
                    now_ms,
                );
                return WebhookDispatchResult {
                    ok: false,
                    status: "blocked".to_string(),
                    http_status: None,
                    error: Some(err),
                    cooldown_remaining_ms: None,
                };
            }
        };

    let body_bytes = serde_json::to_vec(&body_json).unwrap_or_default();
    let route = if options.and_then(|o| o.use_proxy).unwrap_or(false) {
        RouteMode::Auto
    } else {
        RouteMode::Direct
    };
    let limits = FetchLimits::new(512 * 1024, 0, Duration::from_secs(10));
    let req_opts = RequestOptions::post_json(body_bytes, headers);

    match client
        .fetch_with_options(&target_url, &limits, route, &req_opts)
        .await
    {
        Ok(outcome) => {
            let status_code = outcome.value.status;
            let ok = (200..300).contains(&status_code);
            let status_label = if ok { "sent" } else { "failed" };
            let err_msg = (!ok).then(|| format!("HTTP_{status_code}"));
            let _ = record_webhook_delivery(
                conn,
                &dedupe_key,
                channel_id,
                channel_type,
                &digest.event_kind,
                &digest.title,
                status_label,
                Some(i64::from(status_code)),
                err_msg.as_deref(),
                now_ms,
            );
            WebhookDispatchResult {
                ok,
                status: status_label.to_string(),
                http_status: Some(status_code),
                error: err_msg,
                cooldown_remaining_ms: None,
            }
        }
        Err(_err) => {
            // Never echo raw webhook URL in error strings.
            let sanitized_err = "WEBHOOK_TRANSPORT_ERROR".to_string();
            let _ = record_webhook_delivery(
                conn,
                &dedupe_key,
                channel_id,
                channel_type,
                &digest.event_kind,
                &digest.title,
                "failed",
                None,
                Some(&sanitized_err),
                now_ms,
            );
            WebhookDispatchResult {
                ok: false,
                status: "failed".to_string(),
                http_status: None,
                error: Some(sanitized_err),
                cooldown_remaining_ms: None,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn formats_all_9_webhook_channels_and_blocks_ssrf() {
        let digest = WebhookDigestPayload {
            event_kind: "manual".to_string(),
            title: "Daily Digest".to_string(),
            summary: Some("Top 2 items".to_string()),
            items: vec![WebhookDigestItem {
                title: "Item 1".to_string(),
                url: Some("https://news.example.com/1".to_string()),
                source_label: None,
                summary: None,
            }],
        };
        let secret = WebhookSecretPayload {
            url: "https://hooks.example.com/webhook/abc".to_string(),
            signing_secret: Some("my-hmac-key".to_string()),
            auth_header: None,
        };
        for ch in WEBHOOK_CHANNEL_TYPES {
            let (url, _, body) = build_webhook_request(ch, &secret, None, &digest, 1_797_757_200_000).unwrap();
            assert!(url.starts_with("https://hooks.example.com/webhook/abc"));
            if *ch == "feishu" {
                assert!(body.get("sign").is_some());
            }
            if *ch == "dingtalk" {
                assert!(url.contains("sign="));
            }
        }

        let ssrf_secret = WebhookSecretPayload {
            url: "http://127.0.0.1:8080/hook".to_string(),
            signing_secret: None,
            auth_header: None,
        };
        assert!(build_webhook_request("generic", &ssrf_secret, None, &digest, 1).is_err());
        assert_eq!(
            mask_webhook_endpoint("https://open.feishu.cn/open-apis/bot/v2/hook/secret-id"),
            "https://open.feishu.cn/••••"
        );
    }
}
