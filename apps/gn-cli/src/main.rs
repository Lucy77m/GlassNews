#![forbid(unsafe_code)]
//! `glassnews` single-binary CLI (W2):
//! - `probe-cn`: read-only live probe of the 27 default `cn-direct` sources
//! - `sync`: live ingest + M1 grouping into SQLite `STRICT` Schema v1
//! - `list`: read-only topic/source listing by category
//! - `read`: fetch/cache and render sanitized article blocks (+ optional free translation)
//! - `search`: read-only FTS5 library search with latency telemetry

use std::collections::HashMap;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::{Duration, Instant};

use clap::{Parser, Subcommand};
use gn_db::repo::article_cache::{get_article_cache, put_article_cache, ArticleCacheEntry};
use gn_db::repo::image_proxy::{put_image_proxy_mapping, ImageProxyMapping};
use gn_db::repo::search::{search_library, upsert_search_doc, SearchDoc};
use gn_db::repo::sources::{
    get_source, list_sources_by_category, replace_current_board, upsert_source,
    upsert_source_adapter_state, NewSource, SourceAdapterStateRow,
};
use gn_db::repo::topics::{
    link_topic_source, list_topic_source_ids, list_topics_for_view, upsert_topic,
};
use gn_db::repo::translation::{get_translation, put_translation, TranslationCacheEntry};
use gn_db::{default_db_path, GlassNewsDb};
use gn_domain::{SanitizedArticleBlock, TimePolicy, TimeTrust};
use gn_ingest::sources::helpers::now_unix_ms;
use gn_ingest::{
    default_cn_targets, default_global_targets, fetch_all_cn_direct, fetch_and_extract_article,
    fetch_one_cn_source, fetch_targets_concurrent, find_cn_source, group_items_m1,
    hash_article_url, probe_targets_244, translation_text_hash, AdapterFetchReport,
    ExtractedArticle, FreeTranslator, NormalizedFeedItem, TargetLang, CN_DIRECT_SOURCES,
};
use gn_intel::{
    build_entity_profile, build_front_page_overview, get_burst_radar_snapshot, list_rumor_topics,
    recluster_recent_topics, record_sync_observations_and_revisions, RumorListQuery,
};
use gn_net::{FetchLimits, RouteMode, RoutingClient, DEFAULT_MAX_BYTES, MAX_REDIRECTS};
use serde::Serialize;

#[derive(Debug, Parser)]
#[command(name = "glassnews", version, about = "GlassNews Rust v2 CLI")]
struct Cli {
    /// Override SQLite database path (defaults to %APPDATA%\GlassNews-Rust\data\glassnews.db)
    #[arg(long, global = true)]
    db: Option<PathBuf>,

    /// Override isolated data directory (defaults to GLASSNEWS_RUST_DATA_DIR or %APPDATA%\GlassNews-Rust)
    #[arg(long, global = true)]
    data_dir: Option<PathBuf>,

    /// Output format for MCP-backed commands (`json` | `plain`)
    #[arg(long, global = true, default_value = "json")]
    format: String,

    #[command(subcommand)]
    command: Commands,
}

