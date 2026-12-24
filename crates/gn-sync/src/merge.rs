//! Deterministic LWW + tombstone merge engine for local-first cross-device & LAN sync.
//!
//! Mathematical invariants (verified by `proptest`):
//! - Idempotent: `merge(a, a) == a`
//! - Commutative: `merge(a, b) == merge(b, a)`
//! - Associative: `merge(merge(a, b), c) == merge(a, merge(b, c))`
//! - Tombstones win ties at the same timestamp (delete-biased LWW prevents resurrection).

use std::cmp::Ordering;
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Pure total-order comparison for delete-biased LWW records:
/// `(effective_timestamp, is_tombstone, device_id, payload)`.
///
/// Used directly by both runtime `merge_records` and Tier 3 Kani proof `K3`.
#[must_use]
pub fn compare_lww_order<T: Ord, D: Ord, P: Ord>(
    a: (&T, bool, &D, &P),
    b: (&T, bool, &D, &P),
) -> Ordering {
    a.0.cmp(b.0)
        .then_with(|| a.1.cmp(&b.1))
        .then_with(|| a.2.cmp(b.2))
        .then_with(|| a.3.cmp(b.3))
}

/// Pure, allocation-free LWW + tombstone product-semilattice state for formal
/// verification (`K3`), matching `merge_envelopes`:
/// - Active record register merges by `(updated_at_ms, device_id, payload_hash)`.
/// - Tombstone register merges independently by `(deleted_at_ms, tomb_device_id)`.
/// - Tombstones dominate equal timestamps (`deleted_at_ms >= updated_at_ms => !is_alive()`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LwwTombstoneState {
    pub updated_at_ms: i64,
    pub device_id: u64,
    pub payload_hash: u64,
    pub deleted_at_ms: Option<i64>,
    pub tomb_device_id: u64,
}

impl LwwTombstoneState {
    /// Whether the record remains alive after tombstone dominance (`tomb >= updated` hides it).
    #[must_use]
    pub const fn is_alive(self) -> bool {
        match self.deleted_at_ms {
            Some(d) => self.updated_at_ms > d,
            None => true,
        }
    }

    /// Deterministically merge two LWW + tombstone states (idempotent, commutative, associative).
    #[must_use]
    pub fn merge(a: Self, b: Self) -> Self {
        let active_ord = a
            .updated_at_ms
            .cmp(&b.updated_at_ms)
            .then_with(|| a.device_id.cmp(&b.device_id))
            .then_with(|| a.payload_hash.cmp(&b.payload_hash));
        let (updated_at_ms, device_id, payload_hash) = if active_ord.is_ge() {
            (a.updated_at_ms, a.device_id, a.payload_hash)
        } else {
            (b.updated_at_ms, b.device_id, b.payload_hash)
        };

        let (deleted_at_ms, tomb_device_id) = match (a.deleted_at_ms, b.deleted_at_ms) {
            (Some(da), Some(db)) => {
                let ord = da.cmp(&db).then_with(|| a.tomb_device_id.cmp(&b.tomb_device_id));
                if ord.is_ge() {
                    (Some(da), a.tomb_device_id)
                } else {
                    (Some(db), b.tomb_device_id)
                }
            }
            (Some(da), None) => (Some(da), a.tomb_device_id),
            (None, Some(db)) => (Some(db), b.tomb_device_id),
            (None, None) => (None, 0),
        };

        Self {
            updated_at_ms,
            device_id,
            payload_hash,
            deleted_at_ms,
            tomb_device_id,
        }
    }
}

/// Single entity record in a `LocalSyncEnvelope`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSyncEntityRecord {
    pub kind: String,
    pub id: String,
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deleted_at: Option<String>,
    pub device_id: String,
    pub payload: Value,
}

/// Tombstone marker preventing deleted records from being revived by stale peers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSyncTombstone {
    pub kind: String,
    pub id: String,
    pub deleted_at: String,
    pub device_id: String,
}

/// Cross-device / LAN sync envelope matching `src/contracts/r21.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSyncEnvelope {
    pub schema: u32,
    pub device_id: String,
    pub exported_at: String,
    #[serde(default)]
    pub entities: Vec<LocalSyncEntityRecord>,
    #[serde(default)]
    pub tombstones: Vec<LocalSyncTombstone>,
}

/// Merge statistics matching `src/contracts/r21.ts`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSyncMergeStats {
    pub local_entities: usize,
    pub remote_entities: usize,
    pub merged_entities: usize,
    pub local_wins: usize,
    pub remote_wins: usize,
    pub tombstones: usize,
    pub revived_blocked: usize,
}

fn key_of(kind: &str, id: &str) -> String {
    format!("{kind}:{id}")
}

/// Deterministic total order over `(timestamp, is_tombstone, device_id)` so LWW merge
/// is strictly commutative, associative, and idempotent.
pub fn merge_records(
    a: &LocalSyncEntityRecord,
    b: &LocalSyncEntityRecord,
) -> LocalSyncEntityRecord {
    let ts_a = a.deleted_at.as_deref().unwrap_or(&a.updated_at);
    let ts_b = b.deleted_at.as_deref().unwrap_or(&b.updated_at);
    let del_a = a.deleted_at.is_some();
    let del_b = b.deleted_at.is_some();
    let payload_a = a.payload.to_string();
    let payload_b = b.payload.to_string();
    let ord = compare_lww_order(
        (&ts_a, del_a, &a.device_id, &payload_a),
        (&ts_b, del_b, &b.device_id, &payload_b),
    );
    if ord.is_ge() {
        a.clone()
    } else {
        b.clone()
    }
}

