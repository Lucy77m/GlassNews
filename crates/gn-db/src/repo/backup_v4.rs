use std::fs;
use std::path::Path;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::error::DbError;

/// Backup v4 format identifier matching `v0.1.1` `electron/backup-sanitize.ts`.
pub const BACKUP_FORMAT: &str = "glassnews-backup";
/// Current backup schema version.
pub const BACKUP_SCHEMA_VERSION: u32 = 4;
/// Maximum allowed backup file size (50 MiB).
pub const MAX_BACKUP_FILE_BYTES: usize = 50 * 1024 * 1024;

/// Summary counts returned by Backup v4 export and import.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupCounts {
    pub feeds: usize,
    pub debate_runs: usize,
    pub github_tracked_repos: usize,
    pub github_repo_snapshots: usize,
    pub read_items: usize,
    pub article_highlights: usize,
    pub reading_progress: usize,
    pub daily_briefings: usize,
    pub swarm_runs: usize,
    pub swarm_interviews: usize,
    pub has_settings: bool,
    pub has_workspace: bool,
}

/// Whitelisted Backup v4 envelope compatible with `v0.1.1` (`GlassNewsBackupV4`).
///
/// Forbidden data (credentials, webhook URLs, `reading_history`, `external_comment_cache`,
/// `text_embeddings_cache`, `stability_events`, `health_snapshots`, offline bodies/media)
/// are physically excluded from this whitelist schema and deep-stripped from settings/workspace.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlassNewsBackupV4 {
    pub format: String,
    pub schema_version: u32,
    pub exported_at: String,
    pub app_version: String,
    pub secret_free: bool,
    pub manifest: BackupManifestV4,
    pub data: BackupDataV4,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupManifestV4 {
    pub schema_family: String,
    pub dossiers: usize,
    pub highlights: usize,
    pub saved_searches: usize,
    pub curations: usize,
    pub local_docs: usize,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupDataV4 {
    pub settings: Option<Value>,
    pub workspace: Option<Value>,
    #[serde(default)]
    pub feeds: Vec<BackupFeedRow>,
    #[serde(default)]
    pub debate_runs: Vec<Value>,
    #[serde(default)]
    pub github_tracked_repos: Vec<Value>,
    #[serde(default)]
    pub github_repo_snapshots: Vec<Value>,
    #[serde(default)]
    pub read_items: Vec<BackupReadItemRow>,
    #[serde(default)]
    pub article_highlights: Vec<BackupHighlightRow>,
    #[serde(default)]
    pub reading_progress: Vec<BackupReadingProgressRow>,
    #[serde(default)]
    pub daily_briefings: Vec<Value>,
    #[serde(default)]
    pub swarm_runs: Vec<Value>,
    #[serde(default)]
    pub swarm_interviews: Vec<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dossiers: Option<BackupDossiersBlock>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub r20: Option<BackupR20Block>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub r21: Option<BackupR21Block>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub r23: Option<BackupR23Block>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupFeedRow {
    pub id: String,
    pub url: String,
    pub title: Option<String>,
    pub enabled: i64,
    pub last_synced_at: Option<String>,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupReadItemRow {
    pub item_key: String,
    pub kind: String,
    pub read_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupHighlightRow {
    pub id: String,
    pub article_url: String,
    pub normalized_url: String,
    pub article_title: String,
    pub platform: String,
    pub source_label: Option<String>,
    pub block_index: i64,
    pub start_offset: i64,
    pub end_offset: i64,
    pub quote_text: String,
    pub prefix_text: String,
    pub suffix_text: String,
    pub color: String,
    #[serde(default)]
    pub category: Option<String>,
    pub note: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BackupReadingProgressRow {
    pub normalized_url: String,
    pub article_url: String,
    pub scroll_ratio: f64,
    pub block_index: i64,
    pub scroll_top: f64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupDossiersBlock {
    #[serde(default)]
    pub topic_dossiers: Vec<BackupTopicDossierRow>,
    #[serde(default)]
    pub dossier_items: Vec<BackupDossierItemRow>,
    #[serde(default)]
    pub dossier_drafts: Vec<BackupDossierDraftRow>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupTopicDossierRow {
    pub id: String,
    pub title: String,
    pub angle_note: String,
    pub target_platform: String,
    pub status: String,
    pub tags_json: String,
    pub draft_markdown: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupDossierItemRow {
    pub id: String,
    pub dossier_id: String,
    pub item_kind: String,
    pub entity_id: String,
    pub title: String,
    pub url: Option<String>,
    pub excerpt: String,
    pub user_note: String,
    pub sort_order: i64,
    pub added_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupDossierDraftRow {
    pub id: String,
    pub dossier_id: String,
    pub mode: String,
    pub target_platform: String,
    pub provider_id: String,
    pub provider_kind: String,
    pub model: String,
    pub status: String,
    pub token_budget: i64,
    pub tokens_used: i64,
    pub usage_estimated: i64,
    pub payload_json: Option<String>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub started_at: String,
    pub completed_at: Option<String>,
    pub duration_ms: Option<i64>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupR20Block {
    #[serde(default)]
    pub copilot_sessions: Vec<BackupCopilotSessionRow>,
    #[serde(default)]
    pub copilot_messages: Vec<BackupCopilotMessageRow>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupCopilotSessionRow {
    pub id: String,
    pub title: String,
    pub scope_kind: String,
    pub scope_entity_id: Option<String>,
    pub scope_url: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupCopilotMessageRow {
    pub id: String,
    pub session_id: String,
    pub role: String,
    pub mode: String,
    pub content: String,
    pub citations_json: String,
    pub provider_id: String,
    pub model: String,
    pub status: String,
    pub token_budget: i64,
    pub tokens_used: i64,
    pub usage_estimated: i64,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupR21Block {
    #[serde(default)]
    pub audio_playback_state: Vec<BackupAudioStateRow>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BackupAudioStateRow {
    pub audio_url: String,
    pub kind: String,
    pub position_sec: f64,
    pub duration_sec: f64,
    pub rate: f64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupR23Block {
    #[serde(default)]
    pub saved_searches: Vec<BackupSavedSearchRow>,
    #[serde(default)]
    pub topic_curation_overrides: Vec<BackupCurationRow>,
    #[serde(default)]
    pub local_imported_docs: Vec<BackupLocalDocRow>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupSavedSearchRow {
    pub id: String,
    pub name: String,
    pub query: String,
    pub scope: String,
    pub filters_json: String,
    pub pinned: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupCurationRow {
    pub id: String,
    pub kind: String,
    pub source_id: Option<String>,
    pub from_topic_id: String,
    pub to_topic_id: String,
    pub reason: String,
    pub active: i64,
    pub created_at: String,
    pub reverted_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupLocalDocRow {
    pub id: String,
    pub doc_url: String,
    pub file_name: String,
    pub format: String,
    pub title: String,
    pub blocks_json: String,
    pub plain_text: String,
    pub byte_size: i64,
    pub created_at: String,
    pub updated_at: String,
}

fn ms_to_iso(ms: i64) -> String {
    time::OffsetDateTime::from_unix_timestamp_nanos(i128::from(ms) * 1_000_000)
        .ok()
        .and_then(|dt| dt.format(&time::format_description::well_known::Rfc3339).ok())
        .unwrap_or_else(|| "1970-01-01T00:00:00Z".to_string())
}

fn iso_to_ms(raw: &str, fallback_ms: i64) -> i64 {
    let trimmed = raw.trim();
    if let Ok(n) = trimmed.parse::<i64>() {
        return if n > 1_000_000_000_000 { n } else { n * 1000 };
    }
    time::OffsetDateTime::parse(trimmed, &time::format_description::well_known::Rfc3339)
        .ok()
        .map(|dt| (dt.unix_timestamp_nanos() / 1_000_000) as i64)
        .unwrap_or(fallback_ms)
}

fn is_forbidden_secret_key(key: &str) -> bool {
    let k = key.to_ascii_lowercase();
    for forbidden in [
        "apikey",
        "api_key",
        "api-key",
        "secret",
        "token",
        "password",
        "passwd",
        "passphrase",
        "credential",
        "authorization",
        "cookie",
        "private_key",
        "private-key",
        "access_key",
        "access-key",
        "github_pat",
        "github-pat",
        "webhookurl",
        "webhook_url",
        "reading_history",
        "readinghistory",
        "external_comment_cache",
        "externalcommentcache",
        "text_embeddings_cache",
        "textembeddingscache",
        "stability_events",
        "stabilityevents",
        "health_snapshots",
        "healthsnapshots",
    ] {
        if k.contains(forbidden) {
            return true;
        }
    }
    false
}

fn contains_secret_value(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    lower.contains("bearer ")
        || raw.contains("sk-")
        || raw.contains("ghp_")
        || raw.contains("github_pat_")
        || raw.contains("glpat-")
        || raw.contains("AIza")
        || lower.contains("open.feishu.cn/open-apis/bot/v2/hook/")
        || lower.contains("open.larksuite.com/open-apis/bot/v2/hook/")
        || lower.contains("oapi.dingtalk.com/robot/send")
        || lower.contains("qyapi.weixin.qq.com/cgi-bin/webhook/send")
        || lower.contains("api.telegram.org/bot")
        || lower.contains("discord.com/api/webhooks/")
        || lower.contains("discordapp.com/api/webhooks/")
        || lower.contains("hooks.slack.com/services/")
}

/// Recursively strip forbidden secret keys, webhook URLs, and transient tables from JSON values.
#[must_use]
pub fn strip_secrets_deep(value: &Value) -> Value {
    match value {
        Value::String(s) => {
            if contains_secret_value(s) {
                Value::String(String::new())
            } else {
                Value::String(s.clone())
            }
        }
        Value::Array(items) => Value::Array(items.iter().map(strip_secrets_deep).collect()),
        Value::Object(map) => {
            let mut out = Map::new();
            for (k, v) in map {
                if is_forbidden_secret_key(k) {
                    continue;
                }
                let mut cleaned = strip_secrets_deep(v);
                if k == "siyuan" {
                    if let Value::Object(ref mut obj) = cleaned {
                        obj.insert("hasTokenConfigured".to_string(), Value::Bool(false));
                    }
                } else if k == "tts" {
                    if let Value::Object(ref mut obj) = cleaned {
                        obj.insert("hasLocalKeyConfigured".to_string(), Value::Bool(false));
                        obj.insert("hasCloudKeyConfigured".to_string(), Value::Bool(false));
                    }
                } else if k == "smtp" {
                    if let Value::Object(ref mut obj) = cleaned {
                        obj.insert("hasPasswordConfigured".to_string(), Value::Bool(false));
                    }
                } else if k == "sync" {
                    if let Value::Object(ref mut obj) = cleaned {
                        obj.insert("hasPassphraseConfigured".to_string(), Value::Bool(false));
                        if let Some(Value::Object(ref mut wd)) = obj.get_mut("webdav") {
                            wd.insert("hasSecretConfigured".to_string(), Value::Bool(false));
                        }
                    }
                } else if k == "automation" {
                    if let Value::Object(ref mut obj) = cleaned {
                        if let Some(Value::Array(ref mut hooks)) = obj.get_mut("webhooks") {
                            for hook in hooks.iter_mut() {
                                if let Value::Object(ref mut h) = hook {
                                    h.insert("hasSecretConfigured".to_string(), Value::Bool(false));
                                }
                            }
                        }
                    }
                }
                out.insert(k.clone(), cleaned);
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

/// Sanitize a URL for backup export (strips userinfo and sensitive query params).
#[must_use]
pub fn sanitize_backup_url(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || contains_secret_value(trimmed) {
        return String::new();
    }
    if let Ok(mut parsed) = url::Url::parse(trimmed) {
        let _ = parsed.set_username("");
        let _ = parsed.set_password(None);
        let kept: Vec<(String, String)> = parsed
            .query_pairs()
            .filter(|(k, v)| !is_forbidden_secret_key(k) && !contains_secret_value(v))
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();
        if kept.is_empty() {
            parsed.set_query(None);
        } else {
            let mut pairs = parsed.query_pairs_mut();
            pairs.clear();
            for (k, v) in kept {
                pairs.append_pair(&k, &v);
            }
        }
        return parsed.to_string();
    }
    trimmed.to_string()
}

/// Summarize counts from a `GlassNewsBackupV4` payload.
#[must_use]
pub fn summarize_backup_counts(backup: &GlassNewsBackupV4) -> BackupCounts {
    BackupCounts {
        feeds: backup.data.feeds.len(),
        debate_runs: backup.data.debate_runs.len(),
        github_tracked_repos: backup.data.github_tracked_repos.len(),
        github_repo_snapshots: backup.data.github_repo_snapshots.len(),
        read_items: backup.data.read_items.len(),
        article_highlights: backup.data.article_highlights.len(),
        reading_progress: backup.data.reading_progress.len(),
        daily_briefings: backup.data.daily_briefings.len(),
        swarm_runs: backup.data.swarm_runs.len(),
        swarm_interviews: backup.data.swarm_interviews.len(),
        has_settings: backup.data.settings.is_some(),
        has_workspace: backup.data.workspace.is_some(),
    }
}

/// Export whitelisted user data into a `GlassNewsBackupV4` struct.
///
/// Strictly omits credentials, `reading_history`, `external_comment_cache`,
/// `text_embeddings_cache`, `stability_events`, `health_snapshots`, and offline bodies/media.
pub fn build_backup_v4(
    conn: &Connection,
    settings_json: Option<&str>,
    app_version: &str,
    now_ms: i64,
) -> Result<GlassNewsBackupV4, DbError> {
    let settings = settings_json
        .and_then(|s| serde_json::from_str::<Value>(s).ok())
        .map(|v| strip_secrets_deep(&v));
    let workspace = crate::repo::workspace::load_workspace_state(conn)?
        .and_then(|(payload_json, _)| serde_json::from_str::<Value>(&payload_json).ok())
        .map(|v| strip_secrets_deep(&v));

    // Feeds
    let mut feeds = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, url, title, enabled, last_synced_at_ms, last_error FROM feeds ORDER BY id ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            let sync_ms: Option<i64> = r.get(4)?;
            Ok(BackupFeedRow {
                id: r.get(0)?,
                url: sanitize_backup_url(&r.get::<_, String>(1)?),
                title: r.get(2)?,
                enabled: r.get(3)?,
                last_synced_at: sync_ms.map(ms_to_iso),
                last_error: r.get(5)?,
            })
        })?;
        for r in rows {
            feeds.push(r?);
        }
    }

    // Read items
    let mut read_items = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT item_key, kind, read_at_ms FROM read_items ORDER BY read_at_ms DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(BackupReadItemRow {
                item_key: r.get(0)?,
                kind: r.get(1)?,
                read_at: ms_to_iso(r.get(2)?),
            })
        })?;
        for r in rows {
            read_items.push(r?);
        }
    }

    // Highlights
    let mut article_highlights = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, article_url, normalized_url, article_title, platform, source_label,
                    block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
                    color, category, note, created_at_ms, updated_at_ms
             FROM article_highlights ORDER BY created_at_ms DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(BackupHighlightRow {
                id: r.get(0)?,
                article_url: sanitize_backup_url(&r.get::<_, String>(1)?),
                normalized_url: sanitize_backup_url(&r.get::<_, String>(2)?),
                article_title: r.get(3)?,
                platform: r.get(4)?,
                source_label: r.get(5)?,
                block_index: r.get(6)?,
                start_offset: r.get(7)?,
                end_offset: r.get(8)?,
                quote_text: r.get(9)?,
                prefix_text: r.get(10)?,
                suffix_text: r.get(11)?,
                color: r.get(12)?,
                category: Some(r.get(13)?),
                note: r.get(14)?,
                created_at: ms_to_iso(r.get(15)?),
                updated_at: ms_to_iso(r.get(16)?),
            })
        })?;
        for r in rows {
            article_highlights.push(r?);
        }
    }

    // Reading progress
    let mut reading_progress = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at_ms
             FROM reading_progress ORDER BY updated_at_ms DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(BackupReadingProgressRow {
                normalized_url: sanitize_backup_url(&r.get::<_, String>(0)?),
                article_url: sanitize_backup_url(&r.get::<_, String>(1)?),
                scroll_ratio: r.get(2)?,
                block_index: r.get(3)?,
                scroll_top: r.get(4)?,
                updated_at: ms_to_iso(r.get(5)?),
            })
        })?;
        for r in rows {
            reading_progress.push(r?);
        }
    }

    // Dossiers
    let mut topic_dossiers = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at_ms, updated_at_ms
             FROM topic_dossiers ORDER BY updated_at_ms DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(BackupTopicDossierRow {
                id: r.get(0)?,
                title: r.get(1)?,
                angle_note: r.get(2)?,
                target_platform: r.get(3)?,
                status: r.get(4)?,
                tags_json: r.get(5)?,
                draft_markdown: r.get(6)?,
                created_at: ms_to_iso(r.get(7)?),
                updated_at: ms_to_iso(r.get(8)?),
            })
        })?;
        for r in rows {
            topic_dossiers.push(r?);
        }
    }
    let mut dossier_items = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at_ms
             FROM dossier_items ORDER BY sort_order ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            let raw_url: Option<String> = r.get(5)?;
            Ok(BackupDossierItemRow {
                id: r.get(0)?,
                dossier_id: r.get(1)?,
                item_kind: r.get(2)?,
                entity_id: r.get(3)?,
                title: r.get(4)?,
                url: raw_url.map(|u| sanitize_backup_url(&u)),
                excerpt: r.get(6)?,
                user_note: r.get(7)?,
                sort_order: r.get(8)?,
                added_at: ms_to_iso(r.get(9)?),
            })
        })?;
        for r in rows {
            dossier_items.push(r?);
        }
    }
    let mut dossier_drafts = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, dossier_id, mode, target_platform, provider_id, provider_kind, model,
                    status, token_budget, tokens_used, usage_estimated, payload_json, error_code,
                    error_message, started_at_ms, completed_at_ms, duration_ms
             FROM dossier_drafts ORDER BY started_at_ms DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            let status_raw: String = r.get(7)?;
            let status = if status_raw == "running" {
                "aborted".to_string()
            } else {
                status_raw
            };
            let completed: Option<i64> = r.get(15)?;
            Ok(BackupDossierDraftRow {
                id: r.get(0)?,
                dossier_id: r.get(1)?,
                mode: r.get(2)?,
                target_platform: r.get(3)?,
                provider_id: r.get(4)?,
                provider_kind: r.get(5)?,
                model: r.get(6)?,
                status,
                token_budget: r.get(8)?,
                tokens_used: r.get(9)?,
                usage_estimated: r.get(10)?,
                payload_json: r.get(11)?,
                error_code: r.get(12)?,
                error_message: r.get(13)?,
                started_at: ms_to_iso(r.get(14)?),
                completed_at: completed.map(ms_to_iso),
                duration_ms: r.get(16)?,
            })
        })?;
        for r in rows {
            dossier_drafts.push(r?);
        }
    }

    // R20 copilot
    let mut copilot_sessions = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, title, scope_kind, scope_entity_id, scope_url, created_at_ms, updated_at_ms
             FROM copilot_sessions ORDER BY updated_at_ms DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            let raw_url: Option<String> = r.get(4)?;
            Ok(BackupCopilotSessionRow {
                id: r.get(0)?,
                title: r.get(1)?,
                scope_kind: r.get(2)?,
                scope_entity_id: r.get(3)?,
                scope_url: raw_url.map(|u| sanitize_backup_url(&u)),
                created_at: ms_to_iso(r.get(5)?),
                updated_at: ms_to_iso(r.get(6)?),
            })
        })?;
        for r in rows {
            copilot_sessions.push(r?);
        }
    }
    let mut copilot_messages = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, session_id, role, mode, content, citations_json, provider_id, model,
                    status, token_budget, tokens_used, usage_estimated, error_code, error_message, created_at_ms
             FROM copilot_messages ORDER BY created_at_ms ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            let status_raw: String = r.get(8)?;
            let status = if status_raw == "running" {
                "aborted".to_string()
            } else {
                status_raw
            };
            Ok(BackupCopilotMessageRow {
                id: r.get(0)?,
                session_id: r.get(1)?,
                role: r.get(2)?,
                mode: r.get(3)?,
                content: r.get(4)?,
                citations_json: r.get(5)?,
                provider_id: r.get(6)?,
                model: r.get(7)?,
                status,
                token_budget: r.get(9)?,
                tokens_used: r.get(10)?,
                usage_estimated: r.get(11)?,
                error_code: r.get(12)?,
                error_message: r.get(13)?,
                created_at: ms_to_iso(r.get(14)?),
            })
        })?;
        for r in rows {
            copilot_messages.push(r?);
        }
    }

    // R21 audio state
    let mut audio_playback_state = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT audio_url, kind, position_sec, duration_sec, rate, updated_at_ms
             FROM audio_playback_state ORDER BY updated_at_ms DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(BackupAudioStateRow {
                audio_url: sanitize_backup_url(&r.get::<_, String>(0)?),
                kind: r.get(1)?,
                position_sec: r.get(2)?,
                duration_sec: r.get(3)?,
                rate: r.get(4)?,
                updated_at: ms_to_iso(r.get(5)?),
            })
        })?;
        for r in rows {
            audio_playback_state.push(r?);
        }
    }

    // R23 saved searches, topic curation overrides, local imported docs
    let mut saved_searches = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, name, query, scope, filters_json, pinned, created_at_ms, updated_at_ms
             FROM saved_searches ORDER BY updated_at_ms DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(BackupSavedSearchRow {
                id: r.get(0)?,
                name: r.get(1)?,
                query: r.get(2)?,
                scope: r.get(3)?,
                filters_json: r.get(4)?,
                pinned: r.get(5)?,
                created_at: ms_to_iso(r.get(6)?),
                updated_at: ms_to_iso(r.get(7)?),
            })
        })?;
        for r in rows {
            saved_searches.push(r?);
        }
    }
    let mut topic_curation_overrides = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, kind, source_id, from_topic_id, to_topic_id, reason, active, created_at_ms, reverted_at_ms
             FROM topic_curation_overrides ORDER BY created_at_ms DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            let reverted: Option<i64> = r.get(8)?;
            Ok(BackupCurationRow {
                id: r.get(0)?,
                kind: r.get(1)?,
                source_id: r.get(2)?,
                from_topic_id: r.get(3)?,
                to_topic_id: r.get(4)?,
                reason: r.get(5)?,
                active: r.get(6)?,
                created_at: ms_to_iso(r.get(7)?),
                reverted_at: reverted.map(ms_to_iso),
            })
        })?;
        for r in rows {
            topic_curation_overrides.push(r?);
        }
    }
    let mut local_imported_docs = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, created_at_ms, updated_at_ms
             FROM local_imported_docs ORDER BY updated_at_ms DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(BackupLocalDocRow {
                id: r.get(0)?,
                doc_url: r.get(1)?,
                file_name: r.get(2)?,
                format: r.get(3)?,
                title: r.get(4)?,
                blocks_json: r.get(5)?,
                plain_text: r.get(6)?,
                byte_size: r.get(7)?,
                created_at: ms_to_iso(r.get(8)?),
                updated_at: ms_to_iso(r.get(9)?),
            })
        })?;
        for r in rows {
            local_imported_docs.push(r?);
        }
    }

    let manifest = BackupManifestV4 {
        schema_family: crate::error::SCHEMA_FAMILY.to_string(),
        dossiers: topic_dossiers.len(),
        highlights: article_highlights.len(),
        saved_searches: saved_searches.len(),
        curations: topic_curation_overrides.len(),
        local_docs: local_imported_docs.len(),
    };

    Ok(GlassNewsBackupV4 {
        format: BACKUP_FORMAT.to_string(),
        schema_version: BACKUP_SCHEMA_VERSION,
        exported_at: ms_to_iso(now_ms),
        app_version: app_version.to_string(),
        secret_free: true,
        manifest,
        data: BackupDataV4 {
            settings,
            workspace,
            feeds,
            debate_runs: Vec::new(),
            github_tracked_repos: Vec::new(),
            github_repo_snapshots: Vec::new(),
            read_items,
            article_highlights,
            reading_progress,
            daily_briefings: Vec::new(),
            swarm_runs: Vec::new(),
            swarm_interviews: Vec::new(),
            dossiers: Some(BackupDossiersBlock {
                topic_dossiers,
                dossier_items,
                dossier_drafts,
            }),
            r20: Some(BackupR20Block {
                copilot_sessions,
                copilot_messages,
            }),
            r21: Some(BackupR21Block {
                audio_playback_state,
            }),
            r23: Some(BackupR23Block {
                saved_searches,
                topic_curation_overrides,
                local_imported_docs,
            }),
        },
    })
}

