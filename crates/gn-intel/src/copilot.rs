//! R20 Zero-AI local evidence copilot (`ask_local_library`) and 5-dimension
//! structural coverage blindspot analysis (`get_topic_coverage`).
//!
//! Strictly deterministic, zero network, zero API key, zero generative models.

use std::collections::{HashMap, HashSet};

use gn_db::repo::highlights::normalize_article_url;
use gn_db::repo::search::search_library_detailed;
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::lifecycle::format_utc_iso;

const MAX_CITATIONS: usize = 12;
const MAX_EXCERPT_CHARS: usize = 240;

const COVERAGE_DIMENSIONS: [&str; 5] = [
    "primary",
    "cn_mainstream",
    "cn_social",
    "tech_dev",
    "global_media",
];

const NEUTRALITY_NOTE: &str =
    "仅基于独立来源的结构性覆盖提示，不评价任何立场、倾向或真实性结论。";

/// Input to deterministic local evidence synthesis.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryQaInput {
    pub query: String,
    pub scope_kind: Option<String>,
    pub scope_entity_id: Option<String>,
    pub scope_url: Option<String>,
    pub selection_text: Option<String>,
}

/// Verifiable `[S1]..[Sn]` citation anchor matching `src/contracts/r20.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopilotCitation {
    pub id: String,
    pub kind: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_label: Option<String>,
    pub excerpt: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub topic_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub observed_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time_basis: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rumor_state: Option<String>,
}

/// Chronological evidence entry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopilotTimelineEntry {
    pub at: String,
    pub label: String,
    pub detail: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub citation_id: Option<String>,
}

/// Deterministic local evidence synthesis result matching `src/contracts/r20.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryQaResult {
    pub query: String,
    pub answer: String,
    pub citations: Vec<CopilotCitation>,
    pub timeline: Vec<CopilotTimelineEntry>,
    pub caveats: Vec<String>,
    pub has_rumor_risk: bool,
    pub has_unknown_time: bool,
    pub generated_at: String,
}

/// Single structural coverage bucket matching `src/contracts/r20.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoverageLensBucket {
    pub dimension: String,
    pub label: String,
    pub count: usize,
    pub share: f64,
    pub outlets: Vec<String>,
}

/// Five-dimension structural coverage blindspot result matching `src/contracts/r20.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoverageLensResult {
    pub topic_id: String,
    pub independent_source_count: usize,
    pub collapsed_reprint_count: usize,
    pub buckets: Vec<CoverageLensBucket>,
    pub covered_dimensions: Vec<String>,
    pub missing_dimensions: Vec<String>,
    pub blindspots: Vec<String>,
    pub neutrality_note: String,
    pub generated_at: String,
}

fn clip(raw: &str, max: usize) -> String {
    let clean = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let count = clean.chars().count();
    if count > max {
        let mut s: String = clean.chars().take(max.saturating_sub(1)).collect();
        s.push('…');
        s
    } else {
        clean
    }
}

fn trust_to_basis(trust: &str) -> &'static str {
    match trust {
        "source_published" => "source-published",
        "source_updated" => "source-updated",
        _ => "unknown",
    }
}

fn is_trusted_basis(basis: &str) -> bool {
    matches!(basis, "source-published" | "source-updated")
}

fn time_label(citation: &CopilotCitation) -> String {
    if let (Some(pub_at), Some(basis)) = (citation.published_at.as_deref(), citation.time_basis.as_deref()) {
        if is_trusted_basis(basis) && pub_at.len() >= 16 {
            return format!("来源时间 {}", pub_at[..16].replace('T', " "));
        }
    }
    if let Some(obs) = citation.observed_at.as_deref().filter(|s| s.len() >= 16) {
        return format!(
            "来源未提供可核验发布时间（本机观测 {}）",
            obs[..16].replace('T', " ")
        );
    }
    "来源未提供可核验发布时间".to_string()
}

struct CitationCollector {
    citations: Vec<CopilotCitation>,
    seen: HashSet<String>,
}

impl CitationCollector {
    fn new() -> Self {
        Self {
            citations: Vec::new(),
            seen: HashSet::new(),
        }
    }

    fn push(&mut self, mut c: CopilotCitation) -> Option<String> {
        if self.citations.len() >= MAX_CITATIONS {
            return None;
        }
        let key = format!(
            "{}|{}|{}|{}",
            c.kind,
            normalize_article_url(c.url.as_deref().unwrap_or("")),
            c.title.to_lowercase(),
            c.excerpt.chars().take(48).collect::<String>()
        );
        if !self.seen.insert(key) {
            return None;
        }
        let id = format!("S{}", self.citations.len() + 1);
        c.id = id.clone();
        self.citations.push(c);
        Some(id)
    }
}

