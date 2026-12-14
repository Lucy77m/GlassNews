import type {
  SourceItem,
  TopicCluster,
  TopicDomainTheme,
} from '../../src/contracts/glassnews'
import { detectAiCircleMetadata } from '../../src/lib/ai-circle'
import type { SourceCategory } from './sources/types'

const CLUSTER_WINDOW_MS = 48 * 60 * 60 * 1000
const DEFAULT_SIMILARITY_THRESHOLD = 0.24

const EN_STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'this',
  'that',
  'after',
  'about',
  'into',
  'over',
  'under',
  'will',
  'have',
  'has',
  'are',
  'was',
  'were',
  'been',
  'more',
  'than',
  'when',
  'what',
  'where',
  'which',
  'http',
  'https',
  'www',
  'com',
  'html',
  'news',
  'new',
  'says',
  'said',
])

const ZH_STOP_BIGRAMS = new Set([
  '我们',
  '你们',
  '他们',
  '以及',
  '一个',
  '正在',
  '将会',
  '今日',
  '今天',
  '最新',
  '消息',
  '报道',
  '表示',
  '目前',
  '已经',
  '可以',
  '如何',
  '什么',
  '怎么',
  '为什么',
  '进行',
  '相关',
  '情况',
  '发布',
  '回应',
  '关注',
  '引发',
  '热议',
])

type BilingualConcept = {
  id: string
  enAliases: string[]
  zhAliases: string[]
}