fn merge_tombstones(a: &LocalSyncTombstone, b: &LocalSyncTombstone) -> LocalSyncTombstone {
    let ord = a
        .deleted_at
        .cmp(&b.deleted_at)
        .then_with(|| a.device_id.cmp(&b.device_id));
    if ord.is_ge() {
        a.clone()
    } else {
        b.clone()
    }
}

/// Deterministically merge two `LocalSyncEnvelope`s with tombstone dominance.
#[must_use]
pub fn merge_envelopes(
    local: &LocalSyncEnvelope,
    remote: &LocalSyncEnvelope,
    now_iso: &str,
) -> (LocalSyncEnvelope, LocalSyncMergeStats) {
    let mut tomb_map: BTreeMap<String, LocalSyncTombstone> = BTreeMap::new();
    for t in local.tombstones.iter().chain(remote.tombstones.iter()) {
        let k = key_of(&t.kind, &t.id);
        tomb_map
            .entry(k)
            .and_modify(|cur| *cur = merge_tombstones(cur, t))
            .or_insert_with(|| t.clone());
    }

    let mut local_map: BTreeMap<String, LocalSyncEntityRecord> = BTreeMap::new();
    for e in &local.entities {
        let k = key_of(&e.kind, &e.id);
        local_map
            .entry(k)
            .and_modify(|cur| *cur = merge_records(cur, e))
            .or_insert_with(|| e.clone());
    }
    let mut remote_map: BTreeMap<String, LocalSyncEntityRecord> = BTreeMap::new();
    for e in &remote.entities {
        let k = key_of(&e.kind, &e.id);
        remote_map
            .entry(k)
            .and_modify(|cur| *cur = merge_records(cur, e))
            .or_insert_with(|| e.clone());
    }

    let mut all_keys: Vec<String> = local_map
        .keys()
        .chain(remote_map.keys())
        .cloned()
        .collect();
    all_keys.sort();
    all_keys.dedup();

    let mut merged_entities = Vec::new();
    let mut local_wins = 0_usize;
    let mut remote_wins = 0_usize;
    let mut revived_blocked = 0_usize;

    for key in all_keys {
        let winner = match (local_map.get(&key), remote_map.get(&key)) {
            (Some(l), Some(r)) => {
                let w = merge_records(l, r);
                if &w == l {
                    local_wins += 1;
                } else {
                    remote_wins += 1;
                }
                w
            }
            (Some(l), None) => {
                local_wins += 1;
                l.clone()
            }
            (None, Some(r)) => {
                remote_wins += 1;
                r.clone()
            }
            (None, None) => continue,
        };

        if let Some(tomb) = tomb_map.get(&key) {
            if tomb.deleted_at >= winner.updated_at {
                revived_blocked += 1;
                continue;
            }
        }
        if winner.deleted_at.is_some() {
            revived_blocked += 1;
            continue;
        }
        merged_entities.push(winner);
    }

    let tombstones: Vec<LocalSyncTombstone> = tomb_map.into_values().collect();
    let stats = LocalSyncMergeStats {
        local_entities: local.entities.len(),
        remote_entities: remote.entities.len(),
        merged_entities: merged_entities.len(),
        local_wins,
        remote_wins,
        tombstones: tombstones.len(),
        revived_blocked,
    };
    let envelope = LocalSyncEnvelope {
        schema: 1,
        device_id: local.device_id.clone(),
        exported_at: now_iso.to_string(),
        entities: merged_entities,
        tombstones,
    };
    (envelope, stats)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use proptest::prelude::*;

    use super::*;

    fn arb_record() -> impl Strategy<Value = LocalSyncEntityRecord> {
        (
            prop_oneof![Just("highlight"), Just("dossier"), Just("read_state")],
            "[a-z0-9]{1,6}",
            2020_u32..2027_u32,
            1_u32..13_u32,
            1_u32..29_u32,
            "[a-z]{1,4}",
            any::<bool>(),
            "[a-z0-9]{0,12}",
        )
            .prop_map(|(kind, id, y, m, d, dev, deleted, body)| {
                let ts = format!("{y:04}-{m:02}-{d:02}T00:00:00Z");
                LocalSyncEntityRecord {
                    kind: kind.to_string(),
                    id,
                    updated_at: ts.clone(),
                    deleted_at: if deleted { Some(ts) } else { None },
                    device_id: dev,
                    payload: serde_json::json!({ "v": body }),
                }
            })
    }

    proptest! {
        #[test]
        fn proptest_lww_merge_is_idempotent_commutative_and_associative(
            a in arb_record(),
            b in arb_record(),
            c in arb_record(),
        ) {
            // Idempotence
            prop_assert_eq!(merge_records(&a, &a), a.clone());
            // Commutativity
            prop_assert_eq!(merge_records(&a, &b), merge_records(&b, &a));
            // Associativity
            prop_assert_eq!(
                merge_records(&merge_records(&a, &b), &c),
                merge_records(&a, &merge_records(&b, &c))
            );
        }
    }
}
