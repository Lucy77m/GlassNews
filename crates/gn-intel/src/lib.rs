#![forbid(unsafe_code)]
//! GlassNews Rust v2 — Zero-AI deterministic intelligence crate (`gn-intel`).
//!
//! Architectural invariant: `gn-intel` physically forbids any dependency on `gn-ai`.
//! Implements 1:1 Rust ports of:
//! - Bilingual clustering ontology, linguistic/IR features, offline cross-lingual alignment,
//!   and `CandidateIndex` incremental clustering
//! - 4-gram SimHash reprint folding & neutral source provenance
//! - R17 Front Page (5 entries: <=3 headlines + <=2 changes) & conservative `report-diff`
//! - R18 Rumor watch room & unverified headline isolation
//! - R15 Lifecycle badges, spread timeline, 24h burst radar, and local If-Then rules
//! - R16/R23 30-day entity archive & reversible manual topic curation overrides

pub mod clustering;
pub mod copilot;
pub mod curation;
pub mod db_ops;
pub mod entity_profile;
pub mod features;
pub mod front_page;
pub mod lifecycle;
pub mod ontology;
pub mod ontology_data;
pub mod provenance;
pub mod report_diff;
pub mod rules;
pub mod rumor;
pub mod xlingual;

pub use clustering::{
    compute_topic_similarity, compute_weighted_similarity, extract_canonical_urls,
    extract_features, infer_normalized_category, infer_topic_category, semantic_similarity,
    semantic_similarity_with_weight, tokenize_weighted, CandidateIndex, ClusterMatchCandidate,
    ClusterMatchSource, TextFeatures, TopicCategoryKind, CLUSTER_WINDOW_MS,
    DEFAULT_SIMILARITY_THRESHOLD,
};
pub use copilot::{
    ask_local_library, get_topic_coverage, CopilotCitation, CopilotTimelineEntry,
    CoverageLensBucket, CoverageLensResult, LibraryQaInput, LibraryQaResult,
};
pub use curation::{
    apply_active_curation_overrides, list_topic_curation_overrides, merge_topics,
    revert_topic_curation, split_topic_source, TopicCurationOverride, TopicCurationResult,
};
pub use db_ops::{
    build_topic_provenance_packet, compute_and_store_topic_provenance_and_rumor, list_rumor_topics,
    recluster_recent_topics, record_sync_observations_and_revisions,
    save_source_provenance_records, set_evidence_exclusion, set_topic_rumor_override,
    ProvenanceTimelineEntry, ReclusterReport, ReprintGroupSummary, RumorEvidenceQuote,
    RumorListQuery, RumorListResult, TopicProvenancePacket, TopicRumorItem, VerifiableQuoteItem,
};
pub use entity_profile::{
    build_entity_profile, EntityProfileCoverage, EntityProfileDailyPoint,
    EntityProfileDiffSample, EntityProfileDifferenceSummary, EntityProfileGitHubRepo,
    EntityProfileResult, EntityProfileRumorItem, EntityProfileRumorSummary, EntityProfileTopicRef,
};
pub use features::{
    compute_salient_overlap, detect_sport_gender, extract_event_action_families,
    extract_headline_salient_tokens, generalization_penalty_factor, has_contradictory_event_frame,
    has_gender_competition_mismatch, is_digest_or_roundup, normalize_english_token,
    static_news_term_weight, time_span_decay_factor,
};
pub use front_page::{
    build_front_page_overview, get_report_difference_by_id, FrontPageCoverage, FrontPageEntry,
    FrontPageOverview, FrontPageReason,
};
pub use lifecycle::{
    compute_lifecycle_badges, format_utc_iso, get_burst_radar_snapshot, get_topic_spread_timeline,
    platform_key_of, BurstRadarHourBucket, BurstRadarItem, BurstRadarSnapshot, CrossRegionLag,
    LifecycleBadge, LifecycleBadgeInput, SourceRankPoint, TopicSpreadHop, TopicTimelineResult,
};
pub use ontology::{normalize_clustering_text, resolve_entity_aliases, strip_wire_boilerplate};
pub use provenance::{
    canonicalize_url, clean_for_reprint_compare, compute_simhash64,
    compute_topic_provenance_records, extract_cited_attribution, extract_host_domain,
    extract_shingles, hamming_distance64, is_primary_official_domain, shingle_jaccard,
    ProvenanceKind, ProvenanceSourceInput, RumorSignal, SourceProvenanceRecord,
    RUMOR_NEUTRAL_DISCLAIMER,
};
pub use report_diff::{
    build_report_difference, collect_topic_differences, comparable_models, diff_revision_pair,
    extract_dates, extract_quantities, normalize_report_text, parse_difference_id,
    score_front_page_headline, DifferenceKind, EvidenceReference, FrontPageScoreInput,
    PairDifference, ParsedDifferenceId, ReportDifference, RevisionInput,
};
pub use rules::{
    evaluate_automation_rule, is_within_quiet_hours_range, match_rule_conditions,
    match_smart_channel, parse_clock_minutes, AutomationRuleActions, AutomationRuleConditions,
    LocalAutomationRule, RuleClusterInput, RuleClusterSource, RuleEvaluationBlockReason,
    RuleEvaluationResult, RuleMatchHistoryEntry, SmartChannelRuleInput, SmartChannelRumorFilter,
};
pub use rumor::{
    classify_rumor_domain, classify_source_rumor_signal, resolve_rumor_transition, RumorDomain,
    RumorSignalItem, RumorState, RumorTransitionResult,
};
pub use xlingual::{
    compare_languages, detect_dominant_language, extract_date_anchors, extract_entity_keys,
    extract_models, extract_number_anchors, extract_salient_latin_tokens, extract_verb_families,
    extract_years, to_simplified, xlingual_lexicon_size, xlingual_similarity,
    xlingual_verb_family_count, ScriptLanguage, XlingualInput, XlingualOutcome,
};
