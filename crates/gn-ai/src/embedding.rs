//! Default-off optional gray-zone Embedding rerank (`text_embeddings_cache`).
//!
//! Hard guardrail:
//! - Disabled by default; returns `{ applied: false, reason: "disabled" }` immediately.
//! - Only invoked for gray-zone lexical similarity pairs (`0.35 <= lexical_score <= 0.75`).
//! - Vectors are cached locally in `text_embeddings_cache` (excluded from Backup v4).

use std::time::Duration;

use gn_db::repo::ai_runs::{get_cached_embedding, put_cached_embedding};
use reqwest::header::{AUTHORIZATION, CONTENT_TYPE};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::client::validate_provider_base_url;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddingRerankConfig {
    pub enabled: bool,
    pub provider: String, // "ollama" | "openai"
    pub base_url: String,
    pub model: String,
    pub allow_lan: bool,
    pub timeout_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddingRerankOutcome {
    pub applied: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub score: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cache_hits: Option<usize>,
}

fn hash_text(model: &str, text: &str) -> String {
    let mut h = Sha256::new();
    h.update(model.as_bytes());
    h.update(b"|");
    h.update(text.trim().as_bytes());
    let digest = h.finalize();
    let mut hex = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write as _;
        let _ = write!(hex, "{b:02x}");
    }
    hex
}

#[must_use]
pub fn cosine_similarity(a: &[f32], b: &[f32]) -> f64 {
    if a.is_empty() || a.len() != b.len() {
        return 0.0;
    }
    let mut dot = 0.0_f64;
    let mut na = 0.0_f64;
    let mut nb = 0.0_f64;
    for (x, y) in a.iter().zip(b.iter()) {
        let xf = f64::from(*x);
        let yf = f64::from(*y);
        dot += xf * yf;
        na += xf * xf;
        nb += yf * yf;
    }
    let denom = na.sqrt() * nb.sqrt();
    if denom <= 1e-12 {
        0.0
    } else {
        (dot / denom).clamp(-1.0, 1.0)
    }
}

async fn fetch_embedding(
    cfg: &EmbeddingRerankConfig,
    api_key: Option<&str>,
    text: &str,
) -> Result<Vec<f32>, String> {
    let kind = if cfg.provider == "ollama" {
        "ollama"
    } else {
        "openai-compatible"
    };
    let base = validate_provider_base_url(&cfg.base_url, kind, cfg.allow_lan)?;
    let timeout = Duration::from_millis(cfg.timeout_ms.clamp(1000, 15_000));
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(timeout)
        .build()
        .map_err(|e| e.to_string())?;

    if kind == "ollama" {
        let resp = client
            .post(format!("{base}/api/embeddings"))
            .header(CONTENT_TYPE, "application/json")
            .body(json!({ "model": cfg.model, "prompt": text }).to_string())
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if !resp.status().is_success() {
            return Err(format!("HTTP_{}", resp.status().as_u16()));
        }
        let val: Value =
            serde_json::from_slice(&resp.bytes().await.map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
        let vec = val
            .get("embedding")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_f64().map(|f| f as f32))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        if vec.is_empty() {
            return Err("EMPTY_EMBEDDING".to_string());
        }
        return Ok(vec);
    }

    let key = api_key
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "no_provider".to_string())?;
    let resp = client
        .post(format!("{base}/embeddings"))
        .header(AUTHORIZATION, format!("Bearer {key}"))
        .header(CONTENT_TYPE, "application/json")
        .body(json!({ "model": cfg.model, "input": text }).to_string())
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP_{}", resp.status().as_u16()));
    }
    let val: Value = serde_json::from_slice(&resp.bytes().await.map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    let vec = val
        .get("data")
        .and_then(Value::as_array)
        .and_then(|a| a.first())
        .and_then(|o| o.get("embedding"))
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_f64().map(|f| f as f32))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    if vec.is_empty() {
        return Err("EMPTY_EMBEDDING".to_string());
    }
    Ok(vec)
}

