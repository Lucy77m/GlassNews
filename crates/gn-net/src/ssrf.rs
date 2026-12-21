//! Post-resolution SSRF guard: custom reqwest DNS resolver, manual hop-by-hop
//! redirect verification, body-size limits and timeouts.

use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Once};
use std::time::Duration;

use gn_domain::{
    classify_ip, parse_public_url_syntax, verify_public_url, UrlRejection, VerifiedPublicUrl,
};
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::header::{CONTENT_TYPE, LOCATION};
use reqwest::{Client, StatusCode};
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
                if !classify_ip(addr.ip()).is_public() {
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

fn map_reqwest_error(err: reqwest::Error) -> NetError {
    if err.is_timeout() {
        NetError::Transport(format!("timeout: {err}"))
    } else if err.is_connect() {
        NetError::Transport(format!("connect failed: {err}"))
    } else if err.is_body() || err.is_decode() {
        NetError::Transport(format!("response body failed: {err}"))
    } else {
        NetError::Transport(err.to_string())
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
            Ok(verify_public_url(raw, &ips)?)
        }
        Some(_) => Ok(verify_public_url(raw, &[])?),
        None => Err(NetError::UrlRejected(UrlRejection::MissingHost)),
    }
}

/// Successful outbound fetch result.
#[derive(Debug, Clone)]
pub struct FetchedResponse {
    pub final_url: VerifiedPublicUrl,
    pub status: u16,
    pub content_type: Option<String>,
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

async fn read_limited_body(
    mut response: reqwest::Response,
    max_bytes: usize,
) -> Result<Vec<u8>, NetError> {
    if let Some(length) = response.content_length() {
        if length > max_bytes as u64 {
            return Err(NetError::BodyTooLarge { limit: max_bytes });
        }
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(map_reqwest_error)? {
        if body.len().saturating_add(chunk.len()) > max_bytes {
            return Err(NetError::BodyTooLarge { limit: max_bytes });
        }
        body.extend_from_slice(&chunk);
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
    let mut current_raw = raw_url.trim().to_owned();
    let mut redirects = 0_u8;

    loop {
        let verified = verify_url_with_dns(&current_raw).await?;

        let response = client
            .get(verified.url().clone())
            .timeout(limits.timeout)
            .send()
            .await
            .map_err(map_reqwest_error)?;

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
            continue;
        }

        let content_type = response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .map(ToOwned::to_owned);
        let bytes = read_limited_body(response, limits.max_bytes).await?;
        return Ok(FetchedResponse {
            final_url: verified,
            status: status.as_u16(),
            content_type,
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
