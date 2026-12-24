#![forbid(unsafe_code)]
//! Zero-AI ingestion crate for GlassNews Rust v2:
//! - Full source pool: 27 default `cn-direct` / 56 default `global` / 36 native
//!   adapters / 56 RSS presets / 11 optional source packs / 99 publication directory
//!   (244 total probe targets aligned 1:1 with `tests/fixtures/sources-probe.json`)
//! - Zero-login GitHub Open Source Explorer (Trending / Search / Releases / README)
//! - `dom_smoothie` article extraction with `gnimg` proxy token rewriting
//! - Zero-key multi-route free direct translation with cache & in-flight dedup
//! - Deterministic 8-category classification & AI-circle metadata

pub mod article_extractor;
pub mod catalog_data;
pub mod comments;
pub mod error;
pub mod free_translation;
pub mod github_explorer;
pub mod m1_grouping;
pub mod model;
pub mod search_watch;
pub mod sources;
pub mod tts;
pub mod web_watch;

pub use article_extractor::{
    blocks_to_plain_text, extract_article_from_html, fetch_and_extract_article, hash_article_url,
    is_login_wall_host, is_redirected_to_login_or_verify, is_waf_challenge_html, ExtractedArticle,
    ExtractedImageRef,
};
pub use catalog_data::{
    DirectoryEntryDef, PackFeedDef, RssPresetDef, SourcePackDef, CN_RSS_PRESETS,
    GLOBAL_RSS_PRESETS, SOURCE_DIRECTORY, SOURCE_PACKS,
};
pub use error::IngestError;
pub use free_translation::{
    translation_text_hash, FreeTranslator, GlossaryTerm, TargetLang, TranslatedUnit,
};
pub use github_explorer::{
    build_github_search_query, fetch_github_board, fetch_github_readme, fetch_github_releases,
    github_repo_url, is_guide_repo, is_valid_repo_name, parse_github_markdown,
    parse_github_releases, parse_github_search, parse_github_trending, GitHubQuery, GitHubReadme,
    GitHubRelease, GitHubRepo,
};
pub use m1_grouping::{
    compute_m1_heat, detect_ai_circle_metadata, group_items_m1, infer_topic_category,
    normalize_title_key, AiCircleMetadata, GroupedTopic,
};
pub use model::{
    AdapterFetchReport, NormalizedFeedItem, RawFeedItem, SourceCategory, SourceMetadata,
};
pub use sources::{
    default_cn_targets, default_global_targets, fetch_all_cn_direct, fetch_one_cn_source,
    fetch_one_target, fetch_targets_concurrent, find_cn_source, find_native_source,
    has_domain_drift, normalize_items, normalize_target_items, probe_targets_244,
    resolve_sync_targets, DynamicSourceTarget, CN_DIRECT_SOURCES, CN_OPTIONAL_NATIVE_SOURCES,
    GLOBAL_NATIVE_SOURCES,
};