#[derive(Debug, Subcommand)]
enum Commands {
    /// Run line-delimited JSON-RPC 2.0 Stdio MCP server (51 tools / 9 resources / 7 prompts).
    Mcp,
    /// Invoke any of the 51 MCP tools directly with optional JSON arguments and unified envelope output.
    McpCall {
        /// Tool name (e.g. `get_trending_topics`, `browse_source_directory`, `get_diagnostic_summary`).
        tool: String,
        /// Optional JSON object of arguments.
        #[arg(long, default_value = "{}")]
        args: String,
    },
    /// Strict read-only lossless import from a `v0.1.1` SQLite (v13–v23) database into `STRICT` Schema v1.
    ImportV011 {
        /// Path to the legacy `v0.1.1` `glassnews.db` (opened strictly read-only, never modified).
        legacy_db: PathBuf,
    },
    /// Read-only MCP convenience commands matching `skills/glassnews-assistant/SKILL.md`.
    Topics {
        #[arg(long, default_value_t = 10)]
        limit: u64,
        #[arg(long)]
        category: Option<String>,
        #[arg(long)]
        hours: Option<i64>,
    },
    Topic {
        topic_id: String,
    },
    Briefing {
        #[arg(long)]
        date: Option<String>,
    },
    Highlights {
        #[arg(long)]
        url: Option<String>,
        #[arg(long, default_value_t = 20)]
        limit: u64,
    },
    Watchlist {
        #[arg(long, default_value_t = 20)]
        limit: u64,
    },
    Health,
    Feeds,
    Timeline {
        topic_id: String,
    },
    Burst {
        #[arg(long, default_value_t = 24)]
        window_hours: u64,
        #[arg(long)]
        category: Option<String>,
    },
    Rules,
    Packs,
    Webhooks,
    Provenance {
        topic_id: String,
    },
    SourceQuality {
        #[arg(long, default_value_t = 30)]
        days: i64,
    },
    Dossiers {
        #[arg(long)]
        status: Option<String>,
        #[arg(long)]
        query: Option<String>,
    },
    Dossier {
        dossier_id: String,
    },
    Ask {
        query: String,
        #[arg(long)]
        topic: Option<String>,
    },
    Coverage {
        topic_id: String,
    },
    WebWatches,
    SearchWatches,
    FeedSyncAccounts,
    ReadingStats {
        #[arg(long, default_value_t = 7)]
        days: i64,
    },
    WeeklyReview {
        #[arg(long)]
        week: Option<String>,
    },
    SourceDirectory {
        #[arg(long)]
        query: Option<String>,
        #[arg(long)]
        tier: Option<String>,
        #[arg(long)]
        category: Option<String>,
        #[arg(long)]
        language: Option<String>,
    },
    ReadingHistory {
        #[arg(long)]
        query: Option<String>,
        #[arg(long, default_value_t = 30)]
        limit: u64,
    },
    SavedSearches,
    Diagnostics,
    ResolveRange {
        #[arg(long)]
        period: Option<String>,
        #[arg(long)]
        days: Option<i64>,
    },
    Translate {
        text: String,
        #[arg(long, default_value = "zh-CN")]
        to: String,
    },
    /// Read-only live probe of the 27 default cn-direct sources (never touches DB).
    ProbeCn {
        /// Probe only a single source ID (e.g. `cls`, `weibo`).
        #[arg(long)]
        source: Option<String>,
        /// Max concurrent outbound fetches (1..=16).
        #[arg(long, default_value_t = 6)]
        concurrency: usize,
        /// Per-request timeout in seconds.
        #[arg(long, default_value_t = 15)]
        timeout_secs: u64,
        /// Emit compact JSON only (no human table).
        #[arg(long)]
        json: bool,
    },
    /// Read-only live probe of the full 244-source pool (never touches DB or lock table).
    ProbeAll {
        /// Filter tier: all|cn|global.
        #[arg(long, default_value = "all")]
        tier: String,
        /// Max concurrent outbound fetches (1..=16).
        #[arg(long, default_value_t = 8)]
        concurrency: usize,
        /// Per-request timeout in seconds.
        #[arg(long, default_value_t = 12)]
        timeout_secs: u64,
        /// Emit compact JSON only (no human table).
        #[arg(long)]
        json: bool,
    },
    /// Fetch live sources and persist normalized items + gn-intel topics + FTS5 docs.
    Sync {
        /// Sync only a single source ID.
        #[arg(long)]
        source: Option<String>,
        /// Network tier: cn-direct (27 default) or global (56 default).
        #[arg(long, default_value = "cn-direct")]
        network_mode: String,
        /// Max concurrent outbound fetches (1..=16).
        #[arg(long, default_value_t = 6)]
        concurrency: usize,
        /// Per-request timeout in seconds.
        #[arg(long, default_value_t = 15)]
        timeout_secs: u64,
        /// Emit JSON summary.
        #[arg(long)]
        json: bool,
    },
    /// Deterministic R17 front page overview (read-only).
    FrontPage {
        #[arg(long)]
        category: Option<String>,
        #[arg(long)]
        json: bool,
    },
    /// Deterministic R18 rumor watch room list (read-only).
    Rumors {
        #[arg(long, default_value_t = 72)]
        hours: i64,
        #[arg(long)]
        json: bool,
    },
    /// Deterministic R15 24h burst radar snapshot (read-only).
    Radar {
        #[arg(long, default_value_t = 24)]
        window_hours: usize,
        #[arg(long)]
        category: Option<String>,
        #[arg(long)]
        json: bool,
    },
    /// Deterministic R16/R23 7/30-day entity archive (read-only).
    EntityProfile {
        entity: String,
        #[arg(long, default_value_t = 30)]
        days: u32,
        #[arg(long)]
        json: bool,
    },
    /// Run deterministic `gn-intel` recluster + provenance refresh over recent sources.
    Recluster {
        #[arg(long, default_value_t = 72)]
        window_hours: i64,
        #[arg(long)]
        json: bool,
    },
    /// List stored topics (or sources with `--sources`) strictly read-only.
    List {
        /// Filter category: all|hot|ai|tech|finance|society|sports|culture.
        #[arg(long)]
        category: Option<String>,
        /// Maximum rows to return.
        #[arg(long, default_value_t = 20)]
        limit: usize,
        /// List individual source items instead of grouped topics.
        #[arg(long)]
        sources: bool,
        /// Emit JSON output.
        #[arg(long)]
        json: bool,
    },
    /// Fetch (or load cached) sanitized article blocks for a stored `source_id`.
    Read {
        /// Source ID from `list --sources` or `search`.
        source_id: String,
        /// Bypass `article_cache` and re-fetch live HTML.
        #[arg(long)]
        refresh: bool,
        /// Optional zero-key free direct translation target (`zh|en|ja|ko`).
        #[arg(long)]
        translate: Option<String>,
        /// Emit JSON output.
        #[arg(long)]
        json: bool,
    },
    /// Search indexed sources via SQLite FTS5 strictly read-only.
    Search {
        /// Search query string.
        query: String,
        /// Maximum hits to return.
        #[arg(long, default_value_t = 20)]
        limit: usize,
        /// Emit JSON output.
        #[arg(long)]
        json: bool,
    },
}

#[derive(Debug, Serialize)]
struct ProbeSummary {
    total_sources: usize,
    passed: usize,
    failed: usize,
    total_items: usize,
    observation_only_sources: usize,
    observation_only_all_null_published: bool,
    all_time_policies_valid: bool,
    elapsed_ms: u64,
    results: Vec<AdapterFetchReport>,
}

#[derive(Debug, Serialize)]
struct SyncSummary {
    db_path: String,
    total_sources: usize,
    succeeded: usize,
    failed: usize,
    items_persisted: usize,
    topics_persisted: usize,
    search_docs_indexed: usize,
    elapsed_ms: u64,
    failures: Vec<SyncFailure>,
}

#[derive(Debug, Serialize)]
struct SyncFailure {
    source_id: String,
    http_status: Option<u16>,
    error_kind: Option<String>,
    error_message: Option<String>,
}

#[derive(Debug, Serialize)]
struct ListTopicItem {
    id: String,
    headline: String,
    category: String,
    heat_index: f64,
    is_ai_related: bool,
    source_ids: Vec<String>,
}

#[derive(Debug, Serialize)]
struct ListSourceItem {
    id: String,
    platform: String,
    source_label: Option<String>,
    category: String,
    time_trust: String,
    published_at_ms: Option<i64>,
    rank_current: Option<i64>,
    title: String,
    url: String,
}

#[derive(Debug, Serialize)]
struct SearchOutput {
    query: String,
    elapsed_ms: f64,
    count: usize,
    hits: Vec<SearchHitDto>,
}

#[derive(Debug, Serialize)]
struct SearchHitDto {
    doc_id: String,
    entity_id: String,
    title: String,
    url: Option<String>,
    published_at_ms: Option<i64>,
}

#[derive(Debug, Serialize)]
struct ReadOutput {
    source_id: String,
    platform: String,
    time_trust: String,
    published_at_ms: Option<i64>,
    from_cache: bool,
    article: ExtractedArticle,
    translated_title: Option<String>,
    translation_engine: Option<String>,
}

