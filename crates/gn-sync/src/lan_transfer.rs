//! Ephemeral cert-pinned LAN HTTPS transfer server & `.gnxfer` encrypted migration packages.
//!
//! 100% wire-compatible with `src/core/lan-transfer-protocol-pure.ts` and `src/contracts/lan-transfer.ts`:
//! - Strictly allows RFC1918 (`10/8`, `172.16/12`, `192.168/16`) or Tailscale (`100.64/10`) private IPv4 only.
//! - Ephemeral ECDSA P-256 self-signed X.509 v3 cert (`rcgen`) with IP SAN + SHA-256 DER fingerprint (`certFp`).
//! - Application-layer PBKDF2-HMAC-SHA256 + AES-256-GCM keyed by `(code, certFp)` with AAD.
//! - `.gnxfer` format: `GNXFER/1` header bound as AES-GCM AAD, PBKDF2-HMAC-SHA256 210,000 iterations.
//! - Auto-closes after 5 minutes TTL or first completed sync.

use std::collections::HashSet;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use percent_encoding::{percent_decode_str, utf8_percent_encode, NON_ALPHANUMERIC};
use qrcode::{render::svg, EcLevel, QrCode};
use rand::RngCore;
use rcgen::{CertificateParams, DistinguishedName, DnType, KeyPair, SanType};
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tokio_rustls::TlsAcceptor;

use crate::merge::{merge_envelopes, LocalSyncEnvelope};

/// Default session lifetime (5 minutes).
pub const LAN_TRANSFER_DEFAULT_TTL_MS: i64 = 5 * 60 * 1000;
/// Max HTTP request body accepted by LAN transfer server (4 MiB).
pub const LAN_TRANSFER_MAX_BODY_BYTES: usize = 4 * 1024 * 1024;
/// Pairing URI prefix.
pub const PAIRING_URI_PREFIX: &str = "gnpair://v1?";
const PAIRING_CODE_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/// `.gnxfer` constants matching `src/core/lan-transfer-protocol-pure.ts`.
pub const GNXFER_MAGIC: &str = "GNXFER/1";
pub const GNXFER_KDF: &str = "pbkdf2-sha256";
pub const GNXFER_PBKDF2_ITERATIONS: u32 = 210_000;
pub const GNXFER_MIN_ITERATIONS: u32 = 100_000;
pub const GNXFER_MAX_ITERATIONS: u32 = 600_000;
pub const GNXFER_MAX_PLAINTEXT_BYTES: usize = 8 * 1024 * 1024;
pub const LAN_SESSION_PROTOCOL_VERSION: u32 = 1;
pub const LAN_SESSION_PBKDF2_ITERATIONS: u32 = 120_000;

/// Check whether `host` is a strict RFC1918 or Tailscale CGNAT (`100.64.0.0/10`) IPv4 literal.
#[must_use]
pub fn is_private_lan_ipv4(host: &str) -> bool {
    let Ok(ip) = host.trim().parse::<Ipv4Addr>() else {
        return false;
    };
    let [a, b, _, _] = ip.octets();
    if a == 127 {
        return false;
    }
    a == 10 || (a == 172 && (16..=31).contains(&b)) || (a == 192 && b == 168) || (a == 100 && (64..=127).contains(&b))
}

/// Detect the active local private LAN IPv4 address without sending any network packets.
#[must_use]
pub fn detect_lan_ipv4() -> Option<String> {
    for probe in ["192.168.1.1:80", "10.255.255.1:80", "172.16.0.1:80", "100.100.100.100:80", "1.1.1.1:80"] {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect(probe).is_ok() {
                if let Ok(SocketAddr::V4(v4)) = sock.local_addr() {
                    let s = v4.ip().to_string();
                    if is_private_lan_ipv4(&s) {
                        return Some(s);
                    }
                }
            }
        }
    }
    None
}

/// Validate high-entropy pairing code (16–64 chars, `[A-Za-z0-9_-]`, ≥2 classes, ≥6 distinct chars).
#[must_use]
pub fn validate_pairing_code(code: &str) -> bool {
    let clean = code.trim();
    if !(16..=64).contains(&clean.len()) {
        return false;
    }
    if !clean
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
    {
        return false;
    }
    let distinct: HashSet<u8> = clean.bytes().collect();
    if distinct.len() < 6 {
        return false;
    }
    let mut classes = 0_u8;
    if clean.bytes().any(|b| b.is_ascii_lowercase()) {
        classes += 1;
    }
    if clean.bytes().any(|b| b.is_ascii_uppercase()) {
        classes += 1;
    }
    if clean.bytes().any(|b| b.is_ascii_digit()) {
        classes += 1;
    }
    if clean.bytes().any(|b| matches!(b, b'_' | b'-')) {
        classes += 1;
    }
    if classes < 2 {
        return false;
    }
    for period in 1..=4 {
        if clean.len() % period == 0 {
            let block = &clean[..period];
            if block.repeat(clean.len() / period) == clean {
                return false;
            }
        }
    }
    true
}

