use std::fmt::Write as _;
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

use encoding_rs::{Encoding, GB18030, UTF_8};
use gn_net::{FetchLimits, FetchedResponse, RequestOptions, RouteMode, RoutingClient};
use md5::{Digest as _, Md5};
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use regex::Regex;
use serde_json::Value;
use sha1::Sha1;
use sha2::Sha256;
use time::format_description::well_known::{Rfc2822, Rfc3339};
use time::{Date, Month, OffsetDateTime, PrimitiveDateTime, Time, UtcOffset};

use crate::error::IngestError;
use crate::model::RawFeedItem;

/// Current wall-clock time in Unix milliseconds UTC.
#[must_use]
pub fn now_unix_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|d| i64::try_from(d.as_millis()).ok())
        .unwrap_or(0)
}

/// Compute lowercase hex SHA-256 of arbitrary bytes.
#[must_use]
pub fn sha256_hex(input: &[u8]) -> String {
    let digest = Sha256::digest(input);
    let mut out = String::with_capacity(64);
    for byte in digest {
        let _ = write!(out, "{byte:02x}");
    }
    out
}

/// Compute lowercase hex SHA-1 of a string.
#[must_use]
pub fn sha1_hex(input: &str) -> String {
    let digest = Sha1::digest(input.as_bytes());
    let mut out = String::with_capacity(40);
    for byte in digest {
        let _ = write!(out, "{byte:02x}");
    }
    out
}

/// Compute lowercase hex MD5 of a string.
#[must_use]
pub fn md5_hex(input: &str) -> String {
    let digest = Md5::digest(input.as_bytes());
    let mut out = String::with_capacity(32);
    for byte in digest {
        let _ = write!(out, "{byte:02x}");
    }
    out
}

/// Build the CLS telegraph query signature (`md5(sha1(sorted_query))`).
#[must_use]
pub fn build_cls_sign(params: &[(&str, String)]) -> String {
    let mut sorted: Vec<(&str, &str)> = params.iter().map(|(k, v)| (*k, v.as_str())).collect();
    sorted.sort_by_key(|(k, _)| *k);
    let joined = sorted
        .iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("&");
    md5_hex(&sha1_hex(&joined))
}

/// Percent-encode a query parameter value cleanly.
#[must_use]
pub fn encode_uri_component(input: &str) -> String {
    utf8_percent_encode(input, NON_ALPHANUMERIC).to_string()
}

/// Truncate a UTF-8 string cleanly on char boundaries.
#[must_use]
pub fn truncate_chars(input: &str, max_chars: usize) -> String {
    if input.chars().count() <= max_chars {
        return input.to_string();
    }
    input.chars().take(max_chars).collect()
}

/// Convert rank + optional raw heat into a normalized engagement score.
#[must_use]
pub fn normalize_rank_engagement(rank: usize, raw_heat: Option<f64>) -> f64 {
    if let Some(heat) = raw_heat {
        if heat.is_finite() && heat > 0.0 {
            return heat.round();
        }
    }
    let fallback = 1000_isize.saturating_sub((rank as isize).saturating_mul(15));
    fallback.max(10) as f64
}

/// Extract a trimmed string from a JSON value (supporting string or finite number).
#[must_use]
pub fn json_str(val: &Value) -> String {
    match val {
        Value::String(s) => s.trim().to_string(),
        Value::Number(n) => n.to_string(),
        _ => String::new(),
    }
}

/// Extract a finite `f64` from a JSON value (supporting number or numeric string).
#[must_use]
pub fn json_f64(val: &Value) -> Option<f64> {
    match val {
        Value::Number(n) => n.as_f64().filter(|v| v.is_finite()),
        Value::String(s) => s.trim().parse::<f64>().ok().filter(|v| v.is_finite()),
        _ => None,
    }
}

/// Extract a slice from a JSON array value, or empty slice.
#[must_use]
pub fn json_array(val: &Value) -> &[Value] {
    val.as_array().map(Vec::as_slice).unwrap_or(&[])
}

fn cdata_re() -> Option<&'static Regex> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?s)<!\[CDATA\[(.*?)\]\]>").ok())
        .as_ref()
}

fn script_style_re() -> Option<&'static Regex> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?is)<(?:script|style)[^>]*>.*?</(?:script|style)>").ok())
        .as_ref()
}

fn tag_re() -> Option<&'static Regex> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"<[^>]+>").ok()).as_ref()
}

