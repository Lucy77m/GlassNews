//! Registry and concurrent isolated fetcher for the 27 default `cn-direct`
//! sources.

pub mod cn_html_rss;
pub mod cn_json;
pub mod cn_observation;
pub mod helpers;

use std::sync::Arc;
use std::time::Instant;

use gn_domain::{TimePolicy, TimeTrust, TrustedTimestamp};
use gn_net::{FetchLimits, FetchedResponse, RouteMode, RoutingClient};
use tokio::sync::Semaphore;

use crate::error::IngestError;
use crate::m1_grouping::{detect_ai_circle_metadata, infer_topic_category};
use crate::model::{
    AdapterFetchReport, NormalizedFeedItem, RawFeedItem, SourceCategory, SourceMetadata,
};
use crate::sources::helpers::{now_unix_ms, sha256_hex};

/// Exact 27 default-enabled `cn-direct` sources aligned 1:1 with
/// `tests/fixtures/sources-probe.json` (`tier='cn-direct' && enabled=true`).
pub const CN_DIRECT_SOURCES: &[SourceMetadata] = &[
    // --- 5 observation-only native boards (published_at_ms MUST be NULL) ---
    SourceMetadata {
        id: "weibo",
        label: "微博热搜",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Hot,
        time_policy: TimePolicy::ObservationOnly,
        default_enabled: true,
        has_full_text: false,
        endpoint_url: cn_observation::WEIBO_URL,
        expected_domains: &["weibo.com"],
    },
    SourceMetadata {
        id: "baidu",
        label: "百度热搜",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Hot,
        time_policy: TimePolicy::ObservationOnly,
        default_enabled: true,
        has_full_text: false,
        endpoint_url: cn_observation::BAIDU_HTML_URL,
        expected_domains: &["top.baidu.com", "baidu.com"],
    },
    SourceMetadata {
        id: "toutiao",
        label: "今日头条热榜",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Hot,
        time_policy: TimePolicy::ObservationOnly,
        default_enabled: true,
        has_full_text: false,
        endpoint_url: cn_observation::TOUTIAO_URL,
        expected_domains: &["toutiao.com"],
    },
    SourceMetadata {
        id: "douyin",
        label: "抖音热点",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Hot,
        time_policy: TimePolicy::ObservationOnly,
        default_enabled: true,
        has_full_text: false,
        endpoint_url: cn_observation::DOUYIN_IES_URL,
        expected_domains: &["iesdouyin.com", "snssdk.com", "douyin.com"],
    },
    SourceMetadata {
        id: "hupu",
        label: "虎扑步行街",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Sports,
        time_policy: TimePolicy::ObservationOnly,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_observation::HUPU_URL,
        expected_domains: &["hupu.com"],
    },
    // --- 17 source-declared native adapters ---
    SourceMetadata {
        id: "dongqiudi",
        label: "懂球帝",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Sports,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_json::DONGQIUDI_URL,
        expected_domains: &["dongqiudi.com"],
    },
    SourceMetadata {
        id: "cls",
        label: "财联社电报",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Finance,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: "https://www.cls.cn/v1/roll/get_roll_list",
        expected_domains: &["cls.cn"],
    },
    SourceMetadata {
        id: "thepaper",
        label: "澎湃新闻",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Society,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_json::THEPAPER_URL,
        expected_domains: &["thepaper.cn"],
    },
    SourceMetadata {
        id: "zhihu",
        label: "知乎热榜",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Hot,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: false,
        endpoint_url: cn_json::ZHIHU_URL,
        expected_domains: &["zhihu.com"],
    },
    SourceMetadata {
        id: "bilibili",
        label: "B站热门",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Culture,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: false,
        endpoint_url: cn_json::BILIBILI_POPULAR_URL,
        expected_domains: &["bilibili.com"],
    },
    SourceMetadata {
        id: "ithome",
        label: "IT之家",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Tech,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_html_rss::ITHOME_URL,
        expected_domains: &["ithome.com"],
    },
    SourceMetadata {
        id: "sspai",
        label: "少数派",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Tech,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_json::SSPAI_API_URL,
        expected_domains: &["sspai.com"],
    },
    SourceMetadata {
        id: "juejin",
        label: "掘金",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Tech,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_json::JUEJIN_URL,
        expected_domains: &["juejin.cn"],
    },
    SourceMetadata {
        id: "qbitai",
        label: "量子位",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Ai,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_html_rss::QBITAI_URL,
        expected_domains: &["qbitai.com"],
    },
    SourceMetadata {
        id: "aibase",
        label: "AIbase 快讯",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Ai,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_html_rss::AIBASE_URL,
        expected_domains: &["aibase.com"],
    },
    SourceMetadata {
        id: "wallstreetcn",
        label: "华尔街见闻",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Finance,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_json::WALLSTREETCN_URL,
        expected_domains: &["awtmt.com", "wallstreetcn.com"],
    },
    SourceMetadata {
        id: "qqnews",
        label: "腾讯新闻",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Society,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_json::QQNEWS_URL,
        expected_domains: &["qq.com"],
    },
    SourceMetadata {
        id: "netease",
        label: "网易新闻",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Society,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_json::NETEASE_URL,
        expected_domains: &["163.com"],
    },
    SourceMetadata {
        id: "kr36",
        label: "36氪快讯",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Tech,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_json::KR36_URL,
        expected_domains: &["36kr.com"],
    },
    SourceMetadata {
        id: "jin10",
        label: "金十数据",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Finance,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_json::JIN10_URL,
        expected_domains: &["jin10.com"],
    },
    SourceMetadata {
        id: "ifeng",
        label: "凤凰网",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Society,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_json::IFENG_URL,
        expected_domains: &["ifeng.com"],
    },
    SourceMetadata {
        id: "tieba",
        label: "百度贴吧",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Culture,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: false,
        endpoint_url: cn_json::TIEBA_URL,
        expected_domains: &["baidu.com"],
    },
    // --- 5 source-declared RSS/Atom feeds (feed-rs) ---
    SourceMetadata {
        id: "chinanews-sport",
        label: "中新网体育",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Sports,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_html_rss::CHINANEWS_SPORT_URL,
        expected_domains: &["chinanews.com.cn", "chinanews.com"],
    },
    SourceMetadata {
        id: "ifanr",
        label: "爱范儿",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Ai,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_html_rss::IFANR_URL,
        expected_domains: &["ifanr.com"],
    },
    SourceMetadata {
        id: "infoq-cn",
        label: "InfoQ 中文",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Ai,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_html_rss::INFOQ_CN_URL,
        expected_domains: &["infoq.cn"],
    },
    SourceMetadata {
        id: "yystv",
        label: "游研社",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Culture,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_html_rss::YYSTV_URL,
        expected_domains: &["yystv.cn"],
    },
    SourceMetadata {
        id: "gcores",
        label: "机核 GCORES",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Culture,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: cn_html_rss::GCORES_URL,
        expected_domains: &["gcores.com"],
    },
];

