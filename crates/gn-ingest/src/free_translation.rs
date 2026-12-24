//! Zero-key multi-route free direct translation (`zh` / `en` / `ja` / `ko`)
//! with glossary placeholder preservation, `(engine, target_lang, text_hash)`
//! caching, and in-flight request deduplication.

use std::collections::HashMap;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use gn_net::{FetchLimits, RequestOptions, RouteMode, RoutingClient};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::{Mutex, Notify};

use crate::error::IngestError;
use crate::sources::helpers::{decode_response_text, encode_uri_component, fetch_ok, now_unix_ms, sha256_hex};

/// Supported free translation target languages (aligned with SQLite CHECK
/// `target_lang IN ('zh','en','ja','ko')`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TargetLang {
    Zh,
    En,
    Ja,
    Ko,
}

impl TargetLang {
    /// Canonical SQL/cache code.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Zh => "zh",
            Self::En => "en",
            Self::Ja => "ja",
            Self::Ko => "ko",
        }
    }

    /// Parse user/CLI language aliases (`zh`, `zh-CN`, `en`, `en-US`, `ja`, `ko`).
    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        let lower = raw.trim().to_ascii_lowercase();
        match lower.as_str() {
            "zh" | "zh-cn" | "zh-hans" | "zh-tw" | "zh-hant" => Some(Self::Zh),
            "en" | "en-us" | "en-gb" => Some(Self::En),
            "ja" | "ja-jp" => Some(Self::Ja),
            "ko" | "ko-kr" => Some(Self::Ko),
            _ => None,
        }
    }

    #[must_use]
    const fn microsoft_code(self) -> &'static str {
        match self {
            Self::Zh => "zh-Hans",
            Self::En => "en",
            Self::Ja => "ja",
            Self::Ko => "ko",
        }
    }

    #[must_use]
    const fn google_code(self) -> &'static str {
        match self {
            Self::Zh => "zh-CN",
            Self::En => "en",
            Self::Ja => "ja",
            Self::Ko => "ko",
        }
    }
}

/// Optional glossary term override protected across translation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GlossaryTerm {
    pub source: String,
    pub target: String,
}

/// One translated unit alongside its cache coordinates.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TranslatedUnit {
    pub engine: String,
    pub target_lang: TargetLang,
    pub text_hash: String,
    pub translated_text: String,
    pub from_cache: bool,
}

/// Compute the deterministic text hash key for `(engine, target_lang, text_hash)`.
#[must_use]
pub fn translation_text_hash(text: &str) -> String {
    sha256_hex(text.trim().as_bytes())
}

#[derive(Debug, Clone)]
struct BingToken {
    ig: String,
    iid: String,
    key: String,
    token: String,
    cookie: String,
    expires_at_ms: i64,
}

type CacheKey = (String, TargetLang, String);

#[derive(Debug)]
enum SlotState {
    InFlight(Arc<Notify>),
    Ready(Result<TranslatedUnit, IngestError>),
}

/// Free direct translator with in-memory cache + in-flight deduplication.
#[derive(Debug, Clone)]
pub struct FreeTranslator {
    client: Arc<RoutingClient>,
    route_mode: RouteMode,
    allow_google_gtx: bool,
    cache: Arc<Mutex<HashMap<CacheKey, TranslatedUnit>>>,
    inflight: Arc<Mutex<HashMap<(TargetLang, String), SlotState>>>,
    bing_token: Arc<Mutex<Option<BingToken>>>,
}

impl FreeTranslator {
    /// Construct a new free translator using the SSRF-guarded `RoutingClient`.
    #[must_use]
    pub fn new(client: Arc<RoutingClient>, route_mode: RouteMode, allow_google_gtx: bool) -> Self {
        Self {
            client,
            route_mode,
            allow_google_gtx,
            cache: Arc::new(Mutex::new(HashMap::new())),
            inflight: Arc::new(Mutex::new(HashMap::new())),
            bing_token: Arc::new(Mutex::new(None)),
        }
    }

