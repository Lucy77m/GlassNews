//! R15/R22 Zero-AI deterministic smart channel matcher and local If-Then rule engine
//! (quiet hours across midnight, deduplication `(rule_id, entity_key)`, cooldown, daily limit).

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use crate::lifecycle::format_utc_iso;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SmartChannelRumorFilter {
    Any,
    ExcludeUnverified,
    OnlyUnverified,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartChannelRuleInput {
    #[serde(default)]
    pub include_keywords: Vec<String>,
    #[serde(default)]
    pub exclude_keywords: Vec<String>,
    #[serde(default)]
    pub categories: Vec<String>,
    #[serde(default)]
    pub platforms: Vec<String>,
    pub min_heat_index: Option<f64>,
    pub rumor_filter: Option<SmartChannelRumorFilter>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleClusterSource {
    pub platform: Option<String>,
    pub source_label: Option<String>,
    pub title: Option<String>,
    pub excerpt: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleClusterInput {
    pub id: Option<String>,
    pub headline: String,
    #[serde(default)]
    pub neutral_summary: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub category: Option<String>,
    pub is_ai_related: Option<bool>,
    pub heat_index: Option<f64>,
    pub platform_count: Option<usize>,
    pub temperature_gap_score: Option<f64>,
    #[serde(default)]
    pub lifecycle_badges: Vec<String>,
    #[serde(default)]
    pub sources: Vec<RuleClusterSource>,
    pub rumor_state: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationRuleConditions {
    #[serde(default)]
    pub keywords: Vec<String>,
    #[serde(default)]
    pub exclude_keywords: Vec<String>,
    #[serde(default)]
    pub categories: Vec<String>,
    #[serde(default)]
    pub platforms: Vec<String>,
    pub min_heat_index: Option<f64>,
    pub min_platform_count: Option<usize>,
    pub min_temperature_gap: Option<f64>,
    #[serde(default)]
    pub lifecycle_badges: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationRuleActions {
    #[serde(default)]
    pub route_to_channel: bool,
    #[serde(default)]
    pub promoted_to_sidebar: bool,
    #[serde(default)]
    pub pin_boost: bool,
    #[serde(default)]
    pub mute: bool,
    #[serde(default)]
    pub auto_bookmark: bool,
    #[serde(default)]
    pub auto_offline_cache: bool,
    #[serde(default)]
    pub desktop_notify: bool,
    #[serde(default)]
    pub webhook_channel_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAutomationRule {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub conditions: AutomationRuleConditions,
    pub actions: AutomationRuleActions,
    pub quiet_hours_start: Option<String>,
    pub quiet_hours_end: Option<String>,
    pub cooldown_minutes: Option<i64>,
    pub daily_limit: Option<usize>,
}

#[derive(Debug, Clone)]
pub struct RuleMatchHistoryEntry {
    pub rule_id: String,
    pub entity_key: String,
    pub matched_at_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RuleEvaluationBlockReason {
    Disabled,
    Conditions,
    QuietHours,
    Duplicate,
    Cooldown,
    DailyLimit,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleEvaluationResult {
    pub rule_id: String,
    pub matched: bool,
    pub blocked_by: Option<RuleEvaluationBlockReason>,
    pub entity_key: String,
    pub dedupe_key: String,
    pub matched_at: String,
    pub action_names: Vec<String>,
    pub webhook_channel_ids: Vec<String>,
}

fn normalize_tokens(values: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for raw in values {
        let tok = raw.trim().to_lowercase();
        if !tok.is_empty() && seen.insert(tok.clone()) {
            out.push(tok);
        }
    }
    out
}

fn candidate_text(c: &RuleClusterInput) -> String {
    let mut parts = vec![c.headline.as_str(), c.neutral_summary.as_str()];
    for t in &c.tags {
        parts.push(t.as_str());
    }
    for s in &c.sources {
        if let Some(ref t) = s.title {
            parts.push(t.as_str());
        }
        if let Some(ref e) = s.excerpt {
            parts.push(e.as_str());
        }
        if let Some(ref l) = s.source_label {
            parts.push(l.as_str());
        }
    }
    parts.join(" ").to_lowercase()
}

fn candidate_platforms(c: &RuleClusterInput) -> Vec<String> {
    let mut keys = HashSet::new();
    for s in &c.sources {
        let plat = s
            .platform
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_lowercase();
        let lbl = s
            .source_label
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_lowercase();
        if !plat.is_empty() {
            keys.insert(plat.clone());
        }
        if plat == "rss" && !lbl.is_empty() {
            keys.insert(format!("rss:{lbl}"));
        }
        if !lbl.is_empty() {
            keys.insert(lbl);
        }
    }
    keys.into_iter().collect()
}

fn matches_category(c: &RuleClusterInput, token: &str) -> bool {
    let cat = c.category.as_deref().unwrap_or("").trim().to_lowercase();
    if !cat.is_empty() && cat == token {
        return true;
    }
    if token == "ai" && (c.is_ai_related == Some(true) || cat == "ai") {
        return true;
    }
    c.tags.iter().any(|t| t.trim().to_lowercase() == token)
}

/// Evaluate a smart channel rule against a candidate topic cluster.
#[must_use]
pub fn match_smart_channel(rule: &SmartChannelRuleInput, candidate: &RuleClusterInput) -> bool {
    let text = candidate_text(candidate);
    let exclude = normalize_tokens(&rule.exclude_keywords);
    if exclude.iter().any(|w| text.contains(w.as_str())) {
        return false;
    }
    let include = normalize_tokens(&rule.include_keywords);
    if !include.is_empty() && !include.iter().any(|w| text.contains(w.as_str())) {
        return false;
    }
    let categories = normalize_tokens(&rule.categories);
    if !categories.is_empty() && !categories.iter().any(|t| matches_category(candidate, t)) {
        return false;
    }
    let platforms = normalize_tokens(&rule.platforms);
    if !platforms.is_empty() {
        let keys = candidate_platforms(candidate);
        let hit = platforms.iter().any(|tok| {
            keys.iter()
                .any(|k| k == tok || k.starts_with(&format!("{tok}:")) || k.contains(tok.as_str()))
        });
        if !hit {
            return false;
        }
    }
    if let Some(min_heat) = rule.min_heat_index {
        if min_heat > 0.0 && candidate.heat_index.unwrap_or(0.0) < min_heat {
            return false;
        }
    }
    let is_unverified = candidate
        .rumor_state
        .as_deref()
        .is_some_and(|s| s.trim().eq_ignore_ascii_case("unverified"));
    match rule.rumor_filter.unwrap_or(SmartChannelRumorFilter::Any) {
        SmartChannelRumorFilter::ExcludeUnverified if is_unverified => return false,
        SmartChannelRumorFilter::OnlyUnverified if !is_unverified => return false,
        _ => {}
    }
    true
}

#[must_use]
pub fn match_rule_conditions(cond: &AutomationRuleConditions, cluster: &RuleClusterInput) -> bool {
    let text = candidate_text(cluster);
    let exclude = normalize_tokens(&cond.exclude_keywords);
    if exclude.iter().any(|w| text.contains(w.as_str())) {
        return false;
    }
    let include = normalize_tokens(&cond.keywords);
    if !include.is_empty() && !include.iter().any(|w| text.contains(w.as_str())) {
        return false;
    }
    let categories = normalize_tokens(&cond.categories);
    if !categories.is_empty() && !categories.iter().any(|t| matches_category(cluster, t)) {
        return false;
    }
    let platforms = normalize_tokens(&cond.platforms);
    if !platforms.is_empty() {
        let keys = candidate_platforms(cluster);
        if !platforms
            .iter()
            .any(|tok| keys.iter().any(|k| k == tok || k.contains(tok.as_str())))
        {
            return false;
        }
    }
    if let Some(min_h) = cond.min_heat_index {
        if min_h > 0.0 && cluster.heat_index.unwrap_or(0.0) < min_h {
            return false;
        }
    }
    if let Some(min_p) = cond.min_platform_count {
        if min_p > 0 && cluster.platform_count.unwrap_or(cluster.sources.len()) < min_p {
            return false;
        }
    }
    if let Some(min_gap) = cond.min_temperature_gap {
        if min_gap > 0.0 && cluster.temperature_gap_score.unwrap_or(0.0) < min_gap {
            return false;
        }
    }
    let req_badges = normalize_tokens(&cond.lifecycle_badges);
    if !req_badges.is_empty() {
        let cluster_badges = normalize_tokens(&cluster.lifecycle_badges);
        if !req_badges.iter().any(|b| cluster_badges.contains(b)) {
            return false;
        }
    }
    true
}

#[must_use]
pub fn parse_clock_minutes(raw: &str) -> Option<i32> {
    let (h_str, m_str) = raw.trim().split_once(':')?;
    let h: i32 = h_str.parse().ok()?;
    let m: i32 = m_str.parse().ok()?;
    if (0..=23).contains(&h) && (0..=59).contains(&m) {
        Some(h * 60 + m)
    } else {
        None
    }
}

#[must_use]
pub fn is_within_quiet_hours_range(now_min: i32, start_min: i32, end_min: i32) -> bool {
    let now = now_min.rem_euclid(1440);
    let start = start_min.rem_euclid(1440);
    let end = end_min.rem_euclid(1440);
    if start == end {
        return false;
    }
    if start < end {
        now >= start && now < end
    } else {
        now >= start || now < end
    }
}

fn day_key_utc(ms: i64) -> String {
    let dt = OffsetDateTime::from_unix_timestamp(ms.div_euclid(1000))
        .unwrap_or(OffsetDateTime::UNIX_EPOCH);
    format!("{:04}-{:02}-{:02}", dt.year(), u8::from(dt.month()), dt.day())
}

#[must_use]
pub fn evaluate_automation_rule(
    rule: &LocalAutomationRule,
    cluster: &RuleClusterInput,
    now_ms: i64,
    history: &[RuleMatchHistoryEntry],
    global_quiet_start: Option<&str>,
    global_quiet_end: Option<&str>,
) -> RuleEvaluationResult {
    let entity_key = cluster
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(160).collect::<String>())
        .unwrap_or_else(|| {
            let norm: String = cluster
                .headline
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
                .to_lowercase()
                .chars()
                .take(150)
                .collect();
            if norm.is_empty() {
                "unknown".to_string()
            } else {
                format!("headline:{norm}")
            }
        });
    let dedupe_key = format!("{}:{entity_key}", rule.id);
    let matched_at = format_utc_iso(now_ms);
    let blocked = |reason: RuleEvaluationBlockReason| RuleEvaluationResult {
        rule_id: rule.id.clone(),
        matched: false,
        blocked_by: Some(reason),
        entity_key: entity_key.clone(),
        dedupe_key: dedupe_key.clone(),
        matched_at: matched_at.clone(),
        action_names: Vec::new(),
        webhook_channel_ids: Vec::new(),
    };

    if !rule.enabled {
        return blocked(RuleEvaluationBlockReason::Disabled);
    }
    if !match_rule_conditions(&rule.conditions, cluster) {
        return blocked(RuleEvaluationBlockReason::Conditions);
    }

    let rule_history: Vec<&RuleMatchHistoryEntry> =
        history.iter().filter(|e| e.rule_id == rule.id).collect();
    if rule_history.iter().any(|e| e.entity_key == entity_key) {
        return blocked(RuleEvaluationBlockReason::Duplicate);
    }

    let qs = rule
        .quiet_hours_start
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .or(global_quiet_start);
    let qe = rule
        .quiet_hours_end
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .or(global_quiet_end);
    if let (Some(s), Some(e)) = (qs.and_then(parse_clock_minutes), qe.and_then(parse_clock_minutes))
    {
        let dt = OffsetDateTime::from_unix_timestamp(now_ms.div_euclid(1000))
            .unwrap_or(OffsetDateTime::UNIX_EPOCH);
        let now_min = i32::from(dt.hour()) * 60 + i32::from(dt.minute());
        if is_within_quiet_hours_range(now_min, s, e) {
            return blocked(RuleEvaluationBlockReason::QuietHours);
        }
    }

    if let Some(cd_min) = rule.cooldown_minutes.filter(|&m| m > 0) {
        let cd_ms = cd_min.saturating_mul(60_000);
        if rule_history
            .iter()
            .any(|e| e.matched_at_ms <= now_ms && now_ms - e.matched_at_ms < cd_ms)
        {
            return blocked(RuleEvaluationBlockReason::Cooldown);
        }
    }

    if let Some(limit) = rule.daily_limit.filter(|&l| l > 0) {
        let today = day_key_utc(now_ms);
        let count = rule_history
            .iter()
            .filter(|e| day_key_utc(e.matched_at_ms) == today)
            .count();
        if count >= limit {
            return blocked(RuleEvaluationBlockReason::DailyLimit);
        }
    }

    let mut action_names = Vec::new();
    if rule.actions.route_to_channel {
        action_names.push("routeToChannel".to_string());
    }
    if rule.actions.promoted_to_sidebar {
        action_names.push("promotedToSidebar".to_string());
    }
    if rule.actions.pin_boost {
        action_names.push("pinBoost".to_string());
    }
    if rule.actions.mute {
        action_names.push("mute".to_string());
    }
    if rule.actions.auto_bookmark {
        action_names.push("autoBookmark".to_string());
    }
    if rule.actions.auto_offline_cache {
        action_names.push("autoOfflineCache".to_string());
    }
    if rule.actions.desktop_notify {
        action_names.push("desktopNotify".to_string());
    }
    let webhook_channel_ids: Vec<String> = rule
        .actions
        .webhook_channel_ids
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    RuleEvaluationResult {
        rule_id: rule.id.clone(),
        matched: true,
        blocked_by: None,
        entity_key,
        dedupe_key,
        matched_at,
        action_names,
        webhook_channel_ids,
    }
}
