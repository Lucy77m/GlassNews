//! R20 Declarative scriptless Web Watch engine.
//!
//! Fetches public HTML via `gn-net` SSRF-verified `RoutingClient`, strips active
//! content (`<script>`, `<iframe>`, `<form>`, `on*=` handlers, `javascript:` links,
//! `<meta http-equiv="refresh">`), infers or applies CSS selectors via `dom_query`,
//! and normalizes extracted entries under R17 `TrustedTimestamp` rules.

use std::collections::HashSet;
use std::time::Duration;

use dom_smoothie::dom_query::{Document, NodeRef};
use gn_domain::{parse_public_url_syntax, TimePolicy, TrustedTimestamp};
use gn_net::{FetchLimits, RequestOptions, RouteMode, RoutingClient, MAX_REDIRECTS};
use serde::{Deserialize, Serialize};
use url::Url;

use crate::m1_grouping::detect_ai_circle_metadata;
use crate::model::{NormalizedFeedItem, SourceCategory};
use crate::sources::helpers::{decode_response_text, fetch_ok, now_unix_ms, sha256_hex};

const WEB_WATCH_MAX_BYTES: usize = 2 * 1024 * 1024;
const WEB_WATCH_TIMEOUT: Duration = Duration::from_secs(12);
const MAX_PREVIEW_NODES: usize = 240;
const MAX_EXTRACTED_ITEMS: usize = 60;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebWatchStrippedCounts {
    pub scripts: usize,
    pub iframes: usize,
    pub forms: usize,
    pub event_attrs: usize,
    pub unsafe_links: usize,
    pub meta_refresh: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SanitizedPreviewNode {
    pub tag: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub href: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub src: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub class_name_hint: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub candidate_index: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub picker_path: Option<String>,
    pub children: Vec<SanitizedPreviewNode>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectorRecipe {
    pub version: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page_url: Option<String>,
    pub item_selector: String,
    pub title_selector: String,
    pub link_selector: String,
    pub summary_selector: String,
    pub date_selector: String,
    pub confidence: f64,
    pub matched_count: usize,
    pub total_candidates: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebWatchPreviewResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub final_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub nodes: Vec<SanitizedPreviewNode>,
    pub item_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inferred_recipe: Option<SelectorRecipe>,
    pub stripped_counts: WebWatchStrippedCounts,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bytes: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebWatchSelectorTestItem {
    pub title: String,
    pub link: String,
    pub summary: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebWatchSelectorTestResult {
    pub ok: bool,
    pub item_selector: String,
    pub title_selector: String,
    pub link_selector: String,
    pub summary_selector: String,
    pub date_selector: String,
    pub matched_count: usize,
    pub total_candidates: usize,
    pub coverage: f64,
    pub items: Vec<WebWatchSelectorTestItem>,
    pub warnings: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recipe: Option<SelectorRecipe>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn is_allowed_preview_tag(tag: &str) -> bool {
    matches!(
        tag,
        "div"
            | "article"
            | "li"
            | "section"
            | "a"
            | "span"
            | "h1"
            | "h2"
            | "h3"
            | "h4"
            | "p"
            | "time"
            | "img"
            | "ul"
            | "ol"
    )
}

fn clean_text(raw: &str) -> String {
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn resolve_safe_http_url(base: &Url, raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("javascript:")
        || lower.starts_with("data:")
        || lower.starts_with("vbscript:")
        || lower.starts_with("file:")
        || lower.starts_with("blob:")
    {
        return None;
    }
    let joined = base.join(trimmed).ok()?;
    let candidate = joined.as_str();
    if parse_public_url_syntax(candidate).is_ok() {
        Some(candidate.to_string())
    } else {
        None
    }
}

fn first_class_hint(node: &NodeRef<'_>) -> Option<String> {
    let raw = node.attr("class")?;
    raw.split_whitespace()
        .find(|c| {
            !c.is_empty()
                && c.len() <= 40
                && c.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        })
        .map(ToOwned::to_owned)
}

fn build_picker_path(node: &NodeRef<'_>) -> String {
    let mut parts = Vec::new();
    let mut cur = Some(*node);
    let mut depth = 0;
    while let Some(n) = cur {
        if depth >= 4 {
            break;
        }
        if let Some(name) = n.node_name() {
            let tag = name.to_ascii_lowercase();
            if tag == "html" || tag == "body" || tag == "#document" {
                break;
            }
            if let Some(cls) = first_class_hint(&n) {
                parts.push(format!("{tag}.{cls}"));
            } else {
                parts.push(tag);
            }
            depth += 1;
        }
        cur = n.parent();
    }
    parts.reverse();
    if parts.is_empty() {
        "article".to_string()
    } else {
        parts.join(" > ")
    }
}

fn count_and_strip_unsafe(doc: &Document) -> WebWatchStrippedCounts {
    let mut counts = WebWatchStrippedCounts::default();
    let scripts = doc.select("script, noscript, style");
    counts.scripts = scripts.length();
    scripts.remove();

    let iframes = doc.select("iframe, frame, frameset, object, embed");
    counts.iframes = iframes.length();
    iframes.remove();

    let forms = doc.select("form");
    counts.forms = forms.length();
    forms.remove();

    let meta_refresh = doc.select("meta[http-equiv]");
    for m in meta_refresh.iter() {
        if m.attr("http-equiv")
            .is_some_and(|v| v.eq_ignore_ascii_case("refresh"))
        {
            counts.meta_refresh += 1;
            m.remove();
        }
    }

    for el in doc.select("*").iter() {
        let attrs = el.attrs();
        for attr in attrs {
            let name = attr.name.local.to_string().to_ascii_lowercase();
            let val = attr.value.to_string();
            if name.starts_with("on") {
                counts.event_attrs += 1;
                el.remove_attr(&name);
            } else if (name == "href" || name == "src")
                && (val.trim().to_ascii_lowercase().starts_with("javascript:")
                    || val.trim().to_ascii_lowercase().starts_with("data:")
                    || val.trim().to_ascii_lowercase().starts_with("vbscript:"))
            {
                counts.unsafe_links += 1;
                el.remove_attr(&name);
            }
        }
    }
    counts
}

fn build_preview_tree(
    node: NodeRef<'_>,
    base: &Url,
    depth: usize,
    budget: &mut usize,
    candidate_counter: &mut usize,
) -> Option<SanitizedPreviewNode> {
    if *budget == 0 || depth > 5 {
        return None;
    }
    let tag = node.node_name()?.to_ascii_lowercase();
    if !is_allowed_preview_tag(&tag) {
        return None;
    }
    *budget = budget.saturating_sub(1);

    let text = clean_text(&node.text());
    let text_opt = if text.is_empty() {
        None
    } else {
        Some(text.chars().take(180).collect())
    };
    let href = node
        .attr("href")
        .and_then(|raw| resolve_safe_http_url(base, &raw));
    let src = node
        .attr("src")
        .and_then(|raw| resolve_safe_http_url(base, &raw));
    let class_name_hint = first_class_hint(&node);
    let picker_path = Some(build_picker_path(&node));
    let candidate_index = if tag == "a" && href.is_some() && text_opt.is_some() {
        let idx = *candidate_counter;
        *candidate_counter += 1;
        Some(idx)
    } else {
        None
    };

    let mut children = Vec::new();
    for child in node.children() {
        if *budget == 0 || children.len() >= 40 {
            break;
        }
        if let Some(built) = build_preview_tree(child, base, depth + 1, budget, candidate_counter) {
            children.push(built);
        }
    }

    if text_opt.is_none() && href.is_none() && children.is_empty() {
        return None;
    }

    Some(SanitizedPreviewNode {
        tag,
        text: text_opt,
        href,
        src,
        class_name_hint,
        candidate_index,
        picker_path,
        children,
    })
}

/// Preview and sanitize raw HTML for the declarative scriptless Web Watch editor.
#[must_use]
pub fn preview_web_watch_html(html: &str, page_url: &str) -> WebWatchPreviewResult {
    let Ok(base) = Url::parse(page_url) else {
        return WebWatchPreviewResult {
            ok: false,
            page_url: Some(page_url.to_string()),
            final_url: None,
            title: None,
            nodes: Vec::new(),
            item_count: 0,
            inferred_recipe: None,
            stripped_counts: WebWatchStrippedCounts::default(),
            bytes: Some(html.len()),
            error: Some("INVALID_PAGE_URL".to_string()),
        };
    };
    let doc = Document::from(html);
    let title = {
        let t = clean_text(&doc.select("title").text());
        if t.is_empty() {
            None
        } else {
            Some(t)
        }
    };
    let stripped_counts = count_and_strip_unsafe(&doc);

    let mut nodes = Vec::new();
    let mut budget = MAX_PREVIEW_NODES;
    let mut candidate_counter = 0_usize;
    let root = doc.select("main, article, body");
    if let Some(first) = root.nodes().first() {
        for child in first.children() {
            if budget == 0 || nodes.len() >= 60 {
                break;
            }
            if let Some(built) =
                build_preview_tree(child, &base, 0, &mut budget, &mut candidate_counter)
            {
                nodes.push(built);
            }
        }
    }

    let inferred = infer_web_watch_selectors_from_html(html, page_url, &[]);
    let inferred_recipe = inferred.recipe.clone();
    let item_count = inferred.matched_count;

    WebWatchPreviewResult {
        ok: true,
        page_url: Some(page_url.to_string()),
        final_url: Some(page_url.to_string()),
        title,
        nodes,
        item_count,
        inferred_recipe,
        stripped_counts,
        bytes: Some(html.len()),
        error: None,
    }
}

/// Apply declarative CSS selectors against raw HTML and extract verified items.
#[must_use]
pub fn test_web_watch_selectors_html(
    html: &str,
    page_url: &str,
    item_selector: &str,
    title_selector: &str,
    link_selector: &str,
    summary_selector: &str,
    date_selector: &str,
) -> WebWatchSelectorTestResult {
    let base = match Url::parse(page_url) {
        Ok(u) => u,
        Err(err) => {
            return WebWatchSelectorTestResult {
                ok: false,
                item_selector: item_selector.to_string(),
                title_selector: title_selector.to_string(),
                link_selector: link_selector.to_string(),
                summary_selector: summary_selector.to_string(),
                date_selector: date_selector.to_string(),
                matched_count: 0,
                total_candidates: 0,
                coverage: 0.0,
                items: Vec::new(),
                warnings: Vec::new(),
                recipe: None,
                error: Some(format!("INVALID_PAGE_URL: {err}")),
            };
        }
    };
    let item_sel = item_selector.trim();
    if item_sel.is_empty() {
        return WebWatchSelectorTestResult {
            ok: false,
            item_selector: String::new(),
            title_selector: title_selector.to_string(),
            link_selector: link_selector.to_string(),
            summary_selector: summary_selector.to_string(),
            date_selector: date_selector.to_string(),
            matched_count: 0,
            total_candidates: 0,
            coverage: 0.0,
            items: Vec::new(),
            warnings: Vec::new(),
            recipe: None,
            error: Some("EMPTY_ITEM_SELECTOR".to_string()),
        };
    }

    let doc = Document::from(html);
    let _ = count_and_strip_unsafe(&doc);
    let candidates = doc.select(item_sel);
    let total_candidates = candidates.length();
    let title_sel = title_selector.trim();
    let link_sel = link_selector.trim();
    let summary_sel = summary_selector.trim();
    let date_sel = date_selector.trim();

    let mut items = Vec::new();
    let mut seen_links = HashSet::new();
    let mut warnings = Vec::new();

    for container in candidates.iter() {
        if items.len() >= MAX_EXTRACTED_ITEMS {
            break;
        }
        let title_text = if title_sel.is_empty() || title_sel == ":scope" {
            clean_text(&container.text())
        } else {
            clean_text(&container.select(title_sel).first().text())
        };

        let link_raw = if link_sel.is_empty() || link_sel == ":scope" {
            container
                .attr("href")
                .or_else(|| container.select("a[href]").first().attr("href"))
        } else {
            container
                .select(link_sel)
                .first()
                .attr("href")
                .or_else(|| container.attr("href"))
        };
        let Some(link_attr) = link_raw else {
            continue;
        };
        let Some(resolved_link) = resolve_safe_http_url(&base, &link_attr) else {
            continue;
        };
        if title_text.chars().count() < 2 || !seen_links.insert(resolved_link.clone()) {
            continue;
        }

        let summary = if summary_sel.is_empty() {
            String::new()
        } else {
            clean_text(&container.select(summary_sel).first().text())
                .chars()
                .take(400)
                .collect()
        };
        let date = if date_sel.is_empty() {
            None
        } else {
            let dnode = container.select(date_sel).first();
            let raw_d = dnode
                .attr("datetime")
                .map(|s| s.to_string())
                .unwrap_or_else(|| clean_text(&dnode.text()));
            let cleaned = clean_text(&raw_d);
            if cleaned.is_empty() {
                None
            } else {
                Some(cleaned)
            }
        };

        items.push(WebWatchSelectorTestItem {
            title: title_text.chars().take(240).collect(),
            link: resolved_link,
            summary,
            date,
        });
    }

    let matched_count = items.len();
    let coverage = if total_candidates > 0 {
        (matched_count as f64) / (total_candidates as f64)
    } else {
        0.0
    };
    if total_candidates == 0 {
        warnings.push("选择器未命中任何列表节点".to_string());
    } else if matched_count == 0 {
        warnings.push("命中了容器节点，但未提取到合法公网标题与链接".to_string());
    }

    let recipe = Some(SelectorRecipe {
        version: 1,
        page_url: Some(page_url.to_string()),
        item_selector: item_sel.to_string(),
        title_selector: title_sel.to_string(),
        link_selector: link_sel.to_string(),
        summary_selector: summary_sel.to_string(),
        date_selector: date_sel.to_string(),
        confidence: (coverage * 0.8 + (matched_count.min(10) as f64) * 0.02).min(1.0),
        matched_count,
        total_candidates,
    });

    WebWatchSelectorTestResult {
        ok: true,
        item_selector: item_sel.to_string(),
        title_selector: title_sel.to_string(),
        link_selector: link_sel.to_string(),
        summary_selector: summary_sel.to_string(),
        date_selector: date_sel.to_string(),
        matched_count,
        total_candidates,
        coverage,
        items,
        warnings,
        recipe,
        error: None,
    }
}

/// Infer best declarative CSS selectors from optional 1/2 user point paths or common article containers.
#[must_use]
pub fn infer_web_watch_selectors_from_html(
    html: &str,
    page_url: &str,
    point_paths: &[String],
) -> WebWatchSelectorTestResult {
    let mut candidate_selectors: Vec<(&str, &str, &str, &str, &str)> = Vec::new();
    let mut dynamic_candidates: Vec<String> = Vec::new();
    for path in point_paths {
        let trimmed = path.trim();
        if !trimmed.is_empty() {
            // If user clicked an `a` inside a list item, climb to parent container if present.
            if let Some((parent, _)) = trimmed.rsplit_once(" > ") {
                dynamic_candidates.push(parent.to_string());
            }
            dynamic_candidates.push(trimmed.to_string());
        }
    }

    let mut best: Option<WebWatchSelectorTestResult> = None;
    for sel in &dynamic_candidates {
        let res = test_web_watch_selectors_html(html, page_url, sel, "a, h2, h3", "a", "p", "time");
        if res.matched_count >= 2
            && best
                .as_ref()
                .is_none_or(|b| res.matched_count > b.matched_count)
        {
            best = Some(res);
        }
    }
    if let Some(found) = best {
        return found;
    }

    candidate_selectors.extend([
        ("article", "h2, h3, a", "a[href]", "p", "time"),
        ("li", "a", "a[href]", "p, span", "time"),
        (".post, .item, .entry, .card", "h2, h3, a", "a[href]", "p", "time"),
        ("div > h2, div > h3", "a", "a[href]", "", ""),
    ]);

    for (item_s, title_s, link_s, sum_s, date_s) in candidate_selectors {
        let res =
            test_web_watch_selectors_html(html, page_url, item_s, title_s, link_s, sum_s, date_s);
        if best
            .as_ref()
            .is_none_or(|b| res.matched_count > b.matched_count)
        {
            best = Some(res);
        }
    }

    best.unwrap_or_else(|| {
        test_web_watch_selectors_html(html, page_url, "article", "a", "a", "p", "time")
    })
}

/// Fetch a public web page via `RoutingClient` (SSRF-guarded) and return a sanitized preview.
pub async fn fetch_web_watch_preview(
    client: &RoutingClient,
    page_url: &str,
    route: RouteMode,
) -> WebWatchPreviewResult {
    let limits = FetchLimits::new(WEB_WATCH_MAX_BYTES, MAX_REDIRECTS, WEB_WATCH_TIMEOUT);
    let opts = RequestOptions::get_with_headers(Vec::new());
    match fetch_ok(client, page_url, &limits, route, &opts).await {
        Ok(resp) => {
            let html = decode_response_text(&resp.bytes, resp.content_type.as_deref());
            let mut result = preview_web_watch_html(&html, resp.final_url.as_str());
            result.page_url = Some(page_url.to_string());
            result.final_url = Some(resp.final_url.as_str().to_string());
            result
        }
        Err(err) => WebWatchPreviewResult {
            ok: false,
            page_url: Some(page_url.to_string()),
            final_url: None,
            title: None,
            nodes: Vec::new(),
            item_count: 0,
            inferred_recipe: None,
            stripped_counts: WebWatchStrippedCounts::default(),
            bytes: None,
            error: Some(err.to_string()),
        },
    }
}

/// Fetch and extract normalized feed items for a configured web watch source.
#[allow(clippy::too_many_arguments)]
pub async fn sync_web_watch_source(
    client: &RoutingClient,
    watch_id: &str,
    watch_name: &str,
    page_url: &str,
    item_selector: &str,
    title_selector: &str,
    link_selector: &str,
    summary_selector: &str,
    date_selector: &str,
    category: &str,
    region: &str,
    route: RouteMode,
) -> Result<Vec<NormalizedFeedItem>, String> {
    let limits = FetchLimits::new(WEB_WATCH_MAX_BYTES, MAX_REDIRECTS, WEB_WATCH_TIMEOUT);
    let opts = RequestOptions::get_with_headers(Vec::new());
    let resp = fetch_ok(client, page_url, &limits, route, &opts)
        .await
        .map_err(|e| e.to_string())?;
    let html = decode_response_text(&resp.bytes, resp.content_type.as_deref());
    let tested = test_web_watch_selectors_html(
        &html,
        resp.final_url.as_str(),
        item_selector,
        title_selector,
        link_selector,
        summary_selector,
        date_selector,
    );
    if !tested.ok {
        return Err(tested
            .error
            .unwrap_or_else(|| "WEB_WATCH_EXTRACT_FAILED".to_string()));
    }

    let now_ms = now_unix_ms();
    let cat = parse_category(category);
    let tier = if region == "global" {
        "global"
    } else {
        "cn-direct"
    };
    let mut out = Vec::with_capacity(tested.items.len());
    for item in tested.items {
        let parsed_pub = item.date.as_deref().and_then(parse_date_string_ms);
        let trusted = TrustedTimestamp::resolve_single(
            TimePolicy::SourceDeclared,
            parsed_pub,
            now_ms,
            now_ms,
        );
        let content_hash = sha256_hex(
            format!("web-watch|{watch_id}|{}|{}", item.link, item.title).as_bytes(),
        );
        let id = format!("ww_{}", &content_hash[..16]);
        let ai_meta = detect_ai_circle_metadata(&format!("{} {}", item.title, item.summary), cat);
        out.push(NormalizedFeedItem {
            id,
            url: item.link,
            platform: "web-watch".to_string(),
            source_label: watch_name.to_string(),
            region: region.to_string(),
            network_tier: tier.to_string(),
            category: cat,
            title: item.title,
            excerpt: item.summary,
            author_handle: None,
            time_trust: trusted.time_trust(),
            published_at_ms: trusted.published_at_ms(),
            captured_at_ms: now_ms,
            rank_current: None,
            heat_raw: None,
            engagement_score: 40.0,
            external_id: Some(watch_id.to_string()),
            content_hash,
            raw_payload_json: "{}".to_string(),
            is_ai_related: ai_meta.is_ai_related,
            ai_tags: ai_meta.ai_tags,
        });
    }
    Ok(out)
}

fn parse_category(raw: &str) -> SourceCategory {
    match raw.trim() {
        "ai" => SourceCategory::Ai,
        "tech" => SourceCategory::Tech,
        "finance" => SourceCategory::Finance,
        "society" => SourceCategory::Society,
        "culture" => SourceCategory::Culture,
        "sports" => SourceCategory::Sports,
        _ => SourceCategory::Hot,
    }
}

fn parse_date_string_ms(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(dt) =
        time::OffsetDateTime::parse(trimmed, &time::format_description::well_known::Rfc3339)
    {
        return i64::try_from(dt.unix_timestamp_nanos() / 1_000_000).ok();
    }
    if let Ok(dt) =
        time::OffsetDateTime::parse(trimmed, &time::format_description::well_known::Rfc2822)
    {
        return i64::try_from(dt.unix_timestamp_nanos() / 1_000_000).ok();
    }
    // Simple YYYY-MM-DD fallback
    if trimmed.len() >= 10 {
        let prefix = &trimmed[..10];
        let normalized = format!("{prefix}T00:00:00Z");
        if let Ok(dt) =
            time::OffsetDateTime::parse(&normalized, &time::format_description::well_known::Rfc3339)
        {
            return i64::try_from(dt.unix_timestamp_nanos() / 1_000_000).ok();
        }
    }
    None
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn preview_strips_scripts_iframes_forms_and_unsafe_links() {
        let html = r#"
        <html><head><title>Tech Blog</title><meta http-equiv="refresh" content="0;url=https://evil.test"></head>
        <body>
          <script>alert(1)</script>
          <iframe src="https://evil.test"></iframe>
          <form action="/login"><input /></form>
          <main>
            <article class="post" onclick="steal()">
              <h2><a href="/news/1">Rust 2.0 Released</a></h2>
              <p>Fast and safe systems language.</p>
              <time datetime="2026-12-20T08:00:00Z">2026-12-20</time>
            </article>
            <article class="post">
              <h2><a href="javascript:alert(2)">Bad Link</a></h2>
            </article>
            <article class="post">
              <h2><a href="https://news.example.com/2">Second Story</a></h2>
              <p>Summary two.</p>
            </article>
          </main>
        </body></html>
        "#;

        let preview = preview_web_watch_html(html, "https://news.example.com/index.html");
        assert!(preview.ok);
        assert_eq!(preview.title.as_deref(), Some("Tech Blog"));
        assert_eq!(preview.stripped_counts.scripts, 1);
        assert_eq!(preview.stripped_counts.iframes, 1);
        assert_eq!(preview.stripped_counts.forms, 1);
        assert_eq!(preview.stripped_counts.event_attrs, 1);
        assert_eq!(preview.stripped_counts.unsafe_links, 1);
        assert_eq!(preview.stripped_counts.meta_refresh, 1);
        assert_eq!(preview.item_count, 2);

        let tested = test_web_watch_selectors_html(
            html,
            "https://news.example.com/index.html",
            "article.post",
            "h2 a",
            "h2 a",
            "p",
            "time",
        );
        assert!(tested.ok);
        assert_eq!(tested.matched_count, 2);
        assert_eq!(tested.items[0].link, "https://news.example.com/news/1");
        assert_eq!(tested.items[0].date.as_deref(), Some("2026-12-20T08:00:00Z"));
        assert_eq!(tested.items[1].link, "https://news.example.com/2");
    }
}
