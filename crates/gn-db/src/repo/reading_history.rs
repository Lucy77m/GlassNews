use rusqlite::{params, Connection, OptionalExtension};

use crate::error::DbError;
use crate::repo::highlights::normalize_article_url;

/// Maximum number of reading-history rows kept locally (trimmed by trigger).
pub const MAX_READING_HISTORY_ROWS: i64 = 2000;

/// Input for recording a reading-history visit.
#[derive(Debug, Clone, PartialEq)]
pub struct ReadingHistoryInput {
    pub normalized_url: String,
    pub url: String,
    pub title: String,
    pub platform: String,
    pub source_label: Option<String>,
    pub topic_id: Option<String>,
    pub progress_ratio: f64,
    pub now_ms: i64,
}

/// Reading history row.
#[derive(Debug, Clone, PartialEq)]
pub struct ReadingHistoryEntry {
    pub normalized_url: String,
    pub url: String,
    pub title: String,
    pub platform: String,
    pub source_label: Option<String>,
    pub topic_id: Option<String>,
    pub progress_ratio: f64,
    pub visit_count: i64,
    pub first_read_at_ms: i64,
    pub last_read_at_ms: i64,
}

/// Record a visit (upsert: increments `visit_count`, refreshes progress/time).
pub fn record_reading_history(
    conn: &Connection,
    entry: &ReadingHistoryInput,
) -> Result<(), DbError> {
    let _ = record_reading_history_with_mode(conn, entry, true)?;
    Ok(())
}

/// Record a reading-history visit with optional `count_visit` control and return the updated entry.
pub fn record_reading_history_with_mode(
    conn: &Connection,
    entry: &ReadingHistoryInput,
    count_visit: bool,
) -> Result<ReadingHistoryEntry, DbError> {
    let norm = if entry.normalized_url.trim().is_empty() {
        normalize_article_url(&entry.url)
    } else {
        entry.normalized_url.trim().to_string()
    };
    let ratio = if entry.progress_ratio.is_finite() {
        entry.progress_ratio.clamp(0.0, 1.0)
    } else {
        0.0
    };
    let visit_delta: i64 = if count_visit { 1 } else { 0 };
    conn.execute(
        "INSERT INTO reading_history (
            normalized_url, url, title, platform, source_label, topic_id,
            progress_ratio, visit_count, first_read_at_ms, last_read_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, ?8)
        ON CONFLICT(normalized_url) DO UPDATE SET
            url = excluded.url,
            title = CASE WHEN excluded.title != '' THEN excluded.title ELSE reading_history.title END,
            platform = excluded.platform,
            source_label = COALESCE(excluded.source_label, reading_history.source_label),
            topic_id = COALESCE(excluded.topic_id, reading_history.topic_id),
            progress_ratio = MAX(reading_history.progress_ratio, excluded.progress_ratio),
            visit_count = reading_history.visit_count + ?9,
            last_read_at_ms = excluded.last_read_at_ms",
        params![
            norm,
            entry.url.trim(),
            entry.title.trim(),
            entry.platform.trim(),
            entry.source_label,
            entry.topic_id,
            ratio,
            entry.now_ms,
            visit_delta,
        ],
    )?;
    let loaded = conn
        .query_row(
            "SELECT normalized_url, url, title, platform, source_label, topic_id,
                    progress_ratio, visit_count, first_read_at_ms, last_read_at_ms
             FROM reading_history WHERE normalized_url = ?1",
            [&norm],
            map_row,
        )
        .optional()?;
    Ok(loaded.unwrap_or_else(|| ReadingHistoryEntry {
        normalized_url: norm,
        url: entry.url.trim().to_string(),
        title: entry.title.trim().to_string(),
        platform: entry.platform.trim().to_string(),
        source_label: entry.source_label.clone(),
        topic_id: entry.topic_id.clone(),
        progress_ratio: ratio,
        visit_count: 1,
        first_read_at_ms: entry.now_ms,
        last_read_at_ms: entry.now_ms,
    }))
}

fn map_row(row: &rusqlite::Row<'_>) -> Result<ReadingHistoryEntry, rusqlite::Error> {
    Ok(ReadingHistoryEntry {
        normalized_url: row.get(0)?,
        url: row.get(1)?,
        title: row.get(2)?,
        platform: row.get(3)?,
        source_label: row.get(4)?,
        topic_id: row.get(5)?,
        progress_ratio: row.get(6)?,
        visit_count: row.get(7)?,
        first_read_at_ms: row.get(8)?,
        last_read_at_ms: row.get(9)?,
    })
}

/// List reading history ordered by most recent visit.
pub fn list_reading_history(
    conn: &Connection,
    limit: usize,
) -> Result<Vec<ReadingHistoryEntry>, DbError> {
    let (items, _) = list_reading_history_filtered(conn, None, limit, 0)?;
    Ok(items)
}

