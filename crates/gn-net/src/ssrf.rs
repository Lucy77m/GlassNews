//! Post-resolution SSRF guard: custom reqwest DNS resolver, manual hop-by-hop
//! redirect verification, body-size limits and timeouts.

use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Once};
use std::time::Duration;

use gn_domain::{
    classify_ip, is_clash_fake_ip_v4, parse_public_url_syntax, verify_public_url,
    verify_public_url_allowing_tun_fake_ip, UrlRejection, VerifiedPublicUrl,
};
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::header::{HeaderName, HeaderValue, CONTENT_TYPE, LOCATION, SET_COOKIE};
use reqwest::{Client, Method, StatusCode};
use url::Host;

use crate::error::NetError;

/// Default body cap for generic text/JSON responses: 2 MB.
pub const DEFAULT_MAX_BYTES: usize = 2 * 1024 * 1024;
/// Body cap for HTML pages / article extraction: 4 MB.
pub const HTML_MAX_BYTES: usize = 4 * 1024 * 1024;
/// Body cap for proxied images: 10 MB.
pub const IMAGE_MAX_BYTES: usize = 10 * 1024 * 1024;
/// Maximum redirect hops allowed per fetch.
pub const MAX_REDIRECTS: u8 = 3;

/// Limits applied to one outbound fetch.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FetchLimits {
    pub max_bytes: usize,
    pub max_redirects: u8,
    pub timeout: Duration,
}

impl FetchLimits {
    /// Construct explicit limits.
    #[must_use]
    pub const fn new(max_bytes: usize, max_redirects: u8, timeout: Duration) -> Self {
        Self {
            max_bytes,
            max_redirects,
            timeout,
        }
    }

    /// Default limits: 2 MB body, 3 redirects, 20s timeout.
    #[must_use]
    pub const fn text() -> Self {
        Self::new(DEFAULT_MAX_BYTES, MAX_REDIRECTS, Duration::from_secs(20))
    }

    /// HTML article limits: 4 MB body, 3 redirects, 30s timeout.
    #[must_use]
    pub const fn html() -> Self {
        Self::new(HTML_MAX_BYTES, MAX_REDIRECTS, Duration::from_secs(30))
    }

    /// Image proxy limits: 10 MB body, 3 redirects, 20s timeout.
    #[must_use]
    pub const fn image() -> Self {
        Self::new(IMAGE_MAX_BYTES, MAX_REDIRECTS, Duration::from_secs(20))
    }
}

impl Default for FetchLimits {
    fn default() -> Self {
        Self::text()
    }
}

fn boxed_err(message: impl Into<String>) -> Box<dyn std::error::Error + Send + Sync> {
    Box::new(std::io::Error::new(
        std::io::ErrorKind::PermissionDenied,
        message.into(),
    ))
}

/// DNS resolver that rejects any hostname resolving to a non-public address.
///
/// This is the connection-time half of the post-resolution SSRF guard (the
/// other half is [`fetch_public`]'s explicit verification before sending).
#[derive(Debug, Clone, Copy, Default)]
pub struct PublicOnlyResolver;

impl Resolve for PublicOnlyResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let host = name.as_str().to_owned();
        Box::pin(async move {
            let is_literal = host.parse::<IpAddr>().is_ok();
            let addrs: Vec<SocketAddr> = if let Ok(ip) = host.parse::<IpAddr>() {
                vec![SocketAddr::new(ip, 0)]
            } else {
                tokio::net::lookup_host((host.as_str(), 0_u16))
                    .await
                    .map_err(|err| boxed_err(format!("dns lookup failed: {err}")))?
                    .collect()
            };
            if addrs.is_empty() {
                return Err(boxed_err("dns returned no addresses"));
            }
            let mut allowed = Vec::with_capacity(addrs.len());
            for addr in addrs {
                let ok = classify_ip(addr.ip()).is_public()
                    || (!is_literal && is_clash_fake_ip_v4(addr.ip()));
                if !ok {
                    return Err(boxed_err("blocked non-public resolved address"));
                }
                allowed.push(addr);
            }
            Ok(Box::new(allowed.into_iter()) as Addrs)
        })
    }
}

