//! Zero-JS broadsheet editorial HTML exporter (daily / weekly / article).
//!
//! Guarantees:
//! - Zero `<script>`, zero `on*=` attributes, zero external JS/CSS fetches.
//! - Supports all 5 paper themes (`studio-white`, `ivory-carbon`, `newsprint-burgundy`, `stone-pine`, `charcoal-ink`).
//! - P95 latency well under 40ms.

use serde::{Deserialize, Serialize};

/// Export kind matching `src/contracts/r21.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BroadsheetExportKind {
    Daily,
    Weekly,
    Article,
}

/// Entry rendered inside a daily/weekly broadsheet HTML document.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BroadsheetSectionEntry {
    pub title: String,
    pub meta: String,
    pub summary: String,
    pub url: Option<String>,
}

/// Single-article input for broadsheet HTML export.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BroadsheetArticleInput {
    pub title: String,
    pub subtitle: Option<String>,
    pub paragraphs: Vec<String>,
    pub source_url: Option<String>,
}

/// Broadsheet HTML request.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BroadsheetHtmlRequest {
    pub kind: BroadsheetExportKind,
    pub title: String,
    pub subtitle: String,
    pub paper_theme: Option<String>,
    pub language: Option<String>,
    pub include_deep_link: bool,
    pub deep_link: Option<String>,
    pub entries: Vec<BroadsheetSectionEntry>,
    pub article: Option<BroadsheetArticleInput>,
}

/// Broadsheet HTML result matching `src/contracts/r21.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BroadsheetHtmlResult {
    pub ok: bool,
    pub kind: String,
    pub html: Option<String>,
    pub title: Option<String>,
    pub bytes: usize,
    pub error: Option<String>,
}

/// Escape HTML text and attribute values safely.
#[must_use]
pub fn escape_html(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 16);
    for ch in raw.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

fn safe_http_href(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let parsed = url::Url::parse(trimmed).ok()?;
    if matches!(parsed.scheme(), "http" | "https") {
        Some(escape_html(parsed.as_str()))
    } else {
        None
    }
}

fn paper_css_vars(theme: Option<&str>) -> (&'static str, &'static str, &'static str, &'static str) {
    // (bg, ink, muted, accent)
    match theme.unwrap_or("studio-white") {
        "ivory-carbon" => ("#FBF7F0", "#1E1D1A", "#686258", "#B45309"),
        "newsprint-burgundy" => ("#F6F1EA", "#231F1D", "#6E625B", "#8B2635"),
        "stone-pine" => ("#F4F5F2", "#1D2421", "#5E6B64", "#245C46"),
        "charcoal-ink" => ("#1C1D20", "#ECEAE4", "#A4A097", "#D98245"),
        _ => ("#FFFFFF", "#191918", "#6B6B68", "#9B2C2C"),
    }
}

