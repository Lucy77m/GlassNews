//! Academic citation exporters (CSL-JSON, BibTeX, RIS, GB/T 7714, APA 7)
//! and multi-platform creator briefs (Bilibili storyboard, Xiaohongshu copy).

use serde::{Deserialize, Serialize};

/// Supported citation export formats matching `src/contracts/dossier.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CitationFormat {
    CslJson,
    Bibtex,
    Ris,
    Gbt7714,
    Apa7,
}

/// Source metadata used to format citations.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CitationSource {
    pub id: String,
    pub title: String,
    pub author: Option<String>,
    pub publisher: String,
    pub url: String,
    pub published_date: Option<String>,
    pub accessed_date: String,
}

fn year_of(date: Option<&str>) -> &str {
    date.and_then(|d| d.get(0..4))
        .filter(|y| y.bytes().all(|b| b.is_ascii_digit()))
        .unwrap_or("n.d.")
}

fn bib_key(id: &str, idx: usize) -> String {
    let clean: String = id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(18)
        .collect();
    if clean.is_empty() {
        format!("gnref{}", idx + 1)
    } else {
        format!("gn_{clean}")
    }
}

/// Export citations in CSL-JSON, BibTeX, RIS, GB/T 7714-2015, or APA 7th edition.
#[must_use]
pub fn export_citations(sources: &[CitationSource], format: CitationFormat) -> String {
    match format {
        CitationFormat::CslJson => {
            let items: Vec<serde_json::Value> = sources
                .iter()
                .map(|s| {
                    serde_json::json!({
                        "id": s.id,
                        "type": "webpage",
                        "title": s.title,
                        "container-title": s.publisher,
                        "URL": s.url,
                        "author": [{"literal": s.author.as_deref().unwrap_or(&s.publisher)}],
                        "issued": s.published_date.as_deref().map(|d| serde_json::json!({"raw": d})),
                        "accessed": {"raw": s.accessed_date},
                    })
                })
                .collect();
            serde_json::to_string_pretty(&items).unwrap_or_else(|_| "[]".to_string())
        }
        CitationFormat::Bibtex => sources
            .iter()
            .enumerate()
            .map(|(idx, s)| {
                let key = bib_key(&s.id, idx);
                let author = s.author.as_deref().unwrap_or(&s.publisher);
                let year = year_of(s.published_date.as_deref());
                format!(
                    "@online{{{key},\n  title = {{{}}},\n  author = {{{author}}},\n  organization = {{{}}},\n  year = {{{year}}},\n  url = {{{}}},\n  urldate = {{{}}}\n}}",
                    s.title.replace(['{', '}'], ""),
                    s.publisher.replace(['{', '}'], ""),
                    s.url,
                    s.accessed_date
                )
            })
            .collect::<Vec<_>>()
            .join("\n\n"),
        CitationFormat::Ris => sources
            .iter()
            .map(|s| {
                let author = s.author.as_deref().unwrap_or(&s.publisher);
                let py = year_of(s.published_date.as_deref());
                format!(
                    "TY  - ELEC\nTI  - {}\nAU  - {author}\nPB  - {}\nPY  - {py}\nUR  - {}\nY2  - {}\nER  -",
                    s.title, s.publisher, s.url, s.accessed_date
                )
            })
            .collect::<Vec<_>>()
            .join("\n\n"),
        CitationFormat::Gbt7714 => sources
            .iter()
            .enumerate()
            .map(|(idx, s)| {
                let author = s.author.as_deref().unwrap_or(&s.publisher);
                let pub_part = s.published_date.as_deref().unwrap_or("发布日期不详");
                format!(
                    "[{}] {author}. {}[EB/OL]. ({pub_part})[{}]. {}.",
                    idx + 1,
                    s.title,
                    s.accessed_date,
                    s.url
                )
            })
            .collect::<Vec<_>>()
            .join("\n"),
        CitationFormat::Apa7 => sources
            .iter()
            .map(|s| {
                let author = s.author.as_deref().unwrap_or(&s.publisher);
                let date = s.published_date.as_deref().unwrap_or("n.d.");
                format!(
                    "{author}. ({date}). {}. {}. Retrieved {}, from {}",
                    s.title, s.publisher, s.accessed_date, s.url
                )
            })
            .collect::<Vec<_>>()
            .join("\n"),
    }
}

/// Generate a structured Bilibili video storyboard Markdown from a dossier.
#[must_use]
pub fn build_bilibili_storyboard(title: &str, angle: &str, points: &[String]) -> String {
    let mut lines = vec![
        format!("# B站分镜脚本：{title}"),
        String::new(),
        format!("> 核心切入点：{}", if angle.trim().is_empty() { "客观事实梳理与多方对照" } else { angle.trim() }),
        String::new(),
        "| 镜头 | 时长 | 画面建议 | 口播要点 |".to_string(),
        "| --- | --- | --- | --- |".to_string(),
        format!("| 01 开场钩子 | 0:00–0:20 | 标题大字 + 关键数字卡片 | 抛出核心问题：{title} |"),
    ];
    for (idx, pt) in points.iter().take(6).enumerate() {
        let start = 20 + idx * 35;
        let end = start + 35;
        lines.push(format!(
            "| {:02} 证据展开 | {}:{:02}–{}:{:02} | 原文截图 + 溯源标注 | {} |",
            idx + 2,
            start / 60,
            start % 60,
            end / 60,
            end % 60,
            pt.replace('|', "｜")
        ));
    }
    lines.push("| 尾声 总结 | 收尾 20s | 参考来源列表 | 注明未证实传闻边界，欢迎评论区补充一手线索 |".to_string());
    lines.join("\n")
}

/// Generate a Xiaohongshu graphic-post copy draft from a dossier.
#[must_use]
pub fn build_xiaohongshu_copy(title: &str, points: &[String], tags: &[String]) -> String {
    let mut lines = vec![title.to_string(), String::new()];
    for (idx, pt) in points.iter().take(5).enumerate() {
        lines.push(format!("{}. {}", idx + 1, pt.trim()));
    }
    lines.push(String::new());
    let tag_line = if tags.is_empty() {
        "#深度资讯 #事实核查 #GlassNews".to_string()
    } else {
        tags.iter()
            .take(8)
            .map(|t| format!("#{}", t.trim().trim_start_matches('#')))
            .collect::<Vec<_>>()
            .join(" ")
    };
    lines.push(tag_line);
    lines.join("\n")
}
