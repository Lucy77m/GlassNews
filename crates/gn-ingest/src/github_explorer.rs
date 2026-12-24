//! Zero-login GitHub Open Source Explorer:
//! Trending HTML scraping, public GitHub Search API (with webpage JSON fallback),
//! Atom Releases parsing, public repository page metadata, and README Markdown/HTML parsing.

use std::collections::HashMap;
use std::sync::OnceLock;

use dom_smoothie::dom_query::Document;
use gn_domain::SanitizedArticleBlock;
use gn_net::{token_for_url, FetchLimits, RouteMode, RoutingClient};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use time::{Duration, OffsetDateTime};
use url::Url;

use crate::article_extractor::ExtractedImageRef;
use crate::error::IngestError;
use crate::sources::helpers::{
    decode_html_text, encode_uri_component, fetch_json, fetch_text, json_array, json_str,
    parse_rss_items, truncate_chars,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubQuery {
    pub board: String, // trending | new | all | active | search
    pub period: String, // daily | weekly | monthly
    pub days: u32,
    pub language: String,
    pub topic: String,
    pub keyword: String,
    pub min_stars: u64,
    pub hide_guides: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubRepo {
    pub name: String,
    pub description: String,
    pub language: Option<String>,
    pub stars: u64,
    pub forks: Option<u64>,
    pub gain: Option<u64>,
    pub license: Option<String>,
    pub updated_at: Option<String>,
    pub branch: Option<String>,
    pub topics: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubRelease {
    pub id: String,
    pub title: String,
    pub url: String,
    pub date: String,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubReadme {
    pub blocks: Vec<SanitizedArticleBlock>,
    pub images: Vec<ExtractedImageRef>,
    pub source: String,
}

/// Validate `owner/repo` syntax strictly.
#[must_use]
pub fn is_valid_repo_name(name: &str) -> bool {
    static REPO_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let Some(re) = REPO_RE
        .get_or_init(|| {
            Regex::new(r"(?i)^[a-z\d](?:[a-z\d-]{0,38})/[a-z\d_.-]{1,100}$").ok()
        })
        .as_ref()
    else {
        return false;
    };
    re.is_match(name) && !name.ends_with("/.") && !name.ends_with("/..")
}

/// Canonical GitHub repository URL.
#[must_use]
pub fn github_repo_url(name: &str) -> String {
    let encoded = name
        .split('/')
        .map(encode_uri_component)
        .collect::<Vec<_>>()
        .join("/");
    format!("https://github.com/{encoded}")
}

/// Build deterministic GitHub Search query string.
#[must_use]
pub fn build_github_search_query(query: &GitHubQuery, now_ms: i64) -> String {
    let date_days_ago = |days: u32| -> String {
        let secs = now_ms / 1000;
        let dt = OffsetDateTime::from_unix_timestamp(secs)
            .unwrap_or(OffsetDateTime::UNIX_EPOCH)
            - Duration::days(i64::from(days));
        format!("{:04}-{:02}-{:02}", dt.year(), u8::from(dt.month()), dt.day())
    };

    let mut terms = vec!["is:public".to_string(), "fork:false".to_string()];
    if query.board == "active" {
        terms.push("archived:false".to_string());
    }
    let minimum = query
        .min_stars
        .max(if query.board == "active" { 1000 } else { 0 });
    if minimum > 0 {
        terms.push(format!("stars:>={minimum}"));
    } else if query.board == "all" {
        terms.push("stars:>=10000".to_string());
    } else if query.board == "search"
        && query.keyword.trim().is_empty()
        && query.language.trim().is_empty()
        && query.topic.trim().is_empty()
    {
        terms.push("stars:>0".to_string());
    }
    if query.board == "new" {
        terms.push(format!("created:>={}", date_days_ago(query.days)));
    }
    if query.board == "active" {
        terms.push(format!("pushed:>={}", date_days_ago(30)));
    }
    if !query.language.trim().is_empty() {
        terms.push(format!("language:\"{}\"", query.language.trim()));
    }
    if !query.topic.trim().is_empty() {
        terms.push(format!("topic:{}", query.topic.trim()));
    }
    let kw = query
        .keyword
        .replace(['"', '\\'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if !kw.is_empty() {
        terms.insert(0, format!("\"{kw}\""));
    }
    terms.join(" ")
}

fn parse_u64_from_text(raw: &str) -> Option<u64> {
    let digits: String = raw.chars().filter(char::is_ascii_digit).collect();
    if digits.is_empty() {
        return None;
    }
    digits.parse::<u64>().ok()
}

pub fn parse_github_trending(html: &str) -> Result<Vec<GitHubRepo>, IngestError> {
    static GAIN_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let gain_re = GAIN_RE
        .get_or_init(|| {
            Regex::new(r"(?i)([\d,]+)\s+stars\s+(?:today|this week|this month)").ok()
        })
        .as_ref();

    let doc = Document::from(html);
    let rows = doc.select("article.Box-row");
    if !rows.exists() && !doc.select("main .blankslate").exists() {
        return Err(IngestError::Parse("GitHub 热榜响应缺少榜单".to_string()));
    }
    let mut repos = Vec::new();
    for row in rows.iter() {
        let Some(href) = row.select("h2 a").attr("href") else {
            continue;
        };
        let name = href.trim().trim_start_matches('/').to_string();
        let stargazer_text = row.select(r#"a[href$="/stargazers"]"#).text().to_string();
        let Some(stars) = parse_u64_from_text(&stargazer_text) else {
            continue;
        };
        if !is_valid_repo_name(&name) {
            continue;
        }
        let description = decode_html_text(&row.select("p").text());
        let lang = row
            .select(r#"[itemprop="programmingLanguage"]"#)
            .text()
            .trim()
            .to_string();
        let forks = parse_u64_from_text(&row.select(r#"a[href$="/forks"]"#).text());
        let row_text = row.text().to_string();
        let gain = gain_re
            .and_then(|re| re.captures(&row_text))
            .and_then(|c| c.get(1))
            .and_then(|m| parse_u64_from_text(m.as_str()));
        repos.push(GitHubRepo {
            name,
            description,
            language: (!lang.is_empty()).then_some(lang),
            stars,
            forks,
            gain,
            license: None,
            updated_at: None,
            branch: None,
            topics: Vec::new(),
        });
    }
    Ok(repos)
}

pub fn parse_github_search(payload: &Value, fallback: bool) -> Result<Vec<GitHubRepo>, IngestError> {
    let rows = if fallback {
        payload["payload"]["blackbirdSearchRoute"]["results"]
            .as_array()
            .or_else(|| payload["payload"]["results"].as_array())
    } else {
        payload["items"].as_array()
    };
    let Some(rows) = rows else {
        return Err(IngestError::Parse("GitHub 搜索返回了无法读取的结果".to_string()));
    };
    let mut repos = Vec::new();
    for row in rows {
        if row["private"].as_bool() == Some(true) || row["public"].as_bool() == Some(false) {
            continue;
        }
        let repo_obj = &row["repo"]["repository"];
        let name = if fallback {
            let owner = json_str(&repo_obj["owner_login"]);
            let repo = json_str(&repo_obj["name"]);
            format!("{owner}/{repo}")
        } else {
            json_str(&row["full_name"])
        };
        let stars = if fallback {
            row["followers"].as_u64()
        } else {
            row["stargazers_count"].as_u64()
        };
        let Some(stars) = stars else {
            continue;
        };
        if !is_valid_repo_name(&name) {
            continue;
        }
        let raw_desc = if fallback {
            json_str(&row["hl_trunc_description"])
        } else {
            json_str(&row["description"])
        };
        let description = decode_html_text(&truncate_chars(&raw_desc, 1200));
        let lang = json_str(&row["language"]);
        let license = json_str(&row["license"]["spdx_id"]);
        let updated_at = [
            json_str(&row["pushed_at"]),
            json_str(&row["updated_at"]),
            json_str(&repo_obj["updated_at"]),
        ]
        .into_iter()
        .find(|s| !s.is_empty());
        let branch = json_str(&row["default_branch"]);
        let topics: Vec<String> = json_array(&row["topics"])
            .iter()
            .map(json_str)
            .filter(|s| !s.is_empty())
            .take(15)
            .collect();
        repos.push(GitHubRepo {
            name,
            description,
            language: (!lang.is_empty()).then_some(lang),
            stars,
            forks: row["forks_count"].as_u64(),
            gain: None,
            license: (!license.is_empty()).then_some(license),
            updated_at,
            branch: (!branch.is_empty()).then_some(branch),
            topics,
        });
    }
    Ok(repos)
}

pub fn parse_github_releases(xml: &str, name: &str) -> Result<Vec<GitHubRelease>, IngestError> {
    if !xml.to_ascii_lowercase().contains("<feed") {
        return Err(IngestError::Parse("GitHub Releases 返回了无法读取的 Atom".to_string()));
    }
    let prefix = format!("{}/releases/", github_repo_url(name).to_ascii_lowercase());
    let items = parse_rss_items(xml, 30, None)?;
    Ok(items
        .into_iter()
        .filter(|e| e.url.to_ascii_lowercase().starts_with(&prefix))
        .map(|e| {
            let date = e
                .declared_published_ms
                .or(e.declared_updated_ms)
                .and_then(|ms| OffsetDateTime::from_unix_timestamp(ms / 1000).ok())
                .and_then(|dt| dt.format(&time::format_description::well_known::Rfc3339).ok())
                .unwrap_or_default();
            GitHubRelease {
                id: e.external_id.unwrap_or_else(|| e.url.clone()),
                title: e.title,
                url: e.url,
                date,
                notes: e.excerpt,
            }
        })
        .collect())
}

pub fn parse_github_markdown(md: &str, base: &str) -> (Vec<SanitizedArticleBlock>, Vec<ExtractedImageRef>) {
    let mut blocks = Vec::new();
    let mut images = Vec::new();
    let mut refs: HashMap<String, String> = HashMap::new();
    let lines: Vec<&str> = md.lines().collect();

    for line in &lines {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix('[') {
            if let Some((key, val)) = rest.split_once("]:") {
                let target = val.trim().trim_matches(|c| c == '<' || c == '>');
                if !key.is_empty() && !target.is_empty() {
                    refs.insert(key.to_ascii_lowercase(), target.to_string());
                }
            }
        }
    }

    let mut paragraph: Vec<String> = Vec::new();
    let mut in_fence = false;
    let mut fence_marker = String::new();
    let mut code_lines: Vec<String> = Vec::new();
    let mut list_items: Vec<String> = Vec::new();
    let mut list_ordered = false;

    let flush_para = |paragraph: &mut Vec<String>, blocks: &mut Vec<SanitizedArticleBlock>| {
        if !paragraph.is_empty() {
            let text = paragraph.join(" ").trim().to_string();
            if !text.is_empty() {
                blocks.push(SanitizedArticleBlock::Paragraph { text });
            }
            paragraph.clear();
        }
    };
    let flush_list = |list_items: &mut Vec<String>,
                      ordered: bool,
                      blocks: &mut Vec<SanitizedArticleBlock>| {
        if !list_items.is_empty() {
            blocks.push(SanitizedArticleBlock::List {
                ordered,
                items: std::mem::take(list_items),
            });
        }
    };

    for raw in lines {
        if blocks.len() >= 1000 {
            break;
        }
        let line = raw.trim();
        if in_fence {
            if line.starts_with(&fence_marker) && line.chars().all(|c| c == '`' || c == '~') {
                blocks.push(SanitizedArticleBlock::Code {
                    language: None,
                    text: code_lines.join("\n"),
                });
                code_lines.clear();
                in_fence = false;
                fence_marker.clear();
            } else {
                code_lines.push(raw.to_string());
            }
            continue;
        }
        if line.starts_with("```") || line.starts_with("~~~") {
            flush_para(&mut paragraph, &mut blocks);
            flush_list(&mut list_items, list_ordered, &mut blocks);
            in_fence = true;
            fence_marker = line.chars().take(3).collect();
            continue;
        }
        if line.is_empty() || line.starts_with("<!--") || line == "---" || line == "***" {
            flush_para(&mut paragraph, &mut blocks);
            flush_list(&mut list_items, list_ordered, &mut blocks);
            continue;
        }
        if let Some(rest) = line.strip_prefix('#') {
            let hashes = 1 + rest.chars().take_while(|&c| c == '#').count();
            let text = decode_html_text(rest.trim_start_matches('#').trim_end_matches('#').trim());
            if !text.is_empty() && hashes <= 6 {
                flush_para(&mut paragraph, &mut blocks);
                flush_list(&mut list_items, list_ordered, &mut blocks);
                blocks.push(SanitizedArticleBlock::Heading {
                    level: if hashes <= 2 { 2 } else { 3 },
                    text,
                });
                continue;
            }
        }
        if let Some(rest) = line.strip_prefix('>') {
            flush_para(&mut paragraph, &mut blocks);
            flush_list(&mut list_items, list_ordered, &mut blocks);
            let text = decode_html_text(rest.trim());
            if !text.is_empty() {
                blocks.push(SanitizedArticleBlock::Blockquote {
                    text,
                    attribution: None,
                });
            }
            continue;
        }
        if let Some(bullet_rest) = line
            .strip_prefix("- ")
            .or_else(|| line.strip_prefix("* "))
            .or_else(|| line.strip_prefix("+ "))
        {
            flush_para(&mut paragraph, &mut blocks);
            if !list_items.is_empty() && list_ordered {
                flush_list(&mut list_items, true, &mut blocks);
            }
            list_ordered = false;
            let text = decode_html_text(bullet_rest.trim());
            if !text.is_empty() {
                list_items.push(text);
            }
            continue;
        }
        if let Some(idx) = line.find(". ") {
            if idx > 0 && idx <= 3 && line[..idx].chars().all(|c| c.is_ascii_digit()) {
                flush_para(&mut paragraph, &mut blocks);
                if !list_items.is_empty() && !list_ordered {
                    flush_list(&mut list_items, false, &mut blocks);
                }
                list_ordered = true;
                let text = decode_html_text(line[idx + 2..].trim());
                if !text.is_empty() {
                    list_items.push(text);
                }
                continue;
            }
        }
        if line.starts_with("![") {
            if let Some(end_alt) = line.find("](") {
                if let Some(end_url) = line[end_alt + 2..].find(')') {
                    let alt = line[2..end_alt].trim().to_string();
                    let raw_src = line[end_alt + 2..end_alt + 2 + end_url]
                        .split_whitespace()
                        .next()
                        .unwrap_or("");
                    if let Ok(base_url) = Url::parse(base) {
                        if let Ok(resolved) = base_url.join(raw_src) {
                            let url_str = resolved.to_string();
                            if url_str.starts_with("https://") || url_str.starts_with("http://") {
                                flush_para(&mut paragraph, &mut blocks);
                                flush_list(&mut list_items, list_ordered, &mut blocks);
                                let proxy_token = token_for_url(&url_str);
                                images.push(ExtractedImageRef {
                                    token: proxy_token.clone(),
                                    proxy_url: format!("http://gnimg.localhost/{proxy_token}"),
                                    original_url: url_str,
                                    alt: alt.clone(),
                                });
                                blocks.push(SanitizedArticleBlock::Image {
                                    proxy_token,
                                    alt,
                                    caption: None,
                                });
                                continue;
                            }
                        }
                    }
                }
            }
        }

        flush_list(&mut list_items, list_ordered, &mut blocks);
        let cleaned = decode_html_text(line);
        if !cleaned.is_empty() {
            paragraph.push(cleaned);
        }
    }

    if in_fence && !code_lines.is_empty() {
        blocks.push(SanitizedArticleBlock::Code {
            language: None,
            text: code_lines.join("\n"),
        });
    }
    flush_para(&mut paragraph, &mut blocks);
    flush_list(&mut list_items, list_ordered, &mut blocks);
    (blocks, images)
}

/// Filter out guide/awesome repositories when `hide_guides` is active.
#[must_use]
pub fn is_guide_repo(repo: &GitHubRepo) -> bool {
    static GUIDE_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let short = repo.name.split('/').nth(1).unwrap_or("");
    let re_match = GUIDE_RE
        .get_or_init(|| {
            Regex::new(r"(?i)^(?:awesome(?:-|$)|freecodecamp$|build-your-own-x$|public-apis$|developer-roadmap$|computer-science$|the-book-of-secret-knowledge$)|(?:-roadmap|-tutorials?)$").ok()
        })
        .as_ref()
        .is_some_and(|re| re.is_match(short));
    re_match || repo.topics.iter().any(|t| t == "awesome-list")
}

/// Fetch GitHub repositories for Trending or Search boards (zero-login by default).
pub async fn fetch_github_board(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
    query: &GitHubQuery,
    pat: Option<&str>,
    now_ms: i64,
) -> Result<(Vec<GitHubRepo>, bool), IngestError> {
    let mut repos = if query.board == "trending" {
        let lang_path = if query.language.trim().is_empty() {
            String::new()
        } else {
            format!("/{}", encode_uri_component(&query.language.to_ascii_lowercase()))
        };
        let period = match query.period.as_str() {
            "weekly" | "monthly" => query.period.as_str(),
            _ => "daily",
        };
        let url = format!("https://github.com/trending{lang_path}?since={period}");
        let (_, html) = fetch_text(
            client,
            &url,
            limits,
            mode,
            vec![("Accept".to_string(), "text/html".to_string())],
        )
        .await?;
        (parse_github_trending(&html)?, false)
    } else {
        let terms = build_github_search_query(query, now_ms);
        let api_url = format!(
            "https://api.github.com/search/repositories?q={}&sort=stars&order=desc&per_page=60",
            encode_uri_component(&terms)
        );
        let mut headers = vec![("Accept".to_string(), "application/vnd.github+json".to_string())];
        if let Some(token) = pat.filter(|t| !t.trim().is_empty()) {
            headers.push(("Authorization".to_string(), format!("Bearer {}", token.trim())));
        }
        match fetch_json(client, &api_url, limits, mode, headers).await {
            Ok((_, val)) => (parse_github_search(&val, false)?, false),
            Err(_) => {
                let web_url = format!(
                    "https://github.com/search?q={}&type=repositories&s=stars&o=desc",
                    encode_uri_component(&terms)
                );
                let (_, val) = fetch_json(
                    client,
                    &web_url,
                    limits,
                    mode,
                    vec![("Accept".to_string(), "application/json".to_string())],
                )
                .await?;
                (parse_github_search(&val, true)?, true)
            }
        }
    };

    repos.0.retain(|r| {
        if r.stars < query.min_stars {
            return false;
        }
        if query.hide_guides && is_guide_repo(r) {
            return false;
        }
        true
    });
    if query.board != "trending" {
        repos.0.sort_by_key(|a| std::cmp::Reverse(a.stars));
    }
    Ok(repos)
}

/// Fetch repository releases Atom feed (zero-login).
pub async fn fetch_github_releases(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
    repo_name: &str,
) -> Result<Vec<GitHubRelease>, IngestError> {
    if !is_valid_repo_name(repo_name) {
        return Err(IngestError::Parse("无效的 GitHub 仓库".to_string()));
    }
    let url = format!("{}/releases.atom", github_repo_url(repo_name));
    let (_, xml) = fetch_text(client, &url, limits, mode, vec![]).await?;
    parse_github_releases(&xml, repo_name)
}

/// Fetch repository README (raw GitHub Markdown with HTML fallback, zero-login).
pub async fn fetch_github_readme(
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
    repo: &GitHubRepo,
) -> Result<GitHubReadme, IngestError> {
    if !is_valid_repo_name(&repo.name) {
        return Err(IngestError::Parse("无效的 GitHub 仓库".to_string()));
    }
    let branch = repo.branch.as_deref().unwrap_or("HEAD");
    let base = format!("https://raw.githubusercontent.com/{}/{}/", repo.name, branch);
    for filename in ["README.md", "readme.md", "README.rst"] {
        let raw_url = format!("{base}{filename}");
        if let Ok((resp, text)) = fetch_text(client, &raw_url, limits, mode, vec![]).await {
            let (blocks, images) = parse_github_markdown(&text, resp.final_url.as_str());
            if !blocks.is_empty() {
                return Ok(GitHubReadme {
                    blocks,
                    images,
                    source: resp.final_url.as_str().to_string(),
                });
            }
        }
    }
    Err(IngestError::EmptyFeed("此仓库没有可读取的 README".to_string()))
}
