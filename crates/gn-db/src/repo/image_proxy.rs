use gn_domain::is_valid_proxy_token;
use rusqlite::{params, Connection, OptionalExtension};

use crate::error::DbError;

/// Mapping between an opaque `gnimg` proxy token (SHA-256 hex) and a public
/// image URL. Stores no credentials or cookies.
#[derive(Debug, Clone, PartialEq)]
pub struct ImageProxyMapping {
    pub token: String,
    pub url: String,
    pub mime: Option<String>,
    pub byte_size: Option<i64>,
    pub created_at_ms: i64,
    pub last_access_ms: i64,
}

/// Insert or update a token → public URL mapping.
pub fn put_image_proxy_mapping(
    conn: &Connection,
    mapping: &ImageProxyMapping,
) -> Result<(), DbError> {
    if !is_valid_proxy_token(&mapping.token) {
        return Err(DbError::InvalidData(
            "image proxy token must be 64 lowercase hex characters".to_string(),
        ));
    }
    conn.execute(
        "INSERT INTO image_proxy_map (token, url, mime, byte_size, created_at_ms, last_access_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(token) DO UPDATE SET
            url = excluded.url,
            mime = excluded.mime,
            byte_size = excluded.byte_size,
            last_access_ms = excluded.last_access_ms",
        params![
            mapping.token,
            mapping.url,
            mapping.mime,
            mapping.byte_size,
            mapping.created_at_ms,
            mapping.last_access_ms,
        ],
    )?;
    Ok(())
}

fn map_row(row: &rusqlite::Row<'_>) -> Result<ImageProxyMapping, rusqlite::Error> {
    Ok(ImageProxyMapping {
        token: row.get(0)?,
        url: row.get(1)?,
        mime: row.get(2)?,
        byte_size: row.get(3)?,
        created_at_ms: row.get(4)?,
        last_access_ms: row.get(5)?,
    })
}

/// Look up a mapping by token.
pub fn get_image_proxy_mapping(
    conn: &Connection,
    token: &str,
) -> Result<Option<ImageProxyMapping>, DbError> {
    let row = conn
        .query_row(
            "SELECT token, url, mime, byte_size, created_at_ms, last_access_ms
             FROM image_proxy_map WHERE token = ?1",
            [token],
            map_row,
        )
        .optional()?;
    Ok(row)
}

/// Update `last_access_ms`; returns whether the token existed.
pub fn touch_image_proxy_mapping(
    conn: &Connection,
    token: &str,
    now_ms: i64,
) -> Result<bool, DbError> {
    let changed = conn.execute(
        "UPDATE image_proxy_map SET last_access_ms = ?2 WHERE token = ?1",
        params![token, now_ms],
    )?;
    Ok(changed > 0)
}

/// Delete mappings not accessed since `before_ms`.
pub fn purge_image_proxy_mappings(
    conn: &Connection,
    before_ms: i64,
) -> Result<usize, DbError> {
    let deleted = conn.execute(
        "DELETE FROM image_proxy_map WHERE last_access_ms < ?1",
        [before_ms],
    )?;
    Ok(deleted)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use crate::conn::GlassNewsDb;

    #[test]
    fn stores_looks_up_and_purges_image_mappings() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("db.sqlite")).unwrap();
        let token = "a".repeat(64);
        let mapping = ImageProxyMapping {
            token: token.clone(),
            url: "https://img.example.com/a.png".to_string(),
            mime: Some("image/png".to_string()),
            byte_size: Some(1234),
            created_at_ms: 10,
            last_access_ms: 10,
        };
        put_image_proxy_mapping(db.conn(), &mapping).unwrap();
        assert_eq!(
            get_image_proxy_mapping(db.conn(), &token).unwrap().unwrap(),
            mapping
        );
        assert!(touch_image_proxy_mapping(db.conn(), &token, 50).unwrap());
        assert_eq!(
            purge_image_proxy_mappings(db.conn(), 40).unwrap(),
            0
        );
        assert_eq!(
            purge_image_proxy_mappings(db.conn(), 51).unwrap(),
            1
        );
        assert!(get_image_proxy_mapping(db.conn(), &token).unwrap().is_none());

        let mut bad = mapping;
        bad.token = "short".to_string();
        assert_eq!(
            put_image_proxy_mapping(db.conn(), &bad).unwrap_err().code(),
            "DB_INVALID_DATA"
        );
    }
}
