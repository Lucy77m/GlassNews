use rusqlite::{params, Connection, OptionalExtension};

use crate::error::DbError;

/// Topic row read back from SQLite.
#[derive(Debug, Clone, PartialEq)]
pub struct TopicRecord {
    pub id: String,
    pub headline: String,
    pub neutral_summary: String,
    pub category: String,
    pub heat_index: f64,
    pub is_ai_related: bool,
    pub updated_at_ms: i64,
}

/// Insert a new topic.
pub fn insert_topic(
    conn: &Connection,
    id: &str,
    headline: &str,
    category: &str,
    heat_index: f64,
    now_ms: i64,
) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO topics (id, headline, neutral_summary, category, heat_index, created_at_ms, updated_at_ms)
         VALUES (?1, ?2, '', ?3, ?4, ?5, ?5)",
        params![id, headline, category, heat_index, now_ms],
    )?;
    Ok(())
}

/// Update a topic's headline and heat index.
pub fn update_topic_headline(
    conn: &Connection,
    id: &str,
    headline: &str,
    heat_index: f64,
    now_ms: i64,
) -> Result<bool, DbError> {
    let changed = conn.execute(
        "UPDATE topics SET headline = ?2, heat_index = ?3, updated_at_ms = ?4 WHERE id = ?1",
        params![id, headline, heat_index, now_ms],
    )?;
    Ok(changed > 0)
}

/// Link a source to a topic (idempotent).
pub fn link_topic_source(
    conn: &Connection,
    topic_id: &str,
    source_id: &str,
    added_at_ms: i64,
) -> Result<(), DbError> {
    conn.execute(
        "INSERT OR IGNORE INTO topic_sources (topic_id, source_id, added_at_ms) VALUES (?1, ?2, ?3)",
        params![topic_id, source_id, added_at_ms],
    )?;
    Ok(())
}

fn map_topic_row(row: &rusqlite::Row<'_>) -> Result<TopicRecord, rusqlite::Error> {
    Ok(TopicRecord {
        id: row.get(0)?,
        headline: row.get(1)?,
        neutral_summary: row.get(2)?,
        category: row.get(3)?,
        heat_index: row.get(4)?,
        is_ai_related: row.get::<_, i64>(5)? != 0,
        updated_at_ms: row.get(6)?,
    })
}

const TOPIC_COLUMNS: &str =
    "id, headline, neutral_summary, category, heat_index, is_ai_related, updated_at_ms";

/// Fetch a topic by id.
pub fn get_topic(conn: &Connection, id: &str) -> Result<Option<TopicRecord>, DbError> {
    let sql = format!("SELECT {TOPIC_COLUMNS} FROM topics WHERE id = ?1");
    let row = conn.query_row(&sql, [id], map_topic_row).optional()?;
    Ok(row)
}

/// List topics ordered by heat (hottest first), optionally filtered by category.
pub fn list_topics(
    conn: &Connection,
    category: Option<&str>,
    limit: usize,
) -> Result<Vec<TopicRecord>, DbError> {
    let limit = i64::try_from(limit).unwrap_or(i64::MAX);
    let mut out = Vec::new();
    if let Some(category) = category {
        let sql = format!(
            "SELECT {TOPIC_COLUMNS} FROM topics WHERE category = ?1 ORDER BY heat_index DESC, id ASC LIMIT ?2"
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params![category, limit], map_topic_row)?;
        for row in rows {
            out.push(row?);
        }
    } else {
        let sql = format!(
            "SELECT {TOPIC_COLUMNS} FROM topics ORDER BY heat_index DESC, id ASC LIMIT ?1"
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map([limit], map_topic_row)?;
        for row in rows {
            out.push(row?);
        }
    }
    Ok(out)
}

/// Number of sources attached to a topic.
pub fn count_topic_sources(conn: &Connection, topic_id: &str) -> Result<i64, DbError> {
    let count = conn.query_row(
        "SELECT count(*) FROM topic_sources WHERE topic_id = ?1",
        [topic_id],
        |row| row.get(0),
    )?;
    Ok(count)
}

/// Insert or update a topic row cleanly.
#[allow(clippy::too_many_arguments)]
pub fn upsert_topic(
    conn: &Connection,
    id: &str,
    headline: &str,
    neutral_summary: &str,
    category: &str,
    heat_index: f64,
    is_ai_related: bool,
    now_ms: i64,
) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO topics (
            id, headline, neutral_summary, category, heat_index, is_ai_related, created_at_ms, updated_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
        ON CONFLICT(id) DO UPDATE SET
            headline = excluded.headline,
            neutral_summary = excluded.neutral_summary,
            category = excluded.category,
            heat_index = excluded.heat_index,
            is_ai_related = excluded.is_ai_related,
            updated_at_ms = excluded.updated_at_ms",
        params![
            id,
            headline,
            neutral_summary,
            category,
            heat_index,
            i64::from(is_ai_related),
            now_ms,
        ],
    )?;
    Ok(())
}