#[allow(deprecated)]
fn ensure_crypto_provider() {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        let _ = rustls::crypto::ring::default_provider().install_default();
    });
}

/// Build the hardened direct HTTP client: rustls-ring provider, public-only
/// DNS resolver, redirects disabled (handled manually) and a browser-like UA.
pub fn build_direct_client() -> Result<Client, NetError> {
    ensure_crypto_provider();
    Client::builder()
        .dns_resolver(Arc::new(PublicOnlyResolver))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ",
            "(KHTML, like Gecko) GlassNews/",
            env!("CARGO_PKG_VERSION")
        ))
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|err| NetError::InvalidConfig(err.to_string()))
}

/// Build an HTTP client that routes through an explicit HTTP(S) proxy while
/// still validating every target URL and redirect hop.
pub fn build_proxy_client(proxy_url: &str) -> Result<Client, NetError> {
    ensure_crypto_provider();
    let parsed = url::Url::parse(proxy_url)
        .map_err(|_| NetError::InvalidConfig("proxy url cannot be parsed".to_string()))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(NetError::InvalidConfig(
            "proxy url must use http or https".to_string(),
        ));
    }
    let proxy = reqwest::Proxy::all(proxy_url)
        .map_err(|err| NetError::InvalidConfig(err.to_string()))?;
    Client::builder()
        .proxy(proxy)
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ",
            "(KHTML, like Gecko) GlassNews/",
            env!("CARGO_PKG_VERSION")
        ))
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|err| NetError::InvalidConfig(err.to_string()))
}

fn format_error_chain(err: &(dyn std::error::Error + 'static)) -> String {
    let mut msg = err.to_string();
    let mut cur = err.source();
    while let Some(src) = cur {
        msg.push_str(": ");
        msg.push_str(&src.to_string());
        cur = src.source();
    }
    msg
}

fn map_reqwest_error(err: reqwest::Error) -> NetError {
    let detail = format_error_chain(&err);
    if err.is_timeout() {
        NetError::Transport(format!("timeout: {detail}"))
    } else if err.is_connect() {
        NetError::Transport(format!("connect failed: {detail}"))
    } else if err.is_body() || err.is_decode() {
        NetError::Transport(format!("response body failed: {detail}"))
    } else {
        NetError::Transport(detail)
    }
}

/// Resolve a domain to all of its IP addresses (no filtering here; the
/// verifier rejects if any address is non-public).
pub async fn resolve_domain_ips(host: &str) -> Result<Vec<IpAddr>, NetError> {
    let normalized = host
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if normalized.is_empty() {
        return Err(NetError::Dns("empty host".to_string()));
    }
    if let Ok(ip) = normalized.parse::<IpAddr>() {
        return Ok(vec![ip]);
    }
    let resolved: Vec<SocketAddr> = tokio::net::lookup_host((normalized.as_str(), 0_u16))
        .await
        .map_err(|err| NetError::Dns(err.to_string()))?
        .collect();
    let ips: Vec<IpAddr> = resolved.into_iter().map(|addr| addr.ip()).collect();
    if ips.is_empty() {
        return Err(NetError::Dns("no addresses returned".to_string()));
    }
    Ok(ips)
}

/// Verify a raw URL including DNS resolution (for domain hosts) and return
/// the typed [`VerifiedPublicUrl`].
pub async fn verify_url_with_dns(raw: &str) -> Result<VerifiedPublicUrl, NetError> {
    let parsed = parse_public_url_syntax(raw)?;
    match parsed.host() {
        Some(Host::Domain(domain)) => {
            let ips = resolve_domain_ips(domain).await?;
            Ok(verify_public_url_allowing_tun_fake_ip(raw, &ips)?)
        }
        Some(_) => Ok(verify_public_url(raw, &[])?),
        None => Err(NetError::UrlRejected(UrlRejection::MissingHost)),
    }
}

/// HTTP method supported by the SSRF-guarded outbound fetcher.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum HttpMethod {
    #[default]
    Get,
    Post,
}

