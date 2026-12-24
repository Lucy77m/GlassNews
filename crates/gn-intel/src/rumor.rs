//! R18 Zero-AI deterministic rumor signal classification, 6-domain categorization,
//! and event-level state transition with bidirectional evidence quotes.

use std::sync::OnceLock;

use gn_domain::RumorBadgeState;
use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::provenance::{ProvenanceSourceInput, RumorSignal};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RumorDomain {
    TechAi,
    FinanceBiz,
    Society,
    EntGossip,
    Sports,
    General,
}

impl RumorDomain {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::TechAi => "tech-ai",
            Self::FinanceBiz => "finance-biz",
            Self::Society => "society",
            Self::EntGossip => "ent-gossip",
            Self::Sports => "sports",
            Self::General => "general",
        }
    }

    #[must_use]
    pub fn parse(raw: &str) -> Self {
        match raw {
            "tech-ai" => Self::TechAi,
            "finance-biz" => Self::FinanceBiz,
            "society" => Self::Society,
            "ent-gossip" => Self::EntGossip,
            "sports" => Self::Sports,
            _ => Self::General,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RumorState {
    None,
    Unverified,
    Confirmed,
    Debunked,
    Disputed,
    MarketSignal,
}

impl RumorState {
    /// Frontend contract string (`none|unverified|confirmed|debunked|disputed|market_signal`).
    #[must_use]
    pub const fn as_contract_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Unverified => "unverified",
            Self::Confirmed => "confirmed",
            Self::Debunked => "debunked",
            Self::Disputed => "disputed",
            Self::MarketSignal => "market_signal",
        }
    }

    /// SQLite STRICT v1 `topic_rumor_state.auto_state` column string
    /// (`none|unverified|corroborated|debunked`).
    #[must_use]
    pub const fn as_db_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Unverified | Self::Disputed | Self::MarketSignal => "unverified",
            Self::Confirmed => "corroborated",
            Self::Debunked => "debunked",
        }
    }

    #[must_use]
    pub fn from_db_str(raw: &str) -> Self {
        match raw {
            "unverified" => Self::Unverified,
            "corroborated" | "confirmed" => Self::Confirmed,
            "debunked" => Self::Debunked,
            "disputed" => Self::Disputed,
            "market_signal" => Self::MarketSignal,
            _ => Self::None,
        }
    }

    /// Convert to `gn_domain::RumorBadgeState` so the front-page headline gate
    /// enforces compile-time unverified rumor isolation.
    #[must_use]
    pub fn to_badge_state(self) -> Option<RumorBadgeState> {
        match self {
            Self::None => None,
            Self::Unverified => Some(RumorBadgeState::Unverified),
            Self::Confirmed | Self::MarketSignal => Some(RumorBadgeState::Corroborated),
            Self::Debunked => Some(RumorBadgeState::Debunked),
            Self::Disputed => Some(RumorBadgeState::Unverified),
        }
    }
}

fn rumor_cue_re() -> Option<&'static Regex> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)网传|据传|传闻|爆料|疑似|小道消息|知情人士透露|消息人士称|传言|瓜田|被曝|或将|rumou?r|leak(?:ed|s)?|allegedly|reportedly|unconfirmed|insider\s+(?:says|claims|reports)|speculation").ok()
    })
    .as_ref()
}

fn confirmed_cue_re() -> Option<&'static Regex> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)官宣|官方确认|官方证实|正式宣布|已证实|实锤|确认属实|officially\s+announced|officially\s+confirmed|confirmed\s+by|is\s+official").ok()
    })
    .as_ref()
}

fn debunked_cue_re() -> Option<&'static Regex> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)辟谣|官方否认|否认称|不实消息|系谣言|假消息|回应称不属实|澄清无此事|纯属谣言|已辟谣|debunked|false\s+claim|denied\s+rumou?r|refutes?\s+claim|hoax|fake\s+news|not\s+true").ok()
    })
    .as_ref()
}

fn extract_matching_snippet(title: &str, excerpt: &str, re: &Regex) -> String {
    let combined = format!("{title}。{excerpt}");
    for part in combined.split(['。', '！', '？', '!', '?', '；', ';', '\n']) {
        let trimmed = part.trim();
        if !trimmed.is_empty() && re.is_match(trimmed) {
            return trimmed.chars().take(180).collect();
        }
    }
    title.chars().take(180).collect()
}

