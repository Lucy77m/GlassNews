//! R17 conservative report-difference detector + deterministic front-page headline scoring
//! (1:1 port of `src/core/report-diff-pure.ts`).

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;
use serde::{Deserialize, Serialize};
use unicode_normalization::UnicodeNormalization;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DifferenceKind {
    Number,
    Date,
    Status,
}

impl DifferenceKind {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Number => "number",
            Self::Date => "date",
            Self::Status => "status",
        }
    }

    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "number" => Some(Self::Number),
            "date" => Some(Self::Date),
            "status" => Some(Self::Status),
            _ => None,
        }
    }
}

#[derive(Debug, Clone)]
pub struct RevisionInput {
    pub id: i64,
    pub topic_id: String,
    pub source_id: String,
    pub label: String,
    pub observed_at: String,
    pub title: String,
    pub excerpt: String,
    pub url: String,
    pub published_at: Option<String>,
    pub time_basis: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairDifference {
    pub kind: DifferenceKind,
    pub key: String,
    pub before_value: String,
    pub after_value: String,
    pub before_snippet: String,
    pub after_snippet: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceReference {
    pub revision_id: i64,
    pub source_id: String,
    pub label: String,
    pub url: String,
    pub title: String,
    pub excerpt: String,
    pub observed_at: String,
    pub published_at: Option<String>,
    pub time_basis: String,
    pub snippet: String,
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportDifference {
    pub id: String,
    pub topic_id: String,
    pub kind: DifferenceKind,
    pub key: String,
    pub before: EvidenceReference,
    pub after: EvidenceReference,
    pub same_source: bool,
    pub observed_at: String,
}

/// NFKC + lowercase + strip punctuation & whitespace for revision equality checks.
#[must_use]
pub fn normalize_report_text(value: &str) -> String {
    static PUNCT_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let lowered: String = value.nfkc().collect::<String>().to_lowercase();
    match PUNCT_RE
        .get_or_init(|| Regex::new(r"[\p{P}\p{Z}\s]+").ok())
        .as_ref()
    {
        Some(re) => re.replace_all(&lowered, "").into_owned(),
        None => lowered,
    }
}

const CJK_STOP: &[&str] = &[
    "我们", "他们", "这个", "一个", "以及", "表示", "已经", "目前", "今日", "今天", "消息",
    "报道", "最新", "相关", "记者", "北京", "中国",
];

fn object_tokens(text: &str) -> HashSet<String> {
    static EN_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static CJK_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let mut tokens = HashSet::new();
    let lowered = text.to_lowercase();
    if let Some(re) = EN_RE
        .get_or_init(|| Regex::new(r"[a-z][a-z0-9.+-]+").ok())
        .as_ref()
    {
        for m in re.find_iter(&lowered) {
            let tok = m.as_str();
            if tok.len() >= 2 && !tok.bytes().all(|b| b.is_ascii_digit()) {
                tokens.insert(tok.to_string());
            }
        }
    }
    if let Some(re) = CJK_RE
        .get_or_init(|| Regex::new(r"[\u{4e00}-\u{9fff}]{2,}").ok())
        .as_ref()
    {
        for m in re.find_iter(text) {
            let chars: Vec<char> = m.as_str().chars().collect();
            for i in 0..chars.len().saturating_sub(1) {
                let mut bg = String::with_capacity(6);
                bg.push(chars[i]);
                bg.push(chars[i + 1]);
                if !CJK_STOP.contains(&bg.as_str()) {
                    tokens.insert(bg);
                }
            }
        }
    }
    tokens
}

fn shares_token(left: &str, right: &str) -> bool {
    let a = object_tokens(left);
    if a.is_empty() {
        return false;
    }
    !a.is_disjoint(&object_tokens(right))
}

fn model_tokens(text: &str) -> HashSet<String> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    let mut found = HashSet::new();
    let lowered = text.to_lowercase();
    if let Some(re) = RE
        .get_or_init(|| Regex::new(r"[a-z][a-z0-9]*[\s-]?\d+(?:\.\d+)?[a-z0-9]*").ok())
        .as_ref()
    {
        for m in re.find_iter(&lowered) {
            let norm = m
                .as_str()
                .split_whitespace()
                .collect::<Vec<_>>()
                .join("-");
            found.insert(norm);
        }
    }
    found
}

fn year_tokens(text: &str) -> HashSet<String> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    let mut found = HashSet::new();
    if let Some(re) = RE
        .get_or_init(|| Regex::new(r"(?:19|20)\d{2}\s*年").ok())
        .as_ref()
    {
        for m in re.find_iter(text) {
            found.insert(m.as_str().chars().filter(|c| !c.is_whitespace()).collect());
        }
    }
    found
}

/// Conservatively reject pairs that refer to different product models or years.
#[must_use]
pub fn comparable_models(before_text: &str, after_text: &str) -> bool {
    let a_models = model_tokens(before_text);
    let b_models = model_tokens(after_text);
    if !a_models.is_empty() && !b_models.is_empty() && a_models != b_models {
        return false;
    }
    let a_years = year_tokens(before_text);
    let b_years = year_tokens(after_text);
    a_years.is_empty() || b_years.is_empty() || a_years == b_years
}

fn slice_context(text: &str, byte_start: usize, byte_end: usize, radius_chars: usize) -> String {
    let prefix_chars: Vec<char> = text[..byte_start].chars().collect();
    let take_left = prefix_chars.len().saturating_sub(radius_chars);
    let left: String = prefix_chars[take_left..].iter().collect();
    let mid = &text[byte_start..byte_end];
    let right: String = text[byte_end..].chars().take(radius_chars).collect();
    format!("{left}{mid}{right}")
}

fn snippet_for(text: &str, byte_start: usize, byte_end: usize) -> String {
    let mut start = 0usize;
    for (idx, ch) in text.char_indices() {
        if matches!(ch, '。' | '！' | '？' | '!' | '?' | '；' | ';' | '\n') {
            let clause = text[start..idx].trim();
            if !clause.is_empty() && byte_start >= start && byte_start <= idx {
                return clause.chars().take(180).collect();
            }
            start = idx + ch.len_utf8();
        }
    }
    let tail = text[start..].trim();
    if !tail.is_empty() && byte_start >= start {
        return tail.chars().take(180).collect();
    }
    slice_context(text, byte_start, byte_end, 24)
        .chars()
        .take(180)
        .collect()
}

fn unit_alias(raw: &str) -> Option<&'static str> {
    let low = raw.to_lowercase();
    match raw {
        "%" | "％" => Some("percent"),
        "个百分点" => Some("pp"),
        "元" | "人民币" | "RMB" | "CNY" | "￥" | "¥" => Some("CNY"),
        "美元" | "USD" | "US$" | "$" => Some("USD"),
        "港元" | "港币" | "HKD" => Some("HKD"),
        "欧元" | "EUR" | "€" => Some("EUR"),
        "英镑" | "GBP" | "£" => Some("GBP"),
        "日元" | "JPY" => Some("JPY"),
        "人" | "名" => Some("people"),
        "家" => Some("companies"),
        "辆" => Some("vehicles"),
        "台" | "架" | "枚" | "部" => Some("units"),
        "款" => Some("models"),
        "项" | "个" => Some("items"),
        "次" => Some("times"),
        "例" => Some("cases"),
        "天" => Some("days"),
        "小时" => Some("hours"),
        "分钟" => Some("minutes"),
        "秒" => Some("seconds"),
        "周" => Some("weeks"),
        "个月" => Some("months"),
        "倍" => Some("x"),
        "岁" => Some("years-old"),
        "篇" => Some("articles"),
        "条" => Some("posts"),
        "座" => Some("sites"),
        "套" => Some("sets"),
        "首" => Some("songs"),
        "场" => Some("events"),
        "期" => Some("issues"),
        "所" => Some("institutions"),
        "间" => Some("rooms"),
        _ => match low.as_str() {
            "rmb" | "cny" => Some("CNY"),
            "usd" | "us$" => Some("USD"),
            "hkd" => Some("HKD"),
            "eur" => Some("EUR"),
            "gbp" => Some("GBP"),
            "jpy" => Some("JPY"),
            "people" => Some("people"),
            "users" => Some("users"),
            _ => None,
        },
    }
}

