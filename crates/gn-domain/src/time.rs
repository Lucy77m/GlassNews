use serde::{Deserialize, Serialize};

use crate::error::GnError;

/// Allowed clock skew for source-declared timestamps: anything more than 24h
/// in the future of the local capture time is rejected as untrustworthy.
pub const MAX_FUTURE_SKEW_MS: i64 = 24 * 60 * 60 * 1000;

/// How a source publishes its timestamps.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TimePolicy {
    /// The source declares a publish/update time (RSS, article APIs, ...).
    SourceDeclared,
    /// The source only exposes a ranking/board; it never proves a publish time.
    ObservationOnly,
}

/// The `time_trust` column domain enforced by the `STRICT` SQLite schema.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TimeTrust {
    SourcePublished,
    SourceUpdated,
    ObservedOnly,
    Unknown,
}

impl TimeTrust {
    /// Canonical SQL value used by `CHECK (time_trust IN (...))`.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::SourcePublished => "source_published",
            Self::SourceUpdated => "source_updated",
            Self::ObservedOnly => "observed_only",
            Self::Unknown => "unknown",
        }
    }

    /// Whether this trust level permits a non-NULL `published_at_ms`.
    #[must_use]
    pub const fn allows_published_at(self) -> bool {
        matches!(self, Self::SourcePublished | Self::SourceUpdated)
    }

    /// Parse a canonical SQL `time_trust` value.
    #[must_use]
    pub fn from_sql(value: &str) -> Option<Self> {
        match value {
            "source_published" => Some(Self::SourcePublished),
            "source_updated" => Some(Self::SourceUpdated),
            "observed_only" => Some(Self::ObservedOnly),
            "unknown" => Some(Self::Unknown),
            _ => None,
        }
    }
}

/// Time provenance contract (R17): a report time that is always honest about
/// whether it is a source-declared publication or merely an observation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum TrustedTimestamp {
    SourcePublished(i64),
    SourceUpdated(i64),
    ObservedOnly { captured_ms: i64 },
    Unknown { captured_ms: i64 },
}

impl TrustedTimestamp {
    /// Core resolver: maps raw declared timestamps into a trusted provenance.
    ///
    /// Invariants proven by K4 (`prove_time_provenance_no_escalation`):
    /// - `ObservationOnly` never yields `SourcePublished`/`SourceUpdated`.
    /// - A declared time `> now_ms + 86_400_000` (or `<= 0`) never yields
    ///   `SourcePublished`/`SourceUpdated`.
    #[must_use]
    pub fn resolve(
        policy: TimePolicy,
        declared_published_ms: Option<i64>,
        declared_updated_ms: Option<i64>,
        captured_ms: i64,
        now_ms: i64,
    ) -> Self {
        if matches!(policy, TimePolicy::ObservationOnly) {
            return Self::ObservedOnly { captured_ms };
        }
        if let Some(published) = sanitize_declared(declared_published_ms, now_ms) {
            return Self::SourcePublished(published);
        }
        if let Some(updated) = sanitize_declared(declared_updated_ms, now_ms) {
            return Self::SourceUpdated(updated);
        }
        Self::Unknown { captured_ms }
    }

    /// Convenience wrapper for a single declared timestamp (no update time).
    #[must_use]
    pub fn resolve_single(
        policy: TimePolicy,
        declared_ms: Option<i64>,
        captured_ms: i64,
        now_ms: i64,
    ) -> Self {
        Self::resolve(policy, declared_ms, None, captured_ms, now_ms)
    }

    /// The trusted publish time, or `None` when the report time is only an
    /// observation/unknown capture.
    #[must_use]
    pub const fn published_at_ms(&self) -> Option<i64> {
        match self {
            Self::SourcePublished(ms) | Self::SourceUpdated(ms) => Some(*ms),
            Self::ObservedOnly { .. } | Self::Unknown { .. } => None,
        }
    }

    /// The capture time carried by non-declared variants.
    #[must_use]
    pub const fn captured_ms(&self) -> Option<i64> {
        match self {
            Self::ObservedOnly { captured_ms } | Self::Unknown { captured_ms } => Some(*captured_ms),
            Self::SourcePublished(_) | Self::SourceUpdated(_) => None,
        }
    }

    /// SQL `time_trust` value for this provenance.
    #[must_use]
    pub const fn time_trust(&self) -> TimeTrust {
        match self {
            Self::SourcePublished(_) => TimeTrust::SourcePublished,
            Self::SourceUpdated(_) => TimeTrust::SourceUpdated,
            Self::ObservedOnly { .. } => TimeTrust::ObservedOnly,
            Self::Unknown { .. } => TimeTrust::Unknown,
        }
    }

    /// Whether this provenance can be rendered to readers as "published at".
    #[must_use]
    pub const fn is_trusted_published(&self) -> bool {
        matches!(self, Self::SourcePublished(_) | Self::SourceUpdated(_))
    }

    /// Build from a legacy/raw millisecond timestamp, rejecting invalid values.
    pub fn from_raw_declared(policy: TimePolicy, raw_ms: i64, now_ms: i64) -> Self {
        Self::resolve_single(policy, Some(raw_ms), now_ms, now_ms)
    }

