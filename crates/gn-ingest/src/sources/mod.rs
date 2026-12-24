//! Registry and concurrent isolated fetchers for GlassNews Rust v2 full source pool:
//! - 27 default `cn-direct` sources (22 native + 5 RSS)
//! - 56 default `global` sources (27 CN + 5 global native + 24 global RSS)
//! - 36 total native adapters (29 CN + 7 Global, incl. 6 optional CN + 3 pack adapters)
//! - 56 RSS presets (8 CN + 48 Global), 11 Source Packs (53 feeds), 99 Directory entries
//! - Exact 244 probe targets aligned 1:1 with `tests/fixtures/sources-probe.json`

pub mod cn_html_rss;
pub mod cn_json;
pub mod cn_observation;
pub mod cn_optional;
pub mod global;
pub mod helpers;

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Instant;

use gn_domain::{TimePolicy, TimeTrust, TrustedTimestamp};
use gn_net::{FetchLimits, FetchedResponse, RouteMode, RoutingClient};
use tokio::sync::Semaphore;

use crate::catalog_data::{
    CN_RSS_PRESETS, GLOBAL_RSS_PRESETS, SOURCE_DIRECTORY, SOURCE_PACKS,
};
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

/// Optional CN native adapters (`default_enabled = false`) + pack adapter `zhihu_daily`.
pub const CN_OPTIONAL_NATIVE_SOURCES: &[SourceMetadata] = &[
    SourceMetadata {
        id: "gelonghui",
        label: "格隆汇",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Finance,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: false,
        has_full_text: true,
        endpoint_url: cn_optional::GELONGHUI_URL,
        expected_domains: &["gelonghui.com"],
    },
    SourceMetadata {
        id: "eastmoney",
        label: "东方财富",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Finance,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: false,
        has_full_text: true,
        endpoint_url: cn_optional::EASTMONEY_URL,
        expected_domains: &["eastmoney.com"],
    },
    SourceMetadata {
        id: "chinanews",
        label: "中新网",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Society,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: false,
        has_full_text: true,
        endpoint_url: cn_optional::CHINANEWS_IMPORT_URL,
        expected_domains: &["chinanews.com.cn", "chinanews.com"],
    },
    SourceMetadata {
        id: "v2ex",
        label: "V2EX",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Tech,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: false,
        has_full_text: true,
        endpoint_url: cn_optional::V2EX_HOT_URL,
        expected_domains: &["v2ex.com"],
    },
    SourceMetadata {
        id: "geekpark",
        label: "极客公园",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Tech,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: false,
        has_full_text: true,
        endpoint_url: cn_optional::GEEKPARK_URL,
        expected_domains: &["geekpark.net"],
    },
    SourceMetadata {
        id: "smzdm",
        label: "什么值得买",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Culture,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: false,
        has_full_text: true,
        endpoint_url: cn_optional::SMZDM_URL,
        expected_domains: &["smzdm.com"],
    },
    SourceMetadata {
        id: "zhihu_daily",
        label: "知乎日报",
        region: "cn",
        network_tier: "cn-direct",
        default_category: SourceCategory::Culture,
        time_policy: TimePolicy::ObservationOnly,
        default_enabled: false,
        has_full_text: false,
        endpoint_url: cn_optional::ZHIHU_DAILY_URL,
        expected_domains: &["daily.zhihu.com", "zhihu.com"],
    },
];