    /// Seed the in-memory cache from persistent storage (e.g. `gn-db::repo::translation`).
    pub async fn seed_cache(
        &self,
        engine: &str,
        target_lang: TargetLang,
        text_hash: &str,
        translated_text: String,
    ) {
        let key = (engine.to_string(), target_lang, text_hash.to_string());
        let unit = TranslatedUnit {
            engine: engine.to_string(),
            target_lang,
            text_hash: text_hash.to_string(),
            translated_text,
            from_cache: true,
        };
        let mut cache = self.cache.lock().await;
        cache.insert(key, unit);
    }

    /// Translate one text unit with cache lookup and in-flight deduplication.
    pub async fn translate_one(
        &self,
        text: &str,
        target_lang: TargetLang,
        glossary: &[GlossaryTerm],
    ) -> Result<TranslatedUnit, IngestError> {
        let trimmed = text.trim();
        let text_hash = translation_text_hash(trimmed);
        if trimmed.is_empty() {
            return Ok(TranslatedUnit {
                engine: "noop".to_string(),
                target_lang,
                text_hash,
                translated_text: String::new(),
                from_cache: true,
            });
        }

        // Check in-memory cache across engines first.
        {
            let cache = self.cache.lock().await;
            for engine in ["edge-translatetext", "bing-cn-web", "google-gtx"] {
                if let Some(hit) = cache.get(&(engine.to_string(), target_lang, text_hash.clone())) {
                    return Ok(hit.clone());
                }
            }
        }

        // In-flight deduplication keyed by (target_lang, text_hash).
        let dedup_key = (target_lang, text_hash.clone());
        loop {
            let waiter = {
                let mut map = self.inflight.lock().await;
                match map.get(&dedup_key) {
                    Some(SlotState::InFlight(notify)) => Some(Arc::clone(notify)),
                    Some(SlotState::Ready(res)) => return res.clone(),
                    None => {
                        let notify = Arc::new(Notify::new());
                        map.insert(dedup_key.clone(), SlotState::InFlight(notify));
                        None
                    }
                }
            };
            if let Some(notify) = waiter {
                notify.notified().await;
                continue;
            }
            break;
        }

        let result = self
            .translate_uncached(trimmed, &text_hash, target_lang, glossary)
            .await;

        if let Ok(ref unit) = result {
            let mut cache = self.cache.lock().await;
            cache.insert(
                (unit.engine.clone(), unit.target_lang, unit.text_hash.clone()),
                TranslatedUnit {
                    from_cache: true,
                    ..unit.clone()
                },
            );
        }

        let mut map = self.inflight.lock().await;
        if let Some(SlotState::InFlight(notify)) =
            map.insert(dedup_key.clone(), SlotState::Ready(result.clone()))
        {
            notify.notify_waiters();
        }
        map.remove(&dedup_key);

        result
    }

    /// Translate a batch of text strings while preserving order and reusing
    /// cache + deduplication.
    pub async fn translate_batch(
        &self,
        texts: &[String],
        target_lang: TargetLang,
        glossary: &[GlossaryTerm],
    ) -> Result<Vec<TranslatedUnit>, IngestError> {
        let mut out = Vec::with_capacity(texts.len());
        for text in texts {
            out.push(self.translate_one(text, target_lang, glossary).await?);
        }
        Ok(out)
    }

