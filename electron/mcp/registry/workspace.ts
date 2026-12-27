import type { McpToolDefinition } from '../tools-registry'

export const workspaceTools: McpToolDefinition[] = [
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
        scopeKind: { type: 'string', enum: ['query', 'selection', 'topic', 'article', 'library', 'dossier'], description: '问答范围（支持 query / selection / topic / article / library 我的知识库 / dossier 指定选题单，缺省按参数推断）' },
        scopeEntityId: { type: 'string', description: 'scopeKind=topic 时的议题 ID，或 scopeKind=dossier 时的选题单 ID' },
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
]
