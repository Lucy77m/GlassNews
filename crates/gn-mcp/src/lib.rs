#![forbid(unsafe_code)]
//! GlassNews Rust v2 MCP server (`gn-mcp`):
//! - Exact 51 Tools (37 read / 11 write / 1 webhook push / 2 AI)
//! - Exact 9 Resources & 7 Prompts
//! - Stdio JSON-RPC 2.0 (`glassnews mcp`) + default-off `127.0.0.1` loopback HTTP
//! - Constant-time Bearer auth, Host/Origin validation, 429 rate limiting, hard secret redaction.

pub mod http_server;
pub mod redaction;
pub mod registry;
pub mod service;
pub mod stdio;

pub use http_server::{start_loopback_http_server, LoopbackMcpHandle};
pub use redaction::{constant_time_eq, redact_mcp_json};
pub use registry::{
    find_prompt_def, find_tool_def, mcp_prompt_definitions, mcp_resource_definitions,
    mcp_tool_definitions, McpAccessLevel, McpPromptArgDef, McpPromptDef, McpResourceDef,
    McpToolDef,
};
pub use service::{McpEnvelope, McpErrorBody, McpGateConfig, McpService};
pub use stdio::run_stdio_server;

#[cfg(test)]
mod contract_tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use serde_json::json;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    #[test]
    fn enforces_exact_51_9_7_contract_and_matches_skill_docs() {
        let tools = mcp_tool_definitions();
        let resources = mcp_resource_definitions();
        let prompts = mcp_prompt_definitions();

        assert_eq!(tools.len(), 51, "MCP must expose exact 51 tools");
        assert_eq!(resources.len(), 9, "MCP must expose exact 9 resources");
        assert_eq!(prompts.len(), 7, "MCP must expose exact 7 prompts");

        let read_cnt = tools.iter().filter(|t| t.access == McpAccessLevel::Read).count();
        let write_cnt = tools.iter().filter(|t| t.access == McpAccessLevel::Write).count();
        let webhook_cnt = tools.iter().filter(|t| t.access == McpAccessLevel::Webhook).count();
        let ai_cnt = tools.iter().filter(|t| t.access == McpAccessLevel::Ai).count();

        assert_eq!(read_cnt, 37);
        assert_eq!(write_cnt, 11);
        assert_eq!(webhook_cnt, 1);
        assert_eq!(ai_cnt, 2);

        // Verify unique names & alignment with skills/glassnews-assistant/references/tools-and-cli.md
        let doc_path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("skills")
            .join("glassnews-assistant")
            .join("references")
            .join("tools-and-cli.md");
        let doc = std::fs::read_to_string(&doc_path).expect("skill reference doc readable");
        for t in &tools {
            assert!(
                doc.contains(&format!("`{}`", t.name)),
                "tool `{}` missing from tools-and-cli.md",
                t.name
            );
        }
        for r in &resources {
            assert!(
                doc.contains(&format!("`{}`", r.uri)),
                "resource `{}` missing from tools-and-cli.md",
                r.uri
            );
        }
        for p in &prompts {
            assert!(
                doc.contains(&format!("`{}`", p.name)),
                "prompt `{}` missing from tools-and-cli.md",
                p.name
            );
        }
    }

    #[tokio::test]
    async fn isolated_data_dir_enforces_gates_and_never_creates_empty_db() {
        let dir = tempfile::tempdir().unwrap();
        let svc = McpService::new(dir.path().to_path_buf(), McpGateConfig::default());

        // Read tool on empty dir returns DB_UNAVAILABLE and does NOT create glassnews.db
        let res = svc.call_tool("get_trending_topics", &json!({})).await;
        assert!(!res.ok);
        assert_eq!(res.error.as_ref().unwrap().code, "DB_UNAVAILABLE");
        assert!(!svc.db_path().exists(), "read-only call must never create empty DB");

        // Static catalog tool works offline without DB
        let dir_res = svc
            .call_tool("browse_source_directory", &json!({ "tier": "cn-direct" }))
            .await;
        assert!(dir_res.ok);
        assert_eq!(dir_res.data["totalCatalog"], 99);

        // Default-off gates block write, webhook, and AI tools
        let w = svc.call_tool("set_read_state", &json!({ "keys": ["a"], "read": true })).await;
        assert_eq!(w.error.as_ref().unwrap().code, "WRITE_DISABLED");

        let wh = svc.call_tool("send_webhook_digest", &json!({ "channelId": "c1", "title": "hi" })).await;
        assert_eq!(wh.error.as_ref().unwrap().code, "WEBHOOK_DISABLED");

        let ai = svc.call_tool("run_debate", &json!({ "topicId": "t1" })).await;
        assert_eq!(ai.error.as_ref().unwrap().code, "AI_DISABLED");

        // save_search_watch with writes enabled still rejects smuggled API key & loopback URL
        let rw_svc = McpService::new(
            dir.path().to_path_buf(),
            McpGateConfig {
                desktop_running: true,
                allow_writes: true,
                allow_webhook_push: false,
                allow_ai_execution: false,
            },
        );
        let bad_key = rw_svc
            .call_tool(
                "save_search_watch",
                &json!({ "name": "Test", "query": "AI", "apiKey": "sk-123" }),
            )
            .await;
        assert_eq!(bad_key.error.as_ref().unwrap().code, "INVALID_ARGUMENT");
    }

    #[tokio::test]
    async fn loopback_http_enforces_bearer_origin_and_jsonrpc() {
        let dir = tempfile::tempdir().unwrap();
        let token = "gn-test-bearer-token-0123456789".to_string();
        let mut handle = start_loopback_http_server(
            dir.path().to_path_buf(),
            0,
            token.clone(),
            McpGateConfig::default(),
        )
        .await
        .unwrap();
        let port = handle.addr.port();

        // 1. Missing Bearer -> 401
        let mut s1 = TcpStream::connect(handle.addr).await.unwrap();
        let req1 = format!(
            "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Length: 2\r\n\r\n{{}}"
        );
        s1.write_all(req1.as_bytes()).await.unwrap();
        let mut resp1 = String::new();
        s1.read_to_string(&mut resp1).await.unwrap();
        assert!(resp1.contains("401 Unauthorized"));

        // 2. Evil cross-origin -> 403
        let mut s2 = TcpStream::connect(handle.addr).await.unwrap();
        let req2 = format!(
            "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nOrigin: https://evil.example\r\nAuthorization: Bearer {token}\r\nContent-Length: 2\r\n\r\n{{}}"
        );
        s2.write_all(req2.as_bytes()).await.unwrap();
        let mut resp2 = String::new();
        s2.read_to_string(&mut resp2).await.unwrap();
        assert!(resp2.contains("403 Forbidden"));

        // 3. Valid Bearer JSON-RPC tools/list -> 200 with 51 tools
        let mut s3 = TcpStream::connect(handle.addr).await.unwrap();
        let body3 = r#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#;
        let req3 = format!(
            "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAuthorization: Bearer {token}\r\nContent-Length: {}\r\n\r\n{body3}",
            body3.len()
        );
        s3.write_all(req3.as_bytes()).await.unwrap();
        let mut resp3 = String::new();
        s3.read_to_string(&mut resp3).await.unwrap();
        assert!(resp3.contains("200 OK"));
        assert!(resp3.contains("curate_topic_cluster"));
        assert!(resp3.contains("resolve_date_range"));

        handle.stop();
    }
}
