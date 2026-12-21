use gn_domain::TimeTrust;
use rusqlite::{params, Connection, OptionalExtension};

use crate::error::DbError;

/// Article cache row.
#[derive(Debug, Clone, PartialEq)]
pub struct ArticleCacheEntry {
    pub url_hash: String,
    pub url: String,
    pub title: String,
    pub byline: Option<String>,
    pub site_name: Option<String>,
    pub time_trust: TimeTrust,
    pub published_at_ms: Option<i64>,
    pub blocks_json: String,
    pub plain_text: String,
    pub excerpt: Option<String>,
    pub status: String,
    pub error_message: Option<String>,
    pub content_source: Option<String>,
    pub fetched_at_ms: i64,
}

const CACHE_COLUMNS: &str = "url_hash, url, title, byline, site_name, time_trust, published_at_ms, \
     blocks_json, plain_text, excerpt, status, error_message, content_source, fetched_at_ms";

fn map_cache_row(row: &rusqlite::Row<'_>) -> Result<ArticleCacheEntry, rusqlite::Error> {
    let trust_raw: String = row.get(5)?;
    let time_trust = TimeTrust::from_sql(&trust_raw).ok_or_else(|| {
        rusqlite::Error::FromSqlConversionFailure(
            5,
            rusqlite::types::Type::Text,
            Box::new(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                format!("invalid time_trust value: {trust_raw}"),
            )),
        )
    })?;
    Ok(ArticleCacheEntry {
        url_hash: row.get(0)?,
        url: row.get(1)?,
        title: row.get(2)?,
        byline: row.get(3)?,
        site_name: row.get(4)?,
        time_trust,
        published_at_ms: row.get(6)?,
        blocks_json: row.get(7)?,
        plain_text: row.get(8)?,
        excerpt: row.get(9)?,
        status: row.get(10)?,
        error_message: row.get(11)?,
        content_source: row.get(12)?,
        fetched_at_ms: row.get(13)?,
    })
}

/// Insert or update an article cache row keyed by `url_hash`.
pub fn put_article_cache(conn: &Connection, entry: &ArticleCacheEntry) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO article_cache (
            url_hash, url, title, byline, site_name, time_trust, published_at_ms,
            blocks_json, plain_text, excerpt, status, error_message, content_source, fetched_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
        ON CONFLICT(url_hash) DO UPDATE SET
            url = excluded.url,
            title = excluded.title,
            byline = excluded.byline,
            site_name = excluded.site_name,
            time_trust = excluded.time_trust,
            published_at_ms = excluded.published_at_ms,
            blocks_json = excluded.blocks_json,
            plain_text = excluded.plain_text,
            excerpt = excluded.excerpt,
            status = excluded.status,
            error_message = excluded.error_message,
            content_source = excluded.content_source,
            fetched_at_ms = excluded.fetched_at_ms",
        params![
            entry.url_hash,
            entry.url,
            entry.title,
            entry.byline,
            entry.site_name,
            entry.time_trust.as_str(),
            entry.published_at_ms,
            entry.blocks_json,
            entry.plain_text,
            entry.excerpt,
            entry.status,
            entry.error_message,
            entry.content_source,
            entry.fetched_at_ms,
        ],
    )?;
    Ok(())
}

/// Fetch a cached article by `url_hash`.
pub fn get_article_cache(
    conn: &Connection,
    url_hash: &str,
) -> Result<Option<ArticleCacheEntry>, DbError> {
    let sql = format!("SELECT {CACHE_COLUMNS} FROM article_cache WHERE url_hash = ?1");
    let row = conn.query_row(&sql, [url_hash], map_cache_row).optional()?;
    Ok(row)
}

/// Fetch a cached article by canonical URL.
pub fn get_article_cache_by_url(
    conn: &Connection,
    url: &str,
) -> Result<Option<ArticleCacheEntry>, DbError> {
    let sql = format!("SELECT {CACHE_COLUMNS} FROM article_cache WHERE url = ?1");
    let row = conn.query_row(&sql, [url], map_cache_row).optional()?;
    Ok(row)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use crate::conn::GlassNewsDb;

    fn entry(hash: &str, time_trust: TimeTrust, published_at_ms: Option<i64>) -> ArticleCacheEntry {
        ArticleCacheEntry {
            url_hash: hash.to_string(),
            url: format!("https://example.com/{hash}"),
            title: "标题".to_string(),
            byline: Some("记者".to_string()),
            site_name: Some("示例".to_string()),
            time_trust,
            published_at_ms,
            blocks_json: "[{\"type\":\"paragraph\",\"text\":\"正文\"}]".to_string(),
            plain_text: "正文".to_string(),
            excerpt: Some("摘要".to_string()),
            status: "ok".to_string(),
            error_message: None,
            content_source: Some("extractor".to_string()),
            fetched_at_ms: 1_765_000_000_000,
        }
    }

    #[test]
    fn puts_updates_and_reads_article_cache() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("db.sqlite")).unwrap();
        let e = entry("h1", TimeTrust::SourcePublished, Some(1_764_000_000_000));
        put_article_cache(db.conn(), &e).unwrap();
        let loaded = get_article_cache(db.conn(), "h1").unwrap().unwrap();
        assert_eq!(loaded, e);
        assert_eq!(
            get_article_cache_by_url(db.conn(), &e.url).unwrap().unwrap().url_hash,
            "h1"
        );

        let mut updated = e.clone();
        updated.title = "更新标题".to_string();
        updated.plain_text = "更新正文".to_string();
        put_article_cache(db.conn(), &updated).unwrap();
        assert_eq!(
            get_article_cache(db.conn(), "h1").unwrap().unwrap().title,
            "更新标题"
        );
    }

    #[test]
    fn rejects_invalid_json_blocks_and_unpaired_time_trust() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("db.sqlite")).unwrap();

        let mut bad_json = entry("h2", TimeTrust::Unknown, None);
        bad_json.blocks_json = "<script>alert(1)</script>".to_string();
        assert_eq!(
            put_article_cache(db.conn(), &bad_json).unwrap_err().code(),
            "DB_CONSTRAINT_VIOLATION"
        );

        let mut bad_time = entry("h3", TimeTrust::ObservedOnly, Some(123));
        bad_time.published_at_ms = Some(123);
        assert_eq!(
            put_article_cache(db.conn(), &bad_time).unwrap_err().code(),
            "DB_CONSTRAINT_VIOLATION"
        );

        let mut bad_status = entry("h4", TimeTrust::Unknown, None);
        bad_status.status = "not-a-status".to_string();
        assert_eq!(
            put_article_cache(db.conn(), &bad_status).unwrap_err().code(),
            "DB_CONSTRAINT_VIOLATION"
        );
    }
}
