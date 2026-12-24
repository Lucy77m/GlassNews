use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::DbError;

/// Custom or imported RSS/Atom feed subscription (`feeds`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedRow {
    pub id: String,
    pub url: String,
    pub title: String,
    pub site_url: Option<String>,
    pub enabled: bool,
    pub region: String,
    pub category: String,
    pub source_label: Option<String>,
    pub last_synced_at_ms: Option<i64>,
    pub last_success_at_ms: Option<i64>,
    pub last_error: Option<String>,
    pub consecutive_failures: i64,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub last_latency_ms: Option<i64>,
    pub avg_latency_ms: Option<i64>,
    pub last_http_status: Option<i64>,
    pub error_kind: Option<String>,
    pub cooldown_until_ms: Option<i64>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

fn row_to_feed(row: &rusqlite::Row<'_>) -> rusqlite::Result<FeedRow> {
    Ok(FeedRow {
        id: row.get(0)?,
        url: row.get(1)?,
        title: row.get(2)?,
        site_url: row.get(3)?,
        enabled: row.get::<_, i64>(4)? != 0,
        region: row.get(5)?,
        category: row.get(6)?,
        source_label: row.get(7)?,
        last_synced_at_ms: row.get(8)?,
        last_success_at_ms: row.get(9)?,
        last_error: row.get(10)?,
        consecutive_failures: row.get(11)?,
        etag: row.get(12)?,
        last_modified: row.get(13)?,
        last_latency_ms: row.get(14)?,
        avg_latency_ms: row.get(15)?,
        last_http_status: row.get(16)?,
        error_kind: row.get(17)?,
        cooldown_until_ms: row.get(18)?,
        created_at_ms: row.get(19)?,
        updated_at_ms: row.get(20)?,
    })
}

pub fn list_feeds(conn: &Connection) -> Result<Vec<FeedRow>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT id, url, title, site_url, enabled, region, category, source_label,
                last_synced_at_ms, last_success_at_ms, last_error, consecutive_failures,
                etag, last_modified, last_latency_ms, avg_latency_ms, last_http_status,
                error_kind, cooldown_until_ms, created_at_ms, updated_at_ms
         FROM feeds ORDER BY updated_at_ms DESC, title ASC",
    )?;
    let rows = stmt.query_map([], row_to_feed)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

#[allow(clippy::too_many_arguments)]
pub fn upsert_feed(
    conn: &Connection,
    url: &str,
    title: &str,
    site_url: Option<&str>,
    region: &str,
    category: &str,
    enabled: bool,
    now_ms: i64,
) -> Result<FeedRow, DbError> {
    let clean_url = url.trim();
    let existing_id: Option<String> = conn
        .query_row("SELECT id FROM feeds WHERE url = ?1", [clean_url], |r| r.get(0))
        .optional()?;
    let id = existing_id.unwrap_or_else(|| format!("feed-{}", Uuid::new_v4()));
    let reg = if region == "global" { "global" } else { "cn" };
    let clean_title = if title.trim().is_empty() {
        clean_url
    } else {
        title.trim()
    };
    conn.execute(
        "INSERT INTO feeds (
            id, url, title, site_url, enabled, region, category, source_label,
            created_at_ms, updated_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?3, ?8, ?8)
         ON CONFLICT(url) DO UPDATE SET
            title = CASE WHEN excluded.title <> '' THEN excluded.title ELSE feeds.title END,
            site_url = COALESCE(excluded.site_url, feeds.site_url),
            enabled = excluded.enabled,
            region = excluded.region,
            category = excluded.category,
            updated_at_ms = excluded.updated_at_ms",
        params![id, clean_url, clean_title, site_url, i64::from(enabled), reg, category, now_ms],
    )?;
    conn.query_row(
        "SELECT id, url, title, site_url, enabled, region, category, source_label,
                last_synced_at_ms, last_success_at_ms, last_error, consecutive_failures,
                etag, last_modified, last_latency_ms, avg_latency_ms, last_http_status,
                error_kind, cooldown_until_ms, created_at_ms, updated_at_ms
         FROM feeds WHERE url = ?1",
        [clean_url],
        row_to_feed,
    )
    .map_err(DbError::from_sqlite)
}

