use serde::{Deserialize, Serialize};

/// Rumor verdict domain (R18).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RumorVerdict {
    Unverified,
    Corroborated,
    Debunked,
}

/// Rumor badge state; `RumorBadgeState::Unverified` can never be rendered as a
/// front-page headline because [`RumorBadgeState::front_page_eligible`] is the
/// only gate and returns `false` for it.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum RumorBadgeState {
    Unverified,
    Corroborated,
    Debunked,
    ManualOverride {
        verdict: RumorVerdict,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        overridden_at_ms: Option<i64>,
    },
}

impl RumorBadgeState {
    /// Whether this state is still a pure, unverified rumor.
    #[must_use]
    pub fn is_unverified(&self) -> bool {
        match self {
            Self::Unverified => true,
            Self::ManualOverride { verdict, .. } => matches!(verdict, RumorVerdict::Unverified),
            Self::Corroborated | Self::Debunked => false,
        }
    }

    /// Only corroborated/debunked (or manually overridden) rumors may enter
    /// the front page; pure unverified rumors are excluded by construction.
    #[must_use]
    pub fn front_page_eligible(&self) -> bool {
        !self.is_unverified()
    }

    /// Effective verdict after applying manual overrides.
    #[must_use]
    pub fn effective_verdict(&self) -> RumorVerdict {
        match self {
            Self::Unverified => RumorVerdict::Unverified,
            Self::Corroborated => RumorVerdict::Corroborated,
            Self::Debunked => RumorVerdict::Debunked,
            Self::ManualOverride { verdict, .. } => *verdict,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unverified_is_never_front_page_eligible() {
        assert!(!RumorBadgeState::Unverified.front_page_eligible());
        assert!(RumorBadgeState::Unverified.is_unverified());
        assert!(RumorBadgeState::Corroborated.front_page_eligible());
        assert!(RumorBadgeState::Debunked.front_page_eligible());
        assert!(!RumorBadgeState::ManualOverride {
            verdict: RumorVerdict::Unverified,
            note: None,
            overridden_at_ms: None,
        }
        .front_page_eligible());
        assert!(RumorBadgeState::ManualOverride {
            verdict: RumorVerdict::Corroborated,
            note: Some("官方确认".to_string()),
            overridden_at_ms: Some(1),
        }
        .front_page_eligible());
    }
}
