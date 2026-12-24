//! Single-source `auto / direct / proxy` routing policy.
//!
//! Only transport-layer failures (DNS, connect, timeout, reset, TLS) may
//! trigger a single fallback switch. HTTP error statuses (401/403/404/429/5xx),
//! SSRF rejections, redirect/size limits and empty/parse failures never switch.

use reqwest::Client;

use crate::error::NetError;
use crate::ssrf::{
    build_direct_client, build_proxy_client, fetch_public_with_options, FetchLimits,
    FetchedResponse, RequestOptions,
};

/// Concrete transport route.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum RouteKind {
    Direct,
    Proxy,
}

/// Per-source routing mode.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum RouteMode {
    Auto,
    Direct,
    Proxy,
}

impl RouteMode {
    /// Parse the persisted source route setting.
    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "auto" => Some(Self::Auto),
            "direct" => Some(Self::Direct),
            "proxy" => Some(Self::Proxy),
            _ => None,
        }
    }

    /// Canonical string form used in source tables.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::Direct => "direct",
            Self::Proxy => "proxy",
        }
    }
}

/// Ordered route candidates for a mode (at most two, i.e. one fallback switch).
#[must_use]
pub fn route_candidates(mode: RouteMode) -> &'static [RouteKind] {
    match mode {
        RouteMode::Auto => &[RouteKind::Direct, RouteKind::Proxy],
        RouteMode::Direct => &[RouteKind::Direct],
        RouteMode::Proxy => &[RouteKind::Proxy],
    }
}

/// Classify whether an error is a transport-layer failure that may switch.
pub trait FailureClass {
    fn is_transport_failure(&self) -> bool;
}

impl FailureClass for NetError {
    fn is_transport_failure(&self) -> bool {
        NetError::is_transport_failure(self)
    }
}

/// Successful routed outcome.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RouteOutcome<T> {
    pub value: T,
    pub route_used: RouteKind,
    pub attempts: u8,
    pub switched: bool,
}

/// Terminal failure after routing.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RouteFailure<E> {
    pub route: RouteKind,
    pub source: E,
    pub attempts: u8,
    pub switched: bool,
}

/// Routing error wrapper.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RouteError<E> {
    Failed(RouteFailure<E>),
    NoRouteAvailable(RouteMode),
}

impl<E> RouteError<E> {
    /// Underlying error reference.
    #[must_use]
    pub fn source(&self) -> Option<&E> {
        match self {
            Self::Failed(failure) => Some(&failure.source),
            Self::NoRouteAvailable(_) => None,
        }
    }
}

/// Execute a synchronous attempt closure under the routing policy.
pub fn execute_routed<T, E: FailureClass>(
    mode: RouteMode,
    mut attempt: impl FnMut(RouteKind) -> Result<T, E>,
) -> Result<RouteOutcome<T>, RouteError<E>> {
    let candidates = route_candidates(mode);
    let total = candidates.len();
    let mut attempts = 0_u8;
    let mut last_failure: Option<RouteFailure<E>> = None;
    for (index, &route) in candidates.iter().enumerate() {
        attempts = attempts.saturating_add(1);
        match attempt(route) {
            Ok(value) => {
                return Ok(RouteOutcome {
                    value,
                    route_used: route,
                    attempts,
                    switched: index > 0,
                });
            }
            Err(source) => {
                let can_switch = index + 1 < total && source.is_transport_failure();
                let failure = RouteFailure {
                    route,
                    source,
                    attempts,
                    switched: index > 0,
                };
                if !can_switch {
                    return Err(RouteError::Failed(failure));
                }
                last_failure = Some(failure);
            }
        }
    }
    match last_failure {
        Some(failure) => Err(RouteError::Failed(failure)),
        None => Err(RouteError::NoRouteAvailable(mode)),
    }
}