/// Deterministic per-source rumor signal classifier (Zero-AI).
#[must_use]
pub fn classify_source_rumor_signal(source: &ProvenanceSourceInput) -> (RumorSignal, Option<String>) {
    if source.platform == "polymarket" {
        let base = if source.excerpt.is_empty() {
            &source.title
        } else {
            &source.excerpt
        };
        return (RumorSignal::MarketSignal, Some(base.chars().take(180).collect()));
    }
    let text = format!("{} {}", source.title, source.excerpt);
    let has_debunk = debunked_cue_re().is_some_and(|re| re.is_match(&text));
    let has_confirm = confirmed_cue_re().is_some_and(|re| re.is_match(&text));
    let has_rumor = rumor_cue_re().is_some_and(|re| re.is_match(&text));

    if has_debunk && has_confirm {
        let snip = debunked_cue_re()
            .map(|re| extract_matching_snippet(&source.title, &source.excerpt, re));
        return (RumorSignal::Disputed, snip);
    }
    if has_debunk {
        let snip = debunked_cue_re()
            .map(|re| extract_matching_snippet(&source.title, &source.excerpt, re));
        return (RumorSignal::Debunked, snip);
    }
    if has_confirm {
        let snip = confirmed_cue_re()
            .map(|re| extract_matching_snippet(&source.title, &source.excerpt, re));
        return (RumorSignal::Confirmed, snip);
    }
    if has_rumor {
        let snip = rumor_cue_re()
            .map(|re| extract_matching_snippet(&source.title, &source.excerpt, re));
        return (RumorSignal::Rumor, snip);
    }
    (RumorSignal::None, None)
}

/// 6-domain rumor categorization (`tech-ai|finance-biz|society|ent-gossip|sports|general`).
#[must_use]
pub fn classify_rumor_domain(category: &str, title: &str, excerpt: &str) -> RumorDomain {
    static RULES: OnceLock<Vec<(RumorDomain, Regex)>> = OnceLock::new();
    let cat = category.to_ascii_lowercase();
    match cat.as_str() {
        "sports" => return RumorDomain::Sports,
        "ai" | "tech" => return RumorDomain::TechAi,
        "finance" => return RumorDomain::FinanceBiz,
        "culture" => return RumorDomain::EntGossip,
        _ => {}
    }
    let text = format!("{title} {excerpt}");
    let rules = RULES.get_or_init(|| {
        [
            (RumorDomain::Sports, r"(?i)转会|伤病|换帅|季后赛|英超|西甲|欧冠|国足|主帅|球员|nba|nfl|mlb|ufc|f1|transfer|injury|coach|playoff"),
            (RumorDomain::EntGossip, r"(?i)明星|演员|歌手|导演|塌房|恋情|离婚|撤档|综艺|剧集|票房|游戏|主机|手游|吃瓜|瓜田|celebrity|box office|movie|album|casting|console|gaming"),
            (RumorDomain::TechAi, r"(?i)ai|大模型|芯片|手机|苹果|华为|小米|英伟达|开源|算力|机器人|自动驾驶|openai|anthropic|claude|gpt|gemini|nvidia|iphone|macbook|semiconductor|gpu"),
            (RumorDomain::FinanceBiz, r"(?i)融资|估值|并购|收购|裁员|财报|营收|降息|加息|利率|上市|ipo|股价|银行|房贷|merger|acquisition|layoff|valuation|funding|earnings|fed|stock"),
            (RumorDomain::Society, r"(?i)地铁|高校|社保|医保|票价|政策|停运|停服|交通|食品安全|警方|通报|官方回应|subway|university|policy|police|public"),
        ]
        .into_iter()
        .filter_map(|(d, pat)| Regex::new(pat).ok().map(|re| (d, re)))
        .collect()
    });
    for (domain, re) in rules {
        if re.is_match(&text) {
            return *domain;
        }
    }
    if cat == "society" {
        return RumorDomain::Society;
    }
    RumorDomain::General
}

