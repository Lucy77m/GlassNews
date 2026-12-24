//! 12 public read-only comment providers + login-wall honest degradation.
//!
//! Supported 12 public read-only providers:
//! - CN (6): `v2ex`, `sspai`, `juejin`, `thepaper`, `dongqiudi`, `bilibili` (no cookies / no WBI bypass)
//! - Global (6): `hackernews` (+ on-demand `searchHackerNews`), `lobsters`, `devto`, `lemmy`, `github`, `commentrss`
//!
//! Hard guardrails:
//! - Every HTTP request passes through `gn-net::RoutingClient` (post-resolution SSRF + ≤3 redirects).
//! - Login-wall platforms (`weibo`, `zhihu`, `douyin`, `xiaohongshu`, `x`, `reddit`) return an honest
//!   `login_wall` notice with zero network requests and zero cookie crawling.
//! - All comments pass through `sanitize::sanitize_comment_thread` (plain text, ≤2000 chars, ≤120 items, ≤3 depth).

pub mod sanitize;

use std::collections::{HashMap, HashSet};
use std::time::Duration;

use gn_net::{FetchLimits, HttpMethod, RequestOptions, RouteMode, RoutingClient};
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub use sanitize::{
    parse_comment_timestamp, sanitize_comment_author, sanitize_comment_body,
    sanitize_comment_thread, sanitize_http_url, strip_html_to_plain_text, ExternalComment,
    RawExternalComment, MAX_COMMENT_CHARS, MAX_THREAD_COMMENTS, MAX_THREAD_DEPTH,
};

const COMMENT_TIMEOUT: Duration = Duration::from_secs(10);
const COMMENT_MAX_BYTES: usize = 2 * 1024 * 1024;

/// All 12 public read-only comment provider IDs.
pub const PUBLIC_COMMENT_PROVIDERS: [&str; 12] = [
    "v2ex",
    "sspai",
    "juejin",
    "thepaper",
    "dongqiudi",
    "bilibili",
    "hackernews",
    "lobsters",
    "devto",
    "lemmy",
    "github",
    "commentrss",
];

/// Request parameters for fetching public comments for an article.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArticleCommentsTarget {
    pub url: String,
    pub title: Option<String>,
    pub source_id: Option<String>,
    pub platform: Option<String>,
    pub external_item_id: Option<String>,
    pub comment_rss_url: Option<String>,
    pub source_label: Option<String>,
    pub search_hacker_news: bool,
}

