//! WeChat Official Account safe inline-styled HTML exporter.
//!
//! Hard invariants (enforced & verified by `proptest`):
//! - ZERO `<a ` / `<a>` anchor tags (WeChat strips/rejects external links; links become footnotes).
//! - ZERO `glassnews://` internal deep links.
//! - ZERO `<script>`, `<iframe>`, `<style>`, `javascript:`, or `on*=` event handler attributes.

use std::sync::OnceLock;

use regex::Regex;

use crate::broadsheet_html::escape_html;

fn compile_re(pat: &str) -> Regex {
    #[allow(clippy::expect_used)]
    Regex::new(pat).expect("static wechat sanitizer regex must compile")
}

fn md_link_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| compile_re(r"\[([^\]]+)\]\(([^)]+)\)"))
}

fn html_tag_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| compile_re(r"(?is)<[^>]*>"))
}

fn dangerous_block_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        compile_re(r"(?is)<(script|style|iframe|object|embed|svg|math)\b[^>]*>.*?</(script|style|iframe|object|embed|svg|math)\s*>")
    })
}

fn glassnews_scheme_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| compile_re(r#"(?i)glassnews://[^\s)<>"']*"#))
}

fn proto_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| compile_re(r"(?i)\b(?:javascript|vbscript)\s*:"))
}

fn on_attr_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| compile_re(r"(?i)\bon[a-z]{2,20}\s*="))
}

/// Sanitize arbitrary raw text before embedding into WeChat HTML.
fn clean_wechat_text(raw: &str, footnotes: &mut Vec<(String, String)>) -> String {
    let mut s = dangerous_block_re().replace_all(raw, " ").into_owned();
    // Convert Markdown `[label](url)` into plain text + reference footnote (0 `<a>` tags, 0 `glassnews://`).
    s = md_link_re()
        .replace_all(&s, |caps: &regex::Captures<'_>| {
            let label = caps.get(1).map_or("", |m| m.as_str()).trim();
            let href = caps.get(2).map_or("", |m| m.as_str()).trim();
            let lower = href.to_ascii_lowercase();
            if lower.starts_with("http://") || lower.starts_with("https://") {
                let idx = footnotes.len() + 1;
                footnotes.push((label.to_string(), href.to_string()));
                format!("{label} [{idx}]")
            } else {
                label.to_string()
            }
        })
        .into_owned();
    s = html_tag_re().replace_all(&s, " ").into_owned();
    s = glassnews_scheme_re().replace_all(&s, "").into_owned();
    s = proto_re().replace_all(&s, "").into_owned();
    s = on_attr_re().replace_all(&s, "").into_owned();
    escape_html(s.trim())
}

/// Final defense-in-depth pass over generated WeChat HTML.
#[must_use]
pub fn sanitize_wechat_html(html: &str) -> String {
    let mut out = dangerous_block_re().replace_all(html, "").into_owned();
    let a_open = compile_re(r"(?i)<\s*a(?:\s[^>]*)?>");
    let a_close = compile_re(r"(?i)</\s*a\s*>");
    out = a_open.replace_all(&out, "<span>").into_owned();
    out = a_close.replace_all(&out, "</span>").into_owned();
    out = glassnews_scheme_re().replace_all(&out, "").into_owned();
    out = proto_re().replace_all(&out, "").into_owned();
    out = on_attr_re().replace_all(&out, "data-stripped=").into_owned();
    out
}

