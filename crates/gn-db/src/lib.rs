#![forbid(unsafe_code)]
//! SQLite `STRICT` Schema v1 persistence for GlassNews Rust v2: hardened WAL
//! writer/read-only connections, time-trust CHECK enforcement, FTS5 search and
//! M1 repositories.

pub mod conn;
pub mod error;
pub mod repo;

pub use conn::{
    default_db_path, resolve_data_dir, GlassNewsDb, SCHEMA_V1_SQL,
};
pub use error::{DbError, SCHEMA_FAMILY, SUPPORTED_SCHEMA_VERSION};
