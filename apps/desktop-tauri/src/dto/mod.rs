#![forbid(unsafe_code)]
//! Explicit `tauri-specta` DTOs shared across the Rust ↔ TypeScript boundary.
//!
//! Every struct/enum uses `#[serde(rename_all = "camelCase")]` and avoids
//! 64-bit integer exports (`i64`/`u64`) in favor of `u32`, `f64`, and ISO-8601
//! UTC timestamp strings so generated TypeScript bindings stay 100% lossless.

pub mod intel;

use serde::{Deserialize, Serialize};
use specta::Type;

/// Generic JSON-serialized DTO envelope for complex nested M3 domain structures.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JsonPayloadDto {
    pub payload_json: String,
}

/// Payload returned by the `app_ping` round-trip command.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AppPingDto {
    pub runtime: String,
    pub version: String,
    pub data_dir: String,
    pub db_ready: bool,
}

/// Optional options for `sync_backend_all`.
#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncAllOptionsDto {
    pub network_mode: Option<String>,
    pub enabled_adapter_ids: Option<Vec<String>>,
    pub enabled_pack_ids: Option<Vec<String>>,
    pub disabled_pack_sources: Option<Vec<String>>,
    pub concurrency: Option<u32>,
}

/// Single adapter sync outcome aligned with `BackendAdapterSyncResult`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AdapterSyncResultDto {
    pub adapter_id: String,
    pub ok: bool,
    pub imported: u32,
    pub updated: u32,
    pub item_count: u32,
    pub duration_ms: u32,
    pub http_status: Option<u32>,
    pub error_kind: Option<String>,
    pub error: Option<String>,
    pub route_used: Option<String>,
    pub blocked_domain_count: Option<u32>,
}

/// Aggregate result of `sync_backend_all`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncAllResultDto {
    pub ok: bool,
    pub network_mode: String,
    pub synced_at: String,
    pub adapter_results: Vec<AdapterSyncResultDto>,
    pub total_imported: u32,
    pub clusters: u32,
    pub error: Option<String>,
}

/// Overview returned by `get_sync_status`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatusOverviewDto {
    pub syncing: bool,
    pub last_synced_at: Option<String>,
    pub total_sources: u32,
    pub total_topics: u32,
    pub indexed_docs: u32,
}

/// Per-source adapter status aligned with `SourceAdapterStatus`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SourceAdapterStatusDto {
    pub adapter_id: String,
    pub label: String,
    pub network_tier: String,
    pub default_category: String,
    pub enabled: bool,
    pub has_full_text: bool,
    pub last_synced_at: Option<String>,
    pub last_success_at: Option<String>,
    pub last_error: Option<String>,
    pub consecutive_failures: u32,
    pub item_count: u32,
    pub last_latency_ms: Option<u32>,
    pub last_http_status: Option<u32>,
    pub error_kind: Option<String>,
}

/// Source item aligned with `SourceItem`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SourceItemDto {
    pub id: String,
    pub platform: String,
    pub source_label: Option<String>,
    pub region: String,
    pub title: String,
    pub excerpt: String,
    pub url: String,
    pub author_handle: Option<String>,
    /// Empty string when `time_trust` is `observed_only` or `unknown` (never fabricated).
    pub published_at: String,
    pub time_basis: String,
    pub captured_at: Option<String>,
    pub engagement_score: f64,
    pub sentiment: String,
    pub category: Option<String>,
    pub is_ai_related: bool,
    pub ai_tags: Vec<String>,
    pub culture_tags: Vec<String>,
    pub source_rank: Option<u32>,
    pub best_rank: Option<u32>,
    pub prev_rank: Option<u32>,
    pub network_tier: Option<String>,
    pub article_cached: bool,
    pub external_item_id: Option<String>,
}

/// Representative quote in a platform stance.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct StanceQuoteDto {
    pub text: String,
    pub source_id: String,
    pub url: String,
}

/// Platform stance aligned with `PlatformStance`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PlatformStanceDto {
    pub source_label: Option<String>,
    pub platform: String,
    pub region: String,
    pub sentiment_score: f64,
    pub heat_share: f64,
    pub stance_summary: String,
    pub representative_quotes: Vec<StanceQuoteDto>,
}

/// Topic cluster aligned with `TopicCluster`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TopicClusterDto {
    pub id: String,
    pub headline: String,
    pub neutral_summary: String,
    pub category: Option<String>,
    pub is_ai_related: bool,
    pub ai_tags: Vec<String>,
    pub culture_tags: Vec<String>,
    pub tags: Vec<String>,
    pub heat_index: f64,
    pub temperature_gap_score: f64,
    pub temperature_gap_label: String,
    pub sparkline_24h: Vec<f64>,
    pub cn_stances: Vec<PlatformStanceDto>,
    pub en_stances: Vec<PlatformStanceDto>,
    pub sources: Vec<SourceItemDto>,
    pub has_debate: bool,
    pub has_swarm: bool,
    pub platform_count: u32,
    pub updated_at: String,
}

/// Topic detail payload aligned with `BackendTopicDetail`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TopicDetailDto {
    pub cluster: TopicClusterDto,
}

/// Query parameters for `get_topics`.
#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TopicsQueryDto {
    pub category: Option<String>,
    pub offset: Option<u32>,
    pub limit: Option<u32>,
}

