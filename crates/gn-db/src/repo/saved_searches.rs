use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::error::DbError;

/// Saved search row (`saved_searches`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SavedSearchRow {
    pub id: String,
    pub name: String,
    pub query: String,
    pub scope: String,
    pub filters_json: String,
    pub pinned: bool,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

fn map_row(row: &rusqlite::Row<'_>) -> Result<SavedSearchRow, rusqlite::Error> {
    let pinned_i: i64 = row.get(5)?;
    Ok(SavedSearchRow {
        id: row.get(0)?,
        name: row.get(1)?,
        query: row.get(2)?,
        scope: row.get(3)?,
        filters_json: row.get(4)?,
        pinned: pinned_i != 0,
        created_at_ms: row.get(6)?,
        updated_at_ms: row.get(7)?,
    })
}

/// List saved searches (pinned first, then newest updated).
pub fn list_saved_searches(conn: &Connection) -> Result<Vec<SavedSearchRow>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT id, name, query, scope, filters_json, pinned, created_at_ms, updated_at_ms
         FROM saved_searches ORDER BY pinned DESC, updated_at_ms DESC",
    )?;
    let rows = stmt.query_map([], map_row)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// Create or update a saved search.
#[allow(clippy::too_many_arguments)]
pub fn save_saved_search(
    conn: &Connection,
    id: Option<&str>,
    name: &str,
    query: &str,
    scope: Option<&str>,
    filters_json: Option<&str>,
    pinned: bool,
    now_ms: i64,
) -> Result<SavedSearchRow, DbError> {
    let clean_name: String = name.trim().chars().take(120).collect();
    let clean_query: String = query.trim().chars().take(500).collect();
    if clean_name.is_empty() || clean_query.is_empty() {
        return Err(DbError::Unavailable(
            "saved search name and query cannot be empty".to_string(),
        ));
    }
    let scope_val = scope
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("all")
        .to_string();
    let filters_val = filters_json
        .map(str::trim)
        .filter(|s| !s.is_empty() && serde_json::from_str::<serde_json::Value>(s).is_ok())
        .unwrap_or("{}")
        .to_string();
    let final_id = id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| format!("ss_{}", &Uuid::new_v4().simple().to_string()[..12]));

    let existing_created: Option<i64> = conn
        .query_row(
            "SELECT created_at_ms FROM saved_searches WHERE id = ?1",
            [&final_id],
            |row| row.get(0),
        )
        .optional()?;
    let created_at_ms = existing_created.unwrap_or(now_ms);
    let pinned_i: i64 = if pinned { 1 } else { 0 };
    conn.execute(
        "INSERT INTO saved_searches (
            id, name, query, scope, filters_json, pinned, created_at_ms, updated_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
        ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            query = excluded.query,
            scope = excluded.scope,
            filters_json = excluded.filters_json,
            pinned = excluded.pinned,
            updated_at_ms = excluded.updated_at_ms",
        params![
            final_id,
            clean_name,
            clean_query,
            scope_val,
            filters_val,
            pinned_i,
            created_at_ms,
            now_ms,
        ],
    )?;
    Ok(SavedSearchRow {
        id: final_id,
        name: clean_name,
        query: clean_query,
        scope: scope_val,
        filters_json: filters_val,
        pinned,
        created_at_ms,
        updated_at_ms: now_ms,
    })
}

/// Toggle pin status of a saved search.
pub fn set_saved_search_pinned(
    conn: &Connection,
    id: &str,
    pinned: bool,
    now_ms: i64,
) -> Result<bool, DbError> {
    let changed = conn.execute(
        "UPDATE saved_searches SET pinned = ?1, updated_at_ms = ?2 WHERE id = ?3",
        params![if pinned { 1_i64 } else { 0_i64 }, now_ms, id],
    )?;
    Ok(changed > 0)
}

/// Remove a saved search by id.
pub fn delete_saved_search(conn: &Connection, id: &str) -> Result<bool, DbError> {
    let changed = conn.execute("DELETE FROM saved_searches WHERE id = ?1", [id])?;
    Ok(changed > 0)
}