/// List reading history with optional substring query, pagination, and total count.
pub fn list_reading_history_filtered(
    conn: &Connection,
    query: Option<&str>,
    limit: usize,
    offset: usize,
) -> Result<(Vec<ReadingHistoryEntry>, i64), DbError> {
    let lim = i64::try_from(if limit == 0 { 100 } else { limit.min(500) }).unwrap_or(100);
    let off = i64::try_from(offset).unwrap_or(0);
    let trimmed = query.map(str::trim).filter(|s| !s.is_empty());
    let mut out = Vec::new();
    if let Some(q) = trimmed {
        let pattern = format!("%{}%", q.to_lowercase());
        let total: i64 = conn.query_row(
            "SELECT count(*) FROM reading_history
             WHERE LOWER(title) LIKE ?1 OR LOWER(url) LIKE ?1 OR LOWER(COALESCE(source_label, '')) LIKE ?1",
            [&pattern],
            |row| row.get(0),
        )?;
        let mut stmt = conn.prepare(
            "SELECT normalized_url, url, title, platform, source_label, topic_id,
                    progress_ratio, visit_count, first_read_at_ms, last_read_at_ms
             FROM reading_history
             WHERE LOWER(title) LIKE ?1 OR LOWER(url) LIKE ?1 OR LOWER(COALESCE(source_label, '')) LIKE ?1
             ORDER BY last_read_at_ms DESC, normalized_url ASC
             LIMIT ?2 OFFSET ?3",
        )?;
        let rows = stmt.query_map(params![pattern, lim, off], map_row)?;
        for row in rows {
            out.push(row?);
        }
        return Ok((out, total));
    }

    let total = count_reading_history(conn)?;
    let mut stmt = conn.prepare(
        "SELECT normalized_url, url, title, platform, source_label, topic_id,
                progress_ratio, visit_count, first_read_at_ms, last_read_at_ms
         FROM reading_history ORDER BY last_read_at_ms DESC, normalized_url ASC LIMIT ?1 OFFSET ?2",
    )?;
    let rows = stmt.query_map(params![lim, off], map_row)?;
    for row in rows {
        out.push(row?);
    }
    Ok((out, total))
}

/// Remove a single reading-history entry by URL or normalized URL.
pub fn remove_reading_history(conn: &Connection, url: &str) -> Result<usize, DbError> {
    let trimmed = url.trim();
    let norm = normalize_article_url(trimmed);
    let deleted = conn.execute(
        "DELETE FROM reading_history WHERE normalized_url = ?1 OR url = ?2",
        params![norm, trimmed],
    )?;
    Ok(deleted)
}

/// Count reading-history rows.
pub fn count_reading_history(conn: &Connection) -> Result<i64, DbError> {
    let count = conn.query_row("SELECT count(*) FROM reading_history", [], |row| row.get(0))?;
    Ok(count)
}

/// Clear all reading history (local-only data, never exported in Backup v4).
pub fn clear_reading_history(conn: &Connection) -> Result<usize, DbError> {
    let deleted = conn.execute("DELETE FROM reading_history", [])?;
    Ok(deleted)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use crate::conn::GlassNewsDb;

    fn input(i: usize, now_ms: i64) -> ReadingHistoryInput {
        ReadingHistoryInput {
            normalized_url: format!("https://example.com/{i}"),
            url: format!("https://example.com/{i}?utm=1"),
            title: format!("文章 {i}"),
            platform: "rss".to_string(),
            source_label: Some("示例".to_string()),
            topic_id: None,
            progress_ratio: 0.5,
            now_ms,
        }
    }

    #[test]
    fn upserts_and_trims_history_to_2000_rows() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("db.sqlite")).unwrap();

        let first = input(1, 100);
        record_reading_history(db.conn(), &first).unwrap();
        record_reading_history(db.conn(), &input(1, 200)).unwrap();
        // Progress-only update does not increment visit_count.
        let mut p_only = input(1, 300);
        p_only.progress_ratio = 0.85;
        let updated = record_reading_history_with_mode(db.conn(), &p_only, false).unwrap();
        assert_eq!(updated.visit_count, 2);
        assert!((updated.progress_ratio - 0.85).abs() < 1e-6);

        let list = list_reading_history(db.conn(), 10).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].visit_count, 2);
        assert_eq!(list[0].first_read_at_ms, 100);
        assert_eq!(list[0].last_read_at_ms, 300);

        {
            let tx = db.conn().unchecked_transaction().unwrap();
            for i in 2..=MAX_READING_HISTORY_ROWS + 30 {
                let row = input(i as usize, 1_000 + i);
                record_reading_history(&tx, &row).unwrap();
            }
            tx.commit().unwrap();
        }
        let total = count_reading_history(db.conn()).unwrap();
        assert_eq!(total, MAX_READING_HISTORY_ROWS);
        let newest = list_reading_history(db.conn(), 1).unwrap();
        assert_eq!(newest[0].normalized_url, "https://example.com/2030");
        assert_eq!(
            remove_reading_history(db.conn(), "https://example.com/2030").unwrap(),
            1
        );
        assert_eq!(count_reading_history(db.conn()).unwrap(), MAX_READING_HISTORY_ROWS - 1);
        let cleared = clear_reading_history(db.conn()).unwrap();
        assert_eq!(cleared, (MAX_READING_HISTORY_ROWS - 1) as usize);
        assert_eq!(count_reading_history(db.conn()).unwrap(), 0);
    }
}