#[derive(Debug, Clone)]
pub struct RumorSignalItem {
    pub source_id: String,
    pub title: String,
    pub signal: RumorSignal,
    pub rumor_snippet: Option<String>,
    pub captured_at_ms: Option<i64>,
    pub published_at_ms: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RumorTransitionResult {
    pub auto_state: RumorState,
    pub before_source_id: Option<String>,
    pub before_snippet: Option<String>,
    pub after_source_id: Option<String>,
    pub after_snippet: Option<String>,
    pub transitioned_at_ms: Option<i64>,
}

/// Deterministic event-level rumor state transition & bidirectional quote extraction.
#[must_use]
pub fn resolve_rumor_transition(items: &[RumorSignalItem], now_ms: i64) -> RumorTransitionResult {
    let market: Vec<&RumorSignalItem> = items
        .iter()
        .filter(|x| x.signal == RumorSignal::MarketSignal)
        .collect();
    let rumors: Vec<&RumorSignalItem> = items
        .iter()
        .filter(|x| x.signal == RumorSignal::Rumor)
        .collect();
    let confirms: Vec<&RumorSignalItem> = items
        .iter()
        .filter(|x| x.signal == RumorSignal::Confirmed)
        .collect();
    let debunks: Vec<&RumorSignalItem> = items
        .iter()
        .filter(|x| x.signal == RumorSignal::Debunked)
        .collect();
    let disputed: Vec<&RumorSignalItem> = items
        .iter()
        .filter(|x| x.signal == RumorSignal::Disputed)
        .collect();

    if !market.is_empty() && rumors.is_empty() && confirms.is_empty() && debunks.is_empty() {
        let first = market[0];
        return RumorTransitionResult {
            auto_state: RumorState::MarketSignal,
            before_source_id: Some(first.source_id.clone()),
            before_snippet: Some(
                first
                    .rumor_snippet
                    .clone()
                    .unwrap_or_else(|| first.title.clone()),
            ),
            after_source_id: None,
            after_snippet: None,
            transitioned_at_ms: None,
        };
    }

    if !disputed.is_empty() || (!confirms.is_empty() && !debunks.is_empty()) {
        let anchor = rumors
            .first()
            .or_else(|| confirms.first())
            .or_else(|| disputed.first())
            .copied();
        let tail = debunks
            .last()
            .or_else(|| disputed.last())
            .copied();
        return RumorTransitionResult {
            auto_state: RumorState::Disputed,
            before_source_id: anchor.map(|a| a.source_id.clone()),
            before_snippet: anchor.and_then(|a| a.rumor_snippet.clone()),
            after_source_id: tail.map(|t| t.source_id.clone()),
            after_snippet: tail.and_then(|t| t.rumor_snippet.clone()),
            transitioned_at_ms: Some(
                debunks
                    .last()
                    .or_else(|| disputed.first())
                    .and_then(|x| x.captured_at_ms)
                    .unwrap_or(now_ms),
            ),
        };
    }

    if !rumors.is_empty() && !debunks.is_empty() {
        let before = rumors[0];
        let after = debunks[debunks.len() - 1];
        return RumorTransitionResult {
            auto_state: RumorState::Debunked,
            before_source_id: Some(before.source_id.clone()),
            before_snippet: Some(
                before
                    .rumor_snippet
                    .clone()
                    .unwrap_or_else(|| before.title.clone()),
            ),
            after_source_id: Some(after.source_id.clone()),
            after_snippet: Some(
                after
                    .rumor_snippet
                    .clone()
                    .unwrap_or_else(|| after.title.clone()),
            ),
            transitioned_at_ms: Some(
                after
                    .captured_at_ms
                    .or(after.published_at_ms)
                    .unwrap_or(now_ms),
            ),
        };
    }

    if !rumors.is_empty() && !confirms.is_empty() {
        let before = rumors[0];
        let after = confirms[confirms.len() - 1];
        return RumorTransitionResult {
            auto_state: RumorState::Confirmed,
            before_source_id: Some(before.source_id.clone()),
            before_snippet: Some(
                before
                    .rumor_snippet
                    .clone()
                    .unwrap_or_else(|| before.title.clone()),
            ),
            after_source_id: Some(after.source_id.clone()),
            after_snippet: Some(
                after
                    .rumor_snippet
                    .clone()
                    .unwrap_or_else(|| after.title.clone()),
            ),
            transitioned_at_ms: Some(
                after
                    .captured_at_ms
                    .or(after.published_at_ms)
                    .unwrap_or(now_ms),
            ),
        };
    }

    if !rumors.is_empty() {
        let first = rumors[0];
        return RumorTransitionResult {
            auto_state: RumorState::Unverified,
            before_source_id: Some(first.source_id.clone()),
            before_snippet: Some(
                first
                    .rumor_snippet
                    .clone()
                    .unwrap_or_else(|| first.title.clone()),
            ),
            after_source_id: None,
            after_snippet: None,
            transitioned_at_ms: None,
        };
    }

    if !debunks.is_empty() {
        let last = debunks[debunks.len() - 1];
        return RumorTransitionResult {
            auto_state: RumorState::Debunked,
            before_source_id: None,
            before_snippet: None,
            after_source_id: Some(last.source_id.clone()),
            after_snippet: Some(
                last.rumor_snippet
                    .clone()
                    .unwrap_or_else(|| last.title.clone()),
            ),
            transitioned_at_ms: Some(last.captured_at_ms.unwrap_or(now_ms)),
        };
    }

    RumorTransitionResult {
        auto_state: RumorState::None,
        before_source_id: None,
        before_snippet: None,
        after_source_id: None,
        after_snippet: None,
        transitioned_at_ms: None,
    }
}
