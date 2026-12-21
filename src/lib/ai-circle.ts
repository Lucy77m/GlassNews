import type { AiCircleTier, AiEntityTag, TopicCategory } from '../contracts/glassnews'
import { tr } from '../i18n/runtime'

export const AI_TAG_LABELS: Record<AiEntityTag, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google·DeepMind',
  xai: 'xAI',
  deepseek: 'DeepSeek',
  get kimi() { return tr('common.kimiTheDarkSideOf') },
  get 'cn-labs'() { return tr('common.domesticLargeModel') },
  get compute() { return tr('common.computingPowerAndChips') },
  get science() { return tr('common.researchAndMathematics') },
  get voices() { return tr('common.charactersAndPointsOfView') },
}

/** 子筛选条目需在渲染时按当前界面语言解析标签，不能用模块初始化快照。 */
export function getAiSubfilterItems(): Array<{ id: 'all' | AiEntityTag; label: string }> {
  return [
    { id: 'all', label: tr('common.allAi') },
    ...(Object.keys(AI_TAG_LABELS) as AiEntityTag[]).map((id) => ({ id, label: AI_TAG_LABELS[id] })),
  ]
}

const TAG_RULES: Array<{ tag: Exclude<AiEntityTag, 'science' | 'voices'>; pattern: RegExp }> = [
  {
    tag: 'openai',
    pattern:
      /\b(?:openai|chatgpt|gpt(?:-[0-9a-z.]+)?|sora|whisper|dall-?e|sam altman)\b|(?:奥特曼|奥尔特曼)|\b(?:openai|chatgpt)[\s-]+o[134](?:[- ]?(?:mini|pro|high|preview))?\b|\bo[134]-(?:mini|pro|high|preview)\b/i,
  },
  {
    tag: 'anthropic',
    pattern: /\b(?:anthropic|claude(?:\s*[0-9.]+)?|dario amodei)\b/i,
  },
  {
    tag: 'google',
    pattern:
      /\b(?:deepmind|google\s+ai|gemini(?:\s*[0-9.]+)?|gemma(?:\s*[0-9.]+)?|alphafold|alphaproof|alphazero|synthid|veo|demis hassabis)\b|(?:谷歌\s*ai|深度思维)/i,
  },
  {
    tag: 'xai',
    pattern: /\b(?:xai|x\.ai|grok(?:\s*[0-9.]+)?|colossus)\b/i,
  },
  {
    tag: 'deepseek',
    pattern: /\bdeepseek(?:-[a-z0-9.]+)?\b|(?:深度求索|梁文锋)/i,
  },
  {
    tag: 'kimi',
    pattern: /\b(?:kimi|moonshot(?:\s*ai)?)\b|(?:月之暗面|杨植麟)/i,
  },
  {
    tag: 'cn-labs',
    pattern:
      /\b(?:qwen|glm|chatglm|zhipu|doubao|hunyuan|ernie|minimax|baichuan|stepfun|internlm)\b|\byi[\s-]+(?:large|lightning|vision)\b|\b01\.ai\b|(?:通义千问|千问|智谱|豆包|混元|文心一言|文心大模型|百川智能|阶跃星辰|零一万物|国产大模型|昆仑万维|天工大模型|可灵|即梦)/i,
  },
  {
    tag: 'compute',
    pattern:
      /\b(?:nvidia|blackwell|rubin|hbm|b200|gb200|h100|h200|cuda|tpu|ai\s+chip|ai\s+chips|ai\s+server|inference\s+cluster)\b|(?:英伟达|算力芯片|ai\s*芯片|ai\s*服务器|昇腾|算力集群|算力中心|智算中心|推理芯片|训练芯片|大模型算力|寒武纪)/i,
  },
]

/** 通用 AI 词（仅用于宽口径判断与摘要辅助，不单独代表硬核核心 AI）。 */
const GENERAL_AI_SIGNAL_PATTERN =
  /\b(?:ai|aigc|agi|llm|llms|vlm|mllm|multimodal|generative\s+ai|foundation\s+model|frontier\s+model|reasoning\s+model|open-?weight|ai\s+agent|agentic|transformer|diffusion|hugging\s*face|huggingface|midjourney|perplexity|cursor|devin|mistral|cohere|vllm|ollama|llama|machine\s+learning|deep\s+learning|neural\s+network|fine-?tun(?:e|ing)|prompt\s+engineering)\b|(?:人工智能|大模型|生成式\s*ai|智能体|具身智能|多模态|推理模型|开源模型|基础模型|世界模型|语言模型|机器学习|深度学习|神经网络|语料|提示词|微调|强化学习|预训练|模型权重|基准测试|ai\s*产品|ai\s*应用)/i

