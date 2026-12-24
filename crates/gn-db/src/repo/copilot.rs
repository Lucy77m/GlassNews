use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::error::DbError;

/// Copilot session row (`copilot_sessions`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CopilotSessionRow {
    pub id: String,
    pub title: String,
    pub scope_kind: String,
    pub scope_entity_id: Option<String>,
    pub scope_url: Option<String>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
    pub message_count: i64,
}

/// Copilot message row (`copilot_messages`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CopilotMessageRow {
    pub id: String,
    pub session_id: String,
    pub role: String,
    pub mode: String,
    pub content: String,
    pub citations_json: String,
    pub provider_id: String,
    pub model: String,
    pub status: String,
    pub token_budget: i64,
    pub tokens_used: i64,
    pub usage_estimated: bool,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub created_at_ms: i64,
}

/// List recent copilot sessions with message counts.
pub fn list_copilot_sessions(
    conn: &Connection,
    limit: usize,
) -> Result<Vec<CopilotSessionRow>, DbError> {
    let lim = i64::try_from(if limit == 0 { 50 } else { limit.min(200) }).unwrap_or(50);
    let mut stmt = conn.prepare(
        "SELECT s.id, s.title, s.scope_kind, s.scope_entity_id, s.scope_url,
                s.created_at_ms, s.updated_at_ms,
                (SELECT COUNT(*) FROM copilot_messages m WHERE m.session_id = s.id) AS msg_count
         FROM copilot_sessions s
         ORDER BY s.updated_at_ms DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([lim], |r| {
        Ok(CopilotSessionRow {
            id: r.get(0)?,
            title: r.get(1)?,
            scope_kind: r.get(2)?,
            scope_entity_id: r.get(3)?,
            scope_url: r.get(4)?,
            created_at_ms: r.get(5)?,
            updated_at_ms: r.get(6)?,
            message_count: r.get(7)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// Create or fetch an existing copilot session.
pub fn ensure_copilot_session(
    conn: &Connection,
    session_id: Option<&str>,
    title: &str,
    scope_kind: &str,
    scope_entity_id: Option<&str>,
    scope_url: Option<&str>,
    now_ms: i64,
) -> Result<CopilotSessionRow, DbError> {
    if let Some(sid) = session_id.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(existing) = conn
            .query_row(
                "SELECT s.id, s.title, s.scope_kind, s.scope_entity_id, s.scope_url,
                        s.created_at_ms, s.updated_at_ms,
                        (SELECT COUNT(*) FROM copilot_messages m WHERE m.session_id = s.id)
                 FROM copilot_sessions s WHERE s.id = ?1",
                [sid],
                |r| {
                    Ok(CopilotSessionRow {
                        id: r.get(0)?,
                        title: r.get(1)?,
                        scope_kind: r.get(2)?,
                        scope_entity_id: r.get(3)?,
                        scope_url: r.get(4)?,
                        created_at_ms: r.get(5)?,
                        updated_at_ms: r.get(6)?,
                        message_count: r.get(7)?,
                    })
                },
            )
            .optional()?
        {
            conn.execute(
                "UPDATE copilot_sessions SET updated_at_ms = ?1 WHERE id = ?2",
                params![now_ms, sid],
            )?;
            return Ok(CopilotSessionRow {
                updated_at_ms: now_ms,
                ..existing
            });
        }
    }

    let id = format!("cop_{}", &Uuid::new_v4().simple().to_string()[..12]);
    let clean_title: String = if title.trim().is_empty() {
        "本地证据问答".to_string()
    } else {
        title.trim().chars().take(120).collect()
    };
    let clean_scope = match scope_kind.trim() {
        "selection" => "selection",
        "topic" => "topic",
        "article" => "article",
        _ => "query",
    };
    conn.execute(
        "INSERT INTO copilot_sessions (
            id, title, scope_kind, scope_entity_id, scope_url, created_at_ms, updated_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
        params![
            id,
            clean_title,
            clean_scope,
            scope_entity_id,
            scope_url,
            now_ms,
        ],
    )?;
    Ok(CopilotSessionRow {
        id,
        title: clean_title,
        scope_kind: clean_scope.to_string(),
        scope_entity_id: scope_entity_id.map(ToOwned::to_owned),
        scope_url: scope_url.map(ToOwned::to_owned),
        created_at_ms: now_ms,
        updated_at_ms: now_ms,
        message_count: 0,
    })
}

/// Append a message to a copilot session.
#[allow(clippy::too_many_arguments)]
pub fn append_copilot_message(
    conn: &Connection,
    session_id: &str,
    role: &str,
    mode: &str,
    content: &str,
    citations_json: &str,
    provider_id: &str,
    model: &str,
    status: &str,
    now_ms: i64,
) -> Result<CopilotMessageRow, DbError> {
    let id = format!("cmsg_{}", &Uuid::new_v4().simple().to_string()[..12]);
    let role_val = match role {
        "user" | "assistant" | "system" => role,
        _ => "assistant",
    };
    let status_val = match status {
        "running" | "completed" | "failed" | "aborted" => status,
        _ => "completed",
    };
    let safe_citations = if serde_json::from_str::<serde_json::Value>(citations_json).is_ok() {
        citations_json
    } else {
        "[]"
    };
    conn.execute(
        "INSERT INTO copilot_messages (
            id, session_id, role, mode, content, citations_json, provider_id, model,
            status, token_budget, tokens_used, usage_estimated, created_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, 0, 0, ?10)",
        params![
            id,
            session_id,
            role_val,
            mode,
            content,
            safe_citations,
            provider_id,
            model,
            status_val,
            now_ms,
        ],
    )?;
    conn.execute(
        "UPDATE copilot_sessions SET updated_at_ms = ?1 WHERE id = ?2",
        params![now_ms, session_id],
    )?;
    Ok(CopilotMessageRow {
        id,
        session_id: session_id.to_string(),
        role: role_val.to_string(),
        mode: mode.to_string(),
        content: content.to_string(),
        citations_json: safe_citations.to_string(),
        provider_id: provider_id.to_string(),
        model: model.to_string(),
        status: status_val.to_string(),
        token_budget: 0,
        tokens_used: 0,
        usage_estimated: false,
        error_code: None,
        error_message: None,
        created_at_ms: now_ms,
    })
}

/// List all messages for a copilot session in chronological order.
pub fn list_copilot_messages(
    conn: &Connection,
    session_id: &str,
) -> Result<Vec<CopilotMessageRow>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT id, session_id, role, mode, content, citations_json, provider_id, model,
                status, token_budget, tokens_used, usage_estimated, error_code, error_message, created_at_ms
         FROM copilot_messages WHERE session_id = ?1 ORDER BY created_at_ms ASC, rowid ASC",
    )?;
    let rows = stmt.query_map([session_id], |r| {
        let est: i64 = r.get(11)?;
        Ok(CopilotMessageRow {
            id: r.get(0)?,
            session_id: r.get(1)?,
            role: r.get(2)?,
            mode: r.get(3)?,
            content: r.get(4)?,
            citations_json: r.get(5)?,
            provider_id: r.get(6)?,
            model: r.get(7)?,
            status: r.get(8)?,
            token_budget: r.get(9)?,
            tokens_used: r.get(10)?,
            usage_estimated: est != 0,
            error_code: r.get(12)?,
            error_message: r.get(13)?,
            created_at_ms: r.get(14)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// Delete a copilot session (cascades its messages).
pub fn delete_copilot_session(conn: &Connection, session_id: &str) -> Result<bool, DbError> {
    let changed = conn.execute("DELETE FROM copilot_sessions WHERE id = ?1", [session_id])?;
    Ok(changed > 0)
}
