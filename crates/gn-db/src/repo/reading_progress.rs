use rusqlite::{params, Connection, OptionalExtension};

use crate::error::DbError;
use crate::repo::highlights::normalize_article_url;

/// Stored reading progress for an article.
#[derive(Debug, Clone, PartialEq)]
pub struct ReadingProgressRow {
    pub normalized_url: String,
    pub article_url: String,
    pub scroll_ratio: f64,
    pub block_index: i64,
    pub scroll_top: f64,
    pub updated_at_ms: i64,
}

fn map_row(row: &rusqlite::Row<'_>) -> Result<ReadingProgressRow, rusqlite::Error> {
    Ok(ReadingProgressRow {
        normalized_url: row.get(0)?,
        article_url: row.get(1)?,
        scroll_ratio: row.get(2)?,
        block_index: row.get(3)?,
        scroll_top: row.get(4)?,
        updated_at_ms: row.get(5)?,
    })
}

/// Get reading progress for an article URL.
pub fn get_reading_progress(
    conn: &Connection,
    article_url: &str,
) -> Result<Option<ReadingProgressRow>, DbError> {
    let norm = normalize_article_url(article_url);
    if norm.is_empty() {
        return Ok(None);
    }
    let row = conn
        .query_row(
            "SELECT normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at_ms
             FROM reading_progress WHERE normalized_url = ?1",
            [norm],
            map_row,
        )
        .optional()?;
    Ok(row)
}

/// Save or update reading progress for an article URL.
pub fn save_reading_progress(
    conn: &Connection,
    article_url: &str,
    scroll_ratio: f64,
    block_index: i64,
    scroll_top: f64,
    now_ms: i64,
) -> Result<Option<ReadingProgressRow>, DbError> {
    let trimmed = article_url.trim();
    let norm = normalize_article_url(trimmed);
    if norm.is_empty() {
        return Ok(None);
    }
    let ratio = if scroll_ratio.is_finite() {
        scroll_ratio.clamp(0.0, 1.0)
    } else {
        0.0
    };
    let top = if scroll_top.is_finite() {
        scroll_top.max(0.0)
    } else {
        0.0
    };
    let block = block_index.max(0);
    conn.execute(
        "INSERT INTO reading_progress (
            normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        ON CONFLICT(normalized_url) DO UPDATE SET
            article_url = excluded.article_url,
            scroll_ratio = excluded.scroll_ratio,
            block_index = excluded.block_index,
            scroll_top = excluded.scroll_top,
            updated_at_ms = excluded.updated_at_ms",
        params![norm, trimmed, ratio, block, top, now_ms],
    )?;
    Ok(Some(ReadingProgressRow {
        normalized_url: norm,
        article_url: trimmed.to_string(),
        scroll_ratio: ratio,
        block_index: block,
        scroll_top: top,
        updated_at_ms: now_ms,
    }))
}

/// List recent reading progress entries.
pub fn list_reading_progress(
    conn: &Connection,
    limit: usize,
) -> Result<Vec<ReadingProgressRow>, DbError> {
    let lim = i64::try_from(if limit == 0 { 100 } else { limit.min(500) }).unwrap_or(100);
    let mut stmt = conn.prepare(
        "SELECT normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at_ms
         FROM reading_progress ORDER BY updated_at_ms DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([lim], map_row)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}