fn multiplier_value(raw: &str) -> f64 {
    match raw.to_lowercase().as_str() {
        "万亿" => 1e12,
        "billion" | "bn" => 1e9,
        "亿" => 1e8,
        "million" | "mn" => 1e6,
        "万" => 1e4,
        "千" | "thousand" => 1e3,
        _ => 1.0,
    }
}

#[derive(Debug, Clone)]
pub struct QuantityMention {
    pub value: f64,
    pub unit: &'static str,
    pub key: String,
    pub text: String,
    pub snippet: String,
    pub context: String,
}

#[must_use]
pub fn extract_quantities(text: &str) -> Vec<QuantityMention> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    let Some(re) = RE
        .get_or_init(|| {
            Regex::new(
                r"(?i)(?:(US\$|RMB|CNY|USD|HKD|EUR|GBP|JPY|[$¥￥€£])\s*)?(\d[\d,]*(?:\.\d+)?)\s*(万亿|亿|万|千|billion|million|thousand)?\s*(%|％|个百分点|美元|元|港元|港币|欧元|英镑|日元|people|users|人|名|家|辆|台|架|枚|款|项|个|次|小时|分钟|秒|倍|GB|TB|MB|GHz|MHz|nm|mm|cm|km|kg|ms|fps|℃|度|岁|篇|条|座|套|部|首|场|期|所|间|例)?",
            )
            .ok()
        })
        .as_ref()
    else {
        return Vec::new();
    };

    let mut mentions = Vec::new();
    for caps in re.captures_iter(text) {
        let prefix = caps.get(1).map(|m| m.as_str());
        let Some(num_m) = caps.get(2) else { continue };
        let mult = caps.get(3).map(|m| m.as_str());
        let suffix = caps.get(4).map(|m| m.as_str());
        if prefix.is_none() && mult.is_none() && suffix.is_none() {
            continue;
        }
        let unit_raw = prefix.or(suffix).unwrap_or("");
        let Some(unit) = unit_alias(unit_raw) else {
            continue;
        };
        let Ok(base) = num_m.as_str().replace(',', "").parse::<f64>() else {
            continue;
        };
        if !base.is_finite() {
            continue;
        }
        let value = base * mult.map_or(1.0, multiplier_value);
        let formatted = if (value - value.trunc()).abs() < 1e-9 {
            format!("{}", value as i64)
        } else {
            let rounded = (value * 10_000.0).round() / 10_000.0;
            format!("{rounded}")
        };
        let Some(full) = caps.get(0) else { continue };
        mentions.push(QuantityMention {
            value,
            unit,
            key: format!("qty:{unit}"),
            text: format!("{formatted} {unit}"),
            snippet: snippet_for(text, full.start(), full.end()),
            context: slice_context(text, full.start(), full.end(), 14),
        });
    }
    mentions
}

