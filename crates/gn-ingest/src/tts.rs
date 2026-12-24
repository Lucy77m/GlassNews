//! Broadsheet TTS & Podcast audio synthesis engine (`system` / `local-tts` / `openai-tts` / `edge-online`).
//!
//! Security guardrails:
//! - `local-tts` defaults to loopback only (`127.0.0.1` / `localhost` / `[::1]`); LAN private IPs
//!   are allowed ONLY when `allow_lan_local_tts` is explicitly enabled.
//! - Cloud metadata (`169.254.169.254`, `fe80::`, `0.0.0.0`, `::`, `metadata.google.internal`) is
//!   ALWAYS blocked.
//! - `openai-tts` enforces strict public HTTPS SSRF verification via `gn-domain::verify_public_url`.
//! - `edge-online` is disabled by default (`edge_online_enabled = false`) and safely falls back to `system`.
//! - Input capped at 4,000 chars, audio response capped at 15 MiB, errors redact Bearer/`sk-` tokens.

use std::net::IpAddr;
use std::time::{Duration, Instant};

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use gn_domain::{classify_ip, parse_public_url_syntax, IpClass};
use gn_net::{FetchLimits, HttpMethod, RequestOptions, RouteMode, RoutingClient};
use serde::{Deserialize, Serialize};
use url::Url;

/// Maximum characters sent to TTS per synthesis request.
pub const TTS_MAX_INPUT_CHARS: usize = 4000;
/// Maximum audio payload accepted from an HTTP TTS backend (15 MiB).
pub const TTS_MAX_AUDIO_BYTES: usize = 15 * 1024 * 1024;
/// HTTP timeout for TTS requests.
pub const TTS_TIMEOUT: Duration = Duration::from_secs(15);
const DEFAULT_CLOUD_BASE_URL: &str = "https://api.openai.com/v1";

/// TTS settings snapshot (strictly secret-free; API keys live only in `gn-vault`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BroadsheetTtsSettings {
    pub enabled: Option<bool>,
    pub engine: Option<String>,
    pub rate: Option<f64>,
    pub local_base_url: Option<String>,
    pub local_voice: Option<String>,
    pub local_model: Option<String>,
    pub allow_lan_local_tts: Option<bool>,
    pub cloud_base_url: Option<String>,
    pub cloud_voice: Option<String>,
    pub cloud_model: Option<String>,
    pub edge_voice: Option<String>,
    pub edge_online_enabled: Option<bool>,
}

/// TTS synthesis request.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsSynthesizeRequest {
    pub text: String,
    pub engine: Option<String>,
    pub rate: Option<f64>,
    pub voice: Option<String>,
    pub model: Option<String>,
}

/// TTS synthesis result matching `src/contracts/r20.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsSynthesizeResult {
    pub ok: bool,
    pub engine: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_base64: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mime_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fallback_engine: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fallback_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub truncated: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latency_ms: Option<u64>,
}

/// TTS connection test result matching `src/contracts/r20.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsTestResult {
    pub ok: bool,
    pub engine: String,
    pub latency_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fallback_engine: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn is_loopback_host(host: &str) -> bool {
    let clean = host.trim().trim_start_matches('[').trim_end_matches(']').to_ascii_lowercase();
    if clean == "localhost" || clean == "::1" {
        return true;
    }
    clean
        .parse::<IpAddr>()
        .is_ok_and(|ip| ip.is_loopback())
}

fn is_always_blocked_host(host: &str) -> bool {
    let clean = host.trim().trim_start_matches('[').trim_end_matches(']').to_ascii_lowercase();
    if clean == "0.0.0.0"
        || clean == "::"
        || clean == "169.254.169.254"
        || clean == "metadata.google.internal"
        || clean.starts_with("169.254.")
        || clean.starts_with("fe80:")
    {
        return true;
    }
    if let Ok(ip) = clean.parse::<IpAddr>() {
        matches!(
            classify_ip(ip),
            IpClass::Unspecified | IpClass::LinkLocal | IpClass::Multicast | IpClass::Documentation
        )
    } else {
        false
    }
}