fn entity_re() -> Option<&'static Regex> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"&(?:#x([0-9a-fA-F]+)|#(\d+)|([a-zA-Z]+));").ok())
        .as_ref()
}

/// Strip HTML/CDATA tags, decode common HTML entities, remove disallowed
/// control characters, and collapse whitespace.
#[must_use]
pub fn decode_html_text(input: &str) -> String {
    if input.is_empty() {
        return String::new();
    }
    let step1 = match cdata_re() {
        Some(re) => re.replace_all(input, "$1"),
        None => std::borrow::Cow::Borrowed(input),
    };
    let step2 = match script_style_re() {
        Some(re) => re.replace_all(&step1, " "),
        None => std::borrow::Cow::Borrowed(step1.as_ref()),
    };
    let step3 = match tag_re() {
        Some(re) => re.replace_all(&step2, " "),
        None => std::borrow::Cow::Borrowed(step2.as_ref()),
    };
    let step4 = match entity_re() {
        Some(re) => re.replace_all(&step3, |caps: &regex::Captures<'_>| {
            if let Some(hex) = caps.get(1) {
                if let Some(ch) = u32::from_str_radix(hex.as_str(), 16)
                    .ok()
                    .and_then(char::from_u32)
                {
                    return ch.to_string();
                }
            } else if let Some(dec) = caps.get(2) {
                if let Some(ch) = dec.as_str().parse::<u32>().ok().and_then(char::from_u32) {
                    return ch.to_string();
                }
            } else if let Some(name) = caps.get(3) {
                let replacement = match name.as_str() {
                    "amp" => Some("&"),
                    "lt" => Some("<"),
                    "gt" => Some(">"),
                    "quot" => Some("\""),
                    "apos" => Some("'"),
                    "nbsp" => Some(" "),
                    "mdash" => Some("—"),
                    "ndash" => Some("–"),
                    "hellip" => Some("…"),
                    "lsquo" => Some("‘"),
                    "rsquo" => Some("’"),
                    "ldquo" => Some("“"),
                    "rdquo" => Some("”"),
                    _ => None,
                };
                if let Some(r) = replacement {
                    return r.to_string();
                }
            }
            caps.get(0)
                .map_or_else(String::new, |m| m.as_str().to_string())
        }),
        None => std::borrow::Cow::Borrowed(step3.as_ref()),
    };

    let mut out = String::with_capacity(step4.len());
    let mut prev_space = true;
    for ch in step4.chars() {
        if (ch.is_control() && !matches!(ch, '\n' | '\r' | '\t')) || ch == '\u{7f}' {
            continue;
        }
        if ch.is_whitespace() || ch == '\u{00a0}' {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(ch);
            prev_space = false;
        }
    }
    if out.ends_with(' ') {
        out.pop();
    }
    out
}

/// Decode HTTP response bytes to a Rust String, respecting `Content-Type`
/// charset and HTML/XML charset hints (including GBK/GB18030 for CN sites).
#[must_use]
pub fn decode_response_text(bytes: &[u8], content_type: Option<&str>) -> String {
    let mut chosen: Option<&'static Encoding> = None;

    if let Some(ct) = content_type {
        for part in ct.split(';').skip(1) {
            let trimmed = part.trim();
            if let Some(rest) = trimmed.strip_prefix("charset=").or_else(|| {
                trimmed
                    .to_ascii_lowercase()
                    .starts_with("charset=")
                    .then(|| &trimmed[8..])
            }) {
                let label = rest.trim().trim_matches('"').trim_matches('\'');
                if let Some(enc) = Encoding::for_label(label.as_bytes()) {
                    chosen = Some(enc);
                    break;
                }
            }
        }
    }

    if chosen.is_none() {
        let probe_len = bytes.len().min(2048);
        let head = String::from_utf8_lossy(&bytes[..probe_len]).to_ascii_lowercase();
        if head.contains("charset=gb")
            || head.contains("charset=\"gb")
            || head.contains("encoding=\"gb")
            || head.contains("encoding='gb")
        {
            chosen = Some(GB18030);
        }
    }

    let enc = chosen.unwrap_or(UTF_8);
    if enc == UTF_8 {
        match std::str::from_utf8(bytes) {
            Ok(s) => s.to_string(),
            Err(_) => {
                // If strict UTF-8 fails on a CN page, try GB18030 if valid, else lossy UTF-8.
                let (decoded, _, had_errors) = GB18030.decode(bytes);
                if !had_errors {
                    decoded.into_owned()
                } else {
                    String::from_utf8_lossy(bytes).into_owned()
                }
            }
        }
    } else {
        let (decoded, _, _) = enc.decode(bytes);
        decoded.into_owned()
    }
}

