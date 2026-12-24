#![forbid(unsafe_code)]
//! Strongly typed `tauri-specta` DTOs for M2 intelligence, curation,
//! entity profiles, burst radar, provenance, rumors, and GitHub explorer.

use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceReferenceDto {
    pub revision_id: u32,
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

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ReportDifferenceDto {
    pub id: String,
    pub topic_id: String,
    pub kind: String,
    pub key: String,
    pub before: EvidenceReferenceDto,
    pub after: EvidenceReferenceDto,
    pub same_source: bool,
    pub observed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FrontPageReasonDto {
    pub kind: String,
    pub count: Option<u32>,
    pub rank: Option<u32>,
    pub delta: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FrontPageEntryDto {
    pub kind: String,
    pub topic_id: String,
    pub headline: String,
    pub category: Option<String>,
    pub version: u32,
    pub latest_observed_at: String,
    pub reasons: Vec<FrontPageReasonDto>,
    pub difference: Option<ReportDifferenceDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FrontPageCoverageDto {
    pub window_hours: u32,
    pub successful_boards: u32,
    pub failed_boards: u32,
    pub last_successful_at: Option<String>,
    pub partial: bool,
    pub stale: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FrontPageOverviewDto {
    pub generated_at: String,
    pub has_history: bool,
    pub headlines: Vec<FrontPageEntryDto>,
    pub changes: Vec<FrontPageEntryDto>,
    pub coverage: FrontPageCoverageDto,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RumorListQueryDto {
    pub domain: Option<String>,
    pub status: Option<String>,
    pub hours: Option<u32>,
    pub search: Option<String>,
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RumorEvidenceQuoteDto {
    pub source_id: String,
    pub label: String,
    pub platform: String,
    pub url: String,
    pub title: String,
    pub snippet: String,
    pub observed_at: String,
    pub published_at: Option<String>,
    pub time_basis: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TopicRumorItemDto {
    pub topic_id: String,
    pub headline: String,
    pub summary: String,
    pub category: String,
    pub rumor_domain: String,
    pub auto_state: String,
    pub effective_state: String,
    pub user_override_state: Option<String>,
    pub user_override_note: Option<String>,
    pub user_override_at: Option<String>,
    pub independent_source_count: u32,
    pub total_source_count: u32,
    pub reprint_collapsed_count: u32,
    pub before_evidence: Option<RumorEvidenceQuoteDto>,
    pub after_evidence: Option<RumorEvidenceQuoteDto>,
    pub transitioned_at: Option<String>,
    pub updated_at: String,
    pub top_url: Option<String>,
    pub top_source_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RumorListResultDto {
    pub generated_at: String,
    pub disclaimer: String,
    pub total: u32,
    pub counts_by_status_json: String,
    pub counts_by_domain_json: String,
    pub items: Vec<TopicRumorItemDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TopicProvenancePacketJsonDto {
    pub payload_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TopicTimelineJsonDto {
    pub payload_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BurstRadarJsonDto {
    pub payload_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct EntityProfileJsonDto {
    pub payload_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TopicCurationOverrideDto {
    pub id: String,
    pub kind: String,
    pub source_id: Option<String>,
    pub from_topic_id: String,
    pub to_topic_id: String,
    pub reason: String,
    pub active: bool,
    pub created_at: String,
    pub reverted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TopicCurationResultDto {
    pub ok: bool,
    pub r#override: Option<TopicCurationOverrideDto>,
    pub topic_id: Option<String>,
    pub created_topic_id: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ReclusterReportDto {
    pub scanned_sources: u32,
    pub topics_before: u32,
    pub topics_after: u32,
    pub merged_sources: u32,
    pub curation_overrides_replayed: u32,
    pub provenance_refreshed: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GitHubQueryDto {
    pub board: String,
    pub period: String,
    pub days: u32,
    pub language: String,
    pub topic: String,
    pub keyword: String,
    pub min_stars: u32,
    pub hide_guides: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GitHubJsonResultDto {
    pub ok: bool,
    pub state: String,
    pub payload_json: Option<String>,
    pub fetched_at: Option<String>,
    pub message: Option<String>,
}