/// Global native adapters (5 default-enabled + 2 pack adapters `hf_papers`, `polymarket`).
pub const GLOBAL_NATIVE_SOURCES: &[SourceMetadata] = &[
    SourceMetadata {
        id: "googletrends",
        label: "Google Trends US",
        region: "global",
        network_tier: "global",
        default_category: SourceCategory::Hot,
        time_policy: TimePolicy::ObservationOnly,
        default_enabled: true,
        has_full_text: false,
        endpoint_url: global::GOOGLETRENDS_URL,
        expected_domains: &["trends.google.com", "google.com"],
    },
    SourceMetadata {
        id: "hn",
        label: "Hacker News",
        region: "global",
        network_tier: "global",
        default_category: SourceCategory::Tech,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: global::HN_ALGOLIA_URL,
        expected_domains: &["hn.algolia.com", "firebaseio.com", "ycombinator.com"],
    },
    SourceMetadata {
        id: "github",
        label: "GitHub Trending",
        region: "global",
        network_tier: "global",
        default_category: SourceCategory::Tech,
        time_policy: TimePolicy::ObservationOnly,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: global::GITHUB_TRENDING_URL,
        expected_domains: &["github.com"],
    },
    SourceMetadata {
        id: "producthunt",
        label: "Product Hunt",
        region: "global",
        network_tier: "global",
        default_category: SourceCategory::Tech,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: false,
        endpoint_url: global::PRODUCTHUNT_URL,
        expected_domains: &["producthunt.com"],
    },
    SourceMetadata {
        id: "anthropic",
        label: "Anthropic News",
        region: "global",
        network_tier: "global",
        default_category: SourceCategory::Ai,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: true,
        has_full_text: true,
        endpoint_url: global::ANTHROPIC_NEWS_URL,
        expected_domains: &["anthropic.com"],
    },
    SourceMetadata {
        id: "hf_papers",
        label: "Hugging Face Daily Papers",
        region: "global",
        network_tier: "global",
        default_category: SourceCategory::Ai,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: false,
        has_full_text: false,
        endpoint_url: global::HF_DAILY_PAPERS_URL,
        expected_domains: &["huggingface.co"],
    },
    SourceMetadata {
        id: "polymarket",
        label: "Polymarket 预测市场",
        region: "global",
        network_tier: "global",
        default_category: SourceCategory::Finance,
        time_policy: TimePolicy::SourceDeclared,
        default_enabled: false,
        has_full_text: false,
        endpoint_url: global::POLYMARKET_EVENTS_URL,
        expected_domains: &["polymarket.com"],
    },
];

/// Descriptor for any fetchable source (native adapter or RSS feed).
#[derive(Debug, Clone)]
pub struct DynamicSourceTarget {
    pub id: String,
    pub label: String,
    pub region: String,
    pub network_tier: String,
    pub category: SourceCategory,
    pub time_policy: TimePolicy,
    pub default_enabled: bool,
    pub has_full_text: bool,
    pub endpoint_url: String,
    pub is_native_adapter: bool,
    pub pack_id: Option<String>,
    pub directory_id: Option<String>,
    pub expected_domains: Vec<String>,
}

/// Lookup a registered `cn-direct` source by ID.
#[must_use]
pub fn find_cn_source(id: &str) -> Option<&'static SourceMetadata> {
    CN_DIRECT_SOURCES.iter().find(|meta| meta.id == id)
}

/// Lookup any static native/default source metadata by ID.
#[must_use]
pub fn find_native_source(id: &str) -> Option<&'static SourceMetadata> {
    CN_DIRECT_SOURCES
        .iter()
        .chain(CN_OPTIONAL_NATIVE_SOURCES.iter())
        .chain(GLOBAL_NATIVE_SOURCES.iter())
        .find(|meta| meta.id == id)
}

fn target_from_static(meta: &SourceMetadata, is_native: bool, pack_id: Option<&str>) -> DynamicSourceTarget {
    DynamicSourceTarget {
        id: meta.id.to_string(),
        label: meta.label.to_string(),
        region: meta.region.to_string(),
        network_tier: meta.network_tier.to_string(),
        category: meta.default_category,
        time_policy: meta.time_policy,
        default_enabled: meta.default_enabled,
        has_full_text: meta.has_full_text,
        endpoint_url: meta.endpoint_url.to_string(),
        is_native_adapter: is_native,
        pack_id: pack_id.map(ToOwned::to_owned),
        directory_id: None,
        expected_domains: meta.expected_domains.iter().map(|s| (*s).to_string()).collect(),
    }
}