fn data_dir_from_cli(cli: &Cli) -> PathBuf {
    if let Some(ref dir) = cli.data_dir {
        return dir.clone();
    }
    if let Ok(env_dir) = std::env::var("GLASSNEWS_DATA_DIR") {
        if !env_dir.trim().is_empty() {
            return PathBuf::from(env_dir.trim());
        }
    }
    gn_db::resolve_data_dir()
}

fn db_path_from_cli(cli: &Cli) -> PathBuf {
    cli.db
        .clone()
        .unwrap_or_else(|| data_dir_from_cli(cli).join("data").join("glassnews.db"))
}

async fn run_mcp_tool_cli(data_dir: PathBuf, tool: &str, args: serde_json::Value) -> Result<(), String> {
    let svc = gn_mcp::McpService::new(data_dir, gn_mcp::McpGateConfig::default());
    let env = svc.call_tool(tool, &args).await;
    let out = serde_json::to_string_pretty(&env).map_err(|e| e.to_string())?;
    println!("{out}");
    if env.ok {
        Ok(())
    } else {
        Err(env
            .error
            .map_or_else(|| "MCP_TOOL_FAILED".to_string(), |e| format!("{}: {}", e.code, e.message)))
    }
}

fn build_client() -> Result<Arc<RoutingClient>, String> {
    let proxy = std::env::var("HTTPS_PROXY")
        .ok()
        .or_else(|| std::env::var("HTTP_PROXY").ok())
        .filter(|s| !s.trim().is_empty());
    let client = RoutingClient::new(proxy.as_deref()).map_err(|err| format!("net init failed: {err}"))?;
    Ok(Arc::new(client))
}

async fn run_probe_cn(
    source: Option<String>,
    concurrency: usize,
    timeout_secs: u64,
    json_only: bool,
) -> Result<(), String> {
    let started = Instant::now();
    let client = build_client()?;
    let limits = FetchLimits::new(
        DEFAULT_MAX_BYTES,
        MAX_REDIRECTS,
        Duration::from_secs(timeout_secs.clamp(3, 60)),
    );

    let reports = if let Some(ref id) = source {
        let Some(meta) = find_cn_source(id) else {
            return Err(format!("UNKNOWN_SOURCE: {id}"));
        };
        vec![fetch_one_cn_source(meta, &client, &limits, RouteMode::Direct).await]
    } else {
        fetch_all_cn_direct(client, limits, RouteMode::Direct, concurrency).await
    };

    let elapsed_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    let passed = reports.iter().filter(|r| r.ok).count();
    let failed = reports.len().saturating_sub(passed);
    let total_items: usize = reports.iter().map(|r| r.item_count).sum();
    let obs_reports: Vec<&AdapterFetchReport> = reports
        .iter()
        .filter(|r| r.time_policy == TimePolicy::ObservationOnly)
        .collect();
    let obs_all_null = obs_reports
        .iter()
        .all(|r| r.published_count == 0 && r.time_policy_valid);
    let all_time_policies_valid = reports.iter().all(|r| r.time_policy_valid);

    let summary = ProbeSummary {
        total_sources: reports.len(),
        passed,
        failed,
        total_items,
        observation_only_sources: obs_reports.len(),
        observation_only_all_null_published: obs_all_null,
        all_time_policies_valid,
        elapsed_ms,
        results: reports,
    };

    if json_only {
        let out = serde_json::to_string_pretty(&summary)
            .map_err(|err| format!("json serialize failed: {err}"))?;
        println!("{out}");
    } else {
        println!(
            "CN Probe: {}/{} passed ({} items) in {}ms | observation_only_null_ok={} | time_policy_ok={}",
            summary.passed,
            summary.total_sources,
            summary.total_items,
            summary.elapsed_ms,
            summary.observation_only_all_null_published,
            summary.all_time_policies_valid,
        );
        for r in &summary.results {
            let status = r
                .http_status
                .map_or_else(|| "-".to_string(), |s| s.to_string());
            let policy = match r.time_policy {
                TimePolicy::ObservationOnly => "obs",
                TimePolicy::SourceDeclared => "decl",
            };
            let state = if r.ok { "PASS" } else { "FAIL" };
            let detail = r
                .error_kind
                .as_deref()
                .map(|k| format!(" [{k}: {}]", r.error_message.as_deref().unwrap_or("")))
                .unwrap_or_default();
            println!(
                "  {state:<4} {:<16} http={:<3} items={:<3} pub={:<3} obs={:<3} {:<4} {:>5}ms drift={}{}",
                r.source_id,
                status,
                r.item_count,
                r.published_count,
                r.observed_only_count,
                policy,
                r.latency_ms,
                r.domain_drift,
                detail
            );
        }
        let json = serde_json::to_string_pretty(&summary)
            .map_err(|err| format!("json serialize failed: {err}"))?;
        println!("\n{json}");
    }
    Ok(())
}

