//! Pure-Rust RFC 5321 / 3207 TLS (465) & STARTTLS (587) SMTP sender over `tokio-rustls`.
//!
//! Hard guardrails:
//! - Rejects CRLF/NUL header injection in `from`, `to`, `subject`, `username`.
//! - Enforces 2 MiB maximum message body size.
//! - Uses `rustls` + `webpki-root-certs` (zero OpenSSL) and never logs SMTP password.

use std::sync::Arc;
use std::time::Duration;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use rustls::pki_types::ServerName;
use rustls::{ClientConfig, RootCertStore};
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::net::TcpStream;
use tokio_rustls::TlsConnector;

const MAX_EMAIL_BYTES: usize = 2 * 1024 * 1024;
const SMTP_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmtpConfig {
    pub enabled: bool,
    pub host: String,
    pub port: u16,
    pub security: String, // "tls" | "starttls"
    pub username: String,
    pub from: String,
    pub to: Vec<String>,
    pub subject_prefix: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmtpSendRequest {
    #[serde(default)]
    pub to: Option<Vec<String>>,
    pub subject: String,
    pub text: String,
    #[serde(default)]
    pub html: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmtpSendResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accepted: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skipped_reason: Option<String>,
}

fn has_header_injection(raw: &str) -> bool {
    raw.bytes().any(|b| matches!(b, b'\r' | b'\n' | 0))
}

fn is_valid_email_addr(addr: &str) -> bool {
    let trimmed = addr.trim();
    if trimmed.is_empty() || trimmed.len() > 254 || has_header_injection(trimmed) {
        return false;
    }
    let Some((local, domain)) = trimmed.split_once('@') else {
        return false;
    };
    !local.is_empty() && domain.contains('.') && !domain.contains(' ')
}

fn build_tls_connector() -> Result<TlsConnector, String> {
    let mut roots = RootCertStore::empty();
    let _ = roots.add_parsable_certificates(
        webpki_root_certs::TLS_SERVER_ROOT_CERTS.iter().cloned(),
    );
    #[allow(deprecated)]
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let cfg = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| format!("SMTP_TLS_CONFIG_ERROR: {e}"))?
        .with_root_certificates(roots)
        .with_no_client_auth();
    Ok(TlsConnector::from(Arc::new(cfg)))
}

async fn read_smtp_response<R: AsyncRead + Unpin>(
    reader: &mut BufReader<R>,
) -> Result<(u16, String), String> {
    let mut full = String::new();
    let mut code = 0_u16;
    loop {
        let mut line = String::new();
        let n = reader
            .read_line(&mut line)
            .await
            .map_err(|e| format!("SMTP_READ_ERROR: {e}"))?;
        if n == 0 {
            return Err("SMTP_UNEXPECTED_EOF".to_string());
        }
        full.push_str(&line);
        if line.len() >= 4 {
            code = line[..3].parse::<u16>().unwrap_or(0);
            if line.as_bytes()[3] == b' ' {
                break;
            }
        } else {
            break;
        }
    }
    Ok((code, full))
}

async fn send_cmd<S: AsyncRead + AsyncWrite + Unpin>(
    reader: &mut BufReader<S>,
    cmd: &str,
    expected_prefix: u16,
) -> Result<String, String> {
    reader
        .get_mut()
        .write_all(cmd.as_bytes())
        .await
        .map_err(|e| format!("SMTP_WRITE_ERROR: {e}"))?;
    reader
        .get_mut()
        .flush()
        .await
        .map_err(|e| format!("SMTP_FLUSH_ERROR: {e}"))?;
    let (code, resp) = read_smtp_response(reader).await?;
    if code / 100 != expected_prefix {
        return Err(format!("SMTP_REJECTED_{code}: {}", resp.trim()));
    }
    Ok(resp)
}

fn dot_stuff(body: &str) -> String {
    let mut out = String::with_capacity(body.len() + 32);
    for line in body.split('\n') {
        let clean = line.trim_end_matches('\r');
        if clean.starts_with('.') {
            out.push('.');
        }
        out.push_str(clean);
        out.push_str("\r\n");
    }
    out
}

