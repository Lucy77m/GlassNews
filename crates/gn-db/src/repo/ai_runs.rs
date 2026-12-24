use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::error::DbError;

/// Multi-perspective AI debate run (`debate_runs`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebateRunRow {
    pub id: String,
    pub topic_id: String,
    pub provider_id: String,
    pub provider_kind: String,
    pub model: String,
    pub status: String,
    pub started_at_ms: i64,
    pub completed_at_ms: Option<i64>,
    pub duration_ms: Option<i64>,
    pub output_json: Option<String>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
}

fn row_to_debate(r: &rusqlite::Row<'_>) -> rusqlite::Result<DebateRunRow> {
    Ok(DebateRunRow {
        id: r.get(0)?,
        topic_id: r.get(1)?,
        provider_id: r.get(2)?,
        provider_kind: r.get(3)?,
        model: r.get(4)?,
        status: r.get(5)?,
        started_at_ms: r.get(6)?,
        completed_at_ms: r.get(7)?,
        duration_ms: r.get(8)?,
        output_json: r.get(9)?,
        error_code: r.get(10)?,
        error_message: r.get(11)?,
    })
}

pub fn upsert_debate_run(conn: &Connection, run: &DebateRunRow) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO debate_runs (
            id, topic_id, provider_id, provider_kind, model, status,
            started_at_ms, completed_at_ms, duration_ms, output_json, error_code, error_message
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
         ON CONFLICT(id) DO UPDATE SET
            status = excluded.status,
            completed_at_ms = excluded.completed_at_ms,
            duration_ms = excluded.duration_ms,
            output_json = excluded.output_json,
            error_code = excluded.error_code,
            error_message = excluded.error_message",
        params![
            run.id,
            run.topic_id,
            run.provider_id,
            run.provider_kind,
            run.model,
            run.status,
            run.started_at_ms,
            run.completed_at_ms,
            run.duration_ms,
            run.output_json,
            run.error_code,
            run.error_message,
        ],
    )?;
    if run.status == "completed" {
        let _ = conn.execute(
            "UPDATE topics SET has_debate = 1 WHERE id = ?1",
            [&run.topic_id],
        );
    }
    Ok(())
}

pub fn get_debate_run(conn: &Connection, id: &str) -> Result<Option<DebateRunRow>, DbError> {
    conn.query_row(
        "SELECT id, topic_id, provider_id, provider_kind, model, status,
                started_at_ms, completed_at_ms, duration_ms, output_json, error_code, error_message
         FROM debate_runs WHERE id = ?1",
        [id],
        row_to_debate,
    )
    .optional()
    .map_err(DbError::from_sqlite)
}

