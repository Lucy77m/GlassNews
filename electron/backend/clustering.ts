import type {
  SourceItem,
  TopicCluster,
  TopicDomainTheme,
} from '../../src/contracts/glassnews'
import { detectAiCircleMetadata } from '../../src/lib/ai-circle'
import type { SourceCategory } from './sources/types'
import { EN_STOP_WORDS, ZH_STOP_BIGRAMS, ENTITY_MATCHERS, FACET_MATCHERS, normalizeClusteringText } from './clustering-ontology'
import {
  CORROBORATING_ACTION_FAMILIES,
  computeSalientOverlap,
  detectSportGender,
  extractEventActionFamilies,
  extractHeadlineSalientTokens,
  hasContradictoryEventFrame,
  hasGenderCompetitionMismatch,
  isDigestOrRoundup,
  normalizeEnglishToken,
  staticNewsTermWeight,
  clustering, compareLanguages, detectDominantLanguage, extractEntityKeys,
  extractModels, extractSalientLatinTokens,
  generalizationPenaltyFactor,
  timeSpanDecayFactor,
} from './clustering-features'

const CLUSTER_WINDOW_MS = 48 * 60 * 60 * 1000
const DEFAULT_SIMILARITY_THRESHOLD = 0.24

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
  return /[a-z]/.test(token) && (/\d/.test(token) || /^[a-z][\w-]+\/[a-z][\w-]+$/.test(token))
}

const VERSION_PATTERN = /\b(gpt|iphone|pixel|claude(?:\s+(?:opus|sonnet|haiku))?|gemini|deepseek(?:\s+v)?|llama|qwen|grok|glm|switch|playstation)[\s-]*(\d+(?:\.\d+){0,2}[a-z]?)(?:\b|(?=[-]))/g
const COMPARES_VERSIONS = /\b(?:vs|versus|compares?|comparison|outperform|upgrade from)\b|对比|超越|比拼|升级自/
const GENERIC_ENTITIES = new Set(['china', 'us', 'apple', 'tesla', 'trump', 'google', 'microsoft', 'amazon', 'meta', 'nvidia', 'openai', 'anthropic', 'japan', 'uk', 'france'])
const GENERIC_FACETS = new Set(['formal-announcement', 'launch', 'milestone', 'contract', 'energy'])
const ENTITY_ROLES = [
  new Set(['boston celtics', 'los angeles lakers', 'oklahoma city thunder', 'philadelphia eagles', 'kansas city chiefs']),
  new Set(['beyonce', 'bad bunny', 'rosalia', 'kanye', 'taylor swift', 'kendrick lamar', 'billie eilish']),
  new Set(['roman telescope', 'osiris-rex', 'artemis', 'perseverance', 'curiosity', 'webb']),
]
const CONSOLE_ENTITIES = ['nintendo', 'playstation 5', 'switch 2']
const GAME_TITLES = ['mario-kart-world', 'zelda', 'pokemon', 'warcraft', 'minecraft', 'gta', 'black myth']

export function extractEventNumbers(text: string): Set<string> {
  return extractNormalizedEventNumbers(normalizeClusteringText(text))
}