/// Optional headers, method, and body for an outbound public fetch.
#[derive(Debug, Clone, Default)]
pub struct RequestOptions {
    pub method: HttpMethod,
    pub headers: Vec<(String, String)>,
    pub body: Option<Vec<u8>>,
}

impl RequestOptions {
    /// Build a GET request with additional headers.
    #[must_use]
    pub fn get_with_headers(headers: Vec<(String, String)>) -> Self {
        Self {
            method: HttpMethod::Get,
            headers,
            body: None,
        }
    }

    /// Build a POST request with JSON payload and optional extra headers.
    #[must_use]
    pub fn post_json(body: Vec<u8>, mut headers: Vec<(String, String)>) -> Self {
        headers.push(("Content-Type".to_string(), "application/json".to_string()));
        Self {
            method: HttpMethod::Post,
            headers,
            body: Some(body),
        }
    }

    /// Build a POST request with form-urlencoded body and optional extra headers.
    #[must_use]
    pub fn post_form(body: Vec<u8>, mut headers: Vec<(String, String)>) -> Self {
        headers.push((
            "Content-Type".to_string(),
            "application/x-www-form-urlencoded".to_string(),
        ));
        Self {
            method: HttpMethod::Post,
            headers,
            body: Some(body),
        }
    }
}

/// Successful outbound fetch result.
#[derive(Debug, Clone)]
pub struct FetchedResponse {
    pub final_url: VerifiedPublicUrl,
    pub status: u16,
    pub content_type: Option<String>,
    pub set_cookie: Vec<String>,
    pub bytes: Vec<u8>,
    pub redirects: u8,
}

fn is_redirect_status(status: StatusCode) -> bool {
    matches!(status.as_u16(), 301 | 302 | 303 | 307 | 308)
}

/// Compute the next hop for a redirect status. Pure helper: rejects the hop
/// once `redirects_so_far >= max_redirects` (so a max of 3 allows exactly 3
/// redirects and rejects the 4th).
pub fn next_redirect_target(
    current_url: &url::Url,
    location: &str,
    redirects_so_far: u8,
    max_redirects: u8,
) -> Result<(url::Url, u8), NetError> {
    if redirects_so_far >= max_redirects {
        return Err(NetError::TooManyRedirects(max_redirects));
    }
    let next = current_url
        .join(location)
        .map_err(|_| NetError::InvalidRedirect)?;
    Ok((next, redirects_so_far.saturating_add(1)))
}

fn is_missing_tls_close_notify(err: &reqwest::Error) -> bool {
    format_error_chain(err).contains("peer closed connection without sending TLS close_notify")
}

async fn read_limited_body(
    mut response: reqwest::Response,
    max_bytes: usize,
) -> Result<Vec<u8>, NetError> {
    let expected_len = response.content_length();
    if let Some(length) = expected_len {
        if length > max_bytes as u64 {
            return Err(NetError::BodyTooLarge { limit: max_bytes });
        }
    }
    let mut body = Vec::new();
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                if body.len().saturating_add(chunk.len()) > max_bytes {
                    return Err(NetError::BodyTooLarge { limit: max_bytes });
                }
                body.extend_from_slice(&chunk);
            }
            Ok(None) => break,
            Err(err)
                if expected_len.is_none()
                    && !body.is_empty()
                    && is_missing_tls_close_notify(&err) =>
            {
                // Some CN HTTP/1.1 origin servers (e.g. gateway.36kr.com) send
                // Connection: close without Content-Length and tear down TCP
                // without a TLS close_notify alert after the full gzip/JSON
                // payload. Return the already-received bytes so downstream
                // parsers still validate structural completeness.
                break;
            }
            Err(err) => return Err(map_reqwest_error(err)),
        }
    }
    Ok(body)
}

