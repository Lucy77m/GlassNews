import type { SourceItem, TopicCluster, TopicDomainTheme } from '../../contracts/glassnews'
import { detectAiCircleMetadata } from '../../lib/ai-circle'
import { normalizeClusteringText } from './ontology'
import type { SourceCategory } from './types'

const CATEGORY_RULES: Array<{ category: SourceCategory; pattern: RegExp; weight: number }> = [
  {
    category: 'ai',
    pattern:
      /\b(?:ai|aigc|agi|llm|llms|gpt|claude|deepseek|openai|anthropic|gemini|grok|kimi|qwen|xai|deepmind|huggingface|hugging face|alphafold|alphaproof|sora|llama|ollama|vllm|mistral|midjourney|agentic|ai agent|ai agents)\b|(?:人工智能|大模型|深度求索|月之暗面|通义千问|智谱|智能体|具身智能|推理模型|生成式ai|aigc)/gi,
    weight: 2,
  },
  {
    category: 'tech',
    pattern:
      /\b(?:nvidia|gpu|semiconductor|chip|chips|quantum|robotics|autonomy|autonomous|software|developer|programming|rust|python|typescript|linux|github|open-source|open source|ios|android|cloud|cybersecurity|breach)\b|(?:英伟达|开源|芯片|半导体|算力|编程|代码|开发者|软件|鸿蒙|苹果|华为|小米|科技|数码|量子|机器人|自动驾驶|储能|电池|新能源车)/gi,
    weight: 2,
  },
  {
    category: 'finance',
    pattern:
      /\b(?:fed|federal reserve|tariff|tariffs|inflation|cpi|gdp|wall street|nasdaq|stocks|stock|shares|earnings|revenue|profit|market|markets|economy|economic|ipo|merger|acquisition|bank|banks|treasury|rate cut|rate hike|oil|tankers|crude|gold|bitcoin|crypto|recession|supply chain)\b|(?:a股|港股|美股|股市|股价|财报|营收|利润|市值|融资|并购|基金|债券|汇率|人民币|美元|黄金|原油|美联储|央行|降息|加息|利率|关税|通胀|期货|涨停|跌停|电报|财经|金融|经济|供应链|出货)/gi,
    weight: 2,
  },
  {
    category: 'society',
    pattern:
      /\b(?:election|senate|congress|parliament|government|court|lawsuit|antitrust|policy|regulation|climate|outbreak|disease|health|education|university|strike|earthquake|blast|police|privacy|ceasefire|treaty|nato)\b|(?:政策|法规|条例|国务院|部委|医保|社保|养老|教育|高校|高考|就业|裁员|房价|楼市|交通|地铁|高铁|天气|台风|地震|案件|警方|法院|通报|整治|治理|合规|隐私|民生|医院|食品安全)/gi,
    weight: 2,
  },
  {
    category: 'sports',
    pattern: /\b(?:nba|nfl|mlb|nhl|fifa|uefa|premier league|champions league|wtt|f1|ufc|olympics|tennis|football|soccer|basketball)\b|乒乓球|羽毛球|篮球|足球|网球|英超|欧冠|世乒赛|奥运会|夺冠|决赛|季后赛|锦标赛|国足|孙颖莎|王楚钦|世界杯/gi,
    weight: 4,
  },
  {
    category: 'culture',
    pattern:
      /\b(?:pitchfork|tmz|ye|kanye|hip[ -]?hop|rap|rapper|grammy|oscar|hollywood|celebrity|billboard|anime|manga|movie|film|box office|tv|series|actor|actress|music|album|concert|game|gaming|nintendo|switch|playstation|steam|book|novel|streaming|netflix|youtube|creator|podcast|festival)\b|(?:电影|票房|电视剧|综艺|演唱会|音乐|歌手|明星|演员|游戏|电竞|说唱|嘻哈|乐队|专辑|番剧|漫展|二次元|动漫|小说|摄影|创作者|版权|短剧|文旅)/gi,
    weight: 2,
  },
]

