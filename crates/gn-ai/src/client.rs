//! Strictly optional BYOK (`openai-compatible`, `anthropic`) & local `ollama` HTTP client,
//! model/Ollama probes, and in-flight cancellation registry.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use gn_domain::parse_public_url_syntax;
use reqwest::header::{AUTHORIZATION, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::watch;
use url::Url;

use crate::guardrails::{estimate_tokens, redact_provider_error};

const AI_REQUEST_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderTarget {
    pub provider_id: String,
    pub kind: String, // "openai-compatible" | "anthropic" | "ollama"
    pub base_url: String,
    pub model: String,
}

#[derive(Debug, Clone)]
pub struct AiCompletionResult {
    pub text: String,
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
    pub usage_estimated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaProbeResult {
    pub ok: bool,
    pub models: Vec<String>,
    pub latency_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Thread-safe cancellation registry (`AbortSignal` equivalent) keyed by run/session ID.
#[derive(Debug, Default, Clone)]
pub struct AiAbortRegistry {
    channels: Arc<Mutex<HashMap<String, watch::Sender<bool>>>>,
}

impl AiAbortRegistry {
    #[must_use]
    pub fn register(&self, key: &str) -> watch::Receiver<bool> {
        let (tx, rx) = watch::channel(false);
        if let Ok(mut guard) = self.channels.lock() {
            guard.insert(key.to_string(), tx);
        }
        rx
    }

    pub fn abort(&self, key: &str) -> bool {
        if let Ok(mut guard) = self.channels.lock() {
            if let Some(tx) = guard.remove(key) {
                let _ = tx.send(true);
                return true;
            }
        }
        false
    }

    pub fn abort_all(&self) -> bool {
        if let Ok(mut guard) = self.channels.lock() {
            let had = !guard.is_empty();
            for (_, tx) in guard.drain() {
                let _ = tx.send(true);
            }
            return had;
        }
        false
    }

    pub fn finish(&self, key: &str) {
        if let Ok(mut guard) = self.channels.lock() {
            guard.remove(key);
        }
    }
}

fn is_loopback_host(host: &str) -> bool {
    matches!(host, "127.0.0.1" | "localhost" | "::1" | "[::1]")
}

/// Validate AI provider base URL: Ollama defaults to loopback (or LAN if explicitly allowed),
/// cloud BYOK requires public `https://` (or `http://` only for loopback local gateways).
pub fn validate_provider_base_url(
    raw: &str,
    kind: &str,
    allow_lan: bool,
) -> Result<String, String> {
    let parsed = Url::parse(raw.trim()).map_err(|e| format!("INVALID_PROVIDER_URL: {e}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("PROVIDER_SCHEME_FORBIDDEN".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("PROVIDER_USERINFO_FORBIDDEN".to_string());
    }
    let host = parsed.host_str().unwrap_or_default();
    if is_loopback_host(host) {
        return Ok(parsed.as_str().trim_end_matches('/').to_string());
    }
    if kind == "ollama" {
        if allow_lan {
            if let Ok(ip) = host.parse::<std::net::Ipv4Addr>() {
                let [a, b, _, _] = ip.octets();
                let is_rfc1918 = a == 10
                    || (a == 172 && (16..=31).contains(&b))
                    || (a == 192 && b == 168)
                    || (a == 100 && (64..=127).contains(&b));
                if is_rfc1918 {
                    return Ok(parsed.as_str().trim_end_matches('/').to_string());
                }
            }
        }
        return Err("OLLAMA_NON_LOOPBACK_BLOCKED".to_string());
    }
    parse_public_url_syntax(parsed.as_str())
        .map_err(|e| format!("PROVIDER_SSRF_BLOCKED: {e}"))?;
    Ok(parsed.as_str().trim_end_matches('/').to_string())
}

/// Probe a local Ollama instance (`GET /api/tags`).
pub async fn probe_ollama(base_url: &str) -> OllamaProbeResult {
    let started = Instant::now();
    let url = match validate_provider_base_url(base_url, "ollama", false) {
        Ok(u) => u,
        Err(err) => {
            return OllamaProbeResult {
                ok: false,
                models: Vec::new(),
                latency_ms: 0,
                error: Some(err),
            };
        }
    };
    let client = match reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(5))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return OllamaProbeResult {
                ok: false,
                models: Vec::new(),
                latency_ms: 0,
                error: Some(e.to_string()),
            };
        }
    };
    match client.get(format!("{url}/api/tags")).send().await {
        Ok(resp) if resp.status().is_success() => {
            let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(0);
            let bytes = resp.bytes().await.unwrap_or_default();
            let json: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
            let models = json
                .get("models")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|m| m.get("name").and_then(Value::as_str).map(ToOwned::to_owned))
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            OllamaProbeResult {
                ok: true,
                models,
                latency_ms,
                error: None,
            }
        }
        Ok(resp) => OllamaProbeResult {
            ok: false,
            models: Vec::new(),
            latency_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(0),
            error: Some(format!("OLLAMA_HTTP_{}", resp.status().as_u16())),
        },
        Err(err) => OllamaProbeResult {
            ok: false,
            models: Vec::new(),
            latency_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(0),
            error: Some(format!("OLLAMA_UNREACHABLE: {err}")),
        },
    }
}

