export type McpAccessLevel = 'read' | 'write' | 'ai'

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
]

export const MCP_TOOL_MAP: ReadonlyMap<string, McpToolDefinition> = new Map(
  MCP_TOOL_DEFINITIONS.map((tool) => [tool.name, tool]),
)

export const MCP_RESOURCE_MAP: ReadonlyMap<string, McpResourceDefinition> = new Map(
  MCP_RESOURCE_DEFINITIONS.map((resource) => [resource.uri, resource]),
)

export function getMcpToolDefinition(name: string): McpToolDefinition | undefined {
  return MCP_TOOL_MAP.get(name)
}

export function listMcpToolsByAccess(access: McpAccessLevel): McpToolDefinition[] {
  return MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === access)
}