/// Generate a 32-char (~160-bit) high-entropy pairing code.
#[must_use]
pub fn generate_pairing_code() -> String {
    let mut rng = rand::thread_rng();
    for _ in 0..8 {
        let mut raw = [0_u8; 20];
        rng.fill_bytes(&mut raw);
        let mut acc: u32 = 0;
        let mut bits: u32 = 0;
        let mut out = String::with_capacity(32);
        for byte in raw {
            acc = (acc << 8) | u32::from(byte);
            bits += 8;
            while bits >= 5 && out.len() < 32 {
                bits -= 5;
                let idx = ((acc >> bits) & 0x1f) as usize;
                out.push(char::from(PAIRING_CODE_ALPHABET[idx]));
            }
        }
        if !out.bytes().any(|b| b.is_ascii_digit()) {
            out.pop();
            out.push('7');
        }
        if validate_pairing_code(&out) {
            return out;
        }
    }
    "GN7K9M3P5Q2R8T4V6W2X9Y3Z5A7B8C4D".to_string()
}

/// Parsed pairing URI info.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanPairingInfo {
    pub version: u32,
    pub host: String,
    pub port: u16,
    pub cert_fp: String,
    pub code: String,
    pub uri: String,
}

fn is_hex_len(raw: &str, expected_chars: usize) -> bool {
    raw.len() == expected_chars && raw.bytes().all(|b| b.is_ascii_hexdigit())
}

fn hex_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

fn hex_decode(hex: &str, expected_bytes: usize) -> Result<Vec<u8>, String> {
    if !is_hex_len(hex, expected_bytes * 2) {
        return Err("十六进制长度或字符无效".to_string());
    }
    let mut out = Vec::with_capacity(expected_bytes);
    for i in (0..hex.len()).step_by(2) {
        let b = u8::from_str_radix(&hex[i..i + 2], 16).map_err(|_| "无效十六进制".to_string())?;
        out.push(b);
    }
    Ok(out)
}

/// Format canonical `gnpair://v1?host=...&port=...&fp=...&code=...` pairing URI.
pub fn format_pairing_uri(host: &str, port: u16, cert_fp: &str, code: &str) -> Result<String, String> {
    let clean_host = host.trim();
    if !is_private_lan_ipv4(clean_host) {
        return Err("配对地址仅允许 RFC1918 或 Tailscale 私有 IPv4".to_string());
    }
    if port < 1024 {
        return Err("配对端口必须在 1024–65535 之间".to_string());
    }
    let fp = cert_fp.trim().to_ascii_lowercase();
    if !is_hex_len(&fp, 64) {
        return Err("证书指纹必须为 64 位十六进制 SHA-256".to_string());
    }
    let clean_code = code.trim();
    if !validate_pairing_code(clean_code) {
        return Err("配对码长度、字符集或熵强度不足".to_string());
    }
    Ok(format!(
        "{PAIRING_URI_PREFIX}host={}&port={port}&fp={fp}&code={}",
        utf8_percent_encode(clean_host, NON_ALPHANUMERIC),
        utf8_percent_encode(clean_code, NON_ALPHANUMERIC),
    ))
}

/// Parse and strictly validate a `gnpair://v1?...` pairing URI.
pub fn parse_pairing_uri(uri: &str) -> Result<LanPairingInfo, String> {
    let clean = uri.trim();
    if clean.is_empty() || clean.len() > 512 {
        return Err("配对码 URI 长度无效".to_string());
    }
    let query = clean
        .strip_prefix(PAIRING_URI_PREFIX)
        .ok_or_else(|| "配对码 URI 必须以 gnpair://v1? 开头".to_string())?;
    let mut host = None;
    let mut port = None;
    let mut fp = None;
    let mut code = None;
    for part in query.split('&') {
        let Some((k, v)) = part.split_once('=') else {
            return Err("配对码 URI 参数格式无效".to_string());
        };
        let key = percent_decode_str(k).decode_utf8_lossy().into_owned();
        let val = percent_decode_str(v).decode_utf8_lossy().into_owned();
        match key.as_str() {
            "host" if host.is_none() => host = Some(val),
            "port" if port.is_none() => {
                port = val.parse::<u16>().ok();
            }
            "fp" if fp.is_none() => fp = Some(val.to_ascii_lowercase()),
            "code" if code.is_none() => code = Some(val),
            _ => return Err("配对码 URI 含未知或重复参数".to_string()),
        }
    }
    let host = host.ok_or_else(|| "缺少 host".to_string())?;
    let port = port.ok_or_else(|| "缺少或无效 port".to_string())?;
    let fp = fp.ok_or_else(|| "缺少 fp".to_string())?;
    let code = code.ok_or_else(|| "缺少 code".to_string())?;
    let canonical = format_pairing_uri(&host, port, &fp, &code)?;
    Ok(LanPairingInfo {
        version: 1,
        host,
        port,
        cert_fp: fp,
        code,
        uri: canonical,
    })
}