const SCIENCE_SIGNAL_PATTERN =
  /\b(?:math|mathematician|mathematics|conjecture|theorem|proof|scientific|science|protein|biology|chemistry|physics|nobel|arxiv|benchmark|riemann)\b|(?:数学家|数学猜想|数学证明|定理|黎曼|几何|物理|化学|生物|蛋白质|科研|论文|基准测试|诺贝尔|前沿科学)/i

const VOICES_SIGNAL_PATTERN =
  /\b(?:warn|warning|warns|predict|prediction|remarks|interview|regulation|safety|alignment|copyright|ethics|jobs|replace|replaced|hinton|lecun|fei-?fei\s+li|ilya|sutskever|altman|jensen\s+huang|bill\s+gates|musk)\b|(?:警告|预言|表态|观点|言论|发文|采访|访谈|演讲|呼吁|监管|安全风险|伦理|版权|取代|失业|辛顿|杨立昆|李飞飞|黄仁勋|奥特曼|奥尔特曼|马斯克|比尔·盖茨|莫言|刘震云)/i

/** 知名 AI 工具/产品品牌：单独出现只说明「提到 AI」，需产业上下文才升级为核心。 */
const AI_TOOL_BRAND_PATTERN =
  /\b(?:chatgpt|gpt(?:-[0-9a-z.]+)?|doubao|kimi|deepseek|moonshot|qwen|gemini|claude|grok|copilot|perplexity|cursor|midjourney|sora|vllm|ollama|llama|mistral)\b|(?:豆包|文心一言|文心大模型|文心|通义千问|通义|腾讯元宝|元宝|即梦|可灵|海螺\s*ai|秘塔|纳米\s*ai|零一万物|月之暗面|深度求索|智谱)/i

/** 强产业实体：AI 实验室、算力芯片与行业人物，出现即属硬核 AI 产业语境。 */
const STRONG_ENTITY_PATTERN =
  /\b(?:openai|anthropic|deepmind|google\s+deepmind|xai|x\.ai|nvidia|blackwell|rubin|hbm|b200|gb200|h100|h200|cuda|tpu|hugging\s*face|huggingface)\b|(?:openai|anthropic|英伟达|黄仁勋|jensen\s+huang|sam\s+altman|奥特曼|奥尔特曼|dario\s+amodei|demis\s+hassabis|梁文锋|杨植麟|辛顿|hinton|杨立昆|lecun|李飞飞|fei-?fei\s+li|ilya\s+sutskever|昇腾|寒武纪|百川智能|阶跃星辰|昆仑万维|minimax)/i

/* i18n-exempt-start: AI circle classification patterns are matching data, not UI copy */
/** 硬核 AI 产业语境：模型/实验室/算力芯片/开源/论文/评测/训练/推理/产品发布。 */
const HARDCORE_TOPIC_PATTERN = new RegExp(
  [
    '开源(?:模型|大模型|推理|评估|框架|权重|代码|工具)|开源[^，。！？!?]{0,10}(?:模型|大模型|权重)',
    'open-?sourc(?:e|ed|ing)\\s+(?:model|models|llm|llms|weights|reasoning|framework|agent)',
    '(?:模型|大模型|语言模型|基础模型|推理模型|多模态模型|世界模型|视觉模型|语音模型)(?:发布|开源|上线|更新|升级|训练|评测|推理|微调|蒸馏|权重|架构)',
    '(?:发布|推出|上线|开源|训练|评测|微调|蒸馏|迭代)[^，。！？!?]{0,10}(?:大模型|语言模型|推理模型|多模态模型|基础模型|人工智能模型|世界模型)',
    '大模型(?:芯片|算力|训练|推理|评测|备案|融资|创业|公司|实验室)|模型(?:发布|开源|评测|训练|推理优化|推理加速|权重|架构)',
    '预训练|强化学习|rlhf|模型权重|模型评测|模型训练|基准测试|\\bbenchmark\\b|\\barxiv\\b|\\bhugging\\s*face\\b',
    '算力芯片|ai\\s*芯片|ai\\s*服务器|ai\\s*基础设施|推理芯片|训练芯片|算力集群|算力中心|智算中心|算力基础设施|算力服务器',
    '\\b(?:llm|llms|vlm|mllm|foundation\\s+model|frontier\\s+model|reasoning\\s+model|open-?weight|ai\\s+chip|ai\\s+chips|ai\\s+server|ai\\s+infrastructure|inference\\s+cluster|ai\\s+agent|agentic|pre-?train(?:ing)?|fine-?tun(?:e|ing)|reinforcement\\s+learning)\\b',
    '\\b(?:gpt|claude|gemini|grok|llama|qwen|deepseek|kimi|glm|gemma|mistral|sora|blackwell|h[12]00|b200|gb200)\\s*[-v]?\\d+(?:\\.\\d+)*\\b',
    '人工智能实验室|ai\\s*实验室|(?:豆包|chatgpt|kimi|deepseek|文心一言|通义千问|元宝|gemini|claude|grok|copilot|cursor|perplexity|midjourney|即梦|可灵)[^，。！？!?]{0,12}(?:上线|发布|推出|升级|更新|开源|开放|公测|新功能|新模型|新版本|api|收费|订阅|集成|接入)',
    '(?:豆包|chatgpt|kimi|deepseek|文心一言|通义千问|元宝|gemini|claude|grok|copilot|cursor|perplexity|midjourney|即梦|可灵)[^，。！？!?]{0,12}(?:新功能|新模型|新版本|升级|更新)',
    '人工智能(?:模型|芯片|实验室|公司|产业|融资)|ai\\s*(?:产品|应用|助手|搜索|编程工具|浏览器|硬件)',
  ].join('|'),
  'i',
)

