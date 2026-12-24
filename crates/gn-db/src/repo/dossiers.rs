use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::DbError;
use crate::repo::search::{delete_search_doc, upsert_search_doc, SearchDoc};

/// Neutral disclaimer attached to dossier packets with rumor references.
pub const DOSSIER_NEUTRAL_DISCLAIMER: &str =
    "以下素材基于本机采集的公开报道、溯源记录与个人批注确定性汇总，仅供编辑研究参考；标有未证实/已辟谣的传闻请勿当作既定事实引用。";

fn normalize_platform(raw: Option<&str>) -> &'static str {
    match raw.map(str::trim) {
        Some("bilibili") => "bilibili",
        Some("xiaohongshu") => "xiaohongshu",
        Some("research") => "research",
        _ => "wechat",
    }
}

fn normalize_status(raw: Option<&str>) -> &'static str {
    match raw.map(str::trim) {
        Some("researching") => "researching",
        Some("drafting") => "drafting",
        Some("published") => "published",
        Some("ready") => "ready",
        Some("archived") => "archived",
        _ => "inbox",
    }
}

fn normalize_item_kind(raw: &str) -> &'static str {
    match raw.trim() {
        "topic" => "topic",
        "saved" => "saved",
        "highlight" => "highlight",
        _ => "note",
    }
}

fn sanitize_tags(tags: &[String]) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for tag in tags {
        let clean: String = tag.trim().chars().take(32).collect();
        if !clean.is_empty() && seen.insert(clean.clone()) {
            out.push(clean);
            if out.len() >= 20 {
                break;
            }
        }
    }
    out
}

/// Topic dossier row (`topic_dossiers`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicDossierRow {
    pub id: String,
    pub title: String,
    pub angle_note: String,
    pub target_platform: String,
    pub status: String,
    pub tags: Vec<String>,
    pub draft_markdown: String,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

/// Topic dossier summary with aggregated item/draft counts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DossierSummaryRow {
    #[serde(flatten)]
    pub dossier: TopicDossierRow,
    pub item_count: i64,
    pub topic_count: i64,
    pub saved_count: i64,
    pub highlight_count: i64,
    pub note_count: i64,
    pub draft_count: i64,
}

/// Dossier item row (`dossier_items`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DossierItemRow {
    pub id: String,
    pub dossier_id: String,
    pub item_kind: String,
    pub entity_id: String,
    pub title: String,
    pub url: Option<String>,
    pub excerpt: String,
    pub user_note: String,
    pub sort_order: i64,
    pub added_at_ms: i64,
}

/// Dossier AI draft row (`dossier_drafts`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DossierDraftRow {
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
    pub usage_estimated: bool,
    pub payload_json: Option<String>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub started_at_ms: i64,
    pub completed_at_ms: Option<i64>,
    pub duration_ms: Option<i64>,
}

/// Filter when listing dossiers.
#[derive(Debug, Clone, Default)]
pub struct DossierFilter {
    pub status: Option<String>,
    pub target_platform: Option<String>,
    pub query: Option<String>,
    pub limit: usize,
}

/// Input to create a dossier.
#[derive(Debug, Clone)]
pub struct CreateDossierParams {
    pub title: String,
    pub angle_note: Option<String>,
    pub target_platform: Option<String>,
    pub status: Option<String>,
    pub tags: Vec<String>,
    pub draft_markdown: Option<String>,
    pub now_ms: i64,
}

/// Input to update a dossier.
#[derive(Debug, Clone)]
pub struct UpdateDossierParams {
    pub title: Option<String>,
    pub angle_note: Option<String>,
    pub target_platform: Option<String>,
    pub status: Option<String>,
    pub tags: Option<Vec<String>>,
    pub draft_markdown: Option<String>,
    pub now_ms: i64,
}

/// Input to add an item to a dossier.
#[derive(Debug, Clone)]
pub struct AddDossierItemParams {
    pub item_kind: String,
    pub entity_id: String,
    pub title: String,
    pub url: Option<String>,
    pub excerpt: Option<String>,
    pub user_note: Option<String>,
    pub now_ms: i64,
}

fn parse_tags_json(raw: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(raw).unwrap_or_default()
}

