//! R23 reversible manual topic curation overrides (merge / split / revert / post-recluster replay).

use gn_db::GlassNewsDb;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::lifecycle::format_utc_iso;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicCurationOverride {
    pub id: String,
    pub kind: String, // "merge" | "split"
    pub source_id: Option<String>,
    pub from_topic_id: String,
    pub to_topic_id: String,
    pub reason: String,
    pub active: bool,
    pub created_at: String,
    pub reverted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicCurationResult {
    pub ok: bool,
    pub r#override: Option<TopicCurationOverride>,
    pub topic_id: Option<String>,
    pub created_topic_id: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OverridePayload {
    #[serde(default)]
    moved_source_ids: Vec<String>,
}

fn read_override_by_id(
    conn: &rusqlite::Connection,
    id: &str,
) -> Result<Option<TopicCurationOverride>, rusqlite::Error> {
    conn.query_row(
        "SELECT id, kind, source_id, from_topic_id, to_topic_id, reason, active, created_at_ms, reverted_at_ms
         FROM topic_curation_overrides WHERE id = ?1",
        [id],
        |r| {
            let created_ms: i64 = r.get(7)?;
            let reverted_ms: Option<i64> = r.get(8)?;
            Ok(TopicCurationOverride {
                id: r.get(0)?,
                kind: r.get(1)?,
                source_id: r.get(2)?,
                from_topic_id: r.get(3)?,
                to_topic_id: r.get(4)?,
                reason: r.get(5)?,
                active: r.get::<_, i64>(6)? == 1,
                created_at: format_utc_iso(created_ms),
                reverted_at: reverted_ms.map(format_utc_iso),
            })
        },
    )
    .optional()
}

pub fn list_topic_curation_overrides(
    db: &GlassNewsDb,
) -> Result<Vec<TopicCurationOverride>, rusqlite::Error> {
    let mut stmt = db.conn().prepare(
        "SELECT id, kind, source_id, from_topic_id, to_topic_id, reason, active, created_at_ms, reverted_at_ms
         FROM topic_curation_overrides
         ORDER BY created_at_ms DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        let created_ms: i64 = r.get(7)?;
        let reverted_ms: Option<i64> = r.get(8)?;
        Ok(TopicCurationOverride {
            id: r.get(0)?,
            kind: r.get(1)?,
            source_id: r.get(2)?,
            from_topic_id: r.get(3)?,
            to_topic_id: r.get(4)?,
            reason: r.get(5)?,
            active: r.get::<_, i64>(6)? == 1,
            created_at: format_utc_iso(created_ms),
            reverted_at: reverted_ms.map(format_utc_iso),
        })
    })?;
    rows.collect()
}

fn topic_exists(conn: &rusqlite::Connection, topic_id: &str) -> Result<bool, rusqlite::Error> {
    let exists: i64 = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM topics WHERE id = ?1)",
        [topic_id],
        |r| r.get(0),
    )?;
    Ok(exists != 0)
}

fn source_exists(conn: &rusqlite::Connection, source_id: &str) -> Result<bool, rusqlite::Error> {
    let exists: i64 = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sources WHERE id = ?1)",
        [source_id],
        |r| r.get(0),
    )?;
    Ok(exists != 0)
}

fn move_source(
    conn: &rusqlite::Connection,
    from_topic_id: &str,
    to_topic_id: &str,
    source_id: &str,
    now_ms: i64,
) -> Result<(), rusqlite::Error> {
    conn.execute(
        "DELETE FROM topic_sources WHERE topic_id = ?1 AND source_id = ?2",
        params![from_topic_id, source_id],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO topic_sources (topic_id, source_id, added_at_ms) VALUES (?1, ?2, ?3)",
        params![to_topic_id, source_id, now_ms],
    )?;
    Ok(())
}

fn delete_empty_topic(conn: &rusqlite::Connection, topic_id: &str) -> Result<(), rusqlite::Error> {
    conn.execute(
        "DELETE FROM topics WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM topic_sources WHERE topic_id = ?1)",
        [topic_id],
    )?;
    Ok(())
}