fn cst_offset() -> UtcOffset {
    UtcOffset::from_hms(8, 0, 0).unwrap_or(UtcOffset::UTC)
}

/// Parse a declared timestamp from a JSON value (unix seconds, unix ms,
/// RFC3339, RFC2822, or common CN `YYYY-MM-DD HH:MM:SS` formats).
///
/// Returns `None` if empty or unparseable (never fakes `now_ms`).
#[must_use]
pub fn parse_json_timestamp_ms(val: &Value) -> Option<i64> {
    match val {
        Value::Number(n) => {
            let num = n.as_f64()?;
            normalize_numeric_epoch_ms(num)
        }
        Value::String(s) => parse_str_timestamp_ms(s),
        _ => None,
    }
}

fn normalize_numeric_epoch_ms(num: f64) -> Option<i64> {
    if !num.is_finite() || num <= 0.0 {
        return None;
    }
    let ms = if num > 1e12 { num } else { num * 1000.0 };
    if ms < 946_684_800_000.0 {
        // Reject pre-2000 bogus small numbers.
        return None;
    }
    Some(ms.round() as i64)
}

fn cn_datetime_re() -> Option<&'static Regex> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r"^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?(?:\s*(Z|[+-]\d{2}:?\d{2}))?$",
        )
        .ok()
    })
    .as_ref()
}

/// Parse a timestamp string into Unix milliseconds UTC.
#[must_use]
pub fn parse_str_timestamp_ms(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(num) = trimmed.parse::<f64>() {
        if num > 1_000_000_000.0 {
            return normalize_numeric_epoch_ms(num);
        }
    }
    if let Ok(dt) = OffsetDateTime::parse(trimmed, &Rfc3339) {
        return i64::try_from(dt.unix_timestamp_nanos() / 1_000_000).ok();
    }
    if let Ok(dt) = OffsetDateTime::parse(trimmed, &Rfc2822) {
        return i64::try_from(dt.unix_timestamp_nanos() / 1_000_000).ok();
    }
    if let Some(caps) = cn_datetime_re().and_then(|re| re.captures(trimmed)) {
        let year: i32 = caps.get(1)?.as_str().parse().ok()?;
        let month_u8: u8 = caps.get(2)?.as_str().parse().ok()?;
        let day: u8 = caps.get(3)?.as_str().parse().ok()?;
        let hour: u8 = caps
            .get(4)
            .and_then(|m| m.as_str().parse().ok())
            .unwrap_or(0);
        let minute: u8 = caps
            .get(5)
            .and_then(|m| m.as_str().parse().ok())
            .unwrap_or(0);
        let second: u8 = caps
            .get(6)
            .and_then(|m| m.as_str().parse().ok())
            .unwrap_or(0);
        let month = Month::try_from(month_u8).ok()?;
        let date = Date::from_calendar_date(year, month, day).ok()?;
        let time = Time::from_hms(hour, minute, second).ok()?;
        let offset = match caps.get(7).map(|m| m.as_str()) {
            Some("Z") => UtcOffset::UTC,
            Some(tz) => parse_tz_offset(tz).unwrap_or_else(cst_offset),
            None => cst_offset(),
        };
        let dt = PrimitiveDateTime::new(date, time).assume_offset(offset);
        return i64::try_from(dt.unix_timestamp_nanos() / 1_000_000).ok();
    }
    None
}

fn parse_tz_offset(tz: &str) -> Option<UtcOffset> {
    let clean = tz.replace(':', "");
    if clean.len() != 5 {
        return None;
    }
    let sign = match &clean[0..1] {
        "+" => 1_i8,
        "-" => -1_i8,
        _ => return None,
    };
    let hours: i8 = clean[1..3].parse().ok()?;
    let mins: i8 = clean[3..5].parse().ok()?;
    UtcOffset::from_hms(sign * hours, sign * mins, 0).ok()
}

