//! Line-delimited JSON-RPC 2.0 Stdio MCP server (`glassnews mcp`).

use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use crate::service::McpService;

/// Run the Stdio MCP server until stdin reaches EOF.
pub async fn run_stdio_server(service: McpService) -> Result<(), String> {
    let stdin = tokio::io::stdin();
    let mut stdout = tokio::io::stdout();
    let mut reader = BufReader::new(stdin);
    let mut line = String::new();

    loop {
        line.clear();
        let n = reader
            .read_line(&mut line)
            .await
            .map_err(|e| format!("STDIO_READ_ERROR: {e}"))?;
        if n == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let req: serde_json::Value = match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(err) => {
                let err_resp = serde_json::json!({
                    "jsonrpc": "2.0",
                    "id": null,
                    "error": { "code": -32700, "message": format!("Parse error: {err}") }
                });
                let out = format!("{err_resp}\n");
                stdout.write_all(out.as_bytes()).await.map_err(|e| e.to_string())?;
                stdout.flush().await.map_err(|e| e.to_string())?;
                continue;
            }
        };
        // Notifications have no `id` and expect no reply.
        let is_notification = req.get("id").is_none();
        let resp = service.handle_jsonrpc(&req).await;
        if !is_notification {
            let out = format!("{resp}\n");
            stdout.write_all(out.as_bytes()).await.map_err(|e| e.to_string())?;
            stdout.flush().await.map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}
