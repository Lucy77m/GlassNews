use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::error::DbError;
use crate::repo::search::{delete_search_doc, upsert_search_doc, SearchDoc};

/// Normalize an article URL consistently across highlights, progress and history.
#[must_use]
pub fn normalize_article_url(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if let Ok(mut parsed) = url::Url::parse(trimmed) {
        parsed.set_fragment(None);
        return parsed.as_str().trim_end_matches('/').to_ascii_lowercase();
    }
    trimmed.trim_end_matches('/').to_ascii_lowercase()
}

/// Highlight semantic category (`fact` | `insight` | `quote` | `verify`).
#[must_use]
pub fn normalize_highlight_category(raw: Option<&str>) -> &'static str {
    match raw.map(str::trim) {
        Some("fact") => "fact",
        Some("insight") => "insight",
        Some("verify") => "verify",
        _ => "quote",
    }
}

/// Highlight color (`amber` | `pine` | `vermilion`).
#[must_use]
pub fn normalize_highlight_color(raw: Option<&str>) -> &'static str {
    match raw.map(str::trim) {
        Some("pine") => "pine",
        Some("vermilion") => "vermilion",
        _ => "amber",
    }
}

/// Stored highlight record.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HighlightRow {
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
    pub category: String,
    pub note: String,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

/// Input to create a new highlight.
#[derive(Debug, Clone)]
pub struct CreateHighlightParams {
    pub article_url: String,
    pub article_title: String,
    pub platform: Option<String>,
    pub source_label: Option<String>,
    pub block_index: i64,
    pub start_offset: i64,
    pub end_offset: i64,
    pub quote_text: String,
    pub prefix_text: Option<String>,
    pub suffix_text: Option<String>,
    pub color: Option<String>,
    pub category: Option<String>,
    pub note: Option<String>,
    pub now_ms: i64,
}

/// Input to update an existing highlight.
#[derive(Debug, Clone)]
pub struct UpdateHighlightParams {
    pub id: String,
    pub color: Option<String>,
    pub category: Option<String>,
    pub note: Option<String>,
    pub now_ms: i64,
}

/// Filter for listing highlights.
#[derive(Debug, Clone, Default)]
pub struct HighlightFilter {
    pub article_url: Option<String>,
    pub color: Option<String>,
    pub category: Option<String>,
    pub query: Option<String>,
    pub limit: usize,
}

fn map_row(row: &rusqlite::Row<'_>) -> Result<HighlightRow, rusqlite::Error> {
    Ok(HighlightRow {
        id: row.get(0)?,
        article_url: row.get(1)?,
        normalized_url: row.get(2)?,
        article_title: row.get(3)?,
        platform: row.get(4)?,
        source_label: row.get(5)?,
        block_index: row.get(6)?,
        start_offset: row.get(7)?,
        end_offset: row.get(8)?,
        quote_text: row.get(9)?,
        prefix_text: row.get(10)?,
        suffix_text: row.get(11)?,
        color: row.get(12)?,
        category: row.get(13)?,
        note: row.get(14)?,
        created_at_ms: row.get(15)?,
        updated_at_ms: row.get(16)?,
    })
}

const COLS: &str = "id, article_url, normalized_url, article_title, platform, source_label, \
    block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text, color, \
    category, note, created_at_ms, updated_at_ms";

fn sync_highlight_search_doc(conn: &Connection, row: &HighlightRow) -> Result<(), DbError> {
    let body = if row.note.is_empty() {
        row.quote_text.clone()
    } else {
        format!("{}\n{}", row.quote_text, row.note)
    };
    upsert_search_doc(
        conn,
        &SearchDoc {
            doc_id: format!("highlight:{}", row.id),
            kind: "highlight".to_string(),
            entity_id: row.id.clone(),
            title: row.article_title.clone(),
            body,
            tags: format!("{} {}", row.category, row.color),
            translation_text: String::new(),
            platform: if row.platform.is_empty() {
                None
            } else {
                Some(row.platform.clone())
            },
            source_label: row.source_label.clone(),
            url: Some(row.article_url.clone()),
            published_at_ms: None,
            updated_at_ms: row.updated_at_ms,
        },
    )
}