/// Validate a TTS endpoint URL according to `local` or `cloud` security boundaries.
pub fn validate_tts_base_url(raw: &str, mode: &str, allow_lan: bool) -> Result<Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("TTS 服务地址为空".to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "TTS 服务地址格式无效".to_string())?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("TTS 服务地址不允许携带凭据".to_string());
    }
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("TTS 服务仅支持 http/https 协议".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "TTS 服务地址缺少主机名".to_string())?;
    if is_always_blocked_host(host) {
        return Err("为保护本机安全，禁止访问云元数据、链路本地或 0.0.0.0 地址".to_string());
    }
    if mode == "cloud" {
        if parsed.scheme() != "https" {
            return Err("云端 TTS 仅允许 https 地址".to_string());
        }
        parse_public_url_syntax(parsed.as_str())
            .map_err(|e| format!("云端 TTS 地址被安全策略拦截: {e}"))?;
        return Ok(parsed);
    }
    if is_loopback_host(host) {
        return Ok(parsed);
    }
    let clean_host = host.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = clean_host.parse::<IpAddr>() {
        let is_cgnat = matches!(ip, IpAddr::V4(v4) if v4.octets()[0] == 100 && (64..=127).contains(&v4.octets()[1]));
        if matches!(classify_ip(ip), IpClass::Private) || is_cgnat {
            if !allow_lan {
                return Err(
                    "本地 TTS 默认仅允许本机回环地址（127.0.0.1 / localhost / [::1]）；如确需局域网地址请在设置中显式开启"
                        .to_string(),
                );
            }
            return Ok(parsed);
        }
    }
    Err("本地 TTS 仅允许本机回环或已显式授权的局域网地址".to_string())
}

fn build_speech_endpoint(base: &Url) -> String {
    let mut url = base.clone();
    let trimmed = url.path().trim_end_matches('/');
    if trimmed.to_ascii_lowercase().ends_with("/audio/speech") {
        return url.to_string();
    }
    if trimmed.is_empty() {
        url.set_path("/v1/audio/speech");
    } else {
        url.set_path(&format!("{trimmed}/audio/speech"));
    }
    url.to_string()
}

/// Redact secret-looking substrings from error messages.
#[must_use]
pub fn redact_tts_error(message: &str) -> String {
    let mut out = message.to_string();
    for marker in ["Bearer ", "bearer ", "sk-", "tvly-", "BSA-"] {
        while let Some(pos) = out.find(marker) {
            let end = out[pos + marker.len()..]
                .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | ',' | '}'))
                .map_or(out.len(), |rel| pos + marker.len() + rel);
            out.replace_range(pos..end, "[REDACTED]");
        }
    }
    out.chars().take(300).collect()
}

fn clamp_rate(rate: Option<f64>) -> f64 {
    match rate {
        Some(r) if r.is_finite() => (r.clamp(0.8, 2.0) * 10.0).round() / 10.0,
        _ => 1.0,
    }
}