#[derive(Debug, Clone)]
pub struct DateMention {
    pub value: String,
    pub snippet: String,
    pub context: String,
}

#[must_use]
pub fn extract_dates(text: &str) -> Vec<DateMention> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    let Some(re) = RE
        .get_or_init(|| {
            Regex::new(
                r"(?i)(?:(\d{4})\s*年\s*(\d{1,2})\s*月(?:\s*(\d{1,2})\s*[日号])?)|(?:(\d{1,2})\s*月\s*(\d{1,2})\s*[日号])|(?:(\d{4})-(\d{2})-(\d{2}))|(?:\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:,\s*(\d{4}))?\b)",
            )
            .ok()
        })
        .as_ref()
    else {
        return Vec::new();
    };
    let mut mentions = Vec::new();
    for caps in re.captures_iter(text) {
        let Some(full) = caps.get(0) else { continue };
        let value = if let (Some(y), Some(m)) = (caps.get(1), caps.get(2)) {
            let d = caps
                .get(3)
                .and_then(|x| x.as_str().parse::<u32>().ok())
                .unwrap_or(1);
            let mv = m.as_str().parse::<u32>().unwrap_or(1);
            Some(format!("{}-{mv:02}-{d:02}", y.as_str()))
        } else if let (Some(m), Some(d)) = (caps.get(4), caps.get(5)) {
            let mv = m.as_str().parse::<u32>().unwrap_or(1);
            let dv = d.as_str().parse::<u32>().unwrap_or(1);
            Some(format!("--{mv:02}-{dv:02}"))
        } else if let (Some(y), Some(m), Some(d)) = (caps.get(6), caps.get(7), caps.get(8)) {
            Some(format!("{}-{}-{}", y.as_str(), m.as_str(), d.as_str()))
        } else if let (Some(mon), Some(d)) = (caps.get(9), caps.get(10)) {
            let mv = match mon.as_str().to_ascii_lowercase().as_str() {
                "jan" => 1, "feb" => 2, "mar" => 3, "apr" => 4, "may" => 5, "jun" => 6,
                "jul" => 7, "aug" => 8, "sep" => 9, "oct" => 10, "nov" => 11, "dec" => 12,
                _ => 0,
            };
            let dv = d.as_str().parse::<u32>().unwrap_or(1);
            if mv == 0 {
                None
            } else if let Some(y) = caps.get(11) {
                Some(format!("{}-{mv:02}-{dv:02}", y.as_str()))
            } else {
                Some(format!("--{mv:02}-{dv:02}"))
            }
        } else {
            None
        };
        if let Some(v) = value {
            mentions.push(DateMention {
                value: v,
                snippet: snippet_for(text, full.start(), full.end()),
                context: slice_context(text, full.start(), full.end(), 14),
            });
        }
    }
    mentions
}

