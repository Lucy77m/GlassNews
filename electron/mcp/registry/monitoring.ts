import type { McpToolDefinition } from '../tools-registry'

export const monitoringTools: McpToolDefinition[] = [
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
]