/// Zero-AI deterministic local evidence copilot (`askLocalLibrary`).
pub fn ask_local_library(
    conn: &Connection,
    input: &LibraryQaInput,
    now_ms: i64,
) -> LibraryQaResult {
    let query = input.query.trim().to_string();
    let mut collector = CitationCollector::new();
    let mut timeline: Vec<CopilotTimelineEntry> = Vec::new();
    let mut caveats = vec!["本回答由本地规则确定性合成，不调用任何生成式模型。".to_string()];
    let mut has_unverified = false;
    let mut has_debunked = false;
    let mut unknown_time_count = 0_usize;

    let mut note_rumor = |state: Option<&str>| {
        if let Some(s) = state {
            if matches!(s, "unverified" | "rumor") {
                has_unverified = true;
            } else if s == "debunked" {
                has_debunked = true;
            }
        }
    };

    // 1) Selected text context
    if let Some(sel) = input
        .selection_text
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        collector.push(CopilotCitation {
            id: String::new(),
            kind: "article".to_string(),
            title: "当前选中文本".to_string(),
            url: input.scope_url.clone(),
            source_label: None,
            excerpt: clip(sel, 400),
            topic_id: None,
            observed_at: None,
            published_at: None,
            time_basis: Some("unknown".to_string()),
            rumor_state: None,
        });
        caveats.push("已参考当前选中文本作为问答上下文。".to_string());
    }

    // 2) Topic-scoped evidence
    if input.scope_kind.as_deref() == Some("topic") {
        if let Some(topic_id) = input.scope_entity_id.as_deref().filter(|s| !s.is_empty()) {
            let effective_rumor: Option<String> = conn
                .query_row(
                    "SELECT COALESCE(user_override_state, auto_state) FROM topic_rumor_state WHERE topic_id = ?1",
                    [topic_id],
                    |r| r.get(0),
                )
                .optional()
                .ok()
                .flatten();
            note_rumor(effective_rumor.as_deref());

            if let Ok(mut stmt) = conn.prepare(
                "SELECT s.title, s.excerpt, s.url, COALESCE(s.source_label, s.platform),
                        s.published_at_ms, s.captured_at_ms, s.time_trust,
                        COALESCE(sp.is_reprint, 0), COALESCE(sp.rumor_signal, 'none')
                 FROM sources s
                 JOIN topic_sources ts ON ts.source_id = s.id
                 LEFT JOIN source_provenance sp ON sp.source_id = s.id
                 WHERE ts.topic_id = ?1
                 ORDER BY COALESCE(sp.is_reprint, 0) ASC, s.captured_at_ms DESC
                 LIMIT 16",
            ) {
                let mut reprint_count = 0_usize;
                if let Ok(rows) = stmt.query_map([topic_id], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, Option<i64>>(4)?,
                        r.get::<_, i64>(5)?,
                        r.get::<_, String>(6)?,
                        r.get::<_, i64>(7)?,
                        r.get::<_, String>(8)?,
                    ))
                }) {
                    for row in rows.flatten() {
                        let (title, excerpt, url, label, pub_ms, cap_ms, trust, is_rep, rsig) = row;
                        if is_rep != 0 {
                            reprint_count += 1;
                            continue;
                        }
                        let basis = trust_to_basis(&trust);
                        let pub_iso = if is_trusted_basis(basis) {
                            pub_ms.map(format_utc_iso)
                        } else {
                            None
                        };
                        let obs_iso = format_utc_iso(cap_ms);
                        let rstate = if rsig != "none" {
                            Some(rsig)
                        } else {
                            effective_rumor.clone().filter(|s| s != "none")
                        };
                        note_rumor(rstate.as_deref());
                        if let Some(cid) = collector.push(CopilotCitation {
                            id: String::new(),
                            kind: "source".to_string(),
                            title: title.clone(),
                            url: Some(url),
                            source_label: Some(label.clone()),
                            excerpt: clip(&excerpt, MAX_EXCERPT_CHARS),
                            topic_id: Some(topic_id.to_string()),
                            observed_at: Some(obs_iso.clone()),
                            published_at: pub_iso.clone(),
                            time_basis: Some(basis.to_string()),
                            rumor_state: rstate,
                        }) {
                            timeline.push(CopilotTimelineEntry {
                                at: pub_iso.unwrap_or(obs_iso),
                                label,
                                detail: clip(&title, 100),
                                citation_id: Some(cid),
                            });
                        }
                    }
                }
                if reprint_count > 0 {
                    caveats.push(format!("已折叠 {reprint_count} 条相似转载，不重复计入证据。"));
                }
            }
        }
    }

    // 3) Article-scoped highlights
    if input.scope_kind.as_deref() == Some("article") {
        if let Some(url) = input.scope_url.as_deref().filter(|s| !s.trim().is_empty()) {
            let norm = normalize_article_url(url);
            if let Ok(hls) = gn_db::repo::highlights::list_highlights(
                conn,
                &gn_db::repo::highlights::HighlightFilter {
                    article_url: Some(norm),
                    limit: 8,
                    ..Default::default()
                },
            ) {
                for hl in hls {
                    let excerpt = if hl.note.is_empty() {
                        hl.quote_text
                    } else {
                        format!("{}（笔记：{}）", hl.quote_text, hl.note)
                    };
                    collector.push(CopilotCitation {
                        id: String::new(),
                        kind: "highlight".to_string(),
                        title: hl.article_title,
                        url: Some(hl.article_url),
                        source_label: hl.source_label,
                        excerpt: clip(&excerpt, MAX_EXCERPT_CHARS),
                        topic_id: None,
                        observed_at: Some(format_utc_iso(hl.created_at_ms)),
                        published_at: None,
                        time_basis: Some("unknown".to_string()),
                        rumor_state: None,
                    });
                }
            }
        }
    }

    // 4) Full-library FTS5 / LIKE search
    if !query.is_empty() {
        if let Ok((hits, _mode)) = search_library_detailed(conn, &query, None, None, None, 16) {
            for hit in hits {
                let kind = match hit.kind.as_str() {
                    "topic" => "topic",
                    "highlight" => "highlight",
                    "article" => "article",
                    _ => "source",
                };
                let pub_iso = hit.published_at_ms.map(format_utc_iso);
                let basis = if pub_iso.is_some() && matches!(kind, "source" | "article") {
                    "source-published"
                } else {
                    "unknown"
                };
                collector.push(CopilotCitation {
                    id: String::new(),
                    kind: kind.to_string(),
                    title: hit.title,
                    url: hit.url,
                    source_label: hit.source_label,
                    excerpt: clip(&hit.body, MAX_EXCERPT_CHARS),
                    topic_id: if kind == "topic" {
                        Some(hit.entity_id)
                    } else {
                        None
                    },
                    observed_at: Some(format_utc_iso(hit.updated_at_ms)),
                    published_at: if basis == "source-published" {
                        pub_iso
                    } else {
                        None
                    },
                    time_basis: Some(basis.to_string()),
                    rumor_state: None,
                });
                if collector.citations.len() >= MAX_CITATIONS {
                    break;
                }
            }
        }
    }

    for c in &collector.citations {
        note_rumor(c.rumor_state.as_deref());
        if c.published_at.is_none() {
            unknown_time_count += 1;
        }
    }

    timeline.sort_by(|a, b| a.at.cmp(&b.at));
    timeline.truncate(12);

    if has_unverified {
        caveats.push(
            "证据中包含待证传闻（unverified），请以官方或当事方后续公开信息为准，切勿直接当作既定事实。"
                .to_string(),
        );
    }
    if has_debunked {
        caveats.push("证据中包含已辟谣内容（debunked），请勿引用为事实。".to_string());
    }
    if unknown_time_count > 0 {
        caveats.push(
            "部分来源未提供可核验发布时间，仅列示本机观测时间，不代表来源发布时间。".to_string(),
        );
    }
    if collector.citations.is_empty() {
        caveats.push(
            "本地资料库暂无与该问题直接匹配的证据，可先同步更多来源或打开相关文章。".to_string(),
        );
    }

    let answer = build_deterministic_answer(&query, &collector.citations, &timeline);
    LibraryQaResult {
        query,
        answer,
        citations: collector.citations,
        timeline,
        caveats,
        has_rumor_risk: has_unverified || has_debunked,
        has_unknown_time: unknown_time_count > 0,
        generated_at: format_utc_iso(now_ms),
    }
}