/// Lookup a registered `cn-direct` source by ID.
#[must_use]
pub fn find_cn_source(id: &str) -> Option<&'static SourceMetadata> {
    CN_DIRECT_SOURCES.iter().find(|meta| meta.id == id)
}

/// Check whether a final URL host stays within `expected_domains`.
#[must_use]
pub fn has_domain_drift(final_url: &str, expected_domains: &[&str]) -> bool {
    if expected_domains.is_empty() {
        return false;
    }
    let Ok(parsed) = url::Url::parse(final_url) else {
        return true;
    };
    let Some(host) = parsed.host_str().map(str::to_ascii_lowercase) else {
        return true;
    };
    !expected_domains.iter().any(|domain| {
        let d = domain.to_ascii_lowercase();
        host == d || host.ends_with(&format!(".{d}"))
    })
}

async fn dispatch_fetch(
    id: &str,
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> Result<(FetchedResponse, Vec<RawFeedItem>), IngestError> {
    match id {
        "weibo" => cn_observation::fetch_weibo(client, limits, mode).await,
        "baidu" => cn_observation::fetch_baidu(client, limits, mode).await,
        "toutiao" => cn_observation::fetch_toutiao(client, limits, mode).await,
        "douyin" => cn_observation::fetch_douyin(client, limits, mode).await,
        "hupu" => cn_observation::fetch_hupu(client, limits, mode).await,
        "dongqiudi" => cn_json::fetch_dongqiudi(client, limits, mode).await,
        "cls" => cn_json::fetch_cls(client, limits, mode).await,
        "thepaper" => cn_json::fetch_thepaper(client, limits, mode).await,
        "zhihu" => cn_json::fetch_zhihu(client, limits, mode).await,
        "bilibili" => cn_json::fetch_bilibili(client, limits, mode).await,
        "sspai" => cn_json::fetch_sspai(client, limits, mode).await,
        "juejin" => cn_json::fetch_juejin(client, limits, mode).await,
        "wallstreetcn" => cn_json::fetch_wallstreetcn(client, limits, mode).await,
        "qqnews" => cn_json::fetch_qqnews(client, limits, mode).await,
        "netease" => cn_json::fetch_netease(client, limits, mode).await,
        "kr36" => cn_json::fetch_kr36(client, limits, mode).await,
        "jin10" => cn_json::fetch_jin10(client, limits, mode).await,
        "ifeng" => cn_json::fetch_ifeng(client, limits, mode).await,
        "tieba" => cn_json::fetch_tieba(client, limits, mode).await,
        "aibase" => cn_html_rss::fetch_aibase(client, limits, mode).await,
        "ithome" => {
            cn_html_rss::fetch_rss_source(
                client,
                cn_html_rss::ITHOME_URL,
                None,
                40,
                None,
                limits,
                mode,
            )
            .await
        }
        "qbitai" => {
            cn_html_rss::fetch_rss_source(
                client,
                cn_html_rss::QBITAI_URL,
                Some("https://www.qbitai.com/"),
                25,
                Some("量子位"),
                limits,
                mode,
            )
            .await
        }
        "chinanews-sport" => {
            cn_html_rss::fetch_rss_source(
                client,
                cn_html_rss::CHINANEWS_SPORT_URL,
                Some("https://www.chinanews.com.cn/"),
                30,
                Some("中新网体育"),
                limits,
                mode,
            )
            .await
        }
        "ifanr" => {
            cn_html_rss::fetch_rss_source(
                client,
                cn_html_rss::IFANR_URL,
                Some("https://www.ifanr.com/"),
                25,
                Some("爱范儿"),
                limits,
                mode,
            )
            .await
        }
        "infoq-cn" => {
            cn_html_rss::fetch_rss_source(
                client,
                cn_html_rss::INFOQ_CN_URL,
                Some("https://www.infoq.cn/"),
                25,
                Some("InfoQ 中文"),
                limits,
                mode,
            )
            .await
        }
        "yystv" => {
            cn_html_rss::fetch_rss_source(
                client,
                cn_html_rss::YYSTV_URL,
                Some("https://www.yystv.cn/"),
                25,
                Some("游研社"),
                limits,
                mode,
            )
            .await
        }
        "gcores" => {
            cn_html_rss::fetch_rss_source(
                client,
                cn_html_rss::GCORES_URL,
                Some("https://www.gcores.com/"),
                25,
                Some("机核 GCORES"),
                limits,
                mode,
            )
            .await
        }
        other => Err(IngestError::UnknownSource(other.to_string())),
    }
}

/// Normalize raw adapter items with strict [`TrustedTimestamp`] provenance and
/// deterministic M1 category + AI-circle metadata.
#[must_use]
pub fn normalize_items(
    meta: &SourceMetadata,
    raw_items: Vec<RawFeedItem>,
    captured_ms: i64,
) -> Vec<NormalizedFeedItem> {
    let mut out = Vec::with_capacity(raw_items.len());
    for raw in raw_items {
        let title = raw.title.trim().to_string();
        let url = raw.url.trim().to_string();
        if title.is_empty() || url.is_empty() {
            continue;
        }
        let trusted = TrustedTimestamp::resolve(
            meta.time_policy,
            raw.declared_published_ms,
            raw.declared_updated_ms,
            captured_ms,
            captured_ms,
        );
        let dedup_key = format!(
            "{}|{}|{}",
            meta.id,
            raw.external_id.as_deref().unwrap_or(&url),
            title
        );
        let content_hash = sha256_hex(dedup_key.as_bytes());
        let id = format!("src-{}-{}", meta.id, &content_hash[..16]);
        let combined_text = format!("{title} {}", raw.excerpt);
        let category = infer_topic_category(&combined_text, meta.default_category);
        let ai_meta = detect_ai_circle_metadata(&combined_text, meta.default_category);
        let raw_payload_json =
            serde_json::to_string(&raw.raw_payload).unwrap_or_else(|_| "{}".to_string());

        out.push(NormalizedFeedItem {
            id,
            content_hash,
            platform: meta.id.to_string(),
            source_label: meta.label.to_string(),
            region: meta.region.to_string(),
            network_tier: meta.network_tier.to_string(),
            external_id: raw.external_id,
            title,
            excerpt: raw.excerpt,
            url,
            author_handle: raw.author_handle,
            time_trust: trusted.time_trust(),
            published_at_ms: trusted.published_at_ms(),
            captured_at_ms: captured_ms,
            rank_current: raw.source_rank,
            heat_raw: raw.heat_raw,
            engagement_score: raw.engagement_score,
            category,
            is_ai_related: ai_meta.is_ai_related || category == SourceCategory::Ai,
            ai_tags: ai_meta.ai_tags,
            raw_payload_json,
        });
    }
    out
}

/// Fetch one registered `cn-direct` source with full error isolation and
/// timing/provenance telemetry.
pub async fn fetch_one_cn_source(
    meta: &SourceMetadata,
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> AdapterFetchReport {
    let started = Instant::now();
    let captured_ms = now_unix_ms();

    match dispatch_fetch(meta.id, client, limits, mode).await {
        Ok((resp, raw_items)) => {
            let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
            let final_url = resp.final_url.as_str().to_string();
            let domain_drift = has_domain_drift(&final_url, meta.expected_domains);
            let items = normalize_items(meta, raw_items, captured_ms);

            let published_count = items
                .iter()
                .filter(|item| {
                    matches!(
                        item.time_trust,
                        TimeTrust::SourcePublished | TimeTrust::SourceUpdated
                    )
                })
                .count();
            let observed_only_count = items
                .iter()
                .filter(|item| item.time_trust == TimeTrust::ObservedOnly)
                .count();
            let unknown_time_count = items
                .iter()
                .filter(|item| item.time_trust == TimeTrust::Unknown)
                .count();

            let time_policy_valid = match meta.time_policy {
                TimePolicy::ObservationOnly => {
                    items.iter().all(|item| {
                        item.time_trust == TimeTrust::ObservedOnly && item.published_at_ms.is_none()
                    })
                }
                TimePolicy::SourceDeclared => items.iter().all(|item| {
                    matches!(
                        (item.time_trust, item.published_at_ms),
                        (TimeTrust::SourcePublished | TimeTrust::SourceUpdated, Some(_))
                            | (TimeTrust::Unknown, None)
                    )
                }),
            };

            let ok = !items.is_empty();
            let (error_kind, error_message) = if ok {
                (None, None)
            } else {
                (
                    Some("empty_parse".to_string()),
                    Some("adapter returned 0 items".to_string()),
                )
            };

            AdapterFetchReport {
                source_id: meta.id.to_string(),
                label: meta.label.to_string(),
                category: meta.default_category,
                time_policy: meta.time_policy,
                ok,
                http_status: Some(resp.status),
                final_url: Some(final_url),
                latency_ms,
                item_count: items.len(),
                published_count,
                observed_only_count,
                unknown_time_count,
                time_policy_valid,
                domain_drift,
                error_kind,
                error_message,
                items,
            }
        }
        Err(err) => {
            let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
            AdapterFetchReport {
                source_id: meta.id.to_string(),
                label: meta.label.to_string(),
                category: meta.default_category,
                time_policy: meta.time_policy,
                ok: false,
                http_status: err.http_status(),
                final_url: None,
                latency_ms,
                item_count: 0,
                published_count: 0,
                observed_only_count: 0,
                unknown_time_count: 0,
                time_policy_valid: true,
                domain_drift: false,
                error_kind: Some(err.error_kind().to_string()),
                error_message: Some(err.to_string()),
                items: Vec::new(),
            }
        }
    }
}

/// Fetch all 27 default `cn-direct` sources concurrently with a bounded
/// [`Semaphore`], preserving registry order in the returned reports.
pub async fn fetch_all_cn_direct(
    client: Arc<RoutingClient>,
    limits: FetchLimits,
    mode: RouteMode,
    concurrency: usize,
) -> Vec<AdapterFetchReport> {
    let semaphore = Arc::new(Semaphore::new(concurrency.clamp(1, 16)));
    let mut handles = Vec::with_capacity(CN_DIRECT_SOURCES.len());

    for (index, meta) in CN_DIRECT_SOURCES.iter().enumerate() {
        let sem = Arc::clone(&semaphore);
        let client = Arc::clone(&client);
        handles.push(tokio::spawn(async move {
            let _permit = sem.acquire_owned().await;
            let report = fetch_one_cn_source(meta, &client, &limits, mode).await;
            (index, report)
        }));
    }

    let mut indexed = Vec::with_capacity(handles.len());
    for handle in handles {
        if let Ok(pair) = handle.await {
            indexed.push(pair);
        }
    }
    indexed.sort_by_key(|(index, _)| *index);
    indexed.into_iter().map(|(_, report)| report).collect()
}
