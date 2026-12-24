//! Native JSON / script-embedded JSON `source-declared` CN adapters:
//! `dongqiudi`, `cls`, `thepaper`, `zhihu`, `bilibili`, `sspai`, `juejin`,
//! `wallstreetcn`, `qqnews`, `netease`, `kr36`, `jin10`, `ifeng`, `tieba`.

use std::sync::OnceLock;

use gn_net::{FetchLimits, FetchedResponse, RouteMode, RoutingClient};
use regex::Regex;
use serde_json::Value;

use crate::error::IngestError;
use crate::model::RawFeedItem;
use crate::sources::helpers::{
    build_cls_sign, decode_html_text, encode_uri_component, fetch_json, fetch_text, json_array,
    json_f64, json_str, normalize_rank_engagement, now_unix_ms, parse_json_timestamp_ms,
    parse_rss_items, parse_str_timestamp_ms, post_json, truncate_chars,
};

pub const DONGQIUDI_URL: &str = "https://api.dongqiudi.com/app/tabs/android/1.json";
pub const THEPAPER_URL: &str = "https://cache.thepaper.cn/contentapi/wwwIndex/rightSidebar";
pub const ZHIHU_URL: &str = "https://api.zhihu.com/topstory/hot-list?limit=30";
pub const BILIBILI_POPULAR_URL: &str =
    "https://api.bilibili.com/x/web-interface/popular?ps=25&pn=1";
pub const BILIBILI_HOTWORD_URL: &str = "https://s.search.bilibili.com/main/hotword?limit=30";
pub const SSPAI_API_URL: &str = "https://sspai.com/api/v1/article/tag/page/get?limit=20&offset=0&tag=%E7%83%AD%E9%97%A8%E6%96%87%E7%AB%A0&released=false";
pub const SSPAI_RSS_URL: &str = "https://sspai.com/feed";
pub const JUEJIN_URL: &str =
    "https://api.juejin.cn/content_api/v1/content/article_rank?category_id=1&type=hot";
pub const WALLSTREETCN_URL: &str =
    "https://api-one-wscn.awtmt.com/apiv1/content/lives?channel=global-channel&limit=25";
pub const QQNEWS_URL: &str =
    "https://r.inews.qq.com/gw/event/pc_hot_ranking_list?ids_hash=&offset=0&page_size=30";
pub const NETEASE_URL: &str = "https://m.163.com/fe/api/hot/news/flow";
pub const KR36_URL: &str = "https://gateway.36kr.com/api/mis/nav/newsflash/flow";
pub const JIN10_URL: &str = "https://www.jin10.com/flash_newest.js";
pub const IFENG_URL: &str = "https://www.ifeng.com/";
pub const TIEBA_URL: &str = "https://tieba.baidu.com/hottopic/browse/topicList";

/// Build the signed CLS telegraph roll URL.
#[must_use]
pub fn build_cls_roll_url(limit: usize) -> String {
    let params = vec![
        ("app", "CailianpressWeb".to_string()),
        ("category", String::new()),
        ("os", "web".to_string()),
        ("refresh_type", "1".to_string()),
        ("rn", limit.to_string()),
        ("sv", "8.4.6".to_string()),
    ];
    let sign = build_cls_sign(&params);
    format!(
        "https://www.cls.cn/v1/roll/get_roll_list?app=CailianpressWeb&category=&os=web&refresh_type=1&rn={limit}&sv=8.4.6&sign={sign}"
    )
}

