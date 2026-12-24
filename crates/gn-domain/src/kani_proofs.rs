//! Kani formal verification harnesses for `gn-domain` (Tier 3).

use crate::time::{TimePolicy, TrustedTimestamp, MAX_FUTURE_SKEW_MS};
use crate::vault::{
    is_protected_vault_key, validate_vault_key_bytes, VaultKeyError, MAX_VAULT_KEY_LEN,
};

fn is_declared(ts: TrustedTimestamp) -> bool {
    matches!(
        ts,
        TrustedTimestamp::SourcePublished(_) | TrustedTimestamp::SourceUpdated(_)
    )
}

/// K2a: protected vault key validation & prefix interception.
/// - Every exact protected key is always accepted by `is_protected_vault_key`.
/// - For any protected prefix + arbitrary symbolic 0..=4 byte suffix (covering
///   all ASCII, non-ASCII, control, `/`, `\`, `..`, and empty suffixes):
///   valid suffixes are always accepted and invalid suffixes are always rejected.
#[kani::proof]
#[kani::unwind(26)]
fn prove_protected_vault_key_validation() {
    // 1) All exact protected keys are always intercepted.
    assert!(is_protected_vault_key("local-agent-token"));
    assert!(is_protected_vault_key("siyuan-api-token"));
    assert!(is_protected_vault_key("smtp-secret:default"));
    assert!(is_protected_vault_key("sync-passphrase:default"));

    // 2) Arbitrary protected prefix + symbolic 0..=4 byte suffix (raw bytes, even stricter than UTF-8).
    let prefix_idx: u8 = kani::any();
    kani::assume(prefix_idx < 6);
    let prefix: &[u8] = match prefix_idx {
        0 => b"webhook-secret:",
        1 => b"tts-api-key:",
        2 => b"search-api-key:",
        3 => b"feed-sync-secret:",
        4 => b"webdav-sync-secret:",
        _ => b"byok-api-key:",
    };

    let suffix_len: usize = kani::any();
    kani::assume(suffix_len <= 4);
    let s0: u8 = kani::any();
    let s1: u8 = kani::any();
    let s2: u8 = kani::any();
    let s3: u8 = kani::any();
    let raw_suffix = [s0, s1, s2, s3];

    let mut buf = [0_u8; 24];
    let p_len = prefix.len();
    let mut i = 0;
    while i < p_len {
        buf[i] = prefix[i];
        i += 1;
    }
    let mut j = 0;
    while j < suffix_len {
        buf[p_len + j] = raw_suffix[j];
        j += 1;
    }
    let total_len = p_len + suffix_len;

    let mut all_valid_chars = suffix_len > 0;
    let mut has_forbidden = false;
    let mut k = 0;
    while k < suffix_len {
        let b = raw_suffix[k];
        if !b.is_ascii() || !(0x21..=0x7e).contains(&b) || b == b'/' || b == b'\\' {
            has_forbidden = true;
        }
        if !(b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.') {
            all_valid_chars = false;
        }
        if k + 1 < suffix_len && raw_suffix[k] == b'.' && raw_suffix[k + 1] == b'.' {
            has_forbidden = true;
        }
        k += 1;
    }

    let res = validate_vault_key_bytes(&buf[..total_len]);
    if suffix_len == 0 || has_forbidden || !all_valid_chars {
        assert!(res.is_err());
    } else {
        assert!(res.is_ok());
    }
}

/// K2b: oversized suffix (> 64 bytes) and oversized total key (> MAX_VAULT_KEY_LEN)
/// are unconditionally rejected.
#[kani::proof]
#[kani::unwind(135)]
fn prove_protected_vault_key_oversized_rejected() {
    let over_suffix = b"webhook-secret:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    assert!(over_suffix.len() == 15 + 65);
    assert!(matches!(
        validate_vault_key_bytes(over_suffix),
        Err(VaultKeyError::UnknownPrefix)
    ));

    let over_total = [b'x'; MAX_VAULT_KEY_LEN + 1];
    assert!(matches!(
        validate_vault_key_bytes(&over_total),
        Err(VaultKeyError::TooLong)
    ));
}

/// K4: for any `(raw_ms, now_ms, policy)`, `ObservationOnly` or a declared
/// time more than 24h in the future never yields a published/updated time.
#[kani::proof]
fn prove_time_provenance_no_escalation() {
    let raw_ms: i64 = kani::any();
    let now_ms: i64 = kani::any();
    let captured_ms: i64 = kani::any();
    let policy = if kani::any::<bool>() {
        TimePolicy::ObservationOnly
    } else {
        TimePolicy::SourceDeclared
    };

    let resolved = crate::time::TrustedTimestamp::resolve(
        policy,
        Some(raw_ms),
        Some(raw_ms),
        captured_ms,
        now_ms,
    );

    let limit = i128::from(now_ms) + i128::from(MAX_FUTURE_SKEW_MS);
    let future = i128::from(raw_ms) > limit;

    // 1) ObservationOnly always stays observation-only.
    if matches!(policy, TimePolicy::ObservationOnly) {
        match resolved {
            TrustedTimestamp::ObservedOnly { captured_ms: c } => {
                assert!(c == captured_ms);
            }
            _ => {
                assert!(false);
            }
        }
        assert!(!is_declared(resolved));
    }

    // 2) Future (> now + 24h) or non-positive declared times are never trusted.
    if matches!(policy, TimePolicy::ObservationOnly) || raw_ms <= 0 || future {
        assert!(!is_declared(resolved));
        assert!(resolved.published_at_ms().is_none());
    }

    // 3) A future raw timestamp can never be echoed back as published time.
    if future {
        assert!(resolved.published_at_ms() != Some(raw_ms));
    }

    // 4) Single-declared resolver shares the same invariant.
    let single = TrustedTimestamp::resolve_single(policy, Some(raw_ms), captured_ms, now_ms);
    if matches!(policy, TimePolicy::ObservationOnly) || raw_ms <= 0 || future {
        assert!(!is_declared(single));
    } else {
        assert!(single.published_at_ms() == Some(raw_ms));
    }
}