#[allow(clippy::too_many_arguments)]
async fn run_smtp_dialog<S: AsyncRead + AsyncWrite + Unpin>(
    stream: S,
    username: &str,
    password: &str,
    from: &str,
    recipients: &[String],
    subject: &str,
    text: &str,
    html: Option<&str>,
    already_greeted: bool,
) -> Result<String, String> {
    let mut reader = BufReader::new(stream);
    if !already_greeted {
        let (code, resp) = read_smtp_response(&mut reader).await?;
        if code != 220 {
            return Err(format!("SMTP_BANNER_ERR_{code}: {}", resp.trim()));
        }
    }
    send_cmd(&mut reader, "EHLO glassnews.local\r\n", 2).await?;

    if !username.trim().is_empty() {
        send_cmd(&mut reader, "AUTH LOGIN\r\n", 3).await?;
        let u64 = BASE64.encode(username.as_bytes());
        send_cmd(&mut reader, &format!("{u64}\r\n"), 3).await?;
        let p64 = BASE64.encode(password.as_bytes());
        send_cmd(&mut reader, &format!("{p64}\r\n"), 2).await?;
    }

    send_cmd(&mut reader, &format!("MAIL FROM:<{from}>\r\n"), 2).await?;
    for rcpt in recipients {
        send_cmd(&mut reader, &format!("RCPT TO:<{rcpt}>\r\n"), 2).await?;
    }
    send_cmd(&mut reader, "DATA\r\n", 3).await?;

    let msg_id = format!("<{}@glassnews.local>", uuid::Uuid::new_v4());
    let to_header = recipients.join(", ");
    let mut data = format!(
        "Message-ID: {msg_id}\r\nFrom: <{from}>\r\nTo: {to_header}\r\nSubject: =?UTF-8?B?{}?=\r\nMIME-Version: 1.0\r\n",
        BASE64.encode(subject.as_bytes())
    );
    if let Some(html_body) = html {
        let boundary = format!("gn-boundary-{}", uuid::Uuid::new_v4().simple());
        data.push_str(&format!(
            "Content-Type: multipart/alternative; boundary=\"{boundary}\"\r\n\r\n--{boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n{}\r\n--{boundary}\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n{}\r\n--{boundary}--\r\n",
            dot_stuff(text),
            dot_stuff(html_body)
        ));
    } else {
        data.push_str("Content-Type: text/plain; charset=UTF-8\r\n\r\n");
        data.push_str(&dot_stuff(text));
    }
    data.push_str(".\r\n");

    send_cmd(&mut reader, &data, 2).await?;
    let _ = send_cmd(&mut reader, "QUIT\r\n", 2).await;
    Ok(msg_id)
}

