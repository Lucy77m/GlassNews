#![forbid(unsafe_code)]
//! GlassNews Rust v2 — Ecosystem sync, OPML 2.0, FreshRSS/Miniflux bidirectional sync,
//! Local-First LWW + tombstone + `scrypt`/AES-256-GCM sync, deterministic Daily/Weekly
//! briefings & 24h schedule slots, TLS/STARTTLS SMTP, 9-channel pure HTTP Webhooks,
//! ephemeral cert-pinned LAN HTTPS transfer, and `.gnxfer` encrypted migration packages.

pub mod briefing;
pub mod feed_sync;
pub mod lan_transfer;
pub mod local_sync;
pub mod merge;
pub mod opml;
pub mod smtp;
pub mod webhook;

#[cfg(kani)]
mod kani_proofs;

pub use briefing::{
    build_weekly_review, due_schedule_slots, generate_daily_briefing, resolve_iso_week,
    BriefingScheduleSlot, DailyBriefingDoc, WeeklyReviewDoc, WeeklyReviewPayload,
};
pub use feed_sync::{
    sync_feed_account, validate_feed_sync_base_url, FeedSyncRunOutcome, FeedSyncSecretPayload,
};
pub use lan_transfer::{
    decode_gnxfer_package, decrypt_lan_session_body, detect_lan_ipv4, encode_gnxfer_package,
    encrypt_lan_session_body, format_pairing_uri, generate_lan_self_signed_cert,
    generate_pairing_code, inspect_gnxfer_package, is_private_lan_ipv4, parse_pairing_uri,
    render_qr_svg, start_lan_transfer_server, validate_pairing_code, GeneratedLanCert,
    GnxferCredentialSnapshot, GnxferHeaderInfo, GnxferPayload, LanPairingInfo,
    LanSessionCipherEnvelope, LanTransferHandle, LanTransferSessionInfo,
    LAN_TRANSFER_DEFAULT_TTL_MS,
};
pub use local_sync::{
    decrypt_local_sync_envelope, encrypt_local_sync_envelope, sync_local_folder, sync_webdav,
    validate_webdav_url, LocalSyncEncryptedEnvelope, LocalSyncRunResult,
};
pub use merge::{
    merge_envelopes, merge_records, LocalSyncEntityRecord, LocalSyncEnvelope, LocalSyncMergeStats,
    LocalSyncTombstone,
};
pub use opml::{
    export_opml_tree_from_db, import_opml_tree_to_db, parse_opml_tree, OpmlFeedNode,
    OpmlFolderNode, OpmlParseTreeResult, OpmlTreeNode,
};
pub use smtp::{send_smtp_email, SmtpConfig, SmtpSendRequest, SmtpSendResult};
pub use webhook::{
    build_webhook_request, dispatch_webhook_digest, mask_webhook_endpoint, WebhookChannelOptions,
    WebhookDigestItem, WebhookDigestPayload, WebhookDispatchResult, WebhookSecretPayload,
    WEBHOOK_CHANNEL_TYPES, WEBHOOK_COOLDOWN_MS,
};
