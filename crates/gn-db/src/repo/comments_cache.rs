use rusqlite::{params, Connection, OptionalExtension};

use crate::error::DbError;

/// Default TTL for cached external public comments (10 minutes).
pub const DEFAULT_COMMENT_CACHE_TTL_MS: i64 = 10 * 60 * 1000;

/// Cached comment bundle (`external_comment_cache`).
///
/// Strictly local transient cache: **never** exported in Backup v4.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CommentCacheRow {
    pub cache_key: String,
    pub scope_kind: String,
    pub target_id: String,
    pub payload_json: String,
    pub comment_count: i64,
    pub fetched_at_ms: i64,
    pub expires_at_ms: i64,
}

/// Fetch a non-expired cached comment payload.
pub fn get_comment_cache(
    conn: &Connection,
    cache_key: &str,
    now_ms: i64,
) -> Result<Option<CommentCacheRow>, DbError> {
    let row = conn
        .query_row(
            "SELECT cache_key, scope_kind, target_id, payload_json, comment_count, fetched_at_ms, expires_at_ms
             FROM external_comment_cache WHERE cache_key = ?1",
            [cache_key],
            |row| {
                Ok(CommentCacheRow {
                    cache_key: row.get(0)?,
                    scope_kind: row.get(1)?,
                    target_id: row.get(2)?,
                    payload_json: row.get(3)?,
                    comment_count: row.get(4)?,
                    fetched_at_ms: row.get(5)?,
                    expires_at_ms: row.get(6)?,
                })
            },
        )
        .optional()?;
    Ok(row.filter(|r| r.expires_at_ms > now_ms))
}

/// Store or refresh a cached external comment payload with explicit TTL.
pub fn put_comment_cache(conn: &Connection, entry: &CommentCacheRow) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO external_comment_cache (
            cache_key, scope_kind, target_id, payload_json, comment_count, fetched_at_ms, expires_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        ON CONFLICT(cache_key) DO UPDATE SET
            scope_kind = excluded.scope_kind,
            target_id = excluded.target_id,
            payload_json = excluded.payload_json,
            comment_count = excluded.comment_count,
            fetched_at_ms = excluded.fetched_at_ms,
            expires_at_ms = excluded.expires_at_ms",
        params![
            entry.cache_key,
            entry.scope_kind,
            entry.target_id,
            entry.payload_json,
            entry.comment_count,
            entry.fetched_at_ms,
            entry.expires_at_ms,
        ],
    )?;
    Ok(())
}

/// Remove expired rows from `external_comment_cache`.
pub fn prune_expired_comments(conn: &Connection, now_ms: i64) -> Result<usize, DbError> {
    let deleted = conn.execute(
        "DELETE FROM external_comment_cache WHERE expires_at_ms <= ?1",
        [now_ms],
    )?;
    Ok(deleted)
}

/// Return `(total_rows, expired_rows)` for diagnostics.
pub fn comment_cache_stats(conn: &Connection, now_ms: i64) -> Result<(i64, i64), DbError> {
    let total: i64 =
        conn.query_row("SELECT count(*) FROM external_comment_cache", [], |r| r.get(0))?;
    let expired: i64 = conn.query_row(
        "SELECT count(*) FROM external_comment_cache WHERE expires_at_ms <= ?1",
        [now_ms],
        |r| r.get(0),
    )?;
    Ok((total, expired))
}
