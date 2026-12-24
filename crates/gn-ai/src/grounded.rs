//! Optional BYOK/Ollama Grounded Copilot Q&A, Dossier AI Outline/Fact-Check,
//! and Comment Viewpoint Synthesis — all strictly token-budgeted and `[S1]..[Sn]`
//! citation-whitelisted.

use std::collections::HashSet;
use std::time::Instant;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::client::{complete_chat, AiAbortRegistry, AiProviderTarget};
use crate::guardrails::{
    check_token_budget, estimate_tokens, extract_whitelisted_anchors, sanitize_citation_anchors,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroundedEvidenceItem {
    pub anchor: String, // "S1", "S2", ...
    pub title: String,
    pub excerpt: String,
    pub source_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroundedAiResult {
    pub ok: bool,
    pub content: String,
    pub cited_anchors: Vec<String>,
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
    pub usage_estimated: bool,
    pub duration_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_message: Option<String>,
}

/// Run a grounded BYOK/Ollama answer strictly restricted to `[S1]..[Sn]` evidence items.
#[allow(clippy::too_many_arguments)]
pub async fn run_grounded_synthesis(
    abort_key: &str,
    instruction: &str,
    query: &str,
    evidence: &[GroundedEvidenceItem],
    target: &AiProviderTarget,
    api_key: Option<&str>,
    token_budget: u32,
    abort_registry: &AiAbortRegistry,
) -> GroundedAiResult {
    let started = Instant::now();
    let allowed: HashSet<String> = evidence.iter().map(|e| e.anchor.clone()).collect();
    let evidence_block = evidence
        .iter()
        .map(|e| {
            format!(
                "[{}] ({}) {}: {}",
                e.anchor,
                e.source_label.as_deref().unwrap_or("local"),
                e.title,
                e.excerpt.chars().take(240).collect::<String>()
            )
        })
        .collect::<Vec<_>>()
        .join("\n");

    let system_prompt = format!(
        "{instruction}\nCite ONLY the provided anchors like [S1], [S2]. Never invent facts or anchor IDs outside the evidence list."
    );
    let user_prompt = format!("Request: {query}\n\nEvidence:\n{evidence_block}");
    let prompt_est = estimate_tokens(&system_prompt) + estimate_tokens(&user_prompt);
    let budget = token_budget.clamp(1000, 16_000);
    if let Err(err) = check_token_budget(0, prompt_est + 400, budget) {
        return GroundedAiResult {
            ok: false,
            content: String::new(),
            cited_anchors: Vec::new(),
            prompt_tokens: 0,
            completion_tokens: 0,
            usage_estimated: true,
            duration_ms: 0,
            error_code: Some("budget_exhausted".to_string()),
            error_message: Some(err),
        };
    }

    let abort_rx = abort_registry.register(abort_key);
    let max_out = budget.saturating_sub(prompt_est).clamp(256, 2000);
    let res = complete_chat(
        target,
        api_key,
        &system_prompt,
        &user_prompt,
        max_out,
        abort_rx,
    )
    .await;
    abort_registry.finish(abort_key);

    let duration_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(0);
    match res {
        Ok(comp) => {
            let cleaned = sanitize_citation_anchors(&comp.text, &allowed);
            let cited_anchors = extract_whitelisted_anchors(&cleaned, &allowed);
            GroundedAiResult {
                ok: true,
                content: cleaned,
                cited_anchors,
                prompt_tokens: comp.prompt_tokens,
                completion_tokens: comp.completion_tokens,
                usage_estimated: comp.usage_estimated,
                duration_ms,
                error_code: None,
                error_message: None,
            }
        }
        Err(err) => GroundedAiResult {
            ok: false,
            content: String::new(),
            cited_anchors: Vec::new(),
            prompt_tokens: 0,
            completion_tokens: 0,
            usage_estimated: true,
            duration_ms,
            error_code: Some(if err.contains("aborted") {
                "aborted".to_string()
            } else if err.contains("credential_missing") {
                "credential_missing".to_string()
            } else {
                "provider_request".to_string()
            }),
            error_message: Some(err),
        },
    }
}

/// Build the structured JSON payload expected by comment viewpoint synthesis.
#[must_use]
pub fn format_comment_synthesis_response(res: &GroundedAiResult, target_label: &str) -> Value {
    json!({
        "ok": res.ok,
        "status": if res.ok { "completed" } else { "failed" },
        "errorCode": res.error_code,
        "errorMessage": res.error_message,
        "disclaimer": format!("以下观点提炼基于「{target_label}」已缓存的公开网友评论生成，仅供参考，不代表事实定论或本应用立场。"),
        "summary": res.content,
        "viewpoints": [],
        "citations": res.cited_anchors,
        "citedCommentIds": res.cited_anchors,
        "promptTokens": res.prompt_tokens,
        "completionTokens": res.completion_tokens,
        "usageEstimated": res.usage_estimated,
        "durationMs": res.duration_ms
    })
}