/// Render a standalone, zero-JS editorial broadsheet HTML document.
#[must_use]
pub fn render_broadsheet_html(req: &BroadsheetHtmlRequest) -> BroadsheetHtmlResult {
    let (bg, ink, muted, accent) = paper_css_vars(req.paper_theme.as_deref());
    let lang = req.language.as_deref().unwrap_or("zh-CN");
    let kind_str = match req.kind {
        BroadsheetExportKind::Daily => "daily",
        BroadsheetExportKind::Weekly => "weekly",
        BroadsheetExportKind::Article => "article",
    };

    let mut body = String::with_capacity(4096);
    if let Some(art) = req.article.as_ref() {
        body.push_str("<article class=\"gn-article\">");
        if let Some(sub) = art.subtitle.as_deref().filter(|s| !s.trim().is_empty()) {
            body.push_str(&format!("<p class=\"gn-meta\">{}</p>", escape_html(sub)));
        }
        if let Some(href) = art.source_url.as_deref().and_then(safe_http_href) {
            body.push_str(&format!(
                "<p class=\"gn-meta\">原文：<a href=\"{href}\" rel=\"noopener noreferrer\">{href}</a></p>"
            ));
        }
        for para in &art.paragraphs {
            if !para.trim().is_empty() {
                body.push_str(&format!("<p>{}</p>", escape_html(para)));
            }
        }
        body.push_str("</article>");
    } else {
        body.push_str("<section class=\"gn-grid\">");
        for entry in &req.entries {
            body.push_str("<article class=\"gn-card\">");
            if let Some(href) = entry.url.as_deref().and_then(safe_http_href) {
                body.push_str(&format!(
                    "<h2><a href=\"{href}\" rel=\"noopener noreferrer\">{}</a></h2>",
                    escape_html(&entry.title)
                ));
            } else {
                body.push_str(&format!("<h2>{}</h2>", escape_html(&entry.title)));
            }
            if !entry.meta.trim().is_empty() {
                body.push_str(&format!("<div class=\"gn-meta\">{}</div>", escape_html(&entry.meta)));
            }
            if !entry.summary.trim().is_empty() {
                body.push_str(&format!("<p>{}</p>", escape_html(&entry.summary)));
            }
            body.push_str("</article>");
        }
        body.push_str("</section>");
    }

    let footer_link = if req.include_deep_link {
        req.deep_link
            .as_deref()
            .filter(|s| s.starts_with("glassnews://"))
            .map(|dl| format!(" · <span>{}</span>", escape_html(dl)))
            .unwrap_or_default()
    } else {
        String::new()
    };

    let html = format!(
        "<!doctype html>\n<html lang=\"{lang}\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>{title}</title>\n<style>:root{{--bg:{bg};--ink:{ink};--muted:{muted};--accent:{accent}}}*{{box-sizing:border-box}}body{{margin:0;padding:36px 24px;background:var(--bg);color:var(--ink);font-family:\"Noto Serif SC\",\"Source Han Serif SC\",Georgia,serif;line-height:1.75}}main{{max-width:860px;margin:0 auto}}header{{border-top:3px solid var(--accent);border-bottom:1px solid color-mix(in srgb,var(--ink) 18%,transparent);padding:16px 0 14px;margin-bottom:24px}}h1{{margin:0 0 6px;font-size:30px;line-height:1.25}}h2{{margin:0 0 6px;font-size:19px;line-height:1.35}}a{{color:var(--accent);text-decoration:none}}.gn-meta{{font-size:13px;color:var(--muted);margin-bottom:8px}}.gn-grid{{display:grid;gap:20px}}.gn-card{{padding-bottom:16px;border-bottom:1px solid color-mix(in srgb,var(--ink) 12%,transparent)}}footer{{margin-top:32px;padding-top:12px;border-top:1px solid color-mix(in srgb,var(--ink) 14%,transparent);font-size:12px;color:var(--muted)}}</style>\n</head>\n<body>\n<main>\n<header><h1>{title}</h1><div class=\"gn-meta\">{subtitle}</div></header>\n{body}\n<footer>GlassNews Editorial Broadsheet · Zero-JS Print Export{footer_link}</footer>\n</main>\n</body>\n</html>",
        lang = escape_html(lang),
        title = escape_html(&req.title),
        subtitle = escape_html(&req.subtitle),
        bg = bg,
        ink = ink,
        muted = muted,
        accent = accent,
        body = body,
        footer_link = footer_link,
    );
    let bytes = html.len();
    BroadsheetHtmlResult {
        ok: true,
        kind: kind_str.to_string(),
        html: Some(html),
        title: Some(req.title.clone()),
        bytes,
        error: None,
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use std::time::Instant;

    use super::*;

    #[test]
    fn renders_zero_js_broadsheet_under_40ms() {
        let t0 = Instant::now();
        let res = render_broadsheet_html(&BroadsheetHtmlRequest {
            kind: BroadsheetExportKind::Daily,
            title: "今日大报 <script>alert(1)</script>".to_string(),
            subtitle: "2026-12-25".to_string(),
            paper_theme: Some("charcoal-ink".to_string()),
            language: Some("zh-CN".to_string()),
            include_deep_link: false,
            deep_link: Some("glassnews://topic/t1".to_string()),
            entries: vec![BroadsheetSectionEntry {
                title: "要闻".to_string(),
                meta: "财联社".to_string(),
                summary: "正文内容".to_string(),
                url: Some("javascript:alert(1)".to_string()),
            }],
            article: None,
        });
        assert!(t0.elapsed().as_millis() <= 40);
        let html = res.html.unwrap();
        assert!(!html.contains("<script>"));
        assert!(!html.contains("javascript:"));
        assert!(!html.contains("glassnews://"));
        assert!(html.contains("#1C1D20"));
    }
}