/// Per-source comment fetch result matching `src/contracts/r22.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommentSourceResult {
    pub platform: String,
    pub platform_label: String,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notice_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notice_message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    pub comments: Vec<ExternalComment>,
    pub total_count: usize,
    pub truncated: bool,
    pub from_cache: bool,
    pub fetched_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Aggregated article comments result matching `src/contracts/r22.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArticleCommentsResult {
    pub ok: bool,
    pub scope: String,
    pub target_id: String,
    pub url: String,
    pub title: String,
    pub sources: Vec<CommentSourceResult>,
    pub comments: Vec<ExternalComment>,
    pub total_count: usize,
    pub from_cache: bool,
    pub fetched_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notice_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notice_message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub login_wall: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hacker_news_search: Option<CommentSourceResult>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Aggregated topic discussions result matching `src/contracts/r22.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicDiscussionsResult {
    pub ok: bool,
    pub scope: String,
    pub topic_id: String,
    pub headline: String,
    pub sources: Vec<CommentSourceResult>,
    pub comments: Vec<ExternalComment>,
    pub total_count: usize,
    pub from_cache: bool,
    pub fetched_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notice_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notice_message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub login_wall: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hacker_news_search: Option<CommentSourceResult>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn now_iso(now_ms: i64) -> String {
    time::OffsetDateTime::from_unix_timestamp_nanos(i128::from(now_ms) * 1_000_000)
        .ok()
        .and_then(|dt| dt.format(&time::format_description::well_known::Rfc3339).ok())
        .unwrap_or_else(|| "1970-01-01T00:00:00Z".to_string())
}

fn enc(s: &str) -> String {
    utf8_percent_encode(s, NON_ALPHANUMERIC).to_string()
}

fn host_matches(url: Option<&url::Url>, domain: &str) -> bool {
    let Some(host) = url.and_then(|u| u.host_str()).map(str::to_ascii_lowercase) else {
        return false;
    };
    host == domain || host.ends_with(&format!(".{domain}"))
}

fn digits_only(raw: &str) -> Option<String> {
    let t = raw.trim();
    if !t.is_empty() && t.len() <= 15 && t.bytes().all(|b| b.is_ascii_digit()) {
        Some(t.to_string())
    } else {
        None
    }
}

/// Detect known login-wall platforms that GlassNews never crawls.
#[must_use]
pub fn detect_login_wall_platform(target: &ArticleCommentsTarget) -> Option<(&'static str, &'static str)> {
    let platform = target
        .platform
        .as_deref()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let parsed = url::Url::parse(target.url.trim()).ok();
    let checks: &[(&str, &str, &[&str])] = &[
        ("weibo", "微博 Weibo", &["weibo.com", "weibo.cn"]),
        ("zhihu", "知乎 Zhihu", &["zhihu.com"]),
        ("douyin", "抖音 Douyin", &["douyin.com"]),
        ("xiaohongshu", "小红书", &["xiaohongshu.com", "xhslink.com"]),
        ("x", "X / Twitter", &["x.com", "twitter.com"]),
        ("reddit", "Reddit", &["reddit.com", "redd.it"]),
    ];
    for &(id, label, domains) in checks {
        if platform == id || domains.iter().any(|d| host_matches(parsed.as_ref(), d)) {
            return Some((id, label));
        }
    }
    None
}

#[derive(Debug, Clone)]
struct MatchedProvider {
    id: &'static str,
    external_id: String,
    base_url: Option<String>,
}

fn match_provider(target: &ArticleCommentsTarget) -> Option<MatchedProvider> {
    let parsed = url::Url::parse(target.url.trim()).ok();
    let plat = target
        .platform
        .as_deref()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let ext = target.external_item_id.as_deref().unwrap_or("").trim();

    // 1. V2EX
    if plat == "v2ex" || host_matches(parsed.as_ref(), "v2ex.com") {
        let from_path = parsed
            .as_ref()
            .and_then(|u| u.path().strip_prefix("/t/"))
            .and_then(|rest| rest.split('/').next())
            .and_then(digits_only);
        if let Some(id) = digits_only(ext).or(from_path) {
            return Some(MatchedProvider {
                id: "v2ex",
                external_id: id,
                base_url: None,
            });
        }
    }

    // 2. SSPai
    if plat == "sspai" || host_matches(parsed.as_ref(), "sspai.com") {
        let from_path = parsed
            .as_ref()
            .and_then(|u| u.path().split("/post/").nth(1))
            .and_then(|rest| rest.split('/').next())
            .and_then(digits_only);
        if let Some(id) = digits_only(ext).or(from_path) {
            return Some(MatchedProvider {
                id: "sspai",
                external_id: id,
                base_url: None,
            });
        }
    }

    // 3. Juejin
    if plat == "juejin" || host_matches(parsed.as_ref(), "juejin.cn") {
        let from_path = parsed
            .as_ref()
            .and_then(|u| u.path().split("/post/").nth(1))
            .and_then(|rest| rest.split('/').next())
            .and_then(digits_only);
        if let Some(id) = digits_only(ext).or(from_path) {
            return Some(MatchedProvider {
                id: "juejin",
                external_id: id,
                base_url: None,
            });
        }
    }

    // 4. ThePaper
    if plat == "thepaper" || host_matches(parsed.as_ref(), "thepaper.cn") {
        let from_path = parsed.as_ref().and_then(|u| {
            let p = u.path();
            p.split("newsDetail_forward_")
                .nth(1)
                .or_else(|| p.split("newsDetail_").nth(1))
                .and_then(|rest| {
                    let d: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
                    digits_only(&d)
                })
        });
        if let Some(id) = digits_only(ext).or(from_path) {
            return Some(MatchedProvider {
                id: "thepaper",
                external_id: id,
                base_url: None,
            });
        }
    }

    // 5. Dongqiudi
    if plat == "dongqiudi" || host_matches(parsed.as_ref(), "dongqiudi.com") {
        let from_path = parsed.as_ref().and_then(|u| {
            let p = u.path();
            p.split("/articles/")
                .nth(1)
                .or_else(|| p.split("/article/").nth(1))
                .and_then(|rest| {
                    let d: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
                    digits_only(&d)
                })
        });
        if let Some(id) = digits_only(ext).or(from_path) {
            return Some(MatchedProvider {
                id: "dongqiudi",
                external_id: id,
                base_url: None,
            });
        }
    }

    // 6. Bilibili (public only)
    if plat == "bilibili"
        || host_matches(parsed.as_ref(), "bilibili.com")
        || host_matches(parsed.as_ref(), "b23.tv")
    {
        let valid_bili = |s: &str| {
            (s.starts_with("BV") || s.starts_with("bv"))
                && s.len() >= 8
                && s.len() <= 16
                && s.bytes().all(|b| b.is_ascii_alphanumeric())
                || ((s.starts_with("av") || s.starts_with("AV"))
                    && s.len() > 2
                    && s[2..].bytes().all(|b| b.is_ascii_digit()))
                || digits_only(s).is_some()
        };
        let from_path = parsed.as_ref().and_then(|u| {
            u.path()
                .split("/video/")
                .nth(1)
                .and_then(|rest| rest.split('/').next())
                .filter(|seg| valid_bili(seg))
                .map(ToOwned::to_owned)
        });
        let matched = if valid_bili(ext) {
            Some(ext.to_string())
        } else {
            from_path
        };
        if let Some(id) = matched {
            return Some(MatchedProvider {
                id: "bilibili",
                external_id: id,
                base_url: None,
            });
        }
    }

    // 7. Hacker News
    if matches!(plat.as_str(), "hn" | "hackernews")
        || host_matches(parsed.as_ref(), "news.ycombinator.com")
    {
        let from_query = parsed.as_ref().and_then(|u| {
            u.query_pairs()
                .find(|(k, _)| k == "id")
                .and_then(|(_, v)| digits_only(&v))
        });
        let from_path = parsed
            .as_ref()
            .and_then(|u| u.path().strip_prefix("/item/"))
            .and_then(|rest| rest.split('/').next())
            .and_then(digits_only);
        if let Some(id) = digits_only(ext).or(from_query).or(from_path) {
            return Some(MatchedProvider {
                id: "hackernews",
                external_id: id,
                base_url: None,
            });
        }
    }

    // 8. Lobsters
    if plat == "lobsters" || host_matches(parsed.as_ref(), "lobste.rs") {
        let from_path = parsed
            .as_ref()
            .and_then(|u| u.path().strip_prefix("/s/"))
            .and_then(|rest| rest.split('/').next())
            .filter(|s| !s.is_empty() && s.len() <= 20 && s.bytes().all(|b| b.is_ascii_alphanumeric()))
            .map(ToOwned::to_owned);
        let id = if !ext.is_empty()
            && ext.len() <= 20
            && ext.bytes().all(|b| b.is_ascii_alphanumeric())
        {
            Some(ext.to_string())
        } else {
            from_path
        };
        if let Some(id) = id {
            return Some(MatchedProvider {
                id: "lobsters",
                external_id: id,
                base_url: None,
            });
        }
    }

    // 9. DEV.to
    if plat == "devto" || host_matches(parsed.as_ref(), "dev.to") {
        let from_path = parsed.as_ref().and_then(|u| {
            u.path()
                .trim_end_matches('/')
                .rsplit('-')
                .next()
                .filter(|s| s.len() >= 2 && s.len() <= 20 && s.bytes().all(|b| b.is_ascii_alphanumeric()))
                .map(ToOwned::to_owned)
        });
        let id = if ext.len() >= 2
            && ext.len() <= 20
            && ext.bytes().all(|b| b.is_ascii_alphanumeric())
        {
            Some(ext.to_string())
        } else {
            from_path
        };
        if let Some(id) = id {
            return Some(MatchedProvider {
                id: "devto",
                external_id: id,
                base_url: None,
            });
        }
    }

    // 10. Lemmy
    if let Some(u) = parsed.as_ref() {
        let host = u.host_str().unwrap_or("").to_ascii_lowercase();
        let is_lemmy = plat == "lemmy"
            || matches!(
                host.as_str(),
                "lemmy.world"
                    | "lemmy.ml"
                    | "feddit.org"
                    | "feddit.uk"
                    | "sh.itjust.works"
                    | "programming.dev"
                    | "lemmy.dbzer0.com"
            )
            || host.contains("lemmy")
            || host.starts_with("feddit.");
        if is_lemmy {
            let from_path = u
                .path()
                .strip_prefix("/post/")
                .and_then(|rest| rest.split('/').next())
                .and_then(digits_only);
            if let Some(id) = digits_only(ext).or(from_path) {
                let origin = format!("{}://{}", u.scheme(), host);
                return Some(MatchedProvider {
                    id: "lemmy",
                    external_id: id,
                    base_url: Some(origin),
                });
            }
        }
    }

    // 11. GitHub Issues
    if let Some(u) = parsed.as_ref().filter(|u| host_matches(Some(u), "github.com")) {
        let parts: Vec<&str> = u.path().split('/').filter(|s| !s.is_empty()).collect();
        if parts.len() >= 4 && parts[2] == "issues" && digits_only(parts[3]).is_some() {
            return Some(MatchedProvider {
                id: "github",
                external_id: format!("{}/{}#{}", parts[0], parts[1], parts[3]),
                base_url: Some(format!("https://github.com/{}/{}", parts[0], parts[1])),
            });
        }
    }

    // 12. Comment RSS
    if let Some(rss) = target
        .comment_rss_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if gn_domain::parse_public_url_syntax(rss).is_ok() {
            return Some(MatchedProvider {
                id: "commentrss",
                external_id: rss.to_string(),
                base_url: Some(rss.to_string()),
            });
        }
    }

    None
}

async fn fetch_json(
    client: &RoutingClient,
    url: &str,
    method: HttpMethod,
    headers: Vec<(String, String)>,
    body: Option<Vec<u8>>,
    mode: RouteMode,
) -> Result<Value, String> {
    let limits = FetchLimits {
        timeout: COMMENT_TIMEOUT,
        max_bytes: COMMENT_MAX_BYTES,
        ..FetchLimits::text()
    };
    let options = RequestOptions {
        method,
        headers,
        body,
    };
    let outcome = client
        .fetch_with_options(url, &limits, mode, &options)
        .await
        .map_err(|e| format!("{e:?}"))?;
    serde_json::from_slice(&outcome.value.bytes).map_err(|e| format!("invalid JSON: {e}"))
}