/// Probe models exposed by a BYOK OpenAI-compatible / Ollama / Anthropic endpoint.
pub async fn probe_provider_models(
    kind: &str,
    base_url: &str,
    api_key: Option<&str>,
) -> OllamaProbeResult {
    if kind == "ollama" {
        return probe_ollama(base_url).await;
    }
    let started = Instant::now();
    let url = match validate_provider_base_url(base_url, kind, false) {
        Ok(u) => u,
        Err(err) => {
            return OllamaProbeResult {
                ok: false,
                models: Vec::new(),
                latency_ms: 0,
                error: Some(err),
            };
        }
    };
    let client = match reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return OllamaProbeResult {
                ok: false,
                models: Vec::new(),
                latency_ms: 0,
                error: Some(e.to_string()),
            };
        }
    };
    let mut req = client.get(format!("{url}/models"));
    if let Some(key) = api_key.map(str::trim).filter(|s| !s.is_empty()) {
        if kind == "anthropic" {
            req = req
                .header("x-api-key", key)
                .header("anthropic-version", "2023-06-01");
        } else {
            req = req.header(AUTHORIZATION, format!("Bearer {key}"));
        }
    }
    match req.send().await {
        Ok(resp) if resp.status().is_success() => {
            let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(0);
            let bytes = resp.bytes().await.unwrap_or_default();
            let json: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
            let models = json
                .get("data")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|m| m.get("id").and_then(Value::as_str).map(ToOwned::to_owned))
                        .take(50)
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            OllamaProbeResult {
                ok: true,
                models,
                latency_ms,
                error: None,
            }
        }
        Ok(resp) => OllamaProbeResult {
            ok: false,
            models: Vec::new(),
            latency_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(0),
            error: Some(format!("PROVIDER_HTTP_{}", resp.status().as_u16())),
        },
        Err(err) => OllamaProbeResult {
            ok: false,
            models: Vec::new(),
            latency_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(0),
            error: Some(redact_provider_error(&err.to_string(), api_key)),
        },
    }
}