fn build_deterministic_answer(
    query: &str,
    citations: &[CopilotCitation],
    timeline: &[CopilotTimelineEntry],
) -> String {
    let heading = if query.is_empty() {
        "基于当前范围".to_string()
    } else {
        format!("关于「{query}」")
    };
    if citations.is_empty() {
        return format!(
            "{heading}，本地资料库暂未找到可回溯证据。可以尝试更换关键词、扩大时间范围，或先同步相关来源与打开文章正文。"
        );
    }
    let mut lines = vec![format!(
        "{heading}，本地资料库汇总到 {} 条可回溯证据（零 AI 确定性合成）：",
        citations.len()
    )];
    for c in citations.iter().take(6) {
        let src = c
            .source_label
            .as_deref()
            .map(|s| format!("{s} · "))
            .unwrap_or_default();
        let ex = if c.excerpt.is_empty() {
            String::new()
        } else {
            format!("：{}", c.excerpt)
        };
        lines.push(format!("[{}] {}（{}{}）{}", c.id, c.title, src, time_label(c), ex));
    }
    if !timeline.is_empty() {
        let items: Vec<String> = timeline
            .iter()
            .take(4)
            .map(|t| {
                let ts = if t.at.len() >= 16 {
                    t.at[..16].replace('T', " ")
                } else {
                    t.at.clone()
                };
                format!("{ts} {}", t.label)
            })
            .collect();
        lines.push(format!("时间线要点：{}", items.join("；")));
    }
    lines.join("\n")
}