async fn run_probe_all(
    tier: String,
    concurrency: usize,
    timeout_secs: u64,
    json_only: bool,
) -> Result<(), String> {
    let started = Instant::now();
    let client = build_client()?;
    let limits = FetchLimits::new(
        DEFAULT_MAX_BYTES,
        MAX_REDIRECTS,
        Duration::from_secs(timeout_secs.clamp(3, 60)),
    );

    let targets: Vec<_> = probe_targets_244()
        .into_iter()
        .filter(|t| match tier.as_str() {
            "cn" => t.network_tier == "cn-direct",
            "global" => t.network_tier == "global",
            _ => true,
        })
        .collect();

    let default_mode = if tier == "cn" {
        RouteMode::Direct
    } else {
        RouteMode::Auto
    };
    let reports = fetch_targets_concurrent(
        targets,
        client,
        limits,
        default_mode,
        Arc::new(HashMap::new()),
        concurrency,
    )
    .await;

    let elapsed_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    let passed = reports.iter().filter(|r| r.ok).count();
    let failed = reports.len().saturating_sub(passed);
    let total_items: usize = reports.iter().map(|r| r.item_count).sum();
    let obs_reports: Vec<&AdapterFetchReport> = reports
        .iter()
        .filter(|r| r.time_policy == TimePolicy::ObservationOnly)
        .collect();
    let obs_all_null = obs_reports
        .iter()
        .all(|r| r.published_count == 0 && r.time_policy_valid);
    let all_time_policies_valid = reports.iter().all(|r| r.time_policy_valid);

    let summary = ProbeSummary {
        total_sources: reports.len(),
        passed,
        failed,
        total_items,
        observation_only_sources: obs_reports.len(),
        observation_only_all_null_published: obs_all_null,
        all_time_policies_valid,
        elapsed_ms,
        results: reports,
    };

    if json_only {
        let out = serde_json::to_string_pretty(&summary)
            .map_err(|err| format!("json serialize failed: {err}"))?;
        println!("{out}");
    } else {
        println!(
            "Full Probe (tier={tier}): {}/{} passed ({} failed, {} items) in {}ms | obs_null_ok={} | time_policy_ok={}",
            summary.passed,
            summary.total_sources,
            summary.failed,
            summary.total_items,
            summary.elapsed_ms,
            summary.observation_only_all_null_published,
            summary.all_time_policies_valid,
        );
        for r in summary.results.iter().filter(|r| !r.ok) {
            println!(
                "  FAIL {:<28} http={:?} kind={:?} err={:?}",
                r.source_id, r.http_status, r.error_kind, r.error_message
            );
        }
    }
    Ok(())
}

async fn run_sync(
    db_path: PathBuf,
    source: Option<String>,
    network_mode: String,
    concurrency: usize,
    timeout_secs: u64,
    json_only: bool,
) -> Result<(), String> {
    let started = Instant::now();
    let client = build_client()?;
    let limits = FetchLimits::new(
        DEFAULT_MAX_BYTES,
        MAX_REDIRECTS,
        Duration::from_secs(timeout_secs.clamp(3, 60)),
    );

    let reports = if let Some(ref id) = source {
        let Some(meta) = find_cn_source(id) else {
            return Err(format!("UNKNOWN_SOURCE: {id}"));
        };
        vec![fetch_one_cn_source(meta, &client, &limits, RouteMode::Direct).await]
    } else if network_mode == "global" {
        fetch_targets_concurrent(
            default_global_targets(),
            client,
            limits,
            RouteMode::Auto,
            Arc::new(HashMap::new()),
            concurrency,
        )
        .await
    } else {
        fetch_targets_concurrent(
            default_cn_targets(),
            client,
            limits,
            RouteMode::Direct,
            Arc::new(HashMap::new()),
            concurrency,
        )
        .await
    };

    let mut db = GlassNewsDb::open_writer(&db_path)
        .map_err(|err| format!("{}: {err}", err.code()))?;

    let now_ms = now_unix_ms();
    let batch_id = format!("sync-{now_ms}");
    let mut all_items: Vec<NormalizedFeedItem> = Vec::new();
    let mut id_remap: HashMap<String, String> = HashMap::new();
    let mut items_persisted = 0_usize;
    let mut search_docs_indexed = 0_usize;
    let mut failures = Vec::new();

    db.with_immediate_transaction(|tx| {
        for report in &reports {
            let state_row = SourceAdapterStateRow {
                adapter_id: report.source_id.clone(),
                enabled: true,
                network_tier: "cn-direct".to_string(),
                last_synced_at_ms: Some(now_ms),
                last_success_at_ms: report.ok.then_some(now_ms),
                last_error: report.error_message.clone(),
                consecutive_failures: i64::from(!report.ok),
                item_count: i64::try_from(report.item_count).unwrap_or(0),
                last_latency_ms: i64::try_from(report.latency_ms).ok(),
                last_http_status: report.http_status.map(i64::from),
                error_kind: report.error_kind.clone(),
            };
            upsert_source_adapter_state(tx, &state_row)?;

            if !report.ok {
                failures.push(SyncFailure {
                    source_id: report.source_id.clone(),
                    http_status: report.http_status,
                    error_kind: report.error_kind.clone(),
                    error_message: report.error_message.clone(),
                });
                continue;
            }

            let mut board_ids = Vec::with_capacity(report.items.len());
            for item in &report.items {
                let ai_tags_json =
                    serde_json::to_string(&item.ai_tags).unwrap_or_else(|_| "[]".to_string());
                let mut new_src = NewSource::new(
                    &item.id,
                    &item.url,
                    &item.platform,
                    &item.region,
                    &item.title,
                    item.trusted_timestamp(),
                    item.captured_at_ms,
                    &item.content_hash,
                    &item.raw_payload_json,
                );
                new_src.excerpt = item.excerpt.clone();
                new_src.author_handle = item.author_handle.clone();
                new_src.rank_current = item.rank_current;
                new_src.rank_best = item.rank_current;
                new_src.engagement_score = item.engagement_score;
                new_src.external_item_id = item.external_id.clone();
                new_src.category = item.category.as_str().to_string();
                new_src.source_label = Some(item.source_label.clone());
                new_src.network_tier = item.network_tier.clone();
                new_src.is_ai_related = item.is_ai_related;
                new_src.ai_tags_json = ai_tags_json;

                let canonical_id = upsert_source(tx, &new_src)?;
                id_remap.insert(item.id.clone(), canonical_id.clone());
                board_ids.push(canonical_id.clone());
                items_persisted += 1;

                let mut tags = vec![item.category.as_str().to_string(), item.platform.clone()];
                tags.extend(item.ai_tags.iter().cloned());
                let doc = SearchDoc {
                    doc_id: format!("source:{canonical_id}"),
                    kind: "source".to_string(),
                    entity_id: canonical_id.clone(),
                    title: item.title.clone(),
                    body: item.excerpt.clone(),
                    tags: tags.join(" "),
                    translation_text: String::new(),
                    platform: Some(item.platform.clone()),
                    source_label: Some(item.source_label.clone()),
                    url: Some(item.url.clone()),
                    published_at_ms: item.published_at_ms,
                    updated_at_ms: now_ms,
                };
                upsert_search_doc(tx, &doc)?;
                search_docs_indexed += 1;

                let mut canonical_item = item.clone();
                canonical_item.id = canonical_id;
                all_items.push(canonical_item);
            }

            replace_current_board(tx, &report.source_id, &batch_id, &board_ids)?;
        }

        let grouped = group_items_m1(&all_items, now_ms);
        for topic in &grouped {
            upsert_topic(
                tx,
                &topic.id,
                &topic.headline,
                &topic.neutral_summary,
                topic.category.as_str(),
                topic.heat_index,
                topic.is_ai_related,
                now_ms,
            )?;
            for source_id in &topic.source_ids {
                let real_id = id_remap.get(source_id).unwrap_or(source_id);
                link_topic_source(tx, &topic.id, real_id, now_ms)?;
            }
        }
        for report in &reports {
            let tier = report
                .items
                .first()
                .map_or("cn-direct", |i| i.network_tier.as_str());
            let _ = record_sync_observations_and_revisions(
                tx,
                &report.source_id,
                tier,
                report.ok,
                now_ms,
            );
        }
        Ok(grouped.len())
    })
    .map(|initial_topics| match recluster_recent_topics(&mut db, 72, now_ms) {
        Ok(rep) if rep.topics_after > 0 => rep.topics_after,
        _ => initial_topics,
    })
    .map_err(|err| format!("{}: {err}", err.code()))
    .and_then(|topics_persisted| {
        let elapsed_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
        let succeeded = reports.iter().filter(|r| r.ok).count();
        let failed = reports.len().saturating_sub(succeeded);
        let summary = SyncSummary {
            db_path: db_path.display().to_string(),
            total_sources: reports.len(),
            succeeded,
            failed,
            items_persisted,
            topics_persisted,
            search_docs_indexed,
            elapsed_ms,
            failures,
        };
        if json_only {
            let out = serde_json::to_string_pretty(&summary)
                .map_err(|err| format!("json serialize failed: {err}"))?;
            println!("{out}");
        } else {
            println!(
                "Sync complete in {}ms -> {}",
                summary.elapsed_ms, summary.db_path
            );
            println!(
                "  sources: {}/{} ok ({} failed) | items: {} | topics: {} | fts_docs: {}",
                summary.succeeded,
                summary.total_sources,
                summary.failed,
                summary.items_persisted,
                summary.topics_persisted,
                summary.search_docs_indexed
            );
            for f in &summary.failures {
                println!(
                    "  FAIL {}: status={:?} kind={:?} msg={:?}",
                    f.source_id, f.http_status, f.error_kind, f.error_message
                );
            }
        }
        Ok(())
    })
}

