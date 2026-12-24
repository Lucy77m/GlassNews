//! Loopback-only SiYuan Note Kernel API direct push exporter.
//!
//! Security boundary:
//! - Strictly enforces `http://127.0.0.1`, `http://localhost`, or `http://[::1]`.
//! - Hard rejects remote domains, LAN private IPs, HTTPS remote hosts, credentials in URL,
//!   query/hash fragments, and HTTP redirects (`Policy::none()`).
//! - API token is retrieved strictly from `gn-vault` (`siyuan-api-token`) by callers.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use url::Url;

/// Default local SiYuan kernel API base URL.
pub const DEFAULT_SIYUAN_BASE_URL: &str = "http://127.0.0.1:6806";
const SIYUAN_TIMEOUT: Duration = Duration::from_secs(8);

/// SiYuan notebook entry matching `src/contracts/dossier.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SiyuanNotebook {
    pub id: String,
    pub name: String,
    pub closed: Option<bool>,
}

/// SiYuan connection test result matching `src/contracts/dossier.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SiyuanTestResult {
    pub ok: bool,
    pub version: Option<String>,
    pub notebooks: Option<Vec<SiyuanNotebook>>,
    pub error: Option<String>,
}

/// SiYuan dossier export result matching `src/contracts/dossier.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SiyuanExportResult {
    pub ok: bool,
    pub doc_id: Option<String>,
    pub doc_path: Option<String>,
    pub notebook_id: Option<String>,
    pub error: Option<String>,
}

/// Strictly validate that a SiYuan endpoint is an HTTP loopback origin without credentials.
pub fn validate_siyuan_base_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("请填写本机思源笔记接口地址".to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "思源笔记接口地址格式无效".to_string())?;
    if parsed.scheme() != "http" {
        return Err("思源笔记仅允许本机 HTTP 回环地址（127.0.0.1 / localhost / [::1]）".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("思源笔记接口地址不允许包含用户名或密码".to_string());
    }
    let host = parsed
        .host_str()
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(host.as_str(), "127.0.0.1" | "localhost" | "[::1]" | "::1") {
        return Err(
            "出于安全边界，思源笔记导出仅允许本机回环地址（127.0.0.1 / localhost / [::1]）"
                .to_string(),
        );
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("思源笔记接口地址不应包含查询参数或锚点".to_string());
    }
    let port_part = parsed.port().map(|p| format!(":{p}")).unwrap_or_default();
    Ok(format!("http://{host}{port_part}"))
}

fn sanitize_doc_segment(raw: &str, fallback: &str) -> String {
    let mut cleaned = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if (ch as u32) < 0x20 || matches!(ch, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
            cleaned.push(' ');
        } else {
            cleaned.push(ch);
        }
    }
    let s: String = cleaned
        .replace("..", " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(80)
        .collect();
    if s.is_empty() {
        fallback.to_string()
    } else {
        s
    }
}

/// Build a sanitized SiYuan document path under `base_path` (default `/GlassNews/Dossiers`).
#[must_use]
pub fn build_siyuan_doc_path(base_path: Option<&str>, title: &str) -> String {
    let raw_base = base_path.unwrap_or("/GlassNews/Dossiers");
    let mut segments: Vec<String> = raw_base
        .split('/')
        .map(|seg| sanitize_doc_segment(seg, ""))
        .filter(|s| !s.is_empty())
        .collect();
    if segments.is_empty() {
        segments = vec!["GlassNews".to_string(), "Dossiers".to_string()];
    }
    segments.push(sanitize_doc_segment(title, "选题单"));
    format!("/{}", segments.join("/"))
}

async fn post_siyuan_api(
    origin: &str,
    api_path: &str,
    body: &Value,
    token: Option<&str>,
) -> Result<Value, String> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(SIYUAN_TIMEOUT)
        .no_proxy()
        .build()
        .map_err(|e| format!("无法初始化思源客户端: {e}"))?;
    let mut req = client
        .post(format!("{origin}{api_path}"))
        .header("content-type", "application/json")
        .body(body.to_string());
    if let Some(tok) = token.map(str::trim).filter(|s| !s.is_empty()) {
        req = req.header("authorization", format!("Token {tok}"));
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("无法连接本机思源笔记（{e}）"))?;
    if resp.status().is_redirection() {
        return Err("已阻止思源笔记接口重定向，请确认目标为本机思源服务".to_string());
    }
    if resp.status().as_u16() == 401 || resp.status().as_u16() == 403 {
        return Err("思源笔记 API Token 鉴权失败，请检查设置中的 Token".to_string());
    }
    if !resp.status().is_success() {
        return Err(format!("思源笔记接口返回状态 {}", resp.status().as_u16()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("思源笔记响应读取失败: {e}"))?;
    let json: Value = serde_json::from_slice(&bytes)
        .map_err(|e| format!("思源笔记响应解析失败: {e}"))?;
    if let Some(code) = json.get("code").and_then(Value::as_i64) {
        if code != 0 {
            let msg = json
                .get("msg")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| format!("思源笔记返回错误码 {code}"));
            return Err(msg);
        }
    }
    Ok(json.get("data").cloned().unwrap_or(Value::Null))
}

