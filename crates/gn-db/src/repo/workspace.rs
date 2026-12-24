use rusqlite::{params, Connection, OptionalExtension};

use crate::error::DbError;

/// Save the single workspace-state row (`id = 1`).
pub fn save_workspace_state(
    conn: &Connection,
    payload_json: &str,
    updated_at_ms: i64,
) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO workspace_state (id, payload_json, updated_at_ms) VALUES (1, ?1, ?2)
         ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, updated_at_ms = excluded.updated_at_ms",
        params![payload_json, updated_at_ms],
    )?;
    Ok(())
}

/// Load the workspace-state row as `(payload_json, updated_at_ms)`.
pub fn load_workspace_state(conn: &Connection) -> Result<Option<(String, i64)>, DbError> {
    let row = conn
        .query_row(
            "SELECT payload_json, updated_at_ms FROM workspace_state WHERE id = 1",
            [],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)),
        )
        .optional()?;
    Ok(row)
}

/// Delete the workspace-state row (`id = 1`); returns whether it existed.
pub fn delete_workspace_state(conn: &Connection) -> Result<bool, DbError> {
    let changed = conn.execute("DELETE FROM workspace_state WHERE id = 1", [])?;
    Ok(changed > 0)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use crate::conn::GlassNewsDb;

    #[test]
    fn saves_and_loads_workspace_state() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("db.sqlite")).unwrap();
        assert_eq!(load_workspace_state(db.conn()).unwrap(), None);
        save_workspace_state(db.conn(), "{\"theme\":\"studio-white\"}", 10).unwrap();
        assert_eq!(
            load_workspace_state(db.conn()).unwrap(),
            Some(("{\"theme\":\"studio-white\"}".to_string(), 10))
        );
        save_workspace_state(db.conn(), "{\"theme\":\"charcoal-ink\"}", 20).unwrap();
        assert_eq!(
            load_workspace_state(db.conn()).unwrap(),
            Some(("{\"theme\":\"charcoal-ink\"}".to_string(), 20))
        );
        // Invalid JSON is rejected by the CHECK constraint.
        assert_eq!(
            save_workspace_state(db.conn(), "not-json", 30)
                .unwrap_err()
                .code(),
            "DB_CONSTRAINT_VIOLATION"
        );
    }
}