async fn fetch_text(
    client: &RoutingClient,
    url: &str,
    headers: Vec<(String, String)>,
    mode: RouteMode,
) -> Result<String, String> {
    let limits = FetchLimits {
        timeout: COMMENT_TIMEOUT,
        max_bytes: COMMENT_MAX_BYTES,
        ..FetchLimits::text()
    };
    let options = RequestOptions {
        method: HttpMethod::Get,
        headers,
        body: None,
    };
    let outcome = client
        .fetch_with_options(url, &limits, mode, &options)
        .await
        .map_err(|e| format!("{e:?}"))?;
    Ok(String::from_utf8_lossy(&outcome.value.bytes).into_owned())
}

fn val_str(v: &Value, keys: &[&str]) -> Option<String> {
    for key in keys {
        if let Some(field) = v.get(*key) {
            if let Some(s) = field.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                return Some(s.to_string());
            }
            if let Some(n) = field.as_i64() {
                return Some(n.to_string());
            }
            if let Some(n) = field.as_u64() {
                return Some(n.to_string());
            }
        }
    }
    None
}

fn val_u64(v: &Value, keys: &[&str]) -> u64 {
    for key in keys {
        if let Some(field) = v.get(*key) {
            if let Some(n) = field.as_u64() {
                return n;
            }
            if let Some(n) = field.as_i64() {
                return u64::try_from(n.max(0)).unwrap_or(0);
            }
            if let Some(s) = field.as_str() {
                if let Ok(n) = s.trim().parse::<u64>() {
                    return n;
                }
            }
        }
    }
    0
}

fn flatten_hn_children(
    children: &[Value],
    depth: usize,
    parent_id: Option<&str>,
    item_id: &str,
    out: &mut Vec<RawExternalComment>,
) {
    for child in children {
        let id = val_str(child, &["id", "objectID"]);
        let body = val_str(child, &["text"]);
        if let Some(b) = body.filter(|b| b != "[deleted]" && b != "[dead]") {
            let kids = child
                .get("children")
                .and_then(Value::as_array)
                .map_or(0, Vec::len);
            out.push(RawExternalComment {
                external_id: id.clone(),
                parent_id: parent_id.map(ToOwned::to_owned),
                author: val_str(child, &["author"]),
                body: Some(b),
                published_at: child.get("created_at").cloned().unwrap_or(Value::Null),
                like_count: 0,
                reply_count: u64::try_from(kids).unwrap_or(0),
                depth,
                url: Some(format!(
                    "https://news.ycombinator.com/item?id={}",
                    id.as_deref().unwrap_or(item_id)
                )),
                ..Default::default()
            });
        }
        if let Some(nested) = child.get("children").and_then(Value::as_array) {
            flatten_hn_children(
                nested,
                (depth + 1).min(2),
                id.as_deref().or(parent_id),
                item_id,
                out,
            );
        }
    }
}

fn flatten_juejin_children(
    rows: &[Value],
    depth: usize,
    parent_id: Option<&str>,
    out: &mut Vec<RawExternalComment>,
) {
    for item in rows {
        let info = item
            .get("reply_info")
            .or_else(|| item.get("comment_info"))
            .unwrap_or(item);
        let user = item
            .get("user_info")
            .or_else(|| info.get("user_info"))
            .unwrap_or(&Value::Null);
        let id = val_str(info, &["comment_id", "reply_id"])
            .or_else(|| val_str(item, &["comment_id", "reply_id", "id"]));
        let body = val_str(info, &["comment_content", "reply_content", "content"])
            .or_else(|| val_str(item, &["comment_content", "reply_content"]));
        if let Some(b) = body {
            out.push(RawExternalComment {
                external_id: id.clone(),
                parent_id: parent_id.map(ToOwned::to_owned),
                author: val_str(user, &["user_name", "name"])
                    .or_else(|| val_str(item, &["user_name", "author"])),
                body: Some(b),
                published_at: info
                    .get("ctime")
                    .or_else(|| item.get("ctime"))
                    .or_else(|| item.get("create_time"))
                    .cloned()
                    .unwrap_or(Value::Null),
                like_count: val_u64(info, &["digg_count", "like_count"])
                    .max(val_u64(item, &["digg_count", "like_count"])),
                reply_count: val_u64(info, &["reply_count"])
                    .max(val_u64(item, &["reply_count"])),
                depth,
                ..Default::default()
            });
        }
        let kids = item
            .get("children")
            .or_else(|| info.get("children"))
            .or_else(|| item.get("reply_infos"))
            .or_else(|| info.get("comment_replys"))
            .and_then(Value::as_array);
        if let Some(children) = kids {
            flatten_juejin_children(children, (depth + 1).min(2), id.as_deref(), out);
        }
    }
}

fn flatten_thepaper_children(
    rows: &[Value],
    depth: usize,
    parent_id: Option<&str>,
    page_url: &str,
    out: &mut Vec<RawExternalComment>,
) {
    for item in rows {
        let user = item
            .get("userInfo")
            .or_else(|| item.get("user"))
            .or_else(|| item.get("author"))
            .unwrap_or(&Value::Null);
        let id = val_str(item, &["commentId", "id", "comment_id", "talkId"]);
        let body = val_str(item, &["content", "comment", "talk"]);
        let kids = item.get("commentReply").and_then(Value::as_array);
        if let Some(b) = body {
            out.push(RawExternalComment {
                external_id: id.clone(),
                parent_id: parent_id.map(ToOwned::to_owned),
                author: val_str(user, &["sname", "nickname", "name"])
                    .or_else(|| val_str(item, &["userName", "nickname", "username", "author"])),
                body: Some(b),
                published_at: item
                    .get("originCreateTime")
                    .or_else(|| item.get("createTime"))
                    .or_else(|| item.get("pubTime"))
                    .or_else(|| item.get("createdAt"))
                    .cloned()
                    .unwrap_or(Value::Null),
                like_count: val_u64(item, &["praiseTimes", "likeCount", "like_count"]),
                reply_count: val_u64(item, &["replyCount", "commentCount"])
                    .max(u64::try_from(kids.map_or(0, Vec::len)).unwrap_or(0)),
                depth,
                url: Some(page_url.to_string()),
                ..Default::default()
            });
        }
        if let Some(children) = kids {
            flatten_thepaper_children(children, (depth + 1).min(2), id.as_deref(), page_url, out);
        }
    }
}

fn flatten_bilibili_children(
    rows: &[Value],
    depth: usize,
    parent_id: Option<&str>,
    video_ref: &str,
    out: &mut Vec<RawExternalComment>,
) {
    for item in rows {
        let content = item.get("content").unwrap_or(&Value::Null);
        let member = item.get("member").unwrap_or(&Value::Null);
        let rpid = val_str(item, &["rpid", "rp_id"]);
        let body = val_str(content, &["message"]);
        if let Some(b) = body {
            out.push(RawExternalComment {
                external_id: rpid.clone(),
                parent_id: parent_id.map(ToOwned::to_owned),
                author: val_str(member, &["uname"]).or_else(|| val_str(item, &["author"])),
                body: Some(b),
                published_at: item.get("ctime").cloned().unwrap_or(Value::Null),
                like_count: val_u64(item, &["like"]),
                reply_count: val_u64(item, &["rcount"]),
                depth,
                url: rpid
                    .as_deref()
                    .map(|id| format!("https://www.bilibili.com/video/{video_ref}#reply{id}")),
                ..Default::default()
            });
        }
        if let Some(children) = item.get("replies").and_then(Value::as_array) {
            flatten_bilibili_children(children, (depth + 1).min(2), rpid.as_deref(), video_ref, out);
        }
    }
}