struct StatusRule {
    key: &'static str,
    before: Regex,
    after: Regex,
}

fn status_rules() -> &'static [StatusRule] {
    static RULES: OnceLock<Vec<StatusRule>> = OnceLock::new();
    RULES.get_or_init(|| {
        [
            (
                "release-state",
                r"(?i)预告|预热|即将发布|将发布|计划发布|拟发布|将于[^，。]{0,8}(?:发布|上市|开售)|teaser|coming soon",
                r"(?i)正式发布|已发布|正式上线|已上线|已开售|开售|released|now available|officially launched",
            ),
            (
                "confirmation",
                r"(?i)网传|据传|传闻|爆料|疑似|小道消息|rumou?r|leak(?:ed)?|allegedly|reportedly|unconfirmed",
                r"(?i)官宣|确认|证实|正式宣布|confirmed|officially announced",
            ),
            (
                "debunk",
                r"(?i)网传|据传|传闻|爆料|疑似|小道消息|rumou?r|leak(?:ed)?|allegedly|reportedly|unconfirmed",
                r"(?i)辟谣|否认|不实|系谣言|假消息|回应称不属实|澄清无此事|debunked|denied|false claim|refutes?",
            ),
            (
                "approval",
                r"(?i)未通过|否决|驳回|拒绝批准|rejected",
                r"(?i)获批|批准|通过审批|approved",
            ),
            (
                "operation-state",
                r"(?i)暂停|停运|停摆|服务中断|suspended|halted|paused",
                r"(?i)恢复运营|已恢复|重启服务|resumed|restored",
            ),
            (
                "sale-state",
                r"(?i)在售|仍在售|正常发售|on sale|available",
                r"(?i)停售|下架|停止服务|停运关停|discontinued|shut down|pulled",
            ),
        ]
        .into_iter()
        .filter_map(|(key, b, a)| {
            Some(StatusRule {
                key,
                before: Regex::new(b).ok()?,
                after: Regex::new(a).ok()?,
            })
        })
        .collect()
    })
}

fn sentence_start_byte(text: &str, byte_idx: usize) -> usize {
    for (idx, ch) in text[..byte_idx].char_indices().rev() {
        if matches!(ch, '。' | '！' | '？' | '!' | '?' | '；' | ';' | '\n') {
            return idx + ch.len_utf8();
        }
    }
    0
}

fn clause_start_byte(text: &str, byte_idx: usize) -> usize {
    for (idx, ch) in text[..byte_idx].char_indices().rev() {
        if matches!(ch, '，' | ',' | '。' | '！' | '？' | '!' | '?' | '；' | ';' | '\n') {
            return idx + ch.len_utf8();
        }
    }
    0
}

fn is_prospective_mention(text: &str, start_byte: usize) -> bool {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    let cs = clause_start_byte(text, start_byte);
    let clause = &text[cs..start_byte];
    let chars: Vec<char> = clause.chars().collect();
    let tail: String = chars[chars.len().saturating_sub(24)..].iter().collect();
    RE.get_or_init(|| {
        Regex::new(r"(?i)(?:将于|将在|即将|计划|拟于?|预计|有望|稍后|明年|年底|月底|下月|下周|will|plans?\s+to|expected\s+to|scheduled\s+to|upcoming)\s*[^，。；;]{0,8}$").ok()
    })
    .as_ref()
    .is_some_and(|re| re.is_match(&tail))
}

fn is_negated_rumor_object(text: &str, own_spans: &[(usize, usize)], mention_start: usize) -> bool {
    let sent_start = sentence_start_byte(text, mention_start);
    own_spans.iter().any(|&(os, _)| {
        os >= sent_start
            && os <= mention_start
            && text[os..mention_start].chars().count() <= 80
    })
}

