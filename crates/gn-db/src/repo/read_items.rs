use rusqlite::{params, Connection, OptionalExtension};

use crate::error::DbError;

/// Mark an item as read (idempotent upsert).
pub fn mark_read(
    conn: &Connection,
    item_key: &str,
    kind: &str,
    read_at_ms: i64,
) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO read_items (item_key, kind, read_at_ms) VALUES (?1, ?2, ?3)
         ON CONFLICT(item_key) DO UPDATE SET kind = excluded.kind, read_at_ms = excluded.read_at_ms",
        params![item_key, kind, read_at_ms],
    )?;
    Ok(())
}

/// Whether an item key is marked read.
pub fn is_read(conn: &Connection, item_key: &str) -> Result<bool, DbError> {
    let exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM read_items WHERE item_key = ?1",
            [item_key],
            |row| row.get(0),
        )
        .optional()?;
    Ok(exists.is_some())
}

/// List read item keys, optionally filtered by kind.
pub fn get_read_ids(conn: &Connection, kind: Option<&str>) -> Result<Vec<String>, DbError> {
    let mut out = Vec::new();
    if let Some(kind) = kind {
        let mut stmt = conn.prepare(
            "SELECT item_key FROM read_items WHERE kind = ?1 ORDER BY read_at_ms DESC, item_key ASC",
        )?;
        let rows = stmt.query_map([kind], |row| row.get::<_, String>(0))?;
        for row in rows {
            out.push(row?);
        }
    } else {
        let mut stmt =
            conn.prepare("SELECT item_key FROM read_items ORDER BY read_at_ms DESC, item_key ASC")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        for row in rows {
            out.push(row?);
        }
    }
    Ok(out)
}

/// Remove a read marker; returns whether it existed.
pub fn unmark_read(conn: &Connection, item_key: &str) -> Result<bool, DbError> {
    let changed = conn.execute("DELETE FROM read_items WHERE item_key = ?1", [item_key])?;
    Ok(changed > 0)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use crate::conn::GlassNewsDb;

    #[test]
    fn marks_lists_and_unmarks_read_items() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("db.sqlite")).unwrap();
        assert!(!is_read(db.conn(), "src:1").unwrap());
        mark_read(db.conn(), "src:1", "source", 100).unwrap();
        mark_read(db.conn(), "topic:2", "topic", 200).unwrap();
        mark_read(db.conn(), "src:1", "source", 300).unwrap();
        assert!(is_read(db.conn(), "src:1").unwrap());
        assert_eq!(get_read_ids(db.conn(), None).unwrap(), vec!["src:1", "topic:2"]);
        assert_eq!(get_read_ids(db.conn(), Some("source")).unwrap(), vec!["src:1"]);
        assert!(unmark_read(db.conn(), "src:1").unwrap());
        assert!(!unmark_read(db.conn(), "src:1").unwrap());
        assert!(!is_read(db.conn(), "src:1").unwrap());
        // Invalid kind is rejected by the CHECK constraint.
        assert_eq!(
            mark_read(db.conn(), "x:1", "bogus", 1).unwrap_err().code(),
            "DB_CONSTRAINT_VIOLATION"
        );
    }
}
