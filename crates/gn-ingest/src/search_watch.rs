//! R20 Topic Search Watch engine: Zero-Key RSS search (`bing-news-rss`,
//! `google-news-rss`, `custom-rss-template`) plus strictly optional BYOK
//! providers (`tavily`, `brave`, `deepseek-web`, `custom-search-api`).
//!
//! Hard guardrails:
//! - Never accepts or stores API keys inside feed definitions or custom template URLs.
//! - Rejects private/loopback/metadata/non-80·443 URLs via `gn-domain` + `gn-net` SSRF.
//! - Enforces R17 `TrustedTimestamp` on all parsed search hits.

use std::time::Duration;

use gn_domain::{parse_public_url_syntax, TimePolicy, TrustedTimestamp};
use gn_net::{FetchLimits, RequestOptions, RouteMode, RoutingClient, MAX_REDIRECTS};
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use serde_json::Value;

use crate::m1_grouping::detect_ai_circle_metadata;
use crate::model::{NormalizedFeedItem, SourceCategory};
use crate::sources::helpers::{decode_response_text, fetch_ok, now_unix_ms, sha256_hex};

const SEARCH_MAX_BYTES: usize = 2 * 1024 * 1024;
const SEARCH_TIMEOUT: Duration = Duration::from_secs(12);

/// Providers that work 100% Zero-Key out of the box.
pub const ZERO_KEY_SEARCH_PROVIDERS: &[&str] = &[
    "bing-news-rss",
    "google-news-rss",
    "custom-rss-template",
];

/// Providers that require an explicit user-configured vault key (`search-api-key:<provider>`).
pub const BYOK_SEARCH_PROVIDERS: &[&str] = &[
    "tavily",
    "brave",
    "deepseek-web",
    "custom-search-api",
];

#[must_use]
pub fn is_byok_search_provider(provider: &str) -> bool {
    BYOK_SEARCH_PROVIDERS.contains(&provider.trim())
}

/// Validate a custom RSS template URL: must be public `http/https`, contain `{query}`,
/// and must not embed API keys or bearer tokens.
pub fn validate_custom_search_template(template_url: &str) -> Result<(), String> {
    let trimmed = template_url.trim();
    if trimmed.is_empty() {
        return Err("INVALID_ARGUMENT: customTemplateUrl is required for custom-rss-template".to_string());
    }
    if !trimmed.contains("{query}") {
        return Err("INVALID_ARGUMENT: customTemplateUrl must contain {query} placeholder".to_string());
    }
    let lower = trimmed.to_ascii_lowercase();
    for forbidden in ["api_key=", "apikey=", "token=", "bearer ", "secret=", "sk-"] {
        if lower.contains(forbidden) {
            return Err("INVALID_ARGUMENT: customTemplateUrl must not contain API keys or tokens".to_string());
        }
    }
    let sample = trimmed.replace("{query}", "news");
    parse_public_url_syntax(&sample)
        .map_err(|e| format!("INVALID_ARGUMENT: unsafe customTemplateUrl ({e})"))?;
    Ok(())
}

/// Build the effective search query combining positive query and `-exclude` terms.
#[must_use]
pub fn compose_search_query(query: &str, exclude_terms: &[String]) -> String {
    let mut parts = vec![query.trim().to_string()];
    for term in exclude_terms {
        let clean = term.trim();
        if !clean.is_empty() {
            parts.push(format!("-{clean}"));
        }
    }
    parts.join(" ")
}