/// Atomically write Backup v4 JSON to `target_path` and return `(bytes_written, counts)`.
pub fn export_backup_v4_to_file(
    conn: &Connection,
    settings_json: Option<&str>,
    app_version: &str,
    target_path: &Path,
    now_ms: i64,
) -> Result<(usize, BackupCounts), DbError> {
    let payload = build_backup_v4(conn, settings_json, app_version, now_ms)?;
    let counts = summarize_backup_counts(&payload);
    let json = serde_json::to_string_pretty(&payload)
        .map_err(|e| DbError::Unavailable(format!("failed to serialize backup: {e}")))?;
    if let Some(parent) = target_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| DbError::Unavailable(e.to_string()))?;
        }
    }
    let tmp = target_path.with_extension("json.tmp");
    fs::write(&tmp, json.as_bytes()).map_err(|e| DbError::Unavailable(e.to_string()))?;
    if let Err(err) = fs::rename(&tmp, target_path) {
        let _ = fs::remove_file(&tmp);
        return Err(DbError::Unavailable(err.to_string()));
    }
    Ok((json.len(), counts))
}

/// Result of importing a Backup v1–v4 payload into SQLite `STRICT` v1.
#[derive(Debug, Clone)]
pub struct BackupImportOutcome {
    pub counts: BackupCounts,
    pub sanitized_settings_json: Option<String>,
    pub restored_at: String,
}

