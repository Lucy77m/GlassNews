//! Default-off `127.0.0.1`-only loopback HTTP MCP & REST server.
//!
//! Security guardrails:
//! - Strictly binds `127.0.0.1:<port>` (default `18421`), never `0.0.0.0`.
//! - Constant-time `Authorization: Bearer <token>` check on all non-health routes.
//! - Validates `Host` header against `127.0.0.1` / `localhost` (DNS-rebinding guard).
//! - Rejects any cross-origin browser `Origin` header (CSRF guard).
//! - Token-bucket rate limiter returning `429 RATE_LIMITED`.

use std::collections::VecDeque;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;

use crate::redaction::constant_time_eq;
use crate::service::{McpEnvelope, McpGateConfig, McpService};

const MAX_HTTP_BODY_BYTES: usize = 512 * 1024;
const RATE_LIMIT_WINDOW_SECS: u64 = 10;
const RATE_LIMIT_MAX_REQUESTS: usize = 60;

#[derive(Debug)]
struct SharedLoopbackState {
    service: McpService,
    bearer_token: String,
    port: u16,
    recent_hits: Mutex<VecDeque<Instant>>,
}

impl SharedLoopbackState {
    fn check_rate_limit(&self) -> bool {
        let now = Instant::now();
        let Ok(mut guard) = self.recent_hits.lock() else {
            return false;
        };
        while let Some(&front) = guard.front() {
            if now.duration_since(front).as_secs() >= RATE_LIMIT_WINDOW_SECS {
                guard.pop_front();
            } else {
                break;
            }
        }
        if guard.len() >= RATE_LIMIT_MAX_REQUESTS {
            return false;
        }
        guard.push_back(now);
        true
    }
}

/// Live handle to a running `127.0.0.1` loopback MCP server.
#[derive(Debug)]
pub struct LoopbackMcpHandle {
    pub addr: SocketAddr,
    shutdown_tx: Option<oneshot::Sender<()>>,
}

impl LoopbackMcpHandle {
    pub fn stop(&mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
    }
}

impl Drop for LoopbackMcpHandle {
    fn drop(&mut self) {
        self.stop();
    }
}

fn is_valid_loopback_host(host: &str, port: u16) -> bool {
    let h = host.trim().to_ascii_lowercase();
    h == format!("127.0.0.1:{port}")
        || h == format!("localhost:{port}")
        || h == "127.0.0.1"
        || h == "localhost"
}

fn is_allowed_origin(origin: &str) -> bool {
    let o = origin.trim().to_ascii_lowercase();
    o.is_empty()
        || o.starts_with("http://127.0.0.1")
        || o.starts_with("http://localhost")
        || o.starts_with("tauri://localhost")
        || o.starts_with("http://tauri.localhost")
}

async fn write_http_json(stream: &mut TcpStream, status: u16, reason: &str, body: &Value) {
    let payload = serde_json::to_vec(body).unwrap_or_else(|_| b"{}".to_vec());
    let header = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        payload.len()
    );
    let _ = stream.write_all(header.as_bytes()).await;
    let _ = stream.write_all(&payload).await;
    let _ = stream.flush().await;
}