/// Render a crisp SVG QR code for the pairing URI.
pub fn render_qr_svg(text: &str) -> Result<String, String> {
    let code = QrCode::with_error_correction_level(text.as_bytes(), EcLevel::M)
        .map_err(|e| format!("QR 编码失败: {e}"))?;
    Ok(code
        .render::<svg::Color<'_>>()
        .min_dimensions(220, 220)
        .dark_color(svg::Color("#191918"))
        .light_color(svg::Color("#ffffff"))
        .build())
}

/// Ephemeral self-signed X.509 certificate for LAN HTTPS transfer.
#[derive(Debug, Clone)]
pub struct GeneratedLanCert {
    pub cert_der: Vec<u8>,
    pub key_pkcs8_der: Vec<u8>,
    pub cert_fp: String,
    pub host: String,
}

/// Generate an ephemeral ECDSA P-256 self-signed X.509 v3 certificate bound to `host`.
pub fn generate_lan_self_signed_cert(host: &str) -> Result<GeneratedLanCert, String> {
    if !is_private_lan_ipv4(host) {
        return Err("LAN_TARGET_MUST_BE_PRIVATE_IPV4".to_string());
    }
    let ip: Ipv4Addr = host
        .trim()
        .parse()
        .map_err(|_| "INVALID_LAN_HOST".to_string())?;
    let key_pair = KeyPair::generate().map_err(|e| format!("生成临时密钥失败: {e}"))?;
    let mut params = CertificateParams::default();
    let mut dn = DistinguishedName::new();
    dn.push(DnType::CommonName, "GlassNews LAN Transfer");
    params.distinguished_name = dn;
    params.subject_alt_names = vec![SanType::IpAddress(IpAddr::V4(ip))];
    let cert = params
        .self_signed(&key_pair)
        .map_err(|e| format!("生成自签证书失败: {e}"))?;
    let cert_der = cert.der().to_vec();
    let key_pkcs8_der = key_pair.serialize_der();
    let digest = Sha256::digest(&cert_der);
    let cert_fp = hex_encode(&digest);
    Ok(GeneratedLanCert {
        cert_der,
        key_pkcs8_der,
        cert_fp,
        host: host.trim().to_string(),
    })
}

/// Application-layer AES-256-GCM envelope for LAN HTTP POST `/sync`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LanSessionCipherEnvelope {
    pub v: u32,
    pub iv: String,
    pub ciphertext: String,
}

fn derive_pbkdf2_key(secret: &str, salt: &[u8], iterations: u32) -> [u8; 32] {
    let mut key = [0_u8; 32];
    pbkdf2::pbkdf2_hmac::<Sha256>(secret.as_bytes(), salt, iterations, &mut key);
    key
}

/// Encrypt a LAN sync JSON body with PBKDF2-HMAC-SHA256 (120k iter) + AES-256-GCM.
pub fn encrypt_lan_session_body(
    plaintext: &str,
    code: &str,
    cert_fp: &str,
) -> Result<LanSessionCipherEnvelope, String> {
    if !validate_pairing_code(code) {
        return Err("配对码无效".to_string());
    }
    let fp = cert_fp.trim().to_ascii_lowercase();
    if !is_hex_len(&fp, 64) {
        return Err("证书指纹无效".to_string());
    }
    let salt = hex_decode(&fp[..32], 16)?;
    let key = derive_pbkdf2_key(code.trim(), &salt, LAN_SESSION_PBKDF2_ITERATIONS);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "AES 初始化失败".to_string())?;
    let mut iv = [0_u8; 12];
    rand::thread_rng().fill_bytes(&mut iv);
    let aad = format!("gnlan/v{LAN_SESSION_PROTOCOL_VERSION}|{fp}");
    let ct = cipher
        .encrypt(
            Nonce::from_slice(&iv),
            Payload {
                msg: plaintext.as_bytes(),
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| "局域网同步加密失败".to_string())?;
    Ok(LanSessionCipherEnvelope {
        v: LAN_SESSION_PROTOCOL_VERSION,
        iv: hex_encode(&iv),
        ciphertext: BASE64.encode(ct),
    })
}