/// Synthesize speech via `local-tts`, `openai-tts`, `edge-online`, or `system` fallback.
pub async fn synthesize_tts(
    client: &RoutingClient,
    request: &TtsSynthesizeRequest,
    settings: &BroadsheetTtsSettings,
    local_api_key: Option<&str>,
    cloud_api_key: Option<&str>,
) -> TtsSynthesizeResult {
    let started = Instant::now();
    let engine = request
        .engine
        .as_deref()
        .or(settings.engine.as_deref())
        .unwrap_or("system")
        .trim()
        .to_string();

    let text = request.text.trim();
    if text.is_empty() {
        return TtsSynthesizeResult {
            ok: false,
            engine,
            audio_base64: None,
            mime_type: None,
            fallback_engine: None,
            fallback_reason: None,
            error: Some("朗读文本为空".to_string()),
            truncated: None,
            latency_ms: Some(0),
        };
    }

    if engine == "system" {
        return TtsSynthesizeResult {
            ok: true,
            engine: "system".to_string(),
            audio_base64: None,
            mime_type: None,
            fallback_engine: Some("system".to_string()),
            fallback_reason: Some("使用本机系统语音（Web Speech / Windows SAPI）直接朗读".to_string()),
            error: None,
            truncated: None,
            latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
        };
    }

    if engine == "edge-online" {
        if settings.edge_online_enabled != Some(true) {
            return TtsSynthesizeResult {
                ok: false,
                engine: "edge-online".to_string(),
                audio_base64: None,
                mime_type: None,
                fallback_engine: Some("system".to_string()),
                fallback_reason: Some("Edge 在线语音默认关闭，已自动回退系统语音".to_string()),
                error: Some("Edge 在线语音未在设置中显式开启".to_string()),
                truncated: None,
                latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
            };
        }
        return TtsSynthesizeResult {
            ok: false,
            engine: "edge-online".to_string(),
            audio_base64: None,
            mime_type: None,
            fallback_engine: Some("system".to_string()),
            fallback_reason: Some("Edge 在线接口不可用，已自动回退本机系统语音".to_string()),
            error: Some("Edge 在线语音需回退系统 SAPI/Web Speech".to_string()),
            truncated: None,
            latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
        };
    }

    let is_local = engine == "local-tts";
    let mode = if is_local { "local" } else { "cloud" };
    let truncated = text.chars().count() > TTS_MAX_INPUT_CHARS;
    let input_text: String = text.chars().take(TTS_MAX_INPUT_CHARS).collect();
    let rate = clamp_rate(request.rate.or(settings.rate));

    let base_raw = if is_local {
        settings.local_base_url.as_deref().unwrap_or("")
    } else {
        settings
            .cloud_base_url
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(DEFAULT_CLOUD_BASE_URL)
    };
    let api_key = if is_local { local_api_key } else { cloud_api_key };
    let validated = match validate_tts_base_url(
        base_raw,
        mode,
        settings.allow_lan_local_tts == Some(true),
    ) {
        Ok(u) => u,
        Err(err) => {
            return TtsSynthesizeResult {
                ok: false,
                engine,
                audio_base64: None,
                mime_type: None,
                fallback_engine: Some("system".to_string()),
                fallback_reason: Some(err.clone()),
                error: Some(err),
                truncated: None,
                latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
            };
        }
    };
    if !is_local && api_key.map(str::trim).unwrap_or("").is_empty() {
        let msg = "云端 TTS 尚未配置 API Key（仅存本机 DPAPI 保险箱）".to_string();
        return TtsSynthesizeResult {
            ok: false,
            engine,
            audio_base64: None,
            mime_type: None,
            fallback_engine: Some("system".to_string()),
            fallback_reason: Some(msg.clone()),
            error: Some(msg),
            truncated: None,
            latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
        };
    }

    let endpoint = build_speech_endpoint(&validated);
    let model = request
        .model
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .or(if is_local {
            settings.local_model.as_deref()
        } else {
            settings.cloud_model.as_deref()
        })
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(if is_local { "kokoro" } else { "gpt-4o-mini-tts" });
    let voice = request
        .voice
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .or(if is_local {
            settings.local_voice.as_deref()
        } else {
            settings.cloud_voice.as_deref()
        })
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(if is_local { "af_heart" } else { "alloy" });

    let payload = serde_json::json!({
        "model": model,
        "input": input_text,
        "voice": voice,
        "response_format": "mp3",
        "speed": rate,
    });
    let body_bytes = payload.to_string().into_bytes();

    if is_local {
        // Local loopback/LAN endpoint uses direct non-redirecting reqwest client (validated above).
        let local_client = match reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(TTS_TIMEOUT)
            .no_proxy()
            .build()
        {
            Ok(c) => c,
            Err(e) => {
                return TtsSynthesizeResult {
                    ok: false,
                    engine,
                    audio_base64: None,
                    mime_type: None,
                    fallback_engine: Some("system".to_string()),
                    fallback_reason: Some(redact_tts_error(&e.to_string())),
                    error: Some(redact_tts_error(&e.to_string())),
                    truncated: None,
                    latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
                };
            }
        };
        let mut req = local_client
            .post(&endpoint)
            .header("content-type", "application/json")
            .header("accept", "audio/mpeg, audio/*")
            .body(body_bytes);
        if let Some(key) = api_key.map(str::trim).filter(|s| !s.is_empty()) {
            req = req.header("authorization", format!("Bearer {key}"));
        }
        match req.send().await {
            Ok(resp) => {
                let status = resp.status();
                let mime = resp
                    .headers()
                    .get("content-type")
                    .and_then(|v| v.to_str().ok())
                    .map(|s| s.split(';').next().unwrap_or("audio/mpeg").trim().to_string())
                    .unwrap_or_else(|| "audio/mpeg".to_string());
                if !status.is_success() {
                    let msg = if status.as_u16() == 401 || status.as_u16() == 403 {
                        "TTS 服务鉴权失败，请检查 API Key".to_string()
                    } else {
                        format!("TTS 服务返回状态 {}", status.as_u16())
                    };
                    return TtsSynthesizeResult {
                        ok: false,
                        engine,
                        audio_base64: None,
                        mime_type: None,
                        fallback_engine: Some("system".to_string()),
                        fallback_reason: Some(msg.clone()),
                        error: Some(msg),
                        truncated: None,
                        latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
                    };
                }
                match resp.bytes().await {
                    Ok(bytes) if !bytes.is_empty() && bytes.len() <= TTS_MAX_AUDIO_BYTES => {
                        TtsSynthesizeResult {
                            ok: true,
                            engine,
                            audio_base64: Some(BASE64.encode(&bytes)),
                            mime_type: Some(mime),
                            fallback_engine: None,
                            fallback_reason: None,
                            error: None,
                            truncated: if truncated { Some(true) } else { None },
                            latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
                        }
                    }
                    Ok(bytes) if bytes.is_empty() => TtsSynthesizeResult {
                        ok: false,
                        engine,
                        audio_base64: None,
                        mime_type: None,
                        fallback_engine: Some("system".to_string()),
                        fallback_reason: Some("TTS 服务返回了空音频".to_string()),
                        error: Some("TTS 服务返回了空音频".to_string()),
                        truncated: None,
                        latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
                    },
                    Ok(_) => TtsSynthesizeResult {
                        ok: false,
                        engine,
                        audio_base64: None,
                        mime_type: None,
                        fallback_engine: Some("system".to_string()),
                        fallback_reason: Some("音频响应超过 15 MB 限制".to_string()),
                        error: Some("音频响应超过 15 MB 限制".to_string()),
                        truncated: None,
                        latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
                    },
                    Err(e) => TtsSynthesizeResult {
                        ok: false,
                        engine,
                        audio_base64: None,
                        mime_type: None,
                        fallback_engine: Some("system".to_string()),
                        fallback_reason: Some(redact_tts_error(&e.to_string())),
                        error: Some(redact_tts_error(&e.to_string())),
                        truncated: None,
                        latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
                    },
                }
            }
            Err(e) => TtsSynthesizeResult {
                ok: false,
                engine,
                audio_base64: None,
                mime_type: None,
                fallback_engine: Some("system".to_string()),
                fallback_reason: Some(redact_tts_error(&e.to_string())),
                error: Some(redact_tts_error(&e.to_string())),
                truncated: None,
                latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
            },
        }
    } else {
        // Cloud TTS goes through SSRF-verified RoutingClient.
        let mut headers = vec![
            ("content-type".to_string(), "application/json".to_string()),
            ("accept".to_string(), "audio/mpeg, audio/*".to_string()),
        ];
        if let Some(key) = api_key.map(str::trim).filter(|s| !s.is_empty()) {
            headers.push(("authorization".to_string(), format!("Bearer {key}")));
        }
        let limits = FetchLimits {
            timeout: TTS_TIMEOUT,
            max_bytes: TTS_MAX_AUDIO_BYTES,
            max_redirects: 0,
        };
        let options = RequestOptions {
            method: HttpMethod::Post,
            headers,
            body: Some(body_bytes),
        };
        match client
            .fetch_with_options(&endpoint, &limits, RouteMode::Auto, &options)
            .await
        {
            Ok(outcome) => {
                if outcome.value.bytes.is_empty() {
                    return TtsSynthesizeResult {
                        ok: false,
                        engine,
                        audio_base64: None,
                        mime_type: None,
                        fallback_engine: Some("system".to_string()),
                        fallback_reason: Some("TTS 服务返回了空音频".to_string()),
                        error: Some("TTS 服务返回了空音频".to_string()),
                        truncated: None,
                        latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
                    };
                }
                let mime = outcome
                    .value
                    .content_type
                    .as_deref()
                    .and_then(|s| s.split(';').next())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("audio/mpeg")
                    .to_string();
                TtsSynthesizeResult {
                    ok: true,
                    engine,
                    audio_base64: Some(BASE64.encode(&outcome.value.bytes)),
                    mime_type: Some(mime),
                    fallback_engine: None,
                    fallback_reason: None,
                    error: None,
                    truncated: if truncated { Some(true) } else { None },
                    latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
                }
            }
            Err(e) => {
                let redacted = redact_tts_error(&format!("{e:?}"));
                TtsSynthesizeResult {
                    ok: false,
                    engine,
                    audio_base64: None,
                    mime_type: None,
                    fallback_engine: Some("system".to_string()),
                    fallback_reason: Some(redacted.clone()),
                    error: Some(redacted),
                    truncated: None,
                    latency_ms: Some(u64::try_from(started.elapsed().as_millis()).unwrap_or(0)),
                }
            }
        }
    }
}

