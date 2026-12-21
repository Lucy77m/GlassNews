#![deny(unsafe_code)]
//! Windows DPAPI secret vault for GlassNews Rust v2.
//!
//! Secrets are encrypted with `CryptProtectData` under the current Windows
//! user and stored in `%APPDATA%\GlassNews-Rust\vault\` (or
//! `GLASSNEWS_RUST_DATA_DIR\vault\`). This crate never reads or touches the
//! Electron `credentials.enc` file.

use std::path::PathBuf;

use gn_domain::{SecretString, VaultSecretRef};
use thiserror::Error;
use zeroize::Zeroizing;

#[cfg(target_os = "windows")]
mod dpapi;

/// Vault failure. Errors never contain secret material or plaintext.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum VaultError {
    #[error("secret vault is unsupported on this platform")]
    Unsupported,
    #[error("data directory cannot be resolved")]
    PathUnavailable,
    #[error("dpapi protect failed (win32 error {0})")]
    ProtectFailed(u32),
    #[error("dpapi unprotect failed (win32 error {0})")]
    UnprotectFailed(u32),
    #[error("decrypted vault payload is not valid UTF-8")]
    InvalidPayload,
    #[error("vault io error: {0}")]
    Io(String),
}

impl From<std::io::Error> for VaultError {
    fn from(err: std::io::Error) -> Self {
        Self::Io(err.to_string())
    }
}