const BILINGUAL_ENTITY_GROUPS: BilingualConcept[] = [
  { id: 'kanye', enAliases: ["kanye","ye"], zhAliases: ["侃爷","坎耶","kanye"] },
  { id: 'taylor swift', enAliases: ["taylor swift"], zhAliases: ["泰勒斯威夫特","霉霉","taylor swift"] },
  { id: 'nba', enAliases: ["nba"], zhAliases: ["美职篮","nba"] },
  { id: 'fifa', enAliases: ["fifa"], zhAliases: ["国际足联","fifa"] },
  { id: 'oscar', enAliases: ["oscar"], zhAliases: ["奥斯卡","oscar"] },
  { id: 'grammy', enAliases: ["grammy"], zhAliases: ["格莱美","grammy"] },
  { id: 'netflix', enAliases: ["netflix"], zhAliases: ["网飞","netflix"] },
  { id: 'disney', enAliases: ["disney"], zhAliases: ["迪士尼","disney"] },
  { id: 'steam', enAliases: ["steam"], zhAliases: ["蒸汽平台","steam"] },
  { id: 'openai', enAliases: ['openai'], zhAliases: ['openai'] },
  { id: 'gpt', enAliases: ['gpt', 'gpt-4', 'gpt-5', 'gpt-6', 'chatgpt'], zhAliases: ['chatgpt', 'gpt'] },
  { id: 'anthropic', enAliases: ['anthropic'], zhAliases: ['anthropic'] },
  { id: 'claude', enAliases: ['claude'], zhAliases: ['claude'] },
  { id: 'deepseek', enAliases: ['deepseek'], zhAliases: ['深度求索', 'deepseek'] },
  { id: 'kimi', enAliases: ['kimi', 'moonshot'], zhAliases: ['kimi', '月之暗面'] },
  { id: 'xai', enAliases: ['xai', 'x.ai'], zhAliases: ['xai'] },
  { id: 'deepmind', enAliases: ['deepmind', 'google deepmind'], zhAliases: ['deepmind', '深度思维'] },
  { id: 'huggingface', enAliases: ['huggingface', 'hugging face'], zhAliases: ['hugging face', 'huggingface'] },
  { id: 'zhipu', enAliases: ['zhipu', 'glm'], zhAliases: ['智谱', 'glm'] },
  { id: 'minimax', enAliases: ['minimax'], zhAliases: ['minimax'] },
  { id: 'gemini', enAliases: ['gemini'], zhAliases: ['gemini'] },
  { id: 'qwen', enAliases: ['qwen'], zhAliases: ['通义千问', '千问', 'qwen'] },
  { id: 'llama', enAliases: ['llama'], zhAliases: ['llama'] },
  { id: 'sora', enAliases: ['sora'], zhAliases: ['sora'] },
  { id: 'grok', enAliases: ['grok'], zhAliases: ['grok'] },
  { id: 'mistral', enAliases: ['mistral'], zhAliases: ['mistral'] },
  { id: 'cursor', enAliases: ['cursor'], zhAliases: ['cursor'] },
  { id: 'copilot', enAliases: ['copilot'], zhAliases: ['copilot'] },
  { id: 'nvidia', enAliases: ['nvidia'], zhAliases: ['英伟达', 'nvidia'] },
  { id: 'blackwell', enAliases: ['blackwell', 'b200', 'gb200'], zhAliases: ['blackwell', 'b200', 'gb200'] },
  { id: 'amd', enAliases: ['amd'], zhAliases: ['超威', 'amd'] },
  { id: 'intel', enAliases: ['intel'], zhAliases: ['英特尔', 'intel'] },
  { id: 'tsmc', enAliases: ['tsmc'], zhAliases: ['台积电', 'tsmc'] },
  { id: 'asml', enAliases: ['asml'], zhAliases: ['阿斯麦', 'asml'] },
  { id: 'qualcomm', enAliases: ['qualcomm', 'snapdragon'], zhAliases: ['高通', '骁龙'] },
  { id: 'samsung', enAliases: ['samsung'], zhAliases: ['三星'] },
  { id: 'apple', enAliases: ['apple'], zhAliases: ['苹果'] },
  { id: 'iphone', enAliases: ['iphone'], zhAliases: ['iphone'] },
  { id: 'ios', enAliases: ['ios'], zhAliases: ['ios'] },
  { id: 'microsoft', enAliases: ['microsoft'], zhAliases: ['微软'] },
  { id: 'google', enAliases: ['google', 'alphabet'], zhAliases: ['谷歌'] },
  { id: 'android', enAliases: ['android'], zhAliases: ['安卓'] },
  { id: 'meta', enAliases: ['meta'], zhAliases: ['meta'] },
  { id: 'amazon', enAliases: ['amazon', 'aws'], zhAliases: ['亚马逊'] },
  { id: 'tesla', enAliases: ['tesla'], zhAliases: ['特斯拉'] },
  { id: 'spacex', enAliases: ['spacex', 'starship'], zhAliases: ['spacex', '星舰'] },
  { id: 'starlink', enAliases: ['starlink'], zhAliases: ['星链'] },
  { id: 'netflix', enAliases: ['netflix'], zhAliases: ['奈飞'] },
  { id: 'boeing', enAliases: ['boeing'], zhAliases: ['波音'] },
  { id: 'airbus', enAliases: ['airbus'], zhAliases: ['空客'] },
  { id: 'huawei', enAliases: ['huawei', 'harmonyos'], zhAliases: ['华为', '鸿蒙'] },
  { id: 'xiaomi', enAliases: ['xiaomi', 'su7'], zhAliases: ['小米', 'su7'] },
  { id: 'bytedance', enAliases: ['bytedance', 'douyin'], zhAliases: ['字节跳动', '字节', '抖音'] },
  { id: 'tiktok', enAliases: ['tiktok'], zhAliases: ['tiktok'] },
  { id: 'alibaba', enAliases: ['alibaba'], zhAliases: ['阿里巴巴', '阿里'] },
  { id: 'tencent', enAliases: ['tencent', 'wechat'], zhAliases: ['腾讯', '微信'] },
  { id: 'baidu', enAliases: ['baidu'], zhAliases: ['百度'] },
  { id: 'byd', enAliases: ['byd'], zhAliases: ['比亚迪'] },
  { id: 'catl', enAliases: ['catl'], zhAliases: ['宁德时代'] },
  { id: 'nio', enAliases: ['nio'], zhAliases: ['蔚来'] },
  { id: 'dji', enAliases: ['dji'], zhAliases: ['大疆'] },
  { id: 'unitree', enAliases: ['unitree'], zhAliases: ['宇树'] },
  { id: 'github', enAliases: ['github'], zhAliases: ['github'] },
  { id: 'linux', enAliases: ['linux'], zhAliases: ['linux'] },
  { id: 'rust', enAliases: ['rust'], zhAliases: ['rust'] },
  { id: 'python', enAliases: ['python'], zhAliases: ['python'] },
  { id: 'typescript', enAliases: ['typescript'], zhAliases: ['typescript'] },
  { id: 'kubernetes', enAliases: ['kubernetes', 'k8s'], zhAliases: ['kubernetes', 'k8s'] },
  { id: 'sqlite', enAliases: ['sqlite'], zhAliases: ['sqlite'] },
  { id: 'ollama', enAliases: ['ollama'], zhAliases: ['ollama'] },
  { id: 'musk', enAliases: ['musk', 'elon musk'], zhAliases: ['马斯克'] },
  { id: 'altman', enAliases: ['altman', 'sam altman'], zhAliases: ['奥特曼', '奥尔特曼'] },
  { id: 'huang', enAliases: ['jensen huang'], zhAliases: ['黄仁勋'] },
  { id: 'cook', enAliases: ['tim cook'], zhAliases: ['库克'] },
  { id: 'trump', enAliases: ['trump'], zhAliases: ['特朗普', '川普'] },
  { id: 'fed', enAliases: ['federal reserve', 'the fed', 'fomc', 'jerome powell'], zhAliases: ['美联储', '鲍威尔'] },
  { id: 'pboc', enAliases: ['pboc', 'central bank'], zhAliases: ['央行'] },
  { id: 'eu', enAliases: ['european union', 'eu'], zhAliases: ['欧盟'] },
  { id: 'bitcoin', enAliases: ['bitcoin', 'btc'], zhAliases: ['比特币'] },
  { id: 'ethereum', enAliases: ['ethereum'], zhAliases: ['以太坊'] },
  { id: 'nasdaq', enAliases: ['nasdaq'], zhAliases: ['纳斯达克'] },
  { id: 'sp500', enAliases: ['s&p 500', 's&p500'], zhAliases: ['标普500', '标普'] },
  { id: 'oil', enAliases: ['crude oil', 'brent', 'oil tankers', 'oil price'], zhAliases: ['原油', '油价', '油轮'] },
  { id: 'hormuz', enAliases: ['hormuz'], zhAliases: ['霍尔木兹'] },
  { id: 'iran', enAliases: ['iran'], zhAliases: ['伊朗'] },
  { id: 'nintendo', enAliases: ['nintendo', 'switch 2'], zhAliases: ['任天堂', 'switch 2'] },
  { id: 'sony', enAliases: ['sony', 'playstation'], zhAliases: ['索尼', 'playstation'] },
  { id: 'rivian', enAliases: ['rivian'], zhAliases: ['rivian'] },
]