/// Decrypt a LAN sync cipher envelope; rejects tampering or wrong pairing code.
pub fn decrypt_lan_session_body(
    envelope: &LanSessionCipherEnvelope,
    code: &str,
    cert_fp: &str,
) -> Result<String, String> {
    if envelope.v != LAN_SESSION_PROTOCOL_VERSION {
        return Err("局域网同步协议版本不受支持".to_string());
    }
    if !validate_pairing_code(code) {
        return Err("配对码无效".to_string());
    }
    let fp = cert_fp.trim().to_ascii_lowercase();
    if !is_hex_len(&fp, 64) {
        return Err("证书指纹无效".to_string());
    }
    let salt = hex_decode(&fp[..32], 16)?;
    let iv = hex_decode(&envelope.iv, 12)?;
    let ct = BASE64
        .decode(envelope.ciphertext.trim())
        .map_err(|_| "密文 Base64 无效".to_string())?;
    let key = derive_pbkdf2_key(code.trim(), &salt, LAN_SESSION_PBKDF2_ITERATIONS);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "AES 初始化失败".to_string())?;
    let aad = format!("gnlan/v{LAN_SESSION_PROTOCOL_VERSION}|{fp}");
    let pt = cipher
        .decrypt(
            Nonce::from_slice(&iv),
            Payload {
                msg: &ct,
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| "局域网同步密文解密失败：配对码错误或数据被篡改".to_string())?;
    String::from_utf8(pt).map_err(|_| "解密结果不是合法 UTF-8".to_string())
}

/// Optional encrypted credentials inside `.gnxfer` (only when `include_credentials = true`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GnxferCredentialSnapshot {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub webdav: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub feed_sync: Option<Vec<Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub byok: Option<Vec<Value>>,
}

/// `.gnxfer` migration payload matching `src/core/lan-transfer-protocol-pure.ts`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GnxferPayload {
    pub schema: u32,
    pub exported_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settings: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub credentials: Option<GnxferCredentialSnapshot>,
}

/// Unencrypted `.gnxfer` header summary.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GnxferHeaderInfo {
    pub version: u32,
    pub include_credentials: bool,
    pub iterations: u32,
}

fn check_no_forbidden_keys(val: &Value, depth: usize) -> Result<(), String> {
    if depth > 20 {
        return Err("迁移包数据结构嵌套过深".to_string());
    }
    match val {
        Value::Array(items) => {
            for item in items {
                check_no_forbidden_keys(item, depth + 1)?;
            }
        }
        Value::Object(map) => {
            for (k, v) in map {
                let norm: String = k
                    .to_ascii_lowercase()
                    .chars()
                    .filter(|c| *c != '_' && *c != '-')
                    .collect();
                if matches!(norm.as_str(), "externalcommentcache" | "externalcommentcaches") {
                    return Err("迁移包禁止包含外部评论缓存".to_string());
                }
                if matches!(
                    norm.as_str(),
                    "password"
                        | "passphrase"
                        | "apikey"
                        | "apitoken"
                        | "token"
                        | "secret"
                        | "authheader"
                        | "signingsecret"
                        | "webdavpassword"
                        | "byokapikey"
                        | "webhooksecret"
                        | "cookie"
                        | "sessioncookie"
                        | "ssid"
                ) {
                    return Err(format!("迁移包非凭据区禁止包含敏感字段: {k}"));
                }
                check_no_forbidden_keys(v, depth + 1)?;
            }
        }
        _ => {}
    }
    Ok(())
}

fn gnxfer_header_str(flags: &str, iterations: u32, salt_hex: &str, iv_hex: &str) -> String {
    format!("{GNXFER_MAGIC}\nflags={flags}\nkdf={GNXFER_KDF}\niter={iterations}\nsalt={salt_hex}\niv={iv_hex}")
}