/// Resolve the isolated GlassNews Rust data directory.
///
/// Defaults to `%APPDATA%\GlassNews-Rust`; `GLASSNEWS_RUST_DATA_DIR` overrides
/// it for automation and clean isolated tests.
#[must_use]
pub fn resolve_data_dir() -> PathBuf {
    if let Ok(override_dir) = std::env::var("GLASSNEWS_RUST_DATA_DIR") {
        let trimmed = override_dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let appdata = std::env::var("APPDATA").unwrap_or_default();
    PathBuf::from(appdata).join("GlassNews-Rust")
}

/// Resolve the vault directory (`<data_dir>\vault`).
#[must_use]
pub fn resolve_vault_dir() -> PathBuf {
    resolve_data_dir().join("vault")
}

/// Cross-platform secret vault contract.
pub trait SecretVault {
    /// Encrypt and persist `secret` under `key`, replacing any previous value.
    fn set_secret(&self, key: &VaultSecretRef, secret: &SecretString) -> Result<(), VaultError>;

    /// Decrypt and return the secret for `key`, or `None` when absent.
    fn get_secret(&self, key: &VaultSecretRef) -> Result<Option<SecretString>, VaultError>;

    /// Delete the secret for `key`; returns whether an entry existed.
    fn delete_secret(&self, key: &VaultSecretRef) -> Result<bool, VaultError>;

    /// Whether a secret exists for `key`.
    fn has_secret(&self, key: &VaultSecretRef) -> Result<bool, VaultError>;
}

#[cfg(target_os = "windows")]
mod platform {
    use super::{
        dpapi, resolve_vault_dir, SecretVault, SecretString, VaultError, VaultSecretRef,
        Zeroizing,
    };
    use sha2::{Digest, Sha256};
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

    /// Windows DPAPI vault backed by one encrypted file per protected key.
    #[derive(Debug, Clone)]
    pub struct DpapiVault {
        vault_dir: PathBuf,
    }

    impl DpapiVault {
        /// Create a vault rooted at the default isolated data directory.
        #[must_use]
        pub fn new() -> Self {
            Self {
                vault_dir: resolve_vault_dir(),
            }
        }

        /// Create a vault rooted at an explicit vault directory (tests/tools).
        #[must_use]
        pub fn with_vault_dir(vault_dir: impl Into<PathBuf>) -> Self {
            Self {
                vault_dir: vault_dir.into(),
            }
        }

        /// Directory holding encrypted vault blobs.
        #[must_use]
        pub fn vault_dir(&self) -> &Path {
            &self.vault_dir
        }

        pub(crate) fn entry_path(&self, key: &VaultSecretRef) -> PathBuf {
            let digest = Sha256::digest(key.as_str().as_bytes());
            let mut hex = String::with_capacity(digest.len() * 2 + 6);
            for byte in digest {
                use std::fmt::Write as _;
                let _ = write!(hex, "{byte:02x}");
            }
            hex.push_str(".dpapi");
            self.vault_dir.join(hex)
        }

        fn write_atomic(&self, path: &Path, bytes: &[u8]) -> Result<(), VaultError> {
            fs::create_dir_all(&self.vault_dir)?;
            let suffix = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
            let tmp_name = format!(
                "{}.{}.{}.tmp",
                path.file_name()
                    .and_then(|name| name.to_str())
                    .unwrap_or("vault-entry"),
                std::process::id(),
                suffix
            );
            let tmp_path = self.vault_dir.join(tmp_name);
            fs::write(&tmp_path, bytes)?;
            if let Err(err) = fs::rename(&tmp_path, path) {
                let _ = fs::remove_file(&tmp_path);
                return Err(err.into());
            }
            Ok(())
        }
    }

    impl Default for DpapiVault {
        fn default() -> Self {
            Self::new()
        }
    }

    impl SecretVault for DpapiVault {
        fn set_secret(&self, key: &VaultSecretRef, secret: &SecretString) -> Result<(), VaultError> {
            let ciphertext = dpapi::protect(secret.expose_secret().as_bytes())
                .map_err(VaultError::ProtectFailed)?;
            let path = self.entry_path(key);
            self.write_atomic(&path, &ciphertext)
        }

        fn get_secret(&self, key: &VaultSecretRef) -> Result<Option<SecretString>, VaultError> {
            let path = self.entry_path(key);
            let ciphertext = match fs::read(&path) {
                Ok(bytes) => bytes,
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(None),
                Err(err) => return Err(err.into()),
            };
            let plain: Zeroizing<Vec<u8>> = Zeroizing::new(
                dpapi::unprotect(&ciphertext).map_err(VaultError::UnprotectFailed)?,
            );
            let text = std::str::from_utf8(&plain)
                .map_err(|_| VaultError::InvalidPayload)?
                .to_owned();
            Ok(Some(SecretString::new(text)))
        }

        fn delete_secret(&self, key: &VaultSecretRef) -> Result<bool, VaultError> {
            let path = self.entry_path(key);
            match fs::remove_file(&path) {
                Ok(()) => Ok(true),
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(false),
                Err(err) => Err(err.into()),
            }
        }

        fn has_secret(&self, key: &VaultSecretRef) -> Result<bool, VaultError> {
            Ok(self.entry_path(key).is_file())
        }
    }

    /// Platform-native vault alias.
    pub type PlatformVault = DpapiVault;
}

#[cfg(not(target_os = "windows"))]
mod platform {
    use super::{SecretVault, SecretString, VaultError, VaultSecretRef};

    /// Stub vault used on non-Windows targets (Linux/macOS frozen in M0–M5).
    #[derive(Debug, Clone, Default)]
    pub struct UnsupportedVault;

    impl SecretVault for UnsupportedVault {
        fn set_secret(
            &self,
            _key: &VaultSecretRef,
            _secret: &SecretString,
        ) -> Result<(), VaultError> {
            Err(VaultError::Unsupported)
        }

        fn get_secret(&self, _key: &VaultSecretRef) -> Result<Option<SecretString>, VaultError> {
            Err(VaultError::Unsupported)
        }

        fn delete_secret(&self, _key: &VaultSecretRef) -> Result<bool, VaultError> {
            Err(VaultError::Unsupported)
        }

        fn has_secret(&self, _key: &VaultSecretRef) -> Result<bool, VaultError> {
            Err(VaultError::Unsupported)
        }
    }

    /// Platform-native vault alias.
    pub type PlatformVault = UnsupportedVault;
}

pub use platform::PlatformVault;
#[cfg(target_os = "windows")]
pub use platform::DpapiVault;

#[cfg(all(test, target_os = "windows"))]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    fn vault_in_temp() -> (tempfile::TempDir, DpapiVault) {
        let dir = tempfile::tempdir().unwrap();
        let vault = DpapiVault::with_vault_dir(dir.path().join("vault"));
        (dir, vault)
    }

    #[test]
    fn dpapi_roundtrip_set_get_has_delete() {
        let (_dir, vault) = vault_in_temp();
        let key = VaultSecretRef::parse("webhook-secret:roundtrip").unwrap();
        let secret = SecretString::new("token-roundtrip-秘密-123");

        assert!(!vault.has_secret(&key).unwrap());
        assert!(vault.get_secret(&key).unwrap().is_none());

        vault.set_secret(&key, &secret).unwrap();
        assert!(vault.has_secret(&key).unwrap());
        let loaded = vault.get_secret(&key).unwrap().unwrap();
        assert_eq!(loaded.expose_secret(), "token-roundtrip-秘密-123");
        assert_eq!(format!("{loaded}"), "[REDACTED]");

        // Overwrite replaces the previous value.
        let updated = SecretString::new("second-value");
        vault.set_secret(&key, &updated).unwrap();
        assert_eq!(
            vault.get_secret(&key).unwrap().unwrap().expose_secret(),
            "second-value"
        );

        assert!(vault.delete_secret(&key).unwrap());
        assert!(!vault.delete_secret(&key).unwrap());
        assert!(vault.get_secret(&key).unwrap().is_none());
    }

    #[test]
    fn vault_never_stores_plaintext_on_disk() {
        let (_dir, vault) = vault_in_temp();
        let key = VaultSecretRef::parse("byok-api-key:openai").unwrap();
        let plaintext = "sk-super-secret-sentinel-0123456789";
        vault
            .set_secret(&key, &SecretString::new(plaintext))
            .unwrap();

        let entries: Vec<_> = std::fs::read_dir(vault.vault_dir())
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .collect();
        assert_eq!(entries.len(), 1);
        let file_name = entries[0].file_name().unwrap().to_string_lossy();
        assert!(file_name.ends_with(".dpapi"));
        assert!(!file_name.contains("openai"));
        assert!(!file_name.contains("credentials.enc"));
        let bytes = std::fs::read(&entries[0]).unwrap();
        assert!(!bytes
            .windows(plaintext.len())
            .any(|window| window == plaintext.as_bytes()));
    }

    #[test]
    fn vault_isolated_per_key_and_rejects_tampering() {
        let (_dir, vault) = vault_in_temp();
        let key_a = VaultSecretRef::parse("tts-api-key:local").unwrap();
        let key_b = VaultSecretRef::parse("tts-api-key:cloud").unwrap();
        vault
            .set_secret(&key_a, &SecretString::new("alpha-secret"))
            .unwrap();
        assert!(vault.get_secret(&key_b).unwrap().is_none());

        let path = vault.entry_path(&key_a);
        let mut bytes = std::fs::read(&path).unwrap();
        let last = bytes.len() - 1;
        bytes[last] ^= 0xff;
        std::fs::write(&path, &bytes).unwrap();
        assert!(matches!(
            vault.get_secret(&key_a),
            Err(VaultError::UnprotectFailed(_))
        ));
    }

    #[test]
    fn vault_ignores_electron_credentials_file() {
        let (dir, vault) = vault_in_temp();
        // A legacy Electron credentials blob next to the vault must not matter.
        std::fs::write(
            dir.path().join("credentials.enc"),
            b"not-a-dpapi-container-electron-v1",
        )
        .unwrap();
        let key = VaultSecretRef::parse("local-agent-token").unwrap();
        assert!(vault.get_secret(&key).unwrap().is_none());
        vault
            .set_secret(&key, &SecretString::new("fresh-rust-token"))
            .unwrap();
        assert_eq!(
            vault.get_secret(&key).unwrap().unwrap().expose_secret(),
            "fresh-rust-token"
        );
    }
}
