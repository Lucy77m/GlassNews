//! Public image proxy: SSRF-checked image fetch, Content-Type whitelist,
//! SHA-256 token mapping and a bounded LRU disk cache.

use std::collections::HashMap;
use std::fmt::Write as _;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use gn_domain::is_valid_proxy_token;
use reqwest::Client;
use sha2::{Digest, Sha256};

use crate::error::NetError;
use crate::ssrf::{fetch_public, FetchLimits};

/// Image MIME types allowed through the proxy. SVG/XML/HTML/JS are rejected.
pub const ALLOWED_IMAGE_MIMES: &[&str] = &[
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/avif",
    "image/bmp",
];

/// Compute the 64-char lowercase SHA-256 hex token for an image URL.
#[must_use]
pub fn token_for_url(url: &str) -> String {
    let digest = Sha256::digest(url.trim().as_bytes());
    let mut hex = String::with_capacity(64);
    for byte in digest {
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

/// Normalize a Content-Type header to an allowed image MIME, or `None`.
#[must_use]
pub fn normalize_image_mime(raw: &str) -> Option<String> {
    let mime = raw.split(';').next()?.trim().to_ascii_lowercase();
    if mime.is_empty() {
        return None;
    }
    if mime == "image/jpg" {
        return Some("image/jpeg".to_string());
    }
    if ALLOWED_IMAGE_MIMES.contains(&mime.as_str()) {
        Some(mime)
    } else {
        None
    }
}

/// Result of proxying an image URL.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProxiedImage {
    pub token: String,
    pub mime: String,
    pub bytes: Vec<u8>,
    /// Final URL after redirects (`None` when served from the disk cache).
    pub final_url: Option<String>,
}

/// Fetch an image through the SSRF-guarded pipeline and validate its
/// Content-Type against the image whitelist.
pub async fn fetch_image(
    client: &Client,
    raw_url: &str,
    limits: &FetchLimits,
) -> Result<ProxiedImage, NetError> {
    let fetched = fetch_public(client, raw_url, limits).await?;
    if !(200..300).contains(&fetched.status) {
        return Err(NetError::HttpStatus(fetched.status));
    }
    let content_type = fetched
        .content_type
        .as_deref()
        .ok_or_else(|| NetError::UnsupportedContentType("missing content-type".to_string()))?;
    let mime = normalize_image_mime(content_type)
        .ok_or_else(|| NetError::UnsupportedContentType(content_type.to_string()))?;
    Ok(ProxiedImage {
        token: token_for_url(raw_url),
        mime,
        bytes: fetched.bytes,
        final_url: Some(fetched.final_url.as_str().to_owned()),
    })
}

#[derive(Debug, Clone)]
struct CacheEntry {
    size: u64,
    last_access: u64,
}

#[derive(Debug, Default)]
struct CacheState {
    entries: HashMap<String, CacheEntry>,
    total_bytes: u64,
    clock: u64,
}

/// Bounded LRU disk cache for proxied image bytes.
///
/// Each entry is a single file `<root>/<token>.img` containing one MIME header
/// line followed by the raw image bytes.
#[derive(Debug)]
pub struct ImageCache {
    dir: PathBuf,
    max_bytes: u64,
    max_entries: usize,
    state: Mutex<CacheState>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| u64::try_from(duration.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

impl ImageCache {
    /// Open (creating if needed) a bounded image cache directory.
    pub fn new(dir: impl Into<PathBuf>, max_bytes: u64, max_entries: usize) -> Result<Self, NetError> {
        let dir = dir.into();
        fs::create_dir_all(&dir).map_err(|err| NetError::ImageProxy(err.to_string()))?;
        let cache = Self {
            dir,
            max_bytes: max_bytes.max(1),
            max_entries: max_entries.max(1),
            state: Mutex::new(CacheState::default()),
        };
        cache.load_existing();
        Ok(cache)
    }

    fn state(&self) -> MutexGuard<'_, CacheState> {
        match self.state.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        }
    }

    fn entry_path(&self, token: &str) -> PathBuf {
        self.dir.join(format!("{token}.img"))
    }

    fn load_existing(&self) {
        let Ok(reader) = fs::read_dir(&self.dir) else {
            return;
        };
        let mut state = self.state();
        for entry in reader.flatten() {
            let path = entry.path();
            if path.extension().and_then(|ext| ext.to_str()) != Some("img") {
                continue;
            }
            let Some(token) = path.file_stem().and_then(|stem| stem.to_str()) else {
                continue;
            };
            if !is_valid_proxy_token(token) {
                continue;
            }
            let Ok(file) = fs::File::open(&path) else {
                continue;
            };
            let mut header = String::new();
            let mut buf_reader = BufReader::new(file);
            if buf_reader.read_line(&mut header).is_err() {
                continue;
            }
            let Some(_mime) = normalize_image_mime(header.trim()) else {
                continue;
            };
            let Ok(meta) = fs::metadata(&path) else {
                continue;
            };
            let size = meta.len();
            let modified_ms = meta
                .modified()
                .ok()
                .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
                .map(|duration| u64::try_from(duration.as_millis()).unwrap_or(0))
                .unwrap_or_else(now_ms);
            state.clock = state.clock.max(modified_ms.saturating_add(1));
            state.total_bytes = state.total_bytes.saturating_add(size);
            state.entries.insert(
                token.to_string(),
                CacheEntry {
                    size,
                    last_access: modified_ms,
                },
            );
        }
    }

    fn validate_token(token: &str) -> Result<(), NetError> {
        if is_valid_proxy_token(token) {
            Ok(())
        } else {
            Err(NetError::ImageProxy(
                "invalid image proxy token".to_string(),
            ))
        }
    }

    /// Look up cached bytes; updates recency on hit.
    pub fn get(&self, token: &str) -> Result<Option<ProxiedImage>, NetError> {
        Self::validate_token(token)?;
        {
            let mut state = self.state();
            if !state.entries.contains_key(token) {
                return Ok(None);
            }
            state.clock = state.clock.saturating_add(1);
            let clock = state.clock;
            if let Some(entry) = state.entries.get_mut(token) {
                entry.last_access = clock;
            }
        }
        let path = self.entry_path(token);
        let bytes = match fs::read(&path) {
            Ok(bytes) => bytes,
            Err(_) => {
                self.remove_internal(token);
                return Ok(None);
            }
        };
        let Some(header_end) = bytes.iter().position(|byte| *byte == b'\n') else {
            self.remove_internal(token);
            return Ok(None);
        };
        let header = String::from_utf8_lossy(&bytes[..header_end]);
        let Some(mime) = normalize_image_mime(&header) else {
            self.remove_internal(token);
            return Ok(None);
        };
        let payload = bytes[header_end + 1..].to_vec();
        Ok(Some(ProxiedImage {
            token: token.to_string(),
            mime,
            bytes: payload,
            final_url: None,
        }))
    }

    /// Store image bytes under `token` and evict least-recently-used entries
    /// until both byte and entry budgets are satisfied.
    pub fn put(&self, token: &str, mime: &str, bytes: &[u8]) -> Result<(), NetError> {
        Self::validate_token(token)?;
        let normalized = normalize_image_mime(mime)
            .ok_or_else(|| NetError::UnsupportedContentType(mime.to_string()))?;
        let mut content = Vec::with_capacity(normalized.len() + 1 + bytes.len());
        content.extend_from_slice(normalized.as_bytes());
        content.push(b'\n');
        content.extend_from_slice(bytes);
        let stored_size = content.len() as u64;
        if stored_size > self.max_bytes {
            return Ok(());
        }

        let path = self.entry_path(token);
        let tmp_path = self
            .dir
            .join(format!("{token}.{}.{}.tmp", std::process::id(), now_ms()));
        fs::write(&tmp_path, &content).map_err(|err| NetError::ImageProxy(err.to_string()))?;
        if let Err(err) = fs::rename(&tmp_path, &path) {
            let _ = fs::remove_file(&tmp_path);
            return Err(NetError::ImageProxy(err.to_string()));
        }

        {
            let mut state = self.state();
            state.clock = state.clock.saturating_add(1);
            let clock = state.clock;
            if let Some(old) = state.entries.remove(token) {
                state.total_bytes = state.total_bytes.saturating_sub(old.size);
            }
            state.total_bytes = state.total_bytes.saturating_add(stored_size);
            state.entries.insert(
                token.to_string(),
                CacheEntry {
                    size: stored_size,
                    last_access: clock,
                },
            );
            while state.total_bytes > self.max_bytes || state.entries.len() > self.max_entries {
                let Some(victim) = state
                    .entries
                    .iter()
                    .min_by_key(|(entry_token, entry)| (entry.last_access, *entry_token))
                    .map(|(entry_token, _)| entry_token.clone())
                else {
                    break;
                };
                if let Some(entry) = state.entries.remove(&victim) {
                    state.total_bytes = state.total_bytes.saturating_sub(entry.size);
                }
                let _ = fs::remove_file(self.entry_path(&victim));
            }
        }
        Ok(())
    }

    fn remove_internal(&self, token: &str) {
        {
            let mut state = self.state();
            if let Some(entry) = state.entries.remove(token) {
                state.total_bytes = state.total_bytes.saturating_sub(entry.size);
            }
        }
        let _ = fs::remove_file(self.entry_path(token));
    }

    /// Remove a cached entry; returns whether it existed.
    pub fn remove(&self, token: &str) -> Result<bool, NetError> {
        Self::validate_token(token)?;
        let existed = self.state().entries.contains_key(token);
        self.remove_internal(token);
        Ok(existed)
    }

    /// Number of cached entries.
    #[must_use]
    pub fn len(&self) -> usize {
        self.state().entries.len()
    }

    /// Whether the cache is empty.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// Total bytes currently tracked (including MIME headers).
    #[must_use]
    pub fn total_bytes(&self) -> u64 {
        self.state().total_bytes
    }

    /// Cache directory path.
    #[must_use]
    pub fn dir(&self) -> &Path {
        &self.dir
    }
}

/// Fetch an image and persist it in the LRU cache, returning the proxied image.
pub async fn fetch_and_cache(
    client: &Client,
    raw_url: &str,
    limits: &FetchLimits,
    cache: &ImageCache,
) -> Result<ProxiedImage, NetError> {
    let token = token_for_url(raw_url);
    if let Some(cached) = cache.get(&token)? {
        return Ok(cached);
    }
    let image = fetch_image(client, raw_url, limits).await?;
    cache.put(&image.token, &image.mime, &image.bytes)?;
    Ok(image)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use std::sync::atomic::{AtomicU64, Ordering};

    use super::*;
    use crate::ssrf::build_direct_client;

    static TOKEN_COUNTER: AtomicU64 = AtomicU64::new(0);

    /// Test helper to generate distinct valid tokens without hashing fixtures.
    fn next_token() -> String {
        let n = TOKEN_COUNTER.fetch_add(1, Ordering::Relaxed);
        let digest = Sha256::digest(n.to_be_bytes());
        let mut hex = String::with_capacity(64);
        for byte in digest {
            let _ = write!(hex, "{byte:02x}");
        }
        hex
    }

    #[test]
    fn token_is_sha256_hex_and_deterministic() {
        let url = "https://img.example.com/photo.png";
        let token = token_for_url(url);
        assert_eq!(token.len(), 64);
        assert!(is_valid_proxy_token(&token));
        assert_eq!(token, token_for_url(url));
        assert_ne!(token, token_for_url("https://img.example.com/other.png"));
    }

    #[test]
    fn mime_whitelist_accepts_images_and_rejects_active_content() {
        assert_eq!(
            normalize_image_mime("image/png; charset=binary"),
            Some("image/png".to_string())
        );
        assert_eq!(
            normalize_image_mime("IMAGE/JPG"),
            Some("image/jpeg".to_string())
        );
        assert_eq!(
            normalize_image_mime("image/webp"),
            Some("image/webp".to_string())
        );
        for bad in [
            "text/html",
            "image/svg+xml",
            "application/javascript",
            "application/octet-stream",
            "",
        ] {
            assert_eq!(normalize_image_mime(bad), None, "{bad}");
        }
    }

    #[test]
    fn cache_roundtrip_and_lru_eviction() {
        let dir = tempfile::tempdir().unwrap();
        let cache = ImageCache::new(dir.path().join("cache"), 1024, 2).unwrap();
        let a = next_token();
        let b = next_token();
        let c = next_token();
        cache.put(&a, "image/png", b"AAAA").unwrap();
        cache.put(&b, "image/jpeg", b"BBBBBB").unwrap();
        assert_eq!(cache.len(), 2);

        // Touch A so B becomes the least-recently-used entry.
        let hit = cache.get(&a).unwrap().unwrap();
        assert_eq!(hit.mime, "image/png");
        assert_eq!(hit.bytes, b"AAAA");
        assert_eq!(hit.token, a);

        cache.put(&c, "image/webp", b"CC").unwrap();
        assert_eq!(cache.len(), 2);
        assert!(cache.get(&b).unwrap().is_none());
        assert!(cache.get(&a).unwrap().is_some());
        assert!(cache.get(&c).unwrap().is_some());
        assert!(cache.total_bytes() <= 1024);
    }

    #[test]
    fn cache_enforces_byte_budget_and_reloads_from_disk() {
        let dir = tempfile::tempdir().unwrap();
        let cache_dir = dir.path().join("cache");
        let cache = ImageCache::new(&cache_dir, 40, 10).unwrap();
        let a = next_token();
        let b = next_token();
        // Header "image/png\n" is 10 bytes + 18 payload bytes = 28 bytes each.
        cache.put(&a, "image/png", &[1_u8; 18]).unwrap();
        assert_eq!(cache.len(), 1);
        cache.put(&b, "image/png", &[2_u8; 18]).unwrap();
        // 56 > 40 => oldest (a) evicted.
        assert_eq!(cache.len(), 1);
        assert!(cache.get(&a).unwrap().is_none());
        assert!(cache.get(&b).unwrap().is_some());

        // Oversized single image is simply not cached.
        let huge = next_token();
        cache.put(&huge, "image/png", &[3_u8; 100]).unwrap();
        assert!(cache.get(&huge).unwrap().is_none());

        let reopened = ImageCache::new(&cache_dir, 40, 10).unwrap();
        let hit = reopened.get(&b).unwrap().unwrap();
        assert_eq!(hit.mime, "image/png");
        assert_eq!(hit.bytes, vec![2_u8; 18]);
    }

    #[test]
    fn cache_rejects_invalid_token_and_bad_mime() {
        let dir = tempfile::tempdir().unwrap();
        let cache = ImageCache::new(dir.path(), 1024, 4).unwrap();
        assert!(matches!(
            cache.get("not-a-token"),
            Err(NetError::ImageProxy(_))
        ));
        let token = next_token();
        assert!(matches!(
            cache.put(&token, "text/html", b"<script>"),
            Err(NetError::UnsupportedContentType(_))
        ));
        assert!(!cache.remove(&token).unwrap());
    }

    #[tokio::test]
    async fn fetch_image_blocks_private_urls_before_network() {
        let client = build_direct_client().unwrap();
        let err = fetch_image(&client, "http://127.0.0.1/a.png", &FetchLimits::image())
            .await
            .unwrap_err();
        assert!(matches!(err, NetError::UrlRejected(_)));
        let err = fetch_image(&client, "http://169.254.169.254/a.png", &FetchLimits::image())
            .await
            .unwrap_err();
        assert!(matches!(err, NetError::UrlRejected(_)));
    }
}