    async fn translate_uncached(
        &self,
        text: &str,
        text_hash: &str,
        target_lang: TargetLang,
        glossary: &[GlossaryTerm],
    ) -> Result<TranslatedUnit, IngestError> {
        let (prepared, replacements) = prepare_glossary_placeholders(text, glossary);
        let mut saw_rate_limit = false;

        match self.translate_edge(&prepared, target_lang).await {
            Ok(raw) => {
                return Ok(TranslatedUnit {
                    engine: "edge-translatetext".to_string(),
                    target_lang,
                    text_hash: text_hash.to_string(),
                    translated_text: restore_glossary_placeholders(&raw, &replacements),
                    from_cache: false,
                });
            }
            Err(IngestError::TranslationRateLimited(_)) => saw_rate_limit = true,
            Err(_) => {}
        }

        match self.translate_bing(&prepared, target_lang).await {
            Ok(raw) => {
                return Ok(TranslatedUnit {
                    engine: "bing-cn-web".to_string(),
                    target_lang,
                    text_hash: text_hash.to_string(),
                    translated_text: restore_glossary_placeholders(&raw, &replacements),
                    from_cache: false,
                });
            }
            Err(IngestError::TranslationRateLimited(_)) => saw_rate_limit = true,
            Err(_) => {}
        }

        if self.allow_google_gtx {
            match self.translate_google_gtx(&prepared, target_lang).await {
                Ok(raw) => {
                    return Ok(TranslatedUnit {
                        engine: "google-gtx".to_string(),
                        target_lang,
                        text_hash: text_hash.to_string(),
                        translated_text: restore_glossary_placeholders(&raw, &replacements),
                        from_cache: false,
                    });
                }
                Err(IngestError::TranslationRateLimited(_)) => saw_rate_limit = true,
                Err(_) => {}
            }
        }

        if saw_rate_limit {
            Err(IngestError::TranslationRateLimited(
                "free translation providers rate limited (429)".to_string(),
            ))
        } else {
            Err(IngestError::TranslationUnavailable(
                "all free direct translation routes failed".to_string(),
            ))
        }
    }

    async fn translate_edge(&self, text: &str, target_lang: TargetLang) -> Result<String, IngestError> {
        let endpoint = format!(
            "https://edge.microsoft.com/translate/translatetext?to={}&isEnterpriseClient=false",
            target_lang.microsoft_code()
        );
        let body = serde_json::to_vec(&[text])
            .map_err(|err| IngestError::Parse(err.to_string()))?;
        let options = RequestOptions::post_json(
            body,
            vec![("Referer".to_string(), "https://www.bing.com/".to_string())],
        );
        let limits = FetchLimits::new(gn_net::DEFAULT_MAX_BYTES, gn_net::MAX_REDIRECTS, Duration::from_secs(12));
        let resp = match fetch_ok(&self.client, &endpoint, &limits, self.route_mode, &options).await
        {
            Ok(r) => r,
            Err(IngestError::HttpStatus(429)) => {
                return Err(IngestError::TranslationRateLimited("edge 429".to_string()));
            }
            Err(err) => return Err(err),
        };
        let raw = decode_response_text(&resp.bytes, resp.content_type.as_deref());
        let val: Value = serde_json::from_str(raw.trim())
            .map_err(|err| IngestError::Parse(format!("edge translate json: {err}")))?;
        parse_edge_response(&val)
    }

    async fn acquire_bing_token(&self, force_refresh: bool) -> Result<BingToken, IngestError> {
        let now = now_unix_ms();
        if !force_refresh {
            let guard = self.bing_token.lock().await;
            if let Some(ref tok) = *guard {
                if now < tok.expires_at_ms {
                    return Ok(tok.clone());
                }
            }
        }
        let limits = FetchLimits::new(gn_net::DEFAULT_MAX_BYTES, gn_net::MAX_REDIRECTS, Duration::from_secs(10));
        let options = RequestOptions::get_with_headers(vec![
            ("Accept".to_string(), "text/html,application/xhtml+xml".to_string()),
            ("Accept-Language".to_string(), "zh-CN,zh;q=0.9,en;q=0.8".to_string()),
        ]);
        let resp = match fetch_ok(
            &self.client,
            "https://cn.bing.com/translator",
            &limits,
            self.route_mode,
            &options,
        )
        .await
        {
            Ok(r) => r,
            Err(IngestError::HttpStatus(429)) => {
                return Err(IngestError::TranslationRateLimited("bing page 429".to_string()));
            }
            Err(err) => return Err(err),
        };
        let html = decode_response_text(&resp.bytes, resp.content_type.as_deref());
        let cookie = resp
            .set_cookie
            .first()
            .and_then(|c| c.split(';').next())
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        let token = parse_bing_token_html(&html, cookie, now)?;
        let mut guard = self.bing_token.lock().await;
        *guard = Some(token.clone());
        Ok(token)
    }

