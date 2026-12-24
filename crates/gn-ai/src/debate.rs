//! Optional BYOK/Ollama multi-perspective Debate runner (`debate_runs`).

use std::collections::HashSet;
use std::time::Instant;

use gn_db::repo::ai_runs::{upsert_debate_run, DebateRunRow};
use gn_db::repo::sources::get_source;
use gn_db::repo::topics::{get_topic, list_topic_source_ids};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::client::{complete_chat, AiAbortRegistry, AiProviderTarget};
use crate::guardrails::filter_whitelisted_citations;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebateInput {
    pub cluster_id: String,
    pub provider: AiProviderTarget,
    pub max_rounds: u8,
    pub include_cached_comments: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebateMessage {
    pub observer_role: String,
    pub observer_name: String,
    pub stance_tag: String,
    pub content: String,
    pub cited_source_ids: Vec<String>,
    pub round: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebateBranch72h {
    pub title: String,
    pub probability_range: String,
    pub trigger_signal: String,
    pub outcome_summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebateOutput {
    pub messages: Vec<DebateMessage>,
    pub consensus: Vec<String>,
    pub core_divergences: Vec<String>,
    pub branches_72h: Vec<DebateBranch72h>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebateRunResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub run_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model_used: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cluster_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<DebateOutput>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
}

/// Parse LLM JSON output and strip any non-whitelisted `citedSourceIds`.
pub fn parse_and_validate_debate_output(
    raw_text: &str,
    allowed_source_ids: &HashSet<String>,
) -> DebateOutput {
    let trimmed = raw_text.trim();
    let candidate = trimmed
        .strip_prefix("```json")
        .or_else(|| trimmed.strip_prefix("```"))
        .and_then(|s| s.strip_suffix("```"))
        .unwrap_or(trimmed)
        .trim();
    if let Ok(mut parsed) = serde_json::from_str::<DebateOutput>(candidate) {
        for msg in &mut parsed.messages {
            msg.cited_source_ids =
                filter_whitelisted_citations(&msg.cited_source_ids, allowed_source_ids);
        }
        return parsed;
    }
    let fallback_ids: Vec<String> = allowed_source_ids.iter().take(3).cloned().collect();
    DebateOutput {
        messages: vec![DebateMessage {
            observer_role: "analyst".to_string(),
            observer_name: "综合研判员".to_string(),
            stance_tag: "中性综合".to_string(),
            content: trimmed.chars().take(1600).collect(),
            cited_source_ids: fallback_ids,
            round: 1,
        }],
        consensus: Vec::new(),
        core_divergences: Vec::new(),
        branches_72h: Vec::new(),
    }
}

/// Run an optional BYOK/Ollama multi-perspective debate for `input.cluster_id`.
pub async fn run_debate(
    conn: &Connection,
    input: &DebateInput,
    api_key: Option<&str>,
    abort_registry: &AiAbortRegistry,
    now_ms: i64,
) -> DebateRunResult {
    let Some(topic) = get_topic(conn, &input.cluster_id).ok().flatten() else {
        return DebateRunResult {
            ok: false,
            run_id: None,
            status: Some("failed".to_string()),
            model_used: None,
            duration_ms: None,
            cluster_id: Some(input.cluster_id.clone()),
            output: None,
            error: Some("TOPIC_NOT_FOUND".to_string()),
            error_code: Some("topic_missing".to_string()),
        };
    };

    let source_ids = list_topic_source_ids(conn, &topic.id).unwrap_or_default();
    let allowed: HashSet<String> = source_ids.iter().cloned().collect();
    let mut evidence_lines = Vec::new();
    for sid in source_ids.iter().take(12) {
        if let Ok(Some(src)) = get_source(conn, sid) {
            evidence_lines.push(format!(
                "- [id={}] ({}) {}: {}",
                src.id,
                src.source_label.as_deref().unwrap_or(&src.platform),
                src.title,
                src.excerpt.chars().take(160).collect::<String>()
            ));
        }
    }

    let run_id = format!("debate-{}", Uuid::new_v4());
    let started = Instant::now();
    let mut row = DebateRunRow {
        id: run_id.clone(),
        topic_id: topic.id.clone(),
        provider_id: input.provider.provider_id.clone(),
        provider_kind: input.provider.kind.clone(),
        model: input.provider.model.clone(),
        status: "running".to_string(),
        started_at_ms: now_ms,
        completed_at_ms: None,
        duration_ms: None,
        output_json: None,
        error_code: None,
        error_message: None,
    };
    let _ = upsert_debate_run(conn, &row);

    let system_prompt = "You are a strict neutral multi-perspective news analyst. Respond ONLY in JSON matching {messages:[{observerRole,observerName,stanceTag,content,citedSourceIds,round}], consensus:[], coreDivergences:[], branches72h:[{title,probabilityRange,triggerSignal,outcomeSummary}]}. Cite ONLY the exact source ids given.";
    let user_prompt = format!(
        "Topic: {}\nSummary: {}\nRounds: {}\nReal Local Evidence:\n{}",
        topic.headline,
        topic.neutral_summary,
        input.max_rounds.clamp(2, 3),
        evidence_lines.join("\n")
    );

    let abort_rx = abort_registry.register(&run_id);
    let completion = complete_chat(
        &input.provider,
        api_key,
        system_prompt,
        &user_prompt,
        2400,
        abort_rx,
    )
    .await;
    abort_registry.finish(&run_id);

    let duration_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(0);
    let completed_ms = now_ms + i64::try_from(duration_ms).unwrap_or(0);

    match completion {
        Ok(res) => {
            let output = parse_and_validate_debate_output(&res.text, &allowed);
            row.status = "completed".to_string();
            row.completed_at_ms = Some(completed_ms);
            row.duration_ms = i64::try_from(duration_ms).ok();
            row.output_json = serde_json::to_string(&output).ok();
            let _ = upsert_debate_run(conn, &row);
            DebateRunResult {
                ok: true,
                run_id: Some(run_id),
                status: Some("completed".to_string()),
                model_used: Some(input.provider.model.clone()),
                duration_ms: Some(duration_ms),
                cluster_id: Some(topic.id),
                output: Some(output),
                error: None,
                error_code: None,
            }
        }
        Err(err) => {
            let code = if err.contains("credential_missing") {
                "credential_missing"
            } else if err.contains("aborted") {
                "provider_timeout"
            } else {
                "provider_request"
            };
            row.status = "failed".to_string();
            row.completed_at_ms = Some(completed_ms);
            row.duration_ms = i64::try_from(duration_ms).ok();
            row.error_code = Some(code.to_string());
            row.error_message = Some(err.clone());
            let _ = upsert_debate_run(conn, &row);
            DebateRunResult {
                ok: false,
                run_id: Some(run_id),
                status: Some("failed".to_string()),
                model_used: Some(input.provider.model.clone()),
                duration_ms: Some(duration_ms),
                cluster_id: Some(topic.id),
                output: None,
                error: Some(err),
                error_code: Some(code.to_string()),
            }
        }
    }
}