/// Parse relative Chinese timestamps such as `5分钟前`, `2小时前`, `昨天`
/// (used by AIbase news listing), falling back to absolute dates.
#[must_use]
pub fn parse_cn_relative_or_date_ms(raw: &str, now_ms: i64) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    static REL_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let rel_re = REL_RE
        .get_or_init(|| Regex::new(r"(\d+)\s*(分钟|小时|天)前").ok())
        .as_ref();
    if let Some(caps) = rel_re.and_then(|re| re.captures(trimmed)) {
        let count: i64 = caps.get(1)?.as_str().parse().ok()?;
        let unit_ms = match caps.get(2)?.as_str() {
            "天" => 86_400_000_i64,
            "小时" => 3_600_000_i64,
            _ => 60_000_i64,
        };
        return Some(now_ms.saturating_sub(count.saturating_mul(unit_ms)));
    }
    static DATE_IN_TEXT_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let date_re = DATE_IN_TEXT_RE
        .get_or_init(|| {
            Regex::new(r"(\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[ T]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?)?)").ok()
        })
        .as_ref();
    if let Some(caps) = date_re.and_then(|re| re.captures(trimmed)) {
        if let Some(ms) = parse_str_timestamp_ms(caps.get(1)?.as_str()) {
            return Some(ms);
        }
    }
    if trimmed.contains("刚刚") || trimmed.contains("今天") {
        return Some(now_ms);
    }
    if trimmed.contains("昨天") {
        return Some(now_ms.saturating_sub(86_400_000));
    }
    if trimmed.contains("前天") {
        return Some(now_ms.saturating_sub(2 * 86_400_000));
    }
    parse_str_timestamp_ms(trimmed)
}

/// Fetch a public endpoint via `gn-net::RoutingClient`, verifying HTTP 2xx.
pub async fn fetch_ok(
    client: &RoutingClient,
    url: &str,
    limits: &FetchLimits,
    mode: RouteMode,
    options: &RequestOptions,
) -> Result<FetchedResponse, IngestError> {
    let outcome = client
        .fetch_with_options(url, limits, mode, options)
        .await?;
    let resp = outcome.value;
    if !(200..300).contains(&resp.status) {
        return Err(IngestError::HttpStatus(resp.status));
    }
    Ok(resp)
}

/// Fetch a public URL and parse its response body as JSON.
pub async fn fetch_json(
    client: &RoutingClient,
    url: &str,
    limits: &FetchLimits,
    mode: RouteMode,
    headers: Vec<(String, String)>,
) -> Result<(FetchedResponse, Value), IngestError> {
    let options = RequestOptions::get_with_headers(headers);
    let resp = fetch_ok(client, url, limits, mode, &options).await?;
    let text = decode_response_text(&resp.bytes, resp.content_type.as_deref());
    let val: Value = serde_json::from_str(text.trim())
        .map_err(|err| IngestError::Parse(format!("invalid json from {url}: {err}")))?;
    Ok((resp, val))
}

/// POST JSON to a public URL and parse its response body as JSON.
pub async fn post_json(
    client: &RoutingClient,
    url: &str,
    payload: &Value,
    limits: &FetchLimits,
    mode: RouteMode,
    headers: Vec<(String, String)>,
) -> Result<(FetchedResponse, Value), IngestError> {
    let body = serde_json::to_vec(payload)
        .map_err(|err| IngestError::Parse(format!("failed to serialize request body: {err}")))?;
    let options = RequestOptions::post_json(body, headers);
    let resp = fetch_ok(client, url, limits, mode, &options).await?;
    let text = decode_response_text(&resp.bytes, resp.content_type.as_deref());
    let val: Value = serde_json::from_str(text.trim())
        .map_err(|err| IngestError::Parse(format!("invalid json from {url}: {err}")))?;
    Ok((resp, val))
}

/// Fetch a public URL and decode its body as text.
pub async fn fetch_text(
    client: &RoutingClient,
    url: &str,
    limits: &FetchLimits,
    mode: RouteMode,
    headers: Vec<(String, String)>,
) -> Result<(FetchedResponse, String), IngestError> {
    let options = RequestOptions::get_with_headers(headers);
    let resp = fetch_ok(client, url, limits, mode, &options).await?;
    let text = decode_response_text(&resp.bytes, resp.content_type.as_deref());
    Ok((resp, text))
}