/// Build the exact 27 default `cn-direct` source targets.
#[must_use]
pub fn default_cn_targets() -> Vec<DynamicSourceTarget> {
    CN_DIRECT_SOURCES
        .iter()
        .map(|m| {
            let is_rss = matches!(
                m.id,
                "chinanews-sport" | "ifanr" | "infoq-cn" | "yystv" | "gcores"
            );
            target_from_static(m, !is_rss, None)
        })
        .collect()
}

/// Build the exact 56 default `global` source targets (27 CN + 5 Global native + 24 Global RSS).
#[must_use]
pub fn default_global_targets() -> Vec<DynamicSourceTarget> {
    let mut out = default_cn_targets();
    for m in GLOBAL_NATIVE_SOURCES.iter().filter(|m| m.default_enabled) {
        out.push(target_from_static(m, true, None));
    }
    for preset in GLOBAL_RSS_PRESETS.iter().filter(|p| p.default_enabled) {
        out.push(DynamicSourceTarget {
            id: preset.id.to_string(),
            label: preset.label.to_string(),
            region: preset.region.to_string(),
            network_tier: preset.network_tier.to_string(),
            category: preset.category,
            time_policy: TimePolicy::SourceDeclared,
            default_enabled: true,
            has_full_text: true,
            endpoint_url: preset.url.to_string(),
            is_native_adapter: false,
            pack_id: None,
            directory_id: None,
            expected_domains: Vec::new(),
        });
    }
    out
}

/// Build all selectable source targets for a given `network_mode` (`"cn-direct"` or `"global"`),
/// optionally merging enabled `pack_ids` (all 11 packs default off) while respecting
/// `disabled_pack_sources` and `enabled_ids` filter.
#[must_use]
pub fn resolve_sync_targets(
    network_mode: &str,
    enabled_ids: Option<&[String]>,
    enabled_pack_ids: &[String],
    disabled_pack_sources: &[String],
) -> Vec<DynamicSourceTarget> {
    let is_global = network_mode == "global";
    let disabled_set: HashSet<&str> = disabled_pack_sources.iter().map(String::as_str).collect();
    let pack_set: HashSet<&str> = enabled_pack_ids.iter().map(String::as_str).collect();

    let mut targets = if is_global {
        default_global_targets()
    } else {
        default_cn_targets()
    };

    // If caller explicitly passed enabled_ids, also include optional native/RSS presets matching them.
    if let Some(ids) = enabled_ids {
        let wanted: HashSet<&str> = ids.iter().map(String::as_str).collect();
        let existing: HashSet<String> = targets.iter().map(|t| t.id.clone()).collect();
        for m in CN_OPTIONAL_NATIVE_SOURCES
            .iter()
            .chain(GLOBAL_NATIVE_SOURCES.iter())
        {
            if wanted.contains(m.id) && !existing.contains(m.id) && (is_global || m.network_tier == "cn-direct") {
                targets.push(target_from_static(m, true, None));
            }
        }
        for preset in CN_RSS_PRESETS.iter().chain(GLOBAL_RSS_PRESETS.iter()) {
            if wanted.contains(preset.id)
                && !existing.contains(preset.id)
                && (is_global || preset.network_tier == "cn-direct")
            {
                targets.push(DynamicSourceTarget {
                    id: preset.id.to_string(),
                    label: preset.label.to_string(),
                    region: preset.region.to_string(),
                    network_tier: preset.network_tier.to_string(),
                    category: preset.category,
                    time_policy: TimePolicy::SourceDeclared,
                    default_enabled: preset.default_enabled,
                    has_full_text: true,
                    endpoint_url: preset.url.to_string(),
                    is_native_adapter: false,
                    pack_id: None,
                    directory_id: None,
                    expected_domains: Vec::new(),
                });
            }
        }
        targets.retain(|t| wanted.contains(t.id.as_str()));
    }

    // Merge enabled source packs (only cn-direct packs in cn-direct mode; never auto-switch tier).
    let mut seen_ids: HashSet<String> = targets.iter().map(|t| t.id.clone()).collect();
    for pack in SOURCE_PACKS {
        if !pack_set.contains(pack.id) {
            continue;
        }
        if !is_global && pack.network_mode != "cn-direct" {
            continue;
        }
        for &adapter_id in pack.adapter_ids {
            if disabled_set.contains(adapter_id) || !seen_ids.insert(adapter_id.to_string()) {
                continue;
            }
            if let Some(meta) = find_native_source(adapter_id) {
                targets.push(target_from_static(meta, true, Some(pack.id)));
            }
        }
        for feed in pack.feeds {
            if disabled_set.contains(feed.id) || !seen_ids.insert(feed.id.to_string()) {
                continue;
            }
            targets.push(DynamicSourceTarget {
                id: feed.id.to_string(),
                label: feed.label.to_string(),
                region: if pack.network_mode == "cn-direct" {
                    "cn".to_string()
                } else {
                    "global".to_string()
                },
                network_tier: pack.network_mode.to_string(),
                category: feed.category,
                time_policy: TimePolicy::SourceDeclared,
                default_enabled: false,
                has_full_text: true,
                endpoint_url: feed.url.to_string(),
                is_native_adapter: false,
                pack_id: Some(pack.id.to_string()),
                directory_id: None,
                expected_domains: Vec::new(),
            });
        }
    }

    targets
}

