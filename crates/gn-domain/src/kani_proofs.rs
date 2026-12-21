//! Kani formal verification harnesses for `gn-domain` (Tier 3).

use crate::time::{TimePolicy, TrustedTimestamp, MAX_FUTURE_SKEW_MS};

fn is_declared(ts: TrustedTimestamp) -> bool {
    matches!(
        ts,
        TrustedTimestamp::SourcePublished(_) | TrustedTimestamp::SourceUpdated(_)
    )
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
