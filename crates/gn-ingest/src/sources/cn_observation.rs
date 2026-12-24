//! The 5 `observation-only` CN ranking/board adapters (`weibo`, `baidu`,
//! `toutiao`, `douyin`, `hupu`).
//!
//! These boards never prove a publication time: every emitted item leaves
//! `declared_published_ms = None`, and [`SourceMetadata::time_policy`] is
//! locked to `TimePolicy::ObservationOnly` so `TrustedTimestamp::resolve`
//! guarantees `published_at_ms IS NULL` in SQLite.

use std::collections::HashSet;
use std::sync::OnceLock;

use dom_smoothie::dom_query::Document;
use gn_net::{FetchLimits, FetchedResponse, RouteMode, RoutingClient};
use regex::Regex;
use serde_json::Value;
use url::Url;

use crate::error::IngestError;
use crate::model::RawFeedItem;
use crate::sources::helpers::{
    decode_html_text, encode_uri_component, fetch_json, fetch_text, json_array, json_f64, json_str,
    normalize_rank_engagement,
};

pub const WEIBO_URL: &str = "https://weibo.com/ajax/side/hotSearch";
pub const BAIDU_HTML_URL: &str = "https://top.baidu.com/board?tab=realtime";
pub const BAIDU_WISE_URL: &str = "https://top.baidu.com/api/board?platform=wise&tab=realtime";
pub const TOUTIAO_URL: &str = "https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc";
pub const DOUYIN_IES_URL: &str = "https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/";
pub const DOUYIN_SNSSDK_URL: &str = "https://aweme.snssdk.com/aweme/v1/hot/search/list/";
pub const HUPU_URL: &str = "https://bbs.hupu.com/all-gambia";

