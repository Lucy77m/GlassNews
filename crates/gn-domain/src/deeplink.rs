//! Read-only `glassnews://` deep-link parser and validator.
//!
//! Supported read-only routes (aligned with `src/contracts/r23.ts`):
//! - `glassnews://topic/<id>`
//! - `glassnews://dossier/<id>`
//! - `glassnews://entity/<name>`
//! - `glassnews://rumors`
//! - `glassnews://radar`
//! - `glassnews://search?q=<query>`
//! - `glassnews://article?url=<public-http-url>&title=<optional>`
//! - `glassnews://clip?url=<public-http-url>&title=<optional>` (strictly read-only: never writes DB)

use serde::{Deserialize, Serialize};
use url::Url;

use crate::url::parse_public_url_syntax;

/// Protocol scheme name.
pub const GLASSNEWS_PROTOCOL: &str = "glassnews";
/// Maximum allowed raw deep-link length.
pub const MAX_DEEP_LINK_LEN: usize = 2048;

/// Read-only route parsed from a `glassnews://` URL.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum DeepLinkRoute {
    Topic {
        id: String,
    },
    Dossier {
        id: String,
    },
    Entity {
        name: String,
    },
    Rumors,
    Radar,
    Search {
        q: String,
    },
    Article {
        url: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<String>,
    },
    Clip {
        url: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<String>,
    },
}

/// Deep-link event payload sent to the frontend (matches `DeepLinkEventPayload`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeepLinkEventPayload {
    pub route: DeepLinkRoute,
    pub raw_url: String,
    pub received_at: String,
}

fn is_safe_deep_link_id(raw: &str) -> bool {
    let trimmed = raw.trim();
    !trimmed.is_empty()
        && trimmed.len() <= 128
        && trimmed != "."
        && trimmed != ".."
        && trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b':'))
}

fn clean_route_text(raw: &str, max_len: usize) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().count() > max_len {
        return None;
    }
    if trimmed
        .chars()
        .any(|c| c.is_control() || matches!(c, '<' | '>'))
    {
        return None;
    }
    Some(trimmed.to_string())
}

fn percent_decode_utf8(segment: &str) -> Option<String> {
    let bytes = segment.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = (bytes[i + 1] as char).to_digit(16)?;
            let lo = (bytes[i + 2] as char).to_digit(16)?;
            out.push(((hi << 4) | lo) as u8);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// Validate a public `http://` or `https://` URL for `article` / `clip` routes.
pub fn validate_public_article_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("missing article URL".to_string());
    }
    if trimmed.len() > MAX_DEEP_LINK_LEN {
        return Err("article URL too long".to_string());
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace() || c == '\\') {
        return Err("article URL contains disallowed characters".to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "invalid article URL".to_string())?;
    let host = parsed.host_str().unwrap_or("");
    if host.contains('[') || host.contains(']') || host.contains(':') || !host.contains('.') {
        return Err("article URL must use a public hostname or public IPv4".to_string());
    }
    let verified = parse_public_url_syntax(trimmed).map_err(|e| e.to_string())?;
    Ok(verified.to_string())
}

/// Parse and strictly validate a read-only `glassnews://` deep link.
pub fn parse_glassnews_deep_link(raw_url: &str) -> Result<DeepLinkRoute, String> {
    let raw = raw_url.trim();
    if raw.is_empty() {
        return Err("missing deep link".to_string());
    }
    if raw.len() > MAX_DEEP_LINK_LEN {
        return Err("deep link exceeds maximum length".to_string());
    }
    if !raw.to_ascii_lowercase().starts_with("glassnews://") {
        return Err("only glassnews:// protocol is supported".to_string());
    }
    if raw.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("deep link contains control or whitespace characters".to_string());
    }
    let parsed = Url::parse(raw).map_err(|_| "invalid deep link syntax".to_string())?;
    if !parsed.scheme().eq_ignore_ascii_case(GLASSNEWS_PROTOCOL) {
        return Err("only glassnews:// protocol is supported".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("deep link must not contain credentials".to_string());
    }

    // Reject dot-segments and encoded slashes BEFORE URL normalization can fold `../`.
    let after_scheme = &raw["glassnews://".len()..];
    let raw_path_part = after_scheme
        .find('/')
        .map(|idx| {
            let tail = &after_scheme[idx..];
            tail.split(['?', '#']).next().unwrap_or("")
        })
        .unwrap_or("");
    for seg in raw_path_part.split('/') {
        if seg.is_empty() {
            continue;
        }
        let decoded = percent_decode_utf8(seg).ok_or_else(|| "invalid percent encoding".to_string())?;
        if decoded == "." || decoded == ".." || decoded.contains('/') || decoded.contains('\\') {
            return Err("deep link contains disallowed path segment".to_string());
        }
    }

    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    let segments: Vec<&str> = parsed
        .path()
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();

    match host.as_str() {
        "topic" => {
            if segments.len() != 1 {
                return Err("invalid topic id".to_string());
            }
            let decoded = percent_decode_utf8(segments[0]).ok_or_else(|| "invalid topic id".to_string())?;
            if is_safe_deep_link_id(&decoded) {
                Ok(DeepLinkRoute::Topic {
                    id: decoded.trim().to_string(),
                })
            } else {
                Err("invalid topic id".to_string())
            }
        }
        "dossier" => {
            if segments.len() != 1 {
                return Err("invalid dossier id".to_string());
            }
            let decoded =
                percent_decode_utf8(segments[0]).ok_or_else(|| "invalid dossier id".to_string())?;
            if is_safe_deep_link_id(&decoded) {
                Ok(DeepLinkRoute::Dossier {
                    id: decoded.trim().to_string(),
                })
            } else {
                Err("invalid dossier id".to_string())
            }
        }
        "entity" => {
            if segments.is_empty() {
                return Err("missing entity name".to_string());
            }
            let joined = segments.join("/");
            let decoded =
                percent_decode_utf8(&joined).ok_or_else(|| "invalid entity encoding".to_string())?;
            let name = clean_route_text(&decoded, 120).ok_or_else(|| "invalid entity name".to_string())?;
            Ok(DeepLinkRoute::Entity { name })
        }
        "rumors" => {
            if !segments.is_empty() {
                return Err("rumors route does not accept subpaths".to_string());
            }
            Ok(DeepLinkRoute::Rumors)
        }
        "radar" => {
            if !segments.is_empty() {
                return Err("radar route does not accept subpaths".to_string());
            }
            Ok(DeepLinkRoute::Radar)
        }
        "search" => {
            let q_raw = parsed
                .query_pairs()
                .find(|(k, _)| k == "q")
                .map(|(_, v)| v.into_owned())
                .unwrap_or_default();
            let q = clean_route_text(&q_raw, 200).ok_or_else(|| "empty or invalid search query".to_string())?;
            Ok(DeepLinkRoute::Search { q })
        }
        "article" | "clip" => {
            let url_raw = parsed
                .query_pairs()
                .find(|(k, _)| k == "url")
                .map(|(_, v)| v.into_owned())
                .unwrap_or_default();
            let valid_url = validate_public_article_url(&url_raw)?;
            let title = parsed
                .query_pairs()
                .find(|(k, _)| k == "title")
                .and_then(|(_, v)| clean_route_text(&v, 200));
            if host == "article" {
                Ok(DeepLinkRoute::Article {
                    url: valid_url,
                    title,
                })
            } else {
                Ok(DeepLinkRoute::Clip {
                    url: valid_url,
                    title,
                })
            }
        }
        _ => Err(format!("unknown glassnews route: {host}")),
    }
}