fn flatten_devto_children(
    rows: &[Value],
    depth: usize,
    parent_id: Option<&str>,
    out: &mut Vec<RawExternalComment>,
) {
    for item in rows {
        let user = item.get("user").unwrap_or(&Value::Null);
        let id = val_str(item, &["id_code", "id"]);
        let body = val_str(item, &["body_html", "body"]);
        let kids = item.get("children").and_then(Value::as_array);
        if let Some(b) = body {
            out.push(RawExternalComment {
                external_id: id.clone(),
                parent_id: parent_id.map(ToOwned::to_owned),
                author: val_str(user, &["name"]).or_else(|| val_str(item, &["username"])),
                body: Some(b),
                published_at: item.get("created_at").cloned().unwrap_or(Value::Null),
                like_count: val_u64(item, &["positive_reactions_count", "reactions"]),
                reply_count: u64::try_from(kids.map_or(0, Vec::len)).unwrap_or(0),
                depth,
                ..Default::default()
            });
        }
        if let Some(children) = kids {
            flatten_devto_children(children, (depth + 1).min(2), id.as_deref().or(parent_id), out);
        }
    }
}

fn finish_source(
    provider_id: &str,
    provider_label: &str,
    raw: Vec<RawExternalComment>,
    target_url: Option<String>,
    source_label: Option<String>,
    role: &str,
    now_ms: i64,
) -> CommentSourceResult {
    let (comments, truncated) = sanitize_comment_thread(raw, provider_id, provider_label, now_ms);
    let total = comments.len();
    CommentSourceResult {
        platform: provider_id.to_string(),
        platform_label: provider_label.to_string(),
        status: if total > 0 { "ok" } else { "empty" }.to_string(),
        notice_code: if total == 0 {
            Some("no_comments".to_string())
        } else {
            None
        },
        notice_message: if total == 0 {
            Some("当前公开接口暂无评论".to_string())
        } else {
            None
        },
        source_url: target_url,
        source_label,
        role: Some(role.to_string()),
        comments,
        total_count: total,
        truncated,
        from_cache: false,
        fetched_at: now_iso(now_ms),
        error: None,
    }
}

#[allow(clippy::too_many_arguments)]
fn error_source(
    provider_id: &str,
    provider_label: &str,
    status: &str,
    notice_code: &str,
    message: String,
    source_url: Option<String>,
    role: &str,
    now_ms: i64,
) -> CommentSourceResult {
    CommentSourceResult {
        platform: provider_id.to_string(),
        platform_label: provider_label.to_string(),
        status: status.to_string(),
        notice_code: Some(notice_code.to_string()),
        notice_message: Some(message.clone()),
        source_url,
        source_label: None,
        role: Some(role.to_string()),
        comments: Vec::new(),
        total_count: 0,
        truncated: false,
        from_cache: false,
        fetched_at: now_iso(now_ms),
        error: Some(message),
    }
}