pub fn list_debate_runs(
    conn: &Connection,
    topic_id: Option<&str>,
    limit: usize,
) -> Result<Vec<DebateRunRow>, DbError> {
    let cap = i64::try_from(limit.clamp(1, 100)).unwrap_or(30);
    if let Some(tid) = topic_id.filter(|s| !s.trim().is_empty()) {
        let mut stmt = conn.prepare(
            "SELECT id, topic_id, provider_id, provider_kind, model, status,
                    started_at_ms, completed_at_ms, duration_ms, output_json, error_code, error_message
             FROM debate_runs WHERE topic_id = ?1 ORDER BY started_at_ms DESC LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![tid.trim(), cap], row_to_debate)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        return Ok(out);
    }
    let mut stmt = conn.prepare(
        "SELECT id, topic_id, provider_id, provider_kind, model, status,
                started_at_ms, completed_at_ms, duration_ms, output_json, error_code, error_message
         FROM debate_runs ORDER BY started_at_ms DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([cap], row_to_debate)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Swarm simulation run (`swarm_runs`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwarmRunRow {
    pub id: String,
    pub topic_id: String,
    pub provider_id: String,
    pub provider_kind: String,
    pub model: String,
    pub status: String,
    pub depth: String,
    pub parent_run_id: Option<String>,
    pub shock_hour: i64,
    pub token_budget: i64,
    pub tokens_used: i64,
    pub usage_estimated: bool,
    pub started_at_ms: i64,
    pub completed_at_ms: Option<i64>,
    pub duration_ms: Option<i64>,
    pub payload_json: Option<String>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
}

fn row_to_swarm(r: &rusqlite::Row<'_>) -> rusqlite::Result<SwarmRunRow> {
    Ok(SwarmRunRow {
        id: r.get(0)?,
        topic_id: r.get(1)?,
        provider_id: r.get(2)?,
        provider_kind: r.get(3)?,
        model: r.get(4)?,
        status: r.get(5)?,
        depth: r.get(6)?,
        parent_run_id: r.get(7)?,
        shock_hour: r.get(8)?,
        token_budget: r.get(9)?,
        tokens_used: r.get(10)?,
        usage_estimated: r.get::<_, i64>(11)? != 0,
        started_at_ms: r.get(12)?,
        completed_at_ms: r.get(13)?,
        duration_ms: r.get(14)?,
        payload_json: r.get(15)?,
        error_code: r.get(16)?,
        error_message: r.get(17)?,
    })
}

pub fn upsert_swarm_run(conn: &Connection, run: &SwarmRunRow) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO swarm_runs (
            id, topic_id, provider_id, provider_kind, model, status, depth, parent_run_id,
            shock_hour, token_budget, tokens_used, usage_estimated, started_at_ms,
            completed_at_ms, duration_ms, payload_json, error_code, error_message
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
         ON CONFLICT(id) DO UPDATE SET
            status = excluded.status,
            tokens_used = excluded.tokens_used,
            usage_estimated = excluded.usage_estimated,
            completed_at_ms = excluded.completed_at_ms,
            duration_ms = excluded.duration_ms,
            payload_json = excluded.payload_json,
            error_code = excluded.error_code,
            error_message = excluded.error_message",
        params![
            run.id,
            run.topic_id,
            run.provider_id,
            run.provider_kind,
            run.model,
            run.status,
            run.depth,
            run.parent_run_id,
            run.shock_hour,
            run.token_budget,
            run.tokens_used,
            i64::from(run.usage_estimated),
            run.started_at_ms,
            run.completed_at_ms,
            run.duration_ms,
            run.payload_json,
            run.error_code,
            run.error_message,
        ],
    )?;
    if run.status == "completed" || run.status == "aborted" {
        let _ = conn.execute(
            "UPDATE topics SET has_swarm = 1 WHERE id = ?1",
            [&run.topic_id],
        );
    }
    Ok(())
}

pub fn get_swarm_run(conn: &Connection, id: &str) -> Result<Option<SwarmRunRow>, DbError> {
    conn.query_row(
        "SELECT id, topic_id, provider_id, provider_kind, model, status, depth, parent_run_id,
                shock_hour, token_budget, tokens_used, usage_estimated, started_at_ms,
                completed_at_ms, duration_ms, payload_json, error_code, error_message
         FROM swarm_runs WHERE id = ?1",
        [id],
        row_to_swarm,
    )
    .optional()
    .map_err(DbError::from_sqlite)
}

pub fn list_swarm_runs(
    conn: &Connection,
    topic_id: Option<&str>,
    limit: usize,
) -> Result<Vec<SwarmRunRow>, DbError> {
    let cap = i64::try_from(limit.clamp(1, 100)).unwrap_or(30);
    if let Some(tid) = topic_id.filter(|s| !s.trim().is_empty()) {
        let mut stmt = conn.prepare(
            "SELECT id, topic_id, provider_id, provider_kind, model, status, depth, parent_run_id,
                    shock_hour, token_budget, tokens_used, usage_estimated, started_at_ms,
                    completed_at_ms, duration_ms, payload_json, error_code, error_message
             FROM swarm_runs WHERE topic_id = ?1 ORDER BY started_at_ms DESC LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![tid.trim(), cap], row_to_swarm)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        return Ok(out);
    }
    let mut stmt = conn.prepare(
        "SELECT id, topic_id, provider_id, provider_kind, model, status, depth, parent_run_id,
                shock_hour, token_budget, tokens_used, usage_estimated, started_at_ms,
                completed_at_ms, duration_ms, payload_json, error_code, error_message
         FROM swarm_runs ORDER BY started_at_ms DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([cap], row_to_swarm)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn delete_swarm_run(conn: &Connection, id: &str) -> Result<bool, DbError> {
    let rows = conn.execute("DELETE FROM swarm_runs WHERE id = ?1", [id])?;
    Ok(rows > 0)
}

/// Synthetic swarm interview record (`swarm_interviews`, SQL-enforced `is_synthetic = 1`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwarmInterviewRow {
    pub id: String,
    pub run_id: String,
    pub cohort_id: String,
    pub cluster_id: String,
    pub question: String,
    pub answer: String,
    pub is_synthetic: bool,
    pub cited_source_ids: Vec<String>,
    pub step_hour: i64,
    pub model: String,
    pub tokens_used: Option<i64>,
    pub usage_estimated: Option<bool>,
    pub token_budget: Option<i64>,
    pub created_at_ms: i64,
}

pub fn insert_swarm_interview(conn: &Connection, row: &SwarmInterviewRow) -> Result<(), DbError> {
    let cited_json =
        serde_json::to_string(&row.cited_source_ids).unwrap_or_else(|_| "[]".to_string());
    // Hard invariant: swarm interviews are always synthetic (`is_synthetic = 1`).
    conn.execute(
        "INSERT INTO swarm_interviews (
            id, run_id, cohort_id, cluster_id, question, answer, is_synthetic,
            cited_source_ids_json, step_hour, model, tokens_used, usage_estimated,
            token_budget, created_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        params![
            row.id,
            row.run_id,
            row.cohort_id,
            row.cluster_id,
            row.question,
            row.answer,
            cited_json,
            row.step_hour,
            row.model,
            row.tokens_used,
            row.usage_estimated.map(i64::from),
            row.token_budget,
            row.created_at_ms,
        ],
    )?;
    Ok(())
}

pub fn list_swarm_interviews(
    conn: &Connection,
    run_id: &str,
    cohort_id: Option<&str>,
) -> Result<Vec<SwarmInterviewRow>, DbError> {
    let mapper = |r: &rusqlite::Row<'_>| -> rusqlite::Result<SwarmInterviewRow> {
        let cited_raw: String = r.get(7)?;
        Ok(SwarmInterviewRow {
            id: r.get(0)?,
            run_id: r.get(1)?,
            cohort_id: r.get(2)?,
            cluster_id: r.get(3)?,
            question: r.get(4)?,
            answer: r.get(5)?,
            is_synthetic: r.get::<_, i64>(6)? != 0,
            cited_source_ids: serde_json::from_str(&cited_raw).unwrap_or_default(),
            step_hour: r.get(8)?,
            model: r.get(9)?,
            tokens_used: r.get(10)?,
            usage_estimated: r.get::<_, Option<i64>>(11)?.map(|v| v != 0),
            token_budget: r.get(12)?,
            created_at_ms: r.get(13)?,
        })
    };
    if let Some(cid) = cohort_id.filter(|s| !s.trim().is_empty()) {
        let mut stmt = conn.prepare(
            "SELECT id, run_id, cohort_id, cluster_id, question, answer, is_synthetic,
                    cited_source_ids_json, step_hour, model, tokens_used, usage_estimated,
                    token_budget, created_at_ms
             FROM swarm_interviews WHERE run_id = ?1 AND cohort_id = ?2 ORDER BY created_at_ms ASC",
        )?;
        let rows = stmt.query_map(params![run_id, cid.trim()], mapper)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        return Ok(out);
    }
    let mut stmt = conn.prepare(
        "SELECT id, run_id, cohort_id, cluster_id, question, answer, is_synthetic,
                cited_source_ids_json, step_hour, model, tokens_used, usage_estimated,
                token_budget, created_at_ms
         FROM swarm_interviews WHERE run_id = ?1 ORDER BY created_at_ms ASC",
    )?;
    let rows = stmt.query_map([run_id], mapper)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn clear_swarm_interviews(
    conn: &Connection,
    run_id: &str,
    cohort_id: Option<&str>,
) -> Result<bool, DbError> {
    let rows = if let Some(cid) = cohort_id.filter(|s| !s.trim().is_empty()) {
        conn.execute(
            "DELETE FROM swarm_interviews WHERE run_id = ?1 AND cohort_id = ?2",
            params![run_id, cid.trim()],
        )?
    } else {
        conn.execute("DELETE FROM swarm_interviews WHERE run_id = ?1", [run_id])?
    };
    Ok(rows > 0)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FailedInterviewUsageRow {
    pub id: String,
    pub run_id: String,
    pub cohort_id: String,
    pub tokens: i64,
    pub estimated: bool,
    pub budget: i64,
    pub created_at_ms: i64,
}

pub fn record_failed_interview_usage(
    conn: &Connection,
    row: &FailedInterviewUsageRow,
) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO interview_failed_usage (id, run_id, cohort_id, tokens, estimated, budget, created_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            row.id,
            row.run_id,
            row.cohort_id,
            row.tokens,
            i64::from(row.estimated),
            row.budget,
            row.created_at_ms
        ],
    )?;
    Ok(())
}

pub fn list_failed_interview_usage(
    conn: &Connection,
    run_id: &str,
    cohort_id: Option<&str>,
) -> Result<Vec<FailedInterviewUsageRow>, DbError> {
    let mapper = |r: &rusqlite::Row<'_>| -> rusqlite::Result<FailedInterviewUsageRow> {
        Ok(FailedInterviewUsageRow {
            id: r.get(0)?,
            run_id: r.get::<_, Option<String>>(1)?.unwrap_or_default(),
            cohort_id: r.get::<_, Option<String>>(2)?.unwrap_or_default(),
            tokens: r.get::<_, Option<i64>>(3)?.unwrap_or(0),
            estimated: r.get::<_, Option<i64>>(4)?.unwrap_or(0) != 0,
            budget: r.get::<_, Option<i64>>(5)?.unwrap_or(0),
            created_at_ms: r.get::<_, Option<i64>>(6)?.unwrap_or(0),
        })
    };
    if let Some(cid) = cohort_id.filter(|s| !s.trim().is_empty()) {
        let mut stmt = conn.prepare(
            "SELECT id, run_id, cohort_id, tokens, estimated, budget, created_at_ms
             FROM interview_failed_usage WHERE run_id = ?1 AND cohort_id = ?2 ORDER BY created_at_ms DESC",
        )?;
        let rows = stmt.query_map(params![run_id, cid.trim()], mapper)?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        return Ok(out);
    }
    let mut stmt = conn.prepare(
        "SELECT id, run_id, cohort_id, tokens, estimated, budget, created_at_ms
         FROM interview_failed_usage WHERE run_id = ?1 ORDER BY created_at_ms DESC",
    )?;
    let rows = stmt.query_map([run_id], mapper)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Text embedding cache (`text_embeddings_cache`, regenerable & excluded from Backup v4).
pub fn get_cached_embedding(
    conn: &Connection,
    text_hash: &str,
    model: &str,
    now_ms: i64,
) -> Result<Option<Vec<f32>>, DbError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT vector_json FROM text_embeddings_cache WHERE text_hash = ?1 AND model = ?2",
            params![text_hash, model],
            |r| r.get(0),
        )
        .optional()?;
    if let Some(json) = raw {
        let _ = conn.execute(
            "UPDATE text_embeddings_cache SET last_used_at_ms = ?2 WHERE text_hash = ?1",
            params![text_hash, now_ms],
        );
        let parsed: Vec<f32> = serde_json::from_str(&json).unwrap_or_default();
        if !parsed.is_empty() {
            return Ok(Some(parsed));
        }
    }
    Ok(None)
}