pub fn parse_weibo_json(payload: &Value) -> Vec<RawFeedItem> {
    let list = payload
        .get("data")
        .and_then(|d| d.get("realtime"))
        .map(json_array)
        .unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let is_ad = row
            .get("is_ad")
            .is_some_and(|v| v == &Value::Bool(true) || v.as_i64() == Some(1));
        if is_ad {
            continue;
        }
        let word = decode_html_text(&{
            let w = row.get("word").map(json_str).unwrap_or_default();
            if w.is_empty() {
                row.get("note").map(json_str).unwrap_or_default()
            } else {
                w
            }
        });
        if word.is_empty() {
            continue;
        }
        let num = row.get("num").and_then(json_f64).unwrap_or(0.0);
        let category = decode_html_text(&row.get("category").map(json_str).unwrap_or_default());
        let label_name = decode_html_text(&row.get("label_name").map(json_str).unwrap_or_default());
        let heat_raw = (num > 0.0).then(|| format!("热度 {}", num.round() as i64));
        let mut parts = Vec::new();
        if !category.is_empty() {
            parts.push(category);
        }
        if !label_name.is_empty() {
            parts.push(label_name);
        }
        if let Some(ref h) = heat_raw {
            parts.push(h.clone());
        }
        let excerpt = if parts.is_empty() {
            "微博实时热搜词".to_string()
        } else {
            parts.join(" · ")
        };
        let rank = idx + 1;
        let query = encode_uri_component(&format!("#{word}#"));
        let external_id = row
            .get("mid")
            .map(json_str)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| word.clone());

        items.push(RawFeedItem {
            external_id: Some(external_id),
            title: word,
            excerpt,
            url: format!("https://s.weibo.com/weibo?q={query}"),
            author_handle: None,
            declared_published_ms: None,
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw,
            engagement_score: normalize_rank_engagement(rank, (num > 0.0).then_some(num)),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_weibo(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(
        client,
        WEIBO_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://weibo.com/".to_string())],
    )
    .await?;
    Ok((resp, parse_weibo_json(&val)))
}

pub fn parse_baidu_cards(cards: &[Value]) -> Vec<RawFeedItem> {
    let content = cards
        .first()
        .and_then(|c| c.get("content"))
        .map(json_array)
        .unwrap_or(&[]);
    let nested = content
        .first()
        .and_then(|first| first.get("content"))
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(content);

    let mut items = Vec::new();
    for (idx, row) in nested.iter().enumerate() {
        let word = decode_html_text(&{
            let w = row.get("word").map(json_str).unwrap_or_default();
            if w.is_empty() {
                row.get("query").map(json_str).unwrap_or_default()
            } else {
                w
            }
        });
        if word.is_empty() {
            continue;
        }
        let url = row
            .get("url")
            .map(json_str)
            .filter(|s| !s.is_empty())
            .or_else(|| row.get("rawUrl").map(json_str).filter(|s| !s.is_empty()))
            .unwrap_or_else(|| format!("https://www.baidu.com/s?wd={}", encode_uri_component(&word)));
        let desc = decode_html_text(&row.get("desc").map(json_str).unwrap_or_default());
        let hot_score = row.get("hotScore").and_then(json_f64).unwrap_or(0.0);
        let heat_raw = (hot_score > 0.0).then(|| format!("热搜指数 {}", hot_score.round() as i64));
        let excerpt = if !desc.is_empty() {
            desc
        } else if let Some(ref h) = heat_raw {
            h.clone()
        } else {
            "百度实时热搜".to_string()
        };
        let rank = idx + 1;

        items.push(RawFeedItem {
            external_id: Some(word.clone()),
            title: word,
            excerpt,
            url,
            author_handle: None,
            declared_published_ms: None,
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw,
            engagement_score: normalize_rank_engagement(rank, (hot_score > 0.0).then_some(hot_score)),
            raw_payload: row.clone(),
        });
    }
    items
}

pub fn parse_baidu_html(html: &str) -> Option<Vec<RawFeedItem>> {
    static S_DATA_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let re = S_DATA_RE
        .get_or_init(|| Regex::new(r"(?s)<!--s-data:(.*?)-->").ok())
        .as_ref()?;
    let cap = re.captures(html)?;
    let raw_json = cap.get(1)?.as_str();
    let parsed: Value = serde_json::from_str(raw_json).ok()?;
    let cards = parsed
        .get("data")
        .and_then(|d| d.get("cards"))
        .map(json_array)
        .unwrap_or(&[]);
    let items = parse_baidu_cards(cards);
    (!items.is_empty()).then_some(items)
}

pub async fn fetch_baidu(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    if let Ok((resp, html)) = fetch_text(client, BAIDU_HTML_URL, limits, mode, Vec::new()).await {
        if let Some(items) = parse_baidu_html(&html) {
            return Ok((resp, items));
        }
    }
    let (resp, val) = fetch_json(
        client,
        BAIDU_WISE_URL,
        limits,
        mode,
        vec![("Referer".to_string(), BAIDU_HTML_URL.to_string())],
    )
    .await?;
    let cards = val
        .get("data")
        .and_then(|d| d.get("cards"))
        .map(json_array)
        .unwrap_or(&[]);
    Ok((resp, parse_baidu_cards(cards)))
}

pub fn parse_toutiao_json(payload: &Value) -> Vec<RawFeedItem> {
    let list = payload.get("data").map(json_array).unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let title = decode_html_text(&row.get("Title").map(json_str).unwrap_or_default());
        let url = row.get("Url").map(json_str).unwrap_or_default();
        if title.is_empty() || url.is_empty() {
            continue;
        }
        let hot_value = row.get("HotValue").and_then(json_f64).unwrap_or(0.0);
        let label_desc = decode_html_text(&row.get("LabelDesc").map(json_str).unwrap_or_default());
        let heat_raw = (hot_value > 0.0).then(|| format!("热度 {}", hot_value.round() as i64));
        let mut parts = Vec::new();
        if !label_desc.is_empty() {
            parts.push(label_desc);
        }
        if let Some(ref h) = heat_raw {
            parts.push(h.clone());
        }
        let excerpt = if parts.is_empty() {
            "今日头条热榜".to_string()
        } else {
            parts.join(" · ")
        };
        let rank = idx + 1;
        let external_id = row
            .get("ClusterId")
            .map(json_str)
            .filter(|s| !s.is_empty());

        items.push(RawFeedItem {
            external_id,
            title,
            excerpt,
            url,
            author_handle: None,
            declared_published_ms: None,
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw,
            engagement_score: normalize_rank_engagement(rank, (hot_value > 0.0).then_some(hot_value)),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_toutiao(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(
        client,
        TOUTIAO_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://www.toutiao.com/".to_string())],
    )
    .await?;
    Ok((resp, parse_toutiao_json(&val)))
}

pub fn parse_douyin_word_list(list: &[Value]) -> Vec<RawFeedItem> {
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let word = decode_html_text(&row.get("word").map(json_str).unwrap_or_default());
        if word.is_empty() {
            continue;
        }
        let sentence_id = row.get("sentence_id").map(json_str).unwrap_or_default();
        let hot_value = row.get("hot_value").and_then(json_f64).unwrap_or(0.0);
        let heat_raw = (hot_value > 0.0).then(|| format!("热度 {}", hot_value.round() as i64));
        let url = if !sentence_id.is_empty() {
            format!(
                "https://www.douyin.com/hot/{}",
                encode_uri_component(&sentence_id)
            )
        } else {
            format!(
                "https://www.douyin.com/search/{}",
                encode_uri_component(&word)
            )
        };
        let excerpt = match &heat_raw {
            Some(h) => format!("抖音热点 · {h}"),
            None => "抖音实时热点".to_string(),
        };
        let rank = idx + 1;
        let external_id = if sentence_id.is_empty() {
            word.clone()
        } else {
            sentence_id
        };

        items.push(RawFeedItem {
            external_id: Some(external_id),
            title: word,
            excerpt,
            url,
            author_handle: None,
            declared_published_ms: None,
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw,
            engagement_score: normalize_rank_engagement(rank, (hot_value > 0.0).then_some(hot_value)),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_douyin(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    if let Ok((resp, val)) = fetch_json(
        client,
        DOUYIN_IES_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://www.douyin.com/hot".to_string())],
    )
    .await
    {
        let items = parse_douyin_word_list(val.get("word_list").map(json_array).unwrap_or(&[]));
        if !items.is_empty() {
            return Ok((resp, items));
        }
    }
    let (resp, fallback) = fetch_json(client, DOUYIN_SNSSDK_URL, limits, mode, Vec::new()).await?;
    let list = fallback
        .get("data")
        .and_then(|d| d.get("word_list"))
        .map(json_array)
        .unwrap_or(&[]);
    Ok((resp, parse_douyin_word_list(list)))
}

pub fn parse_hupu_html(html: &str) -> Vec<RawFeedItem> {
    static THREAD_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let Some(thread_re) = THREAD_RE
        .get_or_init(|| Regex::new(r"(?i)bbs\.hupu\.com/(\d+)\.html$").ok())
        .as_ref()
    else {
        return Vec::new();
    };
    let Ok(base) = Url::parse("https://bbs.hupu.com") else {
        return Vec::new();
    };
    let doc = Document::from(html);
    let mut seen = HashSet::new();
    let mut items = Vec::new();

    for anchor in doc.select(r#"a[href*=".html"]"#).iter() {
        let Some(href) = anchor.attr("href") else {
            continue;
        };
        let Ok(resolved) = base.join(href.trim()) else {
            continue;
        };
        let resolved_str = resolved.to_string();
        let Some(caps) = thread_re.captures(&resolved_str) else {
            continue;
        };
        if !seen.insert(resolved_str.clone()) {
            continue;
        }
        let title = decode_html_text(&anchor.text());
        if title.chars().count() < 4 {
            continue;
        }
        let id = caps
            .get(1)
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| resolved_str.clone());
        let rank = items.len() + 1;
        items.push(RawFeedItem {
            external_id: Some(id),
            title: title.clone(),
            excerpt: format!("虎扑步行街 · {title}"),
            url: resolved_str,
            author_handle: None,
            declared_published_ms: None,
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: None,
            engagement_score: normalize_rank_engagement(rank, None),
            raw_payload: serde_json::json!({ "title": title }),
        });
        if items.len() >= 30 {
            break;
        }
    }
    items
}

pub async fn fetch_hupu(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, html) = fetch_text(
        client,
        HUPU_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://bbs.hupu.com/".to_string())],
    )
    .await?;
    Ok((resp, parse_hupu_html(&html)))
}
