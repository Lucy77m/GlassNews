//! Hard secret redaction & constant-time Bearer token comparison for MCP outputs.

use serde_json::{Map, Value};

const MASK: &str = "••••";

/// Constant-time byte slice equality (prevents timing side-channels on Bearer tokens).
#[must_use]
pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0_u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn is_sensitive_key(key: &str) -> bool {
    let k = key.to_ascii_lowercase();
    for needle in [
        "apikey",
        "api_key",
        "api-key",
        "secret",
        "token",
        "password",
        "passwd",
        "passphrase",
        "credential",
        "authorization",
        "cookie",
        "webhook_url",
        "webhookurl",
        "signing_secret",
        "signingsecret",
        "auth_header",
        "authheader",
    ] {
        if k.contains(needle) && k != "tokenbudget" && k != "tokensused" && k != "token_budget" && k != "tokens_used" && k != "tokenconfigured" && k != "hassecretconfigured" && k != "hastokenconfigured" {
            return true;
        }
    }
    false
}

fn looks_like_secret_string(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    lower.contains("bearer ")
        || raw.contains("sk-")
        || raw.contains("ghp_")
        || raw.contains("github_pat_")
        || raw.contains("glpat-")
        || raw.contains("AIza")
        || lower.contains("open.feishu.cn/open-apis/bot/v2/hook/")
        || lower.contains("open.larksuite.com/open-apis/bot/v2/hook/")
        || lower.contains("oapi.dingtalk.com/robot/send")
        || lower.contains("qyapi.weixin.qq.com/cgi-bin/webhook/send")
        || lower.contains("api.telegram.org/bot")
        || lower.contains("discord.com/api/webhooks/")
        || lower.contains("discordapp.com/api/webhooks/")
        || lower.contains("hooks.slack.com/services/")
}

/// Recursively redact any secret-bearing JSON keys or secret value patterns with `••••`.
#[must_use]
pub fn redact_mcp_json(value: &Value) -> Value {
    match value {
        Value::String(s) => {
            if looks_like_secret_string(s) {
                Value::String(MASK.to_string())
            } else {
                Value::String(s.clone())
            }
        }
        Value::Array(arr) => Value::Array(arr.iter().map(redact_mcp_json).collect()),
        Value::Object(obj) => {
            let mut out = Map::new();
            for (k, v) in obj {
                if is_sensitive_key(k) {
                    out.insert(k.clone(), Value::String(MASK.to_string()));
                } else {
                    out.insert(k.clone(), redact_mcp_json(v));
                }
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use serde_json::json;

    #[test]
    fn redacts_secrets_and_compares_tokens_constant_time() {
        assert!(constant_time_eq(b"secret-123", b"secret-123"));
        assert!(!constant_time_eq(b"secret-123", b"secret-124"));
        assert!(!constant_time_eq(b"short", b"longer"));

        let dirty = json!({
            "title": "Safe",
            "apiKey": "sk-live-123456",
            "webhookUrl": "https://open.feishu.cn/open-apis/bot/v2/hook/abc",
            "note": "Authorization Bearer tok-xyz",
            "tokenBudget": 6000
        });
        let clean = redact_mcp_json(&dirty);
        assert_eq!(clean["title"], "Safe");
        assert_eq!(clean["apiKey"], "••••");
        assert_eq!(clean["webhookUrl"], "••••");
        assert_eq!(clean["note"], "••••");
        assert_eq!(clean["tokenBudget"], 6000);
    }
}