/// Build a Zero-Key RSS search URL for `bing-news-rss`, `google-news-rss`, or `custom-rss-template`.
pub fn build_zero_key_search_url(
    provider: &str,
    query: &str,
    exclude_terms: &[String],
    custom_template_url: &str,
    language: &str,
    freshness_days: i64,
) -> Result<String, String> {
    let effective_q = compose_search_query(query, exclude_terms);
    let encoded_q = utf8_percent_encode(&effective_q, NON_ALPHANUMERIC).to_string();
    let lang = if language.trim().is_empty() {
        "zh-CN"
    } else {
        language.trim()
    };
    match provider.trim() {
        "google-news-rss" => {
            let (hl, gl, ceid) = if lang.starts_with("zh") {
                ("zh-CN", "CN", "CN:zh-Hans")
            } else if lang.starts_with("ja") {
                ("ja", "JP", "JP:ja")
            } else if lang.starts_with("ko") {
                ("ko", "KR", "KR:ko")
            } else {
                ("en-US", "US", "US:en")
            };
            let days = freshness_days.clamp(1, 30);
            let q_with_when =
                utf8_percent_encode(&format!("{effective_q} when:{days}d"), NON_ALPHANUMERIC)
                    .to_string();
            Ok(format!(
                "https://news.google.com/rss/search?q={q_with_when}&hl={hl}&gl={gl}&ceid={ceid}"
            ))
        }
        "custom-rss-template" => {
            validate_custom_search_template(custom_template_url)?;
            Ok(custom_template_url.trim().replace("{query}", &encoded_q))
        }
        _ => {
            let mkt = if lang.starts_with("zh") {
                "zh-CN"
            } else if lang.starts_with("ja") {
                "ja-JP"
            } else if lang.starts_with("ko") {
                "ko-KR"
            } else {
                "en-US"
            };
            Ok(format!(
                "https://www.bing.com/news/search?q={encoded_q}&format=rss&mkt={mkt}"
            ))
        }
    }
}

/// Parse RSS/Atom XML bytes from a search watch feed into `NormalizedFeedItem` rows.
#[allow(clippy::too_many_arguments)]
pub fn parse_search_rss_items(
    xml_bytes: &[u8],
    feed_id: &str,
    feed_name: &str,
    provider: &str,
    exclude_terms: &[String],
    category: &str,
    region: &str,
    now_ms: i64,
) -> Result<Vec<NormalizedFeedItem>, String> {
    let parsed = feed_rs::parser::parse(xml_bytes).map_err(|e| format!("RSS_PARSE_ERROR: {e}"))?;
    let cat = parse_category(category);
    let tier = if region == "global" { "global" } else { "cn-direct" };
    let excludes_lower: Vec<String> = exclude_terms
        .iter()
        .map(|t| t.trim().to_ascii_lowercase())
        .filter(|t| !t.is_empty())
        .collect();

    let mut out = Vec::new();
    for entry in parsed.entries.into_iter().take(40) {
        let title = entry
            .title
            .map(|t| t.content)
            .unwrap_or_default()
            .trim()
            .to_string();
        let link = entry
            .links
            .into_iter()
            .find_map(|l| parse_public_url_syntax(&l.href).ok().map(|_| l.href));
        let Some(url) = link else {
            continue;
        };
        if title.is_empty() {
            continue;
        }
        let summary = entry
            .summary
            .map(|s| s.content)
            .unwrap_or_default()
            .trim()
            .chars()
            .take(400)
            .collect::<String>();
        let haystack = format!("{} {}", title.to_ascii_lowercase(), summary.to_ascii_lowercase());
        if excludes_lower.iter().any(|ex| haystack.contains(ex)) {
            continue;
        }
        let pub_ms = entry
            .published
            .or(entry.updated)
            .map(|dt| dt.timestamp().as_millisecond());
        let trusted = TrustedTimestamp::resolve_single(
            TimePolicy::SourceDeclared,
            pub_ms,
            now_ms,
            now_ms,
        );
        let content_hash = sha256_hex(format!("search-watch|{feed_id}|{url}|{title}").as_bytes());
        let id = format!("sw_{}", &content_hash[..16]);
        let ai_meta = detect_ai_circle_metadata(&format!("{title} {summary}"), cat);
        out.push(NormalizedFeedItem {
            id,
            url,
            platform: format!("search:{provider}"),
            source_label: feed_name.to_string(),
            region: region.to_string(),
            network_tier: tier.to_string(),
            category: cat,
            title,
            excerpt: summary,
            author_handle: None,
            time_trust: trusted.time_trust(),
            published_at_ms: trusted.published_at_ms(),
            captured_at_ms: now_ms,
            rank_current: None,
            heat_raw: None,
            engagement_score: 45.0,
            external_id: Some(feed_id.to_string()),
            content_hash,
            raw_payload_json: "{}".to_string(),
            is_ai_related: ai_meta.is_ai_related,
            ai_tags: ai_meta.ai_tags,
        });
    }
    Ok(out)
}

