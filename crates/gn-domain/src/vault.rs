use std::fmt;

use thiserror::Error;
use zeroize::Zeroizing;

use crate::error::GnError;

/// Maximum length of a protected vault key reference.
pub const MAX_VAULT_KEY_LEN: usize = 128;

/// Why a vault key name was rejected.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum VaultKeyError {
    #[error("vault key is empty")]
    Empty,
    #[error("vault key exceeds {MAX_VAULT_KEY_LEN} bytes")]
    TooLong,
    #[error("vault key is not ASCII")]
    NonAscii,
    #[error("vault key contains a control or forbidden character")]
    ControlOrForbidden,
    #[error("vault key does not match any protected prefix")]
    UnknownPrefix,
}

impl From<VaultKeyError> for GnError {
    fn from(value: VaultKeyError) -> Self {
        Self::InvalidVaultKey(value.to_string())
    }
}

const EXACT_PROTECTED_KEYS: &[&[u8]] = &[
    b"local-agent-token",
    b"siyuan-api-token",
    b"smtp-secret:default",
    b"sync-passphrase:default",
];

const PREFIX_PROTECTED_KEYS: &[&[u8]] = &[
    b"webhook-secret:",
    b"tts-api-key:",
    b"search-api-key:",
    b"feed-sync-secret:",
    b"webdav-sync-secret:",
    b"byok-api-key:",
];

fn is_valid_suffix_bytes(suffix: &[u8]) -> bool {
    if suffix.is_empty() || suffix.len() > 64 {
        return false;
    }
    let mut i = 0;
    while i < suffix.len() {
        let b = suffix[i];
        if !(b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.')) {
            return false;
        }
        i += 1;
    }
    true
}

/// Pure byte-level validation of a protected vault key name (shared by
/// `VaultSecretRef::parse`, `is_protected_vault_key`, and Kani proof `K2`).
pub fn validate_vault_key_bytes(raw: &[u8]) -> Result<(), VaultKeyError> {
    if raw.is_empty() {
        return Err(VaultKeyError::Empty);
    }
    if raw.len() > MAX_VAULT_KEY_LEN {
        return Err(VaultKeyError::TooLong);
    }
    let mut i = 0;
    while i < raw.len() {
        let b = raw[i];
        if !b.is_ascii() {
            return Err(VaultKeyError::NonAscii);
        }
        if !(0x21..=0x7e).contains(&b) || matches!(b, b'/' | b'\\') {
            return Err(VaultKeyError::ControlOrForbidden);
        }
        if i + 1 < raw.len() && b == b'.' && raw[i + 1] == b'.' {
            return Err(VaultKeyError::ControlOrForbidden);
        }
        i += 1;
    }

    let mut exact_i = 0;
    while exact_i < EXACT_PROTECTED_KEYS.len() {
        if raw == EXACT_PROTECTED_KEYS[exact_i] {
            return Ok(());
        }
        exact_i += 1;
    }
    let mut pref_i = 0;
    while pref_i < PREFIX_PROTECTED_KEYS.len() {
        let prefix = PREFIX_PROTECTED_KEYS[pref_i];
        if let Some(suffix) = raw.strip_prefix(prefix) {
            if is_valid_suffix_bytes(suffix) {
                return Ok(());
            }
            return Err(VaultKeyError::UnknownPrefix);
        }
        pref_i += 1;
    }
    Err(VaultKeyError::UnknownPrefix)
}

/// Whether a raw key name is a protected secret that must live only in the
/// vault and never in settings, SQLite, Backup v4, logs or MCP output.
#[must_use]
pub fn is_protected_vault_key(raw: &str) -> bool {
    validate_vault_key_bytes(raw.as_bytes()).is_ok()
}

/// Validated name of a protected secret (never the secret value itself).
///
/// Intentionally does **not** implement `Serialize`/`Deserialize`, so it can
/// never be written into ordinary config or backup payloads by accident.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct VaultSecretRef(String);

