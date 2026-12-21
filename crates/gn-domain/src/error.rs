use thiserror::Error;

/// Unified, stable error type shared by the GlassNews Rust v2 crates.
///
/// Every variant exposes a stable SCREAMING_SNAKE_CASE code through
/// [`GnError::code`] so IPC, CLI and logs never depend on human wording.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum GnError {
    #[error("invalid timestamp: {0}")]
    InvalidTimestamp(String),
    #[error("url rejected: {0}")]
    UrlRejected(String),
    #[error("invalid vault key: {0}")]
    InvalidVaultKey(String),
    #[error("invalid article block: {0}")]
    InvalidArticleBlock(String),
    #[error("invalid input: {0}")]
    InvalidInput(String),
    #[error("database error [{code}]: {message}")]
    Database { code: String, message: String },
    #[error("network error [{code}]: {message}")]
    Network { code: String, message: String },
    #[error("vault error [{code}]: {message}")]
    Vault { code: String, message: String },
    #[error("serialization error: {0}")]
    Serialization(String),
    #[error("io error: {0}")]
    Io(String),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("{0}")]
    Other(String),
}

impl GnError {
    /// Stable machine-readable error code.
    #[must_use]
    pub fn code(&self) -> &str {
        match self {
            Self::InvalidTimestamp(_) => "INVALID_TIMESTAMP",
            Self::UrlRejected(_) => "URL_REJECTED",
            Self::InvalidVaultKey(_) => "INVALID_VAULT_KEY",
            Self::InvalidArticleBlock(_) => "INVALID_ARTICLE_BLOCK",
            Self::InvalidInput(_) => "INVALID_INPUT",
            Self::Database { code, .. } => code.as_str(),
            Self::Network { code, .. } => code.as_str(),
            Self::Vault { code, .. } => code.as_str(),
            Self::Serialization(_) => "SERIALIZATION_FAILED",
            Self::Io(_) => "IO_FAILED",
            Self::NotFound(_) => "NOT_FOUND",
            Self::Other(_) => "OTHER",
        }
    }
}

impl From<std::io::Error> for GnError {
    fn from(err: std::io::Error) -> Self {
        Self::Io(err.to_string())
    }
}