/// Execute a live search watch sync (Zero-Key RSS or optional BYOK JSON API).
#[allow(clippy::too_many_arguments)]
pub async fn sync_search_watch_feed(
    client: &RoutingClient,
    feed_id: &str,
    feed_name: &str,
    provider: &str,
    query: &str,
    exclude_terms: &[String],
    custom_template_url: &str,
    language: &str,
    freshness_days: i64,
    category: &str,
    region: &str,
    byok_api_key: Option<&str>,
    route: RouteMode,
) -> Result<Vec<NormalizedFeedItem>, String> {
    let now_ms = now_unix_ms();
    let limits = FetchLimits::new(SEARCH_MAX_BYTES, MAX_REDIRECTS, SEARCH_TIMEOUT);

    if !is_byok_search_provider(provider) {
        let url = build_zero_key_search_url(
            provider,
            query,
            exclude_terms,
            custom_template_url,
            language,
            freshness_days,
        )?;
        let opts = RequestOptions::get_with_headers(Vec::new());
        let resp = fetch_ok(client, &url, &limits, route, &opts)
            .await
            .map_err(|e| e.to_string())?;
        return parse_search_rss_items(
            &resp.bytes,
            feed_id,
            feed_name,
            provider,
            exclude_terms,
            category,
            region,
            now_ms,
        );
    }

    let api_key = byok_api_key
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "missing_api_key".to_string())?;

    let effective_q = compose_search_query(query, exclude_terms);
    let encoded_q = utf8_percent_encode(&effective_q, NON_ALPHANUMERIC).to_string();
    let (endpoint, headers) = match provider.trim() {
        "brave" => (
            format!(
                "https://api.search.brave.com/res/v1/news/search?q={encoded_q}&count=20"
            ),
            vec![
                ("X-Subscription-Token".to_string(), api_key.to_string()),
                ("Accept".to_string(), "application/json".to_string()),
            ],
        ),
        "custom-search-api" => {
            validate_custom_search_template(custom_template_url)?;
            (
                custom_template_url.trim().replace("{query}", &encoded_q),
                vec![
                    ("Authorization".to_string(), format!("Bearer {api_key}")),
                    ("Accept".to_string(), "application/json".to_string()),
                ],
            )
        }
        _ => {
            return Err(format!(
                "BYOK provider `{provider}` requires POST JSON transport configured in desktop settings"
            ));
        }
    };

    let opts = RequestOptions::get_with_headers(headers);
    let resp = fetch_ok(client, &endpoint, &limits, route, &opts)
        .await
        .map_err(|e| e.to_string())?;
    let body_text = decode_response_text(&resp.bytes, resp.content_type.as_deref());
    let json: Value =
        serde_json::from_str(&body_text).map_err(|e| format!("SEARCH_JSON_PARSE_ERROR: {e}"))?;
    let results = json
        .get("results")
        .or_else(|| json.get("items"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let cat = parse_category(category);
    let tier = if region == "global" { "global" } else { "cn-direct" };
    let mut out = Vec::new();
    for item in results.into_iter().take(30) {
        let title = item
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .trim()
            .to_string();
        let url_raw = item
            .get("url")
            .or_else(|| item.get("link"))
            .and_then(Value::as_str)
            .unwrap_or_default();
        if title.is_empty() || parse_public_url_syntax(url_raw).is_err() {
            continue;
        }
        let summary = item
            .get("description")
            .or_else(|| item.get("snippet"))
            .or_else(|| item.get("content"))
            .and_then(Value::as_str)
            .unwrap_or_default()
            .trim()
            .chars()
            .take(400)
            .collect::<String>();
        let trusted = TrustedTimestamp::resolve_single(
            TimePolicy::SourceDeclared,
            None,
            now_ms,
            now_ms,
        );
        let content_hash = sha256_hex(format!("search-watch|{feed_id}|{url_raw}|{title}").as_bytes());
        let id = format!("sw_{}", &content_hash[..16]);
        let ai_meta = detect_ai_circle_metadata(&format!("{title} {summary}"), cat);
        out.push(NormalizedFeedItem {
            id,
            url: url_raw.to_string(),
            platform: format!("search:{provider}"),
            source_label: feed_name.to_string(),
            region: region.to_string(),
            network_tier: tier.to_string(),
            category: cat,
            title,
            excerpt: summary,
            author_handle: None,
            time_trust: trusted.time_trust(),
            published_at_ms: trusted.published_at_ms(),
            captured_at_ms: now_ms,
            rank_current: None,
            heat_raw: None,
            engagement_score: 45.0,
            external_id: Some(feed_id.to_string()),
            content_hash,
            raw_payload_json: "{}".to_string(),
            is_ai_related: ai_meta.is_ai_related,
            ai_tags: ai_meta.ai_tags,
        });
    }
    Ok(out)
}

fn parse_category(raw: &str) -> SourceCategory {
    match raw.trim() {
        "ai" => SourceCategory::Ai,
        "tech" => SourceCategory::Tech,
        "finance" => SourceCategory::Finance,
        "society" => SourceCategory::Society,
        "culture" => SourceCategory::Culture,
        "sports" => SourceCategory::Sports,
        _ => SourceCategory::Hot,
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn builds_zero_key_urls_and_rejects_unsafe_templates() {
        let bing = build_zero_key_search_url(
            "bing-news-rss",
            "AI chip",
            &["rumor".to_string()],
            "",
            "zh-CN",
            7,
        )
        .unwrap();
        assert!(bing.starts_with("https://www.bing.com/news/search?q="));
        assert!(bing.contains("format=rss"));

        let gnews = build_zero_key_search_url(
            "google-news-rss",
            "Rust Tauri",
            &[],
            "",
            "en-US",
            7,
        )
        .unwrap();
        assert!(gnews.starts_with("https://news.google.com/rss/search?q="));

        // Reject private/loopback and smuggled API keys in custom template
        assert!(validate_custom_search_template("http://127.0.0.1/rss?q={query}").is_err());
        assert!(
            validate_custom_search_template("https://example.com/rss?q={query}&api_key=sk-123")
                .is_err()
        );
        assert!(validate_custom_search_template("https://example.com/rss").is_err());
        assert!(validate_custom_search_template("https://example.com/rss?q={query}").is_ok());
    }

    #[test]
    fn parses_search_rss_and_filters_exclude_terms() {
        let rss = br#"<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0"><channel><title>Search</title>
          <item>
            <title>TSMC 2nm Yield Breakthrough</title>
            <link>https://news.example.com/tsmc-2nm</link>
            <description>Official announcement on 2nm mass production.</description>
            <pubDate>Sun, 20 Dec 2026 08:00:00 GMT</pubDate>
          </item>
          <item>
            <title>TSMC Rumor Spam Clickbait</title>
            <link>https://news.example.com/spam</link>
            <description>Unconfirmed spam post.</description>
          </item>
        </channel></rss>"#;
        let items = parse_search_rss_items(
            rss,
            "sw-1",
            "Chip Watch",
            "bing-news-rss",
            &["spam".to_string()],
            "tech",
            "global",
            1_797_757_200_000,
        )
        .unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "TSMC 2nm Yield Breakthrough");
        assert!(items[0].published_at_ms.is_some());
    }
}