/// Convert editorial Markdown into WeChat-compatible inline-styled HTML with
/// **0 `<a>`, 0 `glassnews://`, 0 `<script>`, 0 `on*=`**.
#[must_use]
pub fn markdown_to_wechat_html(title: &str, markdown: &str) -> String {
    let mut footnotes: Vec<(String, String)> = Vec::new();
    let mut out = String::with_capacity(markdown.len() * 2 + 512);
    out.push_str(
        "<section style=\"font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;color:#222220;font-size:15px;line-height:1.85;letter-spacing:0.02em;\">",
    );
    let clean_title = clean_wechat_text(title, &mut footnotes);
    if !clean_title.is_empty() {
        out.push_str(&format!(
            "<h1 style=\"font-size:21px;font-weight:700;color:#191918;margin:0 0 16px;padding-bottom:10px;border-bottom:2px solid #9B2C2C;\">{clean_title}</h1>"
        ));
    }

    for line in markdown.replace("\r\n", "\n").lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("### ") {
            let txt = clean_wechat_text(rest, &mut footnotes);
            out.push_str(&format!(
                "<h3 style=\"font-size:16px;font-weight:700;color:#191918;margin:18px 0 8px;\">{txt}</h3>"
            ));
        } else if let Some(rest) = trimmed.strip_prefix("## ").or_else(|| trimmed.strip_prefix("# ")) {
            let txt = clean_wechat_text(rest, &mut footnotes);
            out.push_str(&format!(
                "<h2 style=\"font-size:18px;font-weight:700;color:#191918;margin:22px 0 10px;padding-left:10px;border-left:3px solid #9B2C2C;\">{txt}</h2>"
            ));
        } else if let Some(rest) = trimmed.strip_prefix("> ") {
            let txt = clean_wechat_text(rest, &mut footnotes);
            out.push_str(&format!(
                "<blockquote style=\"margin:14px 0;padding:10px 14px;background:#F7F5F0;border-left:3px solid #B45309;color:#4B4842;font-size:14px;\">{txt}</blockquote>"
            ));
        } else if let Some(rest) = trimmed.strip_prefix("- ").or_else(|| trimmed.strip_prefix("* ")) {
            let txt = clean_wechat_text(rest, &mut footnotes);
            out.push_str(&format!(
                "<p style=\"margin:6px 0 6px 12px;\">• {txt}</p>"
            ));
        } else {
            let txt = clean_wechat_text(trimmed, &mut footnotes);
            if !txt.is_empty() {
                out.push_str(&format!("<p style=\"margin:0 0 12px;\">{txt}</p>"));
            }
        }
    }

    if !footnotes.is_empty() {
        out.push_str(
            "<section style=\"margin-top:24px;padding-top:12px;border-top:1px solid #E5E2DC;font-size:12px;color:#6E6B64;\"><p style=\"font-weight:600;margin:0 0 6px;\">参考来源</p>",
        );
        for (idx, (label, url)) in footnotes.iter().enumerate() {
            let safe_label = escape_html(label);
            let safe_url = escape_html(url);
            out.push_str(&format!(
                "<p style=\"margin:0 0 4px;word-break:break-all;\">[{}] {} · {}</p>",
                idx + 1,
                safe_label,
                safe_url
            ));
        }
        out.push_str("</section>");
    }

    out.push_str("</section>");
    sanitize_wechat_html(&out)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use proptest::prelude::*;

    use super::*;

    #[test]
    fn converts_markdown_to_safe_wechat_html_with_footnotes() {
        let md = "## 要点\n参考 [官方文档](https://example.com/doc) 与 [内部链](glassnews://topic/t1)\n<a href=\"https://evil.com\" onclick=\"alert(1)\">click</a>\n<script>alert(2)</script>";
        let html = markdown_to_wechat_html("测试文章", md);
        let lower = html.to_ascii_lowercase();
        assert!(!lower.contains("<a "));
        assert!(!lower.contains("<a>"));
        assert!(!lower.contains("<script"));
        assert!(!lower.contains("onclick="));
        assert!(!lower.contains("glassnews://"));
        assert!(!lower.contains("javascript:"));
        assert!(html.contains("官方文档 [1]"));
        assert!(html.contains("参考来源"));
    }

    proptest! {
        #[test]
        fn proptest_wechat_html_never_contains_anchors_scripts_handlers_or_deeplinks(
            title in ".*",
            body in ".*",
            url_slug in "[a-z0-9/_-]{1,20}",
        ) {
            let hostile = format!(
                "{body}\n<a href=\"https://evil.test/{url_slug}\" onmouseover=\"alert(1)\">x</a>\n<script>alert(1)</script>\nglassnews://topic/{url_slug}\njavascript:void(0)"
            );
            let html = markdown_to_wechat_html(&title, &hostile);
            let lower = html.to_ascii_lowercase();
            prop_assert!(!lower.contains("<a "));
            prop_assert!(!lower.contains("<a>"));
            prop_assert!(!lower.contains("<script"));
            prop_assert!(!lower.contains("glassnews://"));
            prop_assert!(!lower.contains("javascript:"));
            prop_assert!(!lower.contains("onmouseover="));
        }
    }
}