async fn fetch_matched_provider(
    client: &RoutingClient,
    matched: &MatchedProvider,
    target: &ArticleCommentsTarget,
    mode: RouteMode,
    now_ms: i64,
    role: &str,
) -> CommentSourceResult {
    let src_url = Some(target.url.clone()).filter(|s| !s.is_empty());
    let src_label = target.source_label.clone();

    match matched.id {
        "v2ex" => {
            let api = format!(
                "https://www.v2ex.com/api/replies/show.json?topic_id={}",
                enc(&matched.external_id)
            );
            match fetch_json(
                client,
                &api,
                HttpMethod::Get,
                vec![("referer".into(), "https://www.v2ex.com/".into())],
                None,
                mode,
            )
            .await
            {
                Ok(payload) => {
                    let rows = payload
                        .as_array()
                        .or_else(|| payload.get("replies").and_then(Value::as_array))
                        .cloned()
                        .unwrap_or_default();
                    let raw = rows
                        .iter()
                        .enumerate()
                        .map(|(idx, row)| {
                            let id = val_str(row, &["id"]).unwrap_or_else(|| format!("idx-{idx}"));
                            let member = row.get("member").unwrap_or(&Value::Null);
                            RawExternalComment {
                                external_id: Some(id.clone()),
                                author: val_str(member, &["username"])
                                    .or_else(|| val_str(row, &["author"])),
                                body: val_str(row, &["content_rendered", "content"]),
                                published_at: row.get("created").cloned().unwrap_or(Value::Null),
                                like_count: val_u64(row, &["thanks", "like_count"]),
                                url: Some(format!(
                                    "https://www.v2ex.com/t/{}#reply{id}",
                                    matched.external_id
                                )),
                                ..Default::default()
                            }
                        })
                        .collect();
                    finish_source("v2ex", "V2EX", raw, src_url, src_label, role, now_ms)
                }
                Err(e) => error_source("v2ex", "V2EX", "error", "fetch_failed", e, src_url, role, now_ms),
            }
        }
        "sspai" => {
            let api = format!(
                "https://sspai.com/api/v1/comment/user/article/hot/page/get?article_id={}&limit=20&offset=0",
                enc(&matched.external_id)
            );
            match fetch_json(
                client,
                &api,
                HttpMethod::Get,
                vec![("referer".into(), format!("https://sspai.com/post/{}", matched.external_id))],
                None,
                mode,
            )
            .await
            {
                Ok(payload) => {
                    let data = payload.get("data").unwrap_or(&Value::Null);
                    let rows = data
                        .as_array()
                        .or_else(|| data.get("list").and_then(Value::as_array))
                        .or_else(|| data.get("comments").and_then(Value::as_array))
                        .or_else(|| payload.get("list").and_then(Value::as_array))
                        .cloned()
                        .unwrap_or_default();
                    let raw = rows
                        .iter()
                        .enumerate()
                        .map(|(idx, row)| {
                            let id = val_str(row, &["id", "comment_id"])
                                .unwrap_or_else(|| format!("idx-{idx}"));
                            let user = row
                                .get("user")
                                .or_else(|| row.get("author"))
                                .unwrap_or(&Value::Null);
                            RawExternalComment {
                                external_id: Some(id.clone()),
                                parent_id: val_str(row, &["parent_id", "reply_id"]),
                                author: val_str(user, &["nickname", "name"])
                                    .or_else(|| val_str(row, &["nickname", "author"])),
                                body: val_str(row, &["content", "comment", "content_plain"]),
                                published_at: row
                                    .get("created_time")
                                    .or_else(|| row.get("timestamp"))
                                    .or_else(|| row.get("created_at"))
                                    .cloned()
                                    .unwrap_or(Value::Null),
                                like_count: val_u64(
                                    row,
                                    &["praise_count", "like_count", "likes_count"],
                                ),
                                reply_count: val_u64(row, &["comment_count", "reply_count"]),
                                url: Some(format!(
                                    "https://sspai.com/post/{}#comment-{id}",
                                    matched.external_id
                                )),
                                ..Default::default()
                            }
                        })
                        .collect();
                    finish_source("sspai", "少数派 SSPai", raw, src_url, src_label, role, now_ms)
                }
                Err(e) => error_source("sspai", "少数派 SSPai", "error", "fetch_failed", e, src_url, role, now_ms),
            }
        }
        "juejin" => {
            let body = serde_json::json!({
                "item_id": matched.external_id,
                "item_type": 2,
                "cursor": "0",
                "limit": 20,
                "sort": 0,
                "client_type": 2608
            })
            .to_string()
            .into_bytes();
            match fetch_json(
                client,
                "https://api.juejin.cn/interact_api/v1/comment/list",
                HttpMethod::Post,
                vec![
                    ("content-type".into(), "application/json".into()),
                    ("origin".into(), "https://juejin.cn".into()),
                    ("referer".into(), format!("https://juejin.cn/post/{}", matched.external_id)),
                ],
                Some(body),
                mode,
            )
            .await
            {
                Ok(payload) => {
                    let err_no = payload.get("err_no").and_then(Value::as_i64).unwrap_or(0);
                    if err_no != 0 {
                        return error_source(
                            "juejin",
                            "掘金 Juejin",
                            "error",
                            "fetch_failed",
                            format!("掘金评论接口返回错误码 {err_no}"),
                            src_url,
                            role,
                            now_ms,
                        );
                    }
                    let rows = payload
                        .get("data")
                        .and_then(|d| {
                            d.as_array()
                                .or_else(|| d.get("comments").and_then(Value::as_array))
                        })
                        .cloned()
                        .unwrap_or_default();
                    let mut raw = Vec::new();
                    flatten_juejin_children(&rows, 0, None, &mut raw);
                    finish_source("juejin", "掘金 Juejin", raw, src_url, src_label, role, now_ms)
                }
                Err(e) => error_source("juejin", "掘金 Juejin", "error", "fetch_failed", e, src_url, role, now_ms),
            }
        }
        "thepaper" => {
            let body = serde_json::json!({
                "contId": matched.external_id,
                "pageSize": 20,
                "pageNum": 1
            })
            .to_string()
            .into_bytes();
            let page_url = format!(
                "https://www.thepaper.cn/newsDetail_forward_{}",
                matched.external_id
            );
            match fetch_json(
                client,
                "https://api.thepaper.cn/comment/news/comment/talkList",
                HttpMethod::Post,
                vec![
                    ("content-type".into(), "application/json".into()),
                    ("origin".into(), "https://www.thepaper.cn".into()),
                    ("referer".into(), page_url.clone()),
                ],
                Some(body),
                mode,
            )
            .await
            {
                Ok(payload) => {
                    let data = payload.get("data").unwrap_or(&Value::Null);
                    let rows = data
                        .get("list")
                        .or_else(|| data.get("comments"))
                        .or_else(|| data.get("talkList"))
                        .or_else(|| payload.get("list"))
                        .and_then(Value::as_array)
                        .cloned()
                        .unwrap_or_default();
                    let mut raw = Vec::new();
                    flatten_thepaper_children(&rows, 0, None, &page_url, &mut raw);
                    finish_source(
                        "thepaper",
                        "澎湃新闻 ThePaper",
                        raw,
                        Some(page_url),
                        src_label,
                        role,
                        now_ms,
                    )
                }
                Err(e) => error_source(
                    "thepaper",
                    "澎湃新闻 ThePaper",
                    "error",
                    "fetch_failed",
                    e,
                    src_url,
                    role,
                    now_ms,
                ),
            }
        }
        "dongqiudi" => {
            let api = format!(
                "https://api.dongqiudi.com/v2/article/{}/comment?size=20&page=1",
                enc(&matched.external_id)
            );
            match fetch_json(
                client,
                &api,
                HttpMethod::Get,
                vec![("referer".into(), "https://www.dongqiudi.com/".into())],
                None,
                mode,
            )
            .await
            {
                Ok(payload) => {
                    let data = payload.get("data").unwrap_or(&Value::Null);
                    let mut users = HashMap::new();
                    if let Some(ul) = data.get("user_list").and_then(Value::as_array) {
                        for u in ul {
                            if let (Some(uid), Some(name)) = (
                                val_str(u, &["id", "user_id"]),
                                val_str(u, &["username", "nickname", "name"]),
                            ) {
                                users.insert(uid, name);
                            }
                        }
                    }
                    let rows = data
                        .get("comment_list")
                        .or_else(|| data.get("comments"))
                        .or_else(|| data.get("list"))
                        .or_else(|| payload.get("comments"))
                        .and_then(Value::as_array)
                        .cloned()
                        .unwrap_or_default();
                    let raw = rows
                        .iter()
                        .enumerate()
                        .map(|(idx, row)| {
                            let id = val_str(row, &["id", "comment_id"])
                                .unwrap_or_else(|| format!("idx-{idx}"));
                            let user = row
                                .get("user")
                                .or_else(|| row.get("author"))
                                .unwrap_or(&Value::Null);
                            let author = val_str(row, &["user_id"])
                                .and_then(|uid| users.get(&uid).cloned())
                                .or_else(|| val_str(user, &["nickname", "name", "username"]))
                                .or_else(|| val_str(row, &["nickname", "author"]));
                            RawExternalComment {
                                external_id: Some(id),
                                parent_id: val_str(row, &["parent_id", "reply_id"]),
                                author,
                                body: val_str(row, &["content", "comment"]),
                                published_at: row
                                    .get("created_at")
                                    .or_else(|| row.get("create_time"))
                                    .or_else(|| row.get("ctime"))
                                    .cloned()
                                    .unwrap_or(Value::Null),
                                like_count: val_u64(row, &["like_count", "likes", "up_count"]),
                                reply_count: val_u64(
                                    row,
                                    &["reply_count", "comment_count", "reply_total"],
                                ),
                                url: Some(format!(
                                    "https://www.dongqiudi.com/articles/{}",
                                    matched.external_id
                                )),
                                ..Default::default()
                            }
                        })
                        .collect();
                    finish_source(
                        "dongqiudi",
                        "懂球帝 Dongqiudi",
                        raw,
                        src_url,
                        src_label,
                        role,
                        now_ms,
                    )
                }
                Err(e) => error_source(
                    "dongqiudi",
                    "懂球帝 Dongqiudi",
                    "error",
                    "fetch_failed",
                    e,
                    src_url,
                    role,
                    now_ms,
                ),
            }
        }
        "bilibili" => {
            let mut video_ref = matched.external_id.clone();
            let aid = if let Some(rest) = video_ref
                .strip_prefix("av")
                .or_else(|| video_ref.strip_prefix("AV"))
            {
                rest.to_string()
            } else if video_ref.starts_with("BV") || video_ref.starts_with("bv") {
                let view_api = format!(
                    "https://api.bilibili.com/x/web-interface/view?bvid={}",
                    enc(&video_ref)
                );
                match fetch_json(
                    client,
                    &view_api,
                    HttpMethod::Get,
                    vec![("referer".into(), format!("https://www.bilibili.com/video/{video_ref}"))],
                    None,
                    mode,
                )
                .await
                {
                    Ok(v) => {
                        let code = v.get("code").and_then(Value::as_i64).unwrap_or(-1);
                        if code != 0 {
                            return error_source(
                                "bilibili",
                                "B站热门",
                                "risk_control",
                                "risk_control",
                                format!("B站视频信息接口返回非公开状态（code={code}），已诚实降级 · GlassNews 不绕过登录墙或风控"),
                                src_url,
                                role,
                                now_ms,
                            );
                        }
                        match v.get("data").and_then(|d| val_str(d, &["aid"])) {
                            Some(a) => a,
                            None => {
                                return error_source(
                                    "bilibili",
                                    "B站热门",
                                    "risk_control",
                                    "risk_control",
                                    "B站视频信息未返回公开 aid，已诚实降级".to_string(),
                                    src_url,
                                    role,
                                    now_ms,
                                );
                            }
                        }
                    }
                    Err(e) => {
                        return error_source(
                            "bilibili",
                            "B站热门",
                            "error",
                            "fetch_failed",
                            e,
                            src_url,
                            role,
                            now_ms,
                        );
                    }
                }
            } else {
                let a = video_ref.clone();
                video_ref = format!("av{a}");
                a
            };
            let reply_api = format!(
                "https://api.bilibili.com/x/v2/reply?type=1&oid={}&sort=2&pn=1&ps=20",
                enc(&aid)
            );
            match fetch_json(
                client,
                &reply_api,
                HttpMethod::Get,
                vec![("referer".into(), format!("https://www.bilibili.com/video/{video_ref}"))],
                None,
                mode,
            )
            .await
            {
                Ok(payload) => {
                    let code = payload.get("code").and_then(Value::as_i64).unwrap_or(-1);
                    if code != 0 {
                        return error_source(
                            "bilibili",
                            "B站热门",
                            "risk_control",
                            "risk_control",
                            format!("B站评论接口触发风控或需要登录（code={code}），已诚实降级 · GlassNews 不绕过登录墙或风控"),
                            src_url,
                            role,
                            now_ms,
                        );
                    }
                    let rows = payload
                        .get("data")
                        .and_then(|d| d.get("replies"))
                        .and_then(Value::as_array)
                        .cloned()
                        .unwrap_or_default();
                    let mut raw = Vec::new();
                    flatten_bilibili_children(&rows, 0, None, &video_ref, &mut raw);
                    finish_source("bilibili", "B站热门", raw, src_url, src_label, role, now_ms)
                }
                Err(e) => error_source("bilibili", "B站热门", "error", "fetch_failed", e, src_url, role, now_ms),
            }
        }
        "hackernews" => {
            let api = format!(
                "https://hn.algolia.com/api/v1/items/{}",
                enc(&matched.external_id)
            );
            match fetch_json(
                client,
                &api,
                HttpMethod::Get,
                vec![("referer".into(), "https://news.ycombinator.com/".into())],
                None,
                mode,
            )
            .await
            {
                Ok(payload) => {
                    let children = payload
                        .get("children")
                        .and_then(Value::as_array)
                        .cloned()
                        .unwrap_or_default();
                    let mut raw = Vec::new();
                    flatten_hn_children(&children, 0, None, &matched.external_id, &mut raw);
                    finish_source(
                        "hackernews",
                        "Hacker News",
                        raw,
                        Some(format!(
                            "https://news.ycombinator.com/item?id={}",
                            matched.external_id
                        )),
                        src_label,
                        role,
                        now_ms,
                    )
                }
                Err(e) => error_source(
                    "hackernews",
                    "Hacker News",
                    "error",
                    "fetch_failed",
                    e,
                    src_url,
                    role,
                    now_ms,
                ),
            }
        }
        "lobsters" => {
            let api = format!("https://lobste.rs/s/{}.json", enc(&matched.external_id));
            match fetch_json(
                client,
                &api,
                HttpMethod::Get,
                vec![("referer".into(), format!("https://lobste.rs/s/{}", matched.external_id))],
                None,
                mode,
            )
            .await
            {
                Ok(payload) => {
                    let rows = payload
                        .get("comments")
                        .and_then(Value::as_array)
                        .cloned()
                        .unwrap_or_default();
                    let raw = rows
                        .iter()
                        .map(|row| {
                            let short_id = val_str(row, &["short_id", "id"]);
                            let depth = usize::try_from(val_u64(row, &["depth", "indent_level"]))
                                .unwrap_or(0)
                                .min(2);
                            RawExternalComment {
                                external_id: short_id.clone(),
                                author: val_str(row, &["user", "username"]),
                                body: val_str(row, &["comment_plain", "comment"]),
                                published_at: row.get("created_at").cloned().unwrap_or(Value::Null),
                                like_count: val_u64(row, &["score"]),
                                depth,
                                url: short_id.map(|s| format!("https://lobste.rs/c/{s}")),
                                ..Default::default()
                            }
                        })
                        .collect();
                    finish_source(
                        "lobsters",
                        "Lobsters",
                        raw,
                        Some(format!("https://lobste.rs/s/{}", matched.external_id)),
                        src_label,
                        role,
                        now_ms,
                    )
                }
                Err(e) => error_source("lobsters", "Lobsters", "error", "fetch_failed", e, src_url, role, now_ms),
            }
        }
        "devto" => {
            let api = format!(
                "https://dev.to/api/comments?a_id={}",
                enc(&matched.external_id)
            );
            match fetch_json(
                client,
                &api,
                HttpMethod::Get,
                vec![("referer".into(), "https://dev.to/".into())],
                None,
                mode,
            )
            .await
            {
                Ok(payload) => {
                    let rows = payload.as_array().cloned().unwrap_or_default();
                    let mut raw = Vec::new();
                    flatten_devto_children(&rows, 0, None, &mut raw);
                    finish_source("devto", "DEV.to", raw, src_url, src_label, role, now_ms)
                }
                Err(e) => error_source("devto", "DEV.to", "error", "fetch_failed", e, src_url, role, now_ms),
            }
        }
        "lemmy" => {
            let origin = matched.base_url.as_deref().unwrap_or("https://lemmy.world");
            let api = format!(
                "{origin}/api/v3/comment/list?post_id={}&sort=Top&max_depth=3&limit=50",
                enc(&matched.external_id)
            );
            match fetch_json(
                client,
                &api,
                HttpMethod::Get,
                vec![("referer".into(), target.url.clone())],
                None,
                mode,
            )
            .await
            {
                Ok(payload) => {
                    let rows = payload
                        .get("comments")
                        .and_then(Value::as_array)
                        .cloned()
                        .unwrap_or_default();
                    let raw = rows
                        .iter()
                        .map(|row| {
                            let c = row.get("comment").unwrap_or(&Value::Null);
                            let creator = row.get("creator").unwrap_or(&Value::Null);
                            let counts = row.get("counts").unwrap_or(&Value::Null);
                            let cid = val_str(c, &["id"]);
                            let path = val_str(c, &["path"]).unwrap_or_default();
                            let parts: Vec<&str> =
                                path.split('.').filter(|p| !p.is_empty() && *p != "0").collect();
                            let depth = parts.len().saturating_sub(1).min(2);
                            let parent = if parts.len() >= 2 {
                                Some(parts[parts.len() - 2].to_string())
                            } else {
                                None
                            };
                            RawExternalComment {
                                external_id: cid.clone(),
                                parent_id: parent.filter(|p| Some(p.as_str()) != cid.as_deref()),
                                author: val_str(creator, &["display_name", "name"]),
                                body: val_str(c, &["content"]),
                                published_at: c.get("published").cloned().unwrap_or(Value::Null),
                                like_count: val_u64(counts, &["score"]).max(val_u64(c, &["score"])),
                                reply_count: val_u64(counts, &["child_count"]),
                                depth,
                                url: cid.map(|id| format!("{origin}/comment/{id}")),
                                ..Default::default()
                            }
                        })
                        .collect();
                    finish_source("lemmy", "Lemmy", raw, src_url, src_label, role, now_ms)
                }
                Err(e) => error_source("lemmy", "Lemmy", "error", "fetch_failed", e, src_url, role, now_ms),
            }
        }
        "github" => {
            let mut parts = matched.external_id.split('#');
            let repo_slug = parts.next().unwrap_or("");
            let num = parts.next().unwrap_or("");
            let api = format!(
                "https://api.github.com/repos/{repo_slug}/issues/{num}/comments?per_page=50"
            );
            match fetch_json(
                client,
                &api,
                HttpMethod::Get,
                vec![
                    ("accept".into(), "application/vnd.github+json".into()),
                    ("x-github-api-version".into(), "2022-11-28".into()),
                ],
                None,
                mode,
            )
            .await
            {
                Ok(payload) => {
                    let rows = payload.as_array().cloned().unwrap_or_default();
                    let raw = rows
                        .iter()
                        .map(|row| {
                            let user = row.get("user").unwrap_or(&Value::Null);
                            let reactions = row.get("reactions").unwrap_or(&Value::Null);
                            RawExternalComment {
                                external_id: val_str(row, &["id"]),
                                author: val_str(user, &["login"]),
                                body: val_str(row, &["body"]),
                                published_at: row.get("created_at").cloned().unwrap_or(Value::Null),
                                like_count: val_u64(reactions, &["total_count"]),
                                url: val_str(row, &["html_url"]),
                                ..Default::default()
                            }
                        })
                        .collect();
                    finish_source(
                        "github",
                        "GitHub Issues",
                        raw,
                        Some(format!("https://github.com/{repo_slug}/issues/{num}")),
                        src_label,
                        role,
                        now_ms,
                    )
                }
                Err(e) => {
                    let rate_limited = e.contains("403") || e.contains("429");
                    error_source(
                        "github",
                        "GitHub Issues",
                        if rate_limited { "rate_limited" } else { "error" },
                        if rate_limited { "rate_limited" } else { "fetch_failed" },
                        e,
                        src_url,
                        role,
                        now_ms,
                    )
                }
            }
        }
        "commentrss" => {
            let feed_url = matched.base_url.as_deref().unwrap_or(&matched.external_id);
            match fetch_text(
                client,
                feed_url,
                vec![(
                    "accept".into(),
                    "application/rss+xml, application/atom+xml, application/xml, text/xml".into(),
                )],
                mode,
            )
            .await
            {
                Ok(xml) => match feed_rs::parser::parse(xml.as_bytes()) {
                    Ok(feed) => {
                        let raw = feed
                            .entries
                            .into_iter()
                            .map(|entry| {
                                let body = entry
                                    .content
                                    .and_then(|c| c.body)
                                    .or_else(|| entry.summary.map(|s| s.content))
                                    .or_else(|| entry.title.map(|t| t.content));
                                let author = entry.authors.into_iter().next().and_then(|a| a.name);
                                let published_at = entry
                                    .published
                                    .or(entry.updated)
                                    .map(|dt| Value::Number(dt.timestamp().as_millisecond().into()))
                                    .unwrap_or(Value::Null);
                                let url = entry.links.into_iter().next().map(|l| l.href);
                                RawExternalComment {
                                    external_id: Some(entry.id),
                                    author,
                                    body,
                                    published_at,
                                    url,
                                    ..Default::default()
                                }
                            })
                            .collect();
                        finish_source(
                            "commentrss",
                            "评论 RSS",
                            raw,
                            Some(feed_url.to_string()),
                            src_label,
                            role,
                            now_ms,
                        )
                    }
                    Err(e) => error_source(
                        "commentrss",
                        "评论 RSS",
                        "error",
                        "fetch_failed",
                        format!("评论 RSS 解析失败: {e}"),
                        Some(feed_url.to_string()),
                        role,
                        now_ms,
                    ),
                },
                Err(e) => error_source(
                    "commentrss",
                    "评论 RSS",
                    "error",
                    "fetch_failed",
                    e,
                    Some(feed_url.to_string()),
                    role,
                    now_ms,
                ),
            }
        }
        other => error_source(
            other,
            other,
            "skipped",
            "invalid_target",
            "不支持的评论源".to_string(),
            src_url,
            role,
            now_ms,
        ),
    }
}