/// Encode a passphrase-encrypted `.gnxfer` migration package (100% compatible with mobile/TS core).
pub fn encode_gnxfer_package(
    payload: &GnxferPayload,
    passphrase: &str,
    include_credentials: bool,
) -> Result<String, String> {
    if passphrase.len() < 8 {
        return Err("迁移包口令至少需要 8 个字符".to_string());
    }
    if payload.schema != 1 {
        return Err("迁移包载荷 schema 版本不受支持".to_string());
    }
    if let Some(s) = payload.settings.as_ref() {
        check_no_forbidden_keys(s, 0)?;
    }
    if let Some(d) = payload.data.as_ref() {
        check_no_forbidden_keys(d, 0)?;
    }
    let mut out = payload.clone();
    if !include_credentials {
        out.credentials = None;
    } else if out.credentials.is_none() {
        return Err("已勾选包含凭据但缺少凭据快照".to_string());
    }
    let plaintext = serde_json::to_vec(&out).map_err(|e| format!("序列化失败: {e}"))?;
    if plaintext.len() > GNXFER_MAX_PLAINTEXT_BYTES {
        return Err("迁移包明文体积超过上限".to_string());
    }
    let mut salt = [0_u8; 16];
    let mut iv = [0_u8; 12];
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut iv);
    let salt_hex = hex_encode(&salt);
    let iv_hex = hex_encode(&iv);
    let flags = if include_credentials { "1" } else { "0" };
    let header = gnxfer_header_str(flags, GNXFER_PBKDF2_ITERATIONS, &salt_hex, &iv_hex);
    let key = derive_pbkdf2_key(passphrase, &salt, GNXFER_PBKDF2_ITERATIONS);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "AES 初始化失败".to_string())?;
    let ct = cipher
        .encrypt(
            Nonce::from_slice(&iv),
            Payload {
                msg: &plaintext,
                aad: header.as_bytes(),
            },
        )
        .map_err(|_| "迁移包加密失败".to_string())?;
    Ok(format!("{header}\n{}", BASE64.encode(ct)))
}

struct ParsedGnxfer {
    flags: String,
    include_credentials: bool,
    iterations: u32,
    salt_hex: String,
    iv_hex: String,
    salt: Vec<u8>,
    iv: Vec<u8>,
    ciphertext: Vec<u8>,
}

fn parse_gnxfer_envelope(text: &str) -> Result<ParsedGnxfer, String> {
    let normalized = text.replace("\r\n", "\n");
    let lines: Vec<&str> = normalized.trim_end_matches('\n').split('\n').collect();
    if lines.len() != 7 {
        return Err("迁移包头部或密文结构无效".to_string());
    }
    if lines[0] != GNXFER_MAGIC {
        return Err("迁移包魔数或版本不匹配".to_string());
    }
    let flags = lines[1]
        .strip_prefix("flags=")
        .filter(|f| *f == "0" || *f == "1")
        .ok_or_else(|| "迁移包 flags 字段无效".to_string())?
        .to_string();
    let kdf = lines[2]
        .strip_prefix("kdf=")
        .ok_or_else(|| "迁移包 kdf 字段无效".to_string())?;
    if kdf != GNXFER_KDF {
        return Err("迁移包密钥派生算法不受支持".to_string());
    }
    let iterations: u32 = lines[3]
        .strip_prefix("iter=")
        .and_then(|s| s.parse().ok())
        .filter(|&n| (GNXFER_MIN_ITERATIONS..=GNXFER_MAX_ITERATIONS).contains(&n))
        .ok_or_else(|| "迁移包 PBKDF2 迭代次数超出允许范围".to_string())?;
    let salt_hex = lines[4]
        .strip_prefix("salt=")
        .ok_or_else(|| "迁移包 salt 字段无效".to_string())?
        .to_string();
    let iv_hex = lines[5]
        .strip_prefix("iv=")
        .ok_or_else(|| "迁移包 iv 字段无效".to_string())?
        .to_string();
    let salt = hex_decode(&salt_hex, 16)?;
    let iv = hex_decode(&iv_hex, 12)?;
    let ciphertext = BASE64
        .decode(lines[6].trim())
        .map_err(|_| "迁移包密文 Base64 无效".to_string())?;
    if ciphertext.len() < 17 {
        return Err("迁移包密文长度不足".to_string());
    }
    Ok(ParsedGnxfer {
        include_credentials: flags == "1",
        flags,
        iterations,
        salt_hex,
        iv_hex,
        salt,
        iv,
        ciphertext,
    })
}

/// Inspect `.gnxfer` unencrypted header metadata.
pub fn inspect_gnxfer_package(text: &str) -> Result<GnxferHeaderInfo, String> {
    let env = parse_gnxfer_envelope(text)?;
    Ok(GnxferHeaderInfo {
        version: 1,
        include_credentials: env.include_credentials,
        iterations: env.iterations,
    })
}