export function inferTopicCategory(
  text: string,
  fallbackCategory: SourceCategory = 'hot',
): SourceCategory {
  return inferNormalizedCategory(normalizeClusteringText(text), fallbackCategory)
}

export function inferNormalizedCategory(text: string, fallbackCategory: SourceCategory): SourceCategory {
  if (/超级碗|\bsuper bowl\b/.test(text)) return 'sports'
  if (/奥斯卡/.test(text)) return 'culture'
  if (/航天局|太空望远镜|阿耳忒弥斯|\bosiris-rex\b/.test(text)) return 'tech'
  if (/财报|\b(?:quarterly earnings|quarter results)\b/.test(text) &&
      !/体育|电影|票房|\b(?:nba|nfl|box office)\b/.test(text)) return 'finance'
  const scores: Record<SourceCategory, number> = {
    ai: 0,
    hot: 0,
    tech: 0,
    finance: 0,
    society: 0,
    culture: 0,
    sports: 0,
  }

  for (const rule of CATEGORY_RULES) {
    const matches = text.match(rule.pattern)
    if (matches && matches.length > 0) {
      scores[rule.category] += matches.length * rule.weight
    }
  }

  if (fallbackCategory !== 'hot') {
    scores[fallbackCategory] += 3
  }

  let bestCat: SourceCategory = fallbackCategory
  let bestScore = 0
  for (const cat of ['ai', 'tech', 'finance', 'society', 'sports', 'culture'] as const) {
    if (scores[cat] > bestScore) {
      bestScore = scores[cat]
      bestCat = cat
    }
  }

  // R5-D2：来自财经/社会/文娱等专业板块的新闻若主得分仍是原板块或与原板块接近，
  // 保留原分类不抢条，同时由 detectAiCircleMetadata 同步打标汇入「AI 圈」。
  if (
    fallbackCategory !== 'hot' &&
    fallbackCategory !== 'ai' &&
    bestCat === 'ai' &&
    scores.ai <= scores[fallbackCategory] + 2
  ) {
    return fallbackCategory
  }

  if (bestScore >= 2) return bestCat

  // 若来自热榜/泛源且仅命中宽口径 AI 实体词（如只提了一次模型名），可保留热榜并靠 isAiRelated 入 AI 圈
  const aiMeta = detectAiCircleMetadata(text, fallbackCategory)
  if (fallbackCategory === 'ai' || (aiMeta.isAiRelated && scores.ai >= 4)) {
    return 'ai'
  }
  return fallbackCategory
}

export function categoryToDomainTheme(category?: SourceCategory): TopicDomainTheme | undefined {
  if (category === 'ai' || category === 'tech') return 'ai'
  if (category === 'finance') return 'finance'
  if (category === 'society') return 'governance'
  if (category === 'culture') return 'creator'
  return undefined
}