/// Parse RSS / Atom / JSON Feed XML bytes using `feed-rs`.
pub fn parse_rss_items(
    xml: &str,
    max_items: usize,
    default_author: Option<&str>,
) -> Result<Vec<RawFeedItem>, IngestError> {
    let trimmed = xml.trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return Err(IngestError::EmptyFeed("empty rss payload".to_string()));
    }
    let feed = feed_rs::parser::parse(trimmed.as_bytes())
        .map_err(|err| IngestError::Parse(format!("feed-rs parse failed: {err}")))?;

    let mut items = Vec::new();
    for entry in feed.entries.into_iter().take(max_items) {
        let title = entry
            .title
            .as_ref()
            .map(|t| decode_html_text(&t.content))
            .unwrap_or_default();
        let url = entry
            .links
            .iter()
            .find(|l| !l.href.trim().is_empty())
            .map(|l| l.href.trim().to_string())
            .or_else(|| {
                if entry.id.starts_with("http://") || entry.id.starts_with("https://") {
                    Some(entry.id.trim().to_string())
                } else {
                    None
                }
            })
            .unwrap_or_default();
        if title.is_empty() || url.is_empty() {
            continue;
        }

        let summary_raw = entry
            .summary
            .as_ref()
            .map(|s| s.content.as_str())
            .or_else(|| entry.content.as_ref().and_then(|c| c.body.as_deref()))
            .unwrap_or("");
        let excerpt_clean = decode_html_text(summary_raw);
        let excerpt = if excerpt_clean.is_empty() {
            title.clone()
        } else {
            truncate_chars(&excerpt_clean, 400)
        };

        let author_handle = entry
            .authors
            .first()
            .and_then(|a| a.name.as_deref())
            .map(decode_html_text)
            .filter(|s| !s.is_empty())
            .or_else(|| default_author.map(ToOwned::to_owned));

        let declared_published_ms = entry
            .published
            .map(|dt| dt.timestamp().as_millisecond());
        let declared_updated_ms = entry
            .updated
            .map(|dt| dt.timestamp().as_millisecond());
        let rank = items.len() + 1;

        let external_id = if entry.id.trim().is_empty() {
            Some(url.clone())
        } else {
            Some(entry.id.trim().to_string())
        };

        items.push(RawFeedItem {
            external_id,
            title: title.clone(),
            excerpt,
            url,
            author_handle,
            declared_published_ms,
            declared_updated_ms,
            source_rank: Some(rank as i64),
            heat_raw: None,
            engagement_score: normalize_rank_engagement(rank, None),
            raw_payload: serde_json::json!({
                "id": entry.id,
                "title": title,
            }),
        });
    }
    Ok(items)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cls_sign_matches_frozen_probe_fixture() {
        let params = vec![
            ("app", "CailianpressWeb".to_string()),
            ("category", String::new()),
            ("os", "web".to_string()),
            ("refresh_type", "1".to_string()),
            ("rn", "25".to_string()),
            ("sv", "8.4.6".to_string()),
        ];
        assert_eq!(
            build_cls_sign(&params),
            "9f0feef1de4b45119e6bb5a9a39222f2"
        );
    }

    #[test]
    fn html_decode_strips_tags_and_entities() {
        let raw = "<![CDATA[<p>Hello &amp; <b>世界</b>&#x20;—&nbsp;test</p><script>bad()</script>]]>";
        assert_eq!(decode_html_text(raw), "Hello & 世界 — test");
    }

    #[test]
    fn parses_timestamps_accurately() {
        assert_eq!(
            parse_str_timestamp_ms("2026-12-19 15:31:08"),
            parse_str_timestamp_ms("2026-12-19T15:31:08+08:00")
        );
        assert_eq!(
            parse_json_timestamp_ms(&serde_json::json!(1_765_000_000_i64)),
            Some(1_765_000_000_000)
        );
        assert_eq!(
            parse_json_timestamp_ms(&serde_json::json!(1_765_000_000_123_i64)),
            Some(1_765_000_000_123)
        );
        assert_eq!(parse_str_timestamp_ms("not-a-date"), None);
    }

    #[test]
    fn parses_relative_cn_dates() {
        let now = 1_765_000_000_000_i64;
        assert_eq!(
            parse_cn_relative_or_date_ms("10分钟前", now),
            Some(now - 600_000)
        );
        assert_eq!(
            parse_cn_relative_or_date_ms("2小时前", now),
            Some(now - 7_200_000)
        );
        assert_eq!(
            parse_cn_relative_or_date_ms("昨天", now),
            Some(now - 86_400_000)
        );
    }
}