/// Merge `source_topic_id` into `target_topic_id` transactionally (reversible).
pub fn merge_topics(
    db: &mut GlassNewsDb,
    source_topic_id: &str,
    target_topic_id: &str,
    reason: &str,
    now_ms: i64,
) -> TopicCurationResult {
    let src = source_topic_id.trim();
    let dst = target_topic_id.trim();
    if src.is_empty() || dst.is_empty() || src == dst {
        return TopicCurationResult {
            ok: false,
            r#override: None,
            topic_id: None,
            created_topic_id: None,
            error: Some("invalid_topic_merge".to_string()),
        };
    }

    let res = db.with_immediate_transaction(|tx| {
        if !topic_exists(tx, src)? || !topic_exists(tx, dst)? {
            return Ok(Err("topic_not_found".to_string()));
        }
        let mut stmt = tx.prepare("SELECT source_id FROM topic_sources WHERE topic_id = ?1")?;
        let moved: Vec<String> = stmt
            .query_map([src], |r| r.get(0))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);
        for sid in &moved {
            tx.execute(
                "INSERT OR IGNORE INTO topic_sources (topic_id, source_id, added_at_ms) VALUES (?1, ?2, ?3)",
                params![dst, sid, now_ms],
            )?;
        }
        tx.execute("DELETE FROM topic_sources WHERE topic_id = ?1", [src])?;
        delete_empty_topic(tx, src)?;

        let id = format!("cur-{}", Uuid::new_v4());
        let payload_json = serde_json::to_string(&OverridePayload {
            moved_source_ids: moved,
        })
        .unwrap_or_else(|_| "{}".to_string());
        let clean_reason: String = reason.trim().chars().take(300).collect();
        tx.execute(
            "INSERT INTO topic_curation_overrides
              (id, kind, source_id, from_topic_id, to_topic_id, reason, active, payload_json, created_at_ms, reverted_at_ms)
             VALUES (?1, 'merge', NULL, ?2, ?3, ?4, 1, ?5, ?6, NULL)",
            params![id, src, dst, clean_reason, payload_json, now_ms],
        )?;
        let ov = read_override_by_id(tx, &id)?;
        Ok(Ok(ov))
    });

    match res {
        Ok(Ok(ov)) => TopicCurationResult {
            ok: true,
            r#override: ov,
            topic_id: Some(dst.to_string()),
            created_topic_id: None,
            error: None,
        },
        Ok(Err(code)) => TopicCurationResult {
            ok: false,
            r#override: None,
            topic_id: None,
            created_topic_id: None,
            error: Some(code),
        },
        Err(err) => TopicCurationResult {
            ok: false,
            r#override: None,
            topic_id: None,
            created_topic_id: None,
            error: Some(err.to_string()),
        },
    }
}