/// Execute a single non-streaming chat completion with hard `max_tokens` and cancellation support.
pub async fn complete_chat(
    target: &AiProviderTarget,
    api_key: Option<&str>,
    system_prompt: &str,
    user_prompt: &str,
    max_tokens: u32,
    mut abort_rx: watch::Receiver<bool>,
) -> Result<AiCompletionResult, String> {
    if *abort_rx.borrow() {
        return Err("aborted".to_string());
    }
    let base = validate_provider_base_url(&target.base_url, &target.kind, false)?;
    if target.kind != "ollama"
        && api_key.map(str::trim).filter(|s| !s.is_empty()).is_none()
    {
        return Err("credential_missing".to_string());
    }
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(AI_REQUEST_TIMEOUT)
        .build()
        .map_err(|e| format!("provider_request: {e}"))?;

    let capped_max = max_tokens.clamp(128, 4096);
    let send_fut = async {
        match target.kind.as_str() {
            "anthropic" => {
                let key = api_key.unwrap_or_default().trim();
                let body = json!({
                    "model": target.model,
                    "max_tokens": capped_max,
                    "system": system_prompt,
                    "messages": [{ "role": "user", "content": user_prompt }]
                });
                let resp = client
                    .post(format!("{base}/messages"))
                    .header("x-api-key", key)
                    .header("anthropic-version", "2023-06-01")
                    .header(CONTENT_TYPE, "application/json")
                    .body(body.to_string())
                    .send()
                    .await
                    .map_err(|e| redact_provider_error(&format!("provider_request: {e}"), api_key))?;
                if !resp.status().is_success() {
                    return Err(format!("provider_request: HTTP {}", resp.status().as_u16()));
                }
                let json: Value = serde_json::from_slice(
                    &resp.bytes().await.map_err(|e| e.to_string())?,
                )
                .map_err(|e| format!("invalid_json: {e}"))?;
                let text = json
                    .get("content")
                    .and_then(Value::as_array)
                    .and_then(|a| a.first())
                    .and_then(|c| c.get("text"))
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let prompt_tokens = json
                    .get("usage")
                    .and_then(|u| u.get("input_tokens"))
                    .and_then(Value::as_u64)
                    .and_then(|n| u32::try_from(n).ok());
                let completion_tokens = json
                    .get("usage")
                    .and_then(|u| u.get("output_tokens"))
                    .and_then(Value::as_u64)
                    .and_then(|n| u32::try_from(n).ok());
                let estimated = prompt_tokens.is_none() || completion_tokens.is_none();
                Ok(AiCompletionResult {
                    prompt_tokens: prompt_tokens
                        .unwrap_or_else(|| estimate_tokens(system_prompt) + estimate_tokens(user_prompt)),
                    completion_tokens: completion_tokens.unwrap_or_else(|| estimate_tokens(&text)),
                    usage_estimated: estimated,
                    text,
                })
            }
            "ollama" => {
                let body = json!({
                    "model": target.model,
                    "stream": false,
                    "options": { "num_predict": capped_max },
                    "messages": [
                        { "role": "system", "content": system_prompt },
                        { "role": "user", "content": user_prompt }
                    ]
                });
                let resp = client
                    .post(format!("{base}/api/chat"))
                    .header(CONTENT_TYPE, "application/json")
                    .body(body.to_string())
                    .send()
                    .await
                    .map_err(|e| format!("provider_request: {e}"))?;
                if !resp.status().is_success() {
                    return Err(format!("provider_request: HTTP {}", resp.status().as_u16()));
                }
                let json: Value = serde_json::from_slice(
                    &resp.bytes().await.map_err(|e| e.to_string())?,
                )
                .map_err(|e| format!("invalid_json: {e}"))?;
                let text = json
                    .get("message")
                    .and_then(|m| m.get("content"))
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let prompt_tokens = json
                    .get("prompt_eval_count")
                    .and_then(Value::as_u64)
                    .and_then(|n| u32::try_from(n).ok());
                let completion_tokens = json
                    .get("eval_count")
                    .and_then(Value::as_u64)
                    .and_then(|n| u32::try_from(n).ok());
                let estimated = prompt_tokens.is_none() || completion_tokens.is_none();
                Ok(AiCompletionResult {
                    prompt_tokens: prompt_tokens
                        .unwrap_or_else(|| estimate_tokens(system_prompt) + estimate_tokens(user_prompt)),
                    completion_tokens: completion_tokens.unwrap_or_else(|| estimate_tokens(&text)),
                    usage_estimated: estimated,
                    text,
                })
            }
            _ => {
                let key = api_key.unwrap_or_default().trim();
                let body = json!({
                    "model": target.model,
                    "max_tokens": capped_max,
                    "messages": [
                        { "role": "system", "content": system_prompt },
                        { "role": "user", "content": user_prompt }
                    ]
                });
                let resp = client
                    .post(format!("{base}/chat/completions"))
                    .header(AUTHORIZATION, format!("Bearer {key}"))
                    .header(CONTENT_TYPE, "application/json")
                    .body(body.to_string())
                    .send()
                    .await
                    .map_err(|e| redact_provider_error(&format!("provider_request: {e}"), api_key))?;
                if !resp.status().is_success() {
                    return Err(format!("provider_request: HTTP {}", resp.status().as_u16()));
                }
                let json: Value = serde_json::from_slice(
                    &resp.bytes().await.map_err(|e| e.to_string())?,
                )
                .map_err(|e| format!("invalid_json: {e}"))?;
                let text = json
                    .get("choices")
                    .and_then(Value::as_array)
                    .and_then(|a| a.first())
                    .and_then(|c| c.get("message"))
                    .and_then(|m| m.get("content"))
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let prompt_tokens = json
                    .get("usage")
                    .and_then(|u| u.get("prompt_tokens"))
                    .and_then(Value::as_u64)
                    .and_then(|n| u32::try_from(n).ok());
                let completion_tokens = json
                    .get("usage")
                    .and_then(|u| u.get("completion_tokens"))
                    .and_then(Value::as_u64)
                    .and_then(|n| u32::try_from(n).ok());
                let estimated = prompt_tokens.is_none() || completion_tokens.is_none();
                Ok(AiCompletionResult {
                    prompt_tokens: prompt_tokens
                        .unwrap_or_else(|| estimate_tokens(system_prompt) + estimate_tokens(user_prompt)),
                    completion_tokens: completion_tokens.unwrap_or_else(|| estimate_tokens(&text)),
                    usage_estimated: estimated,
                    text,
                })
            }
        }
    };

    tokio::select! {
        res = send_fut => res,
        _ = abort_rx.changed() => Err("aborted".to_string()),
    }
}
