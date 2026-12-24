//! Global native source adapters (5 default global + 2 pack adapters):
//! `googletrends`, `hn`, `github`, `producthunt`, `anthropic`, `hf_papers`, `polymarket`.

use std::collections::HashSet;
use std::sync::OnceLock;

use dom_smoothie::dom_query::Document;
use gn_net::{FetchLimits, FetchedResponse, RouteMode, RoutingClient};
use regex::Regex;
use serde_json::Value;

use crate::error::IngestError;
use crate::model::RawFeedItem;
use crate::sources::helpers::{
    decode_html_text, fetch_json, fetch_text, json_array, json_f64, json_str,
    normalize_rank_engagement, parse_json_timestamp_ms, parse_rss_items, parse_str_timestamp_ms,
    truncate_chars,
};

pub const GOOGLETRENDS_URL: &str = "https://trends.google.com/trending/rss?geo=US";
pub const HN_ALGOLIA_URL: &str =
    "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30";
pub const HN_FIREBASE_TOP_URL: &str = "https://hacker-news.firebaseio.com/v0/topstories.json";
pub const GITHUB_TRENDING_URL: &str = "https://github.com/trending?since=daily";
pub const PRODUCTHUNT_URL: &str = "https://www.producthunt.com/feed";
pub const ANTHROPIC_NEWS_URL: &str = "https://www.anthropic.com/news";
pub const HF_DAILY_PAPERS_URL: &str = "https://huggingface.co/api/daily_papers?limit=25";
pub const POLYMARKET_EVENTS_URL: &str =
    "https://gamma-api.polymarket.com/events?active=true&closed=false&archived=false&limit=10&order=volume24hr&ascending=false";

pub fn parse_googletrends_rss(xml: &str) -> Result<Vec<RawFeedItem>, IngestError> {
    static ITEM_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static TRAFFIC_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let item_re = ITEM_RE
        .get_or_init(|| Regex::new(r"(?is)<item\b[^>]*>.*?</item>").ok())
        .as_ref();
    let traffic_re = TRAFFIC_RE
        .get_or_init(|| Regex::new(r"(?i)<ht:approx_traffic>([^<]+)</ht:approx_traffic>").ok())
        .as_ref();

    let mut base_items = parse_rss_items(xml, 30, Some("Google Trends"))?;
    let mut traffics = Vec::new();
    if let (Some(ire), Some(tre)) = (item_re, traffic_re) {
        for m in ire.find_iter(xml) {
            let traffic = tre
                .captures(m.as_str())
                .and_then(|c| c.get(1))
                .map(|g| g.as_str().trim().to_string());
            traffics.push(traffic);
        }
    }
    for (idx, item) in base_items.iter_mut().enumerate() {
        item.declared_published_ms = None;
        item.declared_updated_ms = None;
        item.source_rank = Some((idx + 1) as i64);
        if let Some(Some(t)) = traffics.get(idx) {
            item.heat_raw = Some(t.clone());
            let digits: String = t.chars().filter(char::is_ascii_digit).collect();
            if let Ok(num) = digits.parse::<f64>() {
                item.engagement_score = num;
            }
        }
    }
    Ok(base_items)
}

pub async fn fetch_googletrends(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, xml) = fetch_text(client, GOOGLETRENDS_URL, limits, mode, vec![]).await?;
    let items = parse_googletrends_rss(&xml)?;
    Ok((resp, items))
}