/// Split one source out of `topic_id` into a newly created topic (reversible).
pub fn split_topic_source(
    db: &mut GlassNewsDb,
    topic_id: &str,
    source_id: &str,
    new_headline: Option<&str>,
    now_ms: i64,
) -> TopicCurationResult {
    let tid = topic_id.trim();
    let sid = source_id.trim();
    if tid.is_empty() || sid.is_empty() {
        return TopicCurationResult {
            ok: false,
            r#override: None,
            topic_id: None,
            created_topic_id: None,
            error: Some("invalid_topic_split".to_string()),
        };
    }

    let res = db.with_immediate_transaction(|tx| {
        if !topic_exists(tx, tid)? {
            return Ok(Err("topic_not_found".to_string()));
        }
        if !source_exists(tx, sid)? {
            return Ok(Err("source_not_found".to_string()));
        }
        let src_title: Option<String> = tx
            .query_row("SELECT title FROM sources WHERE id = ?1", [sid], |r| r.get(0))
            .optional()?;
        let cat: String = tx
            .query_row("SELECT category FROM topics WHERE id = ?1", [tid], |r| r.get(0))
            .optional()?
            .unwrap_or_else(|| "hot".to_string());
        let headline: String = new_headline
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .or(src_title.as_deref())
            .unwrap_or("拆分议题")
            .chars()
            .take(300)
            .collect();
        let new_topic_id = format!("topic-split-{}", Uuid::new_v4());
        tx.execute(
            "INSERT INTO topics
              (id, headline, neutral_summary, domain_theme, category, tags_json, culture_tags_json,
               is_ai_related, ai_tags_json, heat_index, temperature_gap_score, temperature_gap_label,
               sparkline_json, has_debate, has_swarm, created_at_ms, updated_at_ms)
             VALUES (?1, ?2, '', NULL, ?3, '[]', '[]', 0, '[]', 0, 0, '', '[]', 0, 0, ?4, ?4)",
            params![new_topic_id, headline, cat, now_ms],
        )?;
        move_source(tx, tid, &new_topic_id, sid, now_ms)?;
        let id = format!("cur-{}", Uuid::new_v4());
        tx.execute(
            "INSERT INTO topic_curation_overrides
              (id, kind, source_id, from_topic_id, to_topic_id, reason, active, payload_json, created_at_ms, reverted_at_ms)
             VALUES (?1, 'split', ?2, ?3, ?4, '', 1, '{}', ?5, NULL)",
            params![id, sid, tid, new_topic_id, now_ms],
        )?;
        let ov = read_override_by_id(tx, &id)?;
        Ok(Ok((new_topic_id, ov)))
    });

    match res {
        Ok(Ok((new_tid, ov))) => TopicCurationResult {
            ok: true,
            r#override: ov,
            topic_id: Some(new_tid.clone()),
            created_topic_id: Some(new_tid),
            error: None,
        },
        Ok(Err(code)) => TopicCurationResult {
            ok: false,
            r#override: None,
            topic_id: None,
            created_topic_id: None,
            error: Some(code),
        },
        Err(err) => TopicCurationResult {
            ok: false,
            r#override: None,
            topic_id: None,
            created_topic_id: None,
            error: Some(err.to_string()),
        },
    }
}

type OverrideRevertRow = (String, Option<String>, String, String, i64, Option<String>);
type OverrideReplayRow = (String, Option<String>, String, String, Option<String>);