/// Test connectivity to a configured TTS engine.
pub async fn test_tts_connection(
    client: &RoutingClient,
    engine: &str,
    settings: &BroadsheetTtsSettings,
    local_api_key: Option<&str>,
    cloud_api_key: Option<&str>,
) -> TtsTestResult {
    let started = Instant::now();
    if engine == "system" {
        return TtsTestResult {
            ok: true,
            engine: "system".to_string(),
            latency_ms: 0,
            fallback_engine: None,
            error: None,
        };
    }
    let res = synthesize_tts(
        client,
        &TtsSynthesizeRequest {
            text: "GlassNews 语音朗读测试。".to_string(),
            engine: Some(engine.to_string()),
            rate: Some(1.0),
            voice: None,
            model: None,
        },
        settings,
        local_api_key,
        cloud_api_key,
    )
    .await;
    TtsTestResult {
        ok: res.ok,
        engine: res.engine,
        latency_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(0),
        fallback_engine: res.fallback_engine,
        error: res.error,
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn validates_local_and_cloud_tts_boundaries() {
        assert!(validate_tts_base_url("http://127.0.0.1:8880", "local", false).is_ok());
        assert!(validate_tts_base_url("http://localhost:8880/v1", "local", false).is_ok());
        // LAN private IP blocked unless allow_lan is true.
        assert!(validate_tts_base_url("http://192.168.1.50:8880", "local", false).is_err());
        assert!(validate_tts_base_url("http://192.168.1.50:8880", "local", true).is_ok());
        // Metadata and unspecified ALWAYS blocked.
        for bad in [
            "http://169.254.169.254/latest",
            "http://0.0.0.0:8880",
            "http://[::]:8880",
            "http://metadata.google.internal/",
            "http://user:pass@127.0.0.1:8880",
        ] {
            assert!(validate_tts_base_url(bad, "local", true).is_err());
        }
        // Cloud requires HTTPS public URL.
        assert!(validate_tts_base_url("http://api.openai.com/v1", "cloud", false).is_err());
        assert!(validate_tts_base_url("https://127.0.0.1/v1", "cloud", false).is_err());
        assert!(validate_tts_base_url("https://api.openai.com/v1", "cloud", false).is_ok());
    }

    #[test]
    fn redacts_secrets_from_errors() {
        let raw = "failed with Bearer secretToken12345 and sk-abcdef123456";
        let clean = redact_tts_error(raw);
        assert!(!clean.contains("secretToken12345"));
        assert!(!clean.contains("sk-abcdef123456"));
    }
}
