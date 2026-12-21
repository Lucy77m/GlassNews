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

const EXACT_PROTECTED_KEYS: &[&str] = &[
    "local-agent-token",
    "siyuan-api-token",
    "smtp-secret:default",
    "sync-passphrase:default",
];

const PREFIX_PROTECTED_KEYS: &[&str] = &[
    "webhook-secret:",
    "tts-api-key:",
    "search-api-key:",
    "feed-sync-secret:",
    "webdav-sync-secret:",
    "byok-api-key:",
];

fn is_valid_suffix(suffix: &str) -> bool {
    !suffix.is_empty()
        && suffix.len() <= 64
        && suffix
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
}

/// Whether a raw key name is a protected secret that must live only in the
/// vault and never in settings, SQLite, Backup v4, logs or MCP output.
#[must_use]
pub fn is_protected_vault_key(raw: &str) -> bool {
    VaultSecretRef::parse(raw).is_ok()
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
        if raw.is_empty() {
            return Err(VaultKeyError::Empty);
        }
        if raw.len() > MAX_VAULT_KEY_LEN {
            return Err(VaultKeyError::TooLong);
        }
        if !raw.is_ascii() {
            return Err(VaultKeyError::NonAscii);
        }
        if raw
            .bytes()
            .any(|b| !(0x21..=0x7e).contains(&b) || matches!(b, b'/' | b'\\'))
            || raw.contains("..")
        {
            return Err(VaultKeyError::ControlOrForbidden);
        }

        if EXACT_PROTECTED_KEYS.contains(&raw) {
            return Ok(Self(raw.to_string()));
        }
        for prefix in PREFIX_PROTECTED_KEYS {
            if let Some(suffix) = raw.strip_prefix(prefix) {
                if is_valid_suffix(suffix) {
                    return Ok(Self(raw.to_string()));
                }
                return Err(VaultKeyError::UnknownPrefix);
            }
        }
        Err(VaultKeyError::UnknownPrefix)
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