pub fn parse_hn_algolia(payload: &Value) -> Vec<RawFeedItem> {
    let hits = json_array(&payload["hits"]);
    let mut items = Vec::new();
    for (idx, row) in hits.iter().enumerate() {
        let id = json_str(&row["objectID"]);
        let title = decode_html_text(&json_str(&row["title"]));
        if title.is_empty() {
            continue;
        }
        let mut url = json_str(&row["url"]);
        if url.is_empty() && !id.is_empty() {
            url = format!("https://news.ycombinator.com/item?id={id}");
        }
        if url.is_empty() {
            continue;
        }
        let points = json_f64(&row["points"]).unwrap_or(0.0);
        let comments = json_f64(&row["num_comments"]).unwrap_or(0.0);
        let author = json_str(&row["author"]);
        let story_text = decode_html_text(&json_str(&row["story_text"]));
        let mut heat_parts = Vec::new();
        if points > 0.0 {
            heat_parts.push(format!("{} pts", points.round() as i64));
        }
        if comments > 0.0 {
            heat_parts.push(format!("{} 评论", comments.round() as i64));
        }
        let heat_joined = heat_parts.join(" · ");
        let rank = idx + 1;
        let excerpt = if !story_text.is_empty() {
            truncate_chars(&story_text, 320)
        } else if !heat_joined.is_empty() {
            heat_joined.clone()
        } else {
            title.clone()
        };
        items.push(RawFeedItem {
            external_id: Some(if id.is_empty() { url.clone() } else { id }),
            title,
            excerpt,
            url,
            author_handle: (!author.is_empty()).then_some(author),
            declared_published_ms: parse_json_timestamp_ms(&row["created_at"]),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: (!heat_joined.is_empty()).then_some(heat_joined),
            engagement_score: if points > 0.0 {
                points
            } else {
                normalize_rank_engagement(rank, None)
            },
            raw_payload: row.clone(),
        });
    }
    items
}

pub async fn fetch_hn(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    if let Ok((resp, val)) = fetch_json(client, HN_ALGOLIA_URL, limits, mode, vec![]).await {
        let items = parse_hn_algolia(&val);
        if !items.is_empty() {
            return Ok((resp, items));
        }
    }
    let (resp, ids_val) = fetch_json(client, HN_FIREBASE_TOP_URL, limits, mode, vec![]).await?;
    let mut items = Vec::new();
    for (idx, raw_id) in json_array(&ids_val).iter().take(20).enumerate() {
        let id = json_str(raw_id);
        if id.is_empty() {
            continue;
        }
        let item_url = format!("https://hacker-news.firebaseio.com/v0/item/{id}.json");
        let Ok((_, item)) = fetch_json(client, &item_url, limits, mode, vec![]).await else {
            continue;
        };
        let title = decode_html_text(&json_str(&item["title"]));
        if title.is_empty() {
            continue;
        }
        let mut url = json_str(&item["url"]);
        if url.is_empty() {
            url = format!("https://news.ycombinator.com/item?id={id}");
        }
        let score = json_f64(&item["score"]).unwrap_or(0.0);
        let descendants = json_f64(&item["descendants"]).unwrap_or(0.0);
        let author = json_str(&item["by"]);
        let text = decode_html_text(&json_str(&item["text"]));
        let mut heat_parts = Vec::new();
        if score > 0.0 {
            heat_parts.push(format!("{} pts", score.round() as i64));
        }
        if descendants > 0.0 {
            heat_parts.push(format!("{} 评论", descendants.round() as i64));
        }
        let heat_joined = heat_parts.join(" · ");
        let rank = idx + 1;
        let excerpt = if !text.is_empty() {
            truncate_chars(&text, 320)
        } else if !heat_joined.is_empty() {
            heat_joined.clone()
        } else {
            title.clone()
        };
        items.push(RawFeedItem {
            external_id: Some(id),
            title,
            excerpt,
            url,
            author_handle: (!author.is_empty()).then_some(author),
            declared_published_ms: parse_json_timestamp_ms(&item["time"]),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: (!heat_joined.is_empty()).then_some(heat_joined),
            engagement_score: if score > 0.0 {
                score
            } else {
                normalize_rank_engagement(rank, None)
            },
            raw_payload: item,
        });
    }
    Ok((resp, items))
}

