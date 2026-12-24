#![forbid(unsafe_code)]
//! Strictly optional BYOK / Ollama AI enhancement crate for GlassNews Rust v2.
//!
//! Zero-AI First architectural invariant:
//! - `gn-intel` MUST NEVER depend on `gn-ai`.
//! - All synthetic simulations & interviews enforce `模拟推演 · 非真实发言` and `is_synthetic = 1`.
//! - All grounded runners enforce hard token budgets, `[S1]..[Sn]` citation whitelists,
//!   and explicit cancellation (`AiAbortRegistry`).

pub mod client;
pub mod debate;
pub mod embedding;
pub mod grounded;
pub mod guardrails;
pub mod swarm;

pub use client::{
    complete_chat, probe_ollama, probe_provider_models, validate_provider_base_url,
    AiAbortRegistry, AiCompletionResult, AiProviderTarget, OllamaProbeResult,
};
pub use debate::{
    parse_and_validate_debate_output, run_debate, DebateBranch72h, DebateInput, DebateMessage,
    DebateOutput, DebateRunResult,
};
pub use embedding::{
    cosine_similarity, evaluate_gray_zone_pair, EmbeddingRerankConfig, EmbeddingRerankOutcome,
};
pub use grounded::{
    format_comment_synthesis_response, run_grounded_synthesis, GroundedAiResult,
    GroundedEvidenceItem,
};
pub use guardrails::{
    check_token_budget, ensure_synthetic_banner, estimate_tokens, extract_whitelisted_anchors,
    filter_whitelisted_citations, redact_provider_error, sanitize_citation_anchors,
    SYNTHETIC_SIMULATION_LABEL,
};
pub use swarm::{
    run_swarm, run_swarm_interview, SwarmInterviewInput, SwarmInterviewOutcome, SwarmRunInput,
    SwarmRunOutcome,
};
