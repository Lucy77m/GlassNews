//! Article full-text extraction via `dom_smoothie` (MIT Readability over
//! `html5ever` + `dom_query`), emitting strictly validated
//! [`SanitizedArticleBlock`] items and `http://gnimg.localhost/<token>` image
//! proxy references.

use std::collections::HashSet;
use std::sync::OnceLock;

use dom_smoothie::dom_query::{Document, NodeRef};
use dom_smoothie::{Config, Readability};
use gn_domain::{parse_public_url_syntax, SanitizedArticleBlock};
use gn_net::{token_for_url, FetchLimits, RequestOptions, RouteMode, RoutingClient};
use regex::Regex;
use serde::{Deserialize, Serialize};
use url::Url;

use crate::error::IngestError;
use crate::sources::helpers::{decode_response_text, fetch_ok, sha256_hex};

/// Hostnames known to require login for full article/post rendering.
const LOGIN_WALL_HOSTS: &[&str] = &[
    "weibo.com",
    "www.weibo.com",
    "s.weibo.com",
    "m.weibo.cn",
    "x.com",
    "www.x.com",
    "twitter.com",
    "www.twitter.com",
    "douyin.com",
    "www.douyin.com",
    "reddit.com",
    "www.reddit.com",
    "old.reddit.com",
];

/// Image URL discovered during article extraction and mapped to a `gnimg` token.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExtractedImageRef {
    pub token: String,
    pub proxy_url: String,
    pub original_url: String,
    pub alt: String,
}

/// Sanitized article extraction result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExtractedArticle {
    pub url_hash: String,
    pub canonical_url: String,
    pub title: String,
    pub byline: Option<String>,
    pub site_name: Option<String>,
    pub excerpt: Option<String>,
    pub blocks: Vec<SanitizedArticleBlock>,
    pub plain_text: String,
    pub images: Vec<ExtractedImageRef>,
    pub paywall_or_login_wall: bool,
    pub status: String,
    pub content_source: String,
}

/// Deterministic 24-hex-char article cache key matching `hashUrl` convention.
#[must_use]
pub fn hash_article_url(url: &str) -> String {
    let full = sha256_hex(url.trim().as_bytes());
    full[..24].to_string()
}

/// Whether `host` is a known login-walled domain (compliance: never crawl past login).
#[must_use]
pub fn is_login_wall_host(host: &str) -> bool {
    let lower = host.trim().to_ascii_lowercase();
    LOGIN_WALL_HOSTS.contains(&lower.as_str())
        || lower.ends_with(".weibo.com")
        || lower.ends_with(".weibo.cn")
        || lower.ends_with(".x.com")
}

/// Whether a final redirected URL indicates a login/verification gate.
#[must_use]
pub fn is_redirected_to_login_or_verify(final_url: &str) -> bool {
    let lower = final_url.to_ascii_lowercase();
    lower.contains("passport.")
        || lower.contains("/login")
        || lower.contains("/signin")
        || lower.contains("captcha")
        || lower.contains("/verify")
}

/// Detect common WAF / anti-bot / login challenge HTML shells.
#[must_use]
pub fn is_waf_challenge_html(html: &str) -> bool {
    let prefix: String = html.chars().take(6000).collect();
    let lower = prefix.to_ascii_lowercase();

    static TITLE_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let title = TITLE_RE
        .get_or_init(|| Regex::new(r"(?is)<title[^>]*>(.*?)</title>").ok())
        .as_ref()
        .and_then(|re| re.captures(&lower))
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().trim())
        .unwrap_or("");

    if title.contains("访问验证")
        || title.contains("安全验证")
        || title.contains("just a moment")
        || title.contains("access denied")
        || title.contains("请登录")
    {
        return true;
    }

    if (lower.contains("aliyun") && lower.contains("waf"))
        || lower.contains("renderwaf")
        || lower.contains("__waf")
    {
        return true;
    }

    let plain = crate::sources::helpers::decode_html_text(html);
    plain.chars().count() < 300
        && (lower.contains("waf")
            || lower.contains("captcha")
            || lower.contains("访问验证")
            || lower.contains("安全验证")
            || lower.contains("请先登录"))
}

