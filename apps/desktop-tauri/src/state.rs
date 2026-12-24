#![forbid(unsafe_code)]
//! Shared managed application state for `desktop-tauri`.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use gn_db::GlassNewsDb;
use gn_ingest::FreeTranslator;
use gn_net::{ImageCache, RouteMode, RoutingClient};
use gn_vault::PlatformVault;
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

use crate::dto::ReaderWebStateDto;

/// 128 MiB / 2,000 entries bounded LRU disk cache for proxied images.
const IMAGE_CACHE_MAX_BYTES: u64 = 128 * 1024 * 1024;
const IMAGE_CACHE_MAX_ENTRIES: usize = 2000;

/// Runtime state of the isolated 65% Child WebView2.
#[derive(Debug, Clone, Default)]
pub struct ReaderWebRuntime {
    pub mounted: bool,
    pub visible: bool,
    pub url: String,
    pub title: String,
    pub loading: bool,
    pub muted: bool,
    pub error: Option<String>,
}

impl ReaderWebRuntime {
    #[must_use]
    pub fn to_dto(&self) -> ReaderWebStateDto {
        ReaderWebStateDto {
            visible: self.visible,
            url: self.url.clone(),
            title: self.title.clone(),
            loading: self.loading,
            can_go_back: false,
            can_go_forward: false,
            audible: false,
            muted: self.muted,
            error: self.error.clone(),
        }
    }
}

/// Process-wide managed state registered with Tauri.
#[derive(Debug)]
pub struct AppState {
    pub data_dir: PathBuf,
    pub settings_path: PathBuf,
    pub vault_index_path: PathBuf,
    pub db: Mutex<GlassNewsDb>,
    pub vault: PlatformVault,
    pub net: Arc<RoutingClient>,
    pub image_cache: Arc<ImageCache>,
    pub translator: FreeTranslator,
    pub sync_lock: tokio::sync::Mutex<()>,
    pub syncing: AtomicBool,
    pub last_synced_at_ms: AtomicI64,
    pub reader_web: Mutex<ReaderWebRuntime>,
}

impl AppState {
    /// Initialize all isolated Rust v2 stores under `resolve_data_dir()`.
    pub fn init() -> Result<Self, String> {
        let data_dir = gn_db::resolve_data_dir();
        let db_path = data_dir.join("data").join("glassnews.db");
        let settings_path = data_dir.join("settings.json");
        let vault_dir = data_dir.join("vault");
        let vault_index_path = vault_dir.join("index.json");
        let image_cache_dir = data_dir.join("cache").join("images");

        let db = GlassNewsDb::open_writer(&db_path)
            .map_err(|err| format!("open db failed ({}): {err}", err.code()))?;

        let proxy = std::env::var("HTTPS_PROXY")
            .ok()
            .or_else(|| std::env::var("HTTP_PROXY").ok())
            .filter(|value| !value.trim().is_empty());
        let net = Arc::new(
            RoutingClient::new(proxy.as_deref())
                .map_err(|err| format!("net init failed: {err}"))?,
        );
        let image_cache = Arc::new(
            ImageCache::new(&image_cache_dir, IMAGE_CACHE_MAX_BYTES, IMAGE_CACHE_MAX_ENTRIES)
                .map_err(|err| format!("image cache init failed: {err}"))?,
        );
        let translator = FreeTranslator::new(Arc::clone(&net), RouteMode::Direct, false);

        #[cfg(target_os = "windows")]
        let vault = PlatformVault::with_vault_dir(vault_dir);
        #[cfg(not(target_os = "windows"))]
        let vault = PlatformVault::default();

        Ok(Self {
            data_dir,
            settings_path,
            vault_index_path,
            db: Mutex::new(db),
            vault,
            net,
            image_cache,
            translator,
            sync_lock: tokio::sync::Mutex::new(()),
            syncing: AtomicBool::new(false),
            last_synced_at_ms: AtomicI64::new(0),
            reader_web: Mutex::new(ReaderWebRuntime::default()),
        })
    }

    pub fn db_lock(&self) -> MutexGuard<'_, GlassNewsDb> {
        match self.db.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        }
    }

    pub fn reader_lock(&self) -> MutexGuard<'_, ReaderWebRuntime> {
        match self.reader_web.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        }
    }

    #[must_use]
    pub fn last_synced_at_iso(&self) -> Option<String> {
        let ms = self.last_synced_at_ms.load(Ordering::Relaxed);
        if ms > 0 {
            Some(format_iso_utc(ms))
        } else {
            None
        }
    }
}

/// Format a Unix millisecond timestamp as an RFC-3339 UTC string.
#[must_use]
pub fn format_iso_utc(ms: i64) -> String {
    let nanos = i128::from(ms) * 1_000_000;
    OffsetDateTime::from_unix_timestamp_nanos(nanos)
        .ok()
        .and_then(|dt| dt.format(&Rfc3339).ok())
        .unwrap_or_else(|| "1970-01-01T00:00:00Z".to_string())
}

/// Convert `usize` to `u32` saturating safely (never panics).
#[must_use]
pub fn saturating_u32(value: usize) -> u32 {
    u32::try_from(value).unwrap_or(u32::MAX)
}

/// Convert `i64` to `Option<u32>` when non-negative.
#[must_use]
pub fn non_neg_u32(value: i64) -> Option<u32> {
    if value < 0 {
        None
    } else {
        Some(u32::try_from(value).unwrap_or(u32::MAX))
    }
}
