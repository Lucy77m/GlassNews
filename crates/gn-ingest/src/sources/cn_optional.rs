//! Optional CN native adapters (`default_enabled = false`) and CN pack adapter:
//! `gelonghui`, `eastmoney`, `chinanews`, `v2ex`, `geekpark`, `smzdm`, `zhihu_daily`.

use std::collections::HashSet;

use gn_net::{FetchLimits, FetchedResponse, RouteMode, RoutingClient};
use serde_json::Value;
use url::Url;

use crate::error::IngestError;
use crate::model::RawFeedItem;
use crate::sources::helpers::{
    decode_html_text, fetch_json, fetch_text, json_array, json_f64, json_str,
    normalize_rank_engagement, parse_json_timestamp_ms, parse_rss_items, truncate_chars,
};

pub const GELONGHUI_URL: &str =
    "https://www.gelonghui.com/api/live-channels/all/lives/v4?limit=25";
pub const EASTMONEY_URL: &str =
    "https://np-listapi.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&sortEnd=&pageSize=25&req_trace=1";
pub const CHINANEWS_IMPORT_URL: &str = "https://www.chinanews.com.cn/rss/importnews.xml";
pub const V2EX_HOT_URL: &str = "https://www.v2ex.com/api/topics/hot.json";
pub const V2EX_LATEST_URL: &str = "https://www.v2ex.com/api/topics/latest.json";
pub const GEEKPARK_URL: &str = "https://mainssl.geekpark.net/api/v2";
pub const SMZDM_URL: &str = "https://post.smzdm.com/rank/json_more/?unit=1&p=1";
pub const ZHIHU_DAILY_URL: &str = "https://daily.zhihu.com/api/4/news/latest";