impl VaultSecretRef {
    /// Parse and validate a protected vault key name.
    pub fn parse(raw: &str) -> Result<Self, VaultKeyError> {
        validate_vault_key_bytes(raw.as_bytes())?;
        Ok(Self(raw.to_string()))
    }

    /// Raw key name.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl AsRef<str> for VaultSecretRef {
    fn as_ref(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for VaultSecretRef {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Secret plaintext wrapper: redacted in `Debug`/`Display` and zeroized on
/// drop. Intentionally does **not** implement `Serialize`/`Deserialize`.
#[derive(Clone)]
pub struct SecretString(Zeroizing<String>);

impl SecretString {
    /// Wrap a secret value.
    #[must_use]
    pub fn new(value: impl Into<String>) -> Self {
        Self(Zeroizing::new(value.into()))
    }

    /// Access the plaintext (callers must not log or serialize it).
    #[must_use]
    pub fn expose_secret(&self) -> &str {
        self.0.as_str()
    }

    /// Length in bytes of the secret plaintext.
    #[must_use]
    pub fn len(&self) -> usize {
        self.0.len()
    }

    /// Whether the secret is empty.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl fmt::Debug for SecretString {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("[REDACTED]")
    }
}

impl fmt::Display for SecretString {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("[REDACTED]")
    }
}

impl From<String> for SecretString {
    fn from(value: String) -> Self {
        Self::new(value)
    }
}

impl From<&str> for SecretString {
    fn from(value: &str) -> Self {
        Self::new(value)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

    use super::*;

    #[test]
    fn accepts_all_protected_keys() {
        for key in [
            "local-agent-token",
            "siyuan-api-token",
            "smtp-secret:default",
            "sync-passphrase:default",
            "webhook-secret:abc123",
            "tts-api-key:local",
            "tts-api-key:cloud",
            "search-api-key:tavily",
            "feed-sync-secret:default",
            "webdav-sync-secret:default",
            "byok-api-key:openai",
        ] {
            assert!(is_protected_vault_key(key));
            let parsed = VaultSecretRef::parse(key).unwrap_or_else(|_| {
                panic!("expected key to parse: {key}");
            });
            assert_eq!(parsed.as_str(), key);
        }
    }

    #[test]
    fn rejects_invalid_or_unprotected_keys() {
        assert_eq!(VaultSecretRef::parse(""), Err(VaultKeyError::Empty));
        assert_eq!(
            VaultSecretRef::parse("webhook-secret:"),
            Err(VaultKeyError::UnknownPrefix)
        );
        assert_eq!(
            VaultSecretRef::parse("webhook-secret:../../etc/passwd"),
            Err(VaultKeyError::ControlOrForbidden)
        );
        assert_eq!(
            VaultSecretRef::parse("webhook-secret:bad space"),
            Err(VaultKeyError::ControlOrForbidden)
        );
        assert_eq!(
            VaultSecretRef::parse("webhook-secret:\u{0007}"),
            Err(VaultKeyError::ControlOrForbidden)
        );
        assert_eq!(
            VaultSecretRef::parse("tts-api-key:密钥"),
            Err(VaultKeyError::NonAscii)
        );
        assert_eq!(
            VaultSecretRef::parse(&"x".repeat(MAX_VAULT_KEY_LEN + 1)),
            Err(VaultKeyError::TooLong)
        );
        assert_eq!(
            VaultSecretRef::parse("ordinary-setting"),
            Err(VaultKeyError::UnknownPrefix)
        );
        assert!(!is_protected_vault_key("theme"));
    }

    #[test]
    fn secret_string_is_redacted_and_exposable() {
        let secret = SecretString::new("super-secret-token-value");
        assert_eq!(format!("{secret}"), "[REDACTED]");
        assert_eq!(format!("{secret:?}"), "[REDACTED]");
        assert_eq!(secret.expose_secret(), "super-secret-token-value");
        assert_eq!(secret.len(), 24);
        assert!(!secret.is_empty());
    }
}