/// Fetch a URL with full SSRF verification at every redirect hop.
///
/// - Every hop is verified structurally and after DNS resolution before any
///   bytes are sent.
/// - Redirects are followed manually, at most `limits.max_redirects` hops
///   (default 3); a 4th redirect is rejected.
/// - Response bodies are capped at `limits.max_bytes`.
pub async fn fetch_public(
    client: &Client,
    raw_url: &str,
    limits: &FetchLimits,
) -> Result<FetchedResponse, NetError> {
    fetch_public_with_options(client, raw_url, limits, &RequestOptions::default()).await
}

/// Fetch a URL with custom HTTP method, headers, and optional body while
/// enforcing post-resolution SSRF checks at every hop.
pub async fn fetch_public_with_options(
    client: &Client,
    raw_url: &str,
    limits: &FetchLimits,
    options: &RequestOptions,
) -> Result<FetchedResponse, NetError> {
    let mut current_raw = raw_url.trim().to_owned();
    let mut redirects = 0_u8;
    let mut current_method = options.method;
    let mut current_body = options.body.clone();

    loop {
        let verified = verify_url_with_dns(&current_raw).await?;
        let reqwest_method = match current_method {
            HttpMethod::Get => Method::GET,
            HttpMethod::Post => Method::POST,
        };
        let mut req = client
            .request(reqwest_method, verified.url().clone())
            .timeout(limits.timeout);
        for (name, value) in &options.headers {
            let trimmed_name = name.trim();
            if trimmed_name.eq_ignore_ascii_case("host")
                || trimmed_name.eq_ignore_ascii_case("content-length")
            {
                continue;
            }
            if matches!(current_method, HttpMethod::Get)
                && trimmed_name.eq_ignore_ascii_case("content-type")
            {
                continue;
            }
            let header_name = HeaderName::from_bytes(trimmed_name.as_bytes())
                .map_err(|err| NetError::InvalidConfig(format!("invalid header name: {err}")))?;
            let header_value = HeaderValue::from_str(value.trim())
                .map_err(|err| NetError::InvalidConfig(format!("invalid header value: {err}")))?;
            req = req.header(header_name, header_value);
        }
        if matches!(current_method, HttpMethod::Post) {
            if let Some(body) = &current_body {
                req = req.body(body.clone());
            }
        }

        let response = req.send().await.map_err(map_reqwest_error)?;

        let status = response.status();
        if is_redirect_status(status) {
            let location = response
                .headers()
                .get(LOCATION)
                .and_then(|value| value.to_str().ok())
                .ok_or(NetError::InvalidRedirect)?;
            let (next, next_redirects) =
                next_redirect_target(verified.url(), location, redirects, limits.max_redirects)?;
            current_raw = next.as_str().to_owned();
            redirects = next_redirects;
            if matches!(status.as_u16(), 301..=303) {
                current_method = HttpMethod::Get;
                current_body = None;
            }
            continue;
        }

        let content_type = response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .map(ToOwned::to_owned);
        let set_cookie = response
            .headers()
            .get_all(SET_COOKIE)
            .iter()
            .filter_map(|value| value.to_str().ok().map(ToOwned::to_owned))
            .collect();
        let bytes = read_limited_body(response, limits.max_bytes).await?;
        return Ok(FetchedResponse {
            final_url: verified,
            status: status.as_u16(),
            content_type,
            set_cookie,
            bytes,
            redirects,
        });
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

    use std::str::FromStr;

    use proptest::prelude::*;

    use super::*;

    #[tokio::test]
    async fn public_only_resolver_blocks_private_literals() {
        let resolver = PublicOnlyResolver;
        let blocked = Name::from_str("127.0.0.1").unwrap();
        assert!(resolver.resolve(blocked).await.is_err());
        let metadata = Name::from_str("169.254.169.254").unwrap();
        assert!(resolver.resolve(metadata).await.is_err());
        let mapped = Name::from_str("::ffff:127.0.0.1").unwrap();
        assert!(resolver.resolve(mapped).await.is_err());
        let public = Name::from_str("8.8.8.8").unwrap();
        let addrs: Vec<SocketAddr> = resolver.resolve(public).await.unwrap().collect();
        assert_eq!(addrs.len(), 1);
        assert_eq!(addrs[0].ip(), "8.8.8.8".parse::<IpAddr>().unwrap());
    }

    #[tokio::test]
    async fn fetch_public_rejects_ssrf_shapes_before_any_network() {
        let client = build_direct_client().unwrap();
        let limits = FetchLimits::text();
        for raw in [
            "http://127.0.0.1/",
            "http://localhost/",
            "http://169.254.169.254/latest/meta-data",
            "http://[::ffff:127.0.0.1]/",
            "https://user:pass@example.com/",
            "https://example.com:8443/",
            "file:///C:/Windows/win.ini",
            "http://10.0.0.1/",
            "",
        ] {
            let err = fetch_public(&client, raw, &limits).await.unwrap_err();
            assert!(
                matches!(err, NetError::UrlRejected(_)),
                "expected UrlRejected for {raw}, got {err:?}"
            );
        }
    }

    #[test]
    fn fetch_limits_apply_expected_caps() {
        assert_eq!(FetchLimits::default().max_bytes, 2 * 1024 * 1024);
        assert_eq!(FetchLimits::html().max_bytes, 4 * 1024 * 1024);
        assert_eq!(FetchLimits::image().max_bytes, 10 * 1024 * 1024);
        assert_eq!(FetchLimits::default().max_redirects, 3);
        assert_eq!(MAX_REDIRECTS, 3);
    }

    #[test]
    fn redirect_helper_allows_three_hops_and_rejects_the_fourth() {
        let start = url::Url::parse("https://example.com/start").unwrap();
        let mut current = start.clone();
        let mut hops = 0_u8;
        for expected in 1..=3_u8 {
            let (next, next_hops) =
                next_redirect_target(&current, "/hop", hops, MAX_REDIRECTS).unwrap();
            assert_eq!(next_hops, expected);
            hops = next_hops;
            current = next;
        }
        assert!(matches!(
            next_redirect_target(&current, "/hop", hops, MAX_REDIRECTS),
            Err(NetError::TooManyRedirects(3))
        ));
        assert!(matches!(
            next_redirect_target(&start, "http://[bad", 0, MAX_REDIRECTS),
            Err(NetError::InvalidRedirect)
        ));
    }

    proptest! {
        #[test]
        fn prop_more_than_max_redirects_always_rejected(
            hops in 0u8..=10,
            max in 0u8..=5,
            path in "[a-z]{1,10}",
        ) {
            let start = url::Url::parse("https://example.com/start").unwrap();
            let result = next_redirect_target(&start, &path, hops, max);
            if hops >= max {
                prop_assert!(matches!(result, Err(NetError::TooManyRedirects(_))));
            } else {
                prop_assert!(result.is_ok());
            }
        }

        #[test]
        fn prop_private_literal_never_reaches_network(
            a in 0u8..=255,
            b in 0u8..=255,
            c in 0u8..=255,
            d in 0u8..=255,
            path in "[a-z/]{0,20}",
        ) {
            let ip = std::net::Ipv4Addr::new(a, b, c, d);
            let raw = format!("http://{ip}/{path}");
            let parsed_ok = parse_public_url_syntax(&raw).is_ok();
            if !classify_ip(IpAddr::V4(ip)).is_public() {
                prop_assert!(!parsed_ok);
            }
        }
    }
}