/// List topics ordered by heat, with `"all"` returning all topics and `"ai"`
/// matching both `category = 'ai'` and `is_ai_related = 1`.
pub fn list_topics_for_view(
    conn: &Connection,
    category: Option<&str>,
    limit: usize,
) -> Result<Vec<TopicRecord>, DbError> {
    let limit = i64::try_from(limit).unwrap_or(i64::MAX);
    let mut out = Vec::new();
    match category.map(str::trim).filter(|c| !c.is_empty() && *c != "all") {
        None => {
            let sql = format!(
                "SELECT {TOPIC_COLUMNS} FROM topics ORDER BY heat_index DESC, updated_at_ms DESC, id ASC LIMIT ?1"
            );
            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map([limit], map_topic_row)?;
            for row in rows {
                out.push(row?);
            }
        }
        Some("ai") => {
            let sql = format!(
                "SELECT {TOPIC_COLUMNS} FROM topics WHERE category = 'ai' OR is_ai_related = 1 ORDER BY heat_index DESC, updated_at_ms DESC, id ASC LIMIT ?1"
            );
            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map([limit], map_topic_row)?;
            for row in rows {
                out.push(row?);
            }
        }
        Some(cat) => {
            let sql = format!(
                "SELECT {TOPIC_COLUMNS} FROM topics WHERE category = ?1 ORDER BY heat_index DESC, updated_at_ms DESC, id ASC LIMIT ?2"
            );
            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(params![cat, limit], map_topic_row)?;
            for row in rows {
                out.push(row?);
            }
        }
    }
    Ok(out)
}

/// Return source IDs linked to a topic (ordered by addition time).
pub fn list_topic_source_ids(conn: &Connection, topic_id: &str) -> Result<Vec<String>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT source_id FROM topic_sources WHERE topic_id = ?1 ORDER BY added_at_ms ASC, source_id ASC",
    )?;
    let rows = stmt.query_map([topic_id], |row| row.get::<_, String>(0))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// Paginated topic listing ordered by heat (with `"all"` and `"ai"` semantics).
pub fn list_topics_paged(
    conn: &Connection,
    category: Option<&str>,
    offset: usize,
    limit: usize,
) -> Result<Vec<TopicRecord>, DbError> {
    let limit = i64::try_from(limit).unwrap_or(i64::MAX);
    let offset = i64::try_from(offset).unwrap_or(0);
    let mut out = Vec::new();
    match category.map(str::trim).filter(|c| !c.is_empty() && *c != "all") {
        None => {
            let sql = format!(
                "SELECT {TOPIC_COLUMNS} FROM topics ORDER BY heat_index DESC, updated_at_ms DESC, id ASC LIMIT ?1 OFFSET ?2"
            );
            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(params![limit, offset], map_topic_row)?;
            for row in rows {
                out.push(row?);
            }
        }
        Some("ai") => {
            let sql = format!(
                "SELECT {TOPIC_COLUMNS} FROM topics WHERE category = 'ai' OR is_ai_related = 1 ORDER BY heat_index DESC, updated_at_ms DESC, id ASC LIMIT ?1 OFFSET ?2"
            );
            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(params![limit, offset], map_topic_row)?;
            for row in rows {
                out.push(row?);
            }
        }
        Some(cat) => {
            let sql = format!(
                "SELECT {TOPIC_COLUMNS} FROM topics WHERE category = ?1 ORDER BY heat_index DESC, updated_at_ms DESC, id ASC LIMIT ?2 OFFSET ?3"
            );
            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(params![cat, limit, offset], map_topic_row)?;
            for row in rows {
                out.push(row?);
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use gn_domain::TrustedTimestamp;

    use super::*;
    use crate::conn::GlassNewsDb;
    use crate::repo::sources::{insert_source, NewSource};

    fn seed_source(db: &GlassNewsDb, id: &str) {
        let src = NewSource::new(
            id,
            format!("https://example.com/{id}"),
            "cls",
            "cn",
            "Title",
            TrustedTimestamp::SourcePublished(1_764_000_000_000),
            1_765_000_000_000,
            format!("hash-{id}"),
            "{}",
        );
        insert_source(db.conn(), &src).unwrap();
    }

    #[test]
    fn inserts_lists_and_links_topics() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("db.sqlite")).unwrap();
        seed_source(&db, "s1");
        seed_source(&db, "s2");
        insert_topic(db.conn(), "t1", "AI 芯片新进展", "ai", 91.5, 1_000).unwrap();
        insert_topic(db.conn(), "t2", "体育头条", "sports", 70.0, 1_001).unwrap();
        link_topic_source(db.conn(), "t1", "s1", 1_000).unwrap();
        link_topic_source(db.conn(), "t1", "s1", 1_001).unwrap();
        link_topic_source(db.conn(), "t1", "s2", 1_002).unwrap();
        assert_eq!(count_topic_sources(db.conn(), "t1").unwrap(), 2);

        let t1 = get_topic(db.conn(), "t1").unwrap().unwrap();
        assert_eq!(t1.headline, "AI 芯片新进展");
        assert_eq!(t1.category, "ai");
        assert_eq!(list_topics(db.conn(), None, 10).unwrap().len(), 2);
        assert_eq!(list_topics(db.conn(), Some("ai"), 10).unwrap().len(), 1);
        // Newest/hottest first.
        assert_eq!(list_topics(db.conn(), None, 10).unwrap()[0].id, "t1");
        assert!(update_topic_headline(db.conn(), "t2", "新标题", 88.0, 2_000).unwrap());
        assert_eq!(get_topic(db.conn(), "t2").unwrap().unwrap().headline, "新标题");
        assert!(!update_topic_headline(db.conn(), "missing", "x", 1.0, 2_000).unwrap());
    }

    #[test]
    fn topic_source_foreign_keys_cascade() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("db.sqlite")).unwrap();
        seed_source(&db, "s1");
        insert_topic(db.conn(), "t1", "h", "hot", 1.0, 1).unwrap();
        link_topic_source(db.conn(), "t1", "s1", 1).unwrap();
        // Linking a nonexistent source must fail due to foreign keys.
        assert!(link_topic_source(db.conn(), "t1", "missing", 1).is_err());
        db.conn().execute("DELETE FROM topics WHERE id = 't1'", []).unwrap();
        assert_eq!(count_topic_sources(db.conn(), "t1").unwrap(), 0);
    }
}