const BILINGUAL_FACET_GROUPS: BilingualConcept[] = [
  { id: 'open-source', enAliases: ['open-source', 'open source', 'open-weight', 'open weights'], zhAliases: ['开源'] },
  { id: 'tariff', enAliases: ['tariff', 'tariffs'], zhAliases: ['关税'] },
  { id: 'rate', enAliases: ['rate cut', 'rate cuts', 'interest rate', 'interest rates', 'rate hike'], zhAliases: ['降息', '加息', '利率', '降准'] },
  { id: 'earnings', enAliases: ['earnings', 'revenue', 'quarterly', 'profit'], zhAliases: ['财报', '营收', '净利润', '盈利'] },
  { id: 'chip', enAliases: ['chip', 'chips', 'semiconductor', 'gpu', 'hbm'], zhAliases: ['芯片', '半导体', '显卡'] },
  { id: 'compute', enAliases: ['inference', 'throughput', 'compute', 'data center'], zhAliases: ['算力', '推理', '数据中心', '吞吐'] },
  { id: 'layoff', enAliases: ['layoff', 'layoffs', 'job cuts', 'cut jobs'], zhAliases: ['裁员'] },
  { id: 'antitrust', enAliases: ['antitrust', 'monopoly'], zhAliases: ['反垄断', '垄断'] },
  { id: 'regulation', enAliases: ['regulation', 'ban', 'banned', 'sanction', 'sanctions', 'export control', 'crackdown'], zhAliases: ['监管', '禁令', '禁止', '制裁', '出口管制'] },
  { id: 'launch', enAliases: ['launch', 'launches', 'launched', 'release', 'released', 'releases', 'unveil', 'unveils'], zhAliases: ['发布', '推出', '上线', '正式'] },
  { id: 'autonomous', enAliases: ['autonomous', 'autonomy', 'self-driving', 'robotaxi', 'fsd'], zhAliases: ['自动驾驶', '智驾', '无人驾驶', 'fsd'] },
  { id: 'robot', enAliases: ['robot', 'robots', 'humanoid', 'robotics'], zhAliases: ['机器人', '人形机器人'] },
  { id: 'security', enAliases: ['breach', 'vulnerability', 'outage', 'leak', 'hacked'], zhAliases: ['漏洞', '泄露', '宕机', '崩溃', '安全事故'] },
  { id: 'acquisition', enAliases: ['acquire', 'acquisition', 'merger', 'buyout'], zhAliases: ['收购', '并购', '合并'] },
  { id: 'ipo', enAliases: ['ipo', 'public offering'], zhAliases: ['上市', 'ipo', '招股'] },
  { id: 'agent', enAliases: ['agent', 'agents', 'agentic'], zhAliases: ['智能体'] },
  { id: 'reasoning', enAliases: ['reasoning', 'benchmark', 'foundation model', 'large language model'], zhAliases: ['大模型', '基准测试', '推理模型'] },
  { id: 'inflation', enAliases: ['inflation', 'cpi', 'recession'], zhAliases: ['通胀', '衰退'] },
  { id: 'lawsuit', enAliases: ['lawsuit', 'lawsuits', 'sued', 'court ruling'], zhAliases: ['起诉', '诉讼', '法院', '裁定'] },
  { id: 'conflict', enAliases: ['strike', 'strikes', 'blast', 'attack', 'ceasefire'], zhAliases: ['袭击', '打击', '爆炸', '冲突', '停火'] },
  { id: 'pricing', enAliases: ['pricing', 'discount', 'subsidy', 'price cut'], zhAliases: ['降价', '涨价', '定价', '补贴'] },
  { id: 'recall', enAliases: ['recall'], zhAliases: ['召回'] },
  { id: 'funding', enAliases: ['funding', 'valuation', 'raised'], zhAliases: ['融资', '估值'] },
]

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function compileConceptMatchers(groups: BilingualConcept[]): Array<{ id: string; pattern: RegExp }> {
  return groups.map((group) => {
    const parts: string[] = []
    for (const alias of group.enAliases) {
      parts.push(`\\b${escapeRegex(alias)}\\b`)
    }
    for (const alias of group.zhAliases) {
      parts.push(escapeRegex(alias))
    }
    return {
      id: group.id,
      pattern: new RegExp(parts.join('|'), 'i'),
    }
  })
}

