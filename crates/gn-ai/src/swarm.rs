//! Optional BYOK/Ollama Trend Simulation & Synthetic Cohort Interviews.
//!
//! Hard guardrail: EVERY simulation brief and cohort interview MUST carry
//! `模拟推演 · 非真实发言` and persist `is_synthetic = 1`.

use std::collections::HashSet;
use std::time::Instant;

use gn_db::repo::ai_runs::{
    get_swarm_run, insert_swarm_interview, upsert_swarm_run, SwarmInterviewRow, SwarmRunRow,
};
use gn_db::repo::sources::get_source;
use gn_db::repo::topics::{get_topic, list_topic_source_ids};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::client::{complete_chat, AiAbortRegistry, AiProviderTarget};
use crate::guardrails::{
    check_token_budget, ensure_synthetic_banner, estimate_tokens, filter_whitelisted_citations,
    SYNTHETIC_SIMULATION_LABEL,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwarmRunInput {
    pub cluster_id: String,
    pub provider: AiProviderTarget,
    pub depth: String, // "quick" | "standard" | "deep"
    pub token_budget: u32,
    pub parent_run_id: Option<String>,
    pub shock_hour: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwarmRunOutcome {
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
    pub doc: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tokens_used: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub token_budget: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usage_estimated: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwarmInterviewInput {
    pub cluster_id: String,
    pub run_id: String,
    pub cohort_id: String,
    pub question: String,
    pub step_hour: i64,
    pub provider: AiProviderTarget,
    pub token_budget: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwarmInterviewOutcome {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cited_source_ids: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model_used: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tokens_used: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usage_estimated: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
}

fn anchors_for_depth(depth: &str) -> Vec<i64> {
    match depth.trim() {
        "quick" => vec![0, 24, 72],
        "deep" => vec![0, 6, 12, 24, 48, 72],
        _ => vec![0, 12, 24, 48, 72],
    }
}

/// Run a synthetic trend simulation with hard token budget & mandatory synthetic disclaimer.
pub async fn run_swarm(
    conn: &Connection,
    input: &SwarmRunInput,
    api_key: Option<&str>,
    abort_registry: &AiAbortRegistry,
    now_ms: i64,
) -> SwarmRunOutcome {
    let Some(topic) = get_topic(conn, &input.cluster_id).ok().flatten() else {
        return SwarmRunOutcome {
            ok: false,
            run_id: None,
            status: Some("failed".to_string()),
            model_used: None,
            duration_ms: None,
            cluster_id: Some(input.cluster_id.clone()),
            doc: None,
            tokens_used: None,
            token_budget: Some(input.token_budget),
            usage_estimated: None,
            error: Some("TOPIC_NOT_FOUND".to_string()),
            error_code: Some("topic_missing".to_string()),
        };
    };

    let budget = input.token_budget.clamp(1000, 32_000);
    let source_ids = list_topic_source_ids(conn, &topic.id).unwrap_or_default();
    let mut evidence_lines = Vec::new();
    for sid in source_ids.iter().take(10) {
        if let Ok(Some(src)) = get_source(conn, sid) {
            evidence_lines.push(format!("- [{}] {}", src.id, src.title));
        }
    }

    let system_prompt = format!(
        "You are a trend simulation engine. ALL simulated perspectives are synthetic and MUST be labeled `{SYNTHETIC_SIMULATION_LABEL}`. Never claim simulated voices are real people."
    );
    let user_prompt = format!(
        "Simulate 72h discourse evolution (depth={}) for topic: {}\nEvidence:\n{}\nOutput a concise Chinese brief and 2 falsifiable 72h predictions.",
        input.depth,
        topic.headline,
        evidence_lines.join("\n")
    );
    let prompt_est = estimate_tokens(&system_prompt) + estimate_tokens(&user_prompt);
    if let Err(err) = check_token_budget(0, prompt_est + 600, budget) {
        return SwarmRunOutcome {
            ok: false,
            run_id: None,
            status: Some("failed".to_string()),
            model_used: Some(input.provider.model.clone()),
            duration_ms: Some(0),
            cluster_id: Some(topic.id),
            doc: None,
            tokens_used: Some(0),
            token_budget: Some(budget),
            usage_estimated: Some(true),
            error: Some(err),
            error_code: Some("budget_exhausted".to_string()),
        };
    }

    let run_id = format!("swarm-{}", Uuid::new_v4());
    let started = Instant::now();
    let mut row = SwarmRunRow {
        id: run_id.clone(),
        topic_id: topic.id.clone(),
        provider_id: input.provider.provider_id.clone(),
        provider_kind: input.provider.kind.clone(),
        model: input.provider.model.clone(),
        status: "running".to_string(),
        depth: input.depth.clone(),
        parent_run_id: input.parent_run_id.clone(),
        shock_hour: input.shock_hour,
        token_budget: i64::from(budget),
        tokens_used: 0,
        usage_estimated: false,
        started_at_ms: now_ms,
        completed_at_ms: None,
        duration_ms: None,
        payload_json: None,
        error_code: None,
        error_message: None,
    };
    let _ = upsert_swarm_run(conn, &row);

    let abort_rx = abort_registry.register(&run_id);
    let completion = complete_chat(
        &input.provider,
        api_key,
        &system_prompt,
        &user_prompt,
        1800,
        abort_rx,
    )
    .await;
    abort_registry.finish(&run_id);

    let duration_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(0);
    let completed_ms = now_ms + i64::try_from(duration_ms).unwrap_or(0);

    match completion {
        Ok(res) => {
            let total_tokens = res.prompt_tokens.saturating_add(res.completion_tokens);
            let brief = ensure_synthetic_banner(&res.text);
            let anchors = anchors_for_depth(&input.depth);
            let doc = json!({
                "isSynthetic": true,
                "disclaimer": SYNTHETIC_SIMULATION_LABEL,
                "anchors": anchors,
                "brief": brief,
                "seed": {
                    "cohorts": [
                        { "id": "c-industry", "name": "行业观察者（模拟）", "regionFocus": "global", "sharePercent": 50, "avgSentiment": 0.0, "dominantNarrative": topic.headline },
                        { "id": "c-public", "name": "公众讨论层（模拟）", "regionFocus": "cn", "sharePercent": 50, "avgSentiment": 0.0, "dominantNarrative": topic.neutral_summary }
                    ],
                    "variables": [],
                    "anchorSummary": topic.neutral_summary,
                    "anchorPolarization": 0.3,
                    "bilingual": { "hasBoth": false, "cnAvg": 0.0, "enAvg": 0.0, "gapScore": 0.0 }
                },
                "timeline": [],
                "steps": [],
                "predictions": []
            });
            row.status = "completed".to_string();
            row.tokens_used = i64::from(total_tokens);
            row.usage_estimated = res.usage_estimated;
            row.completed_at_ms = Some(completed_ms);
            row.duration_ms = i64::try_from(duration_ms).ok();
            row.payload_json = serde_json::to_string(&doc).ok();
            let _ = upsert_swarm_run(conn, &row);
            SwarmRunOutcome {
                ok: true,
                run_id: Some(run_id),
                status: Some("completed".to_string()),
                model_used: Some(input.provider.model.clone()),
                duration_ms: Some(duration_ms),
                cluster_id: Some(topic.id),
                doc: Some(doc),
                tokens_used: Some(total_tokens),
                token_budget: Some(budget),
                usage_estimated: Some(res.usage_estimated),
                error: None,
                error_code: None,
            }
        }
        Err(err) => {
            let status = if err.contains("aborted") {
                "aborted"
            } else {
                "failed"
            };
            let code = if err.contains("credential_missing") {
                "credential_missing"
            } else if err.contains("aborted") {
                "aborted"
            } else {
                "provider_request"
            };
            row.status = status.to_string();
            row.completed_at_ms = Some(completed_ms);
            row.duration_ms = i64::try_from(duration_ms).ok();
            row.error_code = Some(code.to_string());
            row.error_message = Some(err.clone());
            let _ = upsert_swarm_run(conn, &row);
            SwarmRunOutcome {
                ok: false,
                run_id: Some(run_id),
                status: Some(status.to_string()),
                model_used: Some(input.provider.model.clone()),
                duration_ms: Some(duration_ms),
                cluster_id: Some(topic.id),
                doc: None,
                tokens_used: Some(0),
                token_budget: Some(budget),
                usage_estimated: Some(true),
                error: Some(err),
                error_code: Some(code.to_string()),
            }
        }
    }
}

/// Ask a synthetic cohort inside an existing swarm run (strictly `is_synthetic = 1` + banner).
pub async fn run_swarm_interview(
    conn: &Connection,
    input: &SwarmInterviewInput,
    api_key: Option<&str>,
    abort_registry: &AiAbortRegistry,
    now_ms: i64,
) -> SwarmInterviewOutcome {
    if get_swarm_run(conn, &input.run_id).ok().flatten().is_none() {
        return SwarmInterviewOutcome {
            ok: false,
            id: None,
            answer: None,
            cited_source_ids: None,
            model_used: None,
            tokens_used: None,
            usage_estimated: None,
            error: Some("SWARM_RUN_NOT_FOUND".to_string()),
            error_code: Some("run_not_ready".to_string()),
        };
    }

    let source_ids = list_topic_source_ids(conn, &input.cluster_id).unwrap_or_default();
    let allowed: HashSet<String> = source_ids.iter().cloned().collect();
    let key = format!("interview:{}:{}", input.run_id, input.cohort_id);
    let abort_rx = abort_registry.register(&key);

    let system_prompt = format!(
        "You are role-playing synthetic cohort `{}` for a news simulation. Always prefix with `{SYNTHETIC_SIMULATION_LABEL}`.",
        input.cohort_id
    );
    let completion = complete_chat(
        &input.provider,
        api_key,
        &system_prompt,
        &input.question,
        900,
        abort_rx,
    )
    .await;
    abort_registry.finish(&key);

    match completion {
        Ok(res) => {
            let total_tokens = res.prompt_tokens.saturating_add(res.completion_tokens);
            let answer = ensure_synthetic_banner(&res.text);
            let cited = filter_whitelisted_citations(
                &source_ids.iter().take(3).cloned().collect::<Vec<_>>(),
                &allowed,
            );
            let id = format!("swi-{}", Uuid::new_v4());
            let row = SwarmInterviewRow {
                id: id.clone(),
                run_id: input.run_id.clone(),
                cohort_id: input.cohort_id.clone(),
                cluster_id: input.cluster_id.clone(),
                question: input.question.clone(),
                answer: answer.clone(),
                is_synthetic: true,
                cited_source_ids: cited.clone(),
                step_hour: input.step_hour,
                model: input.provider.model.clone(),
                tokens_used: Some(i64::from(total_tokens)),
                usage_estimated: Some(res.usage_estimated),
                token_budget: Some(i64::from(input.token_budget)),
                created_at_ms: now_ms,
            };
            let _ = insert_swarm_interview(conn, &row);
            SwarmInterviewOutcome {
                ok: true,
                id: Some(id),
                answer: Some(answer),
                cited_source_ids: Some(cited),
                model_used: Some(input.provider.model.clone()),
                tokens_used: Some(total_tokens),
                usage_estimated: Some(res.usage_estimated),
                error: None,
                error_code: None,
            }
        }
        Err(err) => SwarmInterviewOutcome {
            ok: false,
            id: None,
            answer: None,
            cited_source_ids: None,
            model_used: Some(input.provider.model.clone()),
            tokens_used: Some(0),
            usage_estimated: Some(true),
            error: Some(err.clone()),
            error_code: Some(if err.contains("aborted") {
                "aborted".to_string()
            } else {
                "provider_request".to_string()
            }),
        },
    }
}
