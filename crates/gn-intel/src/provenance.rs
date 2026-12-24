//! R18 Zero-AI deterministic 4-gram SimHash reprint folding and source provenance.

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;
use serde::{Deserialize, Serialize};
use unicode_normalization::UnicodeNormalization;
use url::Url;

pub const RUMOR_NEUTRAL_DISCLAIMER: &str = "公开线索汇总 · 未经本应用独立核实";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProvenanceKind {
    PrimaryClue,
    EarliestObserved,
    SecondaryAttribution,
    SyndicatedReprint,
    Unknown,
}

impl ProvenanceKind {
    /// SQLite STRICT v1 `source_provenance.provenance_kind` DB column string.
    #[must_use]
    pub const fn as_db_str(self) -> &'static str {
        match self {
            Self::PrimaryClue => "primary_clue",
            Self::EarliestObserved => "earliest_observed",
            Self::SecondaryAttribution => "secondary_quote",
            Self::SyndicatedReprint => "similar_reprint",
            Self::Unknown => "unknown",
        }
    }

    /// Frontend contract `ProvenanceKind` string.
    #[must_use]
    pub const fn as_contract_str(self) -> &'static str {
        match self {
            Self::PrimaryClue => "primary_clue",
            Self::EarliestObserved => "earliest_observed",
            Self::SecondaryAttribution => "secondary_attribution",
            Self::SyndicatedReprint => "syndicated_reprint",
            Self::Unknown => "unknown",
        }
    }

    #[must_use]
    pub fn from_db_str(raw: &str) -> Self {
        match raw {
            "primary_clue" => Self::PrimaryClue,
            "earliest_observed" => Self::EarliestObserved,
            "secondary_quote" | "secondary_attribution" => Self::SecondaryAttribution,
            "similar_reprint" | "syndicated_reprint" => Self::SyndicatedReprint,
            _ => Self::Unknown,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RumorSignal {
    None,
    Rumor,
    Confirmed,
    Debunked,
    Disputed,
    MarketSignal,
}

impl RumorSignal {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Rumor => "rumor",
            Self::Confirmed => "confirmed",
            Self::Debunked => "debunked",
            Self::Disputed => "disputed",
            Self::MarketSignal => "market_signal",
        }
    }

    #[must_use]
    pub fn parse(raw: &str) -> Self {
        match raw {
            "rumor" => Self::Rumor,
            "confirmed" => Self::Confirmed,
            "debunked" => Self::Debunked,
            "disputed" => Self::Disputed,
            "market_signal" => Self::MarketSignal,
            _ => Self::None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceProvenanceRecord {
    pub source_id: String,
    pub shingle_sig: String,
    pub reprint_group_key: String,
    pub is_reprint: bool,
    pub provenance_kind: ProvenanceKind,
    pub cited_outlet: Option<String>,
    pub cited_domain: Option<String>,
    pub rumor_signal: RumorSignal,
    pub rumor_snippet: Option<String>,
    pub computed_at_ms: i64,
}

#[derive(Debug, Clone)]
pub struct ProvenanceSourceInput {
    pub id: String,
    pub url: String,
    pub platform: String,
    pub source_label: Option<String>,
    pub title: String,
    pub excerpt: String,
    pub published_at_ms: Option<i64>,
    pub captured_at_ms: i64,
    pub time_trusted: bool,
    pub article_cached: bool,
}

const AGGREGATOR_PLATFORMS: &[&str] = &[
    "weibo", "baidu", "douyin", "toutiao", "zhihu", "tieba", "hupu", "bilibili",
    "googletrends", "google-trends-uk", "google-trends-jp", "google-news-us", "smzdm",
];

const PRIMARY_OFFICIAL_DOMAINS: &[&str] = &[
    "openai.com", "anthropic.com", "deepmind.google", "blog.google", "huggingface.co",
    "arxiv.org", "github.com", "cloudflare.com", "cisa.gov", "sec.gov", "federalreserve.gov",
    "ecb.europa.eu", "pbc.gov.cn", "gov.cn", "reuters.com", "apnews.com", "bloomberg.com",
    "ft.com", "wsj.com", "nytimes.com", "bbc.com", "bbc.co.uk", "nhk.or.jp", "nikkei.com",
    "thepaper.cn", "caixin.com", "cls.cn", "xinhuanet.com", "news.cn",
];

const STRIP_TRACKING_PARAMS: &[&str] = &[
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "fbclid", "gclid", "spm", "ref", "at_medium", "at_campaign",
];

fn outlet_domain_map() -> &'static HashMap<&'static str, &'static str> {
    static MAP: OnceLock<HashMap<&'static str, &'static str>> = OnceLock::new();
    MAP.get_or_init(|| {
        [
            ("路透", "reuters.com"), ("路透社", "reuters.com"), ("reuters", "reuters.com"),
            ("彭博", "bloomberg.com"), ("彭博社", "bloomberg.com"), ("bloomberg", "bloomberg.com"),
            ("华尔街日报", "wsj.com"), ("wsj", "wsj.com"), ("wall street journal", "wsj.com"),
            ("金融时报", "ft.com"), ("financial times", "ft.com"),
            ("纽约时报", "nytimes.com"), ("new york times", "nytimes.com"),
            ("美联社", "apnews.com"), ("associated press", "apnews.com"),
            ("bbc", "bbc.com"), ("新华社", "news.cn"), ("央视新闻", "cctv.com"),
            ("澎湃新闻", "thepaper.cn"), ("财新", "caixin.com"), ("财联社", "cls.cn"),
            ("界面新闻", "jiemian.com"), ("第一财经", "yicai.com"), ("晚点latepost", "latepost.com"),
            ("36氪", "36kr.com"), ("theverge", "theverge.com"), ("the verge", "theverge.com"),
            ("techcrunch", "techcrunch.com"), ("the information", "theinformation.com"),
            ("cnbc", "cnbc.com"), ("nhk", "nhk.or.jp"),
        ]
        .into_iter()
        .collect()
    })
}

#[must_use]
pub fn canonicalize_url(raw: &str) -> Option<String> {
    let mut parsed = Url::parse(raw.trim()).ok()?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return None;
    }
    parsed.set_fragment(None);
    let host = parsed
        .host_str()?
        .to_ascii_lowercase()
        .trim_start_matches("www.")
        .to_string();
    let kept: Vec<(String, String)> = parsed
        .query_pairs()
        .filter(|(k, _)| !STRIP_TRACKING_PARAMS.contains(&k.to_ascii_lowercase().as_str()))
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    let clean_path = {
        let p = parsed.path().trim_end_matches('/');
        if p.is_empty() { "/" } else { p }
    };
    if kept.is_empty() {
        Some(format!("{host}{clean_path}"))
    } else {
        let mut qs = url::form_urlencoded::Serializer::new(String::new());
        for (k, v) in kept {
            qs.append_pair(&k, &v);
        }
        Some(format!("{host}{clean_path}?{}", qs.finish()))
    }
}

#[must_use]
pub fn extract_host_domain(raw_url: &str) -> Option<String> {
    let parsed = Url::parse(raw_url.trim()).ok()?;
    let host = parsed
        .host_str()?
        .to_ascii_lowercase()
        .trim_start_matches("www.")
        .to_string();
    (!host.is_empty()).then_some(host)
}

#[must_use]
pub fn is_primary_official_domain(domain: Option<&str>) -> bool {
    let Some(d) = domain else { return false };
    PRIMARY_OFFICIAL_DOMAINS
        .iter()
        .any(|&official| d == official || d.ends_with(&format!(".{official}")))
}

/// Strip wire prefixes and trailing outlet names for reprint comparison.
#[must_use]
pub fn clean_for_reprint_compare(text: &str) -> String {
    static WIRE_PREFIX: OnceLock<Option<Regex>> = OnceLock::new();
    static MEDIA_SUFFIX: OnceLock<Option<Regex>> = OnceLock::new();
    static PUNCT_RE: OnceLock<Option<Regex>> = OnceLock::new();

    let mut s: String = text.nfkc().collect::<String>().trim().to_string();
    let wire_re = WIRE_PREFIX
        .get_or_init(|| {
            Regex::new(r"^(?:【[^】]{1,16}】|\[[^\]]{1,16}\]|(?:财联社|格隆汇|金十数据|澎湃新闻|界面新闻|第一财经|每经|快讯|电报)\s*\d{0,2}月?\d{0,2}日?[电讯]?)\s*[：:｜|，,-]?\s*").ok()
        })
        .as_ref();
    let suffix_re = MEDIA_SUFFIX
        .get_or_init(|| {
            Regex::new(r"(?i)\s*(?:[-–—|｜]\s*(?:Reuters|Bloomberg|AP News|BBC|WSJ|CNBC|The Verge|澎湃新闻|财联社|第一财经|新浪财经|网易新闻|腾讯新闻|凤凰网|界面新闻|环球网|观察者网|IT之家|36氪))\s*$").ok()
        })
        .as_ref();
    for _ in 0..3 {
        let mut next = s.clone();
        if let Some(re) = wire_re {
            next = re.replace(&next, "").into_owned();
        }
        if let Some(re) = suffix_re {
            next = re.replace(&next, "").into_owned();
        }
        let next = next.trim().to_string();
        if next == s {
            break;
        }
        s = next;
    }
    let lowered = s.to_lowercase();
    match PUNCT_RE
        .get_or_init(|| Regex::new(r"[\p{P}\p{S}\s]+").ok())
        .as_ref()
    {
        Some(re) => re.replace_all(&lowered, " ").trim().to_string(),
        None => lowered.trim().to_string(),
    }
}

/// Extract 4-gram character/word shingles.
#[must_use]
pub fn extract_shingles(text: &str) -> HashSet<String> {
    let cleaned = clean_for_reprint_compare(text);
    let mut shingles = HashSet::new();
    if cleaned.is_empty() {
        return shingles;
    }
    let compact: Vec<char> = cleaned.chars().filter(|c| !c.is_whitespace()).collect();
    if compact.len() <= 4 {
        shingles.insert(compact.into_iter().collect());
        return shingles;
    }
    let has_cjk = compact.iter().any(|&c| {
        let u = c as u32;
        (0x3400..=0x9fff).contains(&u)
            || (0x3040..=0x30ff).contains(&u)
            || (0xac00..=0xd7af).contains(&u)
    });
    if has_cjk {
        for i in 0..=(compact.len() - 4) {
            shingles.insert(compact[i..i + 4].iter().collect());
        }
    } else {
        let words: Vec<&str> = cleaned
            .split_whitespace()
            .filter(|w| w.chars().count() >= 2)
            .collect();
        if words.len() >= 4 {
            for i in 0..=(words.len() - 4) {
                shingles.insert(words[i..i + 4].join(" "));
            }
        }
        let mut i = 0;
        while i + 4 <= compact.len() {
            shingles.insert(compact[i..i + 4].iter().collect());
            i += 2;
        }
    }
    shingles
}

fn fnv1a_64(s: &str) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for unit in s.encode_utf16() {
        hash ^= u64::from(unit);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

/// Compute 64-bit SimHash formatted as 16 lowercase hex chars.
#[must_use]
pub fn compute_simhash64(shingles: &HashSet<String>) -> String {
    if shingles.is_empty() {
        return "0000000000000000".to_string();
    }
    let mut acc = [0i32; 64];
    for shingle in shingles {
        let h = fnv1a_64(shingle);
        for (bit, slot) in acc.iter_mut().enumerate() {
            if (h >> bit) & 1 == 1 {
                *slot += 1;
            } else {
                *slot -= 1;
            }
        }
    }
    let mut sig: u64 = 0;
    for (bit, &val) in acc.iter().enumerate() {
        if val > 0 {
            sig |= 1u64 << bit;
        }
    }
    format!("{sig:016x}")
}

#[must_use]
pub fn hamming_distance64(hex_a: &str, hex_b: &str) -> u32 {
    let a = u64::from_str_radix(hex_a, 16).unwrap_or(0);
    let b = u64::from_str_radix(hex_b, 16).unwrap_or(0);
    (a ^ b).count_ones()
}

#[must_use]
pub fn shingle_jaccard(left: &HashSet<String>, right: &HashSet<String>) -> f64 {
    if left.is_empty() || right.is_empty() {
        return 0.0;
    }
    let (small, large) = if left.len() <= right.len() {
        (left, right)
    } else {
        (right, left)
    };
    let inter = small.iter().filter(|s| large.contains(*s)).count();
    if inter == 0 {
        return 0.0;
    }
    inter as f64 / (left.len() + right.len() - inter) as f64
}

const INVALID_CITED_OUTLETS: &[&str] = &[
    "了解", "知情人士", "消息人士", "报道", "统计", "分析", "公开资料", "相关人士", "业内人士",
    "sources", "reports", "people", "officials", "analysts", "data", "a report", "the report",
];

#[must_use]
pub fn extract_cited_attribution(title: &str, excerpt: &str) -> (Option<String>, Option<String>) {
    static ZH_RES: OnceLock<Vec<Regex>> = OnceLock::new();
    static EN_RE: OnceLock<Option<Regex>> = OnceLock::new();

    let combined = format!("{title} {excerpt}");
    let trimmed = combined.trim();
    let zh_res = ZH_RES.get_or_init(|| {
        [
            r"据\s*([A-Za-z0-9\u{4e00}-\u{9fff}·.\s]{2,18}?)\s*(?:报道|消息|披露|透露|援引|称)",
            r"(?:转自|转载自|综合|来源)\s*[:：]?\s*([A-Za-z0-9\u{4e00}-\u{9fff}·.\s]{2,18})",
        ]
        .into_iter()
        .filter_map(|p| Regex::new(p).ok())
        .collect()
    });
    let map = outlet_domain_map();
    for re in zh_res {
        if let Some(caps) = re.captures(trimmed) {
            let outlet = caps[1]
                .trim()
                .trim_end_matches(['，', '。', '；', '：', '、', '（', '）', '(', ')', '【', '】']);
            let low = outlet.to_lowercase();
            if outlet.chars().count() >= 2 && !INVALID_CITED_OUTLETS.contains(&low.as_str()) {
                let dom = map
                    .get(low.as_str())
                    .or_else(|| map.get(outlet))
                    .map(|&s| s.to_string());
                return (Some(outlet.to_string()), dom);
            }
        }
    }
    if let Some(re) = EN_RE
        .get_or_init(|| {
            Regex::new(r"\b(?:according to|reported by|citing|via)\s+([A-Z][A-Za-z0-9&'.-]*(?:\s+[A-Z][A-Za-z0-9&'.-]*){0,3})").ok()
        })
        .as_ref()
    {
        if let Some(caps) = re.captures(trimmed) {
            let outlet = caps[1].trim();
            let low = outlet.to_lowercase();
            if outlet.len() >= 2 && !INVALID_CITED_OUTLETS.contains(&low.as_str()) {
                let dom = map.get(low.as_str()).map(|&s| s.to_string());
                return (Some(outlet.to_string()), dom);
            }
        }
    }
    (None, None)
}

fn rep_priority(s: &ProvenanceSourceInput) -> (u8, i64, i64, u8, &str) {
    let domain = extract_host_domain(&s.url);
    let primary_rank = if is_primary_official_domain(domain.as_deref()) {
        0
    } else if AGGREGATOR_PLATFORMS.contains(&s.platform.as_str()) {
        2
    } else {
        1
    };
    let trusted_time = if s.time_trusted {
        s.published_at_ms.unwrap_or(i64::MAX)
    } else {
        i64::MAX
    };
    let observed = s.captured_at_ms;
    let has_full = if s.article_cached { 0 } else { 1 };
    (primary_rank, trusted_time, observed, has_full, s.id.as_str())
}

struct Dsu {
    parent: Vec<usize>,
}

impl Dsu {
    fn new(n: usize) -> Self {
        Self {
            parent: (0..n).collect(),
        }
    }

    fn find(&mut self, i: usize) -> usize {
        if self.parent[i] == i {
            return i;
        }
        let r = self.find(self.parent[i]);
        self.parent[i] = r;
        r
    }

    fn union(&mut self, a: usize, b: usize) {
        let ra = self.find(a);
        let rb = self.find(b);
        if ra != rb {
            self.parent[rb] = ra;
        }
    }
}

/// Compute deterministic reprint grouping and neutral provenance labels within a topic cluster.
pub fn compute_topic_provenance_records<F>(
    topic_id: &str,
    sources: &[ProvenanceSourceInput],
    rumor_classifier: F,
    now_ms: i64,
) -> Vec<SourceProvenanceRecord>
where
    F: Fn(&ProvenanceSourceInput) -> (RumorSignal, Option<String>),
{
    if sources.is_empty() {
        return Vec::new();
    }

    struct Prep<'a> {
        src: &'a ProvenanceSourceInput,
        shingles: HashSet<String>,
        simhash: String,
        canon_url: String,
        cited_outlet: Option<String>,
        cited_domain: Option<String>,
        domain: Option<String>,
    }

    let prepared: Vec<Prep<'_>> = sources
        .iter()
        .map(|s| {
            let combined = if !s.excerpt.is_empty() && s.excerpt != s.title {
                format!("{} {}", s.title, s.excerpt)
            } else {
                s.title.clone()
            };
            let shingles = extract_shingles(&combined);
            let simhash = compute_simhash64(&shingles);
            let canon_url = canonicalize_url(&s.url).unwrap_or_else(|| s.url.clone());
            let (cited_outlet, cited_domain) = extract_cited_attribution(&s.title, &s.excerpt);
            let domain = extract_host_domain(&s.url);
            Prep {
                src: s,
                shingles,
                simhash,
                canon_url,
                cited_outlet,
                cited_domain,
                domain,
            }
        })
        .collect();

    let mut dsu = Dsu::new(prepared.len());
    for i in 0..prepared.len() {
        for j in (i + 1)..prepared.len() {
            let same_url = prepared[i].canon_url == prepared[j].canon_url;
            let dist = hamming_distance64(&prepared[i].simhash, &prepared[j].simhash);
            let jacc = if same_url || dist <= 6 {
                1.0
            } else {
                shingle_jaccard(&prepared[i].shingles, &prepared[j].shingles)
            };
            if same_url || dist <= 6 || jacc >= 0.62 {
                dsu.union(i, j);
            }
        }
    }

    let mut groups: HashMap<usize, Vec<usize>> = HashMap::new();
    let mut group_order: Vec<usize> = Vec::new();
    for i in 0..prepared.len() {
        let root = dsu.find(i);
        if !groups.contains_key(&root) {
            group_order.push(root);
        }
        groups.entry(root).or_default().push(i);
    }

    let earliest_non_agg_id = prepared
        .iter()
        .filter(|p| !AGGREGATOR_PLATFORMS.contains(&p.src.platform.as_str()))
        .min_by(|a, b| rep_priority(a.src).cmp(&rep_priority(b.src)))
        .map(|p| p.src.id.as_str());

    let mut results: Vec<Option<SourceProvenanceRecord>> = vec![None; prepared.len()];
    for (seq_idx, root) in group_order.into_iter().enumerate() {
        let mut indices = groups.remove(&root).unwrap_or_default();
        indices.sort_by(|&a, &b| rep_priority(prepared[a].src).cmp(&rep_priority(prepared[b].src)));
        let Some(&rep_idx) = indices.first() else {
            continue;
        };
        let rep_id = &prepared[rep_idx].src.id;
        let rep_prefix: String = rep_id.chars().take(12).collect();
        let group_key = format!("{topic_id}:rg:{}:{rep_prefix}", seq_idx + 1);

        for idx in indices {
            let item = &prepared[idx];
            let is_reprint = idx != rep_idx;
            let provenance_kind = if is_reprint {
                ProvenanceKind::SyndicatedReprint
            } else if item.cited_outlet.is_some() {
                ProvenanceKind::SecondaryAttribution
            } else if is_primary_official_domain(item.domain.as_deref()) {
                ProvenanceKind::PrimaryClue
            } else if earliest_non_agg_id == Some(item.src.id.as_str()) {
                ProvenanceKind::EarliestObserved
            } else {
                ProvenanceKind::Unknown
            };
            let (rumor_signal, rumor_snippet) = rumor_classifier(item.src);
            results[idx] = Some(SourceProvenanceRecord {
                source_id: item.src.id.clone(),
                shingle_sig: item.simhash.clone(),
                reprint_group_key: group_key.clone(),
                is_reprint,
                provenance_kind,
                cited_outlet: item.cited_outlet.clone(),
                cited_domain: item.cited_domain.clone(),
                rumor_signal,
                rumor_snippet,
                computed_at_ms: now_ms,
            });
        }
    }

    results.into_iter().flatten().collect()
}
