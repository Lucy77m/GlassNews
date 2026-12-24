//! Kani formal verification harness `K3` for `gn-sync::merge` (Tier 3).

use crate::merge::LwwTombstoneState;

fn any_state() -> LwwTombstoneState {
    let has_tomb: bool = kani::any();
    let (deleted_at_ms, tomb_device_id) = if has_tomb {
        (Some(kani::any()), kani::any())
    } else {
        (None, 0)
    };
    LwwTombstoneState {
        updated_at_ms: kani::any(),
        device_id: kani::any(),
        payload_hash: kani::any(),
        deleted_at_ms,
        tomb_device_id,
    }
}

/// K3: LWW + tombstone monotonic state machine satisfies determinism (no panic),
/// idempotence, commutativity, associativity, tombstone monotonicity, and
/// delete-biased tie-breaking (no resurrection at equal timestamp).
#[kani::proof]
fn prove_lww_tombstone_merge_laws() {
    let a = any_state();
    let b = any_state();
    let c = any_state();

    // 1) Idempotence: merge(a, a) == a
    let aa = LwwTombstoneState::merge(a, a);
    assert!(aa == a);

    // 2) Commutativity: merge(a, b) == merge(b, a)
    let ab = LwwTombstoneState::merge(a, b);
    let ba = LwwTombstoneState::merge(b, a);
    assert!(ab == ba);

    // 3) Associativity: merge(merge(a, b), c) == merge(a, merge(b, c))
    let ab_c = LwwTombstoneState::merge(ab, c);
    let bc = LwwTombstoneState::merge(b, c);
    let a_bc = LwwTombstoneState::merge(a, bc);
    assert!(ab_c == a_bc);

    // 4) Tombstone monotonicity: merged tombstone watermark >= both inputs.
    if let Some(da) = a.deleted_at_ms {
        assert!(ab.deleted_at_ms.is_some());
        if let Some(dm) = ab.deleted_at_ms {
            assert!(dm >= da);
        }
    }
    if let Some(db) = b.deleted_at_ms {
        assert!(ab.deleted_at_ms.is_some());
        if let Some(dm) = ab.deleted_at_ms {
            assert!(dm >= db);
        }
    }

    // 5) Delete-biased tie-break: when an active record and a tombstoned record share
    //    the exact same timestamp, the tombstone dominates (never resurrects).
    let ts: i64 = kani::any();
    let alive = LwwTombstoneState {
        updated_at_ms: ts,
        device_id: kani::any(),
        payload_hash: kani::any(),
        deleted_at_ms: None,
        tomb_device_id: 0,
    };
    let deleted = LwwTombstoneState {
        updated_at_ms: ts,
        device_id: kani::any(),
        payload_hash: kani::any(),
        deleted_at_ms: Some(ts),
        tomb_device_id: kani::any(),
    };
    let tie = LwwTombstoneState::merge(alive, deleted);
    assert!(!tie.is_alive());
    assert!(tie == LwwTombstoneState::merge(deleted, alive));
}