/// Validate config & request, then send an email over TLS (implicit) or STARTTLS.
pub async fn send_smtp_email(
    config: &SmtpConfig,
    password: Option<&str>,
    req: &SmtpSendRequest,
) -> SmtpSendResult {
    if !config.enabled {
        return SmtpSendResult {
            ok: false,
            accepted: None,
            message_id: None,
            error: None,
            skipped_reason: Some("disabled".to_string()),
        };
    }
    let host = config.host.trim();
    if host.is_empty() || config.port == 0 || !is_valid_email_addr(&config.from) {
        return SmtpSendResult {
            ok: false,
            accepted: None,
            message_id: None,
            error: Some("SMTP host, port, or sender address is missing/invalid".to_string()),
            skipped_reason: Some("missing_config".to_string()),
        };
    }
    let recipients: Vec<String> = req
        .to
        .as_ref()
        .filter(|v| !v.is_empty())
        .unwrap_or(&config.to)
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if recipients.is_empty() || recipients.iter().any(|r| !is_valid_email_addr(r)) {
        return SmtpSendResult {
            ok: false,
            accepted: None,
            message_id: None,
            error: Some("Invalid or empty recipient email address".to_string()),
            skipped_reason: Some("invalid_header".to_string()),
        };
    }
    let full_subject = if config.subject_prefix.trim().is_empty() {
        req.subject.trim().to_string()
    } else {
        format!("{} {}", config.subject_prefix.trim(), req.subject.trim())
    };
    if has_header_injection(&full_subject) || has_header_injection(&config.username) {
        return SmtpSendResult {
            ok: false,
            accepted: None,
            message_id: None,
            error: Some("Header injection characters rejected".to_string()),
            skipped_reason: Some("invalid_header".to_string()),
        };
    }
    let total_bytes = req.text.len() + req.html.as_ref().map_or(0, String::len);
    if total_bytes > MAX_EMAIL_BYTES {
        return SmtpSendResult {
            ok: false,
            accepted: None,
            message_id: None,
            error: Some("Email body exceeds 2 MiB limit".to_string()),
            skipped_reason: Some("too_large".to_string()),
        };
    }
    let pwd = match password.map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) => p,
        None if !config.username.trim().is_empty() => {
            return SmtpSendResult {
                ok: false,
                accepted: None,
                message_id: None,
                error: Some("Missing SMTP password in vault".to_string()),
                skipped_reason: Some("missing_secret".to_string()),
            };
        }
        None => "",
    };

    let fut = async {
        let tcp = TcpStream::connect((host, config.port))
            .await
            .map_err(|e| format!("SMTP_CONNECT_FAILED: {e}"))?;
        let connector = build_tls_connector()?;
        let server_name = ServerName::try_from(host.to_string())
            .map_err(|_| "SMTP_INVALID_TLS_HOST".to_string())?;

        if config.security.eq_ignore_ascii_case("tls") {
            let tls_stream = connector
                .connect(server_name, tcp)
                .await
                .map_err(|e| format!("SMTP_TLS_HANDSHAKE_FAILED: {e}"))?;
            run_smtp_dialog(
                tls_stream,
                &config.username,
                pwd,
                config.from.trim(),
                &recipients,
                &full_subject,
                &req.text,
                req.html.as_deref(),
                false,
            )
            .await
        } else {
            let mut reader = BufReader::new(tcp);
            let (code, resp) = read_smtp_response(&mut reader).await?;
            if code != 220 {
                return Err(format!("SMTP_BANNER_ERR_{code}: {}", resp.trim()));
            }
            send_cmd(&mut reader, "EHLO glassnews.local\r\n", 2).await?;
            send_cmd(&mut reader, "STARTTLS\r\n", 2).await?;
            let raw_tcp = reader.into_inner();
            let tls_stream = connector
                .connect(server_name, raw_tcp)
                .await
                .map_err(|e| format!("SMTP_STARTTLS_FAILED: {e}"))?;
            run_smtp_dialog(
                tls_stream,
                &config.username,
                pwd,
                config.from.trim(),
                &recipients,
                &full_subject,
                &req.text,
                req.html.as_deref(),
                true,
            )
            .await
        }
    };

    match tokio::time::timeout(SMTP_TIMEOUT, fut).await {
        Ok(Ok(message_id)) => SmtpSendResult {
            ok: true,
            accepted: Some(recipients),
            message_id: Some(message_id),
            error: None,
            skipped_reason: None,
        },
        Ok(Err(err)) => SmtpSendResult {
            ok: false,
            accepted: None,
            message_id: None,
            error: Some(err),
            skipped_reason: None,
        },
        Err(_) => SmtpSendResult {
            ok: false,
            accepted: None,
            message_id: None,
            error: Some("SMTP_TIMEOUT".to_string()),
            skipped_reason: None,
        },
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[tokio::test]
    async fn rejects_crlf_injection_and_oversized_body() {
        let cfg = SmtpConfig {
            enabled: true,
            host: "smtp.example.com".to_string(),
            port: 465,
            security: "tls".to_string(),
            username: "user@example.com".to_string(),
            from: "user@example.com".to_string(),
            to: vec!["dest@example.com".to_string()],
            subject_prefix: "[GN]".to_string(),
        };
        let inj = send_smtp_email(
            &cfg,
            Some("secret"),
            &SmtpSendRequest {
                to: None,
                subject: "Hello\r\nBcc: evil@example.com".to_string(),
                text: "body".to_string(),
                html: None,
            },
        )
        .await;
        assert!(!inj.ok);
        assert_eq!(inj.skipped_reason.as_deref(), Some("invalid_header"));

        let big = send_smtp_email(
            &cfg,
            Some("secret"),
            &SmtpSendRequest {
                to: None,
                subject: "Big".to_string(),
                text: "a".repeat(MAX_EMAIL_BYTES + 1),
                html: None,
            },
        )
        .await;
        assert!(!big.ok);
        assert_eq!(big.skipped_reason.as_deref(), Some("too_large"));
    }
}
