//! XSS-safe comment sanitization, R17 honest timestamps, and thread bounds.
//!
//! Hard invariants:
//! - Single comment ≤ 2000 chars, author ≤ 80 chars, thread ≤ 120 comments, depth ≤ 3 layers (0..=2).
//! - Output contains ZERO HTML tags or executable protocols (`javascript:`, `vbscript:`, `data:text/html`).
//! - Timestamps > now + 24h or < 1995-01-01 are dropped (honest unknown).

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;
use sha1::{Digest, Sha1};

/// Maximum characters per sanitized comment body.
pub const MAX_COMMENT_CHARS: usize = 2000;
/// Maximum comments kept per source thread.
pub const MAX_THREAD_COMMENTS: usize = 120;
/// Maximum nesting depth (3 layers = depths 0, 1, 2).
pub const MAX_THREAD_DEPTH: usize = 3;
/// Maximum characters for an author name.
pub const MAX_COMMENT_AUTHOR_CHARS: usize = 80;
/// Maximum characters for a comment URL.
pub const MAX_COMMENT_URL_CHARS: usize = 2048;

const ANONYMOUS_AUTHOR: &str = "匿名网友";
/// 1995-01-01T00:00:00Z in Unix milliseconds.
const MIN_PLAUSIBLE_MS: i64 = 788_918_400_000;
/// 24 hours in milliseconds.
const MAX_FUTURE_SKEW_MS: i64 = 24 * 3_600_000;

fn compile_static_regex(pattern: &str) -> Regex {
    #[allow(clippy::expect_used)]
    Regex::new(pattern).expect("static comment sanitizer regex must compile")
}

fn dangerous_block_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        compile_static_regex(
            r"(?is)<(script|style|noscript|iframe|object|embed|template|svg|math)\b[^>]*>.*?</(script|style|noscript|iframe|object|embed|template|svg|math)\s*>",
        )
    })
}

fn dangerous_open_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        compile_static_regex(
            r"(?is)<(script|style|noscript|iframe|object|embed|template|svg|math)\b[^>]*\/?>",
        )
    })
}

fn block_break_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        compile_static_regex(
            r"(?i)<\s*br\s*/?>|</(?:p|div|li|tr|h[1-6]|blockquote|section|article)\s*>",
        )
    })
}

fn any_tag_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| compile_static_regex(r"(?s)<[^>]*>"))
}

fn proto_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        compile_static_regex(
            r"(?i)\b(?:javascript|vbscript)\s*:|\bdata\s*:\s*(?:text/html|image/svg\+xml|application/xhtml\+xml|text/javascript)",
        )
    })
}