async fn handle_connection(mut stream: TcpStream, state: Arc<SharedLoopbackState>) {
    let mut buf = vec![0_u8; 8192];
    let mut raw = Vec::new();
    let header_end;
    loop {
        match stream.read(&mut buf).await {
            Ok(0) => return,
            Ok(n) => {
                raw.extend_from_slice(&buf[..n]);
                if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                    header_end = pos + 4;
                    break;
                }
                if raw.len() > 32 * 1024 {
                    write_http_json(&mut stream, 431, "Request Header Fields Too Large", &json!({"ok": false})).await;
                    return;
                }
            }
            Err(_) => return,
        }
    }

    let head_str = String::from_utf8_lossy(&raw[..header_end]);
    let mut lines = head_str.lines();
    let req_line = lines.next().unwrap_or_default();
    let mut parts = req_line.split_whitespace();
    let method = parts.next().unwrap_or_default();
    let path = parts.next().unwrap_or_default();

    let mut host_hdr = String::new();
    let mut origin_hdr = String::new();
    let mut auth_hdr = String::new();
    let mut content_length = 0_usize;

    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim();
            match key.as_str() {
                "host" => host_hdr = val.to_string(),
                "origin" => origin_hdr = val.to_string(),
                "authorization" => auth_hdr = val.to_string(),
                "content-length" => content_length = val.parse().unwrap_or(0),
                _ => {}
            }
        }
    }

    // DNS-rebinding & CSRF checks
    if !host_hdr.is_empty() && !is_valid_loopback_host(&host_hdr, state.port) {
        write_http_json(
            &mut stream,
            403,
            "Forbidden",
            &serde_json::to_value(McpEnvelope::err("FORBIDDEN_HOST", "Invalid Host header")).unwrap_or(Value::Null),
        )
        .await;
        return;
    }
    if !is_allowed_origin(&origin_hdr) {
        write_http_json(
            &mut stream,
            403,
            "Forbidden",
            &serde_json::to_value(McpEnvelope::err("FORBIDDEN_ORIGIN", "Cross-origin requests are blocked")).unwrap_or(Value::Null),
        )
        .await;
        return;
    }

    // Rate limit
    if !state.check_rate_limit() {
        write_http_json(
            &mut stream,
            429,
            "Too Many Requests",
            &serde_json::to_value(McpEnvelope::err("RATE_LIMITED", "Too many requests")).unwrap_or(Value::Null),
        )
        .await;
        return;
    }

    // Unauthenticated health probe (zero sensitive data)
    if method == "GET" && path == "/api/v1/health" {
        write_http_json(
            &mut stream,
            200,
            "OK",
            &json!({ "ok": true, "server": "glassnews", "version": "0.1.1" }),
        )
        .await;
        return;
    }

    // Constant-time Bearer auth check
    let supplied = auth_hdr.strip_prefix("Bearer ").unwrap_or_default().trim();
    if state.bearer_token.is_empty()
        || !constant_time_eq(supplied.as_bytes(), state.bearer_token.as_bytes())
    {
        write_http_json(
            &mut stream,
            401,
            "Unauthorized",
            &serde_json::to_value(McpEnvelope::err("UNAUTHORIZED", "Bearer token missing or invalid")).unwrap_or(Value::Null),
        )
        .await;
        return;
    }

    if content_length > MAX_HTTP_BODY_BYTES {
        write_http_json(
            &mut stream,
            413,
            "Payload Too Large",
            &serde_json::to_value(McpEnvelope::err("PAYLOAD_TOO_LARGE", "Body exceeds 512 KiB")).unwrap_or(Value::Null),
        )
        .await;
        return;
    }

    let mut body = raw[header_end..].to_vec();
    while body.len() < content_length {
        match stream.read(&mut buf).await {
            Ok(0) => break,
            Ok(n) => body.extend_from_slice(&buf[..n]),
            Err(_) => return,
        }
    }
    body.truncate(content_length);

    if method == "POST" && path == "/mcp" {
        let req_val: Value = match serde_json::from_slice(&body) {
            Ok(v) => v,
            Err(_) => {
                write_http_json(
                    &mut stream,
                    400,
                    "Bad Request",
                    &json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "Invalid JSON" } }),
                )
                .await;
                return;
            }
        };
        let resp = state.service.handle_jsonrpc(&req_val).await;
        write_http_json(&mut stream, 200, "OK", &resp).await;
        return;
    }

    if method == "POST" {
        if let Some(tool_name) = path.strip_prefix("/api/v1/") {
            let args: Value = if body.is_empty() {
                json!({})
            } else {
                serde_json::from_slice(&body).unwrap_or_else(|_| json!({}))
            };
            let env = state.service.call_tool(tool_name, &args).await;
            let status = if env.ok { 200 } else { 400 };
            write_http_json(
                &mut stream,
                status,
                if env.ok { "OK" } else { "Bad Request" },
                &serde_json::to_value(&env).unwrap_or(Value::Null),
            )
            .await;
            return;
        }
    }

    write_http_json(
        &mut stream,
        404,
        "Not Found",
        &serde_json::to_value(McpEnvelope::err("NOT_FOUND", "Unknown route")).unwrap_or(Value::Null),
    )
    .await;
}

/// Start the strictly `127.0.0.1` loopback HTTP MCP server.
pub async fn start_loopback_http_server(
    data_dir: std::path::PathBuf,
    port: u16,
    bearer_token: String,
    gates: McpGateConfig,
) -> Result<LoopbackMcpHandle, String> {
    if bearer_token.trim().len() < 16 {
        return Err("BEARER_TOKEN_TOO_SHORT".to_string());
    }
    let listener = TcpListener::bind(("127.0.0.1", port))
        .await
        .map_err(|e| format!("LOOPBACK_BIND_FAILED: {e}"))?;
    let addr = listener.local_addr().map_err(|e| e.to_string())?;
    let state = Arc::new(SharedLoopbackState {
        service: McpService::new(data_dir, gates),
        bearer_token,
        port: addr.port(),
        recent_hits: Mutex::new(VecDeque::new()),
    });

    let (shutdown_tx, mut shutdown_rx) = oneshot::channel::<()>();
    tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = &mut shutdown_rx => break,
                accepted = listener.accept() => {
                    if let Ok((stream, _peer)) = accepted {
                        let st = Arc::clone(&state);
                        tokio::spawn(async move {
                            handle_connection(stream, st).await;
                        });
                    }
                }
            }
        }
    });

    Ok(LoopbackMcpHandle {
        addr,
        shutdown_tx: Some(shutdown_tx),
    })
}