export function computeClusterHeat(sources: SourceItem[], now = Date.now()): number {
  if (!sources.length) return 10
  const distinctPlatforms = new Set(sources.map(s => s.sourceLabel || s.platform)).size
  const rankBonus = Math.max(...sources.map(s => {
    const rank = s.sourceRank || Infinity
    if (s.platform !== 'rss') {
      const hours = (now - Date.parse(s.publishedAt)) / 3_600_000
      const decay = !Number.isFinite(hours) || hours <= 6 ? 1 : hours <= 18 ? 0.85 : hours <= 36 ? 0.65 : 0.40
      return (rank <= 3 ? 26 : rank <= 10 ? 18 : rank <= 25 ? 10 : 4) * decay
    }
    const position = rank <= 3 ? 20 : rank <= 10 ? 14 : rank <= 20 ? 8 : 0
    const hours = (now - Date.parse(s.publishedAt)) / 3600000
    const freshness = hours < 0 ? 0 : hours <= 2 ? 18 : hours <= 6 ? 14 : hours <= 12 ? 10 : hours <= 24 ? 6 : hours <= 48 ? 2 : 0
    return position + freshness
  }))
  const maxEngagement = sources.reduce((max, s) => Math.max(max, s.engagementScore || 0), 0)
  const engagementBonus = maxEngagement > 0 ? Math.min(20, Math.round(Math.log10(maxEngagement + 10) * 3)) : 0
  const multiPlatformBonus = Math.max(0, distinctPlatforms - 1) * 14
  const countBonus = Math.min(18, sources.length * 4)

  // R29：用平滑饱和曲线替代线性 Math.min(100, ...) 硬截断，拉开头版梯度并避免多条同分 100。
  const rawScore = 12 + rankBonus + multiPlatformBonus + countBonus + engagementBonus
  const saturated = 10 + 90 * (1 - Math.exp(-Math.max(0, rawScore - 10) / 70))
  return Math.max(10, Math.min(99, Math.round(saturated)))
}

export function computeSparkline(sources: SourceItem[], previousSparkline?: number[]): number[] {
  const currentHeat = computeClusterHeat(sources)
  if (previousSparkline && previousSparkline.length > 0) {
    const last = previousSparkline[previousSparkline.length - 1]
    if (last === currentHeat) return previousSparkline.slice(-12)
    return [...previousSparkline, currentHeat].slice(-12)
  }
  return [currentHeat]
}

function normalizeKeywordList(keywords?: string[]): string[] {
  if (!keywords || keywords.length === 0) return []
  return keywords.map((k) => k.trim().toLowerCase()).filter(Boolean)
}

function matchesAnyKeyword(haystack: string, keywords: string[]): boolean {
  if (keywords.length === 0) return false
  const lower = haystack.toLowerCase()
  return keywords.some((kw) => lower.includes(kw))
}

export function applyKeywordFilterToClusters(
  clusters: TopicCluster[],
  mutedKeywords?: string[],
  boostKeywords?: string[],
  options: { hideMuted?: boolean } = {},
): TopicCluster[] {
  const muted = normalizeKeywordList(mutedKeywords)
  const boost = normalizeKeywordList(boostKeywords)
  const hideMuted = options.hideMuted ?? true

  const mapped: TopicCluster[] = []
  for (const cluster of clusters) {
    const text = [
      cluster.headline,
      cluster.neutralSummary,
      ...cluster.sources.map((s) => `${s.title} ${s.excerpt}`),
    ].join(' ')

    const isMuted = matchesAnyKeyword(text, muted)
    if (isMuted && hideMuted) continue

    const isBoosted = matchesAnyKeyword(text, boost)
    mapped.push({
      ...cluster,
      boosted: isBoosted || undefined,
      muted: isMuted || undefined,
    })
  }

  if (boost.length === 0) return mapped

  return [
    ...mapped.filter((c) => c.boosted),
    ...mapped.filter((c) => !c.boosted),
  ]
}

export function applyKeywordFilterToSources<T extends Pick<SourceItem, 'title' | 'excerpt'>>(
  sources: T[],
  mutedKeywords?: string[],
  boostKeywords?: string[],
): Array<T & { boosted?: boolean }> {
  const muted = normalizeKeywordList(mutedKeywords)
  const boost = normalizeKeywordList(boostKeywords)

  const filtered = sources
    .filter((item) => !matchesAnyKeyword(`${item.title} ${item.excerpt}`, muted))
    .map((item) => {
      const isBoosted = matchesAnyKeyword(`${item.title} ${item.excerpt}`, boost)
      return isBoosted ? { ...item, boosted: true } : item
    })

  if (boost.length === 0) return filtered

  return [
    ...filtered.filter((item) => (item as { boosted?: boolean }).boosted),
    ...filtered.filter((item) => !(item as { boosted?: boolean }).boosted),
  ]
}
