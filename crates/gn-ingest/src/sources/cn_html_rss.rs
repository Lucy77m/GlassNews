//! HTML and RSS/Atom (`feed-rs`) `source-declared` CN adapters:
//! `aibase`, `ithome`, `qbitai`, `chinanews-sport`, `ifanr`, `infoq-cn`,
//! `yystv`, `gcores`.

use std::collections::HashSet;
use std::sync::OnceLock;

use dom_smoothie::dom_query::Document;
use gn_net::{FetchLimits, FetchedResponse, RouteMode, RoutingClient};
use regex::Regex;
use url::Url;

use crate::error::IngestError;
use crate::model::RawFeedItem;
use crate::sources::helpers::{
    decode_html_text, fetch_text, normalize_rank_engagement, now_unix_ms,
    parse_cn_relative_or_date_ms, parse_rss_items, truncate_chars,
};

pub const AIBASE_URL: &str = "https://www.aibase.com/zh/news";
pub const ITHOME_URL: &str = "https://www.ithome.com/rss/";
pub const QBITAI_URL: &str = "https://www.qbitai.com/feed";
pub const CHINANEWS_SPORT_URL: &str = "https://www.chinanews.com.cn/rss/sports.xml";
pub const IFANR_URL: &str = "https://www.ifanr.com/feed";
pub const INFOQ_CN_URL: &str = "https://www.infoq.cn/feed";
pub const YYSTV_URL: &str = "https://www.yystv.cn/rss/feed";
pub const GCORES_URL: &str = "https://www.gcores.com/rss";

fn clean_aibase_title(raw: &str) -> String {
    static PREFIX_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let decoded = decode_html_text(raw);
    match PREFIX_RE
        .get_or_init(|| {
            Regex::new(r"(?i)^(?:刚刚|\d+\s*(?:分钟|小时|天)前|今天|昨天|前天)?\s*[·.]?\s*AIbase\s*").ok()
        })
        .as_ref()
    {
        Some(re) => re.replace(&decoded, "").trim().to_string(),
        None => decoded.trim().to_string(),
    }
}

pub fn parse_aibase_html(html: &str, now_ms: i64) -> Vec<RawFeedItem> {
    static NEWS_ID_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let Some(id_re) = NEWS_ID_RE
        .get_or_init(|| Regex::new(r"/news/(\d+)").ok())
        .as_ref()
    else {
        return Vec::new();
    };
    let Ok(base) = Url::parse("https://www.aibase.com") else {
        return Vec::new();
    };
    let doc = Document::from(html);
    let mut seen = HashSet::new();
    let mut items = Vec::new();

    for anchor in doc.select(r#"a[href*="/news/"]"#).iter() {
        let Some(href) = anchor.attr("href") else {
            continue;
        };
        if !id_re.is_match(href.trim()) {
            continue;
        }
        let Ok(resolved) = base.join(href.trim()) else {
            continue;
        };
        let resolved_str = resolved.to_string();
        if !seen.insert(resolved_str.clone()) {
            continue;
        }

        let heading = anchor.select(r#"h1, h2, h3, h4, .title, [class*="title"]"#);
        let raw_title = if heading.exists() {
            heading.text().to_string()
        } else {
            anchor.text().to_string()
        };
        let title = clean_aibase_title(&raw_title);
        if title.chars().count() < 6 {
            continue;
        }

        let desc_sel = anchor.select(r#"p, .desc, [class*="desc"], [class*="summary"]"#);
        let desc = if desc_sel.exists() {
            decode_html_text(&desc_sel.text())
        } else {
            String::new()
        };
        let excerpt = if !desc.is_empty() && desc != title {
            truncate_chars(&desc, 400)
        } else {
            title.clone()
        };

        let time_sel = anchor.select(r#"time, [class*="time"], [class*="date"]"#);
        let time_text = if time_sel.exists() {
            time_sel
                .attr("datetime")
                .map(|s| s.to_string())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| time_sel.text().to_string())
        } else {
            anchor.text().to_string()
        };
        let declared_published_ms = parse_cn_relative_or_date_ms(&time_text, now_ms);

        let external_id = id_re
            .captures(&resolved_str)
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| resolved_str.clone());
        let rank = items.len() + 1;
        items.push(RawFeedItem {
            external_id: Some(external_id),
            title: title.clone(),
            excerpt,
            url: resolved_str,
            author_handle: None,
            declared_published_ms,
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: None,
            engagement_score: normalize_rank_engagement(rank, None),
            raw_payload: serde_json::json!({ "title": title }),
        });
        if items.len() >= 25 {
            break;
        }
    }
    items
}

pub async fn fetch_aibase(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, html) = fetch_text(
        client,
        AIBASE_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://www.aibase.com/zh".to_string())],
    )
    .await?;
    let items = parse_aibase_html(&html, now_unix_ms());
    Ok((resp, items))
}

/// Generic RSS/Atom adapter helper using `feed-rs`.
pub async fn fetch_rss_source(
    client: &RoutingClient,
    url: &str,
    referer: Option<&str>,
    max_items: usize,
    default_author: Option<&str>,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let mut headers = vec![(
        "Accept".to_string(),
        "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8"
            .to_string(),
    )];
    if let Some(r) = referer {
        headers.push(("Referer".to_string(), r.to_string()));
    }
    let (resp, xml) = fetch_text(client, url, limits, mode, headers).await?;
    let items = parse_rss_items(&xml, max_items, default_author)?;
    Ok((resp, items))
}