fn run_list(
    db_path: PathBuf,
    category: Option<String>,
    limit: usize,
    list_sources_flag: bool,
    json_only: bool,
) -> Result<(), String> {
    let db = GlassNewsDb::open_read_only(&db_path)
        .map_err(|err| format!("{}: {err}", err.code()))?;

    if list_sources_flag {
        let rows = list_sources_by_category(db.conn(), category.as_deref(), limit)
            .map_err(|err| format!("{}: {err}", err.code()))?;
        let items: Vec<ListSourceItem> = rows
            .into_iter()
            .map(|r| ListSourceItem {
                id: r.id,
                platform: r.platform,
                source_label: r.source_label,
                category: r.category,
                time_trust: r.time_trust.as_str().to_string(),
                published_at_ms: r.published_at_ms,
                rank_current: r.rank_current,
                title: r.title,
                url: r.url,
            })
            .collect();
        if json_only {
            let out = serde_json::to_string_pretty(&items)
                .map_err(|err| format!("json serialize failed: {err}"))?;
            println!("{out}");
        } else {
            println!("Sources ({}):", items.len());
            for (idx, item) in items.iter().enumerate() {
                println!(
                    "{:>2}. [{}|{}|{}] {} ({})",
                    idx + 1,
                    item.category,
                    item.platform,
                    item.time_trust,
                    item.title,
                    item.id
                );
            }
        }
        return Ok(());
    }

    let topics = list_topics_for_view(db.conn(), category.as_deref(), limit)
        .map_err(|err| format!("{}: {err}", err.code()))?;
    let mut items = Vec::with_capacity(topics.len());
    for topic in topics {
        let source_ids = list_topic_source_ids(db.conn(), &topic.id)
            .map_err(|err| format!("{}: {err}", err.code()))?;
        items.push(ListTopicItem {
            id: topic.id,
            headline: topic.headline,
            category: topic.category,
            heat_index: topic.heat_index,
            is_ai_related: topic.is_ai_related,
            source_ids,
        });
    }

    if json_only {
        let out = serde_json::to_string_pretty(&items)
            .map_err(|err| format!("json serialize failed: {err}"))?;
        println!("{out}");
    } else {
        println!(
            "Topics ({}, category={}):",
            items.len(),
            category.as_deref().unwrap_or("all")
        );
        for (idx, item) in items.iter().enumerate() {
            let first_src = item.source_ids.first().map_or("-", String::as_str);
            println!(
                "{:>2}. [{}|heat={:.0}|srcs={}] {} (source_id={})",
                idx + 1,
                item.category,
                item.heat_index,
                item.source_ids.len(),
                item.headline,
                first_src
            );
        }
    }
    Ok(())
}