/// Revert an active manual merge/split override transactionally.
pub fn revert_topic_curation(
    db: &mut GlassNewsDb,
    override_id: &str,
    now_ms: i64,
) -> TopicCurationResult {
    let oid = override_id.trim();
    if oid.is_empty() {
        return TopicCurationResult {
            ok: false,
            r#override: None,
            topic_id: None,
            created_topic_id: None,
            error: Some("invalid_override_id".to_string()),
        };
    }

    let res = db.with_immediate_transaction(|tx| {
        let row: Option<OverrideRevertRow> = tx
            .query_row(
                "SELECT kind, source_id, from_topic_id, to_topic_id, active, payload_json
                 FROM topic_curation_overrides WHERE id = ?1",
                [oid],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )
            .optional()?;
        let Some((kind, source_id, from_tid, to_tid, active, payload_json)) = row else {
            return Ok(Err("override_not_found".to_string()));
        };
        if active != 1 {
            return Ok(Err("override_not_active".to_string()));
        }
        tx.execute(
            "UPDATE topic_curation_overrides SET active = 0, reverted_at_ms = ?1 WHERE id = ?2",
            params![now_ms, oid],
        )?;
        if kind == "split" {
            if let Some(sid) = source_id.as_deref() {
                if topic_exists(tx, &from_tid)? {
                    move_source(tx, &to_tid, &from_tid, sid, now_ms)?;
                }
            }
            delete_empty_topic(tx, &to_tid)?;
        } else {
            let payload: OverridePayload = payload_json
                .as_deref()
                .and_then(|s| serde_json::from_str(s).ok())
                .unwrap_or_default();
            if topic_exists(tx, &to_tid)? {
                if !topic_exists(tx, &from_tid)? {
                    let cat: String = tx
                        .query_row("SELECT category FROM topics WHERE id = ?1", [&to_tid], |r| {
                            r.get(0)
                        })
                        .optional()?
                        .unwrap_or_else(|| "hot".to_string());
                    tx.execute(
                        "INSERT INTO topics
                          (id, headline, neutral_summary, domain_theme, category, tags_json, culture_tags_json,
                           is_ai_related, ai_tags_json, heat_index, temperature_gap_score, temperature_gap_label,
                           sparkline_json, has_debate, has_swarm, created_at_ms, updated_at_ms)
                         VALUES (?1, '恢复议题', '', NULL, ?2, '[]', '[]', 0, '[]', 0, 0, '', '[]', 0, 0, ?3, ?3)",
                        params![from_tid, cat, now_ms],
                    )?;
                }
                for sid in &payload.moved_source_ids {
                    let linked: i64 = tx.query_row(
                        "SELECT EXISTS(SELECT 1 FROM topic_sources WHERE topic_id = ?1 AND source_id = ?2)",
                        params![to_tid, sid],
                        |r| r.get(0),
                    )?;
                    if linked != 0 {
                        move_source(tx, &to_tid, &from_tid, sid, now_ms)?;
                    }
                }
            }
        }
        let ov = read_override_by_id(tx, oid)?;
        Ok(Ok(ov))
    });

    match res {
        Ok(Ok(ov)) => TopicCurationResult {
            ok: true,
            r#override: ov,
            topic_id: None,
            created_topic_id: None,
            error: None,
        },
        Ok(Err(code)) => TopicCurationResult {
            ok: false,
            r#override: None,
            topic_id: None,
            created_topic_id: None,
            error: Some(code),
        },
        Err(err) => TopicCurationResult {
            ok: false,
            r#override: None,
            topic_id: None,
            created_topic_id: None,
            error: Some(err.to_string()),
        },
    }
}

/// Replay all active manual curation overrides after a recluster pass.
pub fn apply_active_curation_overrides(
    conn: &rusqlite::Connection,
    now_ms: i64,
) -> Result<usize, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT kind, source_id, from_topic_id, to_topic_id, payload_json
         FROM topic_curation_overrides WHERE active = 1",
    )?;
    let rows: Vec<OverrideReplayRow> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    let mut applied = 0usize;
    for (kind, source_id, from_tid, to_tid, payload_json) in rows {
        if kind == "merge" {
            if !topic_exists(conn, &to_tid)? {
                continue;
            }
            let payload: OverridePayload = payload_json
                .as_deref()
                .and_then(|s| serde_json::from_str(s).ok())
                .unwrap_or_default();
            let mut override_enforced = false;
            for sid in &payload.moved_source_ids {
                let current_tid: Option<String> = conn
                    .query_row(
                        "SELECT topic_id FROM topic_sources WHERE source_id = ?1 LIMIT 1",
                        [sid],
                        |r| r.get(0),
                    )
                    .optional()?;
                if let Some(cur) = current_tid {
                    if cur != to_tid {
                        move_source(conn, &cur, &to_tid, sid, now_ms)?;
                        delete_empty_topic(conn, &cur)?;
                    }
                    override_enforced = true;
                }
            }
            delete_empty_topic(conn, &from_tid)?;
            if override_enforced {
                applied += 1;
            }
        } else if kind == "split" {
            let Some(sid) = source_id else { continue };
            if !source_exists(conn, &sid)? || !topic_exists(conn, &to_tid)? {
                continue;
            }
            let current_tid: Option<String> = conn
                .query_row(
                    "SELECT topic_id FROM topic_sources WHERE source_id = ?1 LIMIT 1",
                    [&sid],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(cur) = current_tid {
                if cur != to_tid {
                    move_source(conn, &cur, &to_tid, &sid, now_ms)?;
                    delete_empty_topic(conn, &cur)?;
                }
                applied += 1;
            }
        }
    }
    Ok(applied)
}