/** 摘要辅助升级语境：必须是明确的硬核产业事实，避免擦边长摘要拉入 AI 圈。 */
const EXCERPT_CORE_PATTERN = new RegExp(
  [
    '开源(?:模型|大模型|权重)|模型发布|发布(?:新)?模型|推理芯片|训练芯片|算力芯片|算力集群|基准测试|\\bbenchmark\\b|\\barxiv\\b|\\bhugging\\s*face\\b',
    '\\b(?:gpt|claude|gemini|grok|llama|qwen|deepseek|kimi|glm|gemma|mistral|sora|blackwell|h[12]00|b200|gb200)\\s*[-v]?\\d+(?:\\.\\d+)*\\b',
    '\\b(?:openai|anthropic|deepmind|nvidia)\\b[^。！？!?]{0,24}(?:release|launch|model|chip|benchmark|paper|open-?source)',
  ].join('|'),
  'i',
)

const INDUSTRY_ACTION_PATTERN =
  /发布|推出|上线|开源|更新|升级|迭代|开放|公测|商用|企业级|融资|估值|收购|并购|ipo|上市|合作|联手|签约|集成|接入|调用|api|开放平台|订阅|收费|涨价|降价|财报|营收|利润|份额|芯片|算力|模型|训练|推理|微调|部署|评测|基准|论文|专利|监管|调查|审查|诉讼|版权|禁令|封禁|制裁|限制|合规|安全评估|对齐|人才|离职|加入|创立|创业|投资|研发|月活|用户|下载|访问量|登顶|\b(?:release|releases|released|launch|launches|launched|unveil|announces?|introduces?|open-?sources?|raises?|funding|valuation|acquire|acquisition|partnership|api|pricing|subscription|benchmark|paper|model|chip|regulat(?:e|ion|ions)|lawsuit|copyright|investigation)\b/i

/** 借知名 AI 工具名聊历史/娱乐/生活等泛话题，不是硬核 AI 产业新闻。 */
const BROAD_MEME_PATTERN = new RegExp(
  [
    '(?:豆包|doubao|chatgpt|kimi|deepseek|文心一言|文心|通义|元宝|gemini|claude|grok|ai|人工智能|大模型)[^。！？!?]{0,16}(?:评价|点评|锐评|评点|回答|写|帮|教|聊|算|测|推荐|生成|预测|分析|吐槽|调侃|扮演|模仿|翻译|总结|取名|作诗|出题|解答)[^。！？!?]{0,40}(?:历史|皇帝|昏君|明君|朝代|古人|娱乐|八卦|明星|恋爱|感情|婚姻|情感|生活|美食|旅游|养生|星座|算命|游戏|电影|音乐|小说|诗歌|诗词|古诗|作文|作业|考试|职场|面试|简历|周报|祝福|情书|穿搭|健身|育儿|宠物|装修|彩票|笑话|段子|梗|人生|哲学|宗教|对联|文章|文案)',
    '(?:用|拿|让|向|跟)\\s*(?:豆包|doubao|chatgpt|kimi|deepseek|文心一言|文心|通义|元宝|gemini|claude|grok|ai|人工智能)[^。！？!?]{0,14}(?:写|做|画|生成|聊天|解闷|陪聊|问|查|算)[^。！？!?]{0,30}(?:周报|情书|作业|作文|简历|诗|小说|文案|攻略|祝福|笑话|段子|游戏|生活|历史|感情|美食|旅游)',
  ].join('|'),
  'i',
)
/* i18n-exempt-end */