const ENTITY_MATCHERS = compileConceptMatchers(BILINGUAL_ENTITY_GROUPS)
const FACET_MATCHERS = compileConceptMatchers(BILINGUAL_FACET_GROUPS)

const HIGH_SIGNAL_TERMS = new Set([
  'openai',
  'deepseek',
  'anthropic',
  'claude',
  'gpt',
  'gemini',
  'nvidia',
  'blackwell',
  'apple',
  'tesla',
  'microsoft',
  'google',
  'meta',
  'amazon',
  'huawei',
  'xiaomi',
  'bytedance',
  'alibaba',
  'tencent',
  'baidu',
  'qwen',
  'llama',
  'sora',
  '英伟达',
  '苹果',
  '特斯拉',
  '微软',
  '谷歌',
  '华为',
  '小米',
  '字节',
  '阿里',
  '腾讯',
  '百度',
  '比亚迪',
  '宁德时代',
  '大模型',
  '人工智能',
  '开源',
  '芯片',
  '算力',
  '机器人',
  '自动驾驶',
  '美联储',
  '央行',
  '降息',
  '关税',
  'a股',
  '港股',
  '美股',
  '黄金',
  '原油',
  'g20',
])

const STRIP_TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'spm',
  'ref',
  'at_medium',
  'at_campaign',
])