fn map_dossier(row: &rusqlite::Row<'_>) -> Result<TopicDossierRow, rusqlite::Error> {
    let tags_json: String = row.get(5)?;
    Ok(TopicDossierRow {
        id: row.get(0)?,
        title: row.get(1)?,
        angle_note: row.get(2)?,
        target_platform: row.get(3)?,
        status: row.get(4)?,
        tags: parse_tags_json(&tags_json),
        draft_markdown: row.get(6)?,
        created_at_ms: row.get(7)?,
        updated_at_ms: row.get(8)?,
    })
}

fn map_item(row: &rusqlite::Row<'_>) -> Result<DossierItemRow, rusqlite::Error> {
    Ok(DossierItemRow {
        id: row.get(0)?,
        dossier_id: row.get(1)?,
        item_kind: row.get(2)?,
        entity_id: row.get(3)?,
        title: row.get(4)?,
        url: row.get(5)?,
        excerpt: row.get(6)?,
        user_note: row.get(7)?,
        sort_order: row.get(8)?,
        added_at_ms: row.get(9)?,
    })
}

fn map_draft(row: &rusqlite::Row<'_>) -> Result<DossierDraftRow, rusqlite::Error> {
    let usage_est: i64 = row.get(9)?;
    Ok(DossierDraftRow {
        id: row.get(0)?,
        dossier_id: row.get(1)?,
        mode: row.get(2)?,
        target_platform: row.get(3)?,
        provider_id: row.get(4)?,
        provider_kind: row.get(5)?,
        model: row.get(6)?,
        status: row.get(7)?,
        token_budget: row.get(8)?,
        tokens_used: row.get(9)?,
        usage_estimated: usage_est != 0,
        payload_json: row.get(11)?,
        error_code: row.get(12)?,
        error_message: row.get(13)?,
        started_at_ms: row.get(14)?,
        completed_at_ms: row.get(15)?,
        duration_ms: row.get(16)?,
    })
}

fn sync_dossier_fts(conn: &Connection, d: &TopicDossierRow) -> Result<(), DbError> {
    upsert_search_doc(
        conn,
        &SearchDoc {
            doc_id: format!("dossier:{}", d.id),
            kind: "dossier".to_string(),
            entity_id: d.id.clone(),
            title: d.title.clone(),
            body: format!("{}\n{}", d.angle_note, d.draft_markdown)
                .chars()
                .take(8000)
                .collect(),
            tags: format!("{} {} {}", d.target_platform, d.status, d.tags.join(" ")),
            translation_text: String::new(),
            platform: Some(d.target_platform.clone()),
            source_label: None,
            url: None,
            published_at_ms: None,
            updated_at_ms: d.updated_at_ms,
        },
    )
}