pub fn set_feed_enabled(conn: &Connection, url: &str, enabled: bool, now_ms: i64) -> Result<bool, DbError> {
    let rows = conn.execute(
        "UPDATE feeds SET enabled = ?2, updated_at_ms = ?3 WHERE url = ?1",
        params![url.trim(), i64::from(enabled), now_ms],
    )?;
    Ok(rows > 0)
}

pub fn delete_feed_by_url(conn: &Connection, url: &str) -> Result<bool, DbError> {
    let rows = conn.execute("DELETE FROM feeds WHERE url = ?1", [url.trim()])?;
    Ok(rows > 0)
}

/// Feed folder/group (`feed_groups`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedGroupRow {
    pub id: String,
    pub name: String,
    pub parent_id: Option<String>,
    pub sort_order: i64,
    pub source: String,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedGroupMemberRow {
    pub group_id: String,
    pub feed_id: String,
    pub feed_url: String,
    pub feed_title: String,
    pub created_at_ms: i64,
}

pub fn list_feed_groups(conn: &Connection) -> Result<Vec<FeedGroupRow>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT id, name, parent_id, sort_order, source, created_at_ms, updated_at_ms
         FROM feed_groups ORDER BY sort_order ASC, name ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(FeedGroupRow {
            id: r.get(0)?,
            name: r.get(1)?,
            parent_id: r.get(2)?,
            sort_order: r.get(3)?,
            source: r.get(4)?,
            created_at_ms: r.get(5)?,
            updated_at_ms: r.get(6)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn list_feed_group_members(conn: &Connection) -> Result<Vec<FeedGroupMemberRow>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT m.group_id, m.feed_id, f.url, m.feed_title, m.created_at_ms
         FROM feed_group_members m
         JOIN feeds f ON f.id = m.feed_id
         ORDER BY m.group_id ASC, m.feed_title ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(FeedGroupMemberRow {
            group_id: r.get(0)?,
            feed_id: r.get(1)?,
            feed_url: r.get(2)?,
            feed_title: r.get(3)?,
            created_at_ms: r.get(4)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn upsert_feed_group(
    conn: &Connection,
    id: Option<&str>,
    name: &str,
    parent_id: Option<&str>,
    sort_order: i64,
    source: &str,
    now_ms: i64,
) -> Result<FeedGroupRow, DbError> {
    let clean_name = name.trim();
    let existing_id: Option<String> = if let Some(explicit) = id.filter(|s| !s.trim().is_empty()) {
        Some(explicit.trim().to_string())
    } else {
        conn.query_row(
            "SELECT id FROM feed_groups WHERE name = ?1 AND COALESCE(parent_id, '') = COALESCE(?2, '')",
            params![clean_name, parent_id],
            |r| r.get(0),
        )
        .optional()?
    };
    let group_id = existing_id.unwrap_or_else(|| format!("fg-{}", Uuid::new_v4()));
    let src = match source {
        "opml" | "sync" => source,
        _ => "manual",
    };
    conn.execute(
        "INSERT INTO feed_groups (id, name, parent_id, sort_order, source, created_at_ms, updated_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           parent_id = excluded.parent_id,
           sort_order = excluded.sort_order,
           source = excluded.source,
           updated_at_ms = excluded.updated_at_ms",
        params![group_id, clean_name, parent_id, sort_order, src, now_ms],
    )?;
    conn.query_row(
        "SELECT id, name, parent_id, sort_order, source, created_at_ms, updated_at_ms
         FROM feed_groups WHERE id = ?1",
        [&group_id],
        |r| {
            Ok(FeedGroupRow {
                id: r.get(0)?,
                name: r.get(1)?,
                parent_id: r.get(2)?,
                sort_order: r.get(3)?,
                source: r.get(4)?,
                created_at_ms: r.get(5)?,
                updated_at_ms: r.get(6)?,
            })
        },
    )
    .map_err(DbError::from_sqlite)
}

pub fn assign_feed_to_group(
    conn: &Connection,
    group_id: &str,
    feed_id: &str,
    feed_title: &str,
    now_ms: i64,
) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO feed_group_members (group_id, feed_id, feed_title, created_at_ms)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(group_id, feed_id) DO UPDATE SET
           feed_title = excluded.feed_title",
        params![group_id, feed_id, feed_title.trim(), now_ms],
    )?;
    Ok(())
}

/// Self-hosted RSS sync account (`feed_sync_accounts`, zero password/token columns).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedSyncAccountRow {
    pub id: String,
    pub provider: String,
    pub name: String,
    pub base_url: String,
    pub username: String,
    pub vault_ref: Option<String>,
    pub enabled: bool,
    pub allow_lan_self_hosted: bool,
    pub last_synced_at_ms: Option<i64>,
    pub last_success_at_ms: Option<i64>,
    pub last_error: Option<String>,
    pub consecutive_failures: i64,
    pub cooldown_until_ms: Option<i64>,
    pub item_count: i64,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

fn row_to_sync_account(row: &rusqlite::Row<'_>) -> rusqlite::Result<FeedSyncAccountRow> {
    Ok(FeedSyncAccountRow {
        id: row.get(0)?,
        provider: row.get(1)?,
        name: row.get(2)?,
        base_url: row.get(3)?,
        username: row.get(4)?,
        vault_ref: row.get(5)?,
        enabled: row.get::<_, i64>(6)? != 0,
        allow_lan_self_hosted: row.get::<_, i64>(7)? != 0,
        last_synced_at_ms: row.get(8)?,
        last_success_at_ms: row.get(9)?,
        last_error: row.get(10)?,
        consecutive_failures: row.get(11)?,
        cooldown_until_ms: row.get(12)?,
        item_count: row.get(13)?,
        created_at_ms: row.get(14)?,
        updated_at_ms: row.get(15)?,
    })
}

pub fn list_feed_sync_accounts(
    conn: &Connection,
    enabled_only: bool,
    limit: usize,
) -> Result<Vec<FeedSyncAccountRow>, DbError> {
    let cap = i64::try_from(limit.clamp(1, 200)).unwrap_or(50);
    let sql = if enabled_only {
        "SELECT id, provider, name, base_url, username, vault_ref, enabled, allow_lan_self_hosted,
                last_synced_at_ms, last_success_at_ms, last_error, consecutive_failures,
                cooldown_until_ms, item_count, created_at_ms, updated_at_ms
         FROM feed_sync_accounts WHERE enabled = 1 ORDER BY updated_at_ms DESC LIMIT ?1"
    } else {
        "SELECT id, provider, name, base_url, username, vault_ref, enabled, allow_lan_self_hosted,
                last_synced_at_ms, last_success_at_ms, last_error, consecutive_failures,
                cooldown_until_ms, item_count, created_at_ms, updated_at_ms
         FROM feed_sync_accounts ORDER BY updated_at_ms DESC LIMIT ?1"
    };
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map([cap], row_to_sync_account)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn get_feed_sync_account(
    conn: &Connection,
    id: &str,
) -> Result<Option<FeedSyncAccountRow>, DbError> {
    conn.query_row(
        "SELECT id, provider, name, base_url, username, vault_ref, enabled, allow_lan_self_hosted,
                last_synced_at_ms, last_success_at_ms, last_error, consecutive_failures,
                cooldown_until_ms, item_count, created_at_ms, updated_at_ms
         FROM feed_sync_accounts WHERE id = ?1",
        [id],
        row_to_sync_account,
    )
    .optional()
    .map_err(DbError::from_sqlite)
}

#[derive(Debug, Clone)]
pub struct UpsertFeedSyncAccountInput {
    pub id: Option<String>,
    pub provider: String,
    pub name: String,
    pub base_url: String,
    pub username: String,
    pub enabled: bool,
    pub allow_lan_self_hosted: bool,
}

pub fn upsert_feed_sync_account(
    conn: &Connection,
    input: &UpsertFeedSyncAccountInput,
    now_ms: i64,
) -> Result<FeedSyncAccountRow, DbError> {
    let id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map_or_else(|| format!("fsa-{}", Uuid::new_v4()), ToOwned::to_owned);
    let provider = if input.provider.trim() == "miniflux" {
        "miniflux"
    } else {
        "freshrss"
    };
    let name = if input.name.trim().is_empty() {
        format!("{provider} ({})", input.base_url.trim())
    } else {
        input.name.trim().to_string()
    };
    let vault_ref = format!("feed-sync-secret:{id}");
    let existing = get_feed_sync_account(conn, &id)?;
    let created_at = existing.as_ref().map_or(now_ms, |r| r.created_at_ms);

    conn.execute(
        "INSERT INTO feed_sync_accounts (
            id, provider, name, base_url, username, vault_ref, enabled, allow_lan_self_hosted,
            created_at_ms, updated_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(id) DO UPDATE SET
            provider = excluded.provider,
            name = excluded.name,
            base_url = excluded.base_url,
            username = excluded.username,
            enabled = excluded.enabled,
            allow_lan_self_hosted = excluded.allow_lan_self_hosted,
            updated_at_ms = excluded.updated_at_ms",
        params![
            id,
            provider,
            name,
            input.base_url.trim().trim_end_matches('/'),
            input.username.trim(),
            vault_ref,
            i64::from(input.enabled),
            i64::from(input.allow_lan_self_hosted),
            created_at,
            now_ms,
        ],
    )?;
    get_feed_sync_account(conn, &id)?.ok_or_else(|| {
        DbError::Unavailable("failed to load upserted feed_sync_account".to_string())
    })
}

pub fn update_feed_sync_account_state(
    conn: &Connection,
    id: &str,
    ok: bool,
    item_count: i64,
    error: Option<&str>,
    cooldown_until_ms: Option<i64>,
    now_ms: i64,
) -> Result<(), DbError> {
    if ok {
        conn.execute(
            "UPDATE feed_sync_accounts
             SET last_synced_at_ms = ?2, last_success_at_ms = ?2, last_error = NULL,
                 consecutive_failures = 0, cooldown_until_ms = NULL, item_count = ?3,
                 updated_at_ms = ?2
             WHERE id = ?1",
            params![id, now_ms, item_count],
        )?;
    } else {
        conn.execute(
            "UPDATE feed_sync_accounts
             SET last_synced_at_ms = ?2, last_error = ?3,
                 consecutive_failures = consecutive_failures + 1,
                 cooldown_until_ms = ?4, updated_at_ms = ?2
             WHERE id = ?1",
            params![id, now_ms, error, cooldown_until_ms],
        )?;
    }
    Ok(())
}

pub fn delete_feed_sync_account(conn: &Connection, id: &str) -> Result<bool, DbError> {
    let rows = conn.execute("DELETE FROM feed_sync_accounts WHERE id = ?1", [id])?;
    Ok(rows > 0)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedSyncOutboxRow {
    pub id: String,
    pub account_id: String,
    pub remote_id: String,
    pub action: String,
    pub payload_json: String,
    pub attempts: i64,
    pub last_error: Option<String>,
    pub created_at_ms: i64,
}

pub fn enqueue_feed_sync_outbox(
    conn: &Connection,
    account_id: &str,
    remote_id: &str,
    action: &str,
    payload_json: &str,
    now_ms: i64,
) -> Result<String, DbError> {
    let id = format!("fso-{}", Uuid::new_v4());
    conn.execute(
        "INSERT INTO feed_sync_outbox (id, account_id, remote_id, action, payload_json, attempts, created_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6)",
        params![id, account_id, remote_id, action, payload_json, now_ms],
    )?;
    Ok(id)
}

pub fn list_feed_sync_outbox(
    conn: &Connection,
    account_id: &str,
) -> Result<Vec<FeedSyncOutboxRow>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT id, account_id, remote_id, action, payload_json, attempts, last_error, created_at_ms
         FROM feed_sync_outbox WHERE account_id = ?1 ORDER BY created_at_ms ASC LIMIT 200",
    )?;
    let rows = stmt.query_map([account_id], |r| {
        Ok(FeedSyncOutboxRow {
            id: r.get(0)?,
            account_id: r.get(1)?,
            remote_id: r.get(2)?,
            action: r.get(3)?,
            payload_json: r.get(4)?,
            attempts: r.get(5)?,
            last_error: r.get(6)?,
            created_at_ms: r.get(7)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn delete_feed_sync_outbox_item(conn: &Connection, id: &str) -> Result<(), DbError> {
    conn.execute("DELETE FROM feed_sync_outbox WHERE id = ?1", [id])?;
    Ok(())
}

pub fn mark_feed_sync_outbox_failure(
    conn: &Connection,
    id: &str,
    error: &str,
) -> Result<(), DbError> {
    conn.execute(
        "UPDATE feed_sync_outbox SET attempts = attempts + 1, last_error = ?2 WHERE id = ?1",
        params![id, error],
    )?;
    Ok(())
}

pub fn upsert_feed_sync_item_map(
    conn: &Connection,
    account_id: &str,
    remote_id: &str,
    local_source_id: Option<&str>,
    remote_state: &str,
    synced_at_ms: i64,
) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO feed_sync_item_map (account_id, remote_id, local_source_id, remote_state, synced_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(account_id, remote_id) DO UPDATE SET
           local_source_id = COALESCE(excluded.local_source_id, feed_sync_item_map.local_source_id),
           remote_state = excluded.remote_state,
           synced_at_ms = excluded.synced_at_ms",
        params![account_id, remote_id, local_source_id, remote_state, synced_at_ms],
    )?;
    Ok(())
}

/// Local-First sync tombstone (`local_sync_tombstones`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSyncTombstoneRow {
    pub entity_kind: String,
    pub entity_id: String,
    pub deleted_at_ms: i64,
    pub updated_at_ms: i64,
    pub device_id: String,
}

pub fn list_local_sync_tombstones(conn: &Connection) -> Result<Vec<LocalSyncTombstoneRow>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT entity_kind, entity_id, deleted_at_ms, updated_at_ms, device_id
         FROM local_sync_tombstones ORDER BY deleted_at_ms DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(LocalSyncTombstoneRow {
            entity_kind: r.get(0)?,
            entity_id: r.get(1)?,
            deleted_at_ms: r.get(2)?,
            updated_at_ms: r.get(3)?,
            device_id: r.get(4)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn upsert_local_sync_tombstone(
    conn: &Connection,
    row: &LocalSyncTombstoneRow,
) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO local_sync_tombstones (entity_kind, entity_id, deleted_at_ms, updated_at_ms, device_id)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(entity_kind, entity_id) DO UPDATE SET
           deleted_at_ms = MAX(local_sync_tombstones.deleted_at_ms, excluded.deleted_at_ms),
           updated_at_ms = MAX(local_sync_tombstones.updated_at_ms, excluded.updated_at_ms),
           device_id = CASE WHEN excluded.deleted_at_ms >= local_sync_tombstones.deleted_at_ms THEN excluded.device_id ELSE local_sync_tombstones.device_id END",
        params![
            row.entity_kind,
            row.entity_id,
            row.deleted_at_ms,
            row.updated_at_ms,
            row.device_id
        ],
    )?;
    Ok(())
}

/// Local sync run audit record (`local_sync_runs`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSyncRunRow {
    pub id: String,
    pub mode: String,
    pub status: String,
    pub started_at_ms: i64,
    pub completed_at_ms: Option<i64>,
    pub stats_json: String,
    pub error_message: Option<String>,
}

pub fn record_local_sync_run(conn: &Connection, run: &LocalSyncRunRow) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO local_sync_runs (id, mode, status, started_at_ms, completed_at_ms, stats_json, error_message)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           completed_at_ms = excluded.completed_at_ms,
           stats_json = excluded.stats_json,
           error_message = excluded.error_message",
        params![
            run.id,
            run.mode,
            run.status,
            run.started_at_ms,
            run.completed_at_ms,
            run.stats_json,
            run.error_message
        ],
    )?;
    Ok(())
}

pub fn list_local_sync_runs(
    conn: &Connection,
    limit: usize,
) -> Result<Vec<LocalSyncRunRow>, DbError> {
    let cap = i64::try_from(limit.clamp(1, 100)).unwrap_or(20);
    let mut stmt = conn.prepare(
        "SELECT id, mode, status, started_at_ms, completed_at_ms, stats_json, error_message
         FROM local_sync_runs ORDER BY started_at_ms DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([cap], |r| {
        Ok(LocalSyncRunRow {
            id: r.get(0)?,
            mode: r.get(1)?,
            status: r.get(2)?,
            started_at_ms: r.get(3)?,
            completed_at_ms: r.get(4)?,
            stats_json: r.get(5)?,
            error_message: r.get(6)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}