fn detect_status(text: &str, is_before: bool) -> Vec<(String, String, String)> {
    let mut results = Vec::new();
    for rule in status_rules() {
        let (own, opposite) = if is_before {
            (&rule.before, &rule.after)
        } else {
            (&rule.after, &rule.before)
        };
        let own_spans: Vec<(usize, usize)> = own
            .find_iter(text)
            .filter(|m| !m.as_str().is_empty())
            .map(|m| (m.start(), m.end()))
            .collect();
        if own_spans.is_empty() {
            continue;
        }
        let mut contradictory = false;
        for m in opposite.find_iter(text) {
            if m.as_str().is_empty() {
                continue;
            }
            if own_spans.iter().any(|&(os, oe)| m.start() >= os && m.end() <= oe) {
                continue;
            }
            if is_before && is_prospective_mention(text, m.start()) {
                continue;
            }
            if !is_before
                && rule.key == "debunk"
                && is_negated_rumor_object(text, &own_spans, m.start())
            {
                continue;
            }
            contradictory = true;
            break;
        }
        if contradictory {
            continue;
        }
        let (fs, fe) = own_spans[0];
        results.push((
            format!("status:{}", rule.key),
            text[fs..fe].to_string(),
            snippet_for(text, fs, fe),
        ));
    }
    results
}

fn unique_qty_by_value(list: Vec<QuantityMention>) -> Vec<QuantityMention> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for item in list {
        if seen.insert(item.value.to_bits()) {
            out.push(item);
        }
    }
    out
}

fn unique_date_by_value(list: Vec<DateMention>) -> Vec<DateMention> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for item in list {
        if seen.insert(item.value.clone()) {
            out.push(item);
        }
    }
    out
}

fn quantity_diffs(before_text: &str, after_text: &str, dedup: bool) -> Vec<PairDifference> {
    let before = extract_quantities(before_text);
    let after = extract_quantities(after_text);
    let mut keys: Vec<String> = Vec::new();
    let mut key_seen = HashSet::new();
    for item in before.iter().chain(after.iter()) {
        if key_seen.insert(item.key.clone()) {
            keys.push(item.key.clone());
        }
    }
    let mut diffs = Vec::new();
    for key in keys {
        let raw_b: Vec<QuantityMention> = before.iter().filter(|i| i.key == key).cloned().collect();
        let raw_a: Vec<QuantityMention> = after.iter().filter(|i| i.key == key).cloned().collect();
        let b = if dedup { unique_qty_by_value(raw_b) } else { raw_b };
        let a = if dedup { unique_qty_by_value(raw_a) } else { raw_a };
        if b.len() != 1 || a.len() != 1 {
            continue;
        }
        if (b[0].value - a[0].value).abs() < 1e-12 {
            continue;
        }
        if !shares_token(&b[0].context, &a[0].context) {
            continue;
        }
        diffs.push(PairDifference {
            kind: DifferenceKind::Number,
            key,
            before_value: b[0].text.clone(),
            after_value: a[0].text.clone(),
            before_snippet: b[0].snippet.clone(),
            after_snippet: a[0].snippet.clone(),
        });
    }
    diffs
}

fn date_diffs(before_text: &str, after_text: &str, dedup: bool) -> Vec<PairDifference> {
    let raw_b = extract_dates(before_text);
    let raw_a = extract_dates(after_text);
    let before = if dedup { unique_date_by_value(raw_b) } else { raw_b };
    let after = if dedup { unique_date_by_value(raw_a) } else { raw_a };
    if before.len() != 1 || after.len() != 1 {
        return Vec::new();
    }
    if before[0].value == after[0].value {
        return Vec::new();
    }
    if !shares_token(&before[0].context, &after[0].context) {
        return Vec::new();
    }
    vec![PairDifference {
        kind: DifferenceKind::Date,
        key: "date".to_string(),
        before_value: before[0].value.clone(),
        after_value: after[0].value.clone(),
        before_snippet: before[0].snippet.clone(),
        after_snippet: after[0].snippet.clone(),
    }]
}