/// List dossiers with per-kind item counts and draft count.
pub fn list_dossiers(
    conn: &Connection,
    filter: &DossierFilter,
) -> Result<Vec<DossierSummaryRow>, DbError> {
    let mut clauses = Vec::new();
    let mut values: Vec<rusqlite::types::Value> = Vec::new();

    if let Some(status) = filter
        .status
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all")
    {
        values.push(rusqlite::types::Value::Text(status.to_string()));
        clauses.push(format!("d.status = ?{}", values.len()));
    }
    if let Some(platform) = filter
        .target_platform
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all")
    {
        values.push(rusqlite::types::Value::Text(platform.to_string()));
        clauses.push(format!("d.target_platform = ?{}", values.len()));
    }
    if let Some(q) = filter.query.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        values.push(rusqlite::types::Value::Text(format!("%{}%", q.to_lowercase())));
        let idx = values.len();
        clauses.push(format!(
            "(LOWER(d.title) LIKE ?{idx} OR LOWER(d.angle_note) LIKE ?{idx} OR LOWER(d.tags_json) LIKE ?{idx})"
        ));
    }

    let limit = if filter.limit == 0 { 100 } else { filter.limit.min(200) };
    values.push(rusqlite::types::Value::Integer(
        i64::try_from(limit).unwrap_or(100),
    ));
    let limit_idx = values.len();
    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };
    let sql = format!(
        "SELECT d.id, d.title, d.angle_note, d.target_platform, d.status, d.tags_json,
                d.draft_markdown, d.created_at_ms, d.updated_at_ms,
                COUNT(DISTINCT i.id) AS item_count,
                SUM(CASE WHEN i.item_kind = 'topic' THEN 1 ELSE 0 END) AS topic_count,
                SUM(CASE WHEN i.item_kind = 'saved' THEN 1 ELSE 0 END) AS saved_count,
                SUM(CASE WHEN i.item_kind = 'highlight' THEN 1 ELSE 0 END) AS highlight_count,
                SUM(CASE WHEN i.item_kind = 'note' THEN 1 ELSE 0 END) AS note_count,
                (SELECT COUNT(*) FROM dossier_drafts dr WHERE dr.dossier_id = d.id) AS draft_count
         FROM topic_dossiers d
         LEFT JOIN dossier_items i ON i.dossier_id = d.id
         {where_sql}
         GROUP BY d.id
         ORDER BY d.updated_at_ms DESC
         LIMIT ?{limit_idx}"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(values.iter()), |row| {
        Ok(DossierSummaryRow {
            dossier: map_dossier(row)?,
            item_count: row.get(9)?,
            topic_count: row.get::<_, Option<i64>>(10)?.unwrap_or(0),
            saved_count: row.get::<_, Option<i64>>(11)?.unwrap_or(0),
            highlight_count: row.get::<_, Option<i64>>(12)?.unwrap_or(0),
            note_count: row.get::<_, Option<i64>>(13)?.unwrap_or(0),
            draft_count: row.get::<_, Option<i64>>(14)?.unwrap_or(0),
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// Fetch a single dossier by id.
pub fn get_dossier(conn: &Connection, dossier_id: &str) -> Result<Option<TopicDossierRow>, DbError> {
    let row = conn
        .query_row(
            "SELECT id, title, angle_note, target_platform, status, tags_json,
                    draft_markdown, created_at_ms, updated_at_ms
             FROM topic_dossiers WHERE id = ?1",
            [dossier_id],
            map_dossier,
        )
        .optional()?;
    Ok(row)
}

/// Create a new retention-protected topic dossier.
pub fn create_dossier(
    conn: &Connection,
    input: &CreateDossierParams,
) -> Result<TopicDossierRow, DbError> {
    let title: String = input.title.trim().chars().take(160).collect();
    if title.is_empty() {
        return Err(DbError::Unavailable("选题单标题不能为空".to_string()));
    }
    let id = format!("dos_{}", &Uuid::new_v4().simple().to_string()[..12]);
    let tags = sanitize_tags(&input.tags);
    let tags_json = serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_string());
    let row = TopicDossierRow {
        id,
        title,
        angle_note: input
            .angle_note
            .as_deref()
            .unwrap_or("")
            .trim()
            .chars()
            .take(2000)
            .collect(),
        target_platform: normalize_platform(input.target_platform.as_deref()).to_string(),
        status: normalize_status(input.status.as_deref()).to_string(),
        tags,
        draft_markdown: input.draft_markdown.clone().unwrap_or_default(),
        created_at_ms: input.now_ms,
        updated_at_ms: input.now_ms,
    };
    conn.execute(
        "INSERT INTO topic_dossiers (
            id, title, angle_note, target_platform, status, tags_json,
            draft_markdown, created_at_ms, updated_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            row.id,
            row.title,
            row.angle_note,
            row.target_platform,
            row.status,
            tags_json,
            row.draft_markdown,
            row.created_at_ms,
            row.updated_at_ms,
        ],
    )?;
    let _ = sync_dossier_fts(conn, &row);
    Ok(row)
}

/// Update an existing dossier.
pub fn update_dossier(
    conn: &Connection,
    dossier_id: &str,
    patch: &UpdateDossierParams,
) -> Result<Option<TopicDossierRow>, DbError> {
    let Some(mut existing) = get_dossier(conn, dossier_id)? else {
        return Ok(None);
    };
    if let Some(title) = patch.title.as_deref() {
        let trimmed: String = title.trim().chars().take(160).collect();
        if !trimmed.is_empty() {
            existing.title = trimmed;
        }
    }
    if let Some(angle) = patch.angle_note.as_deref() {
        existing.angle_note = angle.trim().chars().take(2000).collect();
    }
    if let Some(platform) = patch.target_platform.as_deref() {
        existing.target_platform = normalize_platform(Some(platform)).to_string();
    }
    if let Some(status) = patch.status.as_deref() {
        existing.status = normalize_status(Some(status)).to_string();
    }
    if let Some(tags) = patch.tags.as_ref() {
        existing.tags = sanitize_tags(tags);
    }
    if let Some(md) = patch.draft_markdown.as_ref() {
        existing.draft_markdown = md.clone();
    }
    existing.updated_at_ms = patch.now_ms;
    let tags_json = serde_json::to_string(&existing.tags).unwrap_or_else(|_| "[]".to_string());
    conn.execute(
        "UPDATE topic_dossiers
         SET title = ?1, angle_note = ?2, target_platform = ?3, status = ?4,
             tags_json = ?5, draft_markdown = ?6, updated_at_ms = ?7
         WHERE id = ?8",
        params![
            existing.title,
            existing.angle_note,
            existing.target_platform,
            existing.status,
            tags_json,
            existing.draft_markdown,
            existing.updated_at_ms,
            existing.id,
        ],
    )?;
    let _ = sync_dossier_fts(conn, &existing);
    Ok(Some(existing))
}

/// Delete a dossier (cascades items and drafts) and remove from FTS.
pub fn delete_dossier(conn: &Connection, dossier_id: &str) -> Result<bool, DbError> {
    let changed = conn.execute("DELETE FROM topic_dossiers WHERE id = ?1", [dossier_id])?;
    if changed > 0 {
        let _ = delete_search_doc(conn, &format!("dossier:{dossier_id}"));
    }
    Ok(changed > 0)
}

/// List items inside a dossier ordered by `sort_order ASC, added_at_ms ASC`.
pub fn list_dossier_items(
    conn: &Connection,
    dossier_id: &str,
) -> Result<Vec<DossierItemRow>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at_ms
         FROM dossier_items WHERE dossier_id = ?1 ORDER BY sort_order ASC, added_at_ms ASC",
    )?;
    let rows = stmt.query_map([dossier_id], map_item)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// Add or upsert an item inside a dossier.
