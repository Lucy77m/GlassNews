use serde::{Deserialize, Serialize};

/// Current Backup v4 format version.
pub const BACKUP_V4_FORMAT_VERSION: u32 = 4;

/// Whitelist DTO for Backup v4 export (schema-and-migration.md §4).
///
/// Cache, reading history, stability/health tables, external comment cache,
/// embeddings cache and every credential/secret field are **physically absent**
/// from this struct; only whitelisted user assets can be represented.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupExportPayloadV4 {
    pub format_version: u32,
    pub exported_at_ms: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_state_json: Option<String>,
    #[serde(default)]
    pub read_items: Vec<BackupReadItemV4>,
    #[serde(default)]
    pub saved_searches: Vec<BackupSavedSearchV4>,
    #[serde(default)]
    pub topic_dossiers: Vec<BackupTopicDossierV4>,
}

impl BackupExportPayloadV4 {
    /// Create an empty whitelist payload stamped with the current version.
    #[must_use]
    pub fn new(exported_at_ms: i64) -> Self {
        Self {
            format_version: BACKUP_V4_FORMAT_VERSION,
            exported_at_ms,
            workspace_state_json: None,
            read_items: Vec::new(),
            saved_searches: Vec::new(),
            topic_dossiers: Vec::new(),
        }
    }
}

/// Whitelisted read marker.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupReadItemV4 {
    pub item_key: String,
    pub kind: String,
    pub read_at_ms: i64,
}

/// Whitelisted saved search.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSavedSearchV4 {
    pub id: String,
    pub name: String,
    pub query: String,
    pub scope: String,
    pub filters_json: String,
    pub pinned: bool,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

/// Whitelisted topic dossier.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupTopicDossierV4 {
    pub id: String,
    pub title: String,
    pub angle_note: String,
    pub target_platform: String,
    pub status: String,
    pub tags_json: String,
    pub draft_markdown: String,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backup_payload_starts_empty_and_whitelisted() {
        let payload = BackupExportPayloadV4::new(1_765_000_000_000);
        assert_eq!(payload.format_version, BACKUP_V4_FORMAT_VERSION);
        let json = serde_json::to_string(&payload).unwrap_or_default();
        assert!(json.contains("\"formatVersion\":4"));
        for forbidden in [
            "apiKey",
            "token",
            "secret",
            "password",
            "cookie",
            "readingHistory",
            "externalCommentCache",
            "textEmbeddingsCache",
            "stabilityEvents",
            "healthSnapshots",
        ] {
            assert!(!json.contains(forbidden), "unexpected field {forbidden}");
        }
    }
}