fn status_diffs(before_text: &str, after_text: &str) -> Vec<PairDifference> {
    let before = detect_status(before_text, true);
    let after = detect_status(after_text, false);
    let mut diffs = Vec::new();
    for (bk, bt, bs) in &before {
        for (ak, at, asnip) in &after {
            if ak != bk {
                continue;
            }
            if !shares_token(before_text, after_text) {
                continue;
            }
            diffs.push(PairDifference {
                kind: DifferenceKind::Status,
                key: ak.clone(),
                before_value: bt.clone(),
                after_value: at.clone(),
                before_snippet: bs.clone(),
                after_snippet: asnip.clone(),
            });
            break;
        }
    }
    diffs
}

/// Compare two revisions and return only conservative, verifiable differences.
#[must_use]
pub fn diff_revision_pair(before: &RevisionInput, after: &RevisionInput) -> Vec<PairDifference> {
    let before_text = format!("{}。{}", before.title, before.excerpt);
    let after_text = format!("{}。{}", after.title, after.excerpt);
    if normalize_report_text(&format!("{}{}", before.title, before.excerpt))
        == normalize_report_text(&format!("{}{}", after.title, after.excerpt))
    {
        return Vec::new();
    }
    if !comparable_models(&before_text, &after_text) {
        return Vec::new();
    }
    let dedup = before.excerpt != before.title && after.excerpt != after.title;
    let mut out = quantity_diffs(&before_text, &after_text, dedup);
    out.extend(date_diffs(&before_text, &after_text, dedup));
    out.extend(status_diffs(&before_text, &after_text));
    out
}

fn make_evidence(rev: &RevisionInput, snippet: String, value: String) -> EvidenceReference {
    let trusted = rev.time_basis == "source-published" || rev.time_basis == "source-updated";
    EvidenceReference {
        revision_id: rev.id,
        source_id: rev.source_id.clone(),
        label: if rev.label.is_empty() {
            rev.source_id.clone()
        } else {
            rev.label.clone()
        },
        url: rev.url.clone(),
        title: rev.title.clone(),
        excerpt: rev.excerpt.clone(),
        observed_at: rev.observed_at.clone(),
        published_at: if trusted {
            rev.published_at.clone()
        } else {
            None
        },
        time_basis: rev.time_basis.clone(),
        snippet,
        value,
    }
}