/// Decrypt and validate a `.gnxfer` migration package.
pub fn decode_gnxfer_package(text: &str, passphrase: &str) -> Result<GnxferPayload, String> {
    if passphrase.is_empty() {
        return Err("缺少迁移包口令".to_string());
    }
    let env = parse_gnxfer_envelope(text)?;
    let header = gnxfer_header_str(&env.flags, env.iterations, &env.salt_hex, &env.iv_hex);
    let key = derive_pbkdf2_key(passphrase, &env.salt, env.iterations);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "AES 初始化失败".to_string())?;
    let pt = cipher
        .decrypt(
            Nonce::from_slice(&env.iv),
            Payload {
                msg: &env.ciphertext,
                aad: header.as_bytes(),
            },
        )
        .map_err(|_| "迁移包解密失败：口令错误或密文被篡改".to_string())?;
    let payload: GnxferPayload =
        serde_json::from_slice(&pt).map_err(|_| "迁移包明文不是合法 JSON".to_string())?;
    if payload.schema != 1 {
        return Err("迁移包载荷 schema 版本不受支持".to_string());
    }
    if !env.include_credentials && payload.credentials.is_some() {
        return Err("迁移包声明不含凭据但检测到凭据快照".to_string());
    }
    if let Some(s) = payload.settings.as_ref() {
        check_no_forbidden_keys(s, 0)?;
    }
    if let Some(d) = payload.data.as_ref() {
        check_no_forbidden_keys(d, 0)?;
    }
    Ok(payload)
}

/// Public session info returned to frontend UI (`src/contracts/lan-transfer.ts`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanTransferSessionInfo {
    pub host: String,
    pub port: u16,
    pub cert_fp: String,
    pub code: String,
    pub pairing_uri: String,
    pub qr_svg: String,
    pub started_at: String,
    pub expires_at: String,
}

/// Live handle to a running temporary LAN HTTPS transfer server.
#[derive(Debug)]
pub struct LanTransferHandle {
    pub info: LanTransferSessionInfo,
    pub expires_at_ms: i64,
    sync_count: Arc<AtomicUsize>,
    shutdown_tx: Option<oneshot::Sender<()>>,
}

impl LanTransferHandle {
    /// Number of completed sync handshakes on this session.
    #[must_use]
    pub fn sync_count(&self) -> usize {
        self.sync_count.load(Ordering::SeqCst)
    }

    /// Stop the ephemeral HTTPS server immediately.
    pub fn stop(&mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
    }
}

impl Drop for LanTransferHandle {
    fn drop(&mut self) {
        self.stop();
    }
}

fn format_iso(ms: i64) -> String {
    time::OffsetDateTime::from_unix_timestamp_nanos(i128::from(ms) * 1_000_000)
        .ok()
        .and_then(|dt| dt.format(&time::format_description::well_known::Rfc3339).ok())
        .unwrap_or_else(|| "1970-01-01T00:00:00Z".to_string())
}

fn http_json_response(status: &str, body: &str) -> Vec<u8> {
    format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
    .into_bytes()
}