/// On-demand Hacker News public discussion lookup (only invoked when user explicitly clicks).
pub async fn search_hackernews_discussions(
    client: &RoutingClient,
    query: &str,
    mode: RouteMode,
    now_ms: i64,
) -> CommentSourceResult {
    let keyword: String = query.trim().chars().take(240).collect();
    if keyword.is_empty() {
        return finish_source("hackernews", "Hacker News", Vec::new(), None, None, "search", now_ms);
    }
    let encoded = enc(&keyword);
    let api = format!(
        "https://hn.algolia.com/api/v1/search?query={encoded}&tags=comment&hitsPerPage=20"
    );
    match fetch_json(
        client,
        &api,
        HttpMethod::Get,
        vec![("referer".into(), "https://hn.algolia.com/".into())],
        None,
        mode,
    )
    .await
    {
        Ok(payload) => {
            let hits = payload
                .get("hits")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let raw = hits
                .iter()
                .map(|hit| {
                    let object_id = val_str(hit, &["objectID"]);
                    let story_id = val_str(hit, &["story_id"]).or_else(|| object_id.clone());
                    RawExternalComment {
                        external_id: object_id,
                        author: val_str(hit, &["author"]),
                        body: val_str(hit, &["comment_text"]),
                        published_at: hit.get("created_at").cloned().unwrap_or(Value::Null),
                        url: story_id
                            .map(|id| format!("https://news.ycombinator.com/item?id={id}")),
                        ..Default::default()
                    }
                })
                .collect();
            finish_source(
                "hackernews",
                "Hacker News",
                raw,
                Some(format!("https://hn.algolia.com/?q={encoded}")),
                None,
                "search",
                now_ms,
            )
        }
        Err(e) => error_source(
            "hackernews",
            "Hacker News",
            "error",
            "fetch_failed",
            e,
            Some(format!("https://hn.algolia.com/?q={encoded}")),
            "search",
            now_ms,
        ),
    }
}