async fn run_read(
    db_path: PathBuf,
    source_id: String,
    refresh: bool,
    translate: Option<String>,
    json_only: bool,
) -> Result<(), String> {
    let db = GlassNewsDb::open_writer(&db_path)
        .map_err(|err| format!("{}: {err}", err.code()))?;
    let Some(source) = get_source(db.conn(), &source_id)
        .map_err(|err| format!("{}: {err}", err.code()))?
    else {
        return Err(format!("SOURCE_NOT_FOUND: {source_id}"));
    };

    let url_hash = hash_article_url(&source.url);
    let cached = if refresh {
        None
    } else {
        get_article_cache(db.conn(), &url_hash)
            .map_err(|err| format!("{}: {err}", err.code()))?
    };

    let (article, from_cache) = if let Some(entry) = cached {
        let blocks: Vec<SanitizedArticleBlock> =
            serde_json::from_str(&entry.blocks_json).unwrap_or_default();
        (
            ExtractedArticle {
                url_hash: entry.url_hash,
                canonical_url: entry.url,
                title: entry.title,
                byline: entry.byline,
                site_name: entry.site_name,
                excerpt: entry.excerpt,
                blocks,
                plain_text: entry.plain_text,
                images: Vec::new(),
                paywall_or_login_wall: entry.content_source.as_deref() == Some("login_wall_fallback"),
                status: entry.status,
                content_source: entry
                    .content_source
                    .unwrap_or_else(|| "article_cache".to_string()),
            },
            true,
        )
    } else {
        let client = build_client()?;
        let extracted = fetch_and_extract_article(
            &client,
            &source.url,
            &source.title,
            Some(&source.excerpt),
            RouteMode::Direct,
        )
        .await
        .map_err(|err| format!("{}: {err}", err.error_kind()))?;

        let now_ms = now_unix_ms();
        let blocks_json =
            serde_json::to_string(&extracted.blocks).unwrap_or_else(|_| "[]".to_string());
        let cache_entry = ArticleCacheEntry {
            url_hash: extracted.url_hash.clone(),
            url: extracted.canonical_url.clone(),
            title: extracted.title.clone(),
            byline: extracted.byline.clone(),
            site_name: extracted.site_name.clone(),
            time_trust: source.time_trust,
            published_at_ms: source.published_at_ms,
            blocks_json,
            plain_text: extracted.plain_text.clone(),
            excerpt: extracted.excerpt.clone(),
            status: extracted.status.clone(),
            error_message: None,
            content_source: Some(extracted.content_source.clone()),
            fetched_at_ms: now_ms,
        };
        put_article_cache(db.conn(), &cache_entry)
            .map_err(|err| format!("{}: {err}", err.code()))?;

        for img in &extracted.images {
            let mapping = ImageProxyMapping {
                token: img.token.clone(),
                url: img.original_url.clone(),
                mime: None,
                byte_size: None,
                created_at_ms: now_ms,
                last_access_ms: now_ms,
            };
            put_image_proxy_mapping(db.conn(), &mapping)
                .map_err(|err| format!("{}: {err}", err.code()))?;
        }
        (extracted, false)
    };

    let (translated_title, translation_engine) = if let Some(lang_raw) = translate {
        let Some(target_lang) = TargetLang::parse(&lang_raw) else {
            return Err(format!("INVALID_TARGET_LANG: {lang_raw} (expected zh|en|ja|ko)"));
        };
        let hash = translation_text_hash(&article.title);
        let client = build_client()?;
        let translator = FreeTranslator::new(client, RouteMode::Direct, false);
        for engine in ["edge-translatetext", "bing-cn-web", "google-gtx"] {
            if let Ok(Some(hit)) = get_translation(db.conn(), engine, target_lang.as_str(), &hash) {
                translator
                    .seed_cache(engine, target_lang, &hash, hit.translated_text)
                    .await;
                break;
            }
        }
        let unit = translator
            .translate_one(&article.title, target_lang, &[])
            .await
            .map_err(|err| format!("{}: {err}", err.error_kind()))?;
        if !unit.from_cache {
            let now_ms = now_unix_ms();
            let entry = TranslationCacheEntry {
                engine: unit.engine.clone(),
                target_lang: target_lang.as_str().to_string(),
                text_hash: unit.text_hash.clone(),
                source_lang: None,
                translated_text: unit.translated_text.clone(),
                created_at_ms: now_ms,
                last_used_at_ms: now_ms,
            };
            let _ = put_translation(db.conn(), &entry);
        }
        (Some(unit.translated_text), Some(unit.engine))
    } else {
        (None, None)
    };

    let output = ReadOutput {
        source_id: source.id,
        platform: source.platform,
        time_trust: source.time_trust.as_str().to_string(),
        published_at_ms: source.published_at_ms,
        from_cache,
        article,
        translated_title,
        translation_engine,
    };

    if json_only {
        let out = serde_json::to_string_pretty(&output)
            .map_err(|err| format!("json serialize failed: {err}"))?;
        println!("{out}");
    } else {
        println!("{}", output.article.title);
        if let Some(ref tr) = output.translated_title {
            println!(
                "  [译文 ({})]: {tr}",
                output.translation_engine.as_deref().unwrap_or("free")
            );
        }
        println!(
            "  source={} | time_trust={} | published_at_ms={:?} | cache={} | status={} | login_wall={}",
            output.platform,
            output.time_trust,
            output.published_at_ms,
            output.from_cache,
            output.article.status,
            output.article.paywall_or_login_wall
        );
        println!("  url={}", output.article.canonical_url);
        println!();
        for block in &output.article.blocks {
            match block {
                SanitizedArticleBlock::Heading { level, text } => {
                    println!("{} {text}", "#".repeat(usize::from(*level)));
                }
                SanitizedArticleBlock::Paragraph { text } => println!("{text}\n"),
                SanitizedArticleBlock::Blockquote { text, .. } => println!("> {text}\n"),
                SanitizedArticleBlock::List { items, .. } => {
                    for item in items {
                        println!("  - {item}");
                    }
                    println!();
                }
                SanitizedArticleBlock::Code { text, .. } => println!("```\n{text}\n```\n"),
                SanitizedArticleBlock::Image {
                    proxy_token,
                    alt,
                    caption,
                } => {
                    println!(
                        "[image http://gnimg.localhost/{proxy_token} alt=\"{alt}\" caption={caption:?}]\n"
                    );
                }
            }
        }
    }
    Ok(())
}

fn run_search(db_path: PathBuf, query: String, limit: usize, json_only: bool) -> Result<(), String> {
    let db = GlassNewsDb::open_read_only(&db_path)
        .map_err(|err| format!("{}: {err}", err.code()))?;
    let started = Instant::now();
    let hits = search_library(db.conn(), &query, limit)
        .map_err(|err| format!("{}: {err}", err.code()))?;
    let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;

    let dto_hits: Vec<SearchHitDto> = hits
        .into_iter()
        .map(|h| SearchHitDto {
            doc_id: h.doc_id,
            entity_id: h.entity_id,
            title: h.title,
            url: h.url,
            published_at_ms: h.published_at_ms,
        })
        .collect();
    let out_obj = SearchOutput {
        query,
        elapsed_ms,
        count: dto_hits.len(),
        hits: dto_hits,
    };

    if json_only {
        let out = serde_json::to_string_pretty(&out_obj)
            .map_err(|err| format!("json serialize failed: {err}"))?;
        println!("{out}");
    } else {
        println!(
            "Search \"{}\" -> {} hits in {:.2}ms:",
            out_obj.query, out_obj.count, out_obj.elapsed_ms
        );
        for (idx, hit) in out_obj.hits.iter().enumerate() {
            println!("{:>2}. {} (source_id={})", idx + 1, hit.title, hit.entity_id);
        }
    }
    Ok(())
}