pub fn parse_github_trending_html(html: &str) -> Vec<RawFeedItem> {
    static TODAY_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let today_re = TODAY_RE
        .get_or_init(|| Regex::new(r"(?i)([\d,]+)\s+stars\s+today").ok())
        .as_ref();

    let doc = Document::from(html);
    let mut items = Vec::new();
    for (idx, row) in doc.select("article.Box-row").iter().enumerate() {
        let Some(href) = row.select("h2 a").attr("href") else {
            continue;
        };
        let repo_path = href.trim().trim_start_matches('/').to_string();
        if repo_path.is_empty() || !repo_path.contains('/') {
            continue;
        }
        let desc = decode_html_text(&row.select("p").text());
        let lang = row
            .select(r#"[itemprop="programmingLanguage"]"#)
            .text()
            .trim()
            .to_string();
        let row_text = row.text().to_string();
        let today_str = today_re
            .and_then(|re| re.captures(&row_text))
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string());
        let today_num = today_str
            .as_deref()
            .and_then(|s| s.replace(',', "").parse::<f64>().ok())
            .unwrap_or(0.0);
        let stargazer_sel = format!(r#"a[href="/{repo_path}/stargazers"]"#);
        let total_stars = decode_html_text(&row.select(&stargazer_sel).text());

        let mut heat_parts = Vec::new();
        if !lang.is_empty() {
            heat_parts.push(lang.clone());
        }
        if let Some(ref today) = today_str {
            heat_parts.push(format!("+{today} stars today"));
        }
        if !total_stars.is_empty() {
            heat_parts.push(format!("{total_stars} stars"));
        }
        let meta_line = heat_parts.join(" · ");
        let excerpt_joined = [meta_line.as_str(), desc.as_str()]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" — ");
        let excerpt = if excerpt_joined.is_empty() {
            repo_path.clone()
        } else {
            truncate_chars(&excerpt_joined, 320)
        };
        let heat_raw = today_str
            .as_ref()
            .map(|t| format!("+{t} stars"))
            .or_else(|| (!total_stars.is_empty()).then(|| format!("{total_stars} stars")));
        let rank = idx + 1;
        items.push(RawFeedItem {
            external_id: Some(repo_path.clone()),
            title: repo_path.clone(),
            excerpt,
            url: format!("https://github.com/{repo_path}"),
            author_handle: (!lang.is_empty()).then_some(lang.clone()),
            // ObservationOnly: GitHub Trending is a rank board.
            declared_published_ms: None,
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw,
            engagement_score: normalize_rank_engagement(
                rank,
                (today_num > 0.0).then_some(today_num),
            ),
            raw_payload: serde_json::json!({
                "repoPath": repo_path,
                "lang": lang,
                "desc": desc,
                "todayStars": today_num,
                "totalStars": total_stars,
            }),
        });
    }
    items
}

pub async fn fetch_github(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, html) = fetch_text(
        client,
        GITHUB_TRENDING_URL,
        limits,
        mode,
        vec![(
            "Accept".to_string(),
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8".to_string(),
        )],
    )
    .await?;
    Ok((resp, parse_github_trending_html(&html)))
}

pub async fn fetch_producthunt(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, xml) = fetch_text(
        client,
        PRODUCTHUNT_URL,
        limits,
        mode,
        vec![(
            "Accept".to_string(),
            "application/atom+xml, application/rss+xml, application/xml, text/xml;q=0.9".to_string(),
        )],
    )
    .await?;
    let mut items = parse_rss_items(&xml, 30, None)?;
    for (idx, item) in items.iter_mut().enumerate() {
        let rank = idx + 1;
        item.source_rank = Some(rank as i64);
        item.heat_raw = Some(format!("PH #{rank}"));
        item.engagement_score = normalize_rank_engagement(rank, None);
    }
    Ok((resp, items))
}

const ANTHROPIC_NAV_SLUGS: &[&str] = &[
    "announcements",
    "policy",
    "product",
    "research",
    "company",
    "safety",
    "engineering",
];