/// List notebooks from the local SiYuan Kernel API.
pub async fn list_siyuan_notebooks(
    base_url: &str,
    token: Option<&str>,
) -> Result<Vec<SiyuanNotebook>, String> {
    let origin = validate_siyuan_base_url(base_url)?;
    let data = post_siyuan_api(&origin, "/api/notebook/lsNotebooks", &serde_json::json!({}), token).await?;
    let rows = data
        .get("notebooks")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let notebooks = rows
        .iter()
        .filter_map(|item| {
            let id = item.get("id").and_then(Value::as_str)?.to_string();
            let name = item.get("name").and_then(Value::as_str)?.to_string();
            let closed = item.get("closed").and_then(Value::as_bool);
            Some(SiyuanNotebook { id, name, closed })
        })
        .collect();
    Ok(notebooks)
}

/// Test connection to local SiYuan Kernel API and fetch version + notebooks.
pub async fn test_siyuan_connection(base_url: &str, token: Option<&str>) -> SiyuanTestResult {
    let origin = match validate_siyuan_base_url(base_url) {
        Ok(o) => o,
        Err(err) => {
            return SiyuanTestResult {
                ok: false,
                version: None,
                notebooks: None,
                error: Some(err),
            };
        }
    };
    let version = match post_siyuan_api(&origin, "/api/system/version", &serde_json::json!({}), token).await {
        Ok(v) => v
            .as_str()
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| v.to_string()),
        Err(err) => {
            return SiyuanTestResult {
                ok: false,
                version: None,
                notebooks: None,
                error: Some(err),
            };
        }
    };
    let notebooks = list_siyuan_notebooks(&origin, token).await.unwrap_or_default();
    SiyuanTestResult {
        ok: true,
        version: Some(version),
        notebooks: Some(notebooks),
        error: None,
    }
}

/// Push a dossier Markdown document directly to a local SiYuan notebook.
pub async fn export_dossier_to_siyuan(
    base_url: &str,
    token: Option<&str>,
    notebook_id: &str,
    base_path: Option<&str>,
    title: &str,
    markdown: &str,
) -> SiyuanExportResult {
    let origin = match validate_siyuan_base_url(base_url) {
        Ok(o) => o,
        Err(err) => {
            return SiyuanExportResult {
                ok: false,
                doc_id: None,
                doc_path: None,
                notebook_id: None,
                error: Some(err),
            };
        }
    };
    let nb = notebook_id.trim();
    if nb.is_empty() {
        return SiyuanExportResult {
            ok: false,
            doc_id: None,
            doc_path: None,
            notebook_id: None,
            error: Some("请先选择目标思源笔记本".to_string()),
        };
    }
    let doc_path = build_siyuan_doc_path(base_path, title);
    match post_siyuan_api(
        &origin,
        "/api/filetree/createDocWithMd",
        &serde_json::json!({
            "notebook": nb,
            "path": doc_path,
            "markdown": markdown,
        }),
        token,
    )
    .await
    {
        Ok(data) => SiyuanExportResult {
            ok: true,
            doc_id: data.as_str().map(ToOwned::to_owned),
            doc_path: Some(doc_path),
            notebook_id: Some(nb.to_string()),
            error: None,
        },
        Err(err) => SiyuanExportResult {
            ok: false,
            doc_id: None,
            doc_path: Some(doc_path),
            notebook_id: Some(nb.to_string()),
            error: Some(err),
        },
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn enforces_loopback_only_siyuan_endpoints() {
        assert_eq!(
            validate_siyuan_base_url("http://127.0.0.1:6806").unwrap(),
            "http://127.0.0.1:6806"
        );
        assert_eq!(
            validate_siyuan_base_url("http://localhost:6806/").unwrap(),
            "http://localhost:6806"
        );
        assert!(validate_siyuan_base_url("http://[::1]:6806").is_ok());
        for bad in [
            "https://127.0.0.1:6806",
            "http://192.168.1.10:6806",
            "http://evil.example:6806",
            "http://user:pass@127.0.0.1:6806",
            "http://127.0.0.1:6806?token=abc",
        ] {
            assert!(validate_siyuan_base_url(bad).is_err(), "expected error for {bad}");
        }
        assert_eq!(
            build_siyuan_doc_path(Some("/GlassNews/../Dossiers"), "AI 进展:2026"),
            "/GlassNews/Dossiers/AI 进展 2026"
        );
    }
}
