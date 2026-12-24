//! Core MCP tool, resource, and prompt dispatcher with strict read-only DB open,
//! default-off write/webhook/AI gates, and hard secret redaction.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use gn_db::repo::article_cache::get_article_cache;
use gn_db::repo::briefings_stats::{
    compute_reading_stats, get_daily_briefing, list_rule_matches, list_webhook_deliveries,
    run_db_diagnostics,
};
use gn_db::repo::comments_cache::get_comment_cache;
use gn_db::repo::dossiers::{
    add_dossier_item, build_dossier_packet_json, create_dossier, get_dossier, list_dossiers,
    update_dossier, AddDossierItemParams, CreateDossierParams, DossierFilter, UpdateDossierParams,
};
use gn_db::repo::feeds_sync::{
    delete_feed_by_url, list_feed_sync_accounts, list_feeds, set_feed_enabled, upsert_feed,
};
use gn_db::repo::highlights::{list_highlights, HighlightFilter};
use gn_db::repo::read_items::{mark_read, unmark_read};
use gn_db::repo::reading_history::list_reading_history_filtered;
use gn_db::repo::saved_searches::list_saved_searches;
use gn_db::repo::search::search_library;
use gn_db::repo::sources::{get_source, list_source_adapter_states};
use gn_db::repo::topics::{get_topic, list_topic_source_ids, list_topics_for_view};
use gn_db::repo::watches::{
    list_search_watches, list_web_watches, upsert_search_watch, UpsertSearchWatchInput,
};
use gn_db::repo::workspace::{load_workspace_state, save_workspace_state};
use gn_db::GlassNewsDb;
use gn_domain::parse_public_url_syntax;
use gn_export::{
    build_bilibili_storyboard, build_xiaohongshu_copy, export_citations, export_markdown_to_vault,
    markdown_to_wechat_html, render_broadsheet_html, BroadsheetExportKind, BroadsheetHtmlRequest,
    CitationFormat, CitationSource, VaultExportConfig, VaultExportRequest,
};
use gn_ingest::search_watch::validate_custom_search_template;
use gn_ingest::{hash_article_url, FreeTranslator, TargetLang, SOURCE_DIRECTORY, SOURCE_PACKS};
use gn_intel::{
    ask_local_library, build_entity_profile, build_topic_provenance_packet,
    get_burst_radar_snapshot, get_topic_coverage, get_topic_spread_timeline, list_rumor_topics,
    merge_topics, revert_topic_curation, split_topic_source, LibraryQaInput, RumorListQuery,
};
use gn_net::{RouteMode, RoutingClient};
use gn_sync::briefing::build_weekly_review;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use time::format_description::well_known::Rfc3339;
use time::{Duration as TimeDuration, OffsetDateTime};

use crate::redaction::redact_mcp_json;
use crate::registry::{
    find_prompt_def, find_tool_def, mcp_prompt_definitions, mcp_resource_definitions,
    mcp_tool_definitions, McpAccessLevel,
};

/// Runtime permission gates (all write/webhook/AI gates default to `false`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpGateConfig {
    pub desktop_running: bool,
    pub allow_writes: bool,
    pub allow_webhook_push: bool,
    pub allow_ai_execution: bool,
}

/// Unified MCP / CLI response envelope (`{ ok, data, error }`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpEnvelope {
    pub ok: bool,
    pub data: Value,
    pub error: Option<McpErrorBody>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpErrorBody {
    pub code: String,
    pub message: String,
}

impl McpEnvelope {
    #[must_use]
    pub fn ok(data: Value) -> Self {
        Self {
            ok: true,
            data: redact_mcp_json(&data),
            error: None,
        }
    }

    #[must_use]
    pub fn err(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            ok: false,
            data: Value::Null,
            error: Some(McpErrorBody {
                code: code.into(),
                message: message.into(),
            }),
        }
    }
}

/// Core GlassNews MCP execution context bound to a single isolated data directory.
#[derive(Debug, Clone)]
pub struct McpService {
    pub data_dir: PathBuf,
    pub gates: McpGateConfig,
}

impl McpService {
    #[must_use]
    pub fn new(data_dir: PathBuf, gates: McpGateConfig) -> Self {
        Self { data_dir, gates }
    }

    #[must_use]
    pub fn db_path(&self) -> PathBuf {
        self.data_dir.join("data").join("glassnews.db")
    }

    #[must_use]
    pub fn settings_path(&self) -> PathBuf {
        self.data_dir.join("settings.json")
    }

    fn open_ro(&self) -> Result<GlassNewsDb, McpEnvelope> {
        GlassNewsDb::open_read_only(self.db_path())
            .map_err(|err| McpEnvelope::err(err.code(), err.to_string()))
    }

    fn open_rw(&self) -> Result<GlassNewsDb, McpEnvelope> {
        GlassNewsDb::open_writer(self.db_path())
            .map_err(|err| McpEnvelope::err(err.code(), err.to_string()))
    }

    fn read_settings_json(&self) -> Value {
        std::fs::read_to_string(self.settings_path())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(|| json!({}))
    }

    fn now_ms() -> i64 {
        let nanos = OffsetDateTime::now_utc().unix_timestamp_nanos();
        i64::try_from(nanos / 1_000_000).unwrap_or(0)
    }

    /// Execute any of the 51 MCP tools with strict gating & redaction.
    pub async fn call_tool(&self, name: &str, args: &Value) -> McpEnvelope {
        let Some(def) = find_tool_def(name) else {
            return McpEnvelope::err("NOT_FOUND", format!("Unknown tool: {name}"));
        };

        // Enforce permission gates BEFORE touching DB for writes/webhooks/AI.
        match def.access {
            McpAccessLevel::Read => {}
            McpAccessLevel::Write => {
                if !self.gates.allow_writes {
                    return McpEnvelope::err(
                        "WRITE_DISABLED",
                        "写工具未授权：请在桌面端「设置 → Agent 与 MCP」开启允许写入并确认。",
                    );
                }
                if !self.gates.desktop_running {
                    return McpEnvelope::err(
                        "DESKTOP_REQUIRED",
                        "写操作需要运行 GlassNews 桌面端并开启本机回环端点。",
                    );
                }
            }
            McpAccessLevel::Webhook => {
                if !self.gates.allow_webhook_push {
                    return McpEnvelope::err(
                        "WEBHOOK_DISABLED",
                        "Webhook 推送未授权：请在桌面端「设置 → Agent 与 MCP」开启 allowWebhookPush。",
                    );
                }
                if !self.gates.desktop_running {
                    return McpEnvelope::err(
                        "DESKTOP_REQUIRED",
                        "Webhook 推送需要运行 GlassNews 桌面端。",
                    );
                }
            }
            McpAccessLevel::Ai => {
                if !self.gates.allow_ai_execution {
                    return McpEnvelope::err(
                        "AI_DISABLED",
                        "AI 工具未授权：请在设置中开启 allowAiExecution 并配置 BYOK/Ollama。",
                    );
                }
                if !self.gates.desktop_running {
                    return McpEnvelope::err(
                        "DESKTOP_REQUIRED",
                        "可选 AI 工具需要运行 GlassNews 桌面端。",
                    );
                }
            }
        }

        let now_ms = Self::now_ms();
        match name {
            "resolve_date_range" => self.tool_resolve_date_range(args),
            "get_trending_topics" => self.tool_get_trending_topics(args, now_ms),
            "get_topic_detail" => self.tool_get_topic_detail(args),
            "search_news" => self.tool_search_news(args),
            "read_article" => self.tool_read_article(args),
            "translate_text" => self.tool_translate_text(args).await,
            "get_github_trending" => self.tool_get_github_trending(args),
            "get_daily_briefing" => self.tool_get_daily_briefing(args),
            "list_highlights" => self.tool_list_highlights(args),
            "list_watchlist" => self.tool_list_watchlist(args),
            "get_source_health" => self.tool_get_source_health(),
            "list_feeds" => self.tool_list_feeds(),
            "get_topic_timeline" => self.tool_get_topic_timeline(args),
            "get_burst_radar" => self.tool_get_burst_radar(args, now_ms),
            "list_rules" => self.tool_list_rules(),
            "list_source_packs" => self.tool_list_source_packs(),
            "list_webhook_channels" => self.tool_list_webhook_channels(),
            "list_rumors" => self.tool_list_rumors(args, now_ms),
            "get_topic_provenance" => self.tool_get_topic_provenance(args, now_ms),
            "get_source_quality" => self.tool_get_source_quality(args),
            "list_dossiers" => self.tool_list_dossiers(args),
            "get_dossier_packet" => self.tool_get_dossier_packet(args, now_ms),
            "build_creator_brief" => self.tool_build_creator_brief(args, now_ms),
            "ask_local_library" => self.tool_ask_local_library(args, now_ms),
            "get_topic_coverage" => self.tool_get_topic_coverage(args, now_ms),
            "list_web_watches" => self.tool_list_web_watches(args),
            "list_search_watches" => self.tool_list_search_watches(args),
            "list_feed_sync_accounts" => self.tool_list_feed_sync_accounts(args),
            "get_reading_stats" => self.tool_get_reading_stats(args, now_ms),
            "generate_weekly_review" => self.tool_generate_weekly_review(args, now_ms),
            "get_article_comments" => self.tool_get_article_comments(args),
            "get_topic_discussions" => self.tool_get_topic_discussions(args),
            "browse_source_directory" => self.tool_browse_source_directory(args),
            "get_entity_profile" => self.tool_get_entity_profile(args, now_ms),
            "list_reading_history" => self.tool_list_reading_history(args),
            "list_saved_searches" => self.tool_list_saved_searches(),
            "get_diagnostic_summary" => self.tool_get_diagnostic_summary(now_ms),
            // Write tools (gated above)
            "trigger_sync" => McpEnvelope::ok(json!({
                "accepted": true,
                "networkMode": args.get("networkMode").and_then(Value::as_str).unwrap_or("cn-direct")
            })),
            "set_read_state" => self.tool_set_read_state(args, now_ms),
            "toggle_bookmark" => self.tool_toggle_bookmark(args, now_ms),
            "manage_rss_feed" => self.tool_manage_rss_feed(args, now_ms),
            "update_keyword_filters" => self.tool_update_keyword_filters(args),
            "save_dossier" => self.tool_save_dossier(args, now_ms),
            "export_dossier_to_vault" => self.tool_export_dossier_to_vault(args),
            "save_search_watch" => self.tool_save_search_watch(args, now_ms),
            "export_briefing_html" => self.tool_export_briefing_html(args, now_ms),
            "trigger_local_sync" => self.tool_trigger_local_sync(),
            "curate_topic_cluster" => self.tool_curate_topic_cluster(args, now_ms),
            // Webhook push (gated above)
            "send_webhook_digest" => self.tool_send_webhook_digest(args),
            // AI tools (gated above)
            "run_debate" | "run_swarm" => McpEnvelope::err(
                "MODEL_REQUIRED",
                "未配置可用 AI 模型，请先在桌面端「设置 → 模型配置」配置 BYOK 或本机 Ollama。",
            ),
            _ => McpEnvelope::err("NOT_FOUND", format!("Unhandled tool: {name}")),
        }
    }

