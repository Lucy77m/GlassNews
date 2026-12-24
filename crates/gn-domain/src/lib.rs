#![forbid(unsafe_code)]
//! Zero-IO domain contracts for GlassNews Rust v2: time provenance, SSRF URL
//! verification, vault key/secret types, sanitized article blocks, rumor and
//! Backup v4 whitelist contracts, plus the unified error type.

pub mod article;
pub mod backup;
pub mod deeplink;
pub mod error;
pub mod rumor;
pub mod time;
pub mod url;
pub mod vault;

#[cfg(kani)]
mod kani_proofs;

pub use article::{is_valid_proxy_token, ArticleBlockError, SanitizedArticleBlock};
pub use backup::{
    BackupExportPayloadV4, BackupReadItemV4, BackupSavedSearchV4, BackupTopicDossierV4,
    BACKUP_V4_FORMAT_VERSION,
};
pub use deeplink::{
    extract_deep_link_from_argv, parse_glassnews_deep_link, validate_public_article_url,
    DeepLinkEventPayload, DeepLinkRoute, GLASSNEWS_PROTOCOL, MAX_DEEP_LINK_LEN,
};
pub use error::GnError;
pub use rumor::{RumorBadgeState, RumorVerdict};
pub use time::{TimePolicy, TimeTrust, TrustedTimestamp, MAX_FUTURE_SKEW_MS};
pub use url::{
    classify_ip, classify_ipv4, classify_ipv6, is_clash_fake_ip_v4, parse_public_url_syntax,
    verify_public_url, verify_public_url_allowing_tun_fake_ip, IpClass, UrlRejection,
    VerifiedPublicUrl, MAX_URL_LEN,
};
pub use vault::{
    is_protected_vault_key, SecretString, VaultKeyError, VaultSecretRef, MAX_VAULT_KEY_LEN,
};