export function canonicalizeReferenceUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim())
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    parsed.hash = ''
    parsed.hostname = parsed.hostname.toLowerCase().replace(/^www\./, '')
    for (const key of [...parsed.searchParams.keys()]) {
      if (STRIP_TRACKING_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key)
      }
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/'
    const query = parsed.searchParams.toString()
    return `${parsed.hostname}${cleanPath}${query ? `?${query}` : ''}`
  } catch {
    return null
  }
}

export function extractCanonicalUrls(primaryUrl?: string, text = ''): Set<string> {
  const urls = new Set<string>()
  if (primaryUrl) {
    const canon = canonicalizeReferenceUrl(primaryUrl)
    if (canon) urls.add(canon)
  }
  const inlineMatches = text.match(/https?:\/\/[^\s"'<>)\]]+/gi) ?? []
  for (const raw of inlineMatches) {
    const canon = canonicalizeReferenceUrl(raw)
    if (canon) urls.add(canon)
  }
  return urls
}

function isPredominantlyCjk(text: string): boolean {
  const cjkCount = (text.match(/[\u3400-\u9fff]/g) ?? []).length
  if (cjkCount === 0) return false
  const latinCount = (text.match(/[a-zA-Z]/g) ?? []).length
  return cjkCount >= Math.max(4, latinCount * 0.2)
}

function isSpecificModelOrRepoToken(token: string): boolean {
  if (token.length < 2) return false
  if (/^20\d{2}$/.test(token)) return false
  if (EN_STOP_WORDS.has(token)) return false
  return /[a-z]/.test(token) && (/\d/.test(token) || token.includes('-') || token.includes('/'))
}

function extractBilingualConcepts(text: string): {
  entities: Set<string>
  facets: Set<string>
  specificTokens: Set<string>
} {
  const entities = new Set<string>()
  const facets = new Set<string>()
  const specificTokens = new Set<string>()

  for (const matcher of ENTITY_MATCHERS) {
    if (matcher.pattern.test(text)) {
      entities.add(matcher.id)
    }
  }
  for (const matcher of FACET_MATCHERS) {
    if (matcher.pattern.test(text)) {
      facets.add(matcher.id)
    }
  }

  const tokens = text.toLowerCase().match(/[a-z0-9][a-z0-9._/-]{1,}/g) ?? []
  for (const token of tokens) {
    if (isSpecificModelOrRepoToken(token)) {
      specificTokens.add(token)
    }
  }

  return { entities, facets, specificTokens }
}

function addWeightedSegment(weights: Map<string, number>, text: string, baseWeight: number): void {
  const normalized = text.toLowerCase()
  const enTokens = normalized.match(/[a-z0-9][a-z0-9._-]{1,}/g) ?? []
  for (const token of enTokens) {
    if (EN_STOP_WORDS.has(token)) continue
    const boost = HIGH_SIGNAL_TERMS.has(token) ? 2.2 : 1
    weights.set(token, (weights.get(token) ?? 0) + baseWeight * boost)
  }

  const zhRuns = normalized.match(/[\u3400-\u9fff]{2,}/g) ?? []
  for (const run of zhRuns) {
    for (let i = 0; i < run.length - 1; i += 1) {
      const bigram = run.slice(i, i + 2)
      if (ZH_STOP_BIGRAMS.has(bigram)) continue
      const boost = HIGH_SIGNAL_TERMS.has(bigram) ? 1.8 : 1
      weights.set(bigram, (weights.get(bigram) ?? 0) + baseWeight * boost)
    }
  }

  for (const term of HIGH_SIGNAL_TERMS) {
    if (/[\u3400-\u9fff]/.test(term) && normalized.includes(term)) {
      const key = `term:${term}`
      weights.set(key, (weights.get(key) ?? 0) + baseWeight * 2.2)
    }
  }

  for (const matcher of ENTITY_MATCHERS) {
    if (matcher.pattern.test(normalized)) {
      const key = `ent:${matcher.id}`
      weights.set(key, (weights.get(key) ?? 0) + baseWeight * 2.2)
    }
  }
}

export function tokenizeWeighted(title: string, excerpt = ''): Map<string, number> {
  const weights = new Map<string, number>()
  addWeightedSegment(weights, title, 2)
  if (excerpt && excerpt !== title) {
    addWeightedSegment(weights, excerpt, 1)
  }
  return weights
}

export function computeWeightedSimilarity(
  left: Map<string, number>,
  right: Map<string, number>,
): number {
  if (left.size === 0 || right.size === 0) return 0
  let intersection = 0
  let total = 0
  for (const [key, weight] of left) {
    total += weight
    intersection += Math.min(weight, right.get(key) ?? 0)
  }
  if (!intersection) return 0
  for (const weight of right.values()) total += weight
  return intersection / (total - intersection)
}

function intersectCount(left: Set<string>, right: Set<string>): number {
  let count = 0
  for (const item of left) {
    if (right.has(item)) count += 1
  }
  return count
}

// Each headline participates in many comparisons during a sync. Cache only immutable text features.
function features(title: string, excerpt: string) {
  const key = title.length + ':' + title + excerpt
  const hit = featureCache.get(key)
  if (hit) return hit
  const text = title + ' ' + excerpt
  const value = {
    concepts: extractBilingualConcepts(text),
    weights: tokenizeWeighted(title, excerpt),
    cjk: isPredominantlyCjk(text),
    urls: extractCanonicalUrls(undefined, text),
  }
  if (featureCache.size >= 4096) featureCache.delete(featureCache.keys().next().value!)
  featureCache.set(key, value)
  return value
}
const featureCache = new Map<string, {
  concepts: ReturnType<typeof extractBilingualConcepts>
  weights: Map<string, number>
  cjk: boolean
  urls: Set<string>
}>()

function computeCrossLingualResonance(left: ReturnType<typeof extractBilingualConcepts>, right: ReturnType<typeof extractBilingualConcepts>): number {

  const sharedEntities = intersectCount(left.entities, right.entities)
  const sharedSpecific = intersectCount(left.specificTokens, right.specificTokens)
  const sharedFacets = intersectCount(left.facets, right.facets)

  // Anti-false-merge gate: cross-lingual merge requires at least one named entity (or specific repo/model tag)
  // PLUS at least one corroborating entity, specific tag, or event facet.
  const entitySignals = sharedEntities + sharedSpecific
  if (entitySignals < 1 || entitySignals + sharedFacets < 2) {
    return 0
  }

  return Math.min(0.92, 0.16 + entitySignals * 0.1 + sharedFacets * 0.06)
}

export interface ClusterMatchSource {
  title: string
  excerpt: string
  publishedAt: string
  url?: string
}

export interface ClusterMatchCandidate {
  id?: string
  headline: string
  neutralSummary: string
  updatedAt?: string
  sourceUrls?: string[]
}

const urlCache = new Map<string, string | null>()
function cachedCanonicalUrl(url: string) {
  if (!urlCache.has(url)) {
    if (urlCache.size >= 4096) urlCache.delete(urlCache.keys().next().value!)
    urlCache.set(url, canonicalizeReferenceUrl(url))
  }
  return urlCache.get(url)
}

export function computeTopicSimilarity(
  source: ClusterMatchSource,
  candidate: ClusterMatchCandidate,
  options: { windowMs?: number } = {},
): number {
  return scoreCandidate(source, candidate, options.windowMs ?? CLUSTER_WINDOW_MS)
}

function scoreCandidate(
  source: ClusterMatchSource,
  candidate: ClusterMatchCandidate,
  windowMs: number,
  left = features(source.title, source.excerpt),
  primary = source.url && cachedCanonicalUrl(source.url),
  srcTime = Date.parse(source.publishedAt),
): number {
  if (candidate.updatedAt && Math.abs(srcTime - Date.parse(candidate.updatedAt)) > windowMs) return 0
  const right = features(candidate.headline, candidate.neutralSummary)
  if (primary && right.urls.has(primary)) return 0.85
  for (const url of left.urls) if (right.urls.has(url)) return 0.85
  if (primary || left.urls.size) {
    for (const raw of candidate.sourceUrls ?? []) {
      const url = cachedCanonicalUrl(raw)
      if (url && (url === primary || left.urls.has(url))) return 0.85
    }
  }
  if (left.cjk !== right.cjk) return computeCrossLingualResonance(left.concepts, right.concepts)
  return computeWeightedSimilarity(left.weights, right.weights)
}

export function pickBestMatchingTopic(
  source: ClusterMatchSource,
  candidates: Array<ClusterMatchCandidate & { id: string }>,
  threshold = DEFAULT_SIMILARITY_THRESHOLD,
): { id: string; score: number } | null {
  let best: { id: string; score: number } | null = null
  const left = features(source.title, source.excerpt)
  const primary = source.url && cachedCanonicalUrl(source.url)
  const time = Date.parse(source.publishedAt)
  for (const candidate of candidates) {
    const score = scoreCandidate(source, candidate, CLUSTER_WINDOW_MS, left, primary, time)
    if (score >= threshold && (!best || score > best.score)) {
      best = { id: candidate.id, score }
    }
  }
  return best
}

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
      /\b(?:pitchfork|tmz|ye|kanye|hip[ -]?hop|rap|rapper|grammy|oscar|hollywood|celebrity|billboard|anime|manga|movie|film|box office|tv|series|actor|actress|music|album|concert|game|gaming|nintendo|switch|playstation|steam|book|novel|streaming|netflix|youtube|creator|podcast|festival)\b|(?:电影|票房|电视剧|综艺|演唱会|音乐|歌手|明星|演员|游戏|电竞|说唱|嘻哈|乐队|专辑|番剧|漫展|二次元|动漫|小说|阅读|效率|摄影|创作者|版权|短剧|文旅)/gi,
    weight: 2,
  },
]

export function inferTopicCategory(
  text: string,
  fallbackCategory: SourceCategory = 'hot',
): SourceCategory {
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
    if (s.platform !== 'rss') return rank <= 3 ? 26 : rank <= 10 ? 18 : rank <= 25 ? 10 : 4
    const position = rank <= 3 ? 20 : rank <= 10 ? 14 : rank <= 20 ? 8 : 0
    const hours = (now - Date.parse(s.publishedAt)) / 3600000
    const freshness = hours < 0 ? 0 : hours <= 2 ? 18 : hours <= 6 ? 14 : hours <= 12 ? 10 : hours <= 24 ? 6 : hours <= 48 ? 2 : 0
    return position + freshness
  }))
  const maxEngagement = sources.reduce((max, s) => Math.max(max, s.engagementScore || 0), 0)
  const engagementBonus = maxEngagement > 0 ? Math.min(20, Math.round(Math.log10(maxEngagement + 10) * 3)) : 0
  const multiPlatformBonus = Math.max(0, distinctPlatforms - 1) * 14
  const countBonus = Math.min(18, sources.length * 4)

  return Math.max(10, Math.min(100, 12 + rankBonus + multiPlatformBonus + countBonus + engagementBonus))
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