pub fn parse_anthropic_news_html(html: &str) -> Vec<RawFeedItem> {
    static SLUG_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let Some(slug_re) = SLUG_RE
        .get_or_init(|| Regex::new(r"^/news/([^/?#]+)/?$").ok())
        .as_ref()
    else {
        return Vec::new();
    };
    let doc = Document::from(html);
    let mut seen = HashSet::new();
    let mut items = Vec::new();
    for anchor in doc.select(r#"a[href^="/news/"]"#).iter() {
        let Some(href) = anchor.attr("href") else {
            continue;
        };
        let Some(caps) = slug_re.captures(href.trim()) else {
            continue;
        };
        let Some(slug_m) = caps.get(1) else {
            continue;
        };
        let slug = slug_m.as_str();
        if ANTHROPIC_NAV_SLUGS.contains(&slug.to_ascii_lowercase().as_str()) {
            continue;
        }
        let url = format!("https://www.anthropic.com/news/{slug}");
        if !seen.insert(url.clone()) {
            continue;
        }
        let heading = anchor.select(r#"h1, h2, h3, h4, [class*="title"]"#);
        let raw_title = if heading.exists() {
            heading.text().to_string()
        } else {
            anchor.text().to_string()
        };
        let title = decode_html_text(&raw_title);
        if title.chars().count() < 12 {
            continue;
        }
        let p_sel = anchor.select("p");
        let summary = if p_sel.exists() {
            decode_html_text(&p_sel.text())
        } else {
            String::new()
        };
        let time_sel = anchor.select("time");
        let date_str = if time_sel.exists() {
            time_sel
                .attr("datetime")
                .map(|s| s.to_string())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| time_sel.text().trim().to_string())
        } else {
            String::new()
        };
        let declared_published_ms = parse_str_timestamp_ms(&date_str)
            .or_else(|| parse_english_month_date_ms(&date_str));
        let rank = items.len() + 1;
        let excerpt = if !summary.is_empty() && summary != title {
            truncate_chars(&summary, 400)
        } else {
            title.clone()
        };
        items.push(RawFeedItem {
            external_id: Some(slug.to_string()),
            title: title.clone(),
            excerpt,
            url,
            author_handle: Some("Anthropic".to_string()),
            declared_published_ms,
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: None,
            engagement_score: normalize_rank_engagement(rank, None),
            raw_payload: serde_json::json!({ "slug": slug, "title": title }),
        });
        if items.len() >= 25 {
            break;
        }
    }
    items
}

fn parse_english_month_date_ms(raw: &str) -> Option<i64> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    let re = RE
        .get_or_init(|| {
            Regex::new(r"(?i)(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),?\s+(\d{4})").ok()
        })
        .as_ref()?;
    let caps = re.captures(raw)?;
    let month_num = match caps.get(1)?.as_str().to_ascii_lowercase().as_str() {
        "jan" => 1_u8,
        "feb" => 2,
        "mar" => 3,
        "apr" => 4,
        "may" => 5,
        "jun" => 6,
        "jul" => 7,
        "aug" => 8,
        "sep" => 9,
        "oct" => 10,
        "nov" => 11,
        "dec" => 12,
        _ => return None,
    };
    let day: u8 = caps.get(2)?.as_str().parse().ok()?;
    let year: i32 = caps.get(3)?.as_str().parse().ok()?;
    let month = time::Month::try_from(month_num).ok()?;
    let date = time::Date::from_calendar_date(year, month, day).ok()?;
    let dt = time::PrimitiveDateTime::new(date, time::Time::MIDNIGHT).assume_utc();
    i64::try_from(dt.unix_timestamp_nanos() / 1_000_000).ok()
}

pub async fn fetch_anthropic(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, html) = fetch_text(
        client,
        ANTHROPIC_NEWS_URL,
        limits,
        mode,
        vec![("Referer".to_string(), "https://www.anthropic.com/".to_string())],
    )
    .await?;
    Ok((resp, parse_anthropic_news_html(&html)))
}