fn dimension_label(dim: &str) -> &'static str {
    match dim {
        "primary" => "一手 / 官方",
        "cn_mainstream" => "国内主流 / 财经",
        "cn_social" => "中文热榜 / 社交",
        "tech_dev" => "科技 / 开发社区",
        _ => "海外媒体",
    }
}

fn blindspot_hint(dim: &str) -> &'static str {
    match dim {
        "primary" => "暂缺一手或官方来源，可等待官方公告、财报或原始文件核对。",
        "cn_mainstream" => "暂缺国内主流或财经媒体来源，可补充主流媒体交叉核对。",
        "cn_social" => "暂缺中文榜单或社交平台来源，可观察中文舆论场讨论热度。",
        "tech_dev" => "暂缺科技或开发社区来源，可补充工程与开发者视角。",
        _ => "暂缺海外媒体来源，可切换全球全源查看外部报道。",
    }
}

fn host_matches(host: &str, domains: &[&str]) -> bool {
    if host.is_empty() {
        return false;
    }
    domains
        .iter()
        .any(|d| host == *d || host.ends_with(&format!(".{d}")))
}

fn classify_coverage_dimension(
    platform: &str,
    provenance_kind: &str,
    url: &str,
    region: &str,
) -> &'static str {
    let plat = platform.trim().to_ascii_lowercase();
    let prov = provenance_kind.trim().to_ascii_lowercase();
    let host = url::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(str::to_ascii_lowercase))
        .map(|h| h.trim_start_matches("www.").to_string())
        .unwrap_or_default();

    const PRIMARY_PLATS: &[&str] = &[
        "gov", "government", "official", "company", "sec", "nasdaq", "nyse", "nature", "science",
        "pubmed", "who", "un", "worldbank", "imf", "eurostat", "stats",
    ];
    const PRIMARY_HOSTS: &[&str] = &[
        "gov.cn", "gov.uk", "whitehouse.gov", "sec.gov", "nature.com", "science.org", "nih.gov",
        "who.int", "un.org", "worldbank.org", "imf.org", "europa.eu", "stats.gov.cn",
        "pbc.gov.cn", "csrc.gov.cn",
    ];
    const TECH_PLATS: &[&str] = &[
        "github", "hn", "hackernews", "reddit", "devto", "stackoverflow", "arxiv", "huggingface",
        "paperswithcode", "producthunt", "lobsters", "v2ex", "juejin", "csdn", "infoq", "solidot",
        "ithome", "sspai", "qbitai", "oschina",
    ];
    const TECH_HOSTS: &[&str] = &[
        "github.com", "news.ycombinator.com", "reddit.com", "dev.to", "stackoverflow.com",
        "arxiv.org", "huggingface.co", "paperswithcode.com", "producthunt.com", "lobste.rs",
        "v2ex.com", "juejin.cn", "infoq.cn", "ithome.com", "sspai.com", "qbitai.com",
    ];
    const CN_SOCIAL_PLATS: &[&str] = &[
        "weibo", "zhihu", "bilibili", "douyin", "toutiao", "hupu", "xiaohongshu", "baidu",
        "kuaishou", "tieba", "wechat", "douban",
    ];
    const CN_SOCIAL_HOSTS: &[&str] = &[
        "weibo.com", "weibo.cn", "zhihu.com", "bilibili.com", "douyin.com", "toutiao.com",
        "hupu.com", "xiaohongshu.com", "baidu.com", "kuaishou.com", "tieba.baidu.com",
    ];
    const CN_MAIN_PLATS: &[&str] = &[
        "cls", "caixin", "yicai", "36kr", "kr36", "thepaper", "sina", "sohu", "netease", "people",
        "xinhua", "cctv", "jiemian", "stcn", "eastmoney", "chinanews", "cnstock", "wallstreetcn",
        "huxiu", "geekpark", "ifanr", "jin10", "gelonghui", "qqnews", "ifeng",
    ];
    const CN_MAIN_HOSTS: &[&str] = &[
        "cls.cn", "caixin.com", "yicai.com", "36kr.com", "thepaper.cn", "sina.com.cn", "sina.cn",
        "sohu.com", "163.com", "people.com.cn", "xinhuanet.com", "news.cn", "cctv.com",
        "jiemian.com", "stcn.com", "eastmoney.com", "chinanews.com.cn", "wallstreetcn.com",
        "huxiu.com", "geekpark.net", "ifanr.com", "jin10.com", "gelonghui.com",
    ];

    if prov == "primary_clue"
        || PRIMARY_PLATS.contains(&plat.as_str())
        || host_matches(&host, PRIMARY_HOSTS)
    {
        return "primary";
    }
    if TECH_PLATS.contains(&plat.as_str()) || host_matches(&host, TECH_HOSTS) {
        return "tech_dev";
    }
    if CN_SOCIAL_PLATS.contains(&plat.as_str()) || host_matches(&host, CN_SOCIAL_HOSTS) {
        return "cn_social";
    }
    if CN_MAIN_PLATS.contains(&plat.as_str()) || host_matches(&host, CN_MAIN_HOSTS) {
        return "cn_mainstream";
    }
    let reg = region.trim().to_ascii_lowercase();
    if reg == "cn" {
        return "cn_mainstream";
    }
    "global_media"
}