pub fn parse_gelonghui(payload: &Value) -> Vec<RawFeedItem> {
    let base = Url::parse("https://www.gelonghui.com").ok();
    let list = json_array(&payload["result"]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let id = json_str(&row["id"]);
        let content = decode_html_text(&json_str(&row["content"]));
        let raw_title = decode_html_text(&json_str(&row["title"]));
        let title = if raw_title.is_empty() {
            truncate_chars(&content, 72)
        } else {
            raw_title
        };
        let route = json_str(&row["route"]);
        let url = if !route.is_empty() {
            base.as_ref()
                .and_then(|b| b.join(&route).ok())
                .map(|u| u.to_string())
                .unwrap_or_default()
        } else if !id.is_empty() {
            format!("https://www.gelonghui.com/live/{id}")
        } else {
            String::new()
        };
        if title.is_empty() || url.is_empty() {
            continue;
        }
        let rank = idx + 1;
        let excerpt = if content.is_empty() {
            title.clone()
        } else {
            truncate_chars(&content, 400)
        };
        let declared_published_ms = parse_json_timestamp_ms(&row["createTimestamp"])
            .or_else(|| parse_json_timestamp_ms(&row["updateTimestamp"]));
        items.push(RawFeedItem {
            external_id: (!id.is_empty()).then_some(id),
            title,
            excerpt,
            url,
            author_handle: None,
            declared_published_ms,
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: None,
            engagement_score: normalize_rank_engagement(rank, None),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_gelonghui(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(
        client,
        GELONGHUI_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://www.gelonghui.com/live".to_string())],
    )
    .await?;
    Ok((resp, parse_gelonghui(&val)))
}

pub fn parse_eastmoney(payload: &Value) -> Vec<RawFeedItem> {
    let list = json_array(&payload["data"]["fastNewsList"]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let code = json_str(&row["code"]);
        let summary = decode_html_text(&json_str(&row["summary"]));
        let raw_title = decode_html_text(&json_str(&row["title"]));
        let title = if raw_title.is_empty() {
            truncate_chars(&summary, 72)
        } else {
            raw_title
        };
        let mut url = json_str(&row["url"]);
        if url.is_empty() && !code.is_empty() {
            url = format!("https://finance.eastmoney.com/a/{code}.html");
        }
        if title.is_empty() || url.is_empty() {
            continue;
        }
        let rank = idx + 1;
        let excerpt = if summary.is_empty() {
            title.clone()
        } else {
            truncate_chars(&summary, 400)
        };
        items.push(RawFeedItem {
            external_id: (!code.is_empty()).then_some(code),
            title,
            excerpt,
            url,
            author_handle: None,
            declared_published_ms: parse_json_timestamp_ms(&row["showTime"]),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: None,
            engagement_score: normalize_rank_engagement(rank, None),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_eastmoney(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(
        client,
        EASTMONEY_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://kuaixun.eastmoney.com/".to_string())],
    )
    .await?;
    Ok((resp, parse_eastmoney(&val)))
}

pub async fn fetch_chinanews(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, xml) = fetch_text(
        client,
        CHINANEWS_IMPORT_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://www.chinanews.com.cn/".to_string())],
    )
    .await?;
    let items = parse_rss_items(&xml, 30, Some("中新网"))?;
    Ok((resp, items))
}

pub fn parse_v2ex(payload: &Value) -> Vec<RawFeedItem> {
    let list = json_array(payload);
    let mut items = Vec::new();
    for (idx, row) in list.iter().take(30).enumerate() {
        let id = json_str(&row["id"]);
        let title = decode_html_text(&json_str(&row["title"]));
        let mut url = json_str(&row["url"]);
        if url.is_empty() && !id.is_empty() {
            url = format!("https://www.v2ex.com/t/{id}");
        }
        if title.is_empty() || url.is_empty() {
            continue;
        }
        let replies = json_f64(&row["replies"]).unwrap_or(0.0);
        let node_title = decode_html_text(&json_str(&row["node"]["title"]));
        let content = decode_html_text(&json_str(&row["content"]));
        let heat_raw = if replies > 0.0 {
            Some(format!("{} 回复", replies.round() as i64))
        } else {
            None
        };
        let parts: Vec<&str> = [
            node_title.as_str(),
            heat_raw.as_deref().unwrap_or(""),
            content.as_str(),
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect();
        let excerpt = if parts.is_empty() {
            title.clone()
        } else {
            truncate_chars(&parts.join(" · "), 400)
        };
        let author = json_str(&row["member"]["username"]);
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: (!id.is_empty()).then_some(id),
            title,
            excerpt,
            url,
            author_handle: (!author.is_empty()).then_some(author),
            declared_published_ms: parse_json_timestamp_ms(&row["created"]),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw,
            engagement_score: normalize_rank_engagement(rank, (replies > 0.0).then_some(replies)),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_v2ex(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    if let Ok((resp, val)) = fetch_json(client, V2EX_HOT_URL, limits, mode, vec![]).await {
        let items = parse_v2ex(&val);
        if !items.is_empty() {
            return Ok((resp, items));
        }
    }
    let (resp, val) = fetch_json(client, V2EX_LATEST_URL, limits, mode, vec![]).await?;
    Ok((resp, parse_v2ex(&val)))
}

pub fn parse_geekpark(payload: &Value) -> Vec<RawFeedItem> {
    let list = json_array(&payload["homepage_posts"]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let post = &row["post"];
        let id = json_str(&post["id"]);
        let title = decode_html_text(&json_str(&post["title"]));
        if id.is_empty() || title.is_empty() {
            continue;
        }
        let url = format!("https://www.geekpark.net/news/{id}");
        let views = json_f64(&post["views"]).unwrap_or(0.0);
        let abstract_text = decode_html_text(&json_str(&post["abstract"]));
        let excerpt = if abstract_text.is_empty() {
            title.clone()
        } else {
            truncate_chars(&abstract_text, 400)
        };
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: Some(id),
            title,
            excerpt,
            url,
            author_handle: None,
            declared_published_ms: parse_json_timestamp_ms(&post["published_timestamp"])
                .or_else(|| parse_json_timestamp_ms(&post["created_at"])),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: (views > 0.0).then(|| format!("{} 阅读", views.round() as i64)),
            engagement_score: normalize_rank_engagement(rank, (views > 0.0).then_some(views)),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_geekpark(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(
        client,
        GEEKPARK_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://www.geekpark.net/".to_string())],
    )
    .await?;
    Ok((resp, parse_geekpark(&val)))
}

pub fn parse_smzdm(payload: &Value) -> Vec<RawFeedItem> {
    let list = json_array(&payload["data"]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().take(30).enumerate() {
        let title = decode_html_text(&json_str(&row["title"]));
        let mut url = json_str(&row["article_url"]);
        if url.is_empty() {
            url = json_str(&row["url"]);
        }
        if title.is_empty() || url.is_empty() {
            continue;
        }
        let content = decode_html_text(&json_str(&row["content"]));
        let nickname = decode_html_text(&json_str(&row["nickname"]));
        let collection = json_str(&row["collection_count"]);
        let parts: Vec<&str> = [nickname.as_str(), content.as_str()]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect();
        let excerpt = if parts.is_empty() {
            title.clone()
        } else {
            truncate_chars(&parts.join(" · "), 400)
        };
        let article_id = json_str(&row["article_id"]);
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: Some(if article_id.is_empty() {
                url.clone()
            } else {
                article_id
            }),
            title,
            excerpt,
            url,
            author_handle: (!nickname.is_empty()).then_some(nickname),
            declared_published_ms: parse_json_timestamp_ms(&row["publish_date_lt"])
                .or_else(|| parse_json_timestamp_ms(&row["publish_date"])),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: (!collection.is_empty()).then(|| format!("{collection} 收藏")),
            engagement_score: normalize_rank_engagement(rank, None),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_smzdm(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(
        client,
        SMZDM_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://post.smzdm.com/".to_string())],
    )
    .await?;
    Ok((resp, parse_smzdm(&val)))
}

pub fn parse_zhihu_daily(payload: &Value) -> Vec<RawFeedItem> {
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    let date = json_str(&payload["date"]);
    for entry in json_array(&payload["top_stories"])
        .iter()
        .chain(json_array(&payload["stories"]).iter())
    {
        let id = json_str(&entry["id"]);
        let title = decode_html_text(&json_str(&entry["title"]));
        if id.is_empty() || title.is_empty() {
            continue;
        }
        let url = format!("https://daily.zhihu.com/story/{id}");
        if !seen.insert(url.clone()) {
            continue;
        }
        let rank = items.len() + 1;
        let hint = decode_html_text(&json_str(&entry["hint"]));
        let excerpt = truncate_chars(if hint.is_empty() { &title } else { &hint }, 400);
        items.push(RawFeedItem {
            external_id: Some(id.clone()),
            title,
            excerpt,
            url,
            author_handle: None,
            // ObservationOnly: zhihu_daily carries no per-story publish timestamp.
            declared_published_ms: None,
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: None,
            engagement_score: normalize_rank_engagement(rank, None),
            raw_payload: serde_json::json!({
                "id": id,
                "hint": hint,
                "gaPrefix": json_str(&entry["ga_prefix"]),
                "date": date,
            }),
        });
    }
    items
}

pub async fn fetch_zhihu_daily(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(client, ZHIHU_DAILY_URL, limits, mode, vec![]).await?;
    Ok((resp, parse_zhihu_daily(&val)))
}