pub fn add_dossier_item(
    conn: &Connection,
    dossier_id: &str,
    input: &AddDossierItemParams,
) -> Result<Option<DossierItemRow>, DbError> {
    if get_dossier(conn, dossier_id)?.is_none() {
        return Ok(None);
    }
    let kind = normalize_item_kind(&input.item_kind);
    let entity_id = if input.entity_id.trim().is_empty() {
        format!("note_{}", &Uuid::new_v4().simple().to_string()[..10])
    } else {
        input.entity_id.trim().to_string()
    };
    let title: String = input.title.trim().chars().take(240).collect();
    let excerpt: String = input
        .excerpt
        .as_deref()
        .unwrap_or("")
        .trim()
        .chars()
        .take(2000)
        .collect();
    let user_note: String = input
        .user_note
        .as_deref()
        .unwrap_or("")
        .trim()
        .chars()
        .take(2000)
        .collect();
    let url = input
        .url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    if let Some(existing) = conn
        .query_row(
            "SELECT id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at_ms
             FROM dossier_items WHERE dossier_id = ?1 AND item_kind = ?2 AND entity_id = ?3",
            params![dossier_id, kind, entity_id],
            map_item,
        )
        .optional()?
    {
        return Ok(Some(existing));
    }

    let next_order: i64 = conn.query_row(
        "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM dossier_items WHERE dossier_id = ?1",
        [dossier_id],
        |r| r.get(0),
    )?;
    let id = format!("di_{}", &Uuid::new_v4().simple().to_string()[..12]);
    conn.execute(
        "INSERT INTO dossier_items (
            id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            id,
            dossier_id,
            kind,
            entity_id,
            title,
            url,
            excerpt,
            user_note,
            next_order,
            input.now_ms,
        ],
    )?;
    conn.execute(
        "UPDATE topic_dossiers SET updated_at_ms = ?1 WHERE id = ?2",
        params![input.now_ms, dossier_id],
    )?;
    Ok(Some(DossierItemRow {
        id,
        dossier_id: dossier_id.to_string(),
        item_kind: kind.to_string(),
        entity_id,
        title,
        url,
        excerpt,
        user_note,
        sort_order: next_order,
        added_at_ms: input.now_ms,
    }))
}