pub fn put_cached_embedding(
    conn: &Connection,
    text_hash: &str,
    model: &str,
    vector: &[f32],
    now_ms: i64,
) -> Result<(), DbError> {
    let vector_json = serde_json::to_string(vector).unwrap_or_else(|_| "[]".to_string());
    let dims = i64::try_from(vector.len()).unwrap_or(0);
    conn.execute(
        "INSERT INTO text_embeddings_cache (text_hash, model, vector_json, dimensions, created_at_ms, last_used_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?5)
         ON CONFLICT(text_hash) DO UPDATE SET
           model = excluded.model,
           vector_json = excluded.vector_json,
           dimensions = excluded.dimensions,
           last_used_at_ms = excluded.last_used_at_ms",
        params![text_hash, model, vector_json, dims, now_ms],
    )?;
    Ok(())
}

pub fn clear_embeddings_cache(conn: &Connection) -> Result<usize, DbError> {
    let rows = conn.execute("DELETE FROM text_embeddings_cache", [])?;
    Ok(rows)
}

/// Startup self-healing: mark any lingering `running` AI/sync rows as `aborted`.
pub fn heal_interrupted_runs(conn: &Connection) -> Result<usize, DbError> {
    let mut total = 0_usize;
    total += conn.execute(
        "UPDATE debate_runs SET status = 'aborted', error_code = COALESCE(error_code, 'aborted') WHERE status = 'running'",
        [],
    )?;
    total += conn.execute(
        "UPDATE swarm_runs SET status = 'aborted', error_code = COALESCE(error_code, 'aborted') WHERE status = 'running'",
        [],
    )?;
    total += conn.execute(
        "UPDATE dossier_drafts SET status = 'aborted', error_code = COALESCE(error_code, 'aborted') WHERE status = 'running'",
        [],
    )?;
    total += conn.execute(
        "UPDATE copilot_messages SET status = 'aborted', error_code = COALESCE(error_code, 'aborted') WHERE status = 'running'",
        [],
    )?;
    total += conn.execute(
        "UPDATE local_sync_runs SET status = 'aborted', error_message = COALESCE(error_message, 'aborted') WHERE status = 'running'",
        [],
    )?;
    Ok(total)
}