/// Start an ephemeral cert-pinned HTTPS LAN transfer server on private IPv4 + random port.
pub async fn start_lan_transfer_server(
    host_override: Option<String>,
    local_envelope: LocalSyncEnvelope,
    now_ms: i64,
    ttl_ms: i64,
) -> Result<LanTransferHandle, String> {
    let host = match host_override {
        Some(h) if !h.trim().is_empty() => h.trim().to_string(),
        _ => detect_lan_ipv4()
            .ok_or_else(|| "未检测到可用的局域网私有 IPv4（RFC1918 / Tailscale），无法启动局域网传书".to_string())?,
    };
    let cert = generate_lan_self_signed_cert(&host)?;
    let code = generate_pairing_code();

    let cert_chain = vec![CertificateDer::from(cert.cert_der.clone())];
    let private_key = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(cert.key_pkcs8_der.clone()));
    #[allow(deprecated)]
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let tls_config = rustls::ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| format!("TLS 协议配置失败: {e}"))?
        .with_no_client_auth()
        .with_single_cert(cert_chain, private_key)
        .map_err(|e| format!("TLS 配置失败: {e}"))?;
    let acceptor = TlsAcceptor::from(Arc::new(tls_config));

    let bind_ip: Ipv4Addr = host
        .parse()
        .map_err(|_| "局域网 IPv4 无效".to_string())?;
    let listener = TcpListener::bind(SocketAddr::new(IpAddr::V4(bind_ip), 0))
        .await
        .map_err(|e| format!("无法绑定局域网 HTTPS 端口: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("无法读取绑定端口: {e}"))?
        .port();
    let pairing_uri = format_pairing_uri(&host, port, &cert.cert_fp, &code)?;
    let qr_svg = render_qr_svg(&pairing_uri)?;
    let expires_at_ms = now_ms + ttl_ms.max(30_000);

    let info = LanTransferSessionInfo {
        host,
        port,
        cert_fp: cert.cert_fp.clone(),
        code: code.clone(),
        pairing_uri,
        qr_svg,
        started_at: format_iso(now_ms),
        expires_at: format_iso(expires_at_ms),
    };

    let sync_count = Arc::new(AtomicUsize::new(0));
    let sync_count_bg = Arc::clone(&sync_count);
    let (shutdown_tx, mut shutdown_rx) = oneshot::channel::<()>();
    let ttl_duration = Duration::from_millis(u64::try_from(ttl_ms.max(30_000)).unwrap_or(300_000));
    let cert_fp_bg = cert.cert_fp;
    let code_bg = code;

    tokio::spawn(async move {
        let deadline = tokio::time::sleep(ttl_duration);
        tokio::pin!(deadline);
        loop {
            tokio::select! {
                _ = &mut shutdown_rx => break,
                _ = &mut deadline => break,
                accepted = listener.accept() => {
                    let Ok((stream, _peer)) = accepted else { continue };
                    let Ok(mut tls_stream) = acceptor.accept(stream).await else { continue };
                    let mut buf = vec![0_u8; 64 * 1024];
                    let mut total = Vec::new();
                    let read_res = tokio::time::timeout(Duration::from_secs(10), async {
                        loop {
                            let n = tls_stream.read(&mut buf).await.unwrap_or(0);
                            if n == 0 {
                                break;
                            }
                            total.extend_from_slice(&buf[..n]);
                            if total.len() > LAN_TRANSFER_MAX_BODY_BYTES {
                                break;
                            }
                            if let Some(hdr_end) = total.windows(4).position(|w| w == b"\r\n\r\n") {
                                let hdr_str = String::from_utf8_lossy(&total[..hdr_end]);
                                let content_len: usize = hdr_str
                                    .lines()
                                    .find_map(|l| {
                                        let (k, v) = l.split_once(':')?;
                                        if k.trim().eq_ignore_ascii_case("content-length") {
                                            v.trim().parse().ok()
                                        } else {
                                            None
                                        }
                                    })
                                    .unwrap_or(0);
                                if total.len() >= hdr_end + 4 + content_len {
                                    break;
                                }
                            }
                        }
                    }).await;
                    if read_res.is_err() || total.is_empty() {
                        continue;
                    }
                    let req_head_end = total
                        .windows(4)
                        .position(|w| w == b"\r\n\r\n")
                        .unwrap_or(total.len());
                    let header_text = String::from_utf8_lossy(&total[..req_head_end]);
                    let first_line = header_text.lines().next().unwrap_or("");
                    let body_bytes = if req_head_end + 4 <= total.len() {
                        &total[req_head_end + 4..]
                    } else {
                        &[]
                    };

                    if first_line.starts_with("GET /health") {
                        let resp = http_json_response(
                            "200 OK",
                            r#"{"ok":true,"protocol":"gnlan/v1"}"#,
                        );
                        let _ = tls_stream.write_all(&resp).await;
                        let _ = tls_stream.shutdown().await;
                    } else if first_line.starts_with("POST /sync") {
                        let resp = match serde_json::from_slice::<LanSessionCipherEnvelope>(body_bytes)
                            .map_err(|_| "请求体不是有效密文信封".to_string())
                            .and_then(|env| decrypt_lan_session_body(&env, &code_bg, &cert_fp_bg))
                            .and_then(|plain| {
                                serde_json::from_str::<LocalSyncEnvelope>(&plain)
                                    .map_err(|_| "同步载荷 JSON 无效".to_string())
                            }) {
                            Ok(remote_env) => {
                                let now_iso_str = format_iso(
                                    (time::OffsetDateTime::now_utc().unix_timestamp_nanos() / 1_000_000) as i64
                                );
                                let (merged, _stats) = merge_envelopes(&local_envelope, &remote_env, &now_iso_str);
                                match serde_json::to_string(&merged)
                                    .map_err(|e| e.to_string())
                                    .and_then(|plain| encrypt_lan_session_body(&plain, &code_bg, &cert_fp_bg))
                                    .and_then(|enc_env| serde_json::to_string(&enc_env).map_err(|e| e.to_string()))
                                {
                                    Ok(out_json) => {
                                        sync_count_bg.fetch_add(1, Ordering::SeqCst);
                                        http_json_response("200 OK", &out_json)
                                    }
                                    Err(err) => http_json_response(
                                        "500 Internal Server Error",
                                        &serde_json::json!({"ok":false,"error":err}).to_string(),
                                    ),
                                }
                            }
                            Err(err) => http_json_response(
                                "400 Bad Request",
                                &serde_json::json!({"ok":false,"error":err}).to_string(),
                            ),
                        };
                        let _ = tls_stream.write_all(&resp).await;
                        let _ = tls_stream.shutdown().await;
                        if sync_count_bg.load(Ordering::SeqCst) >= 1 {
                            break;
                        }
                    } else {
                        let resp = http_json_response("404 Not Found", r#"{"ok":false,"error":"NOT_FOUND"}"#);
                        let _ = tls_stream.write_all(&resp).await;
                        let _ = tls_stream.shutdown().await;
                    }
                }
            }
        }
    });

    Ok(LanTransferHandle {
        info,
        expires_at_ms,
        sync_count,
        shutdown_tx: Some(shutdown_tx),
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn validates_private_lan_ips_pairing_uri_cert_and_qr_svg() {
        assert!(is_private_lan_ipv4("192.168.1.10"));
        assert!(is_private_lan_ipv4("10.0.0.5"));
        assert!(is_private_lan_ipv4("172.16.4.8"));
        assert!(is_private_lan_ipv4("100.64.1.2"));
        assert!(!is_private_lan_ipv4("127.0.0.1"));
        assert!(!is_private_lan_ipv4("8.8.8.8"));
        assert!(!is_private_lan_ipv4("169.254.169.254"));

        let cert = generate_lan_self_signed_cert("192.168.1.25").unwrap();
        assert_eq!(cert.cert_fp.len(), 64);
        let code = generate_pairing_code();
        assert!(validate_pairing_code(&code));
        let uri = format_pairing_uri("192.168.1.25", 45678, &cert.cert_fp, &code).unwrap();
        let parsed = parse_pairing_uri(&uri).unwrap();
        assert_eq!(parsed.host, "192.168.1.25");
        assert_eq!(parsed.port, 45678);
        assert_eq!(parsed.cert_fp, cert.cert_fp);
        assert_eq!(parsed.code, code);
        let svg = render_qr_svg(&uri).unwrap();
        assert!(svg.contains("<svg"));

        // LAN session AEAD round-trip + tamper detection
        let enc = encrypt_lan_session_body(r#"{"hello":"lan"}"#, &code, &cert.cert_fp).unwrap();
        let dec = decrypt_lan_session_body(&enc, &code, &cert.cert_fp).unwrap();
        assert_eq!(dec, r#"{"hello":"lan"}"#);
        assert!(decrypt_lan_session_body(&enc, "WRONG_CODE_1234567890", &cert.cert_fp).is_err());
    }

    #[test]
    fn gnxfer_encrypt_decrypt_roundtrip_and_aad_tamper_protection() {
        let payload = GnxferPayload {
            schema: 1,
            exported_at: "2026-12-25T00:00:00Z".to_string(),
            source: Some("desktop".to_string()),
            settings: Some(serde_json::json!({ "paperTheme": "studio-white" })),
            data: Some(serde_json::json!({ "readItems": ["a", "b"] })),
            credentials: None,
        };
        let pkg = encode_gnxfer_package(&payload, "strong-passphrase-123", false).unwrap();
        let hdr = inspect_gnxfer_package(&pkg).unwrap();
        assert!(!hdr.include_credentials);
        assert_eq!(hdr.iterations, GNXFER_PBKDF2_ITERATIONS);

        let decoded = decode_gnxfer_package(&pkg, "strong-passphrase-123").unwrap();
        assert_eq!(decoded, payload);
        assert!(decode_gnxfer_package(&pkg, "wrong-passphrase-123").is_err());
        // Tampering with AAD flag must fail AEAD verification.
        let tampered = pkg.replacen("flags=0", "flags=1", 1);
        assert!(decode_gnxfer_package(&tampered, "strong-passphrase-123").is_err());

        // Forbidden external comment cache in data must be rejected.
        let bad = GnxferPayload {
            schema: 1,
            exported_at: "2026-12-25T00:00:00Z".to_string(),
            source: None,
            settings: None,
            data: Some(serde_json::json!({ "externalCommentCache": [] })),
            credentials: None,
        };
        assert!(encode_gnxfer_package(&bad, "strong-passphrase-123", false).is_err());
    }
}