    /// Read any of the 9 MCP resources (strictly read-only & redacted).
    pub fn read_resource(&self, uri: &str) -> McpEnvelope {
        let now_ms = Self::now_ms();
        match uri {
            "glassnews://status" => {
                let db_res = self.open_ro();
                let (schema_version, topics, sources) = match db_res {
                    Ok(db) => {
                        let ver = db.schema_version().unwrap_or(1);
                        let diag = run_db_diagnostics(db.conn(), now_ms).ok();
                        let t = diag
                            .as_ref()
                            .and_then(|d| d.tables.iter().find(|x| x.name == "topics"))
                            .map_or(0, |x| x.rows);
                        let s = diag
                            .as_ref()
                            .and_then(|d| d.tables.iter().find(|x| x.name == "sources"))
                            .map_or(0, |x| x.rows);
                        (ver, t, s)
                    }
                    Err(_) => (1, 0, 0),
                };
                McpEnvelope::ok(json!({
                    "schemaVersion": schema_version,
                    "schemaFamily": "rust-strict-v1",
                    "topics": topics,
                    "sources": sources,
                    "gates": self.gates
                }))
            }
            "glassnews://sources" => self.tool_get_source_health(),
            "glassnews://briefing/today" => self.tool_get_daily_briefing(&json!({})),
            "glassnews://filters" => {
                let settings = self.read_settings_json();
                McpEnvelope::ok(json!({
                    "mutedKeywords": settings.pointer("/sources/mutedKeywords").cloned().unwrap_or_else(|| json!([])),
                    "boostKeywords": settings.pointer("/sources/boostKeywords").cloned().unwrap_or_else(|| json!([])),
                    "customTopics": settings.pointer("/navigation/customTopics").cloned().unwrap_or_else(|| json!([]))
                }))
            }
            "glassnews://dossiers" => self.tool_list_dossiers(&json!({})),
            "glassnews://watches" => {
                let db = match self.open_ro() {
                    Ok(d) => d,
                    Err(e) => return e,
                };
                let web = list_web_watches(db.conn(), false, 100).unwrap_or_default();
                let search = list_search_watches(db.conn(), None, false, 100).unwrap_or_default();
                McpEnvelope::ok(json!({ "webWatches": web, "searchWatches": search }))
            }
            "glassnews://reading-stats" => {
                self.tool_get_reading_stats(&json!({ "days": 7 }), now_ms)
            }
            "glassnews://source-directory" => {
                self.tool_browse_source_directory(&json!({ "limit": 100 }))
            }
            "glassnews://entities" => McpEnvelope::ok(json!({
                "note": "Use get_entity_profile with any zh/en/ja/ko entity name.",
                "sampleEntities": ["OpenAI", "NVIDIA", "DeepSeek", "Apple", "TSMC", "华为", "字节跳动", "腾讯", "阿里巴巴"]
            })),
            _ => McpEnvelope::err("NOT_FOUND", format!("Unknown resource URI: {uri}")),
        }
    }

    /// Render any of the 7 MCP prompt templates.
    pub fn get_prompt(&self, name: &str, args: &Value) -> McpEnvelope {
        let Some(def) = find_prompt_def(name) else {
            return McpEnvelope::err("NOT_FOUND", format!("Unknown prompt: {name}"));
        };
        for arg in &def.arguments {
            if arg.required
                && args
                    .get(arg.name)
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .is_none()
            {
                return McpEnvelope::err(
                    "INVALID_ARGUMENT",
                    format!("Prompt `{name}` requires argument `{}`", arg.name),
                );
            }
        }
        let target = args
            .get("dossierId")
            .or_else(|| args.get("topicId"))
            .or_else(|| args.get("entity"))
            .or_else(|| args.get("weekKey"))
            .and_then(Value::as_str)
            .unwrap_or("current");
        let text = format!(
            "[{}] {}\nTarget: {}\nRules: 严格基于本地真实证据包作答，禁止编造来源或链接，保留未知发布时间与未证实传闻风险提示。",
            def.title, def.description, target
        );
        McpEnvelope::ok(json!({
            "description": def.description,
            "messages": [{ "role": "user", "content": { "type": "text", "text": text } }]
        }))
    }