/// Fetch and aggregate public comments for a single article (with optional on-demand HN search).
pub async fn fetch_article_comments(
    client: &RoutingClient,
    target: &ArticleCommentsTarget,
    mode: RouteMode,
    now_ms: i64,
) -> ArticleCommentsResult {
    let fetched_at = now_iso(now_ms);
    let title = target
        .title
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| target.url.clone());
    let target_id = target
        .source_id
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| target.url.clone());

    let mut sources = Vec::new();
    let mut login_wall = false;
    let mut notice_code = None;
    let mut notice_message = None;

    if let Some((lw_id, lw_label)) = detect_login_wall_platform(target) {
        login_wall = true;
        let msg = format!(
            "{lw_label} 需要登录查看评论 · GlassNews 不绕过登录墙或抓取私密会话，请点击原文查看或使用下方 HN 全网公开讨论检索"
        );
        notice_code = Some("login_wall".to_string());
        notice_message = Some(msg.clone());
        sources.push(CommentSourceResult {
            platform: lw_id.to_string(),
            platform_label: lw_label.to_string(),
            status: "login_wall".to_string(),
            notice_code: Some("login_wall".to_string()),
            notice_message: Some(msg),
            source_url: Some(target.url.clone()),
            source_label: target.source_label.clone(),
            role: Some("primary".to_string()),
            comments: Vec::new(),
            total_count: 0,
            truncated: false,
            from_cache: false,
            fetched_at: fetched_at.clone(),
            error: None,
        });
    } else if let Some(matched) = match_provider(target) {
        let res = fetch_matched_provider(client, &matched, target, mode, now_ms, "primary").await;
        if res.notice_code.is_some() && res.comments.is_empty() {
            notice_code = res.notice_code.clone();
            notice_message = res.notice_message.clone();
        }
        sources.push(res);
    } else {
        notice_code = Some("no_comments".to_string());
        notice_message = Some("该来源暂不支持公开只读评论接口，可按需检索 HN 公开讨论".to_string());
    }

    let hacker_news_search = if target.search_hacker_news {
        let q = target
            .title
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&target.url);
        let hn_res = search_hackernews_discussions(client, q, mode, now_ms).await;
        sources.push(hn_res.clone());
        Some(hn_res)
    } else {
        None
    };

    let mut seen = HashSet::new();
    let mut merged = Vec::new();
    for src in &sources {
        for c in &src.comments {
            if seen.insert(c.id.clone()) {
                merged.push(c.clone());
            }
        }
    }
    let total_count = merged.len();

    ArticleCommentsResult {
        ok: true,
        scope: "article".to_string(),
        target_id,
        url: target.url.clone(),
        title,
        sources,
        comments: merged,
        total_count,
        from_cache: false,
        fetched_at,
        notice_code: if total_count > 0 { None } else { notice_code },
        notice_message: if total_count > 0 { None } else { notice_message },
        login_wall: if login_wall { Some(true) } else { None },
        hacker_news_search,
        error: None,
    }
}