#[tokio::main]
async fn main() -> ExitCode {
    let cli = Cli::parse();
    let data_dir = data_dir_from_cli(&cli);
    let db_path = db_path_from_cli(&cli);
    let _ = (&cli.format, default_db_path);

    // Sanity anchor: ensure the 27 default CN sources registry is linked.
    debug_assert_eq!(CN_DIRECT_SOURCES.len(), 27);
    let _ = TimeTrust::ObservedOnly;

    let result = match cli.command {
        Commands::Mcp => {
            let svc = gn_mcp::McpService::new(data_dir, gn_mcp::McpGateConfig::default());
            gn_mcp::run_stdio_server(svc).await
        }
        Commands::McpCall { tool, args } => {
            match serde_json::from_str::<serde_json::Value>(&args) {
                Ok(parsed) => run_mcp_tool_cli(data_dir, &tool, parsed).await,
                Err(err) => Err(format!("INVALID_JSON_ARGS: {err}")),
            }
        }
        Commands::ImportV011 { legacy_db } => {
            match GlassNewsDb::open_writer(&db_path) {
                Ok(mut target) => match gn_db::import_v011_sqlite(&legacy_db, &mut target, now_unix_ms()) {
                    Ok(report) => {
                        println!(
                            "{}",
                            serde_json::to_string_pretty(&report).unwrap_or_else(|_| "{}".to_string())
                        );
                        Ok(())
                    }
                    Err(err) => Err(format!("{}: {err}", err.code())),
                },
                Err(err) => Err(format!("{}: {err}", err.code())),
            }
        }
        Commands::Topics { limit, category, hours } => {
            run_mcp_tool_cli(data_dir, "get_trending_topics", serde_json::json!({ "limit": limit, "category": category, "hours": hours })).await
        }
        Commands::Topic { topic_id } => {
            run_mcp_tool_cli(data_dir, "get_topic_detail", serde_json::json!({ "topicId": topic_id })).await
        }
        Commands::Briefing { date } => {
            run_mcp_tool_cli(data_dir, "get_daily_briefing", serde_json::json!({ "date": date })).await
        }
        Commands::Highlights { url, limit } => {
            run_mcp_tool_cli(data_dir, "list_highlights", serde_json::json!({ "url": url, "limit": limit })).await
        }
        Commands::Watchlist { limit } => {
            run_mcp_tool_cli(data_dir, "list_watchlist", serde_json::json!({ "limit": limit })).await
        }
        Commands::Health => run_mcp_tool_cli(data_dir, "get_source_health", serde_json::json!({})).await,
        Commands::Feeds => run_mcp_tool_cli(data_dir, "list_feeds", serde_json::json!({})).await,
        Commands::Timeline { topic_id } => {
            run_mcp_tool_cli(data_dir, "get_topic_timeline", serde_json::json!({ "topicId": topic_id })).await
        }
        Commands::Burst { window_hours, category } => {
            run_mcp_tool_cli(data_dir, "get_burst_radar", serde_json::json!({ "windowHours": window_hours, "category": category })).await
        }
        Commands::Rules => run_mcp_tool_cli(data_dir, "list_rules", serde_json::json!({})).await,
        Commands::Packs => run_mcp_tool_cli(data_dir, "list_source_packs", serde_json::json!({})).await,
        Commands::Webhooks => run_mcp_tool_cli(data_dir, "list_webhook_channels", serde_json::json!({})).await,
        Commands::Provenance { topic_id } => {
            run_mcp_tool_cli(data_dir, "get_topic_provenance", serde_json::json!({ "topicId": topic_id })).await
        }
        Commands::SourceQuality { days } => {
            run_mcp_tool_cli(data_dir, "get_source_quality", serde_json::json!({ "days": days })).await
        }
        Commands::Dossiers { status, query } => {
            run_mcp_tool_cli(data_dir, "list_dossiers", serde_json::json!({ "status": status, "query": query })).await
        }
        Commands::Dossier { dossier_id } => {
            run_mcp_tool_cli(data_dir, "get_dossier_packet", serde_json::json!({ "dossierId": dossier_id })).await
        }
        Commands::Ask { query, topic } => {
            run_mcp_tool_cli(data_dir, "ask_local_library", serde_json::json!({ "query": query, "scopeEntityId": topic })).await
        }
        Commands::Coverage { topic_id } => {
            run_mcp_tool_cli(data_dir, "get_topic_coverage", serde_json::json!({ "topicId": topic_id })).await
        }
        Commands::WebWatches => run_mcp_tool_cli(data_dir, "list_web_watches", serde_json::json!({})).await,
        Commands::SearchWatches => run_mcp_tool_cli(data_dir, "list_search_watches", serde_json::json!({})).await,
        Commands::FeedSyncAccounts => run_mcp_tool_cli(data_dir, "list_feed_sync_accounts", serde_json::json!({})).await,
        Commands::ReadingStats { days } => {
            run_mcp_tool_cli(data_dir, "get_reading_stats", serde_json::json!({ "days": days })).await
        }
        Commands::WeeklyReview { week } => {
            run_mcp_tool_cli(data_dir, "generate_weekly_review", serde_json::json!({ "weekKey": week })).await
        }
        Commands::SourceDirectory { query, tier, category, language } => {
            run_mcp_tool_cli(data_dir, "browse_source_directory", serde_json::json!({ "query": query, "tier": tier, "category": category, "language": language })).await
        }
        Commands::ReadingHistory { query, limit } => {
            run_mcp_tool_cli(data_dir, "list_reading_history", serde_json::json!({ "query": query, "limit": limit })).await
        }
        Commands::SavedSearches => run_mcp_tool_cli(data_dir, "list_saved_searches", serde_json::json!({})).await,
        Commands::Diagnostics => run_mcp_tool_cli(data_dir, "get_diagnostic_summary", serde_json::json!({})).await,
        Commands::ResolveRange { period, days } => {
            run_mcp_tool_cli(data_dir, "resolve_date_range", serde_json::json!({ "period": period, "days": days })).await
        }
        Commands::Translate { text, to } => {
            run_mcp_tool_cli(data_dir, "translate_text", serde_json::json!({ "text": text, "targetLang": to })).await
        }
        Commands::ProbeCn {
            source,
            concurrency,
            timeout_secs,
            json,
        } => run_probe_cn(source, concurrency, timeout_secs, json).await,
        Commands::ProbeAll {
            tier,
            concurrency,
            timeout_secs,
            json,
        } => run_probe_all(tier, concurrency, timeout_secs, json).await,
        Commands::Sync {
            source,
            network_mode,
            concurrency,
            timeout_secs,
            json,
        } => run_sync(db_path, source, network_mode, concurrency, timeout_secs, json).await,
        Commands::FrontPage { category, json } => {
            let db = GlassNewsDb::open_read_only(&db_path)
                .map_err(|err| format!("{}: {err}", err.code()));
            db.and_then(|db| {
                let ov = build_front_page_overview(&db, category.as_deref(), now_unix_ms())
                    .map_err(|e| format!("front_page_error: {e}"))?;
                if json {
                    println!(
                        "{}",
                        serde_json::to_string_pretty(&ov).unwrap_or_else(|_| "{}".to_string())
                    );
                } else {
                    println!(
                        "Front Page: {} headlines, {} changes (hasHistory={})",
                        ov.headlines.len(),
                        ov.changes.len(),
                        ov.has_history
                    );
                    for h in &ov.headlines {
                        println!("  [H] {} ({})", h.headline, h.topic_id);
                    }
                    for c in &ov.changes {
                        println!("  [C] {} ({})", c.headline, c.topic_id);
                    }
                }
                Ok(())
            })
        }
        Commands::Rumors { hours, json } => {
            let db = GlassNewsDb::open_read_only(&db_path)
                .map_err(|err| format!("{}: {err}", err.code()));
            db.and_then(|db| {
                let res = list_rumor_topics(
                    &db,
                    &RumorListQuery {
                        hours: Some(hours),
                        ..RumorListQuery::default()
                    },
                    now_unix_ms(),
                )
                .map_err(|e| format!("rumors_error: {e}"))?;
                if json {
                    println!(
                        "{}",
                        serde_json::to_string_pretty(&res).unwrap_or_else(|_| "{}".to_string())
                    );
                } else {
                    println!("Rumors ({}): {}", res.total, res.disclaimer);
                    for item in &res.items {
                        println!("  [{}|{}] {}", item.effective_state, item.rumor_domain, item.headline);
                    }
                }
                Ok(())
            })
        }
        Commands::Radar {
            window_hours,
            category,
            json,
        } => {
            let db = GlassNewsDb::open_read_only(&db_path)
                .map_err(|err| format!("{}: {err}", err.code()));
            db.and_then(|db| {
                let snap =
                    get_burst_radar_snapshot(&db, window_hours, category.as_deref(), now_unix_ms())
                        .map_err(|e| format!("radar_error: {e}"))?;
                if json {
                    println!(
                        "{}",
                        serde_json::to_string_pretty(&snap).unwrap_or_else(|_| "{}".to_string())
                    );
                } else {
                    println!(
                        "Burst Radar ({}h): surging={} new={} crossPlatform={} crossRegion={}",
                        snap.window_hours,
                        snap.surging_topics.len(),
                        snap.newly_appeared_topics.len(),
                        snap.cross_platform_topics.len(),
                        snap.cross_region_lag_topics.len()
                    );
                }
                Ok(())
            })
        }
        Commands::EntityProfile { entity, days, json } => {
            let db = GlassNewsDb::open_read_only(&db_path)
                .map_err(|err| format!("{}: {err}", err.code()));
            db.and_then(|db| {
                let prof = build_entity_profile(&db, &entity, days, now_unix_ms())
                    .map_err(|e| format!("entity_profile_error: {e}"))?;
                if json {
                    println!(
                        "{}",
                        serde_json::to_string_pretty(&prof).unwrap_or_else(|_| "{}".to_string())
                    );
                } else {
                    println!(
                        "Entity \"{}\" ({}d): topics={} sources={} aliases={:?}",
                        prof.entity, prof.days, prof.topic_count, prof.source_count, prof.aliases
                    );
                }
                Ok(())
            })
        }
        Commands::Recluster { window_hours, json } => {
            let db = GlassNewsDb::open_writer(&db_path)
                .map_err(|err| format!("{}: {err}", err.code()));
            db.and_then(|mut db| {
                let rep = recluster_recent_topics(&mut db, window_hours, now_unix_ms())
                    .map_err(|err| format!("{}: {err}", err.code()))?;
                if json {
                    println!(
                        "{}",
                        serde_json::to_string_pretty(&rep).unwrap_or_else(|_| "{}".to_string())
                    );
                } else {
                    println!(
                        "Recluster: scanned={} topics {} -> {} merged={} overrides={} provenance={}",
                        rep.scanned_sources,
                        rep.topics_before,
                        rep.topics_after,
                        rep.merged_sources,
                        rep.curation_overrides_replayed,
                        rep.provenance_refreshed
                    );
                }
                Ok(())
            })
        }
        Commands::List {
            category,
            limit,
            sources,
            json,
        } => run_list(db_path, category, limit, sources, json),
        Commands::Read {
            source_id,
            refresh,
            translate,
            json,
        } => run_read(db_path, source_id, refresh, translate, json).await,
        Commands::Search { query, limit, json } => run_search(db_path, query, limit, json),
    };

    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(msg) => {
            eprintln!("error: {msg}");
            ExitCode::FAILURE
        }
    }
}
