use gn_domain::{TimePolicy, TimeTrust, TrustedTimestamp};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Concrete 7 topic/source categories (plus `"all"` at the query layer = 8 views).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceCategory {
    Hot,
    Ai,
    Tech,
    Finance,
    Society,
    Sports,
    Culture,
}

impl SourceCategory {
    /// Canonical lowercase database/CLI category string.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Hot => "hot",
            Self::Ai => "ai",
            Self::Tech => "tech",
            Self::Finance => "finance",
            Self::Society => "society",
            Self::Sports => "sports",
            Self::Culture => "culture",
        }
    }

    /// Parse a category string (returns `None` for `"all"` or unknown strings).
    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "hot" => Some(Self::Hot),
            "ai" => Some(Self::Ai),
            "tech" => Some(Self::Tech),
            "finance" => Some(Self::Finance),
            "society" => Some(Self::Society),
            "sports" => Some(Self::Sports),
            "culture" => Some(Self::Culture),
            _ => None,
        }
    }
}

/// Static descriptor of one registered source adapter.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SourceMetadata {
    pub id: &'static str,
    pub label: &'static str,
    pub region: &'static str,
    pub network_tier: &'static str,
    pub default_category: SourceCategory,
    pub time_policy: TimePolicy,
    pub default_enabled: bool,
    pub has_full_text: bool,
    pub endpoint_url: &'static str,
    pub expected_domains: &'static [&'static str],
}

/// Raw item emitted by an individual adapter before timestamp normalization
/// and category/AI classification.
#[derive(Debug, Clone)]
pub struct RawFeedItem {
    pub external_id: Option<String>,
    pub title: String,
    pub excerpt: String,
    pub url: String,
    pub author_handle: Option<String>,
    pub declared_published_ms: Option<i64>,
    pub declared_updated_ms: Option<i64>,
    pub source_rank: Option<i64>,
    pub heat_raw: Option<String>,
    pub engagement_score: f64,
    pub raw_payload: Value,
}

/// Normalized feed item ready for grouping and persistence into SQLite
/// `STRICT` Schema v1.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NormalizedFeedItem {
    pub id: String,
    pub content_hash: String,
    pub platform: String,
    pub source_label: String,
    pub region: String,
    pub network_tier: String,
    pub external_id: Option<String>,
    pub title: String,
    pub excerpt: String,
    pub url: String,
    pub author_handle: Option<String>,
    pub time_trust: TimeTrust,
    pub published_at_ms: Option<i64>,
    pub captured_at_ms: i64,
    pub rank_current: Option<i64>,
    pub heat_raw: Option<String>,
    pub engagement_score: f64,
    pub category: SourceCategory,
    pub is_ai_related: bool,
    pub ai_tags: Vec<String>,
    pub raw_payload_json: String,
}

impl NormalizedFeedItem {
    /// Reconstruct the [`TrustedTimestamp`] contract carried by this item.
    #[must_use]
    pub fn trusted_timestamp(&self) -> TrustedTimestamp {
        match (self.time_trust, self.published_at_ms) {
            (TimeTrust::SourcePublished, Some(ms)) => TrustedTimestamp::SourcePublished(ms),
            (TimeTrust::SourceUpdated, Some(ms)) => TrustedTimestamp::SourceUpdated(ms),
            (TimeTrust::ObservedOnly, _) => TrustedTimestamp::ObservedOnly {
                captured_ms: self.captured_at_ms,
            },
            _ => TrustedTimestamp::Unknown {
                captured_ms: self.captured_at_ms,
            },
        }
    }
}

/// Per-source execution report returned by both `probe-cn` and `sync`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdapterFetchReport {
    pub source_id: String,
    pub label: String,
    pub category: SourceCategory,
    pub time_policy: TimePolicy,
    pub ok: bool,
    pub http_status: Option<u16>,
    pub final_url: Option<String>,
    pub latency_ms: u64,
    pub item_count: usize,
    pub published_count: usize,
    pub observed_only_count: usize,
    pub unknown_time_count: usize,
    pub time_policy_valid: bool,
    pub domain_drift: bool,
    pub error_kind: Option<String>,
    pub error_message: Option<String>,
    #[serde(skip_serializing)]
    pub items: Vec<NormalizedFeedItem>,
}