pub fn parse_hf_daily_papers(payload: &Value) -> Vec<RawFeedItem> {
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    for entry in json_array(payload) {
        let paper = &entry["paper"];
        let mut paper_id = json_str(&paper["id"]);
        if paper_id.is_empty() {
            paper_id = json_str(&entry["id"]);
        }
        let mut title = decode_html_text(&json_str(&entry["title"]));
        if title.is_empty() {
            title = decode_html_text(&json_str(&paper["title"]));
        }
        if paper_id.is_empty() || title.is_empty() {
            continue;
        }
        let url = format!("https://huggingface.co/papers/{paper_id}");
        if !seen.insert(url.clone()) {
            continue;
        }
        let rank = items.len() + 1;
        let mut summary = decode_html_text(&json_str(&entry["summary"]));
        if summary.is_empty() {
            summary = decode_html_text(&json_str(&paper["summary"]));
        }
        let upvotes = json_f64(&paper["upvotes"])
            .or_else(|| json_f64(&entry["upvotes"]))
            .unwrap_or(0.0);
        let authors: Vec<String> = json_array(&paper["authors"])
            .iter()
            .map(|a| json_str(&a["name"]))
            .filter(|s| !s.is_empty())
            .collect();
        let org_name = json_str(&paper["organization"]["name"]);
        let mut meta_parts = vec![format!("▲ {} upvotes", upvotes.round() as i64)];
        if !authors.is_empty() {
            let preview: Vec<&str> = authors.iter().take(3).map(String::as_str).collect();
            let suffix = if authors.len() > 3 { " 等" } else { "" };
            meta_parts.push(format!("作者：{}{}", preview.join(", "), suffix));
        }
        if !org_name.is_empty() {
            meta_parts.push(format!("机构：{org_name}"));
        }
        let meta = meta_parts.join(" · ");
        let base_text = if summary.is_empty() {
            title.as_str()
        } else {
            summary.as_str()
        };
        let excerpt = truncate_chars(&format!("{base_text} — {meta}"), 600);
        let author_handle = authors
            .first()
            .cloned()
            .unwrap_or_else(|| "Hugging Face Daily Papers".to_string());
        let engagement = normalize_rank_engagement(rank, None).max((upvotes * 2.0).round().min(100.0));
        items.push(RawFeedItem {
            external_id: Some(paper_id),
            title,
            excerpt,
            url,
            author_handle: Some(author_handle),
            declared_published_ms: parse_json_timestamp_ms(&entry["publishedAt"])
                .or_else(|| parse_json_timestamp_ms(&paper["publishedAt"])),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: Some(format!("HF ▲ {}", upvotes.round() as i64)),
            engagement_score: engagement,
            raw_payload: entry.clone(),
        });
        if items.len() >= 25 {
            break;
        }
    }
    items
}

pub async fn fetch_hf_papers(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let (resp, val) = fetch_json(
        client,
        HF_DAILY_PAPERS_URL,
        limits,
        mode,
        vec![("Accept".to_string(), "application/json".to_string())],
    )
    .await?;
    Ok((resp, parse_hf_daily_papers(&val)))
}

fn parse_stringified_array(val: &Value) -> Vec<String> {
    if let Some(arr) = val.as_array() {
        return arr.iter().map(json_str).collect();
    }
    if let Some(s) = val.as_str() {
        if let Ok(parsed) = serde_json::from_str::<Vec<Value>>(s.trim()) {
            return parsed.iter().map(json_str).collect();
        }
    }
    Vec::new()
}

fn format_volume(value: f64) -> String {
    if !value.is_finite() || value <= 0.0 {
        return "0".to_string();
    }
    if value >= 1_000_000.0 {
        return format!("{:.1}M", value / 1_000_000.0);
    }
    if value >= 1_000.0 {
        return format!("{:.1}K", value / 1_000.0);
    }
    format!("{}", value.round() as i64)
}

