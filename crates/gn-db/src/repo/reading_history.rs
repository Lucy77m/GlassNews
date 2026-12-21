use rusqlite::{params, Connection};

use crate::error::DbError;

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
    conn.execute(
        "INSERT INTO reading_history (
            normalized_url, url, title, platform, source_label, topic_id,
            progress_ratio, visit_count, first_read_at_ms, last_read_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, ?8)
        ON CONFLICT(normalized_url) DO UPDATE SET
            url = excluded.url,
            title = excluded.title,
            platform = excluded.platform,
            source_label = COALESCE(excluded.source_label, reading_history.source_label),
            topic_id = COALESCE(excluded.topic_id, reading_history.topic_id),
            progress_ratio = excluded.progress_ratio,
            visit_count = reading_history.visit_count + 1,
            last_read_at_ms = excluded.last_read_at_ms",
        params![
            entry.normalized_url,
            entry.url,
            entry.title,
            entry.platform,
            entry.source_label,
            entry.topic_id,
            entry.progress_ratio,
            entry.now_ms,
        ],
    )?;
    Ok(())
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
    let mut stmt = conn.prepare(
        "SELECT normalized_url, url, title, platform, source_label, topic_id,
                progress_ratio, visit_count, first_read_at_ms, last_read_at_ms
         FROM reading_history ORDER BY last_read_at_ms DESC, normalized_url ASC LIMIT ?1",
    )?;
    let rows = stmt.query_map([i64::try_from(limit).unwrap_or(i64::MAX)], map_row)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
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
        let list = list_reading_history(db.conn(), 10).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].visit_count, 2);
        assert_eq!(list[0].first_read_at_ms, 100);
        assert_eq!(list[0].last_read_at_ms, 200);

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
        let cleared = clear_reading_history(db.conn()).unwrap();
        assert_eq!(cleared, MAX_READING_HISTORY_ROWS as usize);
        assert_eq!(count_reading_history(db.conn()).unwrap(), 0);
    }
}