/// Execute an async attempt closure under the routing policy.
pub async fn execute_routed_async<T, E, F, Fut>(
    mode: RouteMode,
    mut attempt: F,
) -> Result<RouteOutcome<T>, RouteError<E>>
where
    E: FailureClass,
    F: FnMut(RouteKind) -> Fut,
    Fut: std::future::Future<Output = Result<T, E>>,
{
    let candidates = route_candidates(mode);
    let total = candidates.len();
    let mut attempts = 0_u8;
    let mut last_failure: Option<RouteFailure<E>> = None;
    for (index, &route) in candidates.iter().enumerate() {
        attempts = attempts.saturating_add(1);
        match attempt(route).await {
            Ok(value) => {
                return Ok(RouteOutcome {
                    value,
                    route_used: route,
                    attempts,
                    switched: index > 0,
                });
            }
            Err(source) => {
                let can_switch = index + 1 < total && source.is_transport_failure();
                let failure = RouteFailure {
                    route,
                    source,
                    attempts,
                    switched: index > 0,
                };
                if !can_switch {
                    return Err(RouteError::Failed(failure));
                }
                last_failure = Some(failure);
            }
        }
    }
    match last_failure {
        Some(failure) => Err(RouteError::Failed(failure)),
        None => Err(RouteError::NoRouteAvailable(mode)),
    }
}

/// Network client holding a direct client and an optional proxy client.
#[derive(Debug, Clone)]
pub struct RoutingClient {
    direct: Client,
    proxy: Option<Client>,
}

impl RoutingClient {
    /// Build the direct client and, when configured, the proxy client.
    pub fn new(proxy_url: Option<&str>) -> Result<Self, NetError> {
        let direct = build_direct_client()?;
        let proxy = match proxy_url {
            Some(raw) if !raw.trim().is_empty() => Some(build_proxy_client(raw.trim())?),
            _ => None,
        };
        Ok(Self { direct, proxy })
    }

    /// Whether a proxy client is configured.
    #[must_use]
    pub fn has_proxy(&self) -> bool {
        self.proxy.is_some()
    }

    /// Borrow the underlying direct client.
    #[must_use]
    pub fn direct_client(&self) -> &Client {
        &self.direct
    }

    /// Fetch a URL under the requested routing mode.
    pub async fn fetch(
        &self,
        raw_url: &str,
        limits: &FetchLimits,
        mode: RouteMode,
    ) -> Result<RouteOutcome<FetchedResponse>, RouteError<NetError>> {
        self.fetch_with_options(raw_url, limits, mode, &RequestOptions::default())
            .await
    }

