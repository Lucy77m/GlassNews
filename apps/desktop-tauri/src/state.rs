#![forbid(unsafe_code)]
//! Shared managed application state for `desktop-tauri`.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use gn_ai::AiAbortRegistry;
use gn_db::repo::stability::{
    probe_storage_writable, record_stability_event, CrashCircuitBreaker, SessionSentinel,
};
use gn_db::{is_portable_mode, GlassNewsDb};
use gn_domain::deeplink::{
    extract_deep_link_from_argv, parse_glassnews_deep_link, DeepLinkEventPayload,
};
use gn_ingest::FreeTranslator;
use gn_mcp::LoopbackMcpHandle;
use gn_net::{ImageCache, RouteMode, RoutingClient};
use gn_sync::LanTransferHandle;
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

/// Runtime stability flags (safe mode, unclean exit, power suspend, storage fault).
#[derive(Debug, Clone, Default)]
pub struct StabilityRuntime {
    pub safe: bool,
    pub unclean: bool,
    pub suspended: bool,
    pub fault: String,
}

/// Process-wide managed state registered with Tauri.
#[derive(Debug)]
pub struct AppState {
    pub data_dir: PathBuf,
    pub portable: bool,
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
    pub startup_ms: AtomicI64,
    pub reader_web: Mutex<ReaderWebRuntime>,
    pub source_routes: Mutex<HashMap<String, RouteMode>>,
    pub lan_transfer: Mutex<Option<LanTransferHandle>>,
    pub mcp_loopback: Mutex<Option<LoopbackMcpHandle>>,
    pub ai_abort: AiAbortRegistry,
    pub stability: Mutex<StabilityRuntime>,
    pub crash_breaker: Mutex<CrashCircuitBreaker>,
    pub sentinel: Mutex<Option<SessionSentinel>>,
    pub deep_links: Mutex<Vec<DeepLinkEventPayload>>,
    pub deep_link_enabled: AtomicBool,
}

impl AppState {
    /// Initialize all isolated Rust v2 stores under `resolve_data_dir()`.
    pub fn init() -> Result<Self, String> {
        let init_started = std::time::Instant::now();
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
            .unwrap_or(0);
        let portable = is_portable_mode();
        let data_dir = gn_db::resolve_data_dir();
        let db_path = data_dir.join("data").join("glassnews.db");
        let settings_path = data_dir.join("settings.json");
        let vault_dir = data_dir.join("vault");
        let vault_index_path = vault_dir.join("index.json");
        let image_cache_dir = data_dir.join("cache").join("images");

        // Start unclean-exit sentinel & 5-minute >=3 crash circuit breaker.
        let sentinel = SessionSentinel::start(&data_dir, now_ms).ok();
        let unclean = sentinel.as_ref().is_some_and(SessionSentinel::was_unclean);
        let mut breaker = CrashCircuitBreaker::load(&data_dir);
        let mut safe_mode = std::env::args().any(|a| a == "--safe-mode");
        if unclean && breaker.record_crash(now_ms) {
            safe_mode = true;
        }

        let db = GlassNewsDb::open_writer(&db_path)
            .map_err(|err| format!("open db failed ({}): {err}", err.code()))?;

        // Run quick_check & write probe on boot.
        let mut fault = String::new();
        if !probe_storage_writable(db.conn()) {
            fault = "integrity-failed".to_string();
            let _ = record_stability_event(db.conn(), "integrity-failed", "error", now_ms);
        }
        if unclean {
            let _ = record_stability_event(db.conn(), "unclean-exit", "warn", now_ms);
        }
        if safe_mode {
            let _ = record_stability_event(db.conn(), "crash-loop", "error", now_ms);
        }

        // Capture any read-only `glassnews://` deep link passed on cold-start argv.
        let mut deep_links = Vec::new();
        let argv: Vec<String> = std::env::args().collect();
        if let Some(raw_url) = extract_deep_link_from_argv(&argv) {
            if let Ok(route) = parse_glassnews_deep_link(&raw_url) {
                deep_links.push(DeepLinkEventPayload {
                    route,
                    raw_url,
                    received_at: format_iso_utc(now_ms),
                });
            }
        }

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

        let startup_elapsed_ms = i64::try_from(init_started.elapsed().as_millis()).unwrap_or(0);

        Ok(Self {
            data_dir,
            portable,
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
            startup_ms: AtomicI64::new(startup_elapsed_ms),
            reader_web: Mutex::new(ReaderWebRuntime::default()),
            source_routes: Mutex::new(HashMap::new()),
            lan_transfer: Mutex::new(None),
            mcp_loopback: Mutex::new(None),
            ai_abort: AiAbortRegistry::default(),
            stability: Mutex::new(StabilityRuntime {
                safe: safe_mode,
                unclean,
                suspended: false,
                fault,
            }),
            crash_breaker: Mutex::new(breaker),
            sentinel: Mutex::new(sentinel),
            deep_links: Mutex::new(deep_links),
            deep_link_enabled: AtomicBool::new(!portable),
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

    pub fn routes_lock(&self) -> MutexGuard<'_, HashMap<String, RouteMode>> {
        match self.source_routes.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        }
    }

    pub fn lan_lock(&self) -> MutexGuard<'_, Option<LanTransferHandle>> {
        match self.lan_transfer.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        }
    }

    pub fn mcp_lock(&self) -> MutexGuard<'_, Option<LoopbackMcpHandle>> {
        match self.mcp_loopback.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        }
    }

    pub fn stability_lock(&self) -> MutexGuard<'_, StabilityRuntime> {
        match self.stability.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        }
    }

    pub fn crash_breaker_lock(&self) -> MutexGuard<'_, CrashCircuitBreaker> {
        match self.crash_breaker.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        }
    }

    pub fn deep_links_lock(&self) -> MutexGuard<'_, Vec<DeepLinkEventPayload>> {
        match self.deep_links.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        }
    }

    /// Cleanly remove `.session-running` sentinel on graceful shutdown or planned relaunch.
    pub fn clear_sentinel(&self) {
        let mut guard = match self.sentinel.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        if let Some(sentinel) = guard.take() {
            sentinel.clear();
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