fn decode_basic_entities(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'&' {
            if let Some(semi) = input[i..].find(';').filter(|&pos| pos <= 12) {
                let entity = &input[i + 1..i + semi];
                let decoded = match entity {
                    "amp" => Some("&".to_string()),
                    "lt" => Some("<".to_string()),
                    "gt" => Some(">".to_string()),
                    "quot" => Some("\"".to_string()),
                    "apos" | "#39" | "#x27" => Some("'".to_string()),
                    "nbsp" => Some(" ".to_string()),
                    _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                        u32::from_str_radix(&entity[2..], 16)
                            .ok()
                            .and_then(char::from_u32)
                            .map(|c| c.to_string())
                    }
                    _ if entity.starts_with('#') => entity[1..]
                        .parse::<u32>()
                        .ok()
                        .and_then(char::from_u32)
                        .map(|c| c.to_string()),
                    _ => None,
                };
                if let Some(val) = decoded {
                    out.push_str(&val);
                    i += semi + 1;
                    continue;
                }
            }
        }
        if let Some(ch) = input[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

/// Strip all HTML, script/style/svg blocks, entities, and dangerous protocols into plain text.
#[must_use]
pub fn strip_html_to_plain_text(raw: &str) -> String {
    if raw.is_empty() {
        return String::new();
    }
    let mut text = raw.replace('\0', "").replace("\r\n", "\n").replace('\r', "\n");
    text = dangerous_block_re().replace_all(&text, " ").into_owned();
    text = dangerous_open_re().replace_all(&text, " ").into_owned();
    text = block_break_re().replace_all(&text, "\n").into_owned();
    text = any_tag_re().replace_all(&text, " ").into_owned();
    text = decode_basic_entities(&text);
    text = dangerous_block_re().replace_all(&text, " ").into_owned();
    text = dangerous_open_re().replace_all(&text, " ").into_owned();
    text = any_tag_re().replace_all(&text, " ").into_owned();
    text = proto_re().replace_all(&text, "").into_owned();
    let cleaned: String = text
        .chars()
        .map(|c| {
            if c != '\n' && ((c as u32) < 0x20 || c as u32 == 0x7f) {
                ' '
            } else {
                c
            }
        })
        .collect();
    let mut lines: Vec<String> = Vec::new();
    let mut blank_run = 0_usize;
    for line in cleaned.lines() {
        let collapsed = line.split_whitespace().collect::<Vec<_>>().join(" ");
        if collapsed.is_empty() {
            blank_run += 1;
            if blank_run <= 1 && !lines.is_empty() {
                lines.push(String::new());
            }
        } else {
            blank_run = 0;
            lines.push(collapsed);
        }
    }
    while lines.last().is_some_and(String::is_empty) {
        lines.pop();
    }
    lines.join("\n")
}

/// Sanitize a comment author name.
#[must_use]
pub fn sanitize_comment_author(raw: Option<&str>) -> String {
    let text = strip_html_to_plain_text(raw.unwrap_or(""))
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if text.is_empty() {
        ANONYMOUS_AUTHOR.to_string()
    } else {
        text.chars().take(MAX_COMMENT_AUTHOR_CHARS).collect()
    }
}

/// Sanitize a comment body into bounded plain text.
#[must_use]
pub fn sanitize_comment_body(raw: Option<&str>) -> String {
    strip_html_to_plain_text(raw.unwrap_or(""))
        .chars()
        .take(MAX_COMMENT_CHARS)
        .collect()
}

/// Keep only `http:` / `https:` URLs with credentials and fragments stripped.
#[must_use]
pub fn sanitize_http_url(raw: Option<&str>) -> Option<String> {
    let val = raw?.trim();
    if val.is_empty() || val.len() > MAX_COMMENT_URL_CHARS {
        return None;
    }
    let mut parsed = url::Url::parse(val).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    let _ = parsed.set_username("");
    let _ = parsed.set_password(None);
    parsed.set_fragment(None);
    Some(parsed.to_string())
}

/// R17 honest timestamp parser for external comments.
#[must_use]
pub fn parse_comment_timestamp(raw: &serde_json::Value, now_ms: i64) -> Option<String> {
    let ms = match raw {
        serde_json::Value::Number(n) => {
            let v = n.as_f64()?;
            if !v.is_finite() {
                return None;
            }
            if v > 1e12 {
                v as i64
            } else if v > 1e9 {
                (v * 1000.0) as i64
            } else {
                return None;
            }
        }
        serde_json::Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                return None;
            }
            if trimmed.len() >= 10 && trimmed.len() <= 13 && trimmed.bytes().all(|b| b.is_ascii_digit()) {
                let num = trimmed.parse::<i64>().ok()?;
                if num > 1_000_000_000_000 { num } else { num * 1000 }
            } else {
                time::OffsetDateTime::parse(trimmed, &time::format_description::well_known::Rfc3339)
                    .or_else(|_| {
                        time::OffsetDateTime::parse(
                            trimmed,
                            &time::format_description::well_known::Rfc2822,
                        )
                    })
                    .ok()
                    .map(|dt| (dt.unix_timestamp_nanos() / 1_000_000) as i64)?
            }
        }
        _ => return None,
    };
    if ms < MIN_PLAUSIBLE_MS || ms > now_ms + MAX_FUTURE_SKEW_MS {
        return None;
    }
    time::OffsetDateTime::from_unix_timestamp_nanos(i128::from(ms) * 1_000_000)
        .ok()
        .and_then(|dt| dt.format(&time::format_description::well_known::Rfc3339).ok())
}

