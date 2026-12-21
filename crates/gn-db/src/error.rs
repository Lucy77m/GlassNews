use gn_domain::GnError;
use rusqlite::ErrorCode;
use thiserror::Error;

/// Only schema version supported by this binary.
pub const SUPPORTED_SCHEMA_VERSION: i64 = 1;
/// Frozen schema family identifier stored in `schema_meta`.
pub const SCHEMA_FAMILY: &str = "rust-strict-v1";

/// Database error with stable machine-readable codes.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum DbError {
    #[error("database is busy: {0}")]
    Busy(String),
    #[error("database unavailable: {0}")]
    Unavailable(String),
    #[error("schema is newer than supported (found {found}, supported {supported})")]
    SchemaNewerThanSupported { found: i64, supported: i64 },
    #[error("unsupported schema family: {0}")]
    UnsupportedSchemaFamily(String),
    #[error("schema corrupted: {0}")]
    SchemaCorrupt(String),
    #[error("constraint violation: {0}")]
    ConstraintViolation(String),
    #[error("invalid data: {0}")]
    InvalidData(String),
    #[error("sqlite error: {0}")]
    Sqlite(String),
    #[error("io error: {0}")]
    Io(String),
}

impl DbError {
    /// Stable error code returned to CLI/IPC callers.
    #[must_use]
    pub fn code(&self) -> &'static str {
        match self {
            Self::Busy(_) => "DB_BUSY",
            Self::Unavailable(_) => "DB_UNAVAILABLE",
            Self::SchemaNewerThanSupported { .. } => "SCHEMA_NEWER_THAN_SUPPORTED",
            Self::UnsupportedSchemaFamily(_) => "SCHEMA_UNSUPPORTED_FAMILY",
            Self::SchemaCorrupt(_) => "SCHEMA_CORRUPT",
            Self::ConstraintViolation(_) => "DB_CONSTRAINT_VIOLATION",
            Self::InvalidData(_) => "DB_INVALID_DATA",
            Self::Sqlite(_) => "DB_SQLITE_ERROR",
            Self::Io(_) => "DB_IO_ERROR",
        }
    }

    /// Map a `rusqlite::Error` into a stable [`DbError`].
    #[must_use]
    pub fn from_sqlite(err: rusqlite::Error) -> Self {
        if let Some(code) = err.sqlite_error_code() {
            match code {
                ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked => {
                    Self::Busy(err.to_string())
                }
                ErrorCode::CannotOpen | ErrorCode::ReadOnly => {
                    Self::Unavailable(err.to_string())
                }
                ErrorCode::ConstraintViolation => Self::ConstraintViolation(err.to_string()),
                _ => Self::Sqlite(err.to_string()),
            }
        } else {
            Self::Sqlite(err.to_string())
        }
    }
}

impl From<rusqlite::Error> for DbError {
    fn from(err: rusqlite::Error) -> Self {
        Self::from_sqlite(err)
    }
}

impl From<std::io::Error> for DbError {
    fn from(err: std::io::Error) -> Self {
        Self::Io(err.to_string())
    }
}

impl From<DbError> for GnError {
    fn from(err: DbError) -> Self {
        match err {
            DbError::Busy(message) => Self::Database {
                code: "DB_BUSY".to_string(),
                message,
            },
            DbError::Unavailable(message) => Self::Database {
                code: "DB_UNAVAILABLE".to_string(),
                message,
            },
            DbError::SchemaNewerThanSupported { found, supported } => Self::Database {
                code: "SCHEMA_NEWER_THAN_SUPPORTED".to_string(),
                message: format!("found {found}, supported {supported}"),
            },
            other => Self::Database {
                code: other.code().to_string(),
                message: other.to_string(),
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stable_error_codes() {
        assert_eq!(DbError::Busy("x".into()).code(), "DB_BUSY");
        assert_eq!(DbError::Unavailable("x".into()).code(), "DB_UNAVAILABLE");
        assert_eq!(
            DbError::SchemaNewerThanSupported {
                found: 2,
                supported: 1
            }
            .code(),
            "SCHEMA_NEWER_THAN_SUPPORTED"
        );
        assert_eq!(
            DbError::ConstraintViolation("x".into()).code(),
            "DB_CONSTRAINT_VIOLATION"
        );
    }

    #[test]
    fn maps_sqlite_error_codes() {
        let busy = rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_BUSY),
            Some("database is locked".to_string()),
        );
        assert_eq!(DbError::from_sqlite(busy).code(), "DB_BUSY");

        let cannot_open = rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CANTOPEN),
            Some("unable to open database file".to_string()),
        );
        assert_eq!(DbError::from_sqlite(cannot_open).code(), "DB_UNAVAILABLE");
    }
}