    async fn translate_bing(&self, text: &str, target_lang: TargetLang) -> Result<String, IngestError> {
        let token = self.acquire_bing_token(false).await?;
        match self.translate_bing_with_token(text, target_lang, &token).await {
            Ok(res) => Ok(res),
            Err(err @ IngestError::TranslationRateLimited(_)) => Err(err),
            Err(_) => {
                let refreshed = self.acquire_bing_token(true).await?;
                self.translate_bing_with_token(text, target_lang, &refreshed)
                    .await
            }
        }
    }

    async fn translate_bing_with_token(
        &self,
        text: &str,
        target_lang: TargetLang,
        tok: &BingToken,
    ) -> Result<String, IngestError> {
        let endpoint = format!(
            "https://cn.bing.com/ttranslatev3?isVertical=1&&IG={}&IID={}.1",
            encode_uri_component(&tok.ig),
            encode_uri_component(&tok.iid)
        );
        let form = format!(
            "fromLang=auto-detect&to={}&text={}&tryFetchingGenderDebiasedTranslations=true&token={}&key={}",
            encode_uri_component(target_lang.microsoft_code()),
            encode_uri_component(text),
            encode_uri_component(&tok.token),
            encode_uri_component(&tok.key),
        );
        let mut headers = vec![("Referer".to_string(), "https://cn.bing.com/translator".to_string())];
        if !tok.cookie.is_empty() {
            headers.push(("Cookie".to_string(), tok.cookie.clone()));
        }
        let options = RequestOptions::post_form(form.into_bytes(), headers);
        let limits = FetchLimits::new(gn_net::DEFAULT_MAX_BYTES, gn_net::MAX_REDIRECTS, Duration::from_secs(10));
        let resp = match fetch_ok(&self.client, &endpoint, &limits, self.route_mode, &options).await
        {
            Ok(r) => r,
            Err(IngestError::HttpStatus(429)) => {
                return Err(IngestError::TranslationRateLimited("bing api 429".to_string()));
            }
            Err(err) => return Err(err),
        };
        let raw = decode_response_text(&resp.bytes, resp.content_type.as_deref());
        let val: Value = serde_json::from_str(raw.trim())
            .map_err(|err| IngestError::Parse(format!("bing translate json: {err}")))?;
        parse_bing_response(&val)
    }

    async fn translate_google_gtx(
        &self,
        text: &str,
        target_lang: TargetLang,
    ) -> Result<String, IngestError> {
        let endpoint = format!(
            "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl={}&dt=t&q={}",
            encode_uri_component(target_lang.google_code()),
            encode_uri_component(text),
        );
        let limits = FetchLimits::new(gn_net::DEFAULT_MAX_BYTES, gn_net::MAX_REDIRECTS, Duration::from_secs(6));
        let resp = match fetch_ok(
            &self.client,
            &endpoint,
            &limits,
            self.route_mode,
            &RequestOptions::default(),
        )
        .await
        {
            Ok(r) => r,
            Err(IngestError::HttpStatus(429)) => {
                return Err(IngestError::TranslationRateLimited("google gtx 429".to_string()));
            }
            Err(err) => return Err(err),
        };
        let raw = decode_response_text(&resp.bytes, resp.content_type.as_deref());
        let val: Value = serde_json::from_str(raw.trim())
            .map_err(|err| IngestError::Parse(format!("google gtx json: {err}")))?;
        parse_google_gtx_response(&val)
    }
}