const SPORTS_SOURCE_PLATFORMS = new Set(['dongqiudi', 'hupu'])
const SPORTS_TEXT_PATTERN =
  /转会|签约|续约|租借|伤停|伤病|换帅|解雇|主帅|主教练|季后赛|总决赛|常规赛|英超|西甲|意甲|德甲|法甲|欧冠|欧联|世界杯|欧洲杯|亚洲杯|国足|男足|女足|中超|中甲|球员|球队|主场|客场|进球|点球|绝杀|夺冠|冠军|半决赛|决赛|联赛|杯赛|比赛|赛程|战绩|球迷|赛季|\b(?:nba|cba|nfl|mlb|fifa|uefa|ufc|f1)\b|网球|羽毛球|乒乓球|足球|篮球|马拉松|奥运|亚运/i
const GAMING_TEXT_PATTERN =
  /游戏|手游|端游|页游|电竞|嘉年华|漫展|动漫展|\b(?:chinajoy|e3|tgs)\b|主机|任天堂|switch|playstation|ps5|xbox|steam|抽卡|原神|王者荣耀|英雄联盟|黑神话|游戏展|电玩展/i
const CONSUMER_TEXT_PATTERN =
  /迷你主机|迷你\s*pc|\bmini\s*pc\b|\bnuc\b|掌机|笔记本|轻薄本|游戏本|台式机|整机|装机|手机|平板|耳机|手表|手环|路由器|充电宝|显卡|主板|显示器|键盘|鼠标|固态硬盘|移动电源|开箱|拆箱|上手|评测|拆解|图赏|真机|锐龙|酷睿|骁龙|天玑|\b(?:rtx|geforce|radeon|iphone|ipad|macbook|airpods)\b/i

export function normalizeAiCircleTier(value: unknown): AiCircleTier | undefined {
  return value === 'none' || value === 'core' || value === 'broad' ? value : undefined
}

function isConflictDomain(title: string, platform?: string, sourceLabel?: string): boolean {
  if (platform && SPORTS_SOURCE_PLATFORMS.has(platform.toLowerCase())) return true
  if (sourceLabel && /懂球帝|虎扑|足球|篮球|体育|nba/i.test(sourceLabel)) return true
  return (
    SPORTS_TEXT_PATTERN.test(title) ||
    GAMING_TEXT_PATTERN.test(title) ||
    CONSUMER_TEXT_PATTERN.test(title)
  )
}

export interface AiCircleInput {
  title: string
  excerpt?: string
  category?: string
  platform?: string
  sourceLabel?: string
}

export interface AiCircleClassification {
  tier: AiCircleTier
  isAiRelated: boolean
  aiTags: AiEntityTag[]
}

/**
 * R29 高精度三层 AI 圈判定：
 * - `core`：硬核 AI 产业（模型/实验室/算力芯片/开源/论文/AI 产品与行业人物）；
 * - `broad`：借 AI 工具名聊历史/娱乐/生活梗等泛 AI 讨论；
 * - `none`：无关噪声、擦边摘要、强冲突域（体育/转会/游戏嘉年华/普通消费电子/迷你主机）标题无硬核语境。
 * 标题主判、摘要仅辅助：标题完全无 AI 信号时，长摘要擦边词不会拉入 AI 圈。
 */
export function classifyAiCircle(input: AiCircleInput): AiCircleClassification {
  const title = String(input.title ?? '').trim()
  const excerpt = String(input.excerpt ?? '').trim()
  const combined = `${title} ${excerpt}`.trim()
  const defaultCategory = input.category as Exclude<TopicCategory, 'all'> | undefined
  const none: AiCircleClassification = { tier: 'none', isAiRelated: false, aiTags: [] }

  if (!title) {
    if (defaultCategory === 'ai' && excerpt) {
      const tags = collectAiTags(combined)
      return { tier: 'core', isAiRelated: true, aiTags: tags }
    }
    return none
  }

  const hardcoreTitle = HARDCORE_TOPIC_PATTERN.test(title)
  if (isConflictDomain(title, input.platform, input.sourceLabel) && !hardcoreTitle) {
    return none
  }

  const broadMeme = BROAD_MEME_PATTERN.test(title)
  let tier: AiCircleTier = 'none'
  if (hardcoreTitle) {
    tier = 'core'
  } else if (broadMeme) {
    tier = 'broad'
  } else if (STRONG_ENTITY_PATTERN.test(title)) {
    tier = 'core'
  } else if (
    (AI_TOOL_BRAND_PATTERN.test(title) || GENERAL_AI_SIGNAL_PATTERN.test(title)) &&
    INDUSTRY_ACTION_PATTERN.test(title)
  ) {
    tier = 'core'
  } else if (AI_TOOL_BRAND_PATTERN.test(title) || GENERAL_AI_SIGNAL_PATTERN.test(title)) {
    tier = 'broad'
  } else if (defaultCategory === 'ai') {
    tier = 'core'
  }

  // 摘要辅助：标题本身已属 AI（broad）且摘要包含明确硬核产业事实时升级 core；纯泛梗保持 broad。
  if (tier === 'broad' && !broadMeme && excerpt && EXCERPT_CORE_PATTERN.test(excerpt)) {
    tier = 'core'
  }

  if (tier === 'none') return none
  return { tier, isAiRelated: true, aiTags: collectAiTags(combined) }
}

