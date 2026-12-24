use gn_domain::GnError;
use gn_net::{NetError, RouteError};
use thiserror::Error;

/// Ingestion, extraction and free-translation errors.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum IngestError {
    #[error("network error: {0}")]
    Net(#[from] NetError),
    #[error("http status {0}")]
    HttpStatus(u16),
    #[error("unknown source adapter: {0}")]
    UnknownSource(String),
    #[error("parse error: {0}")]
    Parse(String),
    #[error("empty feed: {0}")]
    EmptyFeed(String),
    #[error("article extraction failed: {0}")]
    ArticleExtraction(String),
    #[error("translation rate limited: {0}")]
    TranslationRateLimited(String),
    #[error("translation unavailable: {0}")]
    TranslationUnavailable(String),
}

impl IngestError {
    /// Machine-readable error kind matching probe/source-state conventions.
    #[must_use]
    pub fn error_kind(&self) -> &'static str {
        match self {
            Self::Net(net) => match net {
                NetError::UrlRejected(_) => "ssrf_blocked",
                NetError::Dns(_) => "dns",
                NetError::Transport(msg) if msg.contains("timeout") => "timeout",
                NetError::Transport(_) => "transport",
                NetError::HttpStatus(429) => "rate_limited",
                NetError::HttpStatus(s) if (400..500).contains(s) => "http_4xx",
                NetError::HttpStatus(_) => "http_5xx",
                NetError::TooManyRedirects(_) | NetError::InvalidRedirect => "redirect",
                NetError::BodyTooLarge { .. } => "body_too_large",
                NetError::UnsupportedContentType(_) => "content_type",
                NetError::ProxyNotConfigured | NetError::InvalidConfig(_) => "config",
                NetError::ImageProxy(_) => "image_proxy",
            },
            Self::HttpStatus(429) => "rate_limited",
            Self::HttpStatus(s) if (400..500).contains(s) => "http_4xx",
            Self::HttpStatus(_) => "http_5xx",
            Self::UnknownSource(_) => "unknown_source",
            Self::Parse(_) => "parse_error",
            Self::EmptyFeed(_) => "empty_parse",
            Self::ArticleExtraction(_) => "article_extraction",
            Self::TranslationRateLimited(_) => "rate_limited",
            Self::TranslationUnavailable(_) => "translation_unavailable",
        }
    }

    /// HTTP status code if this error represents an HTTP error response.
    #[must_use]
    pub fn http_status(&self) -> Option<u16> {
        match self {
            Self::HttpStatus(code) | Self::Net(NetError::HttpStatus(code)) => Some(*code),
            _ => None,
        }
    }
}

impl From<RouteError<NetError>> for IngestError {
    fn from(value: RouteError<NetError>) -> Self {
        match value {
            RouteError::Failed(failure) => Self::Net(failure.source),
            RouteError::NoRouteAvailable(_) => Self::Net(NetError::ProxyNotConfigured),
        }
    }
}

impl From<IngestError> for GnError {
    fn from(err: IngestError) -> Self {
        Self::Network {
            code: err.error_kind().to_ascii_uppercase(),
            message: err.to_string(),
        }
    }
}