/// Replace glossary terms with stable `[[GNn]]` placeholders before sending
/// text to a free translator.
#[must_use]
pub fn prepare_glossary_placeholders(
    text: &str,
    glossary: &[GlossaryTerm],
) -> (String, Vec<(usize, String)>) {
    let mut entries: Vec<&GlossaryTerm> = glossary
        .iter()
        .filter(|g| !g.source.trim().is_empty() && !g.target.trim().is_empty())
        .collect();
    entries.sort_by_key(|a| std::cmp::Reverse(a.source.len()));

    let mut working = text.to_string();
    let mut replacements = Vec::new();
    for entry in entries {
        let src = entry.source.trim();
        let target = entry.target.trim();
        let prefix = if src.chars().next().is_some_and(|c| c.is_ascii_alphanumeric()) {
            r"\b"
        } else {
            ""
        };
        let suffix = if src.chars().last().is_some_and(|c| c.is_ascii_alphanumeric()) {
            r"\b"
        } else {
            ""
        };
        let pat = format!("(?i){prefix}{}{suffix}", regex::escape(src));
        let Ok(re) = Regex::new(&pat) else {
            continue;
        };
        if re.is_match(&working) {
            let idx = replacements.len();
            let token = format!("[[GN{idx}]]");
            working = re.replace_all(&working, token.as_str()).into_owned();
            replacements.push((idx, target.to_string()));
        }
    }
    (working, replacements)
}

/// Restore `[[GNn]]` or full-width `【【GNn】】` placeholders back to glossary terms.
#[must_use]
pub fn restore_glossary_placeholders(translated: &str, replacements: &[(usize, String)]) -> String {
    let mut out = translated.to_string();
    for (idx, target) in replacements {
        let pat = format!(r"(?i)(?:\[\[|【【)\s*GN\s*{idx}\s*(?:\]\]|】】)");
        if let Ok(re) = Regex::new(&pat) {
            out = re.replace_all(&out, target.as_str()).into_owned();
        }
    }
    out.trim().to_string()
}