fn clean_inline(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut prev_space = true;
    for ch in text.chars() {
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

fn clean_code(text: &str) -> String {
    text.chars()
        .filter(|&c| !(c.is_control() && !matches!(c, '\n' | '\r' | '\t')) && c != '\u{7f}')
        .collect::<String>()
        .replace('\u{00a0}', " ")
        .trim()
        .to_string()
}

fn is_tracking_pixel(node: &NodeRef<'_>, resolved_url: &str) -> bool {
    let w = node
        .attr("width")
        .and_then(|v| v.trim().parse::<u32>().ok());
    let h = node
        .attr("height")
        .and_then(|v| v.trim().parse::<u32>().ok());
    if matches!(w, Some(1..=2)) || matches!(h, Some(1..=2)) {
        return true;
    }
    let lower = resolved_url.to_ascii_lowercase();
    lower.contains("1x1")
        || lower.contains("pixel")
        || lower.contains("spacer")
        || lower.contains("beacon")
        || lower.contains("track.gif")
}

fn resolve_image_block(
    node: &NodeRef<'_>,
    base_url: &Url,
    images: &mut Vec<ExtractedImageRef>,
    seen_tokens: &mut HashSet<String>,
) -> Option<SanitizedArticleBlock> {
    let raw_src = node
        .attr("src")
        .or_else(|| node.attr("data-src"))
        .or_else(|| node.attr("data-original"))
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    if raw_src.is_empty() {
        return None;
    }
    let lower_src = raw_src.to_ascii_lowercase();
    if lower_src.starts_with("data:") || lower_src.starts_with("javascript:") {
        return None;
    }

    let resolved = base_url.join(&raw_src).ok()?.to_string();
    // Enforce SSRF public-URL syntax before exposing or caching any image URL.
    if parse_public_url_syntax(&resolved).is_err() {
        return None;
    }
    if is_tracking_pixel(node, &resolved) {
        return None;
    }

    let token = token_for_url(&resolved);
    let alt = clean_inline(&node.attr("alt").map(|s| s.to_string()).unwrap_or_default());
    let proxy_url = format!("http://gnimg.localhost/{token}");
    if seen_tokens.insert(token.clone()) {
        images.push(ExtractedImageRef {
            token: token.clone(),
            proxy_url,
            original_url: resolved,
            alt: alt.clone(),
        });
    }

    let block = SanitizedArticleBlock::Image {
        proxy_token: token,
        alt,
        caption: None,
    };
    block.validate().ok().map(|()| block)
}

fn is_block_tag(tag: &str) -> bool {
    matches!(
        tag,
        "p" | "div"
            | "section"
            | "article"
            | "h1"
            | "h2"
            | "h3"
            | "h4"
            | "h5"
            | "h6"
            | "ul"
            | "ol"
            | "blockquote"
            | "pre"
            | "figure"
            | "img"
    )
}

fn collect_img_descendants(
    node: &NodeRef<'_>,
    base_url: &Url,
    blocks: &mut Vec<SanitizedArticleBlock>,
    images: &mut Vec<ExtractedImageRef>,
    seen_tokens: &mut HashSet<String>,
) {
    for child in node.children() {
        if !child.is_element() {
            continue;
        }
        let tag = child
            .node_name()
            .map(|n| n.to_ascii_lowercase())
            .unwrap_or_default();
        if tag == "img" {
            if let Some(img) = resolve_image_block(&child, base_url, images, seen_tokens) {
                blocks.push(img);
            }
        } else {
            collect_img_descendants(&child, base_url, blocks, images, seen_tokens);
        }
    }
}

fn collect_blocks(
    node: &NodeRef<'_>,
    base_url: &Url,
    blocks: &mut Vec<SanitizedArticleBlock>,
    images: &mut Vec<ExtractedImageRef>,
    seen_tokens: &mut HashSet<String>,
) {
    if !node.is_element() {
        return;
    }
    let tag = node
        .node_name()
        .map(|n| n.to_ascii_lowercase())
        .unwrap_or_default();

    if matches!(tag.as_str(), "script" | "style" | "noscript" | "iframe" | "svg") {
        return;
    }

    match tag.as_str() {
        "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
            let text = clean_inline(&node.text());
            if !text.is_empty() {
                let level = if matches!(tag.as_str(), "h1" | "h2") { 2 } else { 3 };
                let block = SanitizedArticleBlock::Heading { level, text };
                if block.validate().is_ok() {
                    blocks.push(block);
                }
            }
        }
        "blockquote" => {
            let text = clean_inline(&node.text());
            if !text.is_empty() {
                let block = SanitizedArticleBlock::Blockquote {
                    text,
                    attribution: None,
                };
                if block.validate().is_ok() {
                    blocks.push(block);
                }
            }
        }
        "pre" => {
            let text = clean_code(&node.text());
            if !text.is_empty() {
                let block = SanitizedArticleBlock::Code {
                    language: None,
                    text,
                };
                if block.validate().is_ok() {
                    blocks.push(block);
                }
            }
        }
        "ul" | "ol" => {
            let mut items = Vec::new();
            for child in node.children() {
                if child.is_element()
                    && child
                        .node_name()
                        .is_some_and(|n| n.eq_ignore_ascii_case("li"))
                {
                    let item_text = clean_inline(&child.text());
                    if !item_text.is_empty() {
                        items.push(item_text);
                    }
                }
            }
            if !items.is_empty() {
                let block = SanitizedArticleBlock::List {
                    ordered: tag == "ol",
                    items,
                };
                if block.validate().is_ok() {
                    blocks.push(block);
                }
            }
        }
        "img" => {
            if let Some(img) = resolve_image_block(node, base_url, images, seen_tokens) {
                blocks.push(img);
            }
        }
        "figure" => {
            let mut caption = None;
            for child in node.children() {
                if child.is_element()
                    && child
                        .node_name()
                        .is_some_and(|n| n.eq_ignore_ascii_case("figcaption"))
                {
                    let c = clean_inline(&child.text());
                    if !c.is_empty() {
                        caption = Some(c);
                    }
                }
            }
            let before_len = blocks.len();
            collect_img_descendants(node, base_url, blocks, images, seen_tokens);
            if let Some(cap) = caption {
                if let Some(SanitizedArticleBlock::Image {
                    caption: ref mut slot,
                    ..
                }) = blocks.get_mut(before_len)
                {
                    *slot = Some(cap);
                } else if blocks.len() == before_len {
                    let block = SanitizedArticleBlock::Paragraph { text: cap };
                    if block.validate().is_ok() {
                        blocks.push(block);
                    }
                }
            }
        }
        "p" => {
            collect_img_descendants(node, base_url, blocks, images, seen_tokens);
            let text = clean_inline(&node.text());
            if !text.is_empty() {
                let block = SanitizedArticleBlock::Paragraph { text };
                if block.validate().is_ok() {
                    blocks.push(block);
                }
            }
        }
        _ => {
            let children = node.children();
            let has_block_children = children.iter().any(|c| {
                c.is_element()
                    && c.node_name()
                        .is_some_and(|n| is_block_tag(&n.to_ascii_lowercase()))
            });
            if has_block_children {
                for child in children {
                    if child.is_element() {
                        collect_blocks(&child, base_url, blocks, images, seen_tokens);
                    } else if child.is_text() {
                        let text = clean_inline(&child.text());
                        if text.chars().count() >= 12 {
                            let block = SanitizedArticleBlock::Paragraph { text };
                            if block.validate().is_ok() {
                                blocks.push(block);
                            }
                        }
                    }
                }
            } else {
                collect_img_descendants(node, base_url, blocks, images, seen_tokens);
                let text = clean_inline(&node.text());
                if !text.is_empty() {
                    let block = SanitizedArticleBlock::Paragraph { text };
                    if block.validate().is_ok() {
                        blocks.push(block);
                    }
                }
            }
        }
    }
}

/// Convert validated blocks into searchable plain text.
#[must_use]
pub fn blocks_to_plain_text(blocks: &[SanitizedArticleBlock]) -> String {
    let mut parts = Vec::new();
    for block in blocks {
        match block {
            SanitizedArticleBlock::Heading { text, .. }
            | SanitizedArticleBlock::Paragraph { text }
            | SanitizedArticleBlock::Code { text, .. } => parts.push(text.clone()),
            SanitizedArticleBlock::Blockquote { text, .. } => parts.push(text.clone()),
            SanitizedArticleBlock::List { items, .. } => parts.push(items.join("\n")),
            SanitizedArticleBlock::Image { alt, caption, .. } => {
                if let Some(cap) = caption {
                    parts.push(cap.clone());
                } else if !alt.is_empty() {
                    parts.push(alt.clone());
                }
            }
        }
    }
    parts.join("\n\n")
}

fn fallback_login_wall_article(
    canonical_url: &str,
    fallback_title: &str,
    fallback_excerpt: Option<&str>,
) -> ExtractedArticle {
    let mut blocks = Vec::new();
    if let Some(excerpt) = fallback_excerpt {
        let cleaned = clean_inline(excerpt);
        if !cleaned.is_empty() {
            let block = SanitizedArticleBlock::Paragraph { text: cleaned };
            if block.validate().is_ok() {
                blocks.push(block);
            }
        }
    }
    let plain_text = blocks_to_plain_text(&blocks);
    ExtractedArticle {
        url_hash: hash_article_url(canonical_url),
        canonical_url: canonical_url.to_string(),
        title: clean_inline(fallback_title),
        byline: None,
        site_name: None,
        excerpt: fallback_excerpt.map(clean_inline).filter(|s| !s.is_empty()),
        blocks,
        plain_text,
        images: Vec::new(),
        paywall_or_login_wall: true,
        status: "paywall_or_login_wall".to_string(),
        content_source: "login_wall_fallback".to_string(),
    }
}

/// Extract clean readable article blocks from an HTML string using
/// `dom_smoothie::Readability`.
pub fn extract_article_from_html(
    html: &str,
    canonical_url: &str,
    fallback_title: &str,
    fallback_excerpt: Option<&str>,
) -> Result<ExtractedArticle, IngestError> {
    if is_redirected_to_login_or_verify(canonical_url) || is_waf_challenge_html(html) {
        return Ok(fallback_login_wall_article(
            canonical_url,
            fallback_title,
            fallback_excerpt,
        ));
    }

    let base_url = Url::parse(canonical_url)
        .map_err(|err| IngestError::ArticleExtraction(format!("invalid article url: {err}")))?;

    let mut readability =
        Readability::new(html, Some(canonical_url), Some(Config::default())).map_err(|err| {
            IngestError::ArticleExtraction(format!("dom_smoothie init failed: {err}"))
        })?;

    let mut blocks = Vec::new();
    let mut images = Vec::new();
    let mut seen_tokens = HashSet::new();

    match readability.parse() {
        Ok(article) => {
            let content_doc = Document::from(article.content.as_ref());
            let body = content_doc.select("body");
            if let Some(root) = body.nodes().first() {
                for child in root.children() {
                    if child.is_element() {
                        collect_blocks(&child, &base_url, &mut blocks, &mut images, &mut seen_tokens);
                    }
                }
            }
            if blocks.is_empty() {
                let text = clean_inline(article.text_content.as_ref());
                if !text.is_empty() {
                    let block = SanitizedArticleBlock::Paragraph { text };
                    if block.validate().is_ok() {
                        blocks.push(block);
                    }
                }
            }
            let title = {
                let t = clean_inline(&article.title);
                if t.is_empty() {
                    clean_inline(fallback_title)
                } else {
                    t
                }
            };
            let plain_text = blocks_to_plain_text(&blocks);
            let status = if blocks.is_empty() { "partial" } else { "ok" };
            Ok(ExtractedArticle {
                url_hash: hash_article_url(canonical_url),
                canonical_url: canonical_url.to_string(),
                title,
                byline: article.byline.map(|s| clean_inline(&s)).filter(|s| !s.is_empty()),
                site_name: article
                    .site_name
                    .map(|s| clean_inline(&s))
                    .filter(|s| !s.is_empty()),
                excerpt: article
                    .excerpt
                    .map(|s| clean_inline(&s))
                    .filter(|s| !s.is_empty())
                    .or_else(|| fallback_excerpt.map(clean_inline).filter(|s| !s.is_empty())),
                blocks,
                plain_text,
                images,
                paywall_or_login_wall: false,
                status: status.to_string(),
                content_source: "dom_smoothie".to_string(),
            })
        }
        Err(_) => {
            // Fall back cleanly to public excerpt without faking full text.
            let mut fallback = fallback_login_wall_article(
                canonical_url,
                fallback_title,
                fallback_excerpt,
            );
            fallback.paywall_or_login_wall = false;
            fallback.status = if fallback.blocks.is_empty() {
                "failed".to_string()
            } else {
                "partial".to_string()
            };
            fallback.content_source = "excerpt_fallback".to_string();
            Ok(fallback)
        }
    }
}

/// Fetch an article URL via `gn-net` (full SSRF protection) and extract its
/// sanitized reading blocks.
pub async fn fetch_and_extract_article(
    client: &RoutingClient,
    raw_url: &str,
    fallback_title: &str,
    fallback_excerpt: Option<&str>,
    mode: RouteMode,
) -> Result<ExtractedArticle, IngestError> {
    let parsed = parse_public_url_syntax(raw_url).map_err(gn_net::NetError::from)?;
    if let Some(host) = parsed.host_str() {
        if is_login_wall_host(host) {
            return Ok(fallback_login_wall_article(
                parsed.as_str(),
                fallback_title,
                fallback_excerpt,
            ));
        }
    }

    let options = RequestOptions::get_with_headers(vec![
        (
            "Accept".to_string(),
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8".to_string(),
        ),
        ("Accept-Language".to_string(), "zh-CN,zh;q=0.9,en;q=0.8".to_string()),
    ]);
    let resp = fetch_ok(client, parsed.as_str(), &FetchLimits::html(), mode, &options).await?;
    let final_url = resp.final_url.as_str().to_string();
    if is_redirected_to_login_or_verify(&final_url) {
        return Ok(fallback_login_wall_article(
            &final_url,
            fallback_title,
            fallback_excerpt,
        ));
    }
    let html = decode_response_text(&resp.bytes, resp.content_type.as_deref());
    extract_article_from_html(&html, &final_url, fallback_title, fallback_excerpt)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use gn_domain::is_valid_proxy_token;

    use super::*;

    #[test]
    fn extracts_sanitized_blocks_and_rewrites_images_to_gnimg_tokens() {
        let html = r#"<!doctype html>
        <html lang="zh-CN">
          <head><title>国产芯片架构深度解析</title></head>
          <body>
            <article>
              <h1>国产芯片架构深度解析</h1>
              <p>这是一篇详尽的技术报道，介绍新一代芯片在推理吞吐和能效比方面的关键突破与量产进度。</p>
              <figure>
                <img src="/images/chip-die.png" alt="芯片封装照片" />
                <figcaption>实拍样品封装</figcaption>
              </figure>
              <img src="http://127.0.0.1/private.png" alt="blocked" />
              <img src="https://cdn.example.com/pixel.gif" width="1" height="1" alt="tracker" />
              <h2>核心亮点</h2>
              <ul>
                <li>片上缓存容量提升两倍，显著降低访存延迟。</li>
                <li>完整支持开源编译器工具链与量化推理。</li>
              </ul>
              <blockquote>架构师表示，未来三年重点在于软硬件协同优化。</blockquote>
              <script>alert('xss')</script>
            </article>
          </body>
        </html>"#;

        let extracted = extract_article_from_html(
            html,
            "https://news.example.com/articles/chip-2026",
            "Fallback Title",
            Some("Fallback excerpt"),
        )
        .unwrap();

        assert!(!extracted.paywall_or_login_wall);
        assert_eq!(extracted.status, "ok");
        assert!(!extracted.blocks.is_empty());
        assert!(!extracted.plain_text.contains("alert('xss')"));

        // Every emitted block must pass gn-domain strict validation.
        for block in &extracted.blocks {
            assert!(block.validate().is_ok());
        }

        // Only the public image survives; private 127.0.0.1 and 1x1 tracker are stripped.
        assert_eq!(extracted.images.len(), 1);
        assert_eq!(
            extracted.images[0].original_url,
            "https://news.example.com/images/chip-die.png"
        );
        assert!(is_valid_proxy_token(&extracted.images[0].token));
        assert_eq!(
            extracted.images[0].proxy_url,
            format!("http://gnimg.localhost/{}", extracted.images[0].token)
        );
    }

    #[test]
    fn detects_login_walls_and_waf_shells() {
        assert!(is_login_wall_host("s.weibo.com"));
        assert!(is_login_wall_host("www.douyin.com"));
        assert!(!is_login_wall_host("www.thepaper.cn"));
        assert!(is_redirected_to_login_or_verify(
            "https://passport.example.com/login?next=/"
        ));

        let waf_html = "<html><head><title>访问验证</title></head><body>请完成安全验证</body></html>";
        let res = extract_article_from_html(
            waf_html,
            "https://news.example.com/p/1",
            "原标题",
            Some("公开导语内容"),
        )
        .unwrap();
        assert!(res.paywall_or_login_wall);
        assert_eq!(res.status, "paywall_or_login_wall");
        assert_eq!(res.title, "原标题");
        assert_eq!(res.plain_text, "公开导语内容");
    }
}