/// Evaluate an optional gray-zone pair using cached or live embeddings.
pub async fn evaluate_gray_zone_pair(
    conn: &Connection,
    cfg: &EmbeddingRerankConfig,
    api_key: Option<&str>,
    text_a: &str,
    text_b: &str,
    lexical_score: f64,
    now_ms: i64,
) -> EmbeddingRerankOutcome {
    if !cfg.enabled {
        return EmbeddingRerankOutcome {
            applied: false,
            reason: Some("disabled".to_string()),
            score: None,
            cache_hits: None,
        };
    }
    if !(0.35..=0.75).contains(&lexical_score) {
        return EmbeddingRerankOutcome {
            applied: false,
            reason: Some("not_boundary".to_string()),
            score: None,
            cache_hits: None,
        };
    }
    if cfg.base_url.trim().is_empty() || cfg.model.trim().is_empty() {
        return EmbeddingRerankOutcome {
            applied: false,
            reason: Some("no_provider".to_string()),
            score: None,
            cache_hits: None,
        };
    }

    let hash_a = hash_text(&cfg.model, text_a);
    let hash_b = hash_text(&cfg.model, text_b);
    let mut cache_hits = 0_usize;

    let vec_a = match get_cached_embedding(conn, &hash_a, &cfg.model, now_ms).ok().flatten() {
        Some(v) => {
            cache_hits += 1;
            v
        }
        None => match fetch_embedding(cfg, api_key, text_a).await {
            Ok(v) => {
                let _ = put_cached_embedding(conn, &hash_a, &cfg.model, &v, now_ms);
                v
            }
            Err(_) => {
                return EmbeddingRerankOutcome {
                    applied: false,
                    reason: Some("error".to_string()),
                    score: None,
                    cache_hits: Some(cache_hits),
                };
            }
        },
    };
    let vec_b = match get_cached_embedding(conn, &hash_b, &cfg.model, now_ms).ok().flatten() {
        Some(v) => {
            cache_hits += 1;
            v
        }
        None => match fetch_embedding(cfg, api_key, text_b).await {
            Ok(v) => {
                let _ = put_cached_embedding(conn, &hash_b, &cfg.model, &v, now_ms);
                v
            }
            Err(_) => {
                return EmbeddingRerankOutcome {
                    applied: false,
                    reason: Some("error".to_string()),
                    score: None,
                    cache_hits: Some(cache_hits),
                };
            }
        },
    };

    EmbeddingRerankOutcome {
        applied: true,
        reason: None,
        score: Some(cosine_similarity(&vec_a, &vec_b)),
        cache_hits: Some(cache_hits),
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use gn_db::GlassNewsDb;

    #[tokio::test]
    async fn disabled_by_default_and_uses_cached_vectors_in_gray_zone() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("emb.db")).unwrap();

        let off = evaluate_gray_zone_pair(
            db.conn(),
            &EmbeddingRerankConfig::default(),
            None,
            "a",
            "b",
            0.5,
            1000,
        )
        .await;
        assert!(!off.applied);
        assert_eq!(off.reason.as_deref(), Some("disabled"));

        let cfg = EmbeddingRerankConfig {
            enabled: true,
            provider: "ollama".to_string(),
            base_url: "http://127.0.0.1:11434".to_string(),
            model: "nomic-embed-text".to_string(),
            allow_lan: false,
            timeout_ms: 2000,
        };
        let outside = evaluate_gray_zone_pair(db.conn(), &cfg, None, "a", "b", 0.9, 1000).await;
        assert!(!outside.applied);
        assert_eq!(outside.reason.as_deref(), Some("not_boundary"));

        // Seed cache to verify offline hit without network.
        put_cached_embedding(db.conn(), &hash_text(&cfg.model, "alpha"), &cfg.model, &[1.0, 0.0], 1000)
            .unwrap();
        put_cached_embedding(db.conn(), &hash_text(&cfg.model, "beta"), &cfg.model, &[1.0, 0.0], 1000)
            .unwrap();
        let hit = evaluate_gray_zone_pair(db.conn(), &cfg, None, "alpha", "beta", 0.5, 1000).await;
        assert!(hit.applied);
        assert_eq!(hit.cache_hits, Some(2));
        assert!((hit.score.unwrap() - 1.0).abs() < 1e-6);
    }
}
