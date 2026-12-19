import type { McpToolDefinition } from '../tools-registry'

export const newsTools: McpToolDefinition[] = [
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
]