pub fn parse_edge_response(val: &Value) -> Result<String, IngestError> {
    let text = val
        .as_array()
        .and_then(|arr| arr.first())
        .and_then(|first| first.get("translations"))
        .and_then(Value::as_array)
        .and_then(|arr| arr.first())
        .and_then(|t| t.get("text"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());
    text.map(ToOwned::to_owned)
        .ok_or_else(|| IngestError::Parse("edge translate returned empty result".to_string()))
}

fn parse_bing_token_html(html: &str, cookie: String, now_ms: i64) -> Result<BingToken, IngestError> {
    static IG_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static IID_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static ABUSE_RE: OnceLock<Option<Regex>> = OnceLock::new();

    let ig = IG_RE
        .get_or_init(|| Regex::new(r#"(?i)IG:"([A-F0-9]+)""#).ok())
        .as_ref()
        .and_then(|re| re.captures(html))
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string())
        .unwrap_or_default();
    let iid = IID_RE
        .get_or_init(|| Regex::new(r#"(?i)data-iid="([^"]+)""#).ok())
        .as_ref()
        .and_then(|re| re.captures(html))
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string())
        .unwrap_or_else(|| "translator.5028".to_string());
    let abuse = ABUSE_RE
        .get_or_init(|| {
            Regex::new(r#"params_AbusePreventionHelper\s*=\s*\[(\d+),"([^"]+)",(\d+)\]"#).ok()
        })
        .as_ref()
        .and_then(|re| re.captures(html));
    let Some(caps) = abuse else {
        return Err(IngestError::Parse(
            "missing Bing AbusePreventionHelper token".to_string(),
        ));
    };
    if ig.is_empty() {
        return Err(IngestError::Parse("missing Bing IG token".to_string()));
    }
    let key = caps.get(1).map_or("", |m| m.as_str()).to_string();
    let token = caps.get(2).map_or("", |m| m.as_str()).to_string();
    let raw_ttl: i64 = caps
        .get(3)
        .and_then(|m| m.as_str().parse().ok())
        .unwrap_or(600_000);
    let ttl = raw_ttl.max(30_000);
    let duration = ((ttl as f64) * 0.8).round() as i64;
    let clamped = duration.min(10 * 60_000);
    Ok(BingToken {
        ig,
        iid,
        key,
        token,
        cookie,
        expires_at_ms: now_ms.saturating_add(clamped),
    })
}

pub fn parse_bing_response(val: &Value) -> Result<String, IngestError> {
    if let Some(obj) = val.as_object() {
        if obj.contains_key("statusCode") || obj.contains_key("ShowCaptcha") {
            return Err(IngestError::TranslationUnavailable(
                "bing token expired or captcha required".to_string(),
            ));
        }
    }
    parse_edge_response(val)
}

pub fn parse_google_gtx_response(val: &Value) -> Result<String, IngestError> {
    let segments = val
        .as_array()
        .and_then(|arr| arr.first())
        .and_then(Value::as_array)
        .ok_or_else(|| IngestError::Parse("invalid google gtx response".to_string()))?;
    let mut joined = String::new();
    for seg in segments {
        if let Some(piece) = seg.as_array().and_then(|s| s.first()).and_then(Value::as_str) {
            joined.push_str(piece);
        }
    }
    let trimmed = joined.trim();
    if trimmed.is_empty() {
        return Err(IngestError::Parse("google gtx returned empty text".to_string()));
    }
    Ok(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn glossary_placeholders_roundtrip_even_with_fullwidth_brackets() {
        let glossary = vec![GlossaryTerm {
            source: "GlassNews".to_string(),
            target: "镜报".to_string(),
        }];
        let (prepared, reps) = prepare_glossary_placeholders("GlassNews launches Rust v2", &glossary);
        assert_eq!(prepared, "[[GN0]] launches Rust v2");
        let restored = restore_glossary_placeholders("【【GN 0】】 推出 Rust v2", &reps);
        assert_eq!(restored, "镜报 推出 Rust v2");
    }

    #[test]
    fn parses_edge_bing_and_google_payloads() {
        let edge = serde_json::json!([{ "translations": [{ "text": "你好世界" }] }]);
        assert_eq!(parse_edge_response(&edge).unwrap(), "你好世界");
        assert_eq!(parse_bing_response(&edge).unwrap(), "你好世界");

        let bing_err = serde_json::json!({ "statusCode": 401 });
        assert!(parse_bing_response(&bing_err).is_err());

        let gtx = serde_json::json!([[["你好", "Hello"], ["世界", "world"]]]);
        assert_eq!(parse_google_gtx_response(&gtx).unwrap(), "你好世界");
    }

    #[test]
    fn parses_target_lang_aliases() {
        assert_eq!(TargetLang::parse("zh-CN"), Some(TargetLang::Zh));
        assert_eq!(TargetLang::parse("en-US"), Some(TargetLang::En));
        assert_eq!(TargetLang::parse("ja-JP"), Some(TargetLang::Ja));
        assert_eq!(TargetLang::parse("ko-KR"), Some(TargetLang::Ko));
        assert_eq!(TargetLang::parse("fr"), None);
    }

    #[tokio::test]
    async fn seeded_cache_returns_without_network() {
        let client = Arc::new(RoutingClient::new(None).unwrap());
        let translator = FreeTranslator::new(client, RouteMode::Direct, false);
        let hash = translation_text_hash("Hello Rust");
        translator
            .seed_cache("edge-translatetext", TargetLang::Zh, &hash, "你好 Rust".to_string())
            .await;
        let res = translator
            .translate_one("Hello Rust", TargetLang::Zh, &[])
            .await
            .unwrap();
        assert!(res.from_cache);
        assert_eq!(res.translated_text, "你好 Rust");
        assert_eq!(res.engine, "edge-translatetext");
    }
}