/// Import a `v0.1.1` Backup v1–v4 JSON string into the database inside a single transaction.
///
/// Strips any unexpected secrets, normalizes lingering `running` statuses to `aborted`,
/// and never imports `reading_history`, `external_comment_cache`, or `stability_events`.
pub fn import_backup_json(
    conn: &mut Connection,
    raw_json: &str,
    now_ms: i64,
) -> Result<BackupImportOutcome, DbError> {
    if raw_json.len() > MAX_BACKUP_FILE_BYTES {
        return Err(DbError::Unavailable(
            "backup file exceeds 50 MiB limit".to_string(),
        ));
    }
    let parsed: Value = serde_json::from_str(raw_json)
        .map_err(|e| DbError::Unavailable(format!("invalid backup JSON: {e}")))?;
    let format = parsed
        .get("format")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if format != BACKUP_FORMAT {
        return Err(DbError::Unavailable(format!(
            "unsupported backup format: {format}"
        )));
    }
    let version = parsed
        .get("schemaVersion")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    if !(1..=4).contains(&version) {
        return Err(DbError::Unavailable(format!(
            "unsupported backup schemaVersion: {version}"
        )));
    }
    let data_val = parsed
        .get("data")
        .ok_or_else(|| DbError::Unavailable("backup missing data section".to_string()))?;
    let data: BackupDataV4 = serde_json::from_value(data_val.clone())
        .map_err(|e| DbError::Unavailable(format!("invalid backup data payload: {e}")))?;

    let sanitized_settings = data.settings.as_ref().map(strip_secrets_deep);
    let sanitized_workspace = data.workspace.as_ref().map(strip_secrets_deep);

    let tx = conn.transaction()?;

    if let Some(ws) = sanitized_workspace.as_ref() {
        let ws_json = serde_json::to_string(ws).unwrap_or_else(|_| "{}".to_string());
        tx.execute(
            "INSERT INTO workspace_state (id, payload_json, updated_at_ms) VALUES (1, ?1, ?2)
             ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, updated_at_ms = excluded.updated_at_ms",
            params![ws_json, now_ms],
        )?;
    }

    for feed in &data.feeds {
        let clean_url = sanitize_backup_url(&feed.url);
        if clean_url.is_empty() {
            continue;
        }
        let synced_ms = feed.last_synced_at.as_deref().map(|s| iso_to_ms(s, now_ms));
        tx.execute(
            "INSERT INTO feeds (id, url, title, enabled, last_synced_at_ms, last_error, created_at_ms, updated_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
             ON CONFLICT(url) DO UPDATE SET
               title = excluded.title, enabled = excluded.enabled, updated_at_ms = excluded.updated_at_ms",
            params![
                feed.id,
                clean_url,
                feed.title.as_deref().unwrap_or(""),
                if feed.enabled != 0 { 1_i64 } else { 0_i64 },
                synced_ms,
                feed.last_error,
                now_ms,
            ],
        )?;
    }

    for item in &data.read_items {
        let kind = match item.kind.as_str() {
            "topic" | "source" | "article" | "briefing" | "weekly" | "dossier" | "doc" => {
                item.kind.as_str()
            }
            _ => "article",
        };
        let ts = iso_to_ms(&item.read_at, now_ms);
        tx.execute(
            "INSERT INTO read_items (item_key, kind, read_at_ms) VALUES (?1, ?2, ?3)
             ON CONFLICT(item_key) DO UPDATE SET kind = excluded.kind, read_at_ms = MAX(read_items.read_at_ms, excluded.read_at_ms)",
            params![item.item_key, kind, ts],
        )?;
    }

    for hl in &data.article_highlights {
        let category = crate::repo::highlights::normalize_highlight_category(hl.category.as_deref());
        let color = crate::repo::highlights::normalize_highlight_color(Some(&hl.color));
        tx.execute(
            "INSERT INTO article_highlights (
                id, article_url, normalized_url, article_title, platform, source_label,
                block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
                color, category, note, created_at_ms, updated_at_ms
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
            ON CONFLICT(id) DO UPDATE SET
                color = excluded.color, category = excluded.category, note = excluded.note,
                updated_at_ms = excluded.updated_at_ms",
            params![
                hl.id,
                sanitize_backup_url(&hl.article_url),
                sanitize_backup_url(&hl.normalized_url),
                hl.article_title,
                hl.platform,
                hl.source_label,
                hl.block_index,
                hl.start_offset,
                hl.end_offset,
                hl.quote_text,
                hl.prefix_text,
                hl.suffix_text,
                color,
                category,
                hl.note,
                iso_to_ms(&hl.created_at, now_ms),
                iso_to_ms(&hl.updated_at, now_ms),
            ],
        )?;
    }

    for prog in &data.reading_progress {
        let norm = sanitize_backup_url(&prog.normalized_url);
        if norm.is_empty() {
            continue;
        }
        tx.execute(
            "INSERT INTO reading_progress (normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(normalized_url) DO UPDATE SET
                scroll_ratio = excluded.scroll_ratio, block_index = excluded.block_index,
                scroll_top = excluded.scroll_top, updated_at_ms = excluded.updated_at_ms",
            params![
                norm,
                sanitize_backup_url(&prog.article_url),
                prog.scroll_ratio.clamp(0.0, 1.0),
                prog.block_index.max(0),
                prog.scroll_top.max(0.0),
                iso_to_ms(&prog.updated_at, now_ms),
            ],
        )?;
    }

    if let Some(dossiers) = data.dossiers.as_ref() {
        for d in &dossiers.topic_dossiers {
            let status = match d.status.as_str() {
                "inbox" | "researching" | "drafting" | "ready" | "published" | "archived" => {
                    d.status.as_str()
                }
                _ => "inbox",
            };
            let tags_json = if serde_json::from_str::<Value>(&d.tags_json).is_ok() {
                d.tags_json.as_str()
            } else {
                "[]"
            };
            tx.execute(
                "INSERT INTO topic_dossiers (id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at_ms, updated_at_ms)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                 ON CONFLICT(id) DO UPDATE SET
                    title = excluded.title, angle_note = excluded.angle_note,
                    target_platform = excluded.target_platform, status = excluded.status,
                    tags_json = excluded.tags_json, draft_markdown = excluded.draft_markdown,
                    updated_at_ms = excluded.updated_at_ms",
                params![
                    d.id,
                    d.title,
                    d.angle_note,
                    d.target_platform,
                    status,
                    tags_json,
                    d.draft_markdown,
                    iso_to_ms(&d.created_at, now_ms),
                    iso_to_ms(&d.updated_at, now_ms),
                ],
            )?;
        }
        for item in &dossiers.dossier_items {
            tx.execute(
                "INSERT INTO dossier_items (id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at_ms)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                 ON CONFLICT(dossier_id, item_kind, entity_id) DO UPDATE SET
                    title = excluded.title, excerpt = excluded.excerpt, user_note = excluded.user_note, sort_order = excluded.sort_order",
                params![
                    item.id,
                    item.dossier_id,
                    item.item_kind,
                    item.entity_id,
                    item.title,
                    item.url.as_deref().map(sanitize_backup_url),
                    item.excerpt,
                    item.user_note,
                    item.sort_order,
                    iso_to_ms(&item.added_at, now_ms),
                ],
            )?;
        }
        for dr in &dossiers.dossier_drafts {
            let status = match dr.status.as_str() {
                "completed" | "failed" | "aborted" => dr.status.as_str(),
                _ => "aborted",
            };
            let payload_json = dr
                .payload_json
                .as_deref()
                .filter(|s| serde_json::from_str::<Value>(s).is_ok());
            tx.execute(
                "INSERT INTO dossier_drafts (
                    id, dossier_id, mode, target_platform, provider_id, provider_kind, model,
                    status, token_budget, tokens_used, usage_estimated, payload_json, error_code,
                    error_message, started_at_ms, completed_at_ms, duration_ms
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
                ON CONFLICT(id) DO UPDATE SET status = excluded.status",
                params![
                    dr.id,
                    dr.dossier_id,
                    dr.mode,
                    dr.target_platform,
                    dr.provider_id,
                    dr.provider_kind,
                    dr.model,
                    status,
                    dr.token_budget,
                    dr.tokens_used,
                    if dr.usage_estimated != 0 { 1_i64 } else { 0_i64 },
                    payload_json,
                    dr.error_code,
                    dr.error_message,
                    iso_to_ms(&dr.started_at, now_ms),
                    dr.completed_at.as_deref().map(|s| iso_to_ms(s, now_ms)),
                    dr.duration_ms,
                ],
            )?;
        }
    }

    if let Some(r20) = data.r20.as_ref() {
        for s in &r20.copilot_sessions {
            tx.execute(
                "INSERT INTO copilot_sessions (id, title, scope_kind, scope_entity_id, scope_url, created_at_ms, updated_at_ms)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(id) DO UPDATE SET title = excluded.title, updated_at_ms = excluded.updated_at_ms",
                params![
                    s.id,
                    s.title,
                    s.scope_kind,
                    s.scope_entity_id,
                    s.scope_url.as_deref().map(sanitize_backup_url),
                    iso_to_ms(&s.created_at, now_ms),
                    iso_to_ms(&s.updated_at, now_ms),
                ],
            )?;
        }
        for m in &r20.copilot_messages {
            let status = match m.status.as_str() {
                "completed" | "failed" | "aborted" => m.status.as_str(),
                _ => "aborted",
            };
            let role = match m.role.as_str() {
                "user" | "assistant" | "system" => m.role.as_str(),
                _ => "assistant",
            };
            let citations = if serde_json::from_str::<Value>(&m.citations_json).is_ok() {
                m.citations_json.as_str()
            } else {
                "[]"
            };
            tx.execute(
                "INSERT INTO copilot_messages (
                    id, session_id, role, mode, content, citations_json, provider_id, model,
                    status, token_budget, tokens_used, usage_estimated, error_code, error_message, created_at_ms
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
                ON CONFLICT(id) DO UPDATE SET status = excluded.status",
                params![
                    m.id,
                    m.session_id,
                    role,
                    m.mode,
                    m.content,
                    citations,
                    m.provider_id,
                    m.model,
                    status,
                    m.token_budget,
                    m.tokens_used,
                    if m.usage_estimated != 0 { 1_i64 } else { 0_i64 },
                    m.error_code,
                    m.error_message,
                    iso_to_ms(&m.created_at, now_ms),
                ],
            )?;
        }
    }

    if let Some(r21) = data.r21.as_ref() {
        for a in &r21.audio_playback_state {
            let clean = sanitize_backup_url(&a.audio_url);
            if clean.is_empty() {
                continue;
            }
            tx.execute(
                "INSERT INTO audio_playback_state (audio_url, kind, position_sec, duration_sec, rate, updated_at_ms)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(audio_url) DO UPDATE SET position_sec = excluded.position_sec, updated_at_ms = excluded.updated_at_ms",
                params![
                    clean,
                    a.kind,
                    a.position_sec.max(0.0),
                    a.duration_sec.max(0.0),
                    a.rate.clamp(0.5, 3.0),
                    iso_to_ms(&a.updated_at, now_ms),
                ],
            )?;
        }
    }

    if let Some(r23) = data.r23.as_ref() {
        for ss in &r23.saved_searches {
            let filters = if serde_json::from_str::<Value>(&ss.filters_json).is_ok() {
                ss.filters_json.as_str()
            } else {
                "{}"
            };
            tx.execute(
                "INSERT INTO saved_searches (id, name, query, scope, filters_json, pinned, created_at_ms, updated_at_ms)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT(id) DO UPDATE SET name = excluded.name, query = excluded.query, pinned = excluded.pinned, updated_at_ms = excluded.updated_at_ms",
                params![
                    ss.id,
                    ss.name,
                    ss.query,
                    ss.scope,
                    filters,
                    if ss.pinned != 0 { 1_i64 } else { 0_i64 },
                    iso_to_ms(&ss.created_at, now_ms),
                    iso_to_ms(&ss.updated_at, now_ms),
                ],
            )?;
        }
        for cur in &r23.topic_curation_overrides {
            let kind = if cur.kind == "split" { "split" } else { "merge" };
            tx.execute(
                "INSERT INTO topic_curation_overrides (id, kind, source_id, from_topic_id, to_topic_id, reason, active, created_at_ms, reverted_at_ms)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                 ON CONFLICT(id) DO UPDATE SET active = excluded.active, reverted_at_ms = excluded.reverted_at_ms",
                params![
                    cur.id,
                    kind,
                    cur.source_id,
                    cur.from_topic_id,
                    cur.to_topic_id,
                    cur.reason,
                    if cur.active != 0 { 1_i64 } else { 0_i64 },
                    iso_to_ms(&cur.created_at, now_ms),
                    cur.reverted_at.as_deref().map(|s| iso_to_ms(s, now_ms)),
                ],
            )?;
        }
        for doc in &r23.local_imported_docs {
            let format = match doc.format.as_str() {
                "md" | "html" | "txt" => doc.format.as_str(),
                _ => "txt",
            };
            let blocks = if serde_json::from_str::<Value>(&doc.blocks_json).is_ok() {
                doc.blocks_json.as_str()
            } else {
                "[]"
            };
            tx.execute(
                "INSERT INTO local_imported_docs (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, created_at_ms, updated_at_ms)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                 ON CONFLICT(id) DO UPDATE SET title = excluded.title, blocks_json = excluded.blocks_json, plain_text = excluded.plain_text, updated_at_ms = excluded.updated_at_ms",
                params![
                    doc.id,
                    doc.doc_url,
                    doc.file_name,
                    format,
                    doc.title,
                    blocks,
                    doc.plain_text,
                    doc.byte_size,
                    iso_to_ms(&doc.created_at, now_ms),
                    iso_to_ms(&doc.updated_at, now_ms),
                ],
            )?;
        }
    }

    tx.commit()?;

    let counts = BackupCounts {
        feeds: data.feeds.len(),
        debate_runs: data.debate_runs.len(),
        github_tracked_repos: data.github_tracked_repos.len(),
        github_repo_snapshots: data.github_repo_snapshots.len(),
        read_items: data.read_items.len(),
        article_highlights: data.article_highlights.len(),
        reading_progress: data.reading_progress.len(),
        daily_briefings: data.daily_briefings.len(),
        swarm_runs: data.swarm_runs.len(),
        swarm_interviews: data.swarm_interviews.len(),
        has_settings: sanitized_settings.is_some(),
        has_workspace: sanitized_workspace.is_some(),
    };
    let sanitized_settings_json = sanitized_settings.and_then(|v| serde_json::to_string(&v).ok());

    Ok(BackupImportOutcome {
        counts,
        sanitized_settings_json,
        restored_at: ms_to_iso(now_ms),
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use proptest::prelude::*;

    use super::*;
    use crate::conn::GlassNewsDb;
    use crate::repo::comments_cache::{put_comment_cache, CommentCacheRow};
    use crate::repo::dossiers::{create_dossier, CreateDossierParams};
    use crate::repo::highlights::{create_highlight, CreateHighlightParams};
    use crate::repo::reading_history::{record_reading_history, ReadingHistoryInput};
    use crate::repo::workspace::save_workspace_state;

    #[test]
    fn backup_v4_roundtrip_preserves_assets_and_strips_forbidden_data() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("src.db")).unwrap();

        save_workspace_state(
            db.conn(),
            r#"{"savedTopics":["t1"],"apiKey":"sk-SENTINEL_SECRET_999999","webhookUrl":"https://hooks.slack.com/services/T0/B0/SECRET"}"#,
            1_765_000_000_000,
        )
        .unwrap();
        record_reading_history(
            db.conn(),
            &ReadingHistoryInput {
                normalized_url: "https://private.example/hist-sentinel".to_string(),
                url: "https://private.example/hist-sentinel".to_string(),
                title: "HISTORY_SENTINEL_TITLE".to_string(),
                platform: "rss".to_string(),
                source_label: None,
                topic_id: None,
                progress_ratio: 0.9,
                now_ms: 1_765_000_000_000,
            },
        )
        .unwrap();
        put_comment_cache(
            db.conn(),
            &CommentCacheRow {
                cache_key: "article:sentinel".to_string(),
                scope_kind: "article".to_string(),
                target_id: "t1".to_string(),
                payload_json: r#"{"comments":["COMMENT_CACHE_SENTINEL"]}"#.to_string(),
                comment_count: 1,
                fetched_at_ms: 1_765_000_000_000,
                expires_at_ms: 1_765_999_999_999,
            },
        )
        .unwrap();
        create_highlight(
            db.conn(),
            &CreateHighlightParams {
                article_url: "https://example.com/a".to_string(),
                article_title: "保留的高亮".to_string(),
                platform: Some("rss".to_string()),
                source_label: None,
                block_index: 0,
                start_offset: 0,
                end_offset: 5,
                quote_text: "重要引文".to_string(),
                prefix_text: None,
                suffix_text: None,
                color: Some("pine".to_string()),
                category: Some("insight".to_string()),
                note: Some("批注".to_string()),
                now_ms: 1_765_000_000_000,
            },
        )
        .unwrap();
        create_dossier(
            db.conn(),
            &CreateDossierParams {
                title: "保留选题单".to_string(),
                angle_note: None,
                target_platform: Some("wechat".to_string()),
                status: Some("researching".to_string()),
                tags: vec!["深度".to_string()],
                draft_markdown: None,
                now_ms: 1_765_000_000_000,
            },
        )
        .unwrap();

        let settings = r#"{"theme":"studio-white","siyuan":{"token":"SY_SECRET_12345","hasTokenConfigured":true},"tts":{"apiKey":"sk-TTS_SECRET_12345","hasCloudKeyConfigured":true}}"#;
        let backup = build_backup_v4(db.conn(), Some(settings), "0.1.1", 1_765_000_001_000).unwrap();
        let serialized = serde_json::to_string(&backup).unwrap();

        for sentinel in [
            "SENTINEL_SECRET_999999",
            "hooks.slack.com/services/T0/B0/SECRET",
            "HISTORY_SENTINEL_TITLE",
            "hist-sentinel",
            "COMMENT_CACHE_SENTINEL",
            "SY_SECRET_12345",
            "TTS_SECRET_12345",
        ] {
            assert!(
                !serialized.contains(sentinel),
                "backup leaked forbidden sentinel: {sentinel}"
            );
        }

        // Round-trip into a fresh DB.
        let mut dst = GlassNewsDb::open_writer(dir.path().join("dst.db")).unwrap();
        let outcome = import_backup_json(dst.conn_mut(), &serialized, 1_765_000_002_000).unwrap();
        assert_eq!(outcome.counts.article_highlights, 1);
        assert!(outcome.counts.has_workspace);
        assert!(outcome.counts.has_settings);
        let restored_dossiers = crate::repo::dossiers::list_dossiers(
            dst.conn(),
            &crate::repo::dossiers::DossierFilter::default(),
        )
        .unwrap();
        assert_eq!(restored_dossiers.len(), 1);
        assert_eq!(restored_dossiers[0].dossier.title, "保留选题单");
        assert_eq!(
            crate::repo::reading_history::count_reading_history(dst.conn()).unwrap(),
            0
        );
    }

    proptest! {
        #[test]
        fn proptest_backup_v4_never_leaks_random_sentinels(
            secret_suffix in "[A-Za-z0-9]{12,24}",
            history_slug in "[a-z0-9]{8,16}",
            comment_slug in "[a-z0-9]{8,16}",
        ) {
            let dir = tempfile::tempdir().unwrap();
            let db = GlassNewsDb::open_writer(dir.path().join("prop.db")).unwrap();
            let api_sentinel = format!("sk-{secret_suffix}");
            let token_sentinel = format!("ghp_{secret_suffix}");
            let ws_json = serde_json::json!({
                "ok": true,
                "apiKey": api_sentinel,
                "nested": { "secretToken": token_sentinel, "note": format!("Bearer {secret_suffix}") },
            }).to_string();
            save_workspace_state(db.conn(), &ws_json, 1_765_000_000_000).unwrap();
            record_reading_history(
                db.conn(),
                &ReadingHistoryInput {
                    normalized_url: format!("https://priv.local/{history_slug}"),
                    url: format!("https://priv.local/{history_slug}"),
                    title: format!("HIST_{history_slug}"),
                    platform: "rss".to_string(),
                    source_label: None,
                    topic_id: None,
                    progress_ratio: 0.5,
                    now_ms: 1_765_000_000_000,
                },
            ).unwrap();
            put_comment_cache(
                db.conn(),
                &CommentCacheRow {
                    cache_key: format!("c:{comment_slug}"),
                    scope_kind: "article".to_string(),
                    target_id: comment_slug.clone(),
                    payload_json: format!(r#"{{"body":"CMT_{comment_slug}"}}"#),
                    comment_count: 1,
                    fetched_at_ms: 1_765_000_000_000,
                    expires_at_ms: 1_765_999_999_999,
                },
            ).unwrap();
            let settings = serde_json::json!({
                "password": secret_suffix,
                "webhookUrl": format!("https://open.feishu.cn/open-apis/bot/v2/hook/{secret_suffix}"),
            }).to_string();
            let backup = build_backup_v4(db.conn(), Some(&settings), "0.1.1", 1_765_000_001_000).unwrap();
            let out = serde_json::to_string(&backup).unwrap();
            prop_assert!(!out.contains(&secret_suffix));
            prop_assert!(!out.contains(&history_slug));
            prop_assert!(!out.contains(&comment_slug));
        }
    }
}
