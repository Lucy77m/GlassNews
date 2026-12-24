use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection};

use crate::error::DbError;

/// Default offline media quota (200 MiB).
pub const DEFAULT_OFFLINE_MEDIA_LIMIT_MB: u64 = 200;

/// Offline media storage statistics.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OfflineMediaStatsRow {
    pub file_count: u64,
    pub total_bytes: u64,
    pub limit_mb: u64,
    pub pinned_article_count: u64,
}

/// Resolve the offline media directory under `<data_dir>/offline-media`.
#[must_use]
pub fn offline_media_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("offline-media")
}

/// Pin a cached article so retention cleanup protects it.
pub fn pin_cached_article(
    conn: &Connection,
    url: &str,
    offline_media_json: Option<&str>,
) -> Result<bool, DbError> {
    let media_json = offline_media_json.filter(|s| serde_json::from_str::<serde_json::Value>(s).is_ok());
    let changed = conn.execute(
        "UPDATE article_cache
         SET offline_pinned = 1,
             pin_owner = COALESCE(pin_owner, 'user'),
             offline_media_json = COALESCE(?1, offline_media_json)
         WHERE url = ?2",
        params![media_json, url.trim()],
    )?;
    Ok(changed > 0)
}

/// Unpin a cached article.
pub fn unpin_cached_article(conn: &Connection, url: &str) -> Result<bool, DbError> {
    let changed = conn.execute(
        "UPDATE article_cache SET offline_pinned = 0, pin_owner = NULL WHERE url = ?1",
        [url.trim()],
    )?;
    Ok(changed > 0)
}

/// Count offline-pinned articles in `article_cache`.
pub fn count_pinned_articles(conn: &Connection) -> Result<u64, DbError> {
    let count: i64 = conn.query_row(
        "SELECT count(*) FROM article_cache WHERE offline_pinned = 1",
        [],
        |r| r.get(0),
    )?;
    Ok(u64::try_from(count.max(0)).unwrap_or(0))
}

/// Inspect offline media directory stats + pinned article count.
pub fn get_offline_media_stats(
    conn: &Connection,
    data_dir: &Path,
) -> Result<OfflineMediaStatsRow, DbError> {
    let dir = offline_media_dir(data_dir);
    let mut file_count = 0_u64;
    let mut total_bytes = 0_u64;
    if dir.is_dir() {
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                if let Ok(meta) = entry.metadata() {
                    if meta.is_file() {
                        file_count += 1;
                        total_bytes = total_bytes.saturating_add(meta.len());
                    }
                }
            }
        }
    }
    let pinned_article_count = count_pinned_articles(conn)?;
    Ok(OfflineMediaStatsRow {
        file_count,
        total_bytes,
        limit_mb: DEFAULT_OFFLINE_MEDIA_LIMIT_MB,
        pinned_article_count,
    })
}

/// Clear cached offline media files on disk and reset `offline_media_json`.
pub fn clear_offline_media(
    conn: &Connection,
    data_dir: &Path,
) -> Result<(u64, u64, OfflineMediaStatsRow), DbError> {
    let dir = offline_media_dir(data_dir);
    let mut deleted_files = 0_u64;
    let mut freed_bytes = 0_u64;
    if dir.is_dir() {
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if let Ok(meta) = entry.metadata() {
                    if meta.is_file() && fs::remove_file(&path).is_ok() {
                        deleted_files += 1;
                        freed_bytes = freed_bytes.saturating_add(meta.len());
                    }
                }
            }
        }
    }
    conn.execute(
        "UPDATE article_cache SET offline_pinned = 0, offline_media_json = NULL WHERE offline_pinned = 1 OR offline_media_json IS NOT NULL",
        [],
    )?;
    let stats = get_offline_media_stats(conn, data_dir)?;
    Ok((deleted_files, freed_bytes, stats))
}