/// Build the exact 244 probe targets aligned 1:1 with `tests/fixtures/sources-probe.json`:
/// 36 native adapters + 56 RSS presets (8 CN + 48 Global) + 53 pack feeds + 99 directory entries.
#[must_use]
pub fn probe_targets_244() -> Vec<DynamicSourceTarget> {
    let mut out = Vec::with_capacity(244);

    // 22 default CN native adapters (exclude the 5 CN RSS feeds which are counted in CN_RSS_PRESETS)
    for m in CN_DIRECT_SOURCES {
        if matches!(
            m.id,
            "chinanews-sport" | "ifanr" | "infoq-cn" | "yystv" | "gcores"
        ) {
            continue;
        }
        out.push(target_from_static(m, true, None));
    }
    // 7 optional/pack CN native adapters -> 29 CN native total
    for m in CN_OPTIONAL_NATIVE_SOURCES {
        let pid = (m.id == "zhihu_daily").then_some("cn-culture-community");
        out.push(target_from_static(m, true, pid));
    }
    // 7 Global native adapters -> 36 native total
    for m in GLOBAL_NATIVE_SOURCES {
        let pid = match m.id {
            "hf_papers" => Some("ai-research"),
            "polymarket" => Some("macro-markets"),
            _ => None,
        };
        out.push(target_from_static(m, true, pid));
    }
    // 8 CN RSS + 48 Global RSS -> 56 RSS presets
    for p in CN_RSS_PRESETS.iter().chain(GLOBAL_RSS_PRESETS.iter()) {
        out.push(DynamicSourceTarget {
            id: p.id.to_string(),
            label: p.label.to_string(),
            region: p.region.to_string(),
            network_tier: p.network_tier.to_string(),
            category: p.category,
            time_policy: TimePolicy::SourceDeclared,
            default_enabled: p.default_enabled,
            has_full_text: true,
            endpoint_url: p.url.to_string(),
            is_native_adapter: false,
            pack_id: None,
            directory_id: None,
            expected_domains: Vec::new(),
        });
    }
    // 53 pack feeds
    for pack in SOURCE_PACKS {
        for f in pack.feeds {
            out.push(DynamicSourceTarget {
                id: f.id.to_string(),
                label: f.label.to_string(),
                region: if pack.network_mode == "cn-direct" {
                    "cn".to_string()
                } else {
                    "global".to_string()
                },
                network_tier: pack.network_mode.to_string(),
                category: f.category,
                time_policy: TimePolicy::SourceDeclared,
                default_enabled: false,
                has_full_text: true,
                endpoint_url: f.url.to_string(),
                is_native_adapter: false,
                pack_id: Some(pack.id.to_string()),
                directory_id: None,
                expected_domains: Vec::new(),
            });
        }
    }
    // 99 directory entries
    for d in SOURCE_DIRECTORY {
        out.push(DynamicSourceTarget {
            id: format!("dir:{}", d.id),
            label: d.label.to_string(),
            region: if d.network_tier == "cn-direct" {
                "cn".to_string()
            } else {
                "global".to_string()
            },
            network_tier: d.network_tier.to_string(),
            category: d.category,
            time_policy: TimePolicy::SourceDeclared,
            default_enabled: false,
            has_full_text: d.capabilities.contains(&"fulltext"),
            endpoint_url: d.url.to_string(),
            is_native_adapter: false,
            pack_id: d.pack_id.map(ToOwned::to_owned),
            directory_id: Some(d.id.to_string()),
            expected_domains: Vec::new(),
        });
    }
    out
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

async fn dispatch_native_fetch(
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
        // Optional CN native adapters + CN pack adapter
        "gelonghui" => cn_optional::fetch_gelonghui(client, limits, mode).await,
        "eastmoney" => cn_optional::fetch_eastmoney(client, limits, mode).await,
        "chinanews" => cn_optional::fetch_chinanews(client, limits, mode).await,
        "v2ex" => cn_optional::fetch_v2ex(client, limits, mode).await,
        "geekpark" => cn_optional::fetch_geekpark(client, limits, mode).await,
        "smzdm" => cn_optional::fetch_smzdm(client, limits, mode).await,
        "zhihu_daily" => cn_optional::fetch_zhihu_daily(client, limits, mode).await,
        // Global native adapters + Global pack adapters
        "googletrends" => global::fetch_googletrends(client, limits, mode).await,
        "hn" => global::fetch_hn(client, limits, mode).await,
        "github" => global::fetch_github(client, limits, mode).await,
        "producthunt" => global::fetch_producthunt(client, limits, mode).await,
        "anthropic" => global::fetch_anthropic(client, limits, mode).await,
        "hf_papers" => global::fetch_hf_papers(client, limits, mode).await,
        "polymarket" => global::fetch_polymarket(client, limits, mode).await,
        other => Err(IngestError::UnknownSource(other.to_string())),
    }
}

