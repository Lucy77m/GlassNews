#![forbid(unsafe_code)]
//! SQLite `STRICT` Schema v1 persistence for GlassNews Rust v2: hardened WAL
//! writer/read-only connections, time-trust CHECK enforcement, FTS5 search,
//! repositories, and strict read-only `v0.1.1` v23 lossless importer.

pub mod conn;
pub mod error;
pub mod import_v011;
pub mod repo;

pub use conn::{
    default_db_path, is_portable_mode, resolve_data_dir, GlassNewsDb, SCHEMA_V1_SQL,
};
pub use error::{DbError, SCHEMA_FAMILY, SUPPORTED_SCHEMA_VERSION};
pub use import_v011::{import_v011_sqlite, AssetVerification, ImportV011Report};