    /// Fetch a URL with custom HTTP method/headers/body under the requested
    /// routing mode.
    pub async fn fetch_with_options(
        &self,
        raw_url: &str,
        limits: &FetchLimits,
        mode: RouteMode,
        options: &RequestOptions,
    ) -> Result<RouteOutcome<FetchedResponse>, RouteError<NetError>> {
        execute_routed_async(mode, |route| async move {
            match route {
                RouteKind::Direct => {
                    fetch_public_with_options(&self.direct, raw_url, limits, options).await
                }
                RouteKind::Proxy => match &self.proxy {
                    Some(client) => {
                        fetch_public_with_options(client, raw_url, limits, options).await
                    }
                    None => Err(NetError::ProxyNotConfigured),
                },
            }
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

    use super::*;

    #[derive(Debug, Clone, PartialEq, Eq)]
    enum MockError {
        Transport,
        Http(u16),
        EmptyParse,
    }

    impl FailureClass for MockError {
        fn is_transport_failure(&self) -> bool {
            matches!(self, Self::Transport)
        }
    }

    #[test]
    fn auto_switches_once_on_transport_failure() {
        let mut seen = Vec::new();
        let outcome = execute_routed(RouteMode::Auto, |route| {
            seen.push(route);
            match route {
                RouteKind::Direct => Err(MockError::Transport),
                RouteKind::Proxy => Ok("ok"),
            }
        })
        .unwrap();
        assert_eq!(seen, vec![RouteKind::Direct, RouteKind::Proxy]);
        assert_eq!(outcome.route_used, RouteKind::Proxy);
        assert_eq!(outcome.attempts, 2);
        assert!(outcome.switched);
    }

    #[test]
    fn auto_never_switches_on_http_errors_or_empty_parse() {
        for err in [
            MockError::Http(401),
            MockError::Http(403),
            MockError::Http(404),
            MockError::Http(429),
            MockError::Http(500),
            MockError::Http(503),
            MockError::EmptyParse,
        ] {
            let mut calls = 0_u8;
            let failure = execute_routed::<&str, _>(RouteMode::Auto, |_route| {
                calls += 1;
                Err(err.clone())
            })
            .unwrap_err();
            assert_eq!(calls, 1, "must not switch for {err:?}");
            match failure {
                RouteError::Failed(f) => {
                    assert_eq!(f.route, RouteKind::Direct);
                    assert_eq!(f.attempts, 1);
                    assert!(!f.switched);
                    assert_eq!(f.source, err);
                }
                RouteError::NoRouteAvailable(_) => panic!("unexpected"),
            }
        }
    }

    #[test]
    fn direct_and_proxy_modes_only_use_their_own_route() {
        let mut direct_seen = Vec::new();
        let failure = execute_routed::<(), _>(RouteMode::Direct, |route| {
            direct_seen.push(route);
            Err(MockError::Transport)
        })
        .unwrap_err();
        assert_eq!(direct_seen, vec![RouteKind::Direct]);
        match failure {
            RouteError::Failed(f) => {
                assert_eq!(f.route, RouteKind::Direct);
                assert_eq!(f.attempts, 1);
            }
            RouteError::NoRouteAvailable(_) => panic!("unexpected"),
        }

        let mut proxy_seen = Vec::new();
        let outcome = execute_routed::<u32, MockError>(RouteMode::Proxy, |route| {
            proxy_seen.push(route);
            Ok(7_u32)
        })
        .unwrap();
        assert_eq!(proxy_seen, vec![RouteKind::Proxy]);
        assert_eq!(outcome.value, 7);
        assert!(!outcome.switched);
        assert_eq!(outcome.attempts, 1);
    }

    #[test]
    fn auto_direct_success_does_not_touch_proxy() {
        let mut seen = Vec::new();
        let outcome = execute_routed::<u8, MockError>(RouteMode::Auto, |route| {
            seen.push(route);
            Ok(1_u8)
        })
        .unwrap();
        assert_eq!(seen, vec![RouteKind::Direct]);
        assert_eq!(outcome.route_used, RouteKind::Direct);
        assert!(!outcome.switched);
    }

    #[test]
    fn auto_both_transport_failures_end_on_proxy() {
        let failure = execute_routed::<(), _>(RouteMode::Auto, |_route| Err(MockError::Transport))
            .unwrap_err();
        match failure {
            RouteError::Failed(f) => {
                assert_eq!(f.route, RouteKind::Proxy);
                assert_eq!(f.attempts, 2);
                assert!(f.switched);
                assert_eq!(f.source, MockError::Transport);
            }
            RouteError::NoRouteAvailable(_) => panic!("unexpected"),
        }
    }

    #[test]
    fn route_mode_parse_roundtrip() {
        for mode in [RouteMode::Auto, RouteMode::Direct, RouteMode::Proxy] {
            assert_eq!(RouteMode::parse(mode.as_str()), Some(mode));
        }
        assert_eq!(RouteMode::parse("bogus"), None);
    }

    #[tokio::test]
    async fn routing_client_rejects_private_url_without_switching() {
        let client = RoutingClient::new(None).unwrap();
        assert!(!client.has_proxy());
        let failure = client
            .fetch("http://127.0.0.1/secret", &FetchLimits::text(), RouteMode::Auto)
            .await
            .unwrap_err();
        match failure {
            RouteError::Failed(f) => {
                assert_eq!(f.route, RouteKind::Direct);
                assert_eq!(f.attempts, 1);
                assert!(!f.switched);
                assert!(matches!(f.source, NetError::UrlRejected(_)));
            }
            RouteError::NoRouteAvailable(_) => panic!("unexpected"),
        }

        let failure = client
            .fetch("https://example.com/", &FetchLimits::text(), RouteMode::Proxy)
            .await
            .unwrap_err();
        match failure {
            RouteError::Failed(f) => {
                assert_eq!(f.route, RouteKind::Proxy);
                assert_eq!(f.attempts, 1);
                assert_eq!(f.source, NetError::ProxyNotConfigured);
            }
            RouteError::NoRouteAvailable(_) => panic!("unexpected"),
        }
    }
}