/// R20 deterministic 5-dimension coverage blindspot analysis (reprint-folded).
pub fn get_topic_coverage(
    conn: &Connection,
    topic_id: &str,
    now_ms: i64,
) -> Option<CoverageLensResult> {
    let exists: i64 = conn
        .query_row("SELECT EXISTS(SELECT 1 FROM topics WHERE id = ?1)", [topic_id], |r| r.get(0))
        .ok()?;
    if exists == 0 {
        return None;
    }

    let mut stmt = conn
        .prepare(
            "SELECT s.id, s.platform, COALESCE(s.source_label, s.platform), s.url, s.region,
                    COALESCE(sp.provenance_kind, 'unknown'), COALESCE(sp.is_reprint, 0)
             FROM sources s
             JOIN topic_sources ts ON ts.source_id = s.id
             LEFT JOIN source_provenance sp ON sp.source_id = s.id
             WHERE ts.topic_id = ?1",
        )
        .ok()?;
    let rows = stmt
        .query_map([topic_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, i64>(6)?,
            ))
        })
        .ok()?;

    let mut seen = HashSet::new();
    let mut collapsed_reprint_count = 0_usize;
    let mut independent_count = 0_usize;
    let mut grouped: HashMap<&'static str, (usize, Vec<String>)> = COVERAGE_DIMENSIONS
        .iter()
        .map(|&d| (d, (0, Vec::new())))
        .collect();

    for row in rows.flatten() {
        let (sid, platform, label, url, region, prov, is_reprint) = row;
        if is_reprint != 0 {
            collapsed_reprint_count += 1;
            continue;
        }
        if !seen.insert(sid) {
            continue;
        }
        independent_count += 1;
        let dim = classify_coverage_dimension(&platform, &prov, &url, &region);
        if let Some((cnt, outlets)) = grouped.get_mut(dim) {
            *cnt += 1;
            if !label.is_empty() && !outlets.contains(&label) && outlets.len() < 6 {
                outlets.push(label);
            }
        }
    }

    let mut buckets = Vec::with_capacity(5);
    let mut covered_dimensions = Vec::new();
    let mut missing_dimensions = Vec::new();
    let mut blindspots = Vec::new();

    for dim in COVERAGE_DIMENSIONS {
        let (count, outlets) = grouped.remove(dim).unwrap_or((0, Vec::new()));
        let share = if independent_count > 0 {
            ((count as f64 / independent_count as f64) * 1000.0).round() / 1000.0
        } else {
            0.0
        };
        if count > 0 {
            covered_dimensions.push(dim.to_string());
        } else {
            missing_dimensions.push(dim.to_string());
            blindspots.push(blindspot_hint(dim).to_string());
        }
        buckets.push(CoverageLensBucket {
            dimension: dim.to_string(),
            label: dimension_label(dim).to_string(),
            count,
            share,
            outlets,
        });
    }

    Some(CoverageLensResult {
        topic_id: topic_id.to_string(),
        independent_source_count: independent_count,
        collapsed_reprint_count,
        buckets,
        covered_dimensions,
        missing_dimensions,
        blindspots,
        neutrality_note: NEUTRALITY_NOTE.to_string(),
        generated_at: format_utc_iso(now_ms),
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use std::time::Instant;

    use gn_db::GlassNewsDb;
    use gn_db::repo::search::{upsert_search_doc, SearchDoc};

    use super::*;

    #[test]
    fn ask_local_library_and_coverage_lens_work_within_p95_budget() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("cop.db")).unwrap();
        let now = 1_765_000_000_000_i64;

        db.conn()
            .execute(
                "INSERT INTO topics (id, headline, neutral_summary, category, updated_at_ms)
                 VALUES ('t1', '国产芯片突破 5nm 工艺', '多方报道进展', 'tech', ?1)",
                [now],
            )
            .unwrap();
        db.conn()
            .execute(
                "INSERT INTO sources (id, url, platform, region, title, excerpt, time_trust, published_at_ms, captured_at_ms, content_hash, raw_payload_json, source_label)
                 VALUES ('s1', 'https://www.cls.cn/detail/1', 'cls', 'cn', '财联社：芯片进展', '供应链确认量产', 'source_published', ?1, ?1, 'h1', '{}', '财联社')",
                [now],
            )
            .unwrap();
        db.conn()
            .execute(
                "INSERT INTO sources (id, url, platform, region, title, excerpt, time_trust, published_at_ms, captured_at_ms, content_hash, raw_payload_json, source_label)
                 VALUES ('s2', 'https://news.ycombinator.com/item?id=1', 'hn', 'global', 'HN: 5nm progress', 'Dev discussion', 'observed_only', NULL, ?1, 'h2', '{}', 'Hacker News')",
                [now],
            )
            .unwrap();
        db.conn()
            .execute("INSERT INTO topic_sources (topic_id, source_id) VALUES ('t1', 's1'), ('t1', 's2')", [])
            .unwrap();
        upsert_search_doc(
            db.conn(),
            &SearchDoc {
                doc_id: "source:s1".to_string(),
                kind: "source".to_string(),
                entity_id: "s1".to_string(),
                title: "财联社：芯片进展".to_string(),
                body: "供应链确认量产 5nm 工艺".to_string(),
                tags: "tech".to_string(),
                translation_text: String::new(),
                platform: Some("cls".to_string()),
                source_label: Some("财联社".to_string()),
                url: Some("https://www.cls.cn/detail/1".to_string()),
                published_at_ms: Some(now),
                updated_at_ms: now,
            },
        )
        .unwrap();

        let t0 = Instant::now();
        let qa = ask_local_library(
            db.conn(),
            &LibraryQaInput {
                query: "芯片 工艺".to_string(),
                scope_kind: Some("topic".to_string()),
                scope_entity_id: Some("t1".to_string()),
                ..Default::default()
            },
            now,
        );
        assert!(t0.elapsed().as_millis() <= 120, "askLocalLibrary P95 budget exceeded");
        assert!(qa.citations.len() >= 2);
        assert!(qa.answer.contains("[S1]"));
        assert!(qa.has_unknown_time);

        let t1 = Instant::now();
        let cov = get_topic_coverage(db.conn(), "t1", now).unwrap();
        assert!(t1.elapsed().as_millis() <= 15, "getTopicCoverage P95 budget exceeded");
        assert_eq!(cov.independent_source_count, 2);
        assert!(cov.covered_dimensions.contains(&"cn_mainstream".to_string()));
        assert!(cov.covered_dimensions.contains(&"tech_dev".to_string()));
        assert!(cov.missing_dimensions.contains(&"primary".to_string()));
        assert_eq!(cov.blindspots.len(), 3);
    }
}
