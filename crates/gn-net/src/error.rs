use gn_domain::{GnError, UrlRejection};
use thiserror::Error;

/// Network-layer error with stable codes and explicit route-switch policy.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum NetError {
    #[error("url rejected: {0}")]
    UrlRejected(#[from] UrlRejection),
    #[error("dns resolution failed: {0}")]
    Dns(String),
    #[error("transport failure: {0}")]
    Transport(String),
    #[error("unexpected http status: {0}")]
    HttpStatus(u16),
    #[error("redirect limit exceeded (max {0})")]
    TooManyRedirects(u8),
    #[error("invalid redirect location")]
    InvalidRedirect,
    #[error("response body exceeds limit of {limit} bytes")]
    BodyTooLarge { limit: usize },
    #[error("unsupported content type: {0}")]
    UnsupportedContentType(String),
    #[error("proxy route is not configured")]
    ProxyNotConfigured,
    #[error("invalid network configuration: {0}")]
    InvalidConfig(String),
    #[error("image proxy error: {0}")]
    ImageProxy(String),
}

impl NetError {
    /// Stable machine-readable error code.
    #[must_use]
    pub fn code(&self) -> &'static str {
        match self {
            Self::UrlRejected(_) => "URL_REJECTED",
            Self::Dns(_) => "DNS_FAILED",
            Self::Transport(_) => "NETWORK_TRANSPORT",
            Self::HttpStatus(_) => "HTTP_STATUS",
            Self::TooManyRedirects(_) => "TOO_MANY_REDIRECTS",
            Self::InvalidRedirect => "INVALID_REDIRECT",
            Self::BodyTooLarge { .. } => "BODY_TOO_LARGE",
            Self::UnsupportedContentType(_) => "UNSUPPORTED_CONTENT_TYPE",
            Self::ProxyNotConfigured => "PROXY_NOT_CONFIGURED",
            Self::InvalidConfig(_) => "INVALID_NET_CONFIG",
            Self::ImageProxy(_) => "IMAGE_PROXY_ERROR",
        }
    }

    /// Only genuine transport-layer failures (DNS/connect/timeout/reset/TLS)
    /// may trigger the single fallback route switch. HTTP error statuses,
    /// SSRF rejections, redirect/size limits and parse failures never switch.
    #[must_use]
    pub fn is_transport_failure(&self) -> bool {
        matches!(self, Self::Dns(_) | Self::Transport(_))
    }
}

impl From<NetError> for GnError {
    fn from(err: NetError) -> Self {
        Self::Network {
            code: err.code().to_string(),
            message: err.to_string(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transport_failure_classification() {
        assert!(NetError::Dns("x".into()).is_transport_failure());
        assert!(NetError::Transport("x".into()).is_transport_failure());
        for non_transport in [
            NetError::UrlRejected(UrlRejection::UserInfo),
            NetError::HttpStatus(401),
            NetError::HttpStatus(403),
            NetError::HttpStatus(404),
            NetError::HttpStatus(429),
            NetError::HttpStatus(503),
            NetError::TooManyRedirects(3),
            NetError::InvalidRedirect,
            NetError::BodyTooLarge { limit: 10 },
            NetError::UnsupportedContentType("text/html".into()),
            NetError::ProxyNotConfigured,
            NetError::InvalidConfig("x".into()),
            NetError::ImageProxy("x".into()),
        ] {
            assert!(!non_transport.is_transport_failure(), "{non_transport:?}");
        }
    }

    #[test]
    fn stable_codes() {
        assert_eq!(NetError::Transport("x".into()).code(), "NETWORK_TRANSPORT");
        assert_eq!(NetError::HttpStatus(429).code(), "HTTP_STATUS");
        assert_eq!(
            NetError::UrlRejected(UrlRejection::UserInfo).code(),
            "URL_REJECTED"
        );
    }
}
