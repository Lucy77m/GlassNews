#![forbid(unsafe_code)]
//! Zero-AI ingestion crate for GlassNews Rust v2:
//! - 27 default `cn-direct` source adapters (5 `observation-only` boards +
//!   17 `source-declared` native adapters + 5 `source-declared` RSS/Atom feeds)
//! - `dom_smoothie` article extraction with `gnimg` proxy token rewriting
//! - Zero-key multi-route free direct translation with cache & in-flight dedup
//! - M1 lightweight deterministic 8-category classification & title grouping

pub mod article_extractor;
pub mod error;
pub mod free_translation;
pub mod m1_grouping;
pub mod model;
pub mod sources;

pub use article_extractor::{
    blocks_to_plain_text, extract_article_from_html, fetch_and_extract_article, hash_article_url,
    is_login_wall_host, is_redirected_to_login_or_verify, is_waf_challenge_html, ExtractedArticle,
    ExtractedImageRef,
};
pub use error::IngestError;
pub use free_translation::{
    translation_text_hash, FreeTranslator, GlossaryTerm, TargetLang, TranslatedUnit,
};
pub use m1_grouping::{
    compute_m1_heat, detect_ai_circle_metadata, group_items_m1, infer_topic_category,
    normalize_title_key, AiCircleMetadata, GroupedTopic,
};
pub use model::{
    AdapterFetchReport, NormalizedFeedItem, RawFeedItem, SourceCategory, SourceMetadata,
};
pub use sources::{
    fetch_all_cn_direct, fetch_one_cn_source, find_cn_source, has_domain_drift, normalize_items,
    CN_DIRECT_SOURCES,
};