/// Create a highlight and index it in FTS5.
pub fn create_highlight(
    conn: &Connection,
    input: &CreateHighlightParams,
) -> Result<HighlightRow, DbError> {
    let article_url = input.article_url.trim().to_string();
    let normalized_url = normalize_article_url(&article_url);
    let quote_text: String = input.quote_text.trim().chars().take(4000).collect();
    if article_url.is_empty() || quote_text.is_empty() {
        return Err(DbError::Unavailable(
            "article_url and quote_text are required".to_string(),
        ));
    }
    let id = format!("hl_{}", &Uuid::new_v4().simple().to_string()[..12]);
    let row = HighlightRow {
        id,
        article_url,
        normalized_url,
        article_title: input.article_title.trim().chars().take(240).collect(),
        platform: input.platform.clone().unwrap_or_default(),
        source_label: input
            .source_label
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned),
        block_index: input.block_index.max(0),
        start_offset: input.start_offset.max(0),
        end_offset: input.end_offset.max(input.start_offset.max(0)),
        quote_text,
        prefix_text: input
            .prefix_text
            .as_deref()
            .unwrap_or("")
            .chars()
            .take(160)
            .collect(),
        suffix_text: input
            .suffix_text
            .as_deref()
            .unwrap_or("")
            .chars()
            .take(160)
            .collect(),
        color: normalize_highlight_color(input.color.as_deref()).to_string(),
        category: normalize_highlight_category(input.category.as_deref()).to_string(),
        note: input
            .note
            .as_deref()
            .unwrap_or("")
            .trim()
            .chars()
            .take(2000)
            .collect(),
        created_at_ms: input.now_ms,
        updated_at_ms: input.now_ms,
    };
    conn.execute(
        "INSERT INTO article_highlights (
            id, article_url, normalized_url, article_title, platform, source_label,
            block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
            color, category, note, created_at_ms, updated_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
        params![
            row.id,
            row.article_url,
            row.normalized_url,
            row.article_title,
            row.platform,
            row.source_label,
            row.block_index,
            row.start_offset,
            row.end_offset,
            row.quote_text,
            row.prefix_text,
            row.suffix_text,
            row.color,
            row.category,
            row.note,
            row.created_at_ms,
            row.updated_at_ms,
        ],
    )?;
    let _ = sync_highlight_search_doc(conn, &row);
    Ok(row)
}

/// Fetch a single highlight by id.
pub fn get_highlight(conn: &Connection, id: &str) -> Result<Option<HighlightRow>, DbError> {
    let sql = format!("SELECT {COLS} FROM article_highlights WHERE id = ?1");
    let row = conn.query_row(&sql, [id], map_row).optional()?;
    Ok(row)
}

/// Update color, semantic category, or note of an existing highlight.
pub fn update_highlight(
    conn: &Connection,
    input: &UpdateHighlightParams,
) -> Result<Option<HighlightRow>, DbError> {
    let Some(mut existing) = get_highlight(conn, &input.id)? else {
        return Ok(None);
    };
    if let Some(color) = input.color.as_deref() {
        existing.color = normalize_highlight_color(Some(color)).to_string();
    }
    if let Some(category) = input.category.as_deref() {
        existing.category = normalize_highlight_category(Some(category)).to_string();
    }
    if let Some(note) = input.note.as_deref() {
        existing.note = note.trim().chars().take(2000).collect();
    }
    existing.updated_at_ms = input.now_ms;
    conn.execute(
        "UPDATE article_highlights SET color = ?1, category = ?2, note = ?3, updated_at_ms = ?4 WHERE id = ?5",
        params![
            existing.color,
            existing.category,
            existing.note,
            existing.updated_at_ms,
            existing.id,
        ],
    )?;
    let _ = sync_highlight_search_doc(conn, &existing);
    Ok(Some(existing))
}