function extractNormalizedEventNumbers(text: string): Set<string> {
  const normalized = text.replace(/\b(?:19|20)\d{2}[-/]\d{1,2}[-/]\d{1,2}\b|\d{1,2}月\d{1,2}日/g, ' ')
  const values = new Set<string>()
  const patterns: Array<[string, RegExp]> = [
    ['magnitude', /(?:magnitude\s*[- ]?|震级\s*)?(\d\.\d)(?=\s*(?:级|magnitude\b))|(?:magnitude\s*[- ]?)(\d\.\d)/g],
    ['people', /\b(\d{2,6})(?=\s*(?:人|people\b|dead\b|killed\b|injured\b))/g],
    ['eur', /\b(\d+(?:\.\d+)?)(?=\s*(?:欧元|euros?\b|eur\b))|€\s*(\d+(?:\.\d+)?)/g],
    ['amount', /\b(\d+(?:\.\d+)?)(?=\s*(?:bn\b|billion\b|亿|万))/g],
  ]
  for (const [unit, pattern] of patterns) {
    for (const match of normalized.matchAll(pattern)) {
      const value = match[1] ?? match[2]
      if (value && (unit === 'magnitude' || !/^(?:19|20)\d{2}$/.test(value))) values.add(unit + ':' + Number(value))
    }
  }
  for (const match of normalized.matchAll(VERSION_PATTERN)) values.add('model:' + match[1].replace(/\s+/g, '-') + '-' + match[2])
  for (const token of normalized.match(/\bv\d+(?:\.\d+)+(?:-[a-z0-9]+)*\b/g) ?? []) values.add('version:' + token)
  return values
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

const CJK_SIGNAL_TERMS = [...HIGH_SIGNAL_TERMS].filter((term) => /[\u3400-\u9fff]/.test(term))

function addWeightedSegment(weights: Map<string, number>, normalized: string, baseWeight: number, entities?: Set<string>): void {
  const enTokens = normalized.match(/[a-z0-9][a-z0-9._'-]{1,}/g) ?? []
  for (const rawToken of enTokens) {
    const token = normalizeEnglishToken(rawToken)
    if (!token || token.length < 2 || EN_STOP_WORDS.has(token) || EN_STOP_WORDS.has(rawToken)) continue
    const boost = HIGH_SIGNAL_TERMS.has(token) || HIGH_SIGNAL_TERMS.has(rawToken) ? 2.2 : 1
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

  for (const term of CJK_SIGNAL_TERMS) {
    if (normalized.includes(term)) {
      const key = `term:${term}`
      weights.set(key, (weights.get(key) ?? 0) + baseWeight * 2.2)
    }
  }

  const matchingEntities = entities ?? ENTITY_MATCHERS.filter(({ pattern }) => pattern.test(normalized)).map(({ id }) => id)
  for (const entity of matchingEntities) {
    const key = `ent:${entity}`
    weights.set(key, (weights.get(key) ?? 0) + baseWeight * 2.2)
  }
}

export function tokenizeWeighted(title: string, excerpt = ''): Map<string, number> {
  const weights = new Map<string, number>()
  addWeightedSegment(weights, normalizeClusteringText(title), 2)
  if (excerpt && excerpt !== title) {
    addWeightedSegment(weights, normalizeClusteringText(excerpt), 1)
  }
  return weights
}

export function computeWeightedSimilarity(
  left: Map<string, number>,
  right: Map<string, number>,
  weightFor: (key: string) => number = staticNewsTermWeight,
): number {
  if (left.size === 0 || right.size === 0) return 0
  let intersection = 0
  let total = 0
  for (const [key, weight] of left) {
    const idf = weightFor(key)
    total += weight * idf
    intersection += Math.min(weight, right.get(key) ?? 0) * idf
  }
  if (!intersection) return 0
  for (const [key, weight] of right) total += weight * weightFor(key)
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
  const headline = normalizeClusteringText(title)
  const normalized = excerpt ? normalizeClusteringText(text) : headline
  const concepts = extractBilingualConcepts(normalized)
  const titleConcepts = extractBilingualConcepts(headline)
  const actions = extractEventActionFamilies(normalized)
  const titleActions = extractEventActionFamilies(headline)
  const titleWeights = new Map<string, number>()
  addWeightedSegment(titleWeights, headline, 2, excerpt ? undefined : concepts.entities)
  const weights = new Map<string, number>(titleWeights)
  if (excerpt && excerpt !== title) addWeightedSegment(weights, normalizeClusteringText(excerpt), 1)
  const gender = detectSportGender(normalized)
  const value = {
    concepts,
    titleConcepts,
    actions,
    titleActions,
    weights,
    titleWeights,
    salient: extractHeadlineSalientTokens(title),
    isDigest: isDigestOrRoundup(title, excerpt),
    cjk: isPredominantlyCjk(text),
    urls: extractCanonicalUrls(undefined, text),
    events: extractNormalizedEventNumbers(normalized),
    titleEvents: extractNormalizedEventNumbers(headline),
    headline,
    category: inferNormalizedCategory(headline, 'hot'),
    versions: Array.from(headline.matchAll(VERSION_PATTERN), (match) => [match[1].split(/\s+/)[0]!, match[2]] as const),
    womensSport: gender.womens,
    mensSport: gender.mens,
    rawTitle: title,
    rawExcerpt: excerpt,
  }
  if (featureCache.size >= 4096) featureCache.delete(featureCache.keys().next().value!)
  featureCache.set(key, value)
  return value
}
type TextFeatures = ReturnType<typeof features>
const featureCache = new Map<string, {
  concepts: ReturnType<typeof extractBilingualConcepts>
  titleConcepts: ReturnType<typeof extractBilingualConcepts>
  actions: Set<string>
  titleActions: Set<string>
  weights: Map<string, number>
  titleWeights: Map<string, number>
  salient: Set<string>
  isDigest: boolean
  cjk: boolean
  urls: Set<string>
  events: Set<string>
  titleEvents: Set<string>
  headline: string
  category: SourceCategory
  versions: Array<readonly [string, string]>
  womensSport: boolean
  mensSport: boolean
  rawTitle: string
  rawExcerpt: string
}>()

function contradictsVersion(left: TextFeatures, right: TextFeatures): boolean {
  if (!left.versions.length || !right.versions.length ||
      COMPARES_VERSIONS.test(left.headline) || COMPARES_VERSIONS.test(right.headline)) return false
  return left.versions.some(([family, version]) => {
    const other = right.versions.filter(([key]) => key === family)
    return other.length > 0 && other.every(([, value]) => value !== version) &&
      !left.versions.some(([key, value]) => key === family && other.some(([, target]) => value === target))
  })
}

function contradictoryEvents(left: TextFeatures, right: TextFeatures, headingsOnly = false): boolean {
  if (hasContradictoryEventFrame(left.headline, right.headline)) return true
  if (hasGenderCompetitionMismatch(left, right)) return true
  // In cross-language comparisons only headlines can hard-veto a domain or actor.
  // The same-language branch keeps the original full-text behavior.
  const l = headingsOnly ? left.titleConcepts : left.concepts
  const r = headingsOnly ? right.titleConcepts : right.concepts
  const a = [...l.facets].filter((facet) => !GENERIC_FACETS.has(facet))
  const b = [...r.facets].filter((facet) => !GENERIC_FACETS.has(facet))
  const incompatible = [
    ['earnings', 'recall', 'launch', 'layoff', 'acquisition'],
    ['outage', 'launch', 'earnings'],
    ['earthquake', 'flood', 'fire', 'storm'],
  ]
  for (const group of ENTITY_ROLES) {
    const leftActors = [...l.entities].filter((id) => group.has(id))
    const rightActors = new Set([...r.entities].filter((id) => group.has(id)))
    if (leftActors.length && rightActors.size && !leftActors.some((id) => rightActors.has(id))) return true
  }
  if (a.includes('summit') && b.includes('summit') &&
      a.includes('traffic-advisory') !== b.includes('traffic-advisory')) return true
  const leftHasGameTitle = GAME_TITLES.some((key) => l.entities.has(key))
  const rightHasGameTitle = GAME_TITLES.some((key) => r.entities.has(key))
  if (CONSOLE_ENTITIES.some((key) => l.entities.has(key) && r.entities.has(key)) &&
    leftHasGameTitle !== rightHasGameTitle) return true
  const bFacetSet = new Set(b)
  if (a.some((facet) => bFacetSet.has(facet))) return false
  return incompatible.some((group) => {
    const groupSet = new Set(group)
    return a.some((facet) => groupSet.has(facet)) && b.some((facet) => groupSet.has(facet))
  })
}

function semanticSimilarity(
  left: TextFeatures,
  right: TextFeatures,
  weight?: (key: string) => number,
  translated?: (title: string) => string | undefined,
): number {
  if (contradictsVersion(left, right)) return 0
  const xl = compareLanguages(
    { title: left.rawTitle, excerpt: left.rawExcerpt },
    { title: right.rawTitle, excerpt: right.rawExcerpt },
  )
  if (xl === 'conflict' || xl === 'unanchored' || contradictoryEvents(left, right, xl !== null)) return 0
  if (left.headline && left.headline === right.headline) return 1
  const titleLex = computeWeightedSimilarity(left.titleWeights, right.titleWeights, weight)
  // 早报/汇总/多事件合集黑洞拦截：禁止靠导语实体顺带吸附单事件或其他早报
  if (left.isDigest || right.isDigest) {
    const minDigestTitleLex = left.isDigest && right.isDigest ? 0.5 : 0.45
    return titleLex >= minDigestTitleLex ? titleLex : 0
  }
  const salientStats = computeSalientOverlap(left.salient, right.salient)
  const titleEntitiesShared = [...left.titleConcepts.entities].filter((entity) => right.titleConcepts.entities.has(entity))
  const titleFacetsShared = [...left.titleConcepts.facets].filter((facet) => right.titleConcepts.facets.has(facet))
  const titleModels = intersectCount(left.titleConcepts.specificTokens, right.titleConcepts.specificTokens)
  const titleDates = intersectCount(left.titleEvents, right.titleEvents)
  const titleActionsShared = [...left.titleActions].filter((action) => right.titleActions.has(action))
  // 主题锚定：导语实体/事件证据必须在标题层面有最小锚点（共享词/显著专名/标题概念）才可参与语义佐证，
  // 避免长导语中顺带提及某公司或模型名就把无关文章吸并。
  const anchored = titleLex >= 0.05 || salientStats.shared >= 1 ||
    titleEntitiesShared.length > 0 || titleFacetsShared.length > 0 || titleModels > 0 || titleDates > 0 || titleActionsShared.length > 0
  const entities = anchored
    ? [...left.concepts.entities].filter((entity) => right.concepts.entities.has(entity))
    : []
  const facets = anchored
    ? [...left.concepts.facets].filter((facet) => right.concepts.facets.has(facet))
    : []
  const models = anchored ? intersectCount(left.concepts.specificTokens, right.concepts.specificTokens) : 0
  const dates = anchored ? intersectCount(left.events, right.events) : 0
  const actions = anchored
    ? [...left.actions].filter((action) => right.actions.has(action) && CORROBORATING_ACTION_FAMILIES.has(action))
    : []
  const notable = entities.filter((entity) => !GENERIC_ENTITIES.has(entity)).length
  const strongFacets = facets.filter((facet) => !GENERIC_FACETS.has(facet)).length
  const sharedWorks = anchored
    ? [...left.salient].filter((token) => token.startsWith('q:') && right.salient.has(token)).length
    : 0
  const fullLexical = computeWeightedSimilarity(left.weights, right.weights, weight)
  const lexical = Math.max(fullLexical, titleLex * 0.94)
  // 单一实体（含泛实体）且缺少型号/事件数字/动作谓词/强特征/共享作品名时收紧防误合并。
  if (
    entities.length === 1 &&
    !models &&
    !dates &&
    !actions.length &&
    strongFacets === 0 &&
    sharedWorks === 0 &&
    lexical < 0.32 &&
    titleLex < 0.26 &&
    salientStats.shared < 2
  ) {
    return xl ?? 0
  }
  const corroborated = models > 0 || dates > 0 ||
    (notable > 0 && (entities.length > 1 || strongFacets > 0 || sharedWorks > 0)) ||
    (entities.length > 0 && strongFacets > 1) ||
    (strongFacets > 0 && actions.length > 0) ||
    (entities.length > 1 && actions.length > 0)
  const semantic = corroborated ? Math.min(0.84,
    0.12 + notable * 0.09 + Math.min(entities.length, 3) * 0.035 + Math.min(facets.length, 3) * 0.05 +
    Math.min(sharedWorks, 2) * 0.05 + Math.min(actions.length, 2) * 0.08 +
    Math.min(models, 2) * 0.18 + Math.min(dates, 2) * 0.13,
  ) : 0
  const salientBoost =
    salientStats.shared >= 2 && salientStats.overlapCoeff >= 0.5 && titleLex >= 0.14
      ? Math.min(0.42, 0.18 + salientStats.jaccard * 0.35 + titleLex * 0.3)
      : 0
  let score = Math.max(lexical, semantic, salientBoost)
  // Stratum 2 低重叠泛化实体惩罚：抑制仅凭泛实体共现的误合并。
  score *= generalizationPenaltyFactor({
    entities: entities.length,
    notable,
    strongFacets,
    models,
    dates,
    actions: actions.length,
    salientShared: salientStats.shared,
    lexical,
  })
  if (xl !== null) score = Math.max(score, xl)
  if (left.cjk !== right.cjk) {
    if (translated) {
      const leftTranslation = translated(left.headline)
      const rightTranslation = translated(right.headline)
      if (leftTranslation) score = Math.max(score, computeWeightedSimilarity(tokenizeWeighted(leftTranslation), right.weights, weight))
      if (rightTranslation) score = Math.max(score, computeWeightedSimilarity(left.weights, tokenizeWeighted(rightTranslation), weight))
    }
  }
  if ((left.category === 'sports' && ['finance', 'ai'].includes(right.category)) ||
      (right.category === 'sports' && ['finance', 'ai'].includes(left.category))) score *= 0.55
  return score
}

export interface ClusterMatchSource {
  title: string
  excerpt: string
  publishedAt: string
  url?: string
  publisher?: string
}

export interface ClusterMatchCandidate {
  id?: string
  headline: string
  neutralSummary: string
  updatedAt?: string
  sourceUrls?: string[]
  representatives?: ClusterMatchSource[]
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
  return semanticSimilarity(left, right)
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

type Candidate = ClusterMatchCandidate & { id: string }
type CandidateEntry = {
  candidate: Candidate
  titles: TextFeatures[]
  urls: Set<string>
  signals: Map<string, number>
  centroid: Map<string, number>
  updatedMs: number
}

function sourceSignals(text: TextFeatures, translatedTitle?: string, query = false) {
  const signals = new Map(Array.from(text.weights, ([key, value]) => [`word:${key}`, value]))
  // Only retrieve opposite-language titles through the bilingual index.
  if (clustering.xlingual) {
    const lang = detectDominantLanguage(text.rawTitle)
    if (lang === 'en' || lang === 'zh') {
      const target = query ? (lang === 'en' ? 'zh' : 'en') : lang
      for (const id of extractEntityKeys(text.rawTitle)) signals.set('xl:' + target + ':' + id, 5)
      for (const token of extractSalientLatinTokens(text.rawTitle)) {
        if (token.length >= 4 || /\d/.test(token)) signals.set('xl:' + target + ':lat:' + token, 4)
      }
      for (const model of extractModels(text.rawTitle)) signals.set('xl:' + target + ':model:' + model, 7)
    }
  }
  if (text.headline) signals.set(`title:${text.headline}`, 12)
  for (const key of text.concepts.entities) signals.set(`entity:${key}`, GENERIC_ENTITIES.has(key) ? 2 : 5)
  for (const key of text.concepts.specificTokens) signals.set(`model:${key}`, 9)
  for (const key of text.events) signals.set(`number:${key}`, 8)
  if (translatedTitle) {
    for (const [key, value] of tokenizeWeighted(translatedTitle)) {
      if (!signals.has(`word:${key}`)) signals.set(`word:${key}`, value)
    }
  }
  return signals
}

export class CandidateIndex {
  private entries = new Map<string, CandidateEntry>()
  private byUrl = new Map<string, Set<string>>()
  private bySignal = new Map<string, Set<string>>()
  private weightCache = new Map<string, number>()
  private translations = new Map<string, string>()

  constructor(
    candidates: Candidate[],
    translations?: ReadonlyMap<string, string>,
    private readonly windowHours = 72,
  ) {
    for (const [text, translation] of translations ?? []) {
      this.translations.set(normalizeClusteringText(text), translation)
    }
    for (const candidate of candidates) this.upsert(candidate)
  }

  private readonly translate = (headline: string) => this.translations.get(headline)

  private readonly weightFor = (key: string) => {
    const cached = this.weightCache.get(key)
    if (cached !== undefined) return cached
    const frequency = this.bySignal.get(`word:${key}`)?.size ?? 0
    const idf = Math.log1p((this.entries.size + 1) / (frequency + 1))
    this.weightCache.set(key, idf)
    return idf
  }

  private unindex(buckets: Map<string, Set<string>>, keys: Iterable<string>, id: string) {
    for (const key of keys) {
      const ids = buckets.get(key)
      ids?.delete(id)
      if (ids?.size === 0) buckets.delete(key)
    }
  }

  private index(buckets: Map<string, Set<string>>, keys: Iterable<string>, id: string) {
    for (const key of keys) {
      let ids = buckets.get(key)
      if (!ids) buckets.set(key, ids = new Set())
      ids.add(id)
    }
  }

  upsert(candidate: Candidate): void {
    const previous = this.entries.get(candidate.id)
    if (previous) {
      this.unindex(this.bySignal, previous.signals.keys(), candidate.id)
      this.unindex(this.byUrl, previous.urls, candidate.id)
    }
    const signals = new Map<string, number>()
    const centroid = new Map<string, number>()
    const urls = new Set<string>()
    const representatives = candidate.representatives?.slice(0, 4) ?? []
    const titles = (representatives.length ? representatives : [
      { title: candidate.headline, excerpt: candidate.neutralSummary, publishedAt: candidate.updatedAt ?? '' },
    ]).map((source) => features(source.title, source.excerpt))
    for (const text of titles) {
      for (const url of text.urls) urls.add(url)
      for (const [key, value] of sourceSignals(text, this.translate(text.headline))) {
        signals.set(key, Math.max(signals.get(key) ?? 0, value))
      }
      for (const [key, value] of text.weights) {
        centroid.set(key, (centroid.get(key) ?? 0) + value / titles.length)
      }
    }
    for (const raw of candidate.sourceUrls ?? []) {
      const url = cachedCanonicalUrl(raw)
      if (url) urls.add(url)
    }
    this.index(this.bySignal, signals.keys(), candidate.id)
    this.index(this.byUrl, urls, candidate.id)
    this.entries.set(candidate.id, {
      candidate, titles, centroid, urls, signals, updatedMs: Date.parse(candidate.updatedAt ?? ''),
    })
    this.weightCache.clear()
  }

  appendSource(topicId: string, source: ClusterMatchSource): void {
    const candidate = this.entries.get(topicId)?.candidate
    if (!candidate) return
    const representatives = candidate.representatives ?? []
    const sourceUrls = candidate.sourceUrls ?? []
    const newPublisher = representatives.length < 4 && !representatives.some((item) => item.publisher === source.publisher)
    const newUrl = source.url && !sourceUrls.includes(source.url)
    if (!newPublisher && !newUrl) return
    this.upsert({
      ...candidate,
      updatedAt: candidate.updatedAt && candidate.updatedAt > source.publishedAt ? candidate.updatedAt : source.publishedAt,
      sourceUrls: newUrl ? [...sourceUrls, source.url!] : sourceUrls,
      representatives: newPublisher ? [...representatives, source] : representatives,
    })
  }

  match(source: ClusterMatchSource, threshold = DEFAULT_SIMILARITY_THRESHOLD): { id: string; score: number } | null {
    const query = features(source.title, source.excerpt)
    const time = Date.parse(source.publishedAt)
    const windowMs = this.windowHours * 3_600_000
    const eligible = (entry: CandidateEntry) => !(Math.abs(time - entry.updatedMs) > windowMs)
    const referenceUrls = new Set(query.urls)
    const primaryUrl = source.url ? cachedCanonicalUrl(source.url) : undefined
    if (primaryUrl) referenceUrls.add(primaryUrl)
    for (const url of referenceUrls) {
      for (const id of this.byUrl.get(url) ?? []) {
        if (eligible(this.entries.get(id)!)) return { id, score: 0.95 }
      }
    }
    const ranks = new Map<string, number>()
    const crossExpansionRanks = new Map<string, number>()
    const specificMatches = new Set<string>()
    for (const [key, value] of sourceSignals(query, this.translate(query.headline), true)) {
      const ids = this.bySignal.get(key)
      if (!ids || (!key.startsWith('title:') && ids.size > Math.max(120, this.entries.size * 0.25))) continue
      const weight = value * Math.log1p((this.entries.size + 1) / (ids.size + 1))
      // New opposite-language anchors never consume a slot in the original shortlist.
      const bucket = /^xl:(?:en|zh):(?:lat|model):/.test(key) ? crossExpansionRanks : ranks
      for (const id of ids) bucket.set(id, (bucket.get(id) ?? 0) + weight)
      if ((key.startsWith('model:') || key.startsWith('title:')) && ids.size === 1) {
        for (const id of ids) specificMatches.add(id)
      }
    }

    const pick = (ids: Iterable<string>) => {
      let best: { id: string; score: number } | null = null
      for (const id of ids) {
        const entry = this.entries.get(id)!
        if (!eligible(entry)) continue
        const core = Math.max(...entry.titles.map((title) => semanticSimilarity(query, title, this.weightFor, this.translate)))
        if (core < threshold * 0.82) continue
        const centroidFit = computeWeightedSimilarity(query.weights, entry.centroid, this.weightFor)
        // 时间跨度衰减（运行时增量匹配）：窗口内相距越远可信度越低。
        const decay = timeSpanDecayFactor(Math.abs(time - entry.updatedMs), windowMs)
        const score = Math.max(core, core * 0.65 + centroidFit * 0.35) * decay
        if (score >= threshold && (!best || score > best.score)) best = { id, score }
      }
      return best
    }
    const specific = pick(specificMatches)
    if (specific && specific.score >= Math.max(0.34, threshold)) return specific
    const shortlist = [...ranks].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([id]) => id)
    if (!crossExpansionRanks.size) return pick(shortlist)
    const existing = new Set(shortlist)
    const cross = [...crossExpansionRanks].filter(([id]) => !existing.has(id))
      .sort((a, b) => b[1] - a[1]).slice(0, 24).map(([id]) => id)
    return pick([...shortlist, ...cross])
  }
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

function inferNormalizedCategory(text: string, fallbackCategory: SourceCategory): SourceCategory {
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