/// Extract the first `glassnews://` URL from process argv.
#[must_use]
pub fn extract_deep_link_from_argv<S: AsRef<str>>(argv: &[S]) -> Option<String> {
    for arg in argv {
        let trimmed = arg
            .as_ref()
            .trim()
            .trim_matches(|c| c == '"' || c == '\'');
        if trimmed.to_ascii_lowercase().starts_with("glassnews://") {
            return Some(trimmed.to_string());
        }
    }
    None
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn parses_all_eight_read_only_routes() {
        assert_eq!(
            parse_glassnews_deep_link("glassnews://topic/top_123").unwrap(),
            DeepLinkRoute::Topic {
                id: "top_123".to_string()
            }
        );
        assert_eq!(
            parse_glassnews_deep_link("glassnews://dossier/dos-45").unwrap(),
            DeepLinkRoute::Dossier {
                id: "dos-45".to_string()
            }
        );
        assert_eq!(
            parse_glassnews_deep_link("glassnews://entity/OpenAI").unwrap(),
            DeepLinkRoute::Entity {
                name: "OpenAI".to_string()
            }
        );
        assert_eq!(
            parse_glassnews_deep_link("glassnews://rumors").unwrap(),
            DeepLinkRoute::Rumors
        );
        assert_eq!(
            parse_glassnews_deep_link("glassnews://radar").unwrap(),
            DeepLinkRoute::Radar
        );
        assert_eq!(
            parse_glassnews_deep_link("glassnews://search?q=Rust+Tauri").unwrap(),
            DeepLinkRoute::Search {
                q: "Rust Tauri".to_string()
            }
        );
        assert_eq!(
            parse_glassnews_deep_link(
                "glassnews://article?url=https%3A%2F%2Fexample.com%2Fa&title=Hello"
            )
            .unwrap(),
            DeepLinkRoute::Article {
                url: "https://example.com/a".to_string(),
                title: Some("Hello".to_string())
            }
        );
        assert_eq!(
            parse_glassnews_deep_link("glassnews://clip?url=https%3A%2F%2Fexample.com%2Fb").unwrap(),
            DeepLinkRoute::Clip {
                url: "https://example.com/b".to_string(),
                title: None
            }
        );
    }

    #[test]
    fn rejects_traversal_ssrf_and_unknown_routes() {
        assert!(parse_glassnews_deep_link("glassnews://topic/../secret").is_err());
        assert!(parse_glassnews_deep_link("glassnews://topic/%2e%2e").is_err());
        assert!(parse_glassnews_deep_link("glassnews://user:pass@topic/abc").is_err());
        assert!(parse_glassnews_deep_link("glassnews://article?url=http://127.0.0.1/a").is_err());
        assert!(parse_glassnews_deep_link("glassnews://article?url=http://169.254.169.254/latest").is_err());
        assert!(parse_glassnews_deep_link("glassnews://clip?url=javascript:alert(1)").is_err());
        assert!(parse_glassnews_deep_link("glassnews://clip?url=file:///C:/Windows/win.ini").is_err());
        assert!(parse_glassnews_deep_link("glassnews://rumors/extra").is_err());
        assert!(parse_glassnews_deep_link("glassnews://delete/everything").is_err());
    }

    #[test]
    fn extracts_deep_link_from_argv() {
        let args = vec!["glassnews.exe", "--flag", "\"glassnews://radar\""];
        assert_eq!(
            extract_deep_link_from_argv(&args),
            Some("glassnews://radar".to_string())
        );
    }
}
