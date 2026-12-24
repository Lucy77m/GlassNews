use rusqlite::{params, Connection, OptionalExtension};

use crate::error::DbError;

/// Audio / podcast playback resume row (`audio_playback_state`).
#[derive(Debug, Clone, PartialEq)]
pub struct AudioPlaybackRow {
    pub audio_url: String,
    pub kind: String,
    pub position_sec: f64,
    pub duration_sec: f64,
    pub rate: f64,
    pub updated_at_ms: i64,
}

fn map_row(row: &rusqlite::Row<'_>) -> Result<AudioPlaybackRow, rusqlite::Error> {
    Ok(AudioPlaybackRow {
        audio_url: row.get(0)?,
        kind: row.get(1)?,
        position_sec: row.get(2)?,
        duration_sec: row.get(3)?,
        rate: row.get(4)?,
        updated_at_ms: row.get(5)?,
    })
}

/// Fetch audio playback resume state for a URL.
pub fn get_audio_state(
    conn: &Connection,
    audio_url: &str,
) -> Result<Option<AudioPlaybackRow>, DbError> {
    let url = audio_url.trim();
    if url.is_empty() {
        return Ok(None);
    }
    let row = conn
        .query_row(
            "SELECT audio_url, kind, position_sec, duration_sec, rate, updated_at_ms
             FROM audio_playback_state WHERE audio_url = ?1",
            [url],
            map_row,
        )
        .optional()?;
    Ok(row)
}

/// Upsert audio playback resume state.
pub fn save_audio_state(
    conn: &Connection,
    audio_url: &str,
    kind: &str,
    position_sec: f64,
    duration_sec: f64,
    rate: f64,
    now_ms: i64,
) -> Result<AudioPlaybackRow, DbError> {
    let url = audio_url.trim().to_string();
    let kind_val = if kind.trim() == "podcast" {
        "podcast".to_string()
    } else {
        "article".to_string()
    };
    let pos = if position_sec.is_finite() {
        position_sec.max(0.0)
    } else {
        0.0
    };
    let dur = if duration_sec.is_finite() {
        duration_sec.max(0.0)
    } else {
        0.0
    };
    let spd = if rate.is_finite() {
        rate.clamp(0.5, 3.0)
    } else {
        1.0
    };
    conn.execute(
        "INSERT INTO audio_playback_state (
            audio_url, kind, position_sec, duration_sec, rate, updated_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        ON CONFLICT(audio_url) DO UPDATE SET
            kind = excluded.kind,
            position_sec = excluded.position_sec,
            duration_sec = excluded.duration_sec,
            rate = excluded.rate,
            updated_at_ms = excluded.updated_at_ms",
        params![url, kind_val, pos, dur, spd, now_ms],
    )?;
    Ok(AudioPlaybackRow {
        audio_url: url,
        kind: kind_val,
        position_sec: pos,
        duration_sec: dur,
        rate: spd,
        updated_at_ms: now_ms,
    })
}

/// List recent audio playback states filtered optionally by `podcast` | `article` | `all`.
pub fn list_recent_audio_states(
    conn: &Connection,
    kind: Option<&str>,
    limit: usize,
) -> Result<Vec<AudioPlaybackRow>, DbError> {
    let lim = i64::try_from(if limit == 0 { 24 } else { limit.min(200) }).unwrap_or(24);
    let mut out = Vec::new();
    match kind.map(str::trim) {
        Some("podcast") | Some("article") => {
            let k = kind.unwrap_or("article").trim();
            let mut stmt = conn.prepare(
                "SELECT audio_url, kind, position_sec, duration_sec, rate, updated_at_ms
                 FROM audio_playback_state WHERE kind = ?1 ORDER BY updated_at_ms DESC LIMIT ?2",
            )?;
            let rows = stmt.query_map(params![k, lim], map_row)?;
            for row in rows {
                out.push(row?);
            }
        }
        _ => {
            let mut stmt = conn.prepare(
                "SELECT audio_url, kind, position_sec, duration_sec, rate, updated_at_ms
                 FROM audio_playback_state ORDER BY updated_at_ms DESC LIMIT ?1",
            )?;
            let rows = stmt.query_map([lim], map_row)?;
            for row in rows {
                out.push(row?);
            }
        }
    }
    Ok(out)
}

/// Delete a stored audio playback resume entry.
pub fn remove_audio_state(conn: &Connection, audio_url: &str) -> Result<bool, DbError> {
    let changed = conn.execute(
        "DELETE FROM audio_playback_state WHERE audio_url = ?1",
        [audio_url.trim()],
    )?;
    Ok(changed > 0)
}