/// Target channel entry for `get_channel_previews`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ChannelPreviewTargetDto {
    pub feed_id: Option<String>,
    pub platform: String,
    pub source_label: Option<String>,
}

/// Query for `get_channel_previews`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ChannelPreviewsQueryDto {
    pub network_mode: Option<String>,
    pub channels: Vec<ChannelPreviewTargetDto>,
    pub limit: Option<u32>,
}

/// Single channel preview entry.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ChannelPreviewDto {
    pub feed_id: Option<String>,
    pub platform: String,
    pub source_label: Option<String>,
    pub items: Vec<SourceItemDto>,
    pub item_count: u32,
    pub last_updated_at: Option<String>,
    pub error: Option<String>,
}

/// Aggregate result for `get_channel_previews`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ChannelPreviewsResultDto {
    pub previews: Vec<ChannelPreviewDto>,
    pub generated_at: String,
}

/// Query for `get_channel_items`.
#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ChannelItemsQueryDto {
    pub platform: Option<String>,
    pub source_label: Option<String>,
    pub category: Option<String>,
    pub offset: Option<u32>,
    pub limit: Option<u32>,
}

/// Query for `search_library`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchLibraryQueryDto {
    pub query: String,
    pub scope: Option<String>,
    pub platform: Option<String>,
    pub time_range: Option<String>,
    pub limit: Option<u32>,
}

/// Single search hit aligned with `SearchHit` / `BackendSearchHit`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchLibraryHitDto {
    pub doc_id: String,
    pub kind: String,
    pub entity_id: String,
    pub title: String,
    pub snippet: String,
    pub platform: Option<String>,
    pub source_label: Option<String>,
    pub url: Option<String>,
    pub published_at: Option<String>,
    pub updated_at: String,
    pub score: f64,
}

/// Aggregate result for `search_library`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchLibraryResultDto {
    pub query: String,
    pub mode: String,
    pub hits: Vec<SearchLibraryHitDto>,
    pub total_indexed: u32,
    pub took_ms: f64,
}

/// Input for `read_article`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ReadArticleInputDto {
    pub url: String,
    pub title: Option<String>,
    pub fallback_excerpt: Option<String>,
    pub force_refresh: Option<bool>,
    pub cache_only: Option<bool>,
}

/// Controlled article block aligned with frontend `ArticleBlock` (no raw HTML).
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ArticleBlockDto {
    Heading {
        level: u32,
        text: String,
    },
    Paragraph {
        text: String,
    },
    Blockquote {
        text: String,
    },
    List {
        ordered: bool,
        items: Vec<String>,
    },
    Code {
        text: String,
    },
    Image {
        #[serde(rename = "proxyUrl")]
        proxy_url: String,
        alt: Option<String>,
        #[serde(rename = "originalUrl")]
        original_url: String,
    },
}

/// Sanitized article document aligned with `ArticleDocument`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ArticleDocumentDto {
    pub url_hash: String,
    pub url: String,
    pub status: String,
    pub content_source: Option<String>,
    pub title: String,
    pub byline: Option<String>,
    pub site_name: Option<String>,
    pub published_at: Option<String>,
    pub blocks: Vec<ArticleBlockDto>,
    pub plain_text: String,
    pub fallback_excerpt: Option<String>,
    pub error: Option<String>,
    pub fetched_at: String,
}

/// Result for `proxy_image_data_url`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ImageProxyResultDto {
    pub ok: bool,
    pub data_url: Option<String>,
    pub content_type: Option<String>,
    pub error: Option<String>,
}

/// Glossary entry for `translate_batch`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GlossaryEntryDto {
    pub source: String,
    pub target: Option<String>,
}

/// Single unit to translate.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TranslateUnitInputDto {
    pub unit_id: String,
    pub text: String,
}

/// Batch translation request aligned with `TranslationBatchRequest`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TranslateBatchInputDto {
    pub engine: String,
    pub network_mode: Option<String>,
    pub target_lang: String,
    pub glossary: Vec<GlossaryEntryDto>,
    pub units: Vec<TranslateUnitInputDto>,
}

/// Single translated unit result.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TranslateUnitResultDto {
    pub unit_id: String,
    pub translated_text: String,
    pub detected_lang: Option<String>,
}

/// Result of `translate_batch`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TranslateBatchResultDto {
    pub ok: bool,
    pub engine_label: Option<String>,
    pub engine_tier: Option<String>,
    pub items: Vec<TranslateUnitResultDto>,
    pub error_code: Option<String>,
    pub message: Option<String>,
}

/// Bounds for the isolated 65% Child WebView2.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ReaderWebBoundsDto {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// State snapshot of the isolated 65% Child WebView2.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ReaderWebStateDto {
    pub visible: bool,
    pub url: String,
    pub title: String,
    pub loading: bool,
    pub can_go_back: bool,
    pub can_go_forward: bool,
    pub audible: bool,
    pub muted: bool,
    pub error: Option<String>,
}

/// Masked DPAPI credential metadata (never contains plaintext secrets).
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CredentialSummaryDto {
    pub provider_id: String,
    pub configured: bool,
    pub masked: String,
    pub updated_at: String,
    pub storage: String,
}
