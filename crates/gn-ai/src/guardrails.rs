//! Hard AI safety & factual guardrails:
//! - Mandatory synthetic simulation label (`模拟推演 · 非真实发言`)
//! - Hard token budgets & conservative estimator
//! - Strict citation ID whitelist (`[S1]..[Sn]` and real `sourceId`s only)
//! - Secret redaction on provider error messages

use std::collections::HashSet;

/// Mandatory disclaimer attached to every synthetic swarm/interview output.
pub const SYNTHETIC_SIMULATION_LABEL: &str = "模拟推演 · 非真实发言";

/// Conservative token estimator (~3 chars per token across CJK + Latin).
#[must_use]
pub fn estimate_tokens(text: &str) -> u32 {
    let chars = text.chars().count();
    let est = chars.div_ceil(3);
    u32::try_from(est).unwrap_or(u32::MAX)
}

/// Enforce hard token budget cap.
pub fn check_token_budget(used: u32, next_est: u32, budget: u32) -> Result<(), String> {
    let cap = budget.clamp(512, 64_000);
    if used.saturating_add(next_est) > cap {
        return Err(format!(
            "budget_exhausted: estimated {} tokens exceeds hard budget {cap}",
            used.saturating_add(next_est)
        ));
    }
    Ok(())
}

/// Filter a list of cited IDs against an explicit whitelist of real local IDs.
#[must_use]
pub fn filter_whitelisted_citations(cited: &[String], allowed: &HashSet<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for id in cited {
        let clean = id.trim();
        if allowed.contains(clean) && seen.insert(clean.to_string()) {
            out.push(clean.to_string());
        }
    }
    out
}

/// Extract `[S1]`, `[S2]` ... citation anchors present in text and keep only whitelisted anchors.
#[must_use]
pub fn extract_whitelisted_anchors(text: &str, allowed_anchors: &HashSet<String>) -> Vec<String> {
    let mut found = Vec::new();
    let mut seen = HashSet::new();
    let bytes = text.as_bytes();
    let mut i = 0;
    while i + 3 < bytes.len() {
        if bytes[i] == b'[' && bytes[i + 1] == b'S' {
            let mut j = i + 2;
            while j < bytes.len() && bytes[j].is_ascii_digit() {
                j += 1;
            }
            if j > i + 2 && j < bytes.len() && bytes[j] == b']' {
                let anchor = &text[i + 1..j];
                if allowed_anchors.contains(anchor) && seen.insert(anchor.to_string()) {
                    found.push(anchor.to_string());
                }
                i = j + 1;
                continue;
            }
        }
        i += 1;
    }
    found
}

/// Strip any hallucinated `[Sn]` markers not present in `allowed_anchors` from assistant text.
#[must_use]
pub fn sanitize_citation_anchors(text: &str, allowed_anchors: &HashSet<String>) -> String {
    let mut out = String::with_capacity(text.len());
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '[' && i + 2 < chars.len() && chars[i + 1] == 'S' {
            let mut j = i + 2;
            while j < chars.len() && chars[j].is_ascii_digit() {
                j += 1;
            }
            if j > i + 2 && j < chars.len() && chars[j] == ']' {
                let anchor: String = chars[i + 1..j].iter().collect();
                if allowed_anchors.contains(&anchor) {
                    out.push('[');
                    out.push_str(&anchor);
                    out.push(']');
                }
                i = j + 1;
                continue;
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

/// Ensure synthetic simulation text always carries the mandatory label.
#[must_use]
pub fn ensure_synthetic_banner(text: &str) -> String {
    if text.contains(SYNTHETIC_SIMULATION_LABEL) {
        text.to_string()
    } else {
        format!("【{SYNTHETIC_SIMULATION_LABEL}】\n{text}")
    }
}

/// Redact any accidental API key echo from upstream provider errors.
#[must_use]
pub fn redact_provider_error(raw: &str, api_key: Option<&str>) -> String {
    let mut msg = raw.to_string();
    if let Some(key) = api_key.map(str::trim).filter(|k| k.len() >= 6) {
        msg = msg.replace(key, "[REDACTED]");
    }
    msg.chars().take(400).collect()
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn enforces_citation_whitelist_budget_and_synthetic_banner() {
        let allowed: HashSet<String> = ["S1".to_string(), "S2".to_string()].into_iter().collect();
        let raw = "Fact one [S1] and hallucinated [S99] plus [S2].";
        let anchors = extract_whitelisted_anchors(raw, &allowed);
        assert_eq!(anchors, vec!["S1".to_string(), "S2".to_string()]);
        let cleaned = sanitize_citation_anchors(raw, &allowed);
        assert!(cleaned.contains("[S1]"));
        assert!(cleaned.contains("[S2]"));
        assert!(!cleaned.contains("[S99]"));

        assert!(check_token_budget(5000, 1500, 6000).is_err());
        assert!(check_token_budget(1000, 500, 6000).is_ok());

        let labeled = ensure_synthetic_banner("Simulated cohort response");
        assert!(labeled.contains(SYNTHETIC_SIMULATION_LABEL));

        let err = redact_provider_error("Invalid key sk-secret-999999 rejected", Some("sk-secret-999999"));
        assert!(!err.contains("sk-secret-999999"));
        assert!(err.contains("[REDACTED]"));
    }
}