/// Remove an item from a dossier.
pub fn remove_dossier_item(
    conn: &Connection,
    dossier_id: &str,
    item_id: &str,
    now_ms: i64,
) -> Result<bool, DbError> {
    let changed = conn.execute(
        "DELETE FROM dossier_items WHERE dossier_id = ?1 AND id = ?2",
        params![dossier_id, item_id],
    )?;
    if changed > 0 {
        let _ = conn.execute(
            "UPDATE topic_dossiers SET updated_at_ms = ?1 WHERE id = ?2",
            params![now_ms, dossier_id],
        );
    }
    Ok(changed > 0)
}

/// Reorder items inside a dossier according to `item_ids`.
pub fn reorder_dossier_items(
    conn: &Connection,
    dossier_id: &str,
    item_ids: &[String],
    now_ms: i64,
) -> Result<bool, DbError> {
    if get_dossier(conn, dossier_id)?.is_none() {
        return Ok(false);
    }
    for (idx, item_id) in item_ids.iter().enumerate() {
        let order = i64::try_from(idx).unwrap_or(0);
        conn.execute(
            "UPDATE dossier_items SET sort_order = ?1 WHERE dossier_id = ?2 AND id = ?3",
            params![order, dossier_id, item_id],
        )?;
    }
    conn.execute(
        "UPDATE topic_dossiers SET updated_at_ms = ?1 WHERE id = ?2",
        params![now_ms, dossier_id],
    )?;
    Ok(true)
}

/// Update `user_note` on a dossier item.
pub fn update_dossier_item_note(
    conn: &Connection,
    dossier_id: &str,
    item_id: &str,
    user_note: &str,
    now_ms: i64,
) -> Result<Option<DossierItemRow>, DbError> {
    let clean: String = user_note.trim().chars().take(2000).collect();
    let changed = conn.execute(
        "UPDATE dossier_items SET user_note = ?1 WHERE dossier_id = ?2 AND id = ?3",
        params![clean, dossier_id, item_id],
    )?;
    if changed == 0 {
        return Ok(None);
    }
    let _ = conn.execute(
        "UPDATE topic_dossiers SET updated_at_ms = ?1 WHERE id = ?2",
        params![now_ms, dossier_id],
    );
    let row = conn
        .query_row(
            "SELECT id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at_ms
             FROM dossier_items WHERE dossier_id = ?1 AND id = ?2",
            params![dossier_id, item_id],
            map_item,
        )
        .optional()?;
    Ok(row)
}

