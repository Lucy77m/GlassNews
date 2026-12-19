import type { ScriptLanguage, SourceCategory, XlingualInput } from './types'
import { EN_STOP_WORDS, ZH_STOP_BIGRAMS, ENTITY_MATCHERS, FACET_MATCHERS, normalizeClusteringText } from './ontology'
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
  generalizationPenaltyFactor,
} from './features'
import { inferNormalizedCategory } from './category-and-heat'

export interface XlingualHooks {
  readonly active: boolean
  compareLanguages(left: XlingualInput, right: XlingualInput): number | 'conflict' | null
  detectDominantLanguage(text: string): ScriptLanguage
  extractEntityKeys(text: string): Set<string>
}

let xlingualHooks: XlingualHooks | null = null

/** 桌面装配层注入词典后由 xlingual-engine 注册；移动端不注入时保持 null。 */
export function registerXlingualHooks(hooks: XlingualHooks | null): void {
  xlingualHooks = hooks
}

export function getXlingualHooks(): XlingualHooks | null {
  return xlingualHooks
}

export const CLUSTER_WINDOW_MS = 48 * 60 * 60 * 1000
export const DEFAULT_SIMILARITY_THRESHOLD = 0.24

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
export const GENERIC_ENTITIES = new Set(['china', 'us', 'apple', 'tesla', 'trump', 'google', 'microsoft', 'amazon', 'meta', 'nvidia', 'openai', 'anthropic', 'japan', 'uk', 'france'])
const GENERIC_FACETS = new Set(['formal-announcement', 'launch', 'milestone', 'contract', 'energy'])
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
export function features(title: string, excerpt: string) {
  const key = title.length + ':' + title + excerpt
  const hit = featureCache.get(key)
  if (hit) return hit
  const text = title + ' ' + excerpt
  const headline = normalizeClusteringText(title)
  const hasExcerpt = Boolean(excerpt)
  const normalized = hasExcerpt ? normalizeClusteringText(text) : headline
  const concepts = extractBilingualConcepts(normalized)
  const titleConcepts = hasExcerpt ? extractBilingualConcepts(headline) : concepts
  const actions = extractEventActionFamilies(normalized)
  const titleActions = hasExcerpt ? extractEventActionFamilies(headline) : actions
  const titleWeights = new Map<string, number>()
  addWeightedSegment(titleWeights, headline, 2, excerpt ? undefined : concepts.entities)
  const weights = new Map<string, number>(titleWeights)
  if (excerpt && excerpt !== title) addWeightedSegment(weights, normalizeClusteringText(excerpt), 1)
  const gender = detectSportGender(normalized)
  const events = extractNormalizedEventNumbers(normalized)
  const titleEvents = hasExcerpt ? extractNormalizedEventNumbers(headline) : events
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
    events,
    titleEvents,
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
export type TextFeatures = ReturnType<typeof features>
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
  if (COMPARES_VERSIONS.test(left.headline) || COMPARES_VERSIONS.test(right.headline)) return false
  if (left.versions.length && right.versions.length) {
    if (left.versions.some(([family, version]) => {
      const other = right.versions.filter(([key]) => key === family)
      return other.length > 0 && other.every(([, value]) => value !== version) &&
        !left.versions.some(([key, value]) => key === family && other.some(([, target]) => value === target))
    })) return true
  }
  // 通用版本/型号标记冲突（如 V4.1-Flash 与 V4.1-Flash-1214 为不同型号），比较语境除外。
  const leftVersions = [...left.events].filter((event) => event.startsWith('version:'))
  const rightVersions = [...right.events].filter((event) => event.startsWith('version:'))
  if (leftVersions.length && rightVersions.length) {
    const shared = leftVersions.some((value) => right.events.has(value))
    if (!shared) {
      // 仅在型号互为前缀扩展（如 v4.1-flash 与 v4.1-flash-1214）时强否决；不同产品线版本交由其它锚点判断。
      const strip = (value: string) => value.replace(/^version:/, '')
      const extension = leftVersions.some((a) => rightVersions.some((b) => {
        const x = strip(a), y = strip(b)
        return x.startsWith(y + '-') || y.startsWith(x + '-')
      }))
      if (extension) return true
    }
  }
  return false
}

