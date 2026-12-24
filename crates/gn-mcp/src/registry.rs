//! Exact 51 Tools (37 read / 11 write / 1 webhook push / 2 AI), 9 Resources,
//! and 7 Prompts registry — 1:1 contract parity with `electron/mcp/tools-registry.ts`
//! and `skills/glassnews-assistant/references/tools-and-cli.md`.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum McpAccessLevel {
    Read,
    Write,
    Webhook,
    Ai,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpToolDef {
    pub name: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub access: McpAccessLevel,
    pub cli: &'static str,
    pub input_schema: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpResourceDef {
    pub uri: &'static str,
    pub name: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub mime_type: &'static str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpPromptArgDef {
    pub name: &'static str,
    pub description: &'static str,
    pub required: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpPromptDef {
    pub name: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub arguments: Vec<McpPromptArgDef>,
}

fn empty_schema() -> Value {
    json!({ "type": "object", "properties": {}, "additionalProperties": false })
}

fn obj_schema(props: Value, required: &[&str]) -> Value {
    if required.is_empty() {
        json!({ "type": "object", "properties": props, "additionalProperties": false })
    } else {
        json!({ "type": "object", "properties": props, "required": required, "additionalProperties": false })
    }
}

/// All 51 GlassNews MCP tools (37 read + 11 write + 1 webhook + 2 AI).
#[must_use]
pub fn mcp_tool_definitions() -> Vec<McpToolDef> {
    vec![
        // --- 12 news read tools ---
        McpToolDef {
            name: "resolve_date_range",
            title: "解析日期范围",
            description: "把自然语言周期（today / yesterday / last_7_days / last_30_days / 自定义起止日期）解析为 ISO 起止时间范围，供后续查询复用。",
            access: McpAccessLevel::Read,
            cli: "resolve-range",
            input_schema: obj_schema(json!({
                "period": { "type": "string", "enum": ["today", "yesterday", "last_7_days", "last_30_days"] },
                "days": { "type": "number" },
                "startDate": { "type": "string" },
                "endDate": { "type": "string" }
            }), &[]),
        },
        McpToolDef {
            name: "get_trending_topics",
            title: "实时热点聚题",
            description: "读取本机 SQLite 中已聚合的实时热点议题，按热度排序，可按分类与时间窗口过滤。",
            access: McpAccessLevel::Read,
            cli: "topics",
            input_schema: obj_schema(json!({
                "limit": { "type": "number" },
                "category": { "type": "string", "enum": ["ai", "hot", "tech", "finance", "society", "culture", "sports"] },
                "hours": { "type": "number" }
            }), &[]),
        },
        McpToolDef {
            name: "get_topic_detail",
            title: "议题详情与多源对照",
            description: "按 topicId 读取议题标题、摘要、热度、温差与全部关联真实信源（含原帖链接）。",
            access: McpAccessLevel::Read,
            cli: "topic",
            input_schema: obj_schema(json!({ "topicId": { "type": "string" } }), &["topicId"]),
        },
        McpToolDef {
            name: "search_news",
            title: "本地全库搜索",
            description: "在本地主题、正文索引与真实信源中执行关键词搜索，零网络零 API Key。",
            access: McpAccessLevel::Read,
            cli: "search",
            input_schema: obj_schema(json!({
                "query": { "type": "string" },
                "limit": { "type": "number" }
            }), &["query"]),
        },
        McpToolDef {
            name: "read_article",
            title: "读取本地干净正文",
            description: "从本地 article_cache 读取已清洗的正文纯文本，不触发任何联网抓取。",
            access: McpAccessLevel::Read,
            cli: "read",
            input_schema: obj_schema(json!({
                "url": { "type": "string" },
                "maxChars": { "type": "number" }
            }), &["url"]),
        },
        McpToolDef {
            name: "translate_text",
            title: "免费直译文本",
            description: "使用零 Key 多路免费直译通道翻译文本，支持 zh-CN / zh-TW / en / ja / ko。",
            access: McpAccessLevel::Read,
            cli: "translate",
            input_schema: obj_schema(json!({
                "text": { "type": "string" },
                "targetLang": { "type": "string", "enum": ["zh-CN", "zh-TW", "en", "ja", "ko"] }
            }), &["text"]),
        },
        McpToolDef {
            name: "get_github_trending",
            title: "GitHub 开源榜单缓存",
            description: "读取本地缓存的 GitHub Trending / 榜单数据，可按语言过滤。",
            access: McpAccessLevel::Read,
            cli: "github",
            input_schema: obj_schema(json!({
                "language": { "type": "string" },
                "limit": { "type": "number" }
            }), &[]),
        },
        McpToolDef {
            name: "get_daily_briefing",
            title: "今日晨报",
            description: "读取本地已生成的每日晨报（默认最新一期；可指定 date YYYY-MM-DD）。",
            access: McpAccessLevel::Read,
            cli: "briefing",
            input_schema: obj_schema(json!({ "date": { "type": "string" } }), &[]),
        },
        McpToolDef {
            name: "list_highlights",
            title: "高亮摘录",
            description: "列出本地保存的高亮摘录与批注（可按文章 URL 过滤）。",
            access: McpAccessLevel::Read,
            cli: "highlights",
            input_schema: obj_schema(json!({
                "url": { "type": "string" },
                "limit": { "type": "number" }
            }), &[]),
        },
        McpToolDef {
            name: "list_watchlist",
            title: "关注与收藏列表",
            description: "读取本地关注追踪议题与已收藏文章摘要。",
            access: McpAccessLevel::Read,
            cli: "watchlist",
            input_schema: obj_schema(json!({ "limit": { "type": "number" } }), &[]),
        },
        McpToolDef {
            name: "get_source_health",
            title: "信源健康状态",
            description: "读取本地记录的适配器与 RSS 信源健康遥测（延迟、错误类型、连续失败次数）。",
            access: McpAccessLevel::Read,
            cli: "health",
            input_schema: empty_schema(),
        },
        McpToolDef {
            name: "list_feeds",
            title: "RSS 订阅列表",
            description: "列出本地已登记的 RSS/Atom 订阅源及启用状态与最近同步结果。",
            access: McpAccessLevel::Read,
            cli: "feeds",
            input_schema: empty_schema(),
        },
        // --- 10 monitoring tools (8 read + 1 webhook + 1 write) ---
        McpToolDef {
            name: "get_topic_timeline",
            title: "议题跨平台扩散时间线",
            description: "读取本机 SQLite 中议题的跨平台扩散时间线：各平台首见时间、扩散顺序、中外时差与来源排名变化序列（零 Key 只读）。",
            access: McpAccessLevel::Read,
            cli: "timeline",
            input_schema: obj_schema(json!({
                "topicId": { "type": "string" },
                "limit": { "type": "number" }
            }), &["topicId"]),
        },
        McpToolDef {
            name: "get_burst_radar",
            title: "24 小时爆发热力榜",
            description: "读取热点爆发热力榜：逐小时新增/飙升/跨平台强度矩阵，以及飙升、新上榜、跨平台扩散、中外时差四类榜单（零 Key 只读）。",
            access: McpAccessLevel::Read,
            cli: "burst",
            input_schema: obj_schema(json!({
                "windowHours": { "type": "number" },
                "category": { "type": "string", "enum": ["ai", "hot", "tech", "finance", "society", "culture", "sports"] },
                "limit": { "type": "number" }
            }), &[]),
        },
        McpToolDef {
            name: "list_rules",
            title: "If-Then 自动化规则",
            description: "列出本地配置的 If-Then 自动化规则（条件、动作、启用状态与本地命中计数；绝不含 Webhook Secret）。",
            access: McpAccessLevel::Read,
            cli: "rules",
            input_schema: empty_schema(),
        },
        McpToolDef {
            name: "list_source_packs",
            title: "可选专业情报源包",
            description: "列出默认关闭的可选专业源包的启用状态、适配器与订阅清单。",
            access: McpAccessLevel::Read,
            cli: "packs",
            input_schema: empty_schema(),
        },
        McpToolDef {
            name: "list_webhook_channels",
            title: "Webhook 推送渠道元数据",
            description: "列出本地已配置的 Webhook 推送渠道元数据（绝不返回 URL、Token 或签名密钥）。",
            access: McpAccessLevel::Read,
            cli: "webhooks",
            input_schema: empty_schema(),
        },
        McpToolDef {
            name: "list_rumors",
            title: "风声与传闻观察室",
            description: "按领域（6 档）与证实状态（5 态）列出本地传闻与信号议题（零 Key 只读，附中立免责声明）。",
            access: McpAccessLevel::Read,
            cli: "rumors",
            input_schema: obj_schema(json!({
                "domain": { "type": "string", "enum": ["all", "tech-ai", "finance-biz", "society", "ent-gossip", "sports", "general"] },
                "status": { "type": "string", "enum": ["all", "unverified", "confirmed", "debunked", "disputed", "market_signal"] },
                "hours": { "type": "number" },
                "search": { "type": "string" },
                "limit": { "type": "number" }
            }), &[]),
        },
        McpToolDef {
            name: "get_topic_provenance",
            title: "议题溯源与创作证据包",
            description: "返回指定议题的结构化证据包：一手出处线索与可信时间线、相似转载折叠组、可核对原句与传闻证实证据链（零 Key 只读）。",
            access: McpAccessLevel::Read,
            cli: "provenance",
            input_schema: obj_schema(json!({ "topicId": { "type": "string" } }), &["topicId"]),
        },
        McpToolDef {
            name: "get_source_quality",
            title: "信源信噪比体检报告",
            description: "基于本地最近 N 天数据统计各信源的相似转载率、一手线索率、故障率与未订阅高频一手域名建议（零 Key 只读）。",
            access: McpAccessLevel::Read,
            cli: "source-quality",
            input_schema: obj_schema(json!({ "days": { "type": "number" } }), &[]),
        },
        McpToolDef {
            name: "send_webhook_digest",
            title: "推送自定义 Webhook 摘要",
            description: "经用户明确确认后，向已配置且启用的 Webhook 渠道发送自定义摘要（受 allowWebhookPush 门控，不接受 URL/Token/Secret）。",
            access: McpAccessLevel::Webhook,
            cli: "push",
            input_schema: obj_schema(json!({
                "channelId": { "type": "string" },
                "title": { "type": "string" },
                "summary": { "type": "string" },
                "items": { "type": "array", "items": { "type": "object", "properties": { "title": { "type": "string" }, "url": { "type": "string" }, "summary": { "type": "string" } }, "required": ["title"], "additionalProperties": false } }
            }), &["channelId", "title"]),
        },
        McpToolDef {
            name: "trigger_sync",
            title: "触发工作台刷新",
            description: "请求桌面端立即执行一次全量热点同步（需桌面运行、allowWrites 开启，并带冷却防刷）。",
            access: McpAccessLevel::Write,
            cli: "sync",
            input_schema: obj_schema(json!({ "networkMode": { "type": "string", "enum": ["cn-direct", "global"] } }), &[]),
        },
        // --- 13 workspace tools (4 write + 2 AI + 7 read) ---
        McpToolDef {
            name: "set_read_state",
            title: "设置已读状态",
            description: "将指定条目键标记为已读或未读（需桌面运行且 allowWrites 开启）。",
            access: McpAccessLevel::Write,
            cli: "read-state",
            input_schema: obj_schema(json!({
                "keys": { "type": "array", "items": { "type": "string" } },
                "read": { "type": "boolean" }
            }), &["keys", "read"]),
        },
        McpToolDef {
            name: "toggle_bookmark",
            title: "切换收藏文章",
            description: "按 URL 切换本地收藏文章（需桌面运行且 allowWrites 开启）。",
            access: McpAccessLevel::Write,
            cli: "bookmark",
            input_schema: obj_schema(json!({
                "url": { "type": "string" },
                "title": { "type": "string" },
                "note": { "type": "string" }
            }), &["url"]),
        },
        McpToolDef {
            name: "manage_rss_feed",
            title: "管理 RSS 订阅",
            description: "新增、移除、启用或停用自定义 RSS 订阅地址（需桌面运行且 allowWrites 开启）。",
            access: McpAccessLevel::Write,
            cli: "feeds-manage",
            input_schema: obj_schema(json!({
                "action": { "type": "string", "enum": ["add", "remove", "enable", "disable"] },
                "url": { "type": "string" },
                "label": { "type": "string" }
            }), &["action", "url"]),
        },
        McpToolDef {
            name: "update_keyword_filters",
            title: "更新关键词过滤",
            description: "更新本地屏蔽词与关心词列表（需桌面运行且 allowWrites 开启）。",
            access: McpAccessLevel::Write,
            cli: "filters",
            input_schema: obj_schema(json!({
                "mutedKeywords": { "type": "array", "items": { "type": "string" } },
                "boostKeywords": { "type": "array", "items": { "type": "string" } }
            }), &[]),
        },
        McpToolDef {
            name: "run_debate",
            title: "多方研判",
            description: "对指定议题触发一次已配置的 BYOK/Ollama 多方研判（需桌面运行、allowAiExecution 开启且用户确认）。",
            access: McpAccessLevel::Ai,
            cli: "debate",
            input_schema: obj_schema(json!({
                "topicId": { "type": "string" },
                "providerId": { "type": "string" }
            }), &["topicId"]),
        },
        McpToolDef {
            name: "run_swarm",
            title: "群体趋势推演",
            description: "对指定议题触发一次已配置模型的趋势推演（输出为「模拟推演 · 非真实发言」，受 allowAiExecution 门控）。",
            access: McpAccessLevel::Ai,
            cli: "swarm",
            input_schema: obj_schema(json!({
                "topicId": { "type": "string" },
                "providerId": { "type": "string" },
                "depth": { "type": "string", "enum": ["quick", "standard", "deep"] }
            }), &["topicId"]),
        },
        McpToolDef {
            name: "list_dossiers",
            title: "选题单列表",
            description: "读取本机 SQLite 中的创作与研究选题单列表。",
            access: McpAccessLevel::Read,
            cli: "dossiers",
            input_schema: obj_schema(json!({
                "status": { "type": "string", "enum": ["all", "inbox", "researching", "drafting", "published"] },
                "targetPlatform": { "type": "string", "enum": ["all", "wechat", "bilibili", "xiaohongshu", "research"] },
                "query": { "type": "string" },
                "limit": { "type": "number" }
            }), &[]),
        },
        McpToolDef {
            name: "get_dossier_packet",
            title: "选题单证据包",
            description: "读取选题单（或单个议题临时聚合）的一手线索时间线、折叠转述统计与风险警示。",
            access: McpAccessLevel::Read,
            cli: "dossier",
            input_schema: obj_schema(json!({
                "dossierId": { "type": "string" },
                "topicId": { "type": "string" }
            }), &[]),
        },
        McpToolDef {
            name: "build_creator_brief",
            title: "生成多平台创作包或学术引文",
            description: "零 AI 确定性生成公众号、B站脚本、小红书图文、研究简报或 5 种标准学术引文。",
            access: McpAccessLevel::Read,
            cli: "brief",
            input_schema: obj_schema(json!({
                "dossierId": { "type": "string" },
                "topicId": { "type": "string" },
                "platform": { "type": "string", "enum": ["wechat", "bilibili", "xiaohongshu", "research"] },
                "format": { "type": "string", "enum": ["markdown", "wechat-html", "csl-json", "bibtex", "ris", "gbt7714", "apa7"] }
            }), &[]),
        },
        McpToolDef {
            name: "ask_local_library",
            title: "本地证据副驾驶（零 AI 问答）",
            description: "零 AI、零 Key、零网络的本地资料库证据合成，返回带 [S1]..[Sn] 引用证据包。",
            access: McpAccessLevel::Read,
            cli: "ask",
            input_schema: obj_schema(json!({
                "query": { "type": "string" },
                "scopeKind": { "type": "string", "enum": ["query", "selection", "topic", "article"] },
                "scopeEntityId": { "type": "string" },
                "scopeUrl": { "type": "string" },
                "selectionText": { "type": "string" }
            }), &["query"]),
        },
        McpToolDef {
            name: "get_topic_coverage",
            title: "议题信源覆盖与盲点条",
            description: "零 AI 确定性计算议题的五维信源覆盖与中性盲点提示。",
            access: McpAccessLevel::Read,
            cli: "coverage",
            input_schema: obj_schema(json!({ "topicId": { "type": "string" } }), &["topicId"]),
        },
        McpToolDef {
            name: "list_web_watches",
            title: "无脚本网页监测源列表",
            description: "列出本机配置的声明式无脚本网页监测源（不含任何凭据）。",
            access: McpAccessLevel::Read,
            cli: "web-watches",
            input_schema: obj_schema(json!({
                "enabledOnly": { "type": "boolean" },
                "limit": { "type": "number" }
            }), &[]),
        },
        McpToolDef {
            name: "list_search_watches",
            title: "主题搜索追踪源列表",
            description: "列出本机配置的主题搜索追踪源（均不返回任何 API Key）。",
            access: McpAccessLevel::Read,
            cli: "search-watches",
            input_schema: obj_schema(json!({
                "provider": { "type": "string", "enum": ["bing-news-rss", "google-news-rss", "custom-rss-template", "tavily", "brave", "deepseek-web", "custom-search-api"] },
                "enabledOnly": { "type": "boolean" },
                "limit": { "type": "number" }
            }), &[]),
        },
        // --- 16 publishing & R21–R23 tools (6 write + 10 read) ---
        McpToolDef {
            name: "save_dossier",
            title: "创建或更新选题单",
            description: "受 allowWrites 门控：创建或更新选题单及关联素材条目。",
            access: McpAccessLevel::Write,
            cli: "dossier-save",
            input_schema: obj_schema(json!({
                "dossierId": { "type": "string" },
                "title": { "type": "string" },
                "angleNote": { "type": "string" },
                "targetPlatform": { "type": "string", "enum": ["wechat", "bilibili", "xiaohongshu", "research"] },
                "status": { "type": "string", "enum": ["inbox", "researching", "drafting", "published"] },
                "tags": { "type": "array", "items": { "type": "string" } },
                "draftMarkdown": { "type": "string" },
                "addTopicIds": { "type": "array", "items": { "type": "string" } }
            }), &[]),
        },
        McpToolDef {
            name: "export_dossier_to_vault",
            title: "导出选题单到本地笔记库",
            description: "受 allowWrites 门控：导出选题单到已绑定本地笔记库 Dossiers 子目录；禁任意路径。",
            access: McpAccessLevel::Write,
            cli: "dossier-export",
            input_schema: obj_schema(json!({
                "dossierId": { "type": "string" },
                "platform": { "type": "string", "enum": ["wechat", "bilibili", "xiaohongshu", "research"] }
            }), &["dossierId"]),
        },
        McpToolDef {
            name: "save_search_watch",
            title: "创建或更新主题搜索追踪源",
            description: "受 allowWrites 门控：创建或更新主题搜索追踪源，严禁传入 API Key 或私网/回环 URL。",
            access: McpAccessLevel::Write,
            cli: "save-search-watch",
            input_schema: obj_schema(json!({
                "feedId": { "type": "string" },
                "name": { "type": "string" },
                "query": { "type": "string" },
                "provider": { "type": "string", "enum": ["bing-news-rss", "google-news-rss", "custom-rss-template", "tavily", "brave", "deepseek-web", "custom-search-api"] },
                "customTemplateUrl": { "type": "string" },
                "excludeTerms": { "type": "array", "items": { "type": "string" } },
                "language": { "type": "string" },
                "freshnessDays": { "type": "number" },
                "category": { "type": "string", "enum": ["ai", "hot", "tech", "finance", "society", "culture", "sports"] },
                "region": { "type": "string", "enum": ["cn", "global"] },
                "enabled": { "type": "boolean" },
                "dailyQuotaLimit": { "type": "number" }
            }), &["name", "query"]),
        },
        McpToolDef {
            name: "list_feed_sync_accounts",
            title: "自托管阅读同步账号列表",
            description: "只读列出 FreshRSS / Miniflux 双向同步账号（绝不返回密码或 Token）。",
            access: McpAccessLevel::Read,
            cli: "feed-sync-accounts",
            input_schema: obj_schema(json!({
                "enabledOnly": { "type": "boolean" },
                "limit": { "type": "number" }
            }), &[]),
        },
        McpToolDef {
            name: "get_reading_stats",
            title: "本地阅读统计",
            description: "只读计算本机 7 天或 30 天阅读量、连续阅读天数、领域与域名分布。",
            access: McpAccessLevel::Read,
            cli: "reading-stats",
            input_schema: obj_schema(json!({ "days": { "type": "number", "enum": [7, 30] } }), &[]),
        },
        McpToolDef {
            name: "generate_weekly_review",
            title: "本地周报复盘",
            description: "只读生成指定 ISO 周的本地情报周报（不落库、零 AI）。",
            access: McpAccessLevel::Read,
            cli: "weekly-review",
            input_schema: obj_schema(json!({
                "weekKey": { "type": "string" },
                "maxTopics": { "type": "number" }
            }), &[]),
        },
        McpToolDef {
            name: "export_briefing_html",
            title: "导出大报 HTML 到本地 Vault",
            description: "受 allowWrites 门控：将晨报/周报/单文导出为自包含零 JS 大报 HTML 到已绑定 Vault Briefings 子目录。",
            access: McpAccessLevel::Write,
            cli: "export-briefing-html",
            input_schema: obj_schema(json!({
                "kind": { "type": "string", "enum": ["daily", "weekly", "article"] },
                "dateKey": { "type": "string" },
                "weekKey": { "type": "string" },
                "topicId": { "type": "string" },
                "articleUrl": { "type": "string" },
                "paperTheme": { "type": "string", "enum": ["studio-white", "ivory-carbon", "newsprint-burgundy", "stone-pine", "charcoal-ink"] },
                "language": { "type": "string", "enum": ["zh-CN", "en-US", "ja-JP", "ko-KR"] },
                "filename": { "type": "string" }
            }), &["kind"]),
        },
        McpToolDef {
            name: "trigger_local_sync",
            title: "触发 Local-First 跨设备同步",
            description: "受 allowWrites 门控：仅使用桌面端已预配置的同步设置触发本地同步，不接受路径/URL/凭据参数。",
            access: McpAccessLevel::Write,
            cli: "local-sync",
            input_schema: empty_schema(),
        },
        McpToolDef {
            name: "get_article_comments",
            title: "文章外部公开评论",
            description: "只读读取指定文章的外部公开评论（默认仅读本地缓存，allowLiveFetch=true 才实时拉取）。",
            access: McpAccessLevel::Read,
            cli: "comments-article",
            input_schema: obj_schema(json!({
                "url": { "type": "string" },
                "allowLiveFetch": { "type": "boolean" },
                "searchHackerNews": { "type": "boolean" },
                "platform": { "type": "string" },
                "limit": { "type": "number" }
            }), &["url"]),
        },
        McpToolDef {
            name: "get_topic_discussions",
            title: "话题外部公开讨论",
            description: "只读读取本地议题关联来源的外部公开讨论（默认仅读本地缓存）。",
            access: McpAccessLevel::Read,
            cli: "comments-topic",
            input_schema: obj_schema(json!({
                "topicId": { "type": "string" },
                "allowLiveFetch": { "type": "boolean" },
                "searchHackerNews": { "type": "boolean" },
                "platform": { "type": "string" },
                "limit": { "type": "number" }
            }), &["topicId"]),
        },
        McpToolDef {
            name: "browse_source_directory",
            title: "精选报刊目录",
            description: "只读浏览/过滤本地静态精选报刊目录（99 条公开 HTTPS 源，纯本地零网络）。",
            access: McpAccessLevel::Read,
            cli: "source-directory",
            input_schema: obj_schema(json!({
                "query": { "type": "string" },
                "tier": { "type": "string", "enum": ["all", "cn-direct", "global"] },
                "category": { "type": "string", "enum": ["all", "ai", "hot", "tech", "finance", "society", "culture", "sports"] },
                "capability": { "type": "string", "enum": ["all", "comments", "podcast", "fulltext", "official"] },
                "language": { "type": "string", "enum": ["all", "zh", "en", "ja", "ko"] },
                "packId": { "type": "string" },
                "limit": { "type": "number" }
            }), &[]),
        },
        McpToolDef {
            name: "get_entity_profile",
            title: "实体 30 天全景档案",
            description: "零 AI 聚合任意实体（中/英/日/韩别名对齐）的 7/30 天全景档案。",
            access: McpAccessLevel::Read,
            cli: "entity-profile",
            input_schema: obj_schema(json!({
                "entity": { "type": "string" },
                "days": { "type": "number", "enum": [7, 30] }
            }), &["entity"]),
        },
        McpToolDef {
            name: "list_reading_history",
            title: "最近阅读历史",
            description: "只读列出本机最近阅读历史（上限 2000 条，绝不进入备份）。",
            access: McpAccessLevel::Read,
            cli: "reading-history",
            input_schema: obj_schema(json!({
                "query": { "type": "string" },
                "limit": { "type": "number" },
                "offset": { "type": "number" }
            }), &[]),
        },
        McpToolDef {
            name: "list_saved_searches",
            title: "已保存检索列表",
            description: "只读列出本机已保存的检索条件。",
            access: McpAccessLevel::Read,
            cli: "saved-searches",
            input_schema: empty_schema(),
        },
        McpToolDef {
            name: "get_diagnostic_summary",
            title: "本机脱敏诊断摘要",
            description: "只读汇总本机 SQLite 健康状态（不含任何密钥、路径或隐私内容）。",
            access: McpAccessLevel::Read,
            cli: "diagnostics",
            input_schema: empty_schema(),
        },
        McpToolDef {
            name: "curate_topic_cluster",
            title: "人工合并/拆分/撤销议题聚类",
            description: "受 allowWrites 门控：人工合并、拆分或撤销议题聚类纠偏。",
            access: McpAccessLevel::Write,
            cli: "curate",
            input_schema: obj_schema(json!({
                "action": { "type": "string", "enum": ["merge", "split", "revert"] },
                "sourceTopicId": { "type": "string" },
                "targetTopicId": { "type": "string" },
                "reason": { "type": "string" },
                "topicId": { "type": "string" },
                "sourceId": { "type": "string" },
                "newHeadline": { "type": "string" },
                "overrideId": { "type": "string" }
            }), &["action"]),
        },
    ]
}

/// All 9 GlassNews MCP resources.
#[must_use]
pub fn mcp_resource_definitions() -> Vec<McpResourceDef> {
    vec![
        McpResourceDef {
            uri: "glassnews://status",
            name: "status",
            title: "GlassNews 本地状态",
            description: "数据库 schema 版本、议题与信源计数、以及只读/写/AI 门控开关状态（不含任何密钥或令牌）。",
            mime_type: "application/json",
        },
        McpResourceDef {
            uri: "glassnews://sources",
            name: "sources",
            title: "信源与订阅概览",
            description: "适配器与 RSS 订阅的健康状态与清单。",
            mime_type: "application/json",
        },
        McpResourceDef {
            uri: "glassnews://briefing/today",
            name: "briefing/today",
            title: "今日晨报",
            description: "最新一期本地晨报内容（无晨报时返回 null 与说明）。",
            mime_type: "application/json",
        },
        McpResourceDef {
            uri: "glassnews://filters",
            name: "filters",
            title: "关键词过滤与专题",
            description: "当前本地屏蔽词、关心词与自定义专题规则。",
            mime_type: "application/json",
        },
        McpResourceDef {
            uri: "glassnews://dossiers",
            name: "dossiers",
            title: "选题单工作台概览",
            description: "当前本机保存的创作与研究选题单列表及素材统计。",
            mime_type: "application/json",
        },
        McpResourceDef {
            uri: "glassnews://watches",
            name: "watches",
            title: "网页监测与主题搜索源概览",
            description: "本机配置的声明式无脚本网页监测源与主题搜索追踪源清单、配额与健康状态（不含任何密钥）。",
            mime_type: "application/json",
        },
        McpResourceDef {
            uri: "glassnews://reading-stats",
            name: "reading-stats",
            title: "本地阅读统计概览",
            description: "本机最近 7 天阅读量、连续阅读天数、领域与域名分布、高频阅读源与高噪零点击源（纯本地统计，不含任何凭据）。",
            mime_type: "application/json",
        },
        McpResourceDef {
            uri: "glassnews://source-directory",
            name: "source-directory",
            title: "精选报刊目录",
            description: "本地静态只读精选报刊目录（99 条经实网只读探针校验的公开 HTTPS 源；零网络、不含任何凭据）。",
            mime_type: "application/json",
        },
        McpResourceDef {
            uri: "glassnews://entities",
            name: "entities",
            title: "实体本体候选索引",
            description: "本机 Zero-AI 双语句实体本体候选（中/英/日/韩别名对齐）索引；配合 get_entity_profile 查询任意实体的 7/30 天全景档案。",
            mime_type: "application/json",
        },
    ]
}

/// All 7 GlassNews MCP prompts.
#[must_use]
pub fn mcp_prompt_definitions() -> Vec<McpPromptDef> {
    vec![
        McpPromptDef {
            name: "wechat_article",
            title: "微信公众号深度长文创作提示词",
            description: "基于选题单或议题真实证据包，生成遵循 [n] 尾注编号、无外链 <a> 标签、严守时间诚实与传闻提示的公众号长文写作指令。",
            arguments: vec![
                McpPromptArgDef { name: "dossierId", description: "选题单 ID（与 topicId 二选一）", required: false },
                McpPromptArgDef { name: "topicId", description: "议题 ID（与 dossierId 二选一）", required: false },
            ],
        },
        McpPromptDef {
            name: "bilibili_script",
            title: "B站视频脚本与分镜创作提示词",
            description: "基于真实证据包，生成含 15 秒 Hook、两栏口播/画面分镜表、00:00 章节时间戳与置顶评论出处清单的 B 站视频脚本指令。",
            arguments: vec![
                McpPromptArgDef { name: "dossierId", description: "选题单 ID（与 topicId 二选一）", required: false },
                McpPromptArgDef { name: "topicId", description: "议题 ID（与 dossierId 二选一）", required: false },
            ],
        },
        McpPromptDef {
            name: "xiaohongshu_cards",
            title: "小红书图文与信息图卡创作提示词",
            description: "基于真实证据包，生成 3 个备选标题、短段正文、话题标签与透明来源尾注的小红书图文写作指令。",
            arguments: vec![
                McpPromptArgDef { name: "dossierId", description: "选题单 ID（与 topicId 二选一）", required: false },
                McpPromptArgDef { name: "topicId", description: "议题 ID（与 dossierId 二选一）", required: false },
            ],
        },
        McpPromptDef {
            name: "fact_check_dossier",
            title: "选题单事实核查与发布前审稿提示词",
            description: "逐条对照选题单证据包核查草稿中的数字、日期、引用编号、未知发布时间与未证实/已辟谣风险提示。",
            arguments: vec![
                McpPromptArgDef { name: "dossierId", description: "选题单 ID（与 topicId 二选一）", required: false },
                McpPromptArgDef { name: "topicId", description: "议题 ID（与 dossierId 二选一）", required: false },
            ],
        },
        McpPromptDef {
            name: "blindspot_analysis",
            title: "信源覆盖盲点分析提示词",
            description: "基于议题的五维信源覆盖结构与中性盲点提示，生成进一步交叉核对与补源的编辑建议指令。",
            arguments: vec![McpPromptArgDef { name: "topicId", description: "议题 ID", required: true }],
        },
        McpPromptDef {
            name: "weekly_intelligence_review",
            title: "一周情报复盘与选题规划提示词",
            description: "基于本地周报生成周度情报复盘与下周选题规划的编辑指令；所有事实必须回溯到周报中的真实议题与来源。",
            arguments: vec![McpPromptArgDef { name: "weekKey", description: "ISO 周键（YYYY-Www）", required: false }],
        },
        McpPromptDef {
            name: "entity_30d_brief",
            title: "实体 30 天全景简报提示词",
            description: "基于实体 30 天全景档案生成实体情报简报的编辑指令。",
            arguments: vec![
                McpPromptArgDef { name: "entity", description: "实体名称（中/英/日/韩）", required: true },
                McpPromptArgDef { name: "days", description: "统计窗口天数（7 或 30，默认 30）", required: false },
            ],
        },
    ]
}

#[must_use]
pub fn find_tool_def(name: &str) -> Option<McpToolDef> {
    mcp_tool_definitions().into_iter().find(|t| t.name == name)
}

#[must_use]
pub fn find_prompt_def(name: &str) -> Option<McpPromptDef> {
    mcp_prompt_definitions().into_iter().find(|p| p.name == name)
}
