use rusqlite::{params, Connection, OptionalExtension};

use crate::error::DbError;

/// Cached translation row keyed by `(engine, target_lang, text_hash)`.
#[derive(Debug, Clone, PartialEq)]
pub struct TranslationCacheEntry {
    pub engine: String,
    pub target_lang: String,
    pub text_hash: String,
    pub source_lang: Option<String>,
    pub translated_text: String,
    pub created_at_ms: i64,
    pub last_used_at_ms: i64,
}

/// Insert or refresh a translation cache entry.
pub fn put_translation(conn: &Connection, entry: &TranslationCacheEntry) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO translation_cache (
            engine, target_lang, text_hash, source_lang, translated_text, created_at_ms, last_used_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        ON CONFLICT(engine, target_lang, text_hash) DO UPDATE SET
            source_lang = excluded.source_lang,
            translated_text = excluded.translated_text,
            last_used_at_ms = excluded.last_used_at_ms",
        params![
            entry.engine,
            entry.target_lang,
            entry.text_hash,
            entry.source_lang,
            entry.translated_text,
            entry.created_at_ms,
            entry.last_used_at_ms,
        ],
    )?;
    Ok(())
}

fn map_row(row: &rusqlite::Row<'_>) -> Result<TranslationCacheEntry, rusqlite::Error> {
    Ok(TranslationCacheEntry {
        engine: row.get(0)?,
        target_lang: row.get(1)?,
        text_hash: row.get(2)?,
        source_lang: row.get(3)?,
        translated_text: row.get(4)?,
        created_at_ms: row.get(5)?,
        last_used_at_ms: row.get(6)?,
    })
}

/// Look up a cached translation.
pub fn get_translation(
    conn: &Connection,
    engine: &str,
    target_lang: &str,
    text_hash: &str,
) -> Result<Option<TranslationCacheEntry>, DbError> {
    let row = conn
        .query_row(
            "SELECT engine, target_lang, text_hash, source_lang, translated_text, created_at_ms, last_used_at_ms
             FROM translation_cache WHERE engine = ?1 AND target_lang = ?2 AND text_hash = ?3",
            params![engine, target_lang, text_hash],
            map_row,
        )
        .optional()?;
    Ok(row)
}

/// Update `last_used_at_ms`; returns whether the row existed.
pub fn touch_translation(
    conn: &Connection,
    engine: &str,
    target_lang: &str,
    text_hash: &str,
    now_ms: i64,
) -> Result<bool, DbError> {
    let changed = conn.execute(
        "UPDATE translation_cache SET last_used_at_ms = ?4
         WHERE engine = ?1 AND target_lang = ?2 AND text_hash = ?3",
        params![engine, target_lang, text_hash, now_ms],
    )?;
    Ok(changed > 0)
}

/// Evict translation cache rows whose last use is older than `before_ms`.
pub fn delete_translations_older_than(conn: &Connection, before_ms: i64) -> Result<usize, DbError> {
    let deleted = conn.execute(
        "DELETE FROM translation_cache WHERE last_used_at_ms < ?1",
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
    fn caches_translations_per_engine_language_and_hash() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("db.sqlite")).unwrap();
        let entry = TranslationCacheEntry {
            engine: "google-free".to_string(),
            target_lang: "zh".to_string(),
            text_hash: "hash1".to_string(),
            source_lang: Some("en".to_string()),
            translated_text: "你好世界".to_string(),
            created_at_ms: 100,
            last_used_at_ms: 100,
        };
        put_translation(db.conn(), &entry).unwrap();
        assert_eq!(
            get_translation(db.conn(), "google-free", "zh", "hash1")
                .unwrap()
                .unwrap(),
            entry
        );
        assert!(get_translation(db.conn(), "google-free", "ja", "hash1")
            .unwrap()
            .is_none());
        assert!(touch_translation(db.conn(), "google-free", "zh", "hash1", 500).unwrap());
        assert_eq!(
            get_translation(db.conn(), "google-free", "zh", "hash1")
                .unwrap()
                .unwrap()
                .last_used_at_ms,
            500
        );
        assert_eq!(delete_translations_older_than(db.conn(), 400).unwrap(), 0);
        assert_eq!(delete_translations_older_than(db.conn(), 501).unwrap(), 1);

        // Unsupported target language is rejected by the CHECK constraint.
        let mut bad = entry;
        bad.target_lang = "fr".to_string();
        assert_eq!(
            put_translation(db.conn(), &bad).unwrap_err().code(),
            "DB_CONSTRAINT_VIOLATION"
        );
    }
}