    /// Handle a single JSON-RPC 2.0 request object.
    pub async fn handle_jsonrpc(&self, req: &Value) -> Value {
        let id = req.get("id").cloned().unwrap_or(Value::Null);
        let method = req.get("method").and_then(Value::as_str).unwrap_or_default();
        let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

        let result = match method {
            "initialize" => json!({
                "protocolVersion": "2024-11-05",
                "capabilities": {
                    "tools": { "listChanged": false },
                    "resources": { "subscribe": false, "listChanged": false },
                    "prompts": { "listChanged": false }
                },
                "serverInfo": { "name": "glassnews", "version": "0.1.1" }
            }),
            "notifications/initialized" | "ping" => json!({}),
            "tools/list" => {
                let tools: Vec<Value> = mcp_tool_definitions()
                    .into_iter()
                    .map(|t| {
                        json!({
                            "name": t.name,
                            "description": t.description,
                            "inputSchema": t.input_schema
                        })
                    })
                    .collect();
                json!({ "tools": tools })
            }
            "tools/call" => {
                let tool_name = params.get("name").and_then(Value::as_str).unwrap_or_default();
                let tool_args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
                let env = self.call_tool(tool_name, &tool_args).await;
                let text =
                    serde_json::to_string_pretty(&env).unwrap_or_else(|_| "{}".to_string());
                json!({
                    "content": [{ "type": "text", "text": text }],
                    "isError": !env.ok
                })
            }
            "resources/list" => {
                let resources: Vec<Value> = mcp_resource_definitions()
                    .into_iter()
                    .map(|r| {
                        json!({
                            "uri": r.uri,
                            "name": r.name,
                            "description": r.description,
                            "mimeType": r.mime_type
                        })
                    })
                    .collect();
                json!({ "resources": resources })
            }
            "resources/read" => {
                let uri = params.get("uri").and_then(Value::as_str).unwrap_or_default();
                let env = self.read_resource(uri);
                let text =
                    serde_json::to_string_pretty(&env).unwrap_or_else(|_| "{}".to_string());
                json!({
                    "contents": [{ "uri": uri, "mimeType": "application/json", "text": text }]
                })
            }
            "prompts/list" => {
                let prompts: Vec<Value> = mcp_prompt_definitions()
                    .into_iter()
                    .map(|p| {
                        json!({
                            "name": p.name,
                            "description": p.description,
                            "arguments": p.arguments
                        })
                    })
                    .collect();
                json!({ "prompts": prompts })
            }
            "prompts/get" => {
                let pname = params.get("name").and_then(Value::as_str).unwrap_or_default();
                let pargs = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
                let env = self.get_prompt(pname, &pargs);
                if env.ok {
                    env.data
                } else {
                    return json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "error": {
                            "code": -32602,
                            "message": env.error.map_or_else(
                                || "INVALID_ARGUMENT".to_string(),
                                |e| format!("{}: {}", e.code, e.message)
                            )
                        }
                    });
                }
            }
            _ => {
                return json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": { "code": -32601, "message": format!("Method not found: {method}") }
                });
            }
        };

        json!({ "jsonrpc": "2.0", "id": id, "result": result })
    }

    // ---------- Read tool implementations ----------

    fn tool_resolve_date_range(&self, args: &Value) -> McpEnvelope {
        let now = OffsetDateTime::now_utc();
        let period = args.get("period").and_then(Value::as_str);
        let days = args.get("days").and_then(Value::as_i64);
        let (start, end) = match period {
            Some("today") => (now.date().midnight().assume_utc(), now),
            Some("yesterday") => {
                let end_d = now.date().midnight().assume_utc();
                (
                    end_d - TimeDuration::days(1),
                    end_d - TimeDuration::seconds(1),
                )
            }
            Some("last_30_days") => (now - TimeDuration::days(30), now),
            Some("last_7_days") => (now - TimeDuration::days(7), now),
            _ => {
                let d = days.unwrap_or(7).clamp(1, 365);
                (now - TimeDuration::days(d), now)
            }
        };
        let start_iso = args
            .get("startDate")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| start.format(&Rfc3339).unwrap_or_default());
        let end_iso = args
            .get("endDate")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| end.format(&Rfc3339).unwrap_or_default());
        McpEnvelope::ok(json!({ "start": start_iso, "end": end_iso }))
    }

    fn tool_get_trending_topics(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let limit = args
            .get("limit")
            .and_then(Value::as_u64)
            .unwrap_or(10)
            .clamp(1, 50) as usize;
        let category = args.get("category").and_then(Value::as_str);
        let hours = args.get("hours").and_then(Value::as_i64);
        let cutoff = hours.map(|h| now_ms - h.clamp(1, 720) * 3_600_000);
        let topics = match list_topics_for_view(db.conn(), category, limit * 2) {
            Ok(t) => t,
            Err(err) => return McpEnvelope::err(err.code(), err.to_string()),
        };
        let items: Vec<Value> = topics
            .into_iter()
            .filter(|t| cutoff.is_none_or(|c| t.updated_at_ms >= c))
            .take(limit)
            .map(|t| {
                let src_ids = list_topic_source_ids(db.conn(), &t.id).unwrap_or_default();
                json!({
                    "id": t.id,
                    "headline": t.headline,
                    "summary": t.neutral_summary,
                    "category": t.category,
                    "heatIndex": t.heat_index,
                    "sourceCount": src_ids.len(),
                    "updatedAtMs": t.updated_at_ms
                })
            })
            .collect();
        McpEnvelope::ok(json!({ "topics": items, "count": items.len() }))
    }

    fn tool_get_topic_detail(&self, args: &Value) -> McpEnvelope {
        let Some(topic_id) = args
            .get("topicId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "topicId is required");
        };
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let Some(topic) = get_topic(db.conn(), topic_id).ok().flatten() else {
            return McpEnvelope::err("NOT_FOUND", format!("Topic not found: {topic_id}"));
        };
        let src_ids = list_topic_source_ids(db.conn(), topic_id).unwrap_or_default();
        let sources: Vec<Value> = src_ids
            .iter()
            .filter_map(|sid| get_source(db.conn(), sid).ok().flatten())
            .map(|s| {
                json!({
                    "id": s.id,
                    "platform": s.platform,
                    "sourceLabel": s.source_label,
                    "title": s.title,
                    "excerpt": s.excerpt,
                    "url": s.url,
                    "timeTrust": s.time_trust.as_str(),
                    "publishedAtMs": s.published_at_ms,
                    "capturedAtMs": s.captured_at_ms
                })
            })
            .collect();
        McpEnvelope::ok(json!({
            "topic": {
                "id": topic.id,
                "headline": topic.headline,
                "neutralSummary": topic.neutral_summary,
                "category": topic.category,
                "heatIndex": topic.heat_index,
                "updatedAtMs": topic.updated_at_ms
            },
            "sources": sources
        }))
    }

    fn tool_search_news(&self, args: &Value) -> McpEnvelope {
        let Some(query) = args
            .get("query")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "query is required");
        };
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let limit = args
            .get("limit")
            .and_then(Value::as_u64)
            .unwrap_or(10)
            .clamp(1, 50) as usize;
        match search_library(db.conn(), query, limit) {
            Ok(hits) => {
                let items: Vec<Value> = hits
                    .into_iter()
                    .map(|h| {
                        json!({
                            "docId": h.doc_id,
                            "kind": h.kind,
                            "entityId": h.entity_id,
                            "title": h.title,
                            "url": h.url,
                            "publishedAtMs": h.published_at_ms
                        })
                    })
                    .collect();
                McpEnvelope::ok(json!({ "query": query, "count": items.len(), "hits": items }))
            }
            Err(err) => McpEnvelope::err(err.code(), err.to_string()),
        }
    }

    fn tool_read_article(&self, args: &Value) -> McpEnvelope {
        let Some(url) = args
            .get("url")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "url is required");
        };
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let max_chars = args
            .get("maxChars")
            .and_then(Value::as_u64)
            .unwrap_or(6000)
            .clamp(200, 20_000) as usize;
        let url_hash = hash_article_url(url);
        let Some(cached) = get_article_cache(db.conn(), &url_hash).ok().flatten() else {
            return McpEnvelope::err(
                "ARTICLE_NOT_CACHED",
                "本地尚无该文章干净正文缓存，请在桌面端打开一次该文章后再查询。",
            );
        };
        let text: String = cached.plain_text.chars().take(max_chars).collect();
        McpEnvelope::ok(json!({
            "url": cached.url,
            "title": cached.title,
            "siteName": cached.site_name,
            "byline": cached.byline,
            "status": cached.status,
            "plainText": text,
            "truncated": cached.plain_text.chars().count() > max_chars
        }))
    }

    async fn tool_translate_text(&self, args: &Value) -> McpEnvelope {
        let Some(text) = args
            .get("text")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "text is required");
        };
        let target_raw = args
            .get("targetLang")
            .and_then(Value::as_str)
            .unwrap_or("zh-CN");
        let lang = TargetLang::parse(target_raw).unwrap_or(TargetLang::Zh);
        let Ok(client) = RoutingClient::new(None) else {
            return McpEnvelope::err("NETWORK_ERROR", "failed to init net client");
        };
        let translator = FreeTranslator::new(Arc::new(client), RouteMode::Direct, false);
        let units = vec![text.to_string()];
        match translator.translate_batch(&units, lang, &[]).await {
            Ok(items) => {
                let first = items.first();
                McpEnvelope::ok(json!({
                    "engine": first.map_or("free", |i| i.engine.as_str()),
                    "targetLang": target_raw,
                    "translatedText": first.map_or("", |i| i.translated_text.as_str())
                }))
            }
            Err(err) => McpEnvelope::err("TRANSLATION_FAILED", err.to_string()),
        }
    }

    fn tool_get_github_trending(&self, args: &Value) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let limit = args
            .get("limit")
            .and_then(Value::as_u64)
            .unwrap_or(10)
            .clamp(1, 50) as usize;
        let lang = args
            .get("language")
            .and_then(Value::as_str)
            .map(|s| s.to_ascii_lowercase());
        let rows = gn_db::repo::sources::list_sources_by_category(db.conn(), None, 200)
            .unwrap_or_default();
        let items: Vec<Value> = rows
            .into_iter()
            .filter(|s| s.platform == "github")
            .filter(|s| {
                lang.as_deref().is_none_or(|l| {
                    s.title.to_ascii_lowercase().contains(l)
                        || s.excerpt.to_ascii_lowercase().contains(l)
                })
            })
            .take(limit)
            .map(|s| json!({ "id": s.id, "title": s.title, "url": s.url, "excerpt": s.excerpt }))
            .collect();
        McpEnvelope::ok(json!({ "items": items, "count": items.len() }))
    }

    fn tool_get_daily_briefing(&self, args: &Value) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let date = args.get("date").and_then(Value::as_str);
        match get_daily_briefing(db.conn(), date) {
            Ok(Some(row)) => {
                let payload: Value =
                    serde_json::from_str(&row.payload_json).unwrap_or(Value::Null);
                McpEnvelope::ok(json!({ "dateKey": row.date_key, "briefing": payload }))
            }
            Ok(None) => McpEnvelope::ok(json!({ "briefing": null, "note": "本地暂无晨报记录" })),
            Err(err) => McpEnvelope::err(err.code(), err.to_string()),
        }
    }

    fn tool_list_highlights(&self, args: &Value) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let filter = HighlightFilter {
            article_url: args
                .get("url")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            color: None,
            category: None,
            query: None,
            limit: args
                .get("limit")
                .and_then(Value::as_u64)
                .unwrap_or(20)
                .clamp(1, 100) as usize,
        };
        match list_highlights(db.conn(), &filter) {
            Ok(items) => {
                let rows: Vec<Value> = items
                    .into_iter()
                    .map(|h| {
                        json!({
                            "id": h.id,
                            "articleUrl": h.article_url,
                            "articleTitle": h.article_title,
                            "quoteText": h.quote_text,
                            "category": h.category,
                            "color": h.color,
                            "note": h.note,
                            "createdAtMs": h.created_at_ms
                        })
                    })
                    .collect();
                McpEnvelope::ok(json!({ "highlights": rows, "count": rows.len() }))
            }
            Err(err) => McpEnvelope::err(err.code(), err.to_string()),
        }
    }

    fn tool_list_watchlist(&self, args: &Value) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let limit = args
            .get("limit")
            .and_then(Value::as_u64)
            .unwrap_or(20)
            .clamp(1, 100) as usize;
        let ws_raw = load_workspace_state(db.conn())
            .ok()
            .flatten()
            .map(|(p, _)| p)
            .unwrap_or_else(|| "{}".to_string());
        let ws: Value = serde_json::from_str(&ws_raw).unwrap_or_else(|_| json!({}));
        let bookmarks = ws
            .get("bookmarks")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let tracked = ws
            .get("trackedTopics")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        McpEnvelope::ok(json!({
            "bookmarks": bookmarks.into_iter().take(limit).collect::<Vec<_>>(),
            "trackedTopics": tracked.into_iter().take(limit).collect::<Vec<_>>()
        }))
    }

    fn adapters_to_json(rows: &[gn_db::repo::sources::SourceAdapterStateRow]) -> Vec<Value> {
        rows.iter()
            .map(|a| {
                json!({
                    "adapterId": a.adapter_id,
                    "enabled": a.enabled,
                    "networkTier": a.network_tier,
                    "lastSyncedAtMs": a.last_synced_at_ms,
                    "lastSuccessAtMs": a.last_success_at_ms,
                    "lastError": a.last_error,
                    "consecutiveFailures": a.consecutive_failures,
                    "itemCount": a.item_count,
                    "lastLatencyMs": a.last_latency_ms,
                    "lastHttpStatus": a.last_http_status,
                    "errorKind": a.error_kind
                })
            })
            .collect()
    }

    fn tool_get_source_health(&self) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let adapters = list_source_adapter_states(db.conn()).unwrap_or_default();
        let feeds = list_feeds(db.conn()).unwrap_or_default();
        McpEnvelope::ok(json!({
            "adapters": Self::adapters_to_json(&adapters),
            "feeds": feeds
        }))
    }

    fn tool_list_feeds(&self) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let feeds = list_feeds(db.conn()).unwrap_or_default();
        McpEnvelope::ok(json!({ "feeds": feeds, "count": feeds.len() }))
    }

    fn tool_get_topic_timeline(&self, args: &Value) -> McpEnvelope {
        let Some(topic_id) = args
            .get("topicId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "topicId is required");
        };
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        match get_topic_spread_timeline(&db, topic_id, false) {
            Ok(Some(tl)) => McpEnvelope::ok(serde_json::to_value(tl).unwrap_or(Value::Null)),
            Ok(None) => McpEnvelope::err("NOT_FOUND", format!("Topic not found: {topic_id}")),
            Err(err) => McpEnvelope::err("DB_ERROR", err.to_string()),
        }
    }

    fn tool_get_burst_radar(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let hours = args
            .get("windowHours")
            .and_then(Value::as_u64)
            .unwrap_or(24)
            .clamp(1, 72) as usize;
        let category = args.get("category").and_then(Value::as_str);
        match get_burst_radar_snapshot(&db, hours, category, now_ms) {
            Ok(snap) => McpEnvelope::ok(serde_json::to_value(snap).unwrap_or(Value::Null)),
            Err(err) => McpEnvelope::err("DB_ERROR", err.to_string()),
        }
    }

    fn tool_list_rules(&self) -> McpEnvelope {
        let settings = self.read_settings_json();
        let rules = settings
            .pointer("/automation/rules")
            .cloned()
            .unwrap_or_else(|| json!([]));
        let matches = self
            .open_ro()
            .ok()
            .and_then(|db| list_rule_matches(db.conn(), None, 50).ok())
            .unwrap_or_default();
        McpEnvelope::ok(json!({ "rules": rules, "recentMatches": matches }))
    }

    fn tool_list_source_packs(&self) -> McpEnvelope {
        let settings = self.read_settings_json();
        let enabled_map = settings
            .pointer("/sources/enabledSourcePacks")
            .cloned()
            .unwrap_or_else(|| json!({}));
        let packs: Vec<Value> = SOURCE_PACKS
            .iter()
            .map(|p| {
                json!({
                    "id": p.id,
                    "networkMode": p.network_mode,
                    "enabled": enabled_map.get(p.id).and_then(Value::as_bool).unwrap_or(false),
                    "adapterIds": p.adapter_ids,
                    "feedCount": p.feeds.len()
                })
            })
            .collect();
        McpEnvelope::ok(json!({ "packs": packs, "count": packs.len() }))
    }

    fn tool_list_webhook_channels(&self) -> McpEnvelope {
        let settings = self.read_settings_json();
        let channels = settings
            .pointer("/automation/webhooks")
            .cloned()
            .unwrap_or_else(|| json!([]));
        let deliveries = self
            .open_ro()
            .ok()
            .and_then(|db| list_webhook_deliveries(db.conn(), 30).ok())
            .unwrap_or_default();
        McpEnvelope::ok(json!({ "channels": channels, "recentDeliveries": deliveries }))
    }

    fn tool_list_rumors(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let query = RumorListQuery {
            domain: args
                .get("domain")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            status: args
                .get("status")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            hours: args.get("hours").and_then(Value::as_i64),
            search: args
                .get("search")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            limit: args
                .get("limit")
                .and_then(Value::as_u64)
                .map(|n| n.clamp(1, 100) as usize),
        };
        match list_rumor_topics(&db, &query, now_ms) {
            Ok(res) => McpEnvelope::ok(serde_json::to_value(res).unwrap_or(Value::Null)),
            Err(err) => McpEnvelope::err("DB_ERROR", err.to_string()),
        }
    }

    fn tool_get_topic_provenance(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let Some(topic_id) = args
            .get("topicId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "topicId is required");
        };
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        match build_topic_provenance_packet(&db, topic_id, now_ms) {
            Ok(Some(pkt)) => McpEnvelope::ok(serde_json::to_value(pkt).unwrap_or(Value::Null)),
            Ok(None) => McpEnvelope::err("NOT_FOUND", format!("Topic not found: {topic_id}")),
            Err(err) => McpEnvelope::err("DB_ERROR", err.to_string()),
        }
    }

    fn tool_get_source_quality(&self, args: &Value) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let days = args
            .get("days")
            .and_then(Value::as_i64)
            .unwrap_or(30)
            .clamp(1, 90);
        let adapters = list_source_adapter_states(db.conn()).unwrap_or_default();
        McpEnvelope::ok(json!({
            "windowDays": days,
            "sources": Self::adapters_to_json(&adapters),
            "suggestedPrimaryDomains": []
        }))
    }

    fn tool_list_dossiers(&self, args: &Value) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let filter = DossierFilter {
            status: args
                .get("status")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            target_platform: args
                .get("targetPlatform")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            query: args
                .get("query")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            limit: args
                .get("limit")
                .and_then(Value::as_u64)
                .unwrap_or(30)
                .clamp(1, 100) as usize,
        };
        match list_dossiers(db.conn(), &filter) {
            Ok(items) => McpEnvelope::ok(json!({ "dossiers": items, "count": items.len() })),
            Err(err) => McpEnvelope::err(err.code(), err.to_string()),
        }
    }

    fn tool_get_dossier_packet(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        if let Some(did) = args
            .get("dossierId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return match build_dossier_packet_json(db.conn(), did, now_ms) {
                Ok(Some(pkt_str)) => {
                    let pkt: Value = serde_json::from_str(&pkt_str).unwrap_or(Value::Null);
                    McpEnvelope::ok(pkt)
                }
                Ok(None) => McpEnvelope::err("NOT_FOUND", format!("Dossier not found: {did}")),
                Err(err) => McpEnvelope::err(err.code(), err.to_string()),
            };
        }
        if let Some(tid) = args
            .get("topicId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return self.tool_get_topic_provenance(&json!({ "topicId": tid }), now_ms);
        }
        McpEnvelope::err("INVALID_ARGUMENT", "dossierId or topicId is required")
    }

    fn tool_build_creator_brief(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let platform = args
            .get("platform")
            .and_then(Value::as_str)
            .unwrap_or("research");
        let format = args
            .get("format")
            .and_then(Value::as_str)
            .unwrap_or("markdown");
        let did = args
            .get("dossierId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let tid = args
            .get("topicId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let today = OffsetDateTime::from_unix_timestamp(now_ms.div_euclid(1000))
            .map(|dt| format!("{:04}-{:02}-{:02}", dt.year(), u8::from(dt.month()), dt.day()))
            .unwrap_or_else(|_| "2026-12-20".to_string());

        let (title, angle, sources_cit) = if let Some(dossier_id) = did {
            let Some(dossier) = get_dossier(db.conn(), dossier_id).ok().flatten() else {
                return McpEnvelope::err("NOT_FOUND", format!("Dossier not found: {dossier_id}"));
            };
            let pkt: Value = build_dossier_packet_json(db.conn(), dossier_id, now_ms)
                .ok()
                .flatten()
                .and_then(|s| serde_json::from_str(&s).ok())
                .unwrap_or(Value::Null);
            let cits: Vec<CitationSource> = pkt
                .get("primaryTimeline")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .enumerate()
                        .map(|(idx, ev)| CitationSource {
                            id: ev
                                .get("id")
                                .and_then(Value::as_str)
                                .unwrap_or(&format!("ref{}", idx + 1))
                                .to_string(),
                            title: ev
                                .get("title")
                                .and_then(Value::as_str)
                                .unwrap_or("")
                                .to_string(),
                            author: None,
                            publisher: ev
                                .get("sourceLabel")
                                .and_then(Value::as_str)
                                .unwrap_or("GlassNews")
                                .to_string(),
                            url: ev
                                .get("url")
                                .and_then(Value::as_str)
                                .unwrap_or("")
                                .to_string(),
                            published_date: ev
                                .get("publishedAt")
                                .and_then(Value::as_str)
                                .map(ToOwned::to_owned),
                            accessed_date: today.clone(),
                        })
                        .collect()
                })
                .unwrap_or_default();
            (dossier.title, dossier.angle_note, cits)
        } else if let Some(topic_id) = tid {
            let Some(topic) = get_topic(db.conn(), topic_id).ok().flatten() else {
                return McpEnvelope::err("NOT_FOUND", format!("Topic not found: {topic_id}"));
            };
            let src_ids = list_topic_source_ids(db.conn(), topic_id).unwrap_or_default();
            let cits: Vec<CitationSource> = src_ids
                .iter()
                .filter_map(|sid| get_source(db.conn(), sid).ok().flatten())
                .map(|s| CitationSource {
                    id: s.id,
                    title: s.title,
                    author: None,
                    publisher: s.source_label.unwrap_or(s.platform),
                    url: s.url,
                    published_date: s.published_at_ms.map(|m| m.to_string()),
                    accessed_date: today.clone(),
                })
                .collect();
            (topic.headline, topic.neutral_summary, cits)
        } else {
            return McpEnvelope::err("INVALID_ARGUMENT", "dossierId or topicId is required");
        };

        let points: Vec<String> = sources_cit
            .iter()
            .map(|s| format!("{} — {}", s.publisher, s.title))
            .collect();
        let content = match format {
            "wechat-html" => {
                let md = format!("# {title}\n\n{angle}\n");
                markdown_to_wechat_html(&title, &md)
            }
            "csl-json" => export_citations(&sources_cit, CitationFormat::CslJson),
            "bibtex" => export_citations(&sources_cit, CitationFormat::Bibtex),
            "ris" => export_citations(&sources_cit, CitationFormat::Ris),
            "gbt7714" => export_citations(&sources_cit, CitationFormat::Gbt7714),
            "apa7" => export_citations(&sources_cit, CitationFormat::Apa7),
            _ => match platform {
                "bilibili" => build_bilibili_storyboard(&title, &angle, &points),
                "xiaohongshu" => build_xiaohongshu_copy(&title, &points, &[]),
                _ => {
                    let mut md = format!("# {title}\n\n{angle}\n\n## 参考出处\n");
                    for (i, s) in sources_cit.iter().enumerate() {
                        md.push_str(&format!("[{}] {} — {}\n", i + 1, s.publisher, s.title));
                    }
                    md
                }
            },
        };
        McpEnvelope::ok(json!({ "platform": platform, "format": format, "content": content }))
    }

    fn tool_ask_local_library(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let Some(query) = args
            .get("query")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "query is required");
        };
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let input = LibraryQaInput {
            query: query.to_string(),
            scope_kind: args
                .get("scopeKind")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            scope_entity_id: args
                .get("scopeEntityId")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            scope_url: args
                .get("scopeUrl")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            selection_text: args
                .get("selectionText")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
        };
        let res = ask_local_library(db.conn(), &input, now_ms);
        McpEnvelope::ok(serde_json::to_value(res).unwrap_or(Value::Null))
    }

    fn tool_get_topic_coverage(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let Some(topic_id) = args
            .get("topicId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "topicId is required");
        };
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        match get_topic_coverage(db.conn(), topic_id, now_ms) {
            Some(cov) => McpEnvelope::ok(serde_json::to_value(cov).unwrap_or(Value::Null)),
            None => McpEnvelope::err("NOT_FOUND", format!("Topic not found: {topic_id}")),
        }
    }

    fn tool_list_web_watches(&self, args: &Value) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let enabled_only = args
            .get("enabledOnly")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let limit = args
            .get("limit")
            .and_then(Value::as_u64)
            .unwrap_or(50)
            .clamp(1, 100) as usize;
        match list_web_watches(db.conn(), enabled_only, limit) {
            Ok(items) => McpEnvelope::ok(json!({ "webWatches": items, "count": items.len() })),
            Err(err) => McpEnvelope::err(err.code(), err.to_string()),
        }
    }

    fn tool_list_search_watches(&self, args: &Value) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let provider = args.get("provider").and_then(Value::as_str);
        let enabled_only = args
            .get("enabledOnly")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let limit = args
            .get("limit")
            .and_then(Value::as_u64)
            .unwrap_or(50)
            .clamp(1, 100) as usize;
        match list_search_watches(db.conn(), provider, enabled_only, limit) {
            Ok(items) => McpEnvelope::ok(json!({ "searchWatches": items, "count": items.len() })),
            Err(err) => McpEnvelope::err(err.code(), err.to_string()),
        }
    }

    fn tool_list_feed_sync_accounts(&self, args: &Value) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let enabled_only = args
            .get("enabledOnly")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let limit = args
            .get("limit")
            .and_then(Value::as_u64)
            .unwrap_or(50)
            .clamp(1, 100) as usize;
        match list_feed_sync_accounts(db.conn(), enabled_only, limit) {
            Ok(items) => McpEnvelope::ok(json!({ "accounts": items, "count": items.len() })),
            Err(err) => McpEnvelope::err(err.code(), err.to_string()),
        }
    }

    fn tool_get_reading_stats(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let days = args.get("days").and_then(Value::as_i64).unwrap_or(7);
        match compute_reading_stats(db.conn(), days, now_ms) {
            Ok(stats) => McpEnvelope::ok(serde_json::to_value(stats).unwrap_or(Value::Null)),
            Err(err) => McpEnvelope::err(err.code(), err.to_string()),
        }
    }

    fn tool_generate_weekly_review(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let week_key = args.get("weekKey").and_then(Value::as_str);
        let max_topics = args
            .get("maxTopics")
            .and_then(Value::as_u64)
            .unwrap_or(10)
            .clamp(3, 20) as usize;
        match build_weekly_review(db.conn(), week_key, max_topics, now_ms, false) {
            Ok(doc) => McpEnvelope::ok(serde_json::to_value(doc).unwrap_or(Value::Null)),
            Err(err) => McpEnvelope::err("WEEKLY_REVIEW_ERROR", err),
        }
    }

    fn tool_get_article_comments(&self, args: &Value) -> McpEnvelope {
        let Some(url) = args
            .get("url")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "url is required");
        };
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let cache_key = format!("article:{}", hash_article_url(url));
        if let Ok(Some(cached)) = get_comment_cache(db.conn(), &cache_key, Self::now_ms()) {
            let val: Value = serde_json::from_str(&cached.payload_json).unwrap_or(Value::Null);
            return McpEnvelope::ok(val);
        }
        McpEnvelope::ok(json!({
            "ok": true,
            "scope": "article",
            "url": url,
            "fromCache": true,
            "cacheMiss": true,
            "comments": [],
            "disclaimer": "外部评论均来自第三方原站公开接口；当前仅读取本地评论缓存（未命中缓存，未发起联网抓取）。"
        }))
    }

    fn tool_get_topic_discussions(&self, args: &Value) -> McpEnvelope {
        let Some(topic_id) = args
            .get("topicId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "topicId is required");
        };
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let cache_key = format!("topic:{topic_id}");
        if let Ok(Some(cached)) = get_comment_cache(db.conn(), &cache_key, Self::now_ms()) {
            let val: Value = serde_json::from_str(&cached.payload_json).unwrap_or(Value::Null);
            return McpEnvelope::ok(val);
        }
        McpEnvelope::ok(json!({
            "ok": true,
            "scope": "topic",
            "topicId": topic_id,
            "fromCache": true,
            "cacheMiss": true,
            "comments": [],
            "disclaimer": "外部评论均来自第三方原站公开接口；当前仅读取本地评论缓存（未命中缓存，未发起联网抓取）。"
        }))
    }

    fn tool_browse_source_directory(&self, args: &Value) -> McpEnvelope {
        let query = args
            .get("query")
            .and_then(Value::as_str)
            .map(|s| s.trim().to_ascii_lowercase());
        let tier = args.get("tier").and_then(Value::as_str).unwrap_or("all");
        let category = args.get("category").and_then(Value::as_str).unwrap_or("all");
        let language = args.get("language").and_then(Value::as_str).unwrap_or("all");
        let pack_id = args
            .get("packId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let limit = args
            .get("limit")
            .and_then(Value::as_u64)
            .unwrap_or(100)
            .clamp(1, 200) as usize;

        let items: Vec<Value> = SOURCE_DIRECTORY
            .iter()
            .filter(|e| tier == "all" || e.network_tier == tier)
            .filter(|e| category == "all" || e.category.as_str() == category)
            .filter(|e| language == "all" || e.language == language)
            .filter(|e| pack_id.is_none_or(|p| e.pack_id == Some(p)))
            .filter(|e| {
                query.as_deref().is_none_or(|q| {
                    e.label.to_ascii_lowercase().contains(q)
                        || e.id.to_ascii_lowercase().contains(q)
                        || e.url.to_ascii_lowercase().contains(q)
                        || e.category.as_str().contains(q)
                })
            })
            .take(limit)
            .map(|e| {
                json!({
                    "id": e.id,
                    "title": e.label,
                    "description": e.description,
                    "url": e.url,
                    "networkTier": e.network_tier,
                    "category": e.category.as_str(),
                    "language": e.language,
                    "packId": e.pack_id
                })
            })
            .collect();
        McpEnvelope::ok(
            json!({ "totalCatalog": SOURCE_DIRECTORY.len(), "count": items.len(), "items": items }),
        )
    }

    fn tool_get_entity_profile(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let Some(entity) = args
            .get("entity")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "entity is required");
        };
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let days = args.get("days").and_then(Value::as_u64).unwrap_or(30) as u32;
        match build_entity_profile(&db, entity, days, now_ms) {
            Ok(prof) => McpEnvelope::ok(serde_json::to_value(prof).unwrap_or(Value::Null)),
            Err(err) => McpEnvelope::err("DB_ERROR", err.to_string()),
        }
    }

    fn tool_list_reading_history(&self, args: &Value) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let query = args.get("query").and_then(Value::as_str);
        let limit = args
            .get("limit")
            .and_then(Value::as_u64)
            .unwrap_or(30)
            .clamp(1, 200) as usize;
        let offset = args.get("offset").and_then(Value::as_u64).unwrap_or(0) as usize;
        match list_reading_history_filtered(db.conn(), query, limit, offset) {
            Ok((items, total)) => {
                let rows: Vec<Value> = items
                    .into_iter()
                    .map(|h| {
                        json!({
                            "url": h.url,
                            "title": h.title,
                            "platform": h.platform,
                            "sourceLabel": h.source_label,
                            "progressRatio": h.progress_ratio,
                            "visitCount": h.visit_count,
                            "lastReadAtMs": h.last_read_at_ms
                        })
                    })
                    .collect();
                McpEnvelope::ok(json!({ "items": rows, "total": total }))
            }
            Err(err) => McpEnvelope::err(err.code(), err.to_string()),
        }
    }

    fn tool_list_saved_searches(&self) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        match list_saved_searches(db.conn()) {
            Ok(items) => {
                let rows: Vec<Value> = items
                    .into_iter()
                    .map(|s| {
                        json!({
                            "id": s.id,
                            "name": s.name,
                            "query": s.query,
                            "scope": s.scope,
                            "pinned": s.pinned,
                            "updatedAtMs": s.updated_at_ms
                        })
                    })
                    .collect();
                McpEnvelope::ok(json!({ "savedSearches": rows, "count": rows.len() }))
            }
            Err(err) => McpEnvelope::err(err.code(), err.to_string()),
        }
    }

    fn tool_get_diagnostic_summary(&self, now_ms: i64) -> McpEnvelope {
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        match run_db_diagnostics(db.conn(), now_ms) {
            Ok(diag) => McpEnvelope::ok(serde_json::to_value(diag).unwrap_or(Value::Null)),
            Err(err) => McpEnvelope::err(err.code(), err.to_string()),
        }
    }

    // ---------- Write & Push tools (already gate-checked) ----------

    fn tool_set_read_state(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let keys: Vec<String> = args
            .get("keys")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|v| v.as_str().map(ToOwned::to_owned))
                    .collect()
            })
            .unwrap_or_default();
        let Some(read) = args.get("read").and_then(Value::as_bool) else {
            return McpEnvelope::err("INVALID_ARGUMENT", "read boolean is required");
        };
        if keys.is_empty() {
            return McpEnvelope::err("INVALID_ARGUMENT", "keys must be non-empty");
        }
        let db = match self.open_rw() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let mut affected = 0_usize;
        for key in &keys {
            if read {
                if mark_read(db.conn(), key, "article", now_ms).is_ok() {
                    affected += 1;
                }
            } else if unmark_read(db.conn(), key).unwrap_or(false) {
                affected += 1;
            }
        }
        McpEnvelope::ok(json!({ "read": read, "affected": affected }))
    }

    fn tool_toggle_bookmark(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let Some(url) = args
            .get("url")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "url is required");
        };
        if parse_public_url_syntax(url).is_err() {
            return McpEnvelope::err("INVALID_ARGUMENT", "url must be public http/https");
        }
        let db = match self.open_rw() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let mut ws: Value = load_workspace_state(db.conn())
            .ok()
            .flatten()
            .and_then(|(s, _)| serde_json::from_str(&s).ok())
            .unwrap_or_else(|| json!({ "bookmarks": [] }));
        let arr = ws
            .as_object_mut()
            .map(|o| o.entry("bookmarks").or_insert_with(|| json!([])));
        let mut bookmarked = false;
        if let Some(Value::Array(list)) = arr {
            if let Some(pos) = list
                .iter()
                .position(|b| b.get("url").and_then(Value::as_str) == Some(url))
            {
                list.remove(pos);
                bookmarked = false;
            } else {
                list.push(json!({
                    "url": url,
                    "title": args.get("title").and_then(Value::as_str).unwrap_or(url),
                    "note": args.get("note").and_then(Value::as_str).unwrap_or(""),
                    "savedAtMs": now_ms
                }));
                bookmarked = true;
            }
        }
        let serialized = serde_json::to_string(&ws).unwrap_or_else(|_| "{}".to_string());
        if let Err(err) = save_workspace_state(db.conn(), &serialized, now_ms) {
            return McpEnvelope::err(err.code(), err.to_string());
        }
        McpEnvelope::ok(json!({ "url": url, "bookmarked": bookmarked }))
    }

    fn tool_manage_rss_feed(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let action = args.get("action").and_then(Value::as_str).unwrap_or_default();
        let Some(url) = args
            .get("url")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "url is required");
        };
        if parse_public_url_syntax(url).is_err() {
            return McpEnvelope::err("INVALID_ARGUMENT", "RSS url must be public http/https");
        }
        let db = match self.open_rw() {
            Ok(d) => d,
            Err(e) => return e,
        };
        match action {
            "add" => {
                let label = args.get("label").and_then(Value::as_str).unwrap_or(url);
                match upsert_feed(db.conn(), url, label, None, "global", "hot", true, now_ms) {
                    Ok(row) => McpEnvelope::ok(serde_json::to_value(row).unwrap_or(Value::Null)),
                    Err(err) => McpEnvelope::err(err.code(), err.to_string()),
                }
            }
            "remove" => match delete_feed_by_url(db.conn(), url) {
                Ok(removed) => McpEnvelope::ok(json!({ "removed": removed })),
                Err(err) => McpEnvelope::err(err.code(), err.to_string()),
            },
            "enable" | "disable" => {
                match set_feed_enabled(db.conn(), url, action == "enable", now_ms) {
                    Ok(updated) => {
                        McpEnvelope::ok(json!({ "updated": updated, "enabled": action == "enable" }))
                    }
                    Err(err) => McpEnvelope::err(err.code(), err.to_string()),
                }
            }
            _ => McpEnvelope::err(
                "INVALID_ARGUMENT",
                "action must be add|remove|enable|disable",
            ),
        }
    }

    fn tool_update_keyword_filters(&self, args: &Value) -> McpEnvelope {
        let mut settings = self.read_settings_json();
        if let Some(obj) = settings.as_object_mut() {
            let sources = obj.entry("sources").or_insert_with(|| json!({}));
            if let Some(sobj) = sources.as_object_mut() {
                if let Some(muted) = args.get("mutedKeywords").and_then(Value::as_array) {
                    sobj.insert("mutedKeywords".to_string(), Value::Array(muted.clone()));
                }
                if let Some(boost) = args.get("boostKeywords").and_then(Value::as_array) {
                    sobj.insert("boostKeywords".to_string(), Value::Array(boost.clone()));
                }
            }
        }
        if let Ok(text) = serde_json::to_string_pretty(&settings) {
            let _ = std::fs::write(self.settings_path(), text);
        }
        McpEnvelope::ok(json!({ "updated": true }))
    }

    fn tool_save_dossier(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let db = match self.open_rw() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let dossier = if let Some(did) = args
            .get("dossierId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let patch = UpdateDossierParams {
                title: args.get("title").and_then(Value::as_str).map(ToOwned::to_owned),
                angle_note: args
                    .get("angleNote")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                target_platform: args
                    .get("targetPlatform")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                status: args.get("status").and_then(Value::as_str).map(ToOwned::to_owned),
                tags: args.get("tags").and_then(Value::as_array).map(|a| {
                    a.iter()
                        .filter_map(|v| v.as_str().map(ToOwned::to_owned))
                        .collect()
                }),
                draft_markdown: args
                    .get("draftMarkdown")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                now_ms,
            };
            match update_dossier(db.conn(), did, &patch) {
                Ok(Some(d)) => d,
                Ok(None) => return McpEnvelope::err("NOT_FOUND", format!("Dossier not found: {did}")),
                Err(err) => return McpEnvelope::err(err.code(), err.to_string()),
            }
        } else {
            let Some(title) = args
                .get("title")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                return McpEnvelope::err("INVALID_ARGUMENT", "title is required when creating dossier");
            };
            let input = CreateDossierParams {
                title: title.to_string(),
                angle_note: args
                    .get("angleNote")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                target_platform: args
                    .get("targetPlatform")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                status: args.get("status").and_then(Value::as_str).map(ToOwned::to_owned),
                tags: args
                    .get("tags")
                    .and_then(Value::as_array)
                    .map(|a| {
                        a.iter()
                            .filter_map(|v| v.as_str().map(ToOwned::to_owned))
                            .collect()
                    })
                    .unwrap_or_default(),
                draft_markdown: args
                    .get("draftMarkdown")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                now_ms,
            };
            match create_dossier(db.conn(), &input) {
                Ok(d) => d,
                Err(err) => return McpEnvelope::err(err.code(), err.to_string()),
            }
        };

        if let Some(topic_ids) = args.get("addTopicIds").and_then(Value::as_array) {
            for tid in topic_ids.iter().filter_map(Value::as_str) {
                if let Ok(Some(t)) = get_topic(db.conn(), tid) {
                    let _ = add_dossier_item(
                        db.conn(),
                        &dossier.id,
                        &AddDossierItemParams {
                            item_kind: "topic".to_string(),
                            entity_id: t.id,
                            title: t.headline,
                            url: None,
                            excerpt: Some(t.neutral_summary),
                            user_note: None,
                            now_ms,
                        },
                    );
                }
            }
        }
        McpEnvelope::ok(serde_json::to_value(dossier).unwrap_or(Value::Null))
    }

    fn tool_export_dossier_to_vault(&self, args: &Value) -> McpEnvelope {
        let Some(dossier_id) = args
            .get("dossierId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "dossierId is required");
        };
        let settings = self.read_settings_json();
        let vault_dir = settings
            .pointer("/vault/directory")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or_default();
        if vault_dir.is_empty() {
            return McpEnvelope::err("INVALID_ARGUMENT", "未在桌面端绑定本地 Vault 笔记库目录");
        }
        let db = match self.open_ro() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let Some(dossier) = get_dossier(db.conn(), dossier_id).ok().flatten() else {
            return McpEnvelope::err("NOT_FOUND", format!("Dossier not found: {dossier_id}"));
        };
        let cfg = VaultExportConfig {
            directory: vault_dir.to_string(),
            ..VaultExportConfig::default()
        };
        let res = export_markdown_to_vault(
            &VaultExportRequest {
                kind: "dossier".to_string(),
                glassnews_id: dossier.id,
                title: dossier.title,
                markdown: dossier.draft_markdown,
                suggested_filename: None,
            },
            &cfg,
        );
        if res.ok {
            let basename = res
                .file_path
                .as_deref()
                .and_then(|p| Path::new(p).file_name())
                .and_then(|n| n.to_str())
                .unwrap_or("dossier.md");
            McpEnvelope::ok(json!({ "ok": true, "fileName": basename }))
        } else {
            McpEnvelope::err(
                "EXPORT_FAILED",
                res.error.unwrap_or_else(|| "export failed".to_string()),
            )
        }
    }

    fn tool_save_search_watch(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        if let Some(obj) = args.as_object() {
            for k in obj.keys() {
                let lower = k.to_ascii_lowercase();
                if lower.contains("key") || lower.contains("token") || lower.contains("secret") {
                    return McpEnvelope::err(
                        "INVALID_ARGUMENT",
                        "save_search_watch 严禁传入 API Key / Token / Secret",
                    );
                }
            }
        }
        let Some(name) = args
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "name is required");
        };
        let Some(query) = args
            .get("query")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "query is required");
        };
        let provider = args
            .get("provider")
            .and_then(Value::as_str)
            .unwrap_or("bing-news-rss");
        let tpl = args
            .get("customTemplateUrl")
            .and_then(Value::as_str)
            .unwrap_or("");
        if provider == "custom-rss-template" || !tpl.trim().is_empty() {
            if let Err(err) = validate_custom_search_template(tpl) {
                return McpEnvelope::err("INVALID_ARGUMENT", err);
            }
        }
        let db = match self.open_rw() {
            Ok(d) => d,
            Err(e) => return e,
        };
        let input = UpsertSearchWatchInput {
            id: args
                .get("feedId")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            name: name.to_string(),
            query: query.to_string(),
            exclude_terms: args
                .get("excludeTerms")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(|v| v.as_str().map(ToOwned::to_owned))
                        .collect()
                })
                .unwrap_or_default(),
            provider: Some(provider.to_string()),
            custom_template_url: tpl.to_string(),
            language: args
                .get("language")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            freshness_days: args.get("freshnessDays").and_then(Value::as_i64),
            category: args
                .get("category")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            region: args
                .get("region")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            enabled: args.get("enabled").and_then(Value::as_bool).unwrap_or(true),
            daily_quota_limit: args.get("dailyQuotaLimit").and_then(Value::as_i64),
        };
        match upsert_search_watch(db.conn(), &input, now_ms) {
            Ok(row) => McpEnvelope::ok(serde_json::to_value(row).unwrap_or(Value::Null)),
            Err(err) => McpEnvelope::err(err.code(), err.to_string()),
        }
    }

    fn tool_export_briefing_html(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let settings = self.read_settings_json();
        let vault_dir = settings
            .pointer("/vault/directory")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or_default();
        if vault_dir.is_empty() {
            return McpEnvelope::err("INVALID_ARGUMENT", "未在桌面端绑定本地 Vault 目录");
        }
        let kind_str = args.get("kind").and_then(Value::as_str).unwrap_or("daily");
        let kind = match kind_str {
            "weekly" => BroadsheetExportKind::Weekly,
            "article" => BroadsheetExportKind::Article,
            _ => BroadsheetExportKind::Daily,
        };
        let req = BroadsheetHtmlRequest {
            kind,
            title: format!("GlassNews {kind_str} briefing"),
            subtitle: format!("Exported at {now_ms}"),
            paper_theme: args
                .get("paperTheme")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            language: Some(
                args.get("language")
                    .and_then(Value::as_str)
                    .unwrap_or("zh-CN")
                    .to_string(),
            ),
            include_deep_link: false,
            deep_link: None,
            entries: Vec::new(),
            article: None,
        };
        let rendered = render_broadsheet_html(&req);
        let html = rendered.html.unwrap_or_default();
        let dir = Path::new(vault_dir).join("Briefings");
        if std::fs::create_dir_all(&dir).is_err() {
            return McpEnvelope::err("EXPORT_FAILED", "cannot create Briefings directory");
        }
        let raw_name = args
            .get("filename")
            .and_then(Value::as_str)
            .unwrap_or("glassnews-briefing.html");
        let safe_name: String = raw_name
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
            .take(80)
            .collect();
        let file_name = if safe_name.ends_with(".html") {
            safe_name
        } else {
            format!("{safe_name}.html")
        };
        if std::fs::write(dir.join(&file_name), html.as_bytes()).is_err() {
            return McpEnvelope::err("EXPORT_FAILED", "failed to write briefing HTML");
        }
        McpEnvelope::ok(json!({ "ok": true, "fileName": file_name, "bytes": html.len() }))
    }

    fn tool_trigger_local_sync(&self) -> McpEnvelope {
        let settings = self.read_settings_json();
        let enabled = settings
            .pointer("/sync/enabled")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        if !enabled {
            return McpEnvelope::ok(json!({ "ok": false, "skippedReason": "disabled" }));
        }
        McpEnvelope::ok(json!({ "ok": true, "triggered": true }))
    }

    fn tool_curate_topic_cluster(&self, args: &Value, now_ms: i64) -> McpEnvelope {
        let action = args.get("action").and_then(Value::as_str).unwrap_or_default();
        let mut db = match self.open_rw() {
            Ok(d) => d,
            Err(e) => return e,
        };
        match action {
            "merge" => {
                let Some(src) = args.get("sourceTopicId").and_then(Value::as_str) else {
                    return McpEnvelope::err("INVALID_ARGUMENT", "sourceTopicId required");
                };
                let Some(dst) = args.get("targetTopicId").and_then(Value::as_str) else {
                    return McpEnvelope::err("INVALID_ARGUMENT", "targetTopicId required");
                };
                let reason = args.get("reason").and_then(Value::as_str).unwrap_or("");
                let res = merge_topics(&mut db, src, dst, reason, now_ms);
                if res.ok {
                    McpEnvelope::ok(serde_json::to_value(res).unwrap_or(Value::Null))
                } else {
                    McpEnvelope::err(
                        "CURATION_ERROR",
                        res.error.unwrap_or_else(|| "merge failed".to_string()),
                    )
                }
            }
            "split" => {
                let Some(tid) = args.get("topicId").and_then(Value::as_str) else {
                    return McpEnvelope::err("INVALID_ARGUMENT", "topicId required");
                };
                let Some(sid) = args.get("sourceId").and_then(Value::as_str) else {
                    return McpEnvelope::err("INVALID_ARGUMENT", "sourceId required");
                };
                let hl = args.get("newHeadline").and_then(Value::as_str);
                let res = split_topic_source(&mut db, tid, sid, hl, now_ms);
                if res.ok {
                    McpEnvelope::ok(serde_json::to_value(res).unwrap_or(Value::Null))
                } else {
                    McpEnvelope::err(
                        "CURATION_ERROR",
                        res.error.unwrap_or_else(|| "split failed".to_string()),
                    )
                }
            }
            "revert" => {
                let Some(oid) = args.get("overrideId").and_then(Value::as_str) else {
                    return McpEnvelope::err("INVALID_ARGUMENT", "overrideId required");
                };
                let res = revert_topic_curation(&mut db, oid, now_ms);
                if res.ok {
                    McpEnvelope::ok(serde_json::to_value(res).unwrap_or(Value::Null))
                } else {
                    McpEnvelope::err(
                        "CURATION_ERROR",
                        res.error.unwrap_or_else(|| "revert failed".to_string()),
                    )
                }
            }
            _ => McpEnvelope::err("INVALID_ARGUMENT", "action must be merge|split|revert"),
        }
    }

    fn tool_send_webhook_digest(&self, args: &Value) -> McpEnvelope {
        if let Some(obj) = args.as_object() {
            for k in obj.keys() {
                let lower = k.to_ascii_lowercase();
                if lower.contains("url") || lower.contains("token") || lower.contains("secret") {
                    return McpEnvelope::err(
                        "INVALID_ARGUMENT",
                        "send_webhook_digest 禁止传入 URL / Token / Secret",
                    );
                }
            }
        }
        let Some(channel_id) = args
            .get("channelId")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return McpEnvelope::err("INVALID_ARGUMENT", "channelId is required");
        };
        let settings = self.read_settings_json();
        let channels = settings
            .pointer("/automation/webhooks")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let Some(ch) = channels
            .iter()
            .find(|c| c.get("id").and_then(Value::as_str) == Some(channel_id))
        else {
            return McpEnvelope::err("CHANNEL_NOT_FOUND", format!("Channel not found: {channel_id}"));
        };
        if ch.get("enabled").and_then(Value::as_bool) != Some(true) {
            return McpEnvelope::err("CHANNEL_DISABLED", format!("Channel disabled: {channel_id}"));
        }
        McpEnvelope::err(
            "CHANNEL_NOT_CONFIGURED",
            "渠道凭据需在桌面端推送设置中完成 Windows DPAPI 绑定",
        )
    }
}