pub fn parse_polymarket_events(payload: &Value) -> Vec<RawFeedItem> {
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    for event in json_array(payload) {
        let title = decode_html_text(&json_str(&event["title"]));
        let mut slug = json_str(&event["slug"]);
        if slug.is_empty() {
            slug = json_str(&event["id"]);
        }
        if title.is_empty() || slug.is_empty() {
            continue;
        }
        let url = format!("https://polymarket.com/event/{slug}");
        if !seen.insert(url.clone()) {
            continue;
        }
        let rank = items.len() + 1;
        let mut best_prob: Option<f64> = None;
        let mut best_question: Option<String> = None;
        for market in json_array(&event["markets"]) {
            if market["closed"].as_bool() == Some(true) || market["active"].as_bool() == Some(false) {
                continue;
            }
            let outcomes = parse_stringified_array(&market["outcomes"]);
            let prices: Vec<f64> = parse_stringified_array(&market["outcomePrices"])
                .iter()
                .filter_map(|p| p.parse::<f64>().ok())
                .collect();
            if outcomes.is_empty() || prices.is_empty() {
                continue;
            }
            let yes_idx = outcomes
                .iter()
                .position(|o| o.trim().eq_ignore_ascii_case("yes"));
            let price = yes_idx
                .and_then(|i| prices.get(i).copied())
                .or_else(|| prices.iter().copied().fold(None, |acc, v| Some(acc.map_or(v, |a: f64| a.max(v)))));
            let Some(p) = price else { continue };
            if !p.is_finite() || !(0.0..=1.0).contains(&p) {
                continue;
            }
            if best_prob.is_none_or(|b| p > b) {
                best_prob = Some(p);
                let q = json_str(&market["groupItemTitle"]);
                let q = if q.is_empty() {
                    json_str(&market["question"])
                } else {
                    q
                };
                best_question = (!q.is_empty()).then_some(q);
            }
        }
        let vol24 = json_f64(&event["volume24hr"]).unwrap_or(0.0);
        let prob_text = best_prob.map_or_else(|| "—".to_string(), |p| format!("{}%", (p * 100.0).round() as i64));
        let mut parts = vec![match best_question {
            Some(q) => format!("隐含概率 {prob_text}（{q}）"),
            None => format!("隐含概率 {prob_text}"),
        }];
        parts.push(format!("24h 成交量 ${}", format_volume(vol24)));
        let desc = decode_html_text(&json_str(&event["description"]));
        if !desc.is_empty() {
            parts.push(truncate_chars(&desc, 180));
        }
        let excerpt = truncate_chars(&parts.join(" · "), 600);
        let engagement = (normalize_rank_engagement(rank, None) * 0.6
            + (vol24.max(1.0).log10() * 6.0).min(40.0))
            .round()
            .min(100.0);
        items.push(RawFeedItem {
            external_id: Some(slug),
            title,
            excerpt,
            url,
            author_handle: Some("Polymarket".to_string()),
            declared_published_ms: parse_json_timestamp_ms(&event["startDate"])
                .or_else(|| parse_json_timestamp_ms(&event["createdAt"])),
            declared_updated_ms: None,
            source_rank: Some(rank as i64),
            heat_raw: Some(format!("Vol24h ${}", format_volume(vol24))),
            engagement_score: engagement,
            raw_payload: event.clone(),
        });
        if items.len() >= 25 {
            break;
        }
    }
    items
}

pub async fn fetch_polymarket(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    let mut poly_limits = *limits;
    poly_limits.max_bytes = poly_limits.max_bytes.max(6 * 1024 * 1024);
    let (resp, val) = fetch_json(
        client,
        POLYMARKET_EVENTS_URL,
        &poly_limits,
        mode,
        vec![("Accept".to_string(), "application/json".to_string())],
    )
    .await?;
    Ok((resp, parse_polymarket_events(&val)))
}