#[must_use]
pub fn build_report_difference(
    before: &RevisionInput,
    after: &RevisionInput,
    diff: &PairDifference,
) -> ReportDifference {
    ReportDifference {
        id: format!(
            "{}|{}|{}|{}|{}",
            after.topic_id,
            diff.kind.as_str(),
            diff.key,
            before.id,
            after.id
        ),
        topic_id: after.topic_id.clone(),
        kind: diff.kind,
        key: diff.key.clone(),
        before: make_evidence(before, diff.before_snippet.clone(), diff.before_value.clone()),
        after: make_evidence(after, diff.after_snippet.clone(), diff.after_value.clone()),
        same_source: before.source_id == after.source_id,
        observed_at: after.observed_at.clone(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedDifferenceId {
    pub topic_id: String,
    pub kind: DifferenceKind,
    pub key: String,
    pub before_id: i64,
    pub after_id: i64,
}

#[must_use]
pub fn parse_difference_id(difference_id: &str) -> Option<ParsedDifferenceId> {
    let parts: Vec<&str> = difference_id.split('|').collect();
    if parts.len() != 5 {
        return None;
    }
    let topic_id = parts[0];
    let kind = DifferenceKind::parse(parts[1])?;
    let key = parts[2];
    let before_id: i64 = parts[3].parse().ok()?;
    let after_id: i64 = parts[4].parse().ok()?;
    if topic_id.is_empty() || key.is_empty() || before_id <= 0 || after_id <= 0 {
        return None;
    }
    Some(ParsedDifferenceId {
        topic_id: topic_id.to_string(),
        kind,
        key: key.to_string(),
        before_id,
        after_id,
    })
}

// ── R17 deterministic front-page scoring (35% / 30% / 20% / 15%) ─────────────

const DAY_MS: f64 = 24.0 * 3_600_000.0;

#[must_use]
pub fn clamp01(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        0.0
    }
}

#[derive(Debug, Clone, Copy)]
pub struct FrontPageScoreInput {
    pub coverage_count: usize,
    pub best_rank: Option<i64>,
    pub now_ms: i64,
    pub latest_revision_ms: i64,
    pub effective_update: bool,
    pub surge_delta: i64,
}

#[must_use]
pub fn score_front_page_headline(input: FrontPageScoreInput) -> f64 {
    let coverage_score = clamp01(input.coverage_count as f64 / 3.0);
    let rank_score = input
        .best_rank
        .map_or(0.0, |r| clamp01((51.0 - r as f64) / 50.0));
    let freshness = if input.effective_update {
        1.0
    } else {
        clamp01(1.0 - (input.now_ms - input.latest_revision_ms) as f64 / DAY_MS)
    };
    let surge_score = clamp01(input.surge_delta as f64 / 20.0);
    let raw = coverage_score * 0.35 + rank_score * 0.30 + freshness * 0.20 + surge_score * 0.15;
    (raw * 1_000_000.0).round() / 1_000_000.0
}

/// Helper to deduplicate differences across a list of revisions by `(kind, key, before, after)`.
pub fn collect_topic_differences(
    revisions: &[RevisionInput],
    max_pairs: usize,
) -> Vec<ReportDifference> {
    let mut seen = HashMap::<String, ReportDifference>::new();
    let mut order = Vec::new();
    let cap = revisions.len().min(60);
    for i in 0..cap {
        for j in (i + 1)..cap {
            for pair in diff_revision_pair(&revisions[i], &revisions[j]) {
                let key = format!(
                    "{}|{}|{}|{}",
                    pair.kind.as_str(),
                    pair.key,
                    pair.before_value,
                    pair.after_value
                );
                if let std::collections::hash_map::Entry::Vacant(e) = seen.entry(key) {
                    order.push(e.key().clone());
                    e.insert(build_report_difference(&revisions[i], &revisions[j], &pair));
                    if order.len() >= max_pairs {
                        return order.into_iter().filter_map(|k| seen.remove(&k)).collect();
                    }
                }
            }
        }
    }
    order.into_iter().filter_map(|k| seen.remove(&k)).collect()
}

#[cfg(test)]
mod proptests {
    use super::*;
    use proptest::prelude::*;

    fn mk_rev(id: i64, title: String, excerpt: String) -> RevisionInput {
        RevisionInput {
            id,
            topic_id: "topic-prop".to_string(),
            source_id: format!("src-{id}"),
            label: "test".to_string(),
            observed_at: "2026-12-20T00:00:00Z".to_string(),
            title,
            excerpt,
            url: "https://example.com/a".to_string(),
            published_at: None,
            time_basis: "unknown".to_string(),
        }
    }

    proptest! {
        #[test]
        fn identical_reprint_yields_zero_differences(
            title in "[a-zA-Z0-9\\u{4e00}-\\u{9fff} %￥$.,!?:;]{1,80}",
            excerpt in "[a-zA-Z0-9\\u{4e00}-\\u{9fff} %￥$.,!?:;]{0,120}",
        ) {
            let a = mk_rev(1, title.clone(), excerpt.clone());
            let b = mk_rev(2, title, excerpt);
            prop_assert!(diff_revision_pair(&a, &b).is_empty());
        }

        #[test]
        fn different_model_numbers_never_trigger_false_diffs(
            m1 in 1u32..50,
            m2 in 51u32..99,
            p1 in 100u32..500,
            p2 in 600u32..999,
        ) {
            let a = mk_rev(1, format!("Model X{m1} 售价 {p1} 元"), String::new());
            let b = mk_rev(2, format!("Model X{m2} 售价 {p2} 元"), String::new());
            prop_assert!(diff_revision_pair(&a, &b).is_empty());
        }

        #[test]
        fn different_years_never_trigger_false_diffs(
            y1 in 2010u32..2019,
            y2 in 2020u32..2029,
            v1 in 10u32..40,
            v2 in 50u32..90,
        ) {
            let a = mk_rev(1, format!("{y1}年营收增长{v1}%"), String::new());
            let b = mk_rev(2, format!("{y2}年营收增长{v2}%"), String::new());
            prop_assert!(diff_revision_pair(&a, &b).is_empty());
        }

        #[test]
        fn same_text_dual_status_never_produces_false_status_diff(
            subject in "[A-Z][a-z]{3,10}",
        ) {
            let a = mk_rev(1, format!("{subject} 预告与已发布版本完整回顾"), String::new());
            let b = mk_rev(2, format!("{subject} 预告与已发布版本详细对比"), String::new());
            let diffs = diff_revision_pair(&a, &b);
            prop_assert!(diffs.iter().all(|d| d.kind != DifferenceKind::Status));
        }
    }
}