fn safe_external_id(raw: Option<&str>, fallback_seed: &str) -> String {
    if let Some(r) = raw.map(str::trim).filter(|s| !s.is_empty()) {
        let cleaned: String = r
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | ':' | '-') {
                    c
                } else {
                    '_'
                }
            })
            .take(120)
            .collect();
        if !cleaned.is_empty() {
            return cleaned;
        }
    }
    let mut hasher = Sha1::new();
    let seed_prefix: String = fallback_seed.chars().take(1000).collect();
    hasher.update(seed_prefix.as_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(12);
    for byte in &digest[..6] {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    hex
}

/// Raw comment input from a provider before sanitization.
#[derive(Debug, Clone, Default)]
pub struct RawExternalComment {
    pub external_id: Option<String>,
    pub parent_id: Option<String>,
    pub author: Option<String>,
    pub author_url: Option<String>,
    pub body: Option<String>,
    pub published_at: serde_json::Value,
    pub like_count: u64,
    pub reply_count: u64,
    pub depth: usize,
    pub url: Option<String>,
}

/// Sanitized external comment matching `src/contracts/r22.ts`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalComment {
    pub id: String,
    pub platform: String,
    pub platform_label: String,
    pub external_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    pub author: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author_url: Option<String>,
    pub body: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published_at: Option<String>,
    pub like_count: u64,
    pub reply_count: u64,
    pub depth: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

/// Sanitize and bound an entire thread: ≤120 items, ≤3 layers depth, XSS-free plain text.
pub fn sanitize_comment_thread(
    raw_items: Vec<RawExternalComment>,
    platform: &str,
    platform_label: &str,
    now_ms: i64,
) -> (Vec<ExternalComment>, bool) {
    let mut normalized = Vec::new();
    let mut seen_ids = HashSet::new();
    for raw in raw_items {
        let body = sanitize_comment_body(raw.body.as_deref());
        if body.is_empty() {
            continue;
        }
        let seed = format!("{platform}|{body}|{}", raw.author.as_deref().unwrap_or(""));
        let external_id = safe_external_id(raw.external_id.as_deref(), &seed);
        let id = format!("{platform}:{external_id}");
        if !seen_ids.insert(id.clone()) {
            continue;
        }
        let parent_id = raw
            .parent_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|p| format!("{platform}:{}", safe_external_id(Some(p), p)))
            .filter(|pid| pid != &id);
        let published_at = parse_comment_timestamp(&raw.published_at, now_ms);
        normalized.push(ExternalComment {
            id,
            platform: platform.to_string(),
            platform_label: platform_label.to_string(),
            external_id,
            parent_id,
            author: sanitize_comment_author(raw.author.as_deref()),
            author_url: sanitize_http_url(raw.author_url.as_deref()),
            body,
            published_at,
            like_count: raw.like_count.min(1_000_000_000),
            reply_count: raw.reply_count.min(1_000_000_000),
            depth: raw.depth.min(MAX_THREAD_DEPTH - 1),
            url: sanitize_http_url(raw.url.as_deref()),
        });
    }

    let id_map: HashMap<String, Option<String>> = normalized
        .iter()
        .map(|c| (c.id.clone(), c.parent_id.clone()))
        .collect();

    // Compute true parent depth and clamp to MAX_THREAD_DEPTH - 1 (0..=2).
    for comment in &mut normalized {
        if let Some(pid) = comment.parent_id.clone() {
            if !id_map.contains_key(&pid) {
                comment.parent_id = None;
                comment.depth = comment.depth.min(MAX_THREAD_DEPTH - 1);
            } else {
                let mut depth = 0_usize;
                let mut cur = Some(pid);
                let mut visited = HashSet::new();
                visited.insert(comment.id.clone());
                while let Some(p) = cur {
                    if !visited.insert(p.clone()) || depth >= 16 {
                        break;
                    }
                    depth += 1;
                    cur = id_map.get(&p).cloned().flatten();
                }
                comment.depth = depth.min(MAX_THREAD_DEPTH - 1);
            }
        }
    }

    let truncated = normalized.len() > MAX_THREAD_COMMENTS;
    normalized.truncate(MAX_THREAD_COMMENTS);
    (normalized, truncated)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn strips_xss_and_entity_encoded_scripts() {
        let hostile = r#"<script>alert(1)</script><p>Hello <b>world</b></p>&lt;img src=x onerror=alert(2)&gt; javascript:evil() data:text/html,foo"#;
        let clean = strip_html_to_plain_text(hostile);
        assert!(!clean.contains('<'));
        assert!(!clean.contains('>'));
        assert!(!clean.to_ascii_lowercase().contains("javascript:"));
        assert!(!clean.to_ascii_lowercase().contains("data:text/html"));
        assert!(!clean.contains("alert(1)"));
        assert!(clean.contains("Hello world"));
    }

    #[test]
    fn enforces_thread_caps_and_honest_timestamps() {
        let now = 1_765_000_000_000_i64;
        let future = serde_json::json!(now + 48 * 3_600_000);
        assert!(parse_comment_timestamp(&future, now).is_none());
        let valid = serde_json::json!(now - 60_000);
        assert!(parse_comment_timestamp(&valid, now).is_some());

        let mut items = Vec::new();
        for i in 0..150 {
            items.push(RawExternalComment {
                external_id: Some(format!("c{i}")),
                parent_id: if i > 0 { Some(format!("c{}", i - 1)) } else { None },
                author: Some("<b>tester</b>".to_string()),
                body: Some(format!("comment body {i}")),
                depth: i,
                ..Default::default()
            });
        }
        let (thread, truncated) = sanitize_comment_thread(items, "v2ex", "V2EX", now);
        assert!(truncated);
        assert_eq!(thread.len(), MAX_THREAD_COMMENTS);
        assert!(thread.iter().all(|c| c.depth <= 2));
        assert!(thread.iter().all(|c| c.author == "tester"));
    }
}