function contradictoryEvents(left: TextFeatures, right: TextFeatures): boolean {
  if (hasContradictoryEventFrame(left.headline, right.headline)) return true
  if (hasGenderCompetitionMismatch(left, right)) return true
  const a = [...left.concepts.facets].filter((facet) => !GENERIC_FACETS.has(facet))
  const b = [...right.concepts.facets].filter((facet) => !GENERIC_FACETS.has(facet))
  const incompatible = [
    ['earnings', 'recall', 'launch', 'layoff', 'acquisition'],
    ['outage', 'launch', 'earnings'],
    ['earthquake', 'flood', 'fire', 'storm'],
  ]
  // 通用语言规则替代狭窄角色名单：双方均出现本体实体，但各自带有互斥的专属主体
  // （如不同球队/艺人/航天器），仅共享至多一个泛化上下文实体时判为互斥角色（跨语同样适用）。
  const leftEntities = left.concepts.entities
  const rightEntities = right.concepts.entities
  if (leftEntities.size > 0 && rightEntities.size > 0) {
    const shared = [...leftEntities].filter((id) => rightEntities.has(id))
    const leftOnly = [...leftEntities].filter((id) => !rightEntities.has(id))
    const rightOnly = [...rightEntities].filter((id) => !leftEntities.has(id))
    const sharesTitleAnchor = intersectCount(left.titleEvents, right.titleEvents) > 0 ||
      intersectCount(left.titleConcepts.specificTokens, right.titleConcepts.specificTokens) > 0
    const sharedNotable = shared.filter((id) => !GENERIC_ENTITIES.has(id))
    const titleA = [...left.titleConcepts.facets].filter((facet) => !GENERIC_FACETS.has(facet))
    const titleB = [...right.titleConcepts.facets].filter((facet) => !GENERIC_FACETS.has(facet))
    const ROLE_FACETS = new Set(['championship', 'album', 'space'])
    const sharesStrongFacet = titleA.some((facet) => ROLE_FACETS.has(facet) && titleB.includes(facet))
    if (left.cjk === right.cjk) {
      if (sharesStrongFacet && sharedNotable.length <= 1 && leftOnly.length > 0 && rightOnly.length > 0) return true
    } else if (
      !sharesTitleAnchor &&
      sharedNotable.length === 1 &&
      sharesStrongFacet &&
      leftOnly.length > 0 &&
      rightOnly.length > 0
    ) {
      // 跨语种收紧：只对「共享一个非泛化实体 + 同一强事件 facet + 双方专属主体互斥」触发，
      // 保留共同参与者（如 OpenAI+Oracle / 微软+亚马逊）互补报道。
      return true
    }
  }
  if (a.includes('summit') && b.includes('summit') &&
      a.includes('traffic-advisory') !== b.includes('traffic-advisory')) return true
  const leftHasGameTitle = GAME_TITLES.some((key) => left.concepts.entities.has(key))
  const rightHasGameTitle = GAME_TITLES.some((key) => right.concepts.entities.has(key))
  if (CONSOLE_ENTITIES.some((key) => left.concepts.entities.has(key) && right.concepts.entities.has(key)) &&
    leftHasGameTitle !== rightHasGameTitle) return true
  const bFacetSet = new Set(b)
  if (a.some((facet) => bFacetSet.has(facet))) return false
  return incompatible.some((group) => {
    const groupSet = new Set(group)
    return a.some((facet) => groupSet.has(facet)) && b.some((facet) => groupSet.has(facet))
  })
}

export function semanticSimilarity(
  left: TextFeatures,
  right: TextFeatures,
  weight?: (key: string) => number,
  translated?: (title: string) => string | undefined,
): number {
  if (contradictsVersion(left, right) || contradictoryEvents(left, right)) return 0
  const hooks = xlingualHooks
  const xl = hooks
    ? hooks.compareLanguages(
        { title: left.rawTitle, excerpt: left.rawExcerpt },
        { title: right.rawTitle, excerpt: right.rawExcerpt },
      )
    : null
  if (xl === 'conflict') return 0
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

const urlCache = new Map<string, string | null>()

export function cachedCanonicalUrl(url: string) {
  if (!urlCache.has(url)) {
    if (urlCache.size >= 4096) urlCache.delete(urlCache.keys().next().value!)
    urlCache.set(url, canonicalizeReferenceUrl(url))
  }
  return urlCache.get(url)
}