/// Delete a highlight and its FTS entry.
pub fn delete_highlight(conn: &Connection, id: &str) -> Result<bool, DbError> {
    let changed = conn.execute("DELETE FROM article_highlights WHERE id = ?1", [id])?;
    if changed > 0 {
        let _ = delete_search_doc(conn, &format!("highlight:{id}"));
    }
    Ok(changed > 0)
}

/// List highlights with optional URL, color, category, and text filters.
pub fn list_highlights(
    conn: &Connection,
    filter: &HighlightFilter,
) -> Result<Vec<HighlightRow>, DbError> {
    let mut clauses = Vec::new();
    let mut values: Vec<rusqlite::types::Value> = Vec::new();
    if let Some(url) = filter.article_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let norm = normalize_article_url(url);
        values.push(rusqlite::types::Value::Text(norm));
        let idx1 = values.len();
        values.push(rusqlite::types::Value::Text(url.to_string()));
        let idx2 = values.len();
        clauses.push(format!("(normalized_url = ?{idx1} OR article_url = ?{idx2})"));
    }
    if let Some(color) = filter.color.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        values.push(rusqlite::types::Value::Text(color.to_string()));
        clauses.push(format!("color = ?{}", values.len()));
    }
    if let Some(cat) = filter.category.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        values.push(rusqlite::types::Value::Text(cat.to_string()));
        clauses.push(format!("category = ?{}", values.len()));
    }
    if let Some(q) = filter.query.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = format!("%{}%", q.to_lowercase());
        values.push(rusqlite::types::Value::Text(pattern));
        let idx = values.len();
        clauses.push(format!(
            "(LOWER(quote_text) LIKE ?{idx} OR LOWER(note) LIKE ?{idx} OR LOWER(article_title) LIKE ?{idx})"
        ));
    }
    let limit = if filter.limit == 0 { 200 } else { filter.limit.min(500) };
    values.push(rusqlite::types::Value::Integer(
        i64::try_from(limit).unwrap_or(200),
    ));
    let limit_idx = values.len();
    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };
    let sql = format!(
        "SELECT {COLS} FROM article_highlights {where_sql} ORDER BY created_at_ms DESC LIMIT ?{limit_idx}"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(values.iter()), map_row)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use crate::conn::GlassNewsDb;

    #[test]
    fn crud_and_category_filtering_work() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("hl.db")).unwrap();

        let created = create_highlight(
            db.conn(),
            &CreateHighlightParams {
                article_url: "https://example.com/post/1#top".to_string(),
                article_title: "测试文章".to_string(),
                platform: Some("rss".to_string()),
                source_label: Some("示例源".to_string()),
                block_index: 2,
                start_offset: 0,
                end_offset: 12,
                quote_text: "重要事实引用".to_string(),
                prefix_text: None,
                suffix_text: None,
                color: Some("pine".to_string()),
                category: Some("fact".to_string()),
                note: Some("待交叉验证".to_string()),
                now_ms: 1_765_000_000_000,
            },
        )
        .unwrap();
        assert_eq!(created.category, "fact");
        assert_eq!(created.color, "pine");
        assert_eq!(created.normalized_url, "https://example.com/post/1");

        let found = list_highlights(
            db.conn(),
            &HighlightFilter {
                article_url: Some("https://example.com/post/1/".to_string()),
                category: Some("fact".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(found.len(), 1);

        let updated = update_highlight(
            db.conn(),
            &UpdateHighlightParams {
                id: created.id.clone(),
                color: Some("vermilion".to_string()),
                category: Some("verify".to_string()),
                note: Some("已更新笔记".to_string()),
                now_ms: 1_765_000_001_000,
            },
        )
        .unwrap()
        .unwrap();
        assert_eq!(updated.category, "verify");
        assert_eq!(updated.color, "vermilion");

        assert!(delete_highlight(db.conn(), &created.id).unwrap());
        assert!(get_highlight(db.conn(), &created.id).unwrap().is_none());
    }
}
