export type McpAccessLevel = 'read' | 'write' | 'webhook' | 'ai'

export interface McpToolDefinition {
  name: string
  title: string
  description: string
  access: McpAccessLevel
  cli?: string
  inputSchema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
    additionalProperties: boolean
  }
}

export interface McpResourceDefinition {
  uri: string
  name: string
  title: string
  description: string
  mimeType: string
}

export interface McpPromptArgumentDefinition {
  name: string
  description: string
  required?: boolean
}

export interface McpPromptDefinition {
  name: string
  title: string
  description: string
  arguments: McpPromptArgumentDefinition[]
}

export const MCP_TOOL_DEFINITIONS: McpToolDefinition[] = [
  {
    name: 'resolve_date_range',
    title: '解析日期范围',
    description: '把自然语言周期（today / yesterday / last_7_days / last_30_days / 自定义起止日期）解析为 ISO 起止时间范围，供后续查询复用。',
    access: 'read',
    cli: 'resolve-range',
    inputSchema: {
      type: 'object',
      properties: {
        period: { type: 'string', enum: ['today', 'yesterday', 'last_7_days', 'last_30_days'], description: '预设周期' },
        days: { type: 'number', description: '最近 N 天（1-365）' },
        startDate: { type: 'string', description: '起始日期 YYYY-MM-DD 或 ISO 时间' },
        endDate: { type: 'string', description: '结束日期 YYYY-MM-DD 或 ISO 时间' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_trending_topics',
    title: '实时热点聚题',
    description: '读取本机 SQLite 中已聚合的实时热点议题，按热度排序，可按分类与时间窗口过滤。',
    access: 'read',
    cli: 'topics',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '返回条数（1-50，默认 10）' },
        category: { type: 'string', enum: ['ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'], description: '分类过滤' },
        hours: { type: 'number', description: '仅返回最近 N 小时内更新的议题' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_topic_detail',
    title: '议题详情与多源对照',
    description: '按 topicId 读取议题标题、摘要、热度、温差与全部关联真实信源（含原帖链接）。',
    access: 'read',
    cli: 'topic',
    inputSchema: {
      type: 'object',
      properties: {
        topicId: { type: 'string', description: '议题 ID' },
      },
      required: ['topicId'],
      additionalProperties: false,
    },
  },
  {
    name: 'search_news',
    title: '本地全库搜索',
    description: '在本地主题、正文索引与真实信源中执行关键词搜索，零网络零 API Key。',
    access: 'read',
    cli: 'search',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '搜索关键词' },
        limit: { type: 'number', description: '返回条数（1-50，默认 10）' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_article',
    title: '读取本地干净正文',
    description: '从本地 article_cache 读取已清洗的正文纯文本，不触发任何联网抓取。',
    access: 'read',
    cli: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '文章原始 URL' },
        maxChars: { type: 'number', description: '正文截断字符数（默认 6000，最大 20000）' },
      },
      required: ['url'],
      additionalProperties: false,
    },
  },
  {
    name: 'translate_text',
    title: '免费直译文本',
    description: '使用零 Key 多路免费直译通道翻译文本，支持 zh-CN / zh-TW / en / ja / ko。',
    access: 'read',
    cli: 'translate',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '待翻译文本' },
        targetLang: { type: 'string', enum: ['zh-CN', 'zh-TW', 'en', 'ja', 'ko'], description: '目标语言，默认 zh-CN' },
      },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_github_trending',
    title: 'GitHub 开源榜单缓存',
    description: '读取本地缓存的 GitHub Trending / 榜单数据，可按语言过滤。',
    access: 'read',
    cli: 'github',
    inputSchema: {
      type: 'object',
      properties: {
        language: { type: 'string', description: '按仓库主语言过滤' },
        limit: { type: 'number', description: '返回条数（1-50，默认 10）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_daily_briefing',
    title: '今日晨报',
    description: '读取本地已生成的每日晨报（默认最新一期；可指定 date YYYY-MM-DD）。',
    access: 'read',
    cli: 'briefing',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'date_key YYYY-MM-DD，缺省取最新一期' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_highlights',
    title: '高亮摘录',
    description: '列出本地保存的高亮摘录与批注（可按文章 URL 过滤）。',
    access: 'read',
    cli: 'highlights',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '按文章 URL 过滤' },
        limit: { type: 'number', description: '返回条数（1-100，默认 20）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_watchlist',
    title: '关注与收藏列表',
    description: '读取本地关注追踪议题与已收藏文章摘要。',
    access: 'read',
    cli: 'watchlist',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '返回条数（1-100，默认 20）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_source_health',
    title: '信源健康状态',
    description: '读取本地记录的适配器与 RSS 信源健康遥测（延迟、错误类型、连续失败次数）。',
    access: 'read',
    cli: 'health',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'list_feeds',
    title: 'RSS 订阅列表',
    description: '列出本地已登记的 RSS/Atom 订阅源及启用状态与最近同步结果。',
    access: 'read',
    cli: 'feeds',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_topic_timeline',
    title: '议题跨平台扩散时间线',
    description: '读取本机 SQLite 中议题的跨平台扩散时间线：各平台首见时间、扩散顺序、中外时差与来源排名变化序列（零 Key 只读）。',
    access: 'read',
    cli: 'timeline',
    inputSchema: {
      type: 'object',
      properties: {
        topicId: { type: 'string', description: '议题 ID' },
        limit: { type: 'number', description: '返回扩散节点与排名历史点数（1-50，默认 12）' },
      },
      required: ['topicId'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_burst_radar',
    title: '24 小时爆发热力榜',
    description: '读取热点爆发热力榜：逐小时新增/飙升/跨平台强度矩阵，以及飙升、新上榜、跨平台扩散、中外时差四类榜单（零 Key 只读）。',
    access: 'read',
    cli: 'burst',
    inputSchema: {
      type: 'object',
      properties: {
        windowHours: { type: 'number', description: '回看窗口小时数（1-72，默认 24）' },
        category: { type: 'string', enum: ['ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'], description: '分类过滤' },
        limit: { type: 'number', description: '每个榜单返回条数（1-20，默认 10）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_rules',
    title: 'If-Then 自动化规则',
    description: '列出本地配置的 If-Then 自动化规则（条件、动作、启用状态与本地命中计数；绝不含 Webhook Secret）。',
    access: 'read',
    cli: 'rules',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'list_source_packs',
    title: '可选专业情报源包',
    description: '列出 5 套默认关闭的可选专业源包（AI 论文、宏观与预测市场、工程安全、日韩热榜、传闻与核查信号）的启用状态、适配器与订阅清单。',
    access: 'read',
    cli: 'packs',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'list_webhook_channels',
    title: 'Webhook 推送渠道元数据',
    description: '列出本地已配置的 Webhook 推送渠道元数据（名称、类型、启用状态、触发开关、掩码地址与最近投递统计；绝不返回 URL、Token 或签名密钥）。',
    access: 'read',
    cli: 'webhooks',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'list_rumors',
    title: '风声与传闻观察室',
    description: '按领域（6 档）与证实状态（5 态）列出本地传闻与信号议题、来源链接及传闻→实锤/辟谣状态跃迁摘要（零 Key 只读，附中立免责声明）。',
    access: 'read',
    cli: 'rumors',
    inputSchema: {
      type: 'object',
      properties: {
        domain: {
          type: 'string',
          enum: ['all', 'tech-ai', 'finance-biz', 'society', 'ent-gossip', 'sports', 'general'],
          description: '领域过滤（默认 all）',
        },
        status: {
          type: 'string',
          enum: ['all', 'unverified', 'confirmed', 'debunked', 'disputed', 'market_signal'],
          description: '证实状态过滤（默认 all）',
        },
        hours: { type: 'number', description: '回看窗口小时数（1-720，默认 168）' },
        search: { type: 'string', description: '标题或摘要关键词过滤' },
        limit: { type: 'number', description: '返回条数上限（1-100，默认 30）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_topic_provenance',
    title: '议题溯源与创作证据包',
    description: '返回指定议题的结构化证据包：一手出处线索与可信时间线、相似转载折叠组、可核对原句/多方观点对照与传闻证实证据链（零 Key 只读）。',
    access: 'read',
    cli: 'provenance',
    inputSchema: {
      type: 'object',
      properties: {
        topicId: { type: 'string', description: '议题 ID' },
      },
      required: ['topicId'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_source_quality',
    title: '信源信噪比体检报告',
    description: '基于本地最近 N 天数据统计各信源的相似转载率、一手线索率、传闻实锤/辟谣数、故障率与未订阅高频一手域名建议（零 Key 只读）。',
    access: 'read',
    cli: 'source-quality',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'number', description: '统计天数窗口（1-90，默认 30）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'send_webhook_digest',
    title: '推送自定义 Webhook 摘要',
    description: '经用户明确确认后，向已配置且启用的 Webhook 渠道发送一条自定义摘要（仅接受 channelId/title/summary/items，不接受 URL/Token/Secret）。受 agentApi.allowWebhookPush 门控（默认关闭），需要桌面端运行，受 15 秒速率限制并写入本地 webhook_deliveries 审计。',
    access: 'webhook',
    cli: 'push',
    inputSchema: {
      type: 'object',
      properties: {
        channelId: { type: 'string', description: '已配置且启用的推送渠道 ID' },
        title: { type: 'string', description: '摘要标题（纯文本，最多 200 字符）' },
        summary: { type: 'string', description: '可选摘要说明（最多 800 字符）' },
        items: {
          type: 'array',
          description: '最多 8 条摘要条目（每项仅接受 title/url/summary）',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: '条目标题' },
              url: { type: 'string', description: '可选原文链接（仅 http/https）' },
              summary: { type: 'string', description: '可选条目摘要' },
            },
            required: ['title'],
            additionalProperties: false,
          },
        },
      },
      required: ['channelId', 'title'],
      additionalProperties: false,
    },
  },
  {
    name: 'trigger_sync',
    title: '触发工作台刷新',
    description: '请求桌面端立即执行一次全量热点同步（需桌面运行、allowWrites 开启，并带冷却防刷）。',
    access: 'write',
    cli: 'sync',
    inputSchema: {
      type: 'object',
      properties: {
        networkMode: { type: 'string', enum: ['cn-direct', 'global'], description: '本次同步网络模式' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'set_read_state',
    title: '设置已读状态',
    description: '将指定条目键标记为已读或未读（需桌面运行且 allowWrites 开启）。',
    access: 'write',
    cli: 'read-state',
    inputSchema: {
      type: 'object',
      properties: {
        keys: { type: 'array', items: { type: 'string' }, description: '条目键列表' },
        read: { type: 'boolean', description: 'true 标记已读，false 标记未读' },
      },
      required: ['keys', 'read'],
      additionalProperties: false,
    },
  },
  {
    name: 'toggle_bookmark',
    title: '切换收藏文章',
    description: '按 URL 切换本地收藏文章（已收藏则移除，未收藏则添加；需桌面运行且 allowWrites 开启）。',
    access: 'write',
    cli: 'bookmark',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '文章 URL' },
        title: { type: 'string', description: '文章标题（新增收藏时使用）' },
        note: { type: 'string', description: '可选笔记' },
      },
      required: ['url'],
      additionalProperties: false,
    },
  },
  {
    name: 'manage_rss_feed',
    title: '管理 RSS 订阅',
    description: '新增、移除、启用或停用自定义 RSS 订阅地址（需桌面运行且 allowWrites 开启）。',
    access: 'write',
    cli: 'feeds-manage',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'remove', 'enable', 'disable'] },
        url: { type: 'string', description: 'http/https RSS 地址' },
        label: { type: 'string', description: '可选名称' },
      },
      required: ['action', 'url'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_keyword_filters',
    title: '更新关键词过滤',
    description: '更新本地屏蔽词与关心词列表（需桌面运行且 allowWrites 开启）。',
    access: 'write',
    cli: 'filters',
    inputSchema: {
      type: 'object',
      properties: {
        mutedKeywords: { type: 'array', items: { type: 'string' }, description: '屏蔽关键词' },
        boostKeywords: { type: 'array', items: { type: 'string' }, description: '关心词置顶列表' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'run_debate',
    title: '多方研判',
    description: '对指定议题触发一次已配置的 BYOK/Ollama 多方研判（需桌面运行、allowAiExecution 开启且用户确认付费/本地模型调用）。',
    access: 'ai',
    cli: 'debate',
    inputSchema: {
      type: 'object',
      properties: {
        topicId: { type: 'string', description: '议题 ID' },
        providerId: { type: 'string', description: '可选模型服务 ID，缺省用配置槽位' },
      },
      required: ['topicId'],
      additionalProperties: false,
    },
  },
  {
    name: 'run_swarm',
    title: '群体趋势推演',
    description: '对指定议题触发一次已配置模型的趋势推演（输出为「模拟推演 · 非真实发言」，受 allowAiExecution 门控与用户确认约束）。',
    access: 'ai',
    cli: 'swarm',
    inputSchema: {
      type: 'object',
      properties: {
        topicId: { type: 'string', description: '议题 ID' },
        providerId: { type: 'string', description: '可选模型服务 ID，缺省用配置槽位' },
        depth: { type: 'string', enum: ['quick', 'standard', 'deep'], description: '推演深度' },
      },
      required: ['topicId'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_dossiers',
    title: '选题单列表',
    description: '读取本机 SQLite 中的创作与研究选题单列表，可按状态、目标平台与关键词过滤。',
    access: 'read',
    cli: 'dossiers',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['all', 'inbox', 'researching', 'drafting', 'published'], description: '选题状态过滤' },
        targetPlatform: { type: 'string', enum: ['all', 'wechat', 'bilibili', 'xiaohongshu', 'research'], description: '目标平台过滤' },
        query: { type: 'string', description: '按标题或标签过滤' },
        limit: { type: 'number', description: '返回条数（1-100，默认 30）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_dossier_packet',
    title: '选题单证据包',
    description: '读取选题单（或单个议题临时聚合）的一手线索时间线、折叠转述统计、可核对数字与原句、划词摘录、笔记及传闻/辟谣风险警示。',
    access: 'read',
    cli: 'dossier',
    inputSchema: {
      type: 'object',
      properties: {
        dossierId: { type: 'string', description: '选题单 ID（与 topicId 二选一）' },
        topicId: { type: 'string', description: '议题 ID（未建选题单时直接临时拼装证据包）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'build_creator_brief',
    title: '生成多平台创作包或学术引文',
    description: '零 AI 确定性生成公众号（Markdown / 无外链富文本 HTML）、B站脚本、小红书图文、研究简报或 5 种标准学术引文（CSL-JSON/BibTeX/RIS/GB/T 7714/APA 7）。',
    access: 'read',
    cli: 'brief',
    inputSchema: {
      type: 'object',
      properties: {
        dossierId: { type: 'string', description: '选题单 ID（与 topicId 二选一）' },
        topicId: { type: 'string', description: '议题 ID（临时生成创作包）' },
        platform: { type: 'string', enum: ['wechat', 'bilibili', 'xiaohongshu', 'research'], description: '目标创作平台，默认取选题单配置或 research' },
        format: {
          type: 'string',
          enum: ['markdown', 'wechat-html', 'csl-json', 'bibtex', 'ris', 'gbt7714', 'apa7'],
          description: '输出格式，默认 markdown',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'ask_local_library',
    title: '本地证据副驾驶（零 AI 问答）',
    description: '零 AI、零 Key、零网络的本地资料库证据合成：聚合 FTS5 搜索索引、报道版本差异、溯源/传闻状态与划词摘录，返回带 [S1]..[Sn] 可跳转引用的结构化证据包、时间线摘要与传闻/未知时间诚实提示。',
    access: 'read',
    cli: 'ask',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '要查证的问题或关键词' },
        scopeKind: { type: 'string', enum: ['query', 'selection', 'topic', 'article'], description: '问答范围（缺省按 scopeEntityId/scopeUrl/selectionText 推断）' },
        scopeEntityId: { type: 'string', description: 'scopeKind=topic 时的议题 ID' },
        scopeUrl: { type: 'string', description: 'scopeKind=article 时的文章 URL' },
        selectionText: { type: 'string', description: '当前选中的正文片段（最多 2000 字符）' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_topic_coverage',
    title: '议题信源覆盖与盲点条',
    description: '零 AI 确定性计算议题的五维信源覆盖（一手/官方、国内主流/财经、中文热榜/社交、科技/开发社区、海外媒体）与中性盲点提示，基于去重相似转载后的独立来源，不含任何政治立场标签。',
    access: 'read',
    cli: 'coverage',
    inputSchema: {
      type: 'object',
      properties: {
        topicId: { type: 'string', description: '议题 ID' },
      },
      required: ['topicId'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_web_watches',
    title: '无脚本网页监测源列表',
    description: '列出本机配置的声明式无脚本网页监测源（页面地址、CSS 选择器、启用状态、健康遥测与最近同步结果；零 Key 只读，不含任何凭据）。',
    access: 'read',
    cli: 'web-watches',
    inputSchema: {
      type: 'object',
      properties: {
        enabledOnly: { type: 'boolean', description: '仅返回已启用的监测源' },
        limit: { type: 'number', description: '返回条数（1-100，默认 50）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_search_watches',
    title: '主题搜索追踪源列表',
    description: '列出本机配置的主题搜索追踪源（提供方、关键词、排除词、启用状态、每日配额用量与最近同步结果；零 Key 提供方与可选 BYOK 提供方均不返回任何 API Key）。',
    access: 'read',
    cli: 'search-watches',
    inputSchema: {
      type: 'object',
      properties: {
        provider: {
          type: 'string',
          enum: ['bing-news-rss', 'google-news-rss', 'custom-rss-template', 'tavily', 'brave', 'deepseek-web', 'custom-search-api'],
          description: '按搜索提供方过滤',
        },
        enabledOnly: { type: 'boolean', description: '仅返回已启用的搜索追踪源' },
        limit: { type: 'number', description: '返回条数（1-100，默认 50）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'save_dossier',
    title: '创建或更新选题单',
    description: '受 allowWrites 门控：创建新选题单或更新已有选题单的标题、角度笔记、状态、目标平台、草稿正文或追加素材条目。',
    access: 'write',
    cli: 'dossier-save',
    inputSchema: {
      type: 'object',
      properties: {
        dossierId: { type: 'string', description: '已有选题单 ID；省略时创建新选题单' },
        title: { type: 'string', description: '选题单标题（创建时必填）' },
        angleNote: { type: 'string', description: '切入角度与编辑笔记' },
        targetPlatform: { type: 'string', enum: ['wechat', 'bilibili', 'xiaohongshu', 'research'], description: '目标平台' },
        status: { type: 'string', enum: ['inbox', 'researching', 'drafting', 'published'], description: '状态' },
        tags: { type: 'array', items: { type: 'string' }, description: '标签列表' },
        draftMarkdown: { type: 'string', description: '草稿正文 Markdown' },
        addTopicIds: { type: 'array', items: { type: 'string' }, description: '要追加关联的议题 ID 列表' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'export_dossier_to_vault',
    title: '导出选题单到本地笔记库',
    description: '受 allowWrites 门控：将指定选题单导出到用户在桌面端已绑定的本地笔记库（Obsidian/Logseq/Vault）Dossiers 子目录；禁止传入任意文件系统路径。',
    access: 'write',
    cli: 'dossier-export',
    inputSchema: {
      type: 'object',
      properties: {
        dossierId: { type: 'string', description: '选题单 ID' },
        platform: { type: 'string', enum: ['wechat', 'bilibili', 'xiaohongshu', 'research'], description: '导出所用模板平台，默认 research' },
      },
      required: ['dossierId'],
      additionalProperties: false,
    },
  },
  {
    name: 'save_search_watch',
    title: '创建或更新主题搜索追踪源',
    description: '受 allowWrites 门控：创建或更新一条主题搜索追踪源（默认零 Key 的 bing-news-rss；BYOK 提供方需用户在桌面端设置页另行配置 Key）。严禁传入 API Key、Bearer Token 或私网/回环 URL。',
    access: 'write',
    cli: 'save-search-watch',
    inputSchema: {
      type: 'object',
      properties: {
        feedId: { type: 'string', description: '已有搜索追踪源 ID；省略时创建新源' },
        name: { type: 'string', description: '追踪源名称' },
        query: { type: 'string', description: '搜索关键词' },
        provider: {
          type: 'string',
          enum: ['bing-news-rss', 'google-news-rss', 'custom-rss-template', 'tavily', 'brave', 'deepseek-web', 'custom-search-api'],
          description: '搜索提供方，默认 bing-news-rss',
        },
        customTemplateUrl: { type: 'string', description: '仅 custom-rss-template 使用的公网 http/https 模板地址，必须包含 {query}' },
        excludeTerms: { type: 'array', items: { type: 'string' }, description: '排除词列表' },
        language: { type: 'string', description: '语言代码（如 zh-CN / en）' },
        freshnessDays: { type: 'number', description: '回看新鲜度天数（1-30，默认 7）' },
        category: { type: 'string', enum: ['ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'], description: '分类' },
        region: { type: 'string', enum: ['cn', 'global'], description: '区域（cn 或 global）' },
        enabled: { type: 'boolean', description: '是否启用' },
        dailyQuotaLimit: { type: 'number', description: '每日请求配额硬上限（1-200）' },
      },
      required: ['name', 'query'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_feed_sync_accounts',
    title: '自托管阅读同步账号列表',
    description: '只读列出本机配置的 FreshRSS / Miniflux 双向同步账号（服务地址、用户名、启用状态、最近同步与错误摘要、冷却时间、条目计数）；绝不返回密码、API Token 或任何凭据。',
    access: 'read',
    cli: 'feed-sync-accounts',
    inputSchema: {
      type: 'object',
      properties: {
        enabledOnly: { type: 'boolean', description: '仅返回已启用的账号' },
        limit: { type: 'number', description: '返回条数（1-100，默认 50）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_reading_stats',
    title: '本地阅读统计',
    description: '只读计算本机 7 天或 30 天阅读量、连续阅读天数、领域与域名分布、高频阅读源与高噪零点击源（纯本地 SQLite，零网络、零 AI）。',
    access: 'read',
    cli: 'reading-stats',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'number', enum: [7, 30], description: '统计窗口天数（7 或 30，默认 7）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'generate_weekly_review',
    title: '本地周报复盘',
    description: '只读生成指定 ISO 周（YYYY-Www，默认本周）的本地情报周报：本周热点、重要变化、阅读统计、选题单进展与信源健康；不落库、不调用任何 AI 模型。',
    access: 'read',
    cli: 'weekly-review',
    inputSchema: {
      type: 'object',
      properties: {
        weekKey: { type: 'string', description: 'ISO 周键（YYYY-Www，如 2026-W51）；省略时为本周' },
        maxTopics: { type: 'number', description: '重点议题条数（3-20，默认 10）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'export_briefing_html',
    title: '导出大报 HTML 到本地 Vault',
    description: '受 allowWrites 门控：将本地晨报 / 周报 / 单文导出为自包含大报 HTML（零脚本、零远程资源），仅写入桌面端已绑定的本地 Vault 安全子目录（Briefings）；禁止传入任意文件系统路径。',
    access: 'write',
    cli: 'export-briefing-html',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['daily', 'weekly', 'article'], description: '导出类型：daily 晨报 / weekly 周报 / article 单文' },
        dateKey: { type: 'string', description: '晨报日期 YYYY-MM-DD（kind=daily 可选）' },
        weekKey: { type: 'string', description: '周报 ISO 周键 YYYY-Www（kind=weekly 可选）' },
        topicId: { type: 'string', description: '议题 ID（kind=article 可选）' },
        articleUrl: { type: 'string', description: '本地已缓存文章 URL（kind=article 可选）' },
        paperTheme: { type: 'string', enum: ['studio-white', 'ivory-carbon', 'newsprint-burgundy', 'stone-pine', 'charcoal-ink'], description: '大报纸面主题' },
        language: { type: 'string', enum: ['zh-CN', 'en-US', 'ja-JP', 'ko-KR'], description: '导出语言' },
        filename: { type: 'string', description: '可选文件名（仅文件名，不含路径分隔符，自动清洗）' },
      },
      required: ['kind'],
      additionalProperties: false,
    },
  },
  {
    name: 'trigger_local_sync',
    title: '触发 Local-First 跨设备同步',
    description: '受 allowWrites 门控：仅使用桌面端已预先配置好的同步文件夹或 WebDAV 配置触发一次端到端加密本地同步；不接受任何路径、URL、口令或凭据参数。',
    access: 'write',
    cli: 'local-sync',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_article_comments',
    title: '文章外部公开评论',
    description: '只读读取指定文章的外部真实网友公开评论：默认只读本地评论缓存（allowLiveFetch 默认 false，零网络）；显式传 allowLiveFetch=true 时才按需向公开评论接口实时拉取（SSRF 护栏、≤8s、≤1.5MB，不读取 Cookie、不绕过登录墙）。返回脱敏后的评论、来源健康摘要、登录墙/限流等诚实提示与免责声明。',
    access: 'read',
    cli: 'comments-article',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '文章公网 http/https URL' },
        allowLiveFetch: { type: 'boolean', description: '是否允许实时拉取公网公开评论（默认 false，仅读本地缓存）' },
        searchHackerNews: { type: 'boolean', description: '是否额外按需检索 Hacker News 公开讨论（默认 false）' },
        platform: { type: 'string', description: '按评论来源平台过滤返回评论（如 v2ex / hackernews / github，非目标来源平台提示）' },
        limit: { type: 'number', description: '返回评论条数上限（1-120，默认 50）' },
      },
      required: ['url'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_topic_discussions',
    title: '话题外部公开讨论',
    description: '只读读取本地议题关联来源的外部真实网友公开讨论：默认只读本地评论缓存（allowLiveFetch 默认 false，零网络）；显式传 allowLiveFetch=true 时才按需实时拉取公开评论。返回评论、来源健康摘要、登录墙/限流提示与免责声明，绝不读取 Cookie 或绕过登录墙。',
    access: 'read',
    cli: 'comments-topic',
    inputSchema: {
      type: 'object',
      properties: {
        topicId: { type: 'string', description: '本地议题 ID' },
        allowLiveFetch: { type: 'boolean', description: '是否允许实时拉取公网公开评论（默认 false，仅读本地缓存）' },
        searchHackerNews: { type: 'boolean', description: '是否额外按需检索 Hacker News 公开讨论（默认 false）' },
        platform: { type: 'string', description: '按评论来源平台过滤返回评论（如 v2ex / hackernews / github）' },
        limit: { type: 'number', description: '返回评论条数上限（1-120，默认 50）' },
      },
      required: ['topicId'],
      additionalProperties: false,
    },
  },
  {
    name: 'browse_source_directory',
    title: '精选报刊目录',
    description: '只读浏览/过滤本地静态精选报刊目录（经实网只读探针校验的公开 HTTPS 源，含网络层级、分类、语言、能力标签与专业源包归属）；纯本地零网络、零 Key。',
    access: 'read',
    cli: 'source-directory',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词（匹配名称、描述、URL、分类、语言、源包与 ID）' },
        tier: { type: 'string', enum: ['all', 'cn-direct', 'global'], description: '网络层级过滤（默认 all）' },
        category: { type: 'string', enum: ['all', 'ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'], description: '分类过滤（默认 all）' },
        capability: { type: 'string', enum: ['all', 'comments', 'podcast', 'fulltext', 'official'], description: '能力标签过滤（默认 all）' },
        language: { type: 'string', enum: ['all', 'zh', 'en', 'ja', 'ko'], description: '语言过滤（默认 all）' },
        packId: { type: 'string', description: '可选专业源包 ID 精确过滤' },
        limit: { type: 'number', description: '返回条数上限（1-200，默认 100）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_entity_profile',
    title: '实体 30 天全景档案',
    description: '为零 AI 的任一实体（中/英/日/韩别名对齐）聚合 7/30 天关联议题时间轴、每日热度、传闻核验账本、报道数值/日期/状态差异汇总、覆盖盲点与中外温差、关联 GitHub 仓库与选题单（纯本地 SQLite，零网络、零 AI）。',
    access: 'read',
    cli: 'entity-profile',
    inputSchema: {
      type: 'object',
      properties: {
        entity: { type: 'string', description: '实体名称（中/英/日/韩）' },
        days: { type: 'number', enum: [7, 30], description: '统计窗口天数（7 或 30，默认 30）' },
      },
      required: ['entity'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_reading_history',
    title: '最近阅读历史',
    description: '只读列出本机最近阅读历史（标题、来源、阅读进度、访问次数与最近阅读时间，上限 2000 条，绝不进入备份），可按标题/链接/来源关键词过滤（纯本地，零网络、零 AI）。',
    access: 'read',
    cli: 'reading-history',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '按标题、链接或来源关键词过滤' },
        limit: { type: 'number', description: '返回条数（1-200，默认 30）' },
        offset: { type: 'number', description: '分页偏移（默认 0）' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_saved_searches',
    title: '已保存检索列表',
    description: '只读列出本机已保存的检索条件（名称、关键词、范围、过滤条件、置顶状态与时间戳；含操作符语法的检索可一键复用）。',
    access: 'read',
    cli: 'saved-searches',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_diagnostic_summary',
    title: '本机脱敏诊断摘要',
    description: '只读汇总本机 SQLite 健康状态：schema 版本、完整性校验、页统计、表行数、FTS5 健康、同步队列状态与 R23 数据量（最近阅读/已保存检索/人工纠偏/本地文档）；不含任何密钥、路径或隐私内容。',
    access: 'read',
    cli: 'diagnostics',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'curate_topic_cluster',
    title: '人工合并/拆分/撤销议题聚类',
    description: '受 allowWrites 门控：人工纠正同题聚合——merge（把来源议题并入目标议题）、split（把单条来源拆分为新议题）、revert（撤销既有纠偏）。写入 topic_curation_overrides 并在重算与后续同步中保真，需用户明确确认。',
    access: 'write',
    cli: 'curate',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['merge', 'split', 'revert'], description: '纠偏动作' },
        sourceTopicId: { type: 'string', description: 'merge：被并入的来源议题 ID' },
        targetTopicId: { type: 'string', description: 'merge：合并到的目标议题 ID' },
        reason: { type: 'string', description: 'merge：可选纠偏原因' },
        topicId: { type: 'string', description: 'split：待拆分议题 ID' },
        sourceId: { type: 'string', description: 'split：要拆出的来源 ID' },
        newHeadline: { type: 'string', description: 'split：可选新议题标题' },
        overrideId: { type: 'string', description: 'revert：要撤销的纠偏记录 ID' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
]

export const MCP_RESOURCE_DEFINITIONS: McpResourceDefinition[] = [
  {
    uri: 'glassnews://status',
    name: 'status',
    title: 'GlassNews 本地状态',
    description: '数据库 schema 版本、议题与信源计数、以及只读/写/AI 门控开关状态（不含任何密钥或令牌）。',
    mimeType: 'application/json',
  },
  {
    uri: 'glassnews://sources',
    name: 'sources',
    title: '信源与订阅概览',
    description: '适配器与 RSS 订阅的健康状态与清单。',
    mimeType: 'application/json',
  },
  {
    uri: 'glassnews://briefing/today',
    name: 'briefing/today',
    title: '今日晨报',
    description: '最新一期本地晨报内容（无晨报时返回 null 与说明）。',
    mimeType: 'application/json',
  },
  {
    uri: 'glassnews://filters',
    name: 'filters',
    title: '关键词过滤与专题',
    description: '当前本地屏蔽词、关心词与自定义专题规则。',
    mimeType: 'application/json',
  },
  {
    uri: 'glassnews://dossiers',
    name: 'dossiers',
    title: '选题单工作台概览',
    description: '当前本机保存的创作与研究选题单列表及素材统计。',
    mimeType: 'application/json',
  },
  {
    uri: 'glassnews://watches',
    name: 'watches',
    title: '网页监测与主题搜索源概览',
    description: '本机配置的声明式无脚本网页监测源与主题搜索追踪源清单、配额与健康状态（不含任何密钥）。',
    mimeType: 'application/json',
  },
  {
    uri: 'glassnews://reading-stats',
    name: 'reading-stats',
    title: '本地阅读统计概览',
    description: '本机最近 7 天阅读量、连续阅读天数、领域与域名分布、高频阅读源与高噪零点击源（纯本地统计，不含任何凭据）。',
    mimeType: 'application/json',
  },
  {
    uri: 'glassnews://source-directory',
    name: 'source-directory',
    title: '精选报刊目录',
    description: '本地静态只读精选报刊目录（99 条经实网只读探针校验的公开 HTTPS 源，含网络层级、分类、语言、能力标签与专业源包归属；零网络、不含任何凭据）。',
    mimeType: 'application/json',
  },
  {
    uri: 'glassnews://entities',
    name: 'entities',
    title: '实体本体候选索引',
    description: '本机 Zero-AI 双语句实体本体候选（中/英/日/韩别名对齐）索引；配合 get_entity_profile 查询任意实体的 7/30 天全景档案。',
    mimeType: 'application/json',
  },
]

export const MCP_PROMPT_DEFINITIONS: McpPromptDefinition[] = [
  {
    name: 'wechat_article',
    title: '微信公众号深度长文创作提示词',
    description: '基于选题单或议题真实证据包，生成遵循 [n] 尾注编号、无外链 <a> 标签、严守时间诚实与传闻提示的公众号长文写作指令。',
    arguments: [
      { name: 'dossierId', description: '选题单 ID（与 topicId 二选一）', required: false },
      { name: 'topicId', description: '议题 ID（与 dossierId 二选一）', required: false },
    ],
  },
  {
    name: 'bilibili_script',
    title: 'B站视频脚本与分镜创作提示词',
    description: '基于真实证据包，生成含 15 秒 Hook、两栏口播/画面分镜表、00:00 章节时间戳与置顶评论出处清单的 B 站视频脚本指令。',
    arguments: [
      { name: 'dossierId', description: '选题单 ID（与 topicId 二选一）', required: false },
      { name: 'topicId', description: '议题 ID（与 dossierId 二选一）', required: false },
    ],
  },
  {
    name: 'xiaohongshu_cards',
    title: '小红书图文与信息图卡创作提示词',
    description: '基于真实证据包，生成 3 个备选标题、短段正文、话题标签与透明来源尾注的小红书图文写作指令。',
    arguments: [
      { name: 'dossierId', description: '选题单 ID（与 topicId 二选一）', required: false },
      { name: 'topicId', description: '议题 ID（与 dossierId 二选一）', required: false },
    ],
  },
  {
    name: 'fact_check_dossier',
    title: '选题单事实核查与发布前审稿提示词',
    description: '逐条对照选题单证据包核查草稿中的数字、日期、引用编号、未知发布时间与未证实/已辟谣风险提示。',
    arguments: [
      { name: 'dossierId', description: '选题单 ID（与 topicId 二选一）', required: false },
      { name: 'topicId', description: '议题 ID（与 dossierId 二选一）', required: false },
    ],
  },
  {
    name: 'blindspot_analysis',
    title: '信源覆盖盲点分析提示词',
    description: '基于议题的五维信源覆盖结构（去重相似转载后的独立来源）与中性盲点提示，生成进一步交叉核对与补源的编辑建议指令；不评价任何立场、倾向或真实性结论。',
    arguments: [
      { name: 'topicId', description: '议题 ID', required: true },
    ],
  },
  {
    name: 'weekly_intelligence_review',
    title: '一周情报复盘与选题规划提示词',
    description: '基于本地周报（本周热点、重要变化、阅读统计、选题单进展与信源健康）生成周度情报复盘与下周选题规划的编辑指令；所有事实必须回溯到周报中的真实议题与来源，不编造数据。',
    arguments: [
      { name: 'weekKey', description: 'ISO 周键（YYYY-Www，如 2026-W51）；省略时为本周', required: false },
    ],
  },
  {
    name: 'entity_30d_brief',
    title: '实体 30 天全景简报提示词',
    description: '基于实体 30 天全景档案（关联议题时间轴、热度折线、传闻核验账本、报道差异、覆盖盲点与中外温差）生成实体情报简报的编辑指令；所有事实必须回溯到档案中的真实议题与来源，不编造数据。',
    arguments: [
      { name: 'entity', description: '实体名称（中/英/日/韩）', required: true },
      { name: 'days', description: '统计窗口天数（7 或 30，默认 30）', required: false },
    ],
  },
]

export const MCP_TOOL_MAP: ReadonlyMap<string, McpToolDefinition> = new Map(
  MCP_TOOL_DEFINITIONS.map((tool) => [tool.name, tool]),
)

export const MCP_RESOURCE_MAP: ReadonlyMap<string, McpResourceDefinition> = new Map(
  MCP_RESOURCE_DEFINITIONS.map((resource) => [resource.uri, resource]),
)

export const MCP_PROMPT_MAP: ReadonlyMap<string, McpPromptDefinition> = new Map(
  MCP_PROMPT_DEFINITIONS.map((prompt) => [prompt.name, prompt]),
)

export function getMcpToolDefinition(name: string): McpToolDefinition | undefined {
  return MCP_TOOL_MAP.get(name)
}

export function getMcpPromptDefinition(name: string): McpPromptDefinition | undefined {
  return MCP_PROMPT_MAP.get(name)
}

export function listMcpToolsByAccess(access: McpAccessLevel): McpToolDefinition[] {
  return MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === access)
}