    /// Validate that the invariant between `time_trust` and `published_at_ms`
    /// holds before persisting to SQLite.
    pub fn validate_persistence(
        &self,
        time_trust: TimeTrust,
        published_at_ms: Option<i64>,
    ) -> Result<(), GnError> {
        let consistent = match time_trust {
            TimeTrust::SourcePublished | TimeTrust::SourceUpdated => published_at_ms.is_some(),
            TimeTrust::ObservedOnly | TimeTrust::Unknown => published_at_ms.is_none(),
        };
        if !consistent {
            return Err(GnError::InvalidTimestamp(format!(
                "time_trust={} conflicts with published_at_ms={:?}",
                time_trust.as_str(),
                published_at_ms
            )));
        }
        Ok(())
    }
}

fn sanitize_declared(candidate: Option<i64>, now_ms: i64) -> Option<i64> {
    let raw = candidate?;
    if raw <= 0 {
        return None;
    }
    let limit = i128::from(now_ms) + i128::from(MAX_FUTURE_SKEW_MS);
    if i128::from(raw) > limit {
        return None;
    }
    Some(raw)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use proptest::prelude::*;

    use super::*;

    #[test]
    fn observation_only_never_exposes_declared_time() {
        let now = 1_765_000_000_000_i64;
        let ts = TrustedTimestamp::resolve(
            TimePolicy::ObservationOnly,
            Some(now - 1_000),
            Some(now - 500),
            now,
            now,
        );
        assert_eq!(ts, TrustedTimestamp::ObservedOnly { captured_ms: now });
        assert_eq!(ts.published_at_ms(), None);
        assert_eq!(ts.time_trust(), TimeTrust::ObservedOnly);
        assert!(!ts.is_trusted_published());
    }

    #[test]
    fn source_declared_accepts_bounded_times() {
        let now = 1_765_000_000_000_i64;
        let published = TrustedTimestamp::resolve(
            TimePolicy::SourceDeclared,
            Some(now - 60_000),
            None,
            now,
            now,
        );
        assert_eq!(published, TrustedTimestamp::SourcePublished(now - 60_000));
        assert_eq!(published.time_trust(), TimeTrust::SourcePublished);

        let updated_only = TrustedTimestamp::resolve(
            TimePolicy::SourceDeclared,
            None,
            Some(now - 30_000),
            now,
            now,
        );
        assert_eq!(updated_only, TrustedTimestamp::SourceUpdated(now - 30_000));

        let unknown = TrustedTimestamp::resolve(TimePolicy::SourceDeclared, None, None, now, now);
        assert_eq!(unknown, TrustedTimestamp::Unknown { captured_ms: now });
        assert_eq!(unknown.published_at_ms(), None);
    }

    #[test]
    fn rejects_future_and_invalid_declared_times() {
        let now = 1_765_000_000_000_i64;
        let too_far = now + MAX_FUTURE_SKEW_MS + 1;
        assert_eq!(
            TrustedTimestamp::resolve(
                TimePolicy::SourceDeclared,
                Some(too_far),
                Some(too_far),
                now,
                now
            ),
            TrustedTimestamp::Unknown { captured_ms: now }
        );
        // Exactly at the 24h boundary is still accepted.
        assert_eq!(
            TrustedTimestamp::resolve_single(
                TimePolicy::SourceDeclared,
                Some(now + MAX_FUTURE_SKEW_MS),
                now,
                now
            ),
            TrustedTimestamp::SourcePublished(now + MAX_FUTURE_SKEW_MS)
        );
        assert_eq!(
            TrustedTimestamp::resolve_single(TimePolicy::SourceDeclared, Some(0), now, now),
            TrustedTimestamp::Unknown { captured_ms: now }
        );
        assert_eq!(
            TrustedTimestamp::resolve_single(TimePolicy::SourceDeclared, Some(-5), now, now),
            TrustedTimestamp::Unknown { captured_ms: now }
        );
    }

    #[test]
    fn validate_persistence_pairs_trust_and_published() {
        assert!(TrustedTimestamp::SourcePublished(1)
            .validate_persistence(TimeTrust::SourcePublished, Some(1))
            .is_ok());
        assert!(TrustedTimestamp::ObservedOnly { captured_ms: 1 }
            .validate_persistence(TimeTrust::ObservedOnly, None)
            .is_ok());
        assert!(TrustedTimestamp::ObservedOnly { captured_ms: 1 }
            .validate_persistence(TimeTrust::ObservedOnly, Some(1))
            .is_err());
        assert!(TrustedTimestamp::SourcePublished(1)
            .validate_persistence(TimeTrust::SourcePublished, None)
            .is_err());
    }

    proptest! {
        #[test]
        fn prop_observation_only_never_escalates(raw in any::<i64>(), now in any::<i64>()) {
            let ts = TrustedTimestamp::from_raw_declared(TimePolicy::ObservationOnly, raw, now);
            prop_assert!(!ts.is_trusted_published());
            prop_assert_eq!(ts.published_at_ms(), None);
        }

        #[test]
        fn prop_future_or_invalid_never_trusted(raw in any::<i64>(), now in any::<i64>()) {
            let limit = i128::from(now) + i128::from(MAX_FUTURE_SKEW_MS);
            let ts = TrustedTimestamp::resolve(
                TimePolicy::SourceDeclared,
                Some(raw),
                Some(raw),
                now,
                now,
            );
            if raw <= 0 || i128::from(raw) > limit {
                prop_assert!(!ts.is_trusted_published());
                prop_assert_eq!(ts.published_at_ms(), None);
            } else {
                prop_assert_eq!(ts.published_at_ms(), Some(raw));
            }
        }
    }
}