pub fn parse_dongqiudi_json(payload: &Value) -> Vec<RawFeedItem> {
    let list = payload.get("articles").map(json_array).unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let title = decode_html_text(&row.get("title").map(json_str).unwrap_or_default());
        let share = row.get("share").map(json_str).unwrap_or_default();
        if title.is_empty() || !share.starts_with("https://") {
            continue;
        }
        let desc = decode_html_text(&row.get("description").map(json_str).unwrap_or_default());
        let pub_raw = row.get("published_at").map(json_str).unwrap_or_default();
        let pub_ms = if pub_raw.is_empty() {
            None
        } else {
            let normalized = if pub_raw.contains('T') || pub_raw.contains('+') {
                pub_raw
            } else {
                format!("{}+08:00", pub_raw.replace(' ', "T"))
            };
            parse_str_timestamp_ms(&normalized)
        };
        let rank = idx + 1;
        let external_id = row.get("id").map(json_str).filter(|s| !s.is_empty());
        items.push(RawFeedItem {
            external_id,
            title: title.clone(),
            excerpt: if desc.is_empty() { title } else { desc },
            url: share,
            author_handle: None,
            declared_published_ms: pub_ms,
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: None,
            engagement_score: normalize_rank_engagement(rank, None),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_dongqiudi(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(client, DONGQIUDI_URL, limits, mode, Vec::new()).await?;
    Ok((resp, parse_dongqiudi_json(&val)))
}

pub fn parse_cls_json(payload: &Value) -> Vec<RawFeedItem> {
    let rows = payload
        .get("data")
        .and_then(|d| d.get("roll_data"))
        .map(json_array)
        .unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in rows.iter().enumerate() {
        let id = row.get("id").map(json_str).unwrap_or_default();
        let brief = decode_html_text(&{
            let b = row.get("brief").map(json_str).unwrap_or_default();
            if b.is_empty() {
                row.get("content").map(json_str).unwrap_or_default()
            } else {
                b
            }
        });
        let raw_title = decode_html_text(&row.get("title").map(json_str).unwrap_or_default());
        let title = if raw_title.is_empty() {
            truncate_chars(&brief, 72)
        } else {
            raw_title
        };
        let url = row
            .get("shareurl")
            .map(json_str)
            .filter(|s| !s.is_empty())
            .or_else(|| (!id.is_empty()).then(|| format!("https://www.cls.cn/detail/{id}")))
            .unwrap_or_default();
        if title.is_empty() || url.is_empty() {
            continue;
        }
        let reading_num = row.get("reading_num").and_then(json_f64).unwrap_or(0.0);
        let heat_raw = (reading_num > 0.0).then(|| format!("{} 阅读", reading_num.round() as i64));
        let excerpt = if brief.is_empty() {
            title.clone()
        } else {
            truncate_chars(&brief, 400)
        };
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: (!id.is_empty()).then_some(id),
            title,
            excerpt,
            url,
            author_handle: None,
            declared_published_ms: row.get("ctime").and_then(parse_json_timestamp_ms),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw,
            engagement_score: normalize_rank_engagement(
                rank,
                (reading_num > 0.0).then_some(reading_num),
            ),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_cls(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let url = build_cls_roll_url(25);
    let (resp, val) = fetch_json(
        client,
        &url,
        limits,
        mode,
        vec![("Referer".to_string(), "https://www.cls.cn/telegraph".to_string())],
    )
    .await?;
    Ok((resp, parse_cls_json(&val)))
}

pub fn parse_thepaper_json(payload: &Value) -> Vec<RawFeedItem> {
    let list = payload
        .get("data")
        .and_then(|d| d.get("hotNews"))
        .map(json_array)
        .unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let cont_id = row.get("contId").map(json_str).unwrap_or_default();
        let title = decode_html_text(&row.get("name").map(json_str).unwrap_or_default());
        if title.is_empty() || cont_id.is_empty() {
            continue;
        }
        let url = format!("https://www.thepaper.cn/newsDetail_forward_{cont_id}");
        let praise = row.get("praiseTimes").and_then(json_f64).unwrap_or(0.0);
        let section = decode_html_text(
            &row.get("nodeInfo")
                .and_then(|n| n.get("name"))
                .map(json_str)
                .unwrap_or_default(),
        );
        let heat_raw = (praise > 0.0).then(|| format!("{} 赞", praise.round() as i64));
        let mut parts = Vec::new();
        if !section.is_empty() {
            parts.push(section);
        }
        if let Some(ref h) = heat_raw {
            parts.push(h.clone());
        }
        let excerpt = if parts.is_empty() {
            "澎湃新闻热榜".to_string()
        } else {
            parts.join(" · ")
        };
        let pub_ms = row
            .get("pubTimeLong")
            .and_then(parse_json_timestamp_ms)
            .or_else(|| row.get("pubTime").and_then(parse_json_timestamp_ms));
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: Some(cont_id),
            title,
            excerpt,
            url,
            author_handle: None,
            declared_published_ms: pub_ms,
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw,
            engagement_score: normalize_rank_engagement(rank, (praise > 0.0).then_some(praise)),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_thepaper(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(
        client,
        THEPAPER_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://www.thepaper.cn/".to_string())],
    )
    .await?;
    Ok((resp, parse_thepaper_json(&val)))
}

pub fn parse_zhihu_json(payload: &Value) -> Vec<RawFeedItem> {
    let list = payload.get("data").map(json_array).unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let target = row.get("target").unwrap_or(&Value::Null);
        let id = target.get("id").map(json_str).unwrap_or_default();
        let title = decode_html_text(&{
            let t = target.get("title").map(json_str).unwrap_or_default();
            if t.is_empty() {
                target
                    .get("title_area")
                    .and_then(|a| a.get("text"))
                    .map(json_str)
                    .unwrap_or_default()
            } else {
                t
            }
        });
        let raw_url = target
            .get("link")
            .and_then(|l| l.get("url"))
            .map(json_str)
            .filter(|s| !s.is_empty())
            .or_else(|| target.get("url").map(json_str).filter(|s| !s.is_empty()));
        let url = match raw_url {
            Some(u) => u.replace("api.zhihu.com/questions", "www.zhihu.com/question"),
            None if !id.is_empty() => format!("https://www.zhihu.com/question/{id}"),
            None => String::new(),
        };
        if title.is_empty() || url.is_empty() {
            continue;
        }
        let heat_raw = decode_html_text(&{
            let m = target
                .get("metrics_area")
                .and_then(|a| a.get("text"))
                .map(json_str)
                .unwrap_or_default();
            if m.is_empty() {
                row.get("detail_text").map(json_str).unwrap_or_default()
            } else {
                m
            }
        });
        let excerpt_raw = decode_html_text(&{
            let e = target
                .get("excerpt_area")
                .and_then(|a| a.get("text"))
                .map(json_str)
                .unwrap_or_default();
            if e.is_empty() {
                target.get("excerpt").map(json_str).unwrap_or_default()
            } else {
                e
            }
        });
        let mut parts = Vec::new();
        if !heat_raw.is_empty() {
            parts.push(heat_raw.clone());
        }
        if !excerpt_raw.is_empty() {
            parts.push(excerpt_raw);
        }
        let excerpt = if parts.is_empty() {
            title.clone()
        } else {
            truncate_chars(&parts.join(" · "), 400)
        };
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: (!id.is_empty()).then_some(id),
            title,
            excerpt,
            url,
            author_handle: None,
            declared_published_ms: target.get("created").and_then(parse_json_timestamp_ms),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: (!heat_raw.is_empty()).then_some(heat_raw),
            engagement_score: normalize_rank_engagement(rank, None),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_zhihu(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(client, ZHIHU_URL, limits, mode, Vec::new()).await?;
    Ok((resp, parse_zhihu_json(&val)))
}

pub fn parse_bilibili_popular(payload: &Value) -> Vec<RawFeedItem> {
    let list = payload
        .get("data")
        .and_then(|d| d.get("list"))
        .map(json_array)
        .unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let bvid = row.get("bvid").map(json_str).unwrap_or_default();
        let title = decode_html_text(&row.get("title").map(json_str).unwrap_or_default());
        let url = row
            .get("short_link_v2")
            .map(json_str)
            .filter(|s| !s.is_empty())
            .or_else(|| (!bvid.is_empty()).then(|| format!("https://www.bilibili.com/video/{bvid}")))
            .unwrap_or_default();
        if title.is_empty() || url.is_empty() {
            continue;
        }
        let view = row
            .get("stat")
            .and_then(|s| s.get("view"))
            .and_then(json_f64)
            .unwrap_or(0.0);
        let author = decode_html_text(
            &row.get("owner")
                .and_then(|o| o.get("name"))
                .map(json_str)
                .unwrap_or_default(),
        );
        let desc = decode_html_text(&row.get("desc").map(json_str).unwrap_or_default());
        let heat_raw = (view > 0.0).then(|| format!("{} 万播放", (view / 10_000.0).round() as i64));
        let mut parts = Vec::new();
        if !author.is_empty() {
            parts.push(format!("UP主: {author}"));
        }
        if let Some(ref h) = heat_raw {
            parts.push(h.clone());
        }
        if !desc.is_empty() {
            parts.push(desc);
        }
        let excerpt = if parts.is_empty() {
            title.clone()
        } else {
            truncate_chars(&parts.join(" · "), 400)
        };
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: (!bvid.is_empty()).then_some(bvid),
            title,
            excerpt,
            url,
            author_handle: (!author.is_empty()).then_some(author),
            declared_published_ms: row.get("pubdate").and_then(parse_json_timestamp_ms),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw,
            engagement_score: normalize_rank_engagement(rank, (view > 0.0).then_some(view)),
            raw_payload: row.clone(),
        });
    }
    items
}

pub fn parse_bilibili_hotword(payload: &Value) -> Vec<RawFeedItem> {
    let list = payload.get("list").map(json_array).unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let keyword = decode_html_text(&row.get("keyword").map(json_str).unwrap_or_default());
        let show_name = decode_html_text(&row.get("show_name").map(json_str).unwrap_or_default());
        let title = if show_name.is_empty() {
            keyword.clone()
        } else {
            show_name
        };
        if title.is_empty() {
            continue;
        }
        let heat = row.get("heat_score").and_then(json_f64).unwrap_or(0.0);
        let q = if keyword.is_empty() {
            title.as_str()
        } else {
            keyword.as_str()
        };
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: (!keyword.is_empty()).then_some(keyword.clone()),
            title: title.clone(),
            excerpt: if heat > 0.0 {
                format!("B站热搜 · 热度 {}", heat.round() as i64)
            } else {
                "B站热搜榜".to_string()
            },
            url: format!(
                "https://search.bilibili.com/all?keyword={}",
                encode_uri_component(q)
            ),
            author_handle: None,
            declared_published_ms: None,
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: (heat > 0.0).then(|| (heat.round() as i64).to_string()),
            engagement_score: normalize_rank_engagement(rank, (heat > 0.0).then_some(heat)),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_bilibili(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let headers = vec![("Referer".to_string(), "https://www.bilibili.com/".to_string())];
    if let Ok((resp, val)) =
        fetch_json(client, BILIBILI_POPULAR_URL, limits, mode, headers.clone()).await
    {
        let items = parse_bilibili_popular(&val);
        if !items.is_empty() {
            return Ok((resp, items));
        }
    }
    let (resp, val) = fetch_json(client, BILIBILI_HOTWORD_URL, limits, mode, headers).await?;
    Ok((resp, parse_bilibili_hotword(&val)))
}

pub fn parse_sspai_json(payload: &Value) -> Vec<RawFeedItem> {
    let list = payload.get("data").map(json_array).unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let id = row.get("id").map(json_str).unwrap_or_default();
        let title = decode_html_text(&row.get("title").map(json_str).unwrap_or_default());
        if title.is_empty() || id.is_empty() {
            continue;
        }
        let author = decode_html_text(
            &row.get("author")
                .and_then(|a| a.get("nickname"))
                .map(json_str)
                .unwrap_or_default(),
        );
        let summary = decode_html_text(&row.get("summary").map(json_str).unwrap_or_default());
        let likes = row.get("like_count").and_then(json_f64).unwrap_or(0.0);
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: Some(id.clone()),
            title: title.clone(),
            excerpt: if summary.is_empty() {
                title
            } else {
                truncate_chars(&summary, 400)
            },
            url: format!("https://sspai.com/post/{id}"),
            author_handle: (!author.is_empty()).then_some(author),
            declared_published_ms: row.get("released_time").and_then(parse_json_timestamp_ms),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: (likes > 0.0).then(|| format!("{} 充电", likes.round() as i64)),
            engagement_score: normalize_rank_engagement(rank, (likes > 0.0).then_some(likes)),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_sspai(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    if let Ok((resp, val)) = fetch_json(
        client,
        SSPAI_API_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://sspai.com/".to_string())],
    )
    .await
    {
        let items = parse_sspai_json(&val);
        if !items.is_empty() {
            return Ok((resp, items));
        }
    }
    let (resp, xml) = fetch_text(client, SSPAI_RSS_URL, limits, mode, Vec::new()).await?;
    let items = parse_rss_items(&xml, 20, None)?;
    Ok((resp, items))
}

pub fn parse_juejin_json(payload: &Value) -> Vec<RawFeedItem> {
    let list = payload.get("data").map(json_array).unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().take(30).enumerate() {
        let content = row.get("content").unwrap_or(&Value::Null);
        let counter = row.get("content_counter").unwrap_or(&Value::Null);
        let author = row.get("author").unwrap_or(&Value::Null);
        let id = content.get("content_id").map(json_str).unwrap_or_default();
        let title = decode_html_text(&content.get("title").map(json_str).unwrap_or_default());
        if title.is_empty() || id.is_empty() {
            continue;
        }
        let brief = decode_html_text(&content.get("brief").map(json_str).unwrap_or_default());
        let hot_rank = counter.get("hot_rank").and_then(json_f64).unwrap_or(0.0);
        let heat_raw = (hot_rank > 0.0).then(|| format!("热度 {}", hot_rank.round() as i64));
        let excerpt = if !brief.is_empty() {
            truncate_chars(&brief, 400)
        } else if let Some(ref h) = heat_raw {
            h.clone()
        } else {
            title.clone()
        };
        let author_name = decode_html_text(&author.get("name").map(json_str).unwrap_or_default());
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: Some(id.clone()),
            title,
            excerpt,
            url: format!("https://juejin.cn/post/{id}"),
            author_handle: (!author_name.is_empty()).then_some(author_name),
            declared_published_ms: content.get("ctime").and_then(parse_json_timestamp_ms),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw,
            engagement_score: normalize_rank_engagement(rank, (hot_rank > 0.0).then_some(hot_rank)),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_juejin(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(
        client,
        JUEJIN_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://juejin.cn/".to_string())],
    )
    .await?;
    Ok((resp, parse_juejin_json(&val)))
}

pub fn parse_wallstreetcn_json(payload: &Value) -> Vec<RawFeedItem> {
    let list = payload
        .get("data")
        .and_then(|d| d.get("items"))
        .map(json_array)
        .unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let id = row.get("id").map(json_str).unwrap_or_default();
        let content_text = decode_html_text(&{
            let ct = row.get("content_text").map(json_str).unwrap_or_default();
            if ct.is_empty() {
                row.get("content").map(json_str).unwrap_or_default()
            } else {
                ct
            }
        });
        let raw_title = decode_html_text(&row.get("title").map(json_str).unwrap_or_default());
        let title = if raw_title.is_empty() {
            truncate_chars(&content_text, 72)
        } else {
            raw_title
        };
        let url = row
            .get("uri")
            .map(json_str)
            .filter(|s| !s.is_empty())
            .or_else(|| (!id.is_empty()).then(|| format!("https://wallstreetcn.com/livenews/{id}")))
            .unwrap_or_default();
        if title.is_empty() || url.is_empty() {
            continue;
        }
        let excerpt = if content_text.is_empty() {
            title.clone()
        } else {
            truncate_chars(&content_text, 400)
        };
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: (!id.is_empty()).then_some(id),
            title,
            excerpt,
            url,
            author_handle: None,
            declared_published_ms: row.get("display_time").and_then(parse_json_timestamp_ms),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: None,
            engagement_score: normalize_rank_engagement(rank, None),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_wallstreetcn(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(
        client,
        WALLSTREETCN_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://wallstreetcn.com/".to_string())],
    )
    .await?;
    Ok((resp, parse_wallstreetcn_json(&val)))
}

pub fn parse_qqnews_json(payload: &Value) -> Vec<RawFeedItem> {
    let newslist = payload
        .get("idlist")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|first| first.get("newslist"))
        .map(json_array)
        .unwrap_or(&[]);
    let mut items = Vec::new();
    for row in newslist {
        let id = row.get("id").map(json_str).unwrap_or_default();
        let title = decode_html_text(&row.get("title").map(json_str).unwrap_or_default());
        if title.is_empty() || id.starts_with("TIP") || title.contains("腾讯新闻用户最关注的热点")
        {
            continue;
        }
        let url = row
            .get("url")
            .map(json_str)
            .filter(|s| !s.is_empty())
            .or_else(|| row.get("surl").map(json_str).filter(|s| !s.is_empty()))
            .or_else(|| (!id.is_empty()).then(|| format!("https://new.qq.com/rain/a/{id}")))
            .unwrap_or_default();
        if url.is_empty() {
            continue;
        }
        let hot_score = row
            .get("hotEvent")
            .and_then(|h| h.get("hotScore"))
            .and_then(json_f64)
            .unwrap_or(0.0);
        let heat_raw = (hot_score > 0.0).then(|| format!("热度 {}", hot_score.round() as i64));
        let abstract_text = decode_html_text(&row.get("abstract").map(json_str).unwrap_or_default());
        let mut parts = Vec::new();
        if let Some(ref h) = heat_raw {
            parts.push(h.clone());
        }
        if !abstract_text.is_empty() {
            parts.push(abstract_text);
        }
        let excerpt = if parts.is_empty() {
            title.clone()
        } else {
            truncate_chars(&parts.join(" · "), 400)
        };
        let chlname = decode_html_text(&row.get("chlname").map(json_str).unwrap_or_default());
        let pub_ms = row
            .get("timestamp")
            .and_then(parse_json_timestamp_ms)
            .or_else(|| row.get("time").and_then(parse_json_timestamp_ms));
        let rank = items.len() + 1;
        items.push(RawFeedItem {
            external_id: (!id.is_empty()).then_some(id),
            title,
            excerpt,
            url,
            author_handle: (!chlname.is_empty()).then_some(chlname),
            declared_published_ms: pub_ms,
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw,
            engagement_score: normalize_rank_engagement(rank, (hot_score > 0.0).then_some(hot_score)),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_qqnews(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(
        client,
        QQNEWS_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://news.qq.com/".to_string())],
    )
    .await?;
    Ok((resp, parse_qqnews_json(&val)))
}

pub fn parse_netease_json(payload: &Value) -> Vec<RawFeedItem> {
    let list = payload
        .get("data")
        .and_then(|d| d.get("list"))
        .map(json_array)
        .unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().take(35).enumerate() {
        let docid = row.get("docid").map(json_str).unwrap_or_default();
        let title = decode_html_text(&row.get("title").map(json_str).unwrap_or_default());
        let url = row
            .get("url")
            .map(json_str)
            .filter(|s| !s.is_empty())
            .or_else(|| {
                (!docid.is_empty()).then(|| format!("https://www.163.com/dy/article/{docid}.html"))
            })
            .unwrap_or_default();
        if title.is_empty() || url.is_empty() {
            continue;
        }
        let source_name = decode_html_text(&row.get("source").map(json_str).unwrap_or_default());
        let hot_score = row.get("hotScore").and_then(json_f64).unwrap_or(0.0);
        let heat_raw = (hot_score > 0.0).then(|| format!("热度 {}", hot_score.round() as i64));
        let digest = decode_html_text(&row.get("digest").map(json_str).unwrap_or_default());
        let mut parts = Vec::new();
        if !source_name.is_empty() {
            parts.push(source_name.clone());
        }
        if let Some(ref h) = heat_raw {
            parts.push(h.clone());
        }
        if !digest.is_empty() {
            parts.push(digest);
        }
        let excerpt = if parts.is_empty() {
            title.clone()
        } else {
            truncate_chars(&parts.join(" · "), 400)
        };
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: (!docid.is_empty()).then_some(docid),
            title,
            excerpt,
            url,
            author_handle: (!source_name.is_empty()).then_some(source_name),
            declared_published_ms: row.get("ptime").and_then(parse_json_timestamp_ms),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw,
            engagement_score: normalize_rank_engagement(rank, (hot_score > 0.0).then_some(hot_score)),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_netease(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(
        client,
        NETEASE_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://m.163.com/".to_string())],
    )
    .await?;
    Ok((resp, parse_netease_json(&val)))
}

pub fn parse_kr36_json(payload: &Value) -> Vec<RawFeedItem> {
    let list = payload
        .get("data")
        .and_then(|d| d.get("itemList"))
        .map(json_array)
        .unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let mat = row.get("templateMaterial").unwrap_or(&Value::Null);
        let item_id = row
            .get("itemId")
            .map(json_str)
            .filter(|s| !s.is_empty())
            .or_else(|| mat.get("itemId").map(json_str).filter(|s| !s.is_empty()))
            .unwrap_or_default();
        let title = decode_html_text(&mat.get("widgetTitle").map(json_str).unwrap_or_default());
        if title.is_empty() || item_id.is_empty() {
            continue;
        }
        let content = decode_html_text(&mat.get("widgetContent").map(json_str).unwrap_or_default());
        let excerpt = if content.is_empty() {
            title.clone()
        } else {
            truncate_chars(&content, 400)
        };
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: Some(item_id.clone()),
            title,
            excerpt,
            url: format!("https://36kr.com/newsflashes/{item_id}"),
            author_handle: None,
            declared_published_ms: mat.get("publishTime").and_then(parse_json_timestamp_ms),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: None,
            engagement_score: normalize_rank_engagement(rank, None),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_kr36(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let body = serde_json::json!({
        "partner_id": "web",
        "timestamp": now_unix_ms(),
        "param": { "pageSize": 25, "pageEvent": 0, "siteId": 1, "platformId": 2 }
    });
    let (resp, val) = post_json(
        client,
        KR36_URL,
        &body,
        limits,
        mode,
        vec![("Referer".to_string(), "https://36kr.com/".to_string())],
    )
    .await?;
    Ok((resp, parse_kr36_json(&val)))
}

pub fn parse_jin10_js(raw_js: &str) -> Result<Vec<RawFeedItem>, IngestError> {
    static PREFIX_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let stripped = match PREFIX_RE
        .get_or_init(|| Regex::new(r"(?i)^var\s+newest\s*=\s*").ok())
        .as_ref()
    {
        Some(re) => re.replace(raw_js.trim(), "").into_owned(),
        None => raw_js.trim().to_string(),
    }
    .trim_end()
    .trim_end_matches(';')
    .trim()
    .to_string();
    let parsed: Value = serde_json::from_str(&stripped)
        .map_err(|err| IngestError::Parse(format!("jin10 js json parse failed: {err}")))?;
    let list = json_array(&parsed);

    static BRACKET_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let bracket_re = BRACKET_RE
        .get_or_init(|| Regex::new(r"^【([^】]+)】").ok())
        .as_ref();

    let mut items = Vec::new();
    for row in list.iter().take(40) {
        let data = row.get("data").unwrap_or(&Value::Null);
        let content = decode_html_text(&{
            let c = data.get("content").map(json_str).unwrap_or_default();
            if !c.is_empty() {
                c
            } else {
                let vip = data.get("vip_title").map(json_str).unwrap_or_default();
                if !vip.is_empty() {
                    vip
                } else {
                    row.get("title").map(json_str).unwrap_or_default()
                }
            }
        });
        if content.is_empty() {
            continue;
        }
        let title = bracket_re
            .and_then(|re| re.captures(&content))
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| truncate_chars(&content, 72));
        let id = row.get("id").map(json_str).unwrap_or_default();
        let url = if id.is_empty() {
            "https://www.jin10.com/".to_string()
        } else {
            format!("https://flash.jin10.com/detail/{id}")
        };
        let rank = items.len() + 1;
        items.push(RawFeedItem {
            external_id: (!id.is_empty()).then_some(id),
            title,
            excerpt: truncate_chars(&content, 400),
            url,
            author_handle: None,
            declared_published_ms: row.get("time").and_then(parse_json_timestamp_ms),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: None,
            engagement_score: normalize_rank_engagement(rank, None),
            raw_payload: row.clone(),
        });
    }
    Ok(items)
}

pub async fn fetch_jin10(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, raw_js) = fetch_text(
        client,
        JIN10_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://www.jin10.com/".to_string())],
    )
    .await?;
    let items = parse_jin10_js(&raw_js)?;
    Ok((resp, items))
}

pub fn parse_ifeng_html(html: &str) -> Result<Vec<RawFeedItem>, IngestError> {
    static ALL_DATA_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let Some(re) = ALL_DATA_RE
        .get_or_init(|| Regex::new(r"(?s)var\s+allData\s*=\s*(\{.*?\});\s*\r?\n").ok())
        .as_ref()
    else {
        return Ok(Vec::new());
    };
    let Some(caps) = re.captures(html) else {
        return Ok(Vec::new());
    };
    let raw_json = caps.get(1).map_or("", |m| m.as_str());
    let root: Value = serde_json::from_str(raw_json)
        .map_err(|err| IngestError::Parse(format!("ifeng allData json parse failed: {err}")))?;
    let list = root.get("hotNews1").map(json_array).unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let title = decode_html_text(&row.get("title").map(json_str).unwrap_or_default());
        let url = row.get("url").map(json_str).unwrap_or_default();
        if title.is_empty() || url.is_empty() {
            continue;
        }
        let external_id = row
            .get("id")
            .map(json_str)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| url.clone());
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: Some(external_id),
            title: title.clone(),
            excerpt: title,
            url,
            author_handle: None,
            declared_published_ms: row.get("newsTime").and_then(parse_json_timestamp_ms),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: None,
            engagement_score: normalize_rank_engagement(rank, None),
            raw_payload: row.clone(),
        });
    }
    Ok(items)
}

pub async fn fetch_ifeng(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, html) = fetch_text(client, IFENG_URL, limits, mode, Vec::new()).await?;
    let items = parse_ifeng_html(&html)?;
    Ok((resp, items))
}

pub fn parse_tieba_json(payload: &Value) -> Vec<RawFeedItem> {
    let list = payload
        .get("data")
        .and_then(|d| d.get("bang_topic"))
        .and_then(|b| b.get("topic_list"))
        .map(json_array)
        .unwrap_or(&[]);
    let mut items = Vec::new();
    for (idx, row) in list.iter().enumerate() {
        let title = decode_html_text(&row.get("topic_name").map(json_str).unwrap_or_default());
        let url = row.get("topic_url").map(json_str).unwrap_or_default();
        if title.is_empty() || url.is_empty() {
            continue;
        }
        let discuss = row.get("discuss_num").and_then(json_f64).unwrap_or(0.0);
        let heat_raw = (discuss > 0.0).then(|| format!("{} 讨论", discuss.round() as i64));
        let desc = decode_html_text(&row.get("topic_desc").map(json_str).unwrap_or_default());
        let mut parts = Vec::new();
        if let Some(ref h) = heat_raw {
            parts.push(h.clone());
        }
        if !desc.is_empty() {
            parts.push(desc);
        }
        let excerpt = if parts.is_empty() {
            title.clone()
        } else {
            truncate_chars(&parts.join(" · "), 400)
        };
        let external_id = row
            .get("topic_id")
            .map(json_str)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| title.clone());
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: Some(external_id),
            title,
            excerpt,
            url,
            author_handle: None,
            declared_published_ms: row.get("create_time").and_then(parse_json_timestamp_ms),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw,
            engagement_score: normalize_rank_engagement(rank, (discuss > 0.0).then_some(discuss)),
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_tieba(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(
        client,
        TIEBA_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://tieba.baidu.com/".to_string())],
    )
    .await?;
    Ok((resp, parse_tieba_json(&val)))
}