function collectAiTags(text: string): AiEntityTag[] {
  const tags: AiEntityTag[] = []
  for (const rule of TAG_RULES) {
    if (rule.pattern.test(text)) tags.push(rule.tag)
  }
  if (SCIENCE_SIGNAL_PATTERN.test(text)) tags.push('science')
  if (VOICES_SIGNAL_PATTERN.test(text)) tags.push('voices')
  return Array.from(new Set(tags))
}

/** 兼容旧调用：返回是否 AI 相关（core 或 broad）与实体标签。 */
export function detectAiCircleMetadata(
  text: string,
  defaultCategory?: Exclude<TopicCategory, 'all'>,
): { isAiRelated: boolean; aiTags: AiEntityTag[] } {
  const classified = classifyAiCircle({ title: text, category: defaultCategory })
  return { isAiRelated: classified.isAiRelated, aiTags: classified.aiTags }
}

export interface AiCircleSourceLike {
  title: string
  excerpt?: string
  category?: string
  platform?: string
  sourceLabel?: string
  aiTags?: AiEntityTag[]
  aiCircleTier?: AiCircleTier
  isAiRelated?: boolean
}

export interface TopicAiCircleInput {
  headline: string
  summary?: string
  category?: string
  sources?: readonly AiCircleSourceLike[]
}

export interface TopicAiCircleResult {
  tier: AiCircleTier
  isAiRelated: boolean
  aiTags: AiEntityTag[]
}

/**
 * 专题级 AI 圈分级：打破单源传染。
 * 专题主标题判为 core，或核心来源占多数时才是 core；主标题为 broad 或泛来源占多数时是 broad。
 */
export function resolveTopicAiCircle(input: TopicAiCircleInput): TopicAiCircleResult {
  const headlineResult = classifyAiCircle({
    title: input.headline,
    excerpt: input.summary,
    category: input.category,
  })
  const sources = input.sources ?? []
  const sourceTiers = sources.map((source) => {
    const stored = normalizeAiCircleTier(source.aiCircleTier)
    if (stored && stored !== 'none') return stored
    const classified = classifyAiCircle({
      title: source.title,
      excerpt: source.excerpt,
      category: source.category ?? input.category,
      platform: source.platform,
      sourceLabel: source.sourceLabel,
    })
    if (classified.tier !== 'none') return classified.tier
    const flagTier = normalizeAiCircleTier(source.aiCircleTier)
    if (flagTier && flagTier !== 'none') return flagTier
    return source.isAiRelated ? 'core' : 'none'
  })
  const total = sources.length
  const coreCount = sourceTiers.filter((tier) => tier === 'core').length
  const broadCount = sourceTiers.filter((tier) => tier === 'broad').length
  const majorityCore = total > 0 && coreCount * 2 > total
  const majorityBroad = total > 0 && broadCount * 2 > total

  let tier: AiCircleTier = 'none'
  if (headlineResult.tier === 'core' || majorityCore) tier = 'core'
  else if (headlineResult.tier === 'broad' || majorityBroad) tier = 'broad'

  if (tier === 'none') return { tier: 'none', isAiRelated: false, aiTags: [] }

  const tags = new Set<AiEntityTag>(headlineResult.aiTags)
  sources.forEach((source, index) => {
    const sourceTier = sourceTiers[index]
    if (tier === 'core' ? sourceTier === 'core' : sourceTier !== 'none') {
      for (const tag of source.aiTags ?? []) tags.add(tag)
    }
  })
  return { tier, isAiRelated: true, aiTags: Array.from(tags) }
}
