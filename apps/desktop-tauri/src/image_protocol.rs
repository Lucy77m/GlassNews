#![forbid(unsafe_code)]
//! `http://gnimg.localhost/<token>` custom URI scheme protocol.
//!
//! Serves external article images strictly via opaque 64-char SHA-256 hex tokens
//! registered in SQLite `image_proxy_map`, backed by `gn-net::image_proxy`
//! (post-resolution SSRF + Content-Type whitelist + bounded LRU disk cache)
//! with `Access-Control-Allow-Origin: *` so WebGL2 `liquid-glass` canvases are
//! never tainted by cross-origin images.

use gn_db::repo::image_proxy::{get_image_proxy_mapping, touch_image_proxy_mapping};
use gn_domain::is_valid_proxy_token;
use gn_ingest::sources::helpers::now_unix_ms;
use gn_net::{fetch_and_cache, FetchLimits};
use tauri::http::{header, Response, StatusCode};
use tauri::Manager;

use crate::state::AppState;

fn plain_response(status: StatusCode, body: &[u8]) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(header::CACHE_CONTROL, "no-store")
        .body(body.to_vec())
        .unwrap_or_else(|_| Response::new(body.to_vec()))
}

fn image_response(mime: &str, bytes: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(header::CACHE_CONTROL, "public, max-age=86400, immutable")
        .body(bytes)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn extract_token(uri_path: &str) -> Option<&str> {
    let trimmed = uri_path.trim_matches('/');
    let token = trimmed.split('/').next()?;
    if is_valid_proxy_token(token) {
        Some(token)
    } else {
        None
    }
}

/// Register the asynchronous `gnimg` protocol handler (`http://gnimg.localhost/<token>`).
pub fn register_image_protocol(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder.register_asynchronous_uri_scheme_protocol("gnimg", |ctx, request, responder| {
        if request.method() == tauri::http::Method::OPTIONS {
            responder.respond(plain_response(StatusCode::NO_CONTENT, b""));
            return;
        }
        if request.method() != tauri::http::Method::GET {
            responder.respond(plain_response(
                StatusCode::METHOD_NOT_ALLOWED,
                b"method not allowed",
            ));
            return;
        }

        let Some(token) = extract_token(request.uri().path()).map(ToOwned::to_owned) else {
            responder.respond(plain_response(
                StatusCode::BAD_REQUEST,
                b"invalid image proxy token",
            ));
            return;
        };

        let app_handle = ctx.app_handle().clone();
        tauri::async_runtime::spawn(async move {
            let state = app_handle.state::<AppState>();

            // 1. Fast path: bounded LRU disk cache hit.
            if let Ok(Some(cached)) = state.image_cache.get(&token) {
                let db = state.db_lock();
                let _ = touch_image_proxy_mapping(db.conn(), &token, now_unix_ms());
                drop(db);
                responder.respond(image_response(&cached.mime, cached.bytes));
                return;
            }

            // 2. Look up registered token -> public URL mapping (never accept raw query URLs).
            let mapped_url = {
                let db = state.db_lock();
                match get_image_proxy_mapping(db.conn(), &token) {
                    Ok(Some(mapping)) => Some(mapping.url),
                    _ => None,
                }
            };
            let Some(url) = mapped_url else {
                responder.respond(plain_response(
                    StatusCode::NOT_FOUND,
                    b"unknown image proxy token",
                ));
                return;
            };

            // 3. Fetch via post-resolution SSRF-checked pipeline and cache.
            let client = state.net.direct_client().clone();
            let cache = std::sync::Arc::clone(&state.image_cache);
            match fetch_and_cache(&client, &url, &FetchLimits::image(), &cache).await {
                Ok(img) => {
                    let db = state.db_lock();
                    let _ = touch_image_proxy_mapping(db.conn(), &token, now_unix_ms());
                    drop(db);
                    responder.respond(image_response(&img.mime, img.bytes));
                }
                Err(_) => {
                    responder.respond(plain_response(
                        StatusCode::BAD_GATEWAY,
                        b"image proxy fetch rejected or failed",
                    ));
                }
            }
        });
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_valid_sha256_token_and_rejects_others() {
        let valid = "a".repeat(64);
        assert_eq!(extract_token(&format!("/{valid}")), Some(valid.as_str()));
        assert_eq!(extract_token("/not-a-token"), None);
        assert_eq!(extract_token("/../etc/passwd"), None);
        assert_eq!(extract_token("/"), None);
    }
}