/// Fetch and aggregate public discussions across all sibling sources of a topic.
pub async fn fetch_topic_discussions(
    client: &RoutingClient,
    topic_id: &str,
    headline: &str,
    targets: &[ArticleCommentsTarget],
    search_hn: bool,
    mode: RouteMode,
    now_ms: i64,
) -> TopicDiscussionsResult {
    let fetched_at = now_iso(now_ms);
    let mut sources = Vec::new();
    let mut seen_providers = HashSet::new();
    let mut login_wall = false;

    for (idx, target) in targets.iter().enumerate() {
        let role = if idx == 0 { "primary" } else { "sibling" };
        if let Some((lw_id, lw_label)) = detect_login_wall_platform(target) {
            login_wall = true;
            if seen_providers.insert(format!("lw:{lw_id}")) {
                sources.push(CommentSourceResult {
                    platform: lw_id.to_string(),
                    platform_label: lw_label.to_string(),
                    status: "login_wall".to_string(),
                    notice_code: Some("login_wall".to_string()),
                    notice_message: Some(format!(
                        "{lw_label} 需要登录查看评论，已跳过以遵守公开只读边界"
                    )),
                    source_url: Some(target.url.clone()),
                    source_label: target.source_label.clone(),
                    role: Some(role.to_string()),
                    comments: Vec::new(),
                    total_count: 0,
                    truncated: false,
                    from_cache: false,
                    fetched_at: fetched_at.clone(),
                    error: None,
                });
            }
            continue;
        }
        if let Some(matched) = match_provider(target) {
            let dedupe = format!("{}:{}", matched.id, matched.external_id);
            if seen_providers.insert(dedupe) {
                let res = fetch_matched_provider(client, &matched, target, mode, now_ms, role).await;
                sources.push(res);
                if sources.len() >= 6 {
                    break;
                }
            }
        }
    }

    let hacker_news_search = if search_hn {
        let hn = search_hackernews_discussions(client, headline, mode, now_ms).await;
        sources.push(hn.clone());
        Some(hn)
    } else {
        None
    };

    let mut seen_ids = HashSet::new();
    let mut merged = Vec::new();
    for src in &sources {
        for c in &src.comments {
            if seen_ids.insert(c.id.clone()) {
                merged.push(c.clone());
            }
        }
    }
    let total_count = merged.len();
    let (notice_code, notice_message) = if total_count == 0 {
        if login_wall {
            (
                Some("login_wall".to_string()),
                Some("该议题关联来源包含登录墙平台，暂无公开只读评论".to_string()),
            )
        } else {
            (
                Some("no_comments".to_string()),
                Some("该议题关联来源暂无公开评论，可按需检索 HN 讨论".to_string()),
            )
        }
    } else {
        (None, None)
    };

    TopicDiscussionsResult {
        ok: true,
        scope: "topic".to_string(),
        topic_id: topic_id.to_string(),
        headline: headline.to_string(),
        sources,
        comments: merged,
        total_count,
        from_cache: false,
        fetched_at,
        notice_code,
        notice_message,
        login_wall: if login_wall { Some(true) } else { None },
        hacker_news_search,
        error: None,
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn matches_all_12_public_comment_providers_and_blocks_ssrf_commentrss() {
        let cases: &[(&str, Option<&str>, Option<&str>, &str)] = &[
            ("https://www.v2ex.com/t/102400", Some("v2ex"), None, "v2ex"),
            ("https://sspai.com/post/89123", Some("sspai"), None, "sspai"),
            ("https://juejin.cn/post/7350123456", Some("juejin"), None, "juejin"),
            ("https://www.thepaper.cn/newsDetail_forward_28000123", Some("thepaper"), None, "thepaper"),
            ("https://www.dongqiudi.com/articles/4123456.html", Some("dongqiudi"), None, "dongqiudi"),
            ("https://www.bilibili.com/video/BV1xx411c7mD", Some("bilibili"), None, "bilibili"),
            ("https://news.ycombinator.com/item?id=41000123", Some("hn"), None, "hackernews"),
            ("https://lobste.rs/s/abc123/rust", Some("lobsters"), None, "lobsters"),
            ("https://dev.to/alice/rust-async-3k4m", Some("devto"), None, "devto"),
            ("https://lemmy.world/post/123456", Some("lemmy"), None, "lemmy"),
            ("https://github.com/rust-lang/rust/issues/100", Some("github"), None, "github"),
            ("https://blog.example.com/post", None, Some("https://blog.example.com/comments.xml"), "commentrss"),
        ];
        assert_eq!(cases.len(), PUBLIC_COMMENT_PROVIDERS.len());
        for (url, plat, rss, expected) in cases {
            let t = ArticleCommentsTarget {
                url: (*url).to_string(),
                platform: plat.map(ToOwned::to_owned),
                comment_rss_url: rss.map(ToOwned::to_owned),
                ..Default::default()
            };
            let matched = match_provider(&t).expect("provider should match");
            assert_eq!(matched.id, *expected);
        }

        // SSRF commentrss targeting loopback or cloud metadata must be rejected.
        for bad_rss in [
            "http://127.0.0.1/comments.xml",
            "http://169.254.169.254/latest/meta-data/",
            "http://192.168.1.1/feed.xml",
        ] {
            let t = ArticleCommentsTarget {
                url: "https://example.com/post".to_string(),
                comment_rss_url: Some(bad_rss.to_string()),
                ..Default::default()
            };
            assert!(match_provider(&t).is_none(), "SSRF rss {bad_rss} must not match");
        }
    }

    #[test]
    fn login_wall_platforms_degrade_honestly() {
        for url in [
            "https://weibo.com/123/abc",
            "https://www.zhihu.com/question/12345",
            "https://www.douyin.com/video/123",
            "https://www.xiaohongshu.com/explore/123",
            "https://x.com/user/status/123",
            "https://www.reddit.com/r/rust/comments/abc/title",
        ] {
            let t = ArticleCommentsTarget {
                url: url.to_string(),
                ..Default::default()
            };
            assert!(detect_login_wall_platform(&t).is_some(), "expected login_wall for {url}");
        }
    }
}
