import type { McpResourceDefinition, McpPromptDefinition } from '../tools-registry'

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