/// List recorded AI drafts for a dossier.
pub fn list_dossier_drafts(
    conn: &Connection,
    dossier_id: &str,
) -> Result<Vec<DossierDraftRow>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT id, dossier_id, mode, target_platform, provider_id, provider_kind, model,
                status, token_budget, tokens_used, usage_estimated, payload_json, error_code,
                error_message, started_at_ms, completed_at_ms, duration_ms
         FROM dossier_drafts WHERE dossier_id = ?1 ORDER BY started_at_ms DESC",
    )?;
    let rows = stmt.query_map([dossier_id], |row| {
        let usage_est: i64 = row.get(10)?;
        Ok(DossierDraftRow {
            id: row.get(0)?,
            dossier_id: row.get(1)?,
            mode: row.get(2)?,
            target_platform: row.get(3)?,
            provider_id: row.get(4)?,
            provider_kind: row.get(5)?,
            model: row.get(6)?,
            status: row.get(7)?,
            token_budget: row.get(8)?,
            tokens_used: row.get(9)?,
            usage_estimated: usage_est != 0,
            payload_json: row.get(11)?,
            error_code: row.get(12)?,
            error_message: row.get(13)?,
            started_at_ms: row.get(14)?,
            completed_at_ms: row.get(15)?,
            duration_ms: row.get(16)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    let _ = map_draft; // keep helper used if needed
    Ok(out)
}

fn ms_to_iso(ms: i64) -> String {
    time::OffsetDateTime::from_unix_timestamp_nanos(i128::from(ms) * 1_000_000)
        .ok()
        .and_then(|dt| dt.format(&time::format_description::well_known::Rfc3339).ok())
        .unwrap_or_else(|| "1970-01-01T00:00:00Z".to_string())
}

fn time_trust_to_basis(trust: &str) -> &'static str {
    match trust {
        "source_published" => "source-published",
        "source_updated" => "source-updated",
        _ => "unknown",
    }
}

/// Build the deterministic Zero-AI `DossierEvidencePacket` JSON compatible with `src/contracts/dossier.ts`.
pub fn build_dossier_packet_json(
    conn: &Connection,
    dossier_id: &str,
    now_ms: i64,
) -> Result<Option<String>, DbError> {
    let Some(dossier) = get_dossier(conn, dossier_id)? else {
        return Ok(None);
    };
    let items = list_dossier_items(conn, dossier_id)?;
    let drafts = list_dossier_drafts(conn, dossier_id)?;

    let mut sources_json: Vec<serde_json::Value> = Vec::new();
    let mut seen_source_ids = std::collections::HashSet::new();
    let mut reprint_collapsed_count = 0_i64;
    let mut highlights_json: Vec<serde_json::Value> = Vec::new();
    let mut notes_json: Vec<serde_json::Value> = Vec::new();
    let mut rumor_alerts_json: Vec<serde_json::Value> = Vec::new();
    let mut has_unverified_or_debunked = false;

    for item in &items {
        match item.item_kind.as_str() {
            "topic" => {
                // Collect topic sources joined with provenance.
                let mut stmt = conn.prepare(
                    "SELECT s.id, s.platform, COALESCE(s.source_label, s.platform), s.region,
                            s.title, s.url, s.excerpt, s.author_handle, s.captured_at_ms,
                            s.published_at_ms, s.time_trust,
                            COALESCE(sp.provenance_kind, 'unknown'),
                            COALESCE(sp.is_reprint, 0),
                            sp.cited_outlet, sp.cited_domain,
                            COALESCE(sp.rumor_signal, 'none')
                     FROM sources s
                     JOIN topic_sources ts ON ts.source_id = s.id
                     LEFT JOIN source_provenance sp ON sp.source_id = s.id
                     WHERE ts.topic_id = ?1
                     ORDER BY COALESCE(sp.is_reprint, 0) ASC, s.captured_at_ms ASC",
                )?;
                let rows = stmt.query_map([&item.entity_id], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                        r.get::<_, String>(6)?,
                        r.get::<_, Option<String>>(7)?,
                        r.get::<_, i64>(8)?,
                        r.get::<_, Option<i64>>(9)?,
                        r.get::<_, String>(10)?,
                        r.get::<_, String>(11)?,
                        r.get::<_, i64>(12)?,
                        r.get::<_, Option<String>>(13)?,
                        r.get::<_, Option<String>>(14)?,
                        r.get::<_, String>(15)?,
                    ))
                })?;
                for r in rows {
                    let (
                        sid,
                        platform,
                        label,
                        region,
                        title,
                        url,
                        excerpt,
                        author,
                        captured_ms,
                        published_ms,
                        trust,
                        prov,
                        is_reprint_i,
                        cited_outlet,
                        cited_domain,
                        rumor_signal,
                    ) = r?;
                    if !seen_source_ids.insert(sid.clone()) {
                        continue;
                    }
                    let is_reprint = is_reprint_i != 0;
                    if is_reprint {
                        reprint_collapsed_count += 1;
                    }
                    let ref_index = sources_json.len() + 1;
                    let basis = time_trust_to_basis(&trust);
                    let pub_iso = if basis != "unknown" {
                        published_ms.map(ms_to_iso)
                    } else {
                        None
                    };
                    sources_json.push(serde_json::json!({
                        "refIndex": ref_index,
                        "sourceId": sid,
                        "platform": platform,
                        "sourceLabel": label,
                        "region": region,
                        "title": title,
                        "url": url,
                        "excerpt": excerpt,
                        "authorHandle": author,
                        "observedAt": ms_to_iso(captured_ms),
                        "publishedAt": pub_iso,
                        "timeBasis": basis,
                        "provenanceKind": prov,
                        "isReprint": is_reprint,
                        "citedOutlet": cited_outlet,
                        "citedDomain": cited_domain,
                        "rumorSignal": rumor_signal,
                    }));
                }

                // Rumor alert for topic if any.
                let rumor_row: Option<(String, String, String, Option<String>)> = conn
                    .query_row(
                        "SELECT t.headline, trs.rumor_domain, trs.auto_state, trs.user_override_state
                         FROM topic_rumor_state trs
                         JOIN topics t ON t.id = trs.topic_id
                         WHERE trs.topic_id = ?1",
                        [&item.entity_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                    )
                    .optional()?;
                if let Some((headline, domain, auto_state, override_state)) = rumor_row {
                    let effective = override_state.unwrap_or(auto_state);
                    let mapped_state = match effective.as_str() {
                        "corroborated" => "confirmed",
                        other => other,
                    };
                    if mapped_state != "none" {
                        if matches!(mapped_state, "unverified" | "debunked") {
                            has_unverified_or_debunked = true;
                        }
                        rumor_alerts_json.push(serde_json::json!({
                            "topicId": item.entity_id,
                            "headline": headline,
                            "rumorDomain": domain,
                            "effectiveState": mapped_state,
                            "disclaimer": DOSSIER_NEUTRAL_DISCLAIMER,
                        }));
                    }
                }
            }
            "highlight" => {
                if let Some(hl) = crate::repo::highlights::get_highlight(conn, &item.entity_id)? {
                    highlights_json.push(serde_json::json!({
                        "id": hl.id,
                        "articleUrl": hl.article_url,
                        "articleTitle": hl.article_title,
                        "quoteText": hl.quote_text,
                        "note": hl.note,
                        "color": hl.color,
                        "sourceLabel": hl.source_label,
                        "createdAt": ms_to_iso(hl.created_at_ms),
                    }));
                } else {
                    highlights_json.push(serde_json::json!({
                        "id": item.id,
                        "articleUrl": item.url.clone().unwrap_or_default(),
                        "articleTitle": item.title,
                        "quoteText": item.excerpt,
                        "note": item.user_note,
                        "color": "amber",
                        "createdAt": ms_to_iso(item.added_at_ms),
                    }));
                }
            }
            "saved" => {
                let ref_index = sources_json.len() + 1;
                sources_json.push(serde_json::json!({
                    "refIndex": ref_index,
                    "sourceId": item.entity_id,
                    "platform": "saved",
                    "sourceLabel": "已收藏",
                    "region": "cn",
                    "title": item.title,
                    "url": item.url.clone().unwrap_or_default(),
                    "excerpt": item.excerpt,
                    "observedAt": ms_to_iso(item.added_at_ms),
                    "timeBasis": "unknown",
                    "provenanceKind": "unknown",
                    "isReprint": false,
                    "rumorSignal": "none",
                }));
            }
            _ => {
                notes_json.push(serde_json::json!({
                    "id": item.id,
                    "title": item.title,
                    "content": if item.user_note.is_empty() { item.excerpt.clone() } else { item.user_note.clone() },
                    "createdAt": ms_to_iso(item.added_at_ms),
                }));
            }
        }
    }

    let timeline = sources_json.clone();
    let dossier_json = serde_json::json!({
        "id": dossier.id,
        "title": dossier.title,
        "angleNote": dossier.angle_note,
        "targetPlatform": dossier.target_platform,
        "status": dossier.status,
        "tags": dossier.tags,
        "draftMarkdown": dossier.draft_markdown,
        "createdAt": ms_to_iso(dossier.created_at_ms),
        "updatedAt": ms_to_iso(dossier.updated_at_ms),
    });
    let items_json: Vec<serde_json::Value> = items
        .iter()
        .map(|i| {
            serde_json::json!({
                "id": i.id,
                "dossierId": i.dossier_id,
                "itemKind": i.item_kind,
                "entityId": i.entity_id,
                "title": i.title,
                "url": i.url,
                "excerpt": i.excerpt,
                "userNote": i.user_note,
                "sortOrder": i.sort_order,
                "addedAt": ms_to_iso(i.added_at_ms),
            })
        })
        .collect();
    let drafts_json: Vec<serde_json::Value> = drafts
        .iter()
        .map(|dr| {
            serde_json::json!({
                "id": dr.id,
                "dossierId": dr.dossier_id,
                "mode": dr.mode,
                "targetPlatform": dr.target_platform,
                "providerId": dr.provider_id,
                "providerKind": dr.provider_kind,
                "model": dr.model,
                "status": dr.status,
                "tokenBudget": dr.token_budget,
                "tokensUsed": dr.tokens_used,
                "usageEstimated": dr.usage_estimated,
                "payloadJson": dr.payload_json,
                "errorCode": dr.error_code,
                "errorMessage": dr.error_message,
                "startedAt": ms_to_iso(dr.started_at_ms),
                "completedAt": dr.completed_at_ms.map(ms_to_iso),
                "durationMs": dr.duration_ms,
            })
        })
        .collect();

    let packet = serde_json::json!({
        "dossier": dossier_json,
        "items": items_json,
        "sources": sources_json,
        "reprintCollapsedCount": reprint_collapsed_count,
        "timeline": timeline,
        "verifiableDifferences": [],
        "multiPerspectiveQuotes": [],
        "highlights": highlights_json,
        "notes": notes_json,
        "rumorAlerts": rumor_alerts_json,
        "hasUnverifiedOrDebunked": has_unverified_or_debunked,
        "drafts": drafts_json,
        "generatedAt": ms_to_iso(now_ms),
        "disclaimer": DOSSIER_NEUTRAL_DISCLAIMER,
    });
    Ok(Some(packet.to_string()))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use crate::conn::GlassNewsDb;

    #[test]
    fn dossier_crud_items_reorder_and_packet() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("dos.db")).unwrap();

        let created = create_dossier(
            db.conn(),
            &CreateDossierParams {
                title: "芯片产业链追踪".to_string(),
                angle_note: Some("聚焦国产算力".to_string()),
                target_platform: Some("wechat".to_string()),
                status: Some("researching".to_string()),
                tags: vec!["AI".to_string(), "半导体".to_string()],
                draft_markdown: None,
                now_ms: 1_765_000_000_000,
            },
        )
        .unwrap();
        assert_eq!(created.status, "researching");

        let i1 = add_dossier_item(
            db.conn(),
            &created.id,
            &AddDossierItemParams {
                item_kind: "note".to_string(),
                entity_id: "n1".to_string(),
                title: "采访提纲".to_string(),
                url: None,
                excerpt: Some("核心问题".to_string()),
                user_note: Some("先核对数据".to_string()),
                now_ms: 1_765_000_001_000,
            },
        )
        .unwrap()
        .unwrap();
        let i2 = add_dossier_item(
            db.conn(),
            &created.id,
            &AddDossierItemParams {
                item_kind: "saved".to_string(),
                entity_id: "s1".to_string(),
                title: "财报原文".to_string(),
                url: Some("https://example.com/report".to_string()),
                excerpt: Some("营收增长 20%".to_string()),
                user_note: Some(String::new()),
                now_ms: 1_765_000_002_000,
            },
        )
        .unwrap()
        .unwrap();

        assert!(reorder_dossier_items(
            db.conn(),
            &created.id,
            &[i2.id.clone(), i1.id.clone()],
            1_765_000_003_000
        )
        .unwrap());
        let ordered = list_dossier_items(db.conn(), &created.id).unwrap();
        assert_eq!(ordered[0].id, i2.id);

        let updated_note = update_dossier_item_note(
            db.conn(),
            &created.id,
            &i1.id,
            "已核对财报",
            1_765_000_004_000,
        )
        .unwrap()
        .unwrap();
        assert_eq!(updated_note.user_note, "已核对财报");

        let list = list_dossiers(db.conn(), &DossierFilter::default()).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].item_count, 2);
        assert_eq!(list[0].note_count, 1);
        assert_eq!(list[0].saved_count, 1);

        let packet = build_dossier_packet_json(db.conn(), &created.id, 1_765_000_005_000)
            .unwrap()
            .unwrap();
        assert!(packet.contains("芯片产业链追踪"));
        assert!(packet.contains("财报原文"));

        assert!(delete_dossier(db.conn(), &created.id).unwrap());
        assert!(get_dossier(db.conn(), &created.id).unwrap().is_none());
    }
}