/// Normalize raw items using a [`DynamicSourceTarget`] descriptor.
#[must_use]
pub fn normalize_target_items(
    target: &DynamicSourceTarget,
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
            target.time_policy,
            raw.declared_published_ms,
            raw.declared_updated_ms,
            captured_ms,
            captured_ms,
        );
        let dedup_key = format!(
            "{}|{}|{}",
            target.id,
            raw.external_id.as_deref().unwrap_or(&url),
            title
        );
        let content_hash = sha256_hex(dedup_key.as_bytes());
        let id = format!("src-{}-{}", target.id, &content_hash[..16]);
        let combined_text = format!("{title} {}", raw.excerpt);
        let category = infer_topic_category(&combined_text, target.category);
        let ai_meta = detect_ai_circle_metadata(&combined_text, target.category);
        let raw_payload_json =
            serde_json::to_string(&raw.raw_payload).unwrap_or_else(|_| "{}".to_string());

        out.push(NormalizedFeedItem {
            id,
            content_hash,
            platform: target.id.clone(),
            source_label: target.label.clone(),
            region: target.region.clone(),
            network_tier: target.network_tier.clone(),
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

/// Normalize raw adapter items with strict [`TrustedTimestamp`] provenance.
#[must_use]
pub fn normalize_items(
    meta: &SourceMetadata,
    raw_items: Vec<RawFeedItem>,
    captured_ms: i64,
) -> Vec<NormalizedFeedItem> {
    let target = target_from_static(meta, true, None);
    normalize_target_items(&target, raw_items, captured_ms)
}

/// Fetch one dynamic target (either native adapter or RSS feed) with full error
/// isolation, SSRF protection, domain drift check, and time-policy telemetry.
pub async fn fetch_one_target(
    target: &DynamicSourceTarget,
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> AdapterFetchReport {
    let started = Instant::now();
    let captured_ms = now_unix_ms();

    let fetched = if target.is_native_adapter {
        dispatch_native_fetch(&target.id, client, limits, mode).await
    } else {
        cn_html_rss::fetch_rss_source(
            client,
            &target.endpoint_url,
            None,
            30,
            Some(&target.label),
            limits,
            mode,
        )
        .await
    };

    match fetched {
        Ok((resp, raw_items)) => {
            let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
            let final_url = resp.final_url.as_str().to_string();
            let expected_refs: Vec<&str> =
                target.expected_domains.iter().map(String::as_str).collect();
            let domain_drift = has_domain_drift(&final_url, &expected_refs);
            let items = normalize_target_items(target, raw_items, captured_ms);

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

            let time_policy_valid = match target.time_policy {
                TimePolicy::ObservationOnly => items.iter().all(|item| {
                    item.time_trust == TimeTrust::ObservedOnly && item.published_at_ms.is_none()
                }),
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
                source_id: target.id.clone(),
                label: target.label.clone(),
                category: target.category,
                time_policy: target.time_policy,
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
                source_id: target.id.clone(),
                label: target.label.clone(),
                category: target.category,
                time_policy: target.time_policy,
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

/// Fetch one registered static source by metadata.
pub async fn fetch_one_cn_source(
    meta: &SourceMetadata,
    client: &RoutingClient,
    limits: &FetchLimits,
    mode: RouteMode,
) -> AdapterFetchReport {
    let is_rss = matches!(
        meta.id,
        "chinanews-sport" | "ifanr" | "infoq-cn" | "yystv" | "gcores"
    );
    let target = target_from_static(meta, !is_rss, None);
    fetch_one_target(&target, client, limits, mode).await
}

/// Fetch a list of dynamic targets concurrently with per-source route overrides.
pub async fn fetch_targets_concurrent(
    targets: Vec<DynamicSourceTarget>,
    client: Arc<RoutingClient>,
    limits: FetchLimits,
    default_mode: RouteMode,
    per_source_modes: Arc<HashMap<String, RouteMode>>,
    concurrency: usize,
) -> Vec<AdapterFetchReport> {
    let semaphore = Arc::new(Semaphore::new(concurrency.clamp(1, 16)));
    let mut handles = Vec::with_capacity(targets.len());

    for (index, target) in targets.into_iter().enumerate() {
        let sem = Arc::clone(&semaphore);
        let client = Arc::clone(&client);
        let modes = Arc::clone(&per_source_modes);
        let lim = limits;
        handles.push(tokio::spawn(async move {
            let _permit = sem.acquire_owned().await;
            let mode = modes.get(&target.id).copied().unwrap_or(default_mode);
            let report = fetch_one_target(&target, &client, &lim, mode).await;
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

/// Fetch all 27 default `cn-direct` sources concurrently with a bounded
/// [`Semaphore`], preserving registry order in the returned reports.
pub async fn fetch_all_cn_direct(
    client: Arc<RoutingClient>,
    limits: FetchLimits,
    mode: RouteMode,
    concurrency: usize,
) -> Vec<AdapterFetchReport> {
    fetch_targets_concurrent(
        default_cn_targets(),
        client,
        limits,
        mode,
        Arc::new(HashMap::new()),
        concurrency,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_counts_match_frozen_specification() {
        assert_eq!(CN_DIRECT_SOURCES.len(), 27);
        assert_eq!(default_cn_targets().len(), 27);
        assert_eq!(default_global_targets().len(), 56);
        assert_eq!(SOURCE_PACKS.len(), 11);
        assert_eq!(SOURCE_DIRECTORY.len(), 99);
        assert_eq!(probe_targets_244().len(), 244);
    }

    #[test]
    fn cn_direct_mode_never_leaks_global_packs() {
        let targets = resolve_sync_targets(
            "cn-direct",
            None,
            &["ai-research".to_string(), "cn-tech-indie".to_string()],
            &[],
        );
        assert!(targets.iter().all(|t| t.network_tier == "cn-direct"));
        assert!(targets.iter().any(|t| t.id == "pack-cn-solidot"));
        assert!(!targets.iter().any(|t| t.id == "hf_papers"));
    }
}
