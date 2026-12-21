/**
 * Pure TS shared core: R18 rumor signal classification + deterministic event-level
 * rumor state aggregation. Zero Node / Electron / linkedom / Buffer / process.
 * Shared by desktop thin shells and the mobile app.
 */
import type { RumorDomain, RumorSignal, RumorState } from '../contracts/provenance'
import type { ProvenanceSourceInput } from './provenance-pure'

export { RUMOR_NEUTRAL_DISCLAIMER } from './provenance-pure'

const RUMOR_CUE_PATTERN = /网传|据传|传闻|爆料|疑似|小道消息|知情人士透露|消息人士称|传言|瓜田|被曝|rumou?r|leak(?:ed|s)?|allegedly|reportedly|unconfirmed|insider\s+(?:says|claims|reports)|speculation/i
const STRONG_RUMOR_CUE_PATTERN = /网传|据传|传闻|爆料|小道消息|知情人士透露|消息人士称|传言|瓜田|被曝|rumou?r|leak(?:ed|s)?|allegedly|reportedly|unconfirmed|insider\s+(?:says|claims|reports)|speculation/i
const FORECAST_OR_OPINION_PATTERN = /预测|预计|展望|前瞻|研报|分析|解读|评论|观点|认为|有望|或将|可能将|会否|是否|或成|或迎|趋势|forecast|outlook|analysis|predict(?:s|ed|ion)?|expect(?:s|ed)?|\bcould\b|\bmay\b|\bmight\b/i
const CONFIRMED_CUE_PATTERN = /官宣|官方确认|官方证实|正式宣布|已证实|实锤|确认属实|officially\s+announced|officially\s+confirmed|confirmed\s+by|is\s+official/i
const DEBUNKED_CUE_PATTERN = /辟谣|官方否认|否认称|不实消息|系谣言|假消息|回应称不属实|澄清无此事|纯属谣言|已辟谣|不实|假的|并非事实|纯属虚构|系虚构|还原真相|debunked|false\s+claim|denied\s+rumou?r|refutes?\s+claim|hoax|fake\s+news|not\s+true|fabricated|untrue/i

function matchRumorCues(title: string, excerpt: string): {
  hasDebunk: boolean
  hasConfirm: boolean
  hasRumor: boolean
} {
  const text = `${title} ${excerpt}`
  const hasDebunk = DEBUNKED_CUE_PATTERN.test(text)
  const hasConfirm = CONFIRMED_CUE_PATTERN.test(text)
  const rumorMatched = RUMOR_CUE_PATTERN.test(text)
  // 排除单纯行业预测/分析/人物观点文；仍保留明确强传闻线索（网传/据传/爆料/知情人士等）。
  const hasRumor =
    rumorMatched &&
    !(FORECAST_OR_OPINION_PATTERN.test(text) && !STRONG_RUMOR_CUE_PATTERN.test(text))
  return { hasDebunk, hasConfirm, hasRumor }
}

/** 纯文本传闻信号（列表层与后端共用，避免口径漂移）。 */
export function classifyRumorText(title: string, excerpt = ''): RumorSignal {
  const { hasDebunk, hasConfirm, hasRumor } = matchRumorCues(title, excerpt)
  if (hasDebunk && hasConfirm) return 'disputed'
  if (hasDebunk) return 'debunked'
  if (hasConfirm) return 'confirmed'
  if (hasRumor) return 'rumor'
  return 'none'
}

/** 列表层未证实传闻判定：与核心传闻引擎同源。 */
export function isUnverifiedRumorText(title: string, excerpt = ''): boolean {
  return classifyRumorText(title, excerpt) === 'rumor'
}

function extractMatchingSnippet(title: string, excerpt: string, pattern: RegExp): string {
  const parts = `${title}。${excerpt}`.split(/[。！？!?；;\n]+/).map((s) => s.trim()).filter(Boolean)
  for (const part of parts) {
    if (pattern.test(part)) return part.slice(0, 180)
  }
  return title.slice(0, 180)
}

/** 确定性单条来源传闻信号识别（Zero-AI）。 */
export function classifySourceRumorSignal(source: ProvenanceSourceInput): {
  signal: RumorSignal
  snippet?: string
} {
  if (source.platform === 'polymarket') {
    return { signal: 'market_signal', snippet: (source.excerpt || source.title).slice(0, 180) }
  }
  const { hasDebunk, hasConfirm, hasRumor } = matchRumorCues(source.title, source.excerpt)

  if (hasDebunk && hasConfirm) {
    return { signal: 'disputed', snippet: extractMatchingSnippet(source.title, source.excerpt, DEBUNKED_CUE_PATTERN) }
  }
  if (hasDebunk) {
    return { signal: 'debunked', snippet: extractMatchingSnippet(source.title, source.excerpt, DEBUNKED_CUE_PATTERN) }
  }
  if (hasConfirm) {
    return { signal: 'confirmed', snippet: extractMatchingSnippet(source.title, source.excerpt, CONFIRMED_CUE_PATTERN) }
  }
  if (hasRumor) {
    return { signal: 'rumor', snippet: extractMatchingSnippet(source.title, source.excerpt, RUMOR_CUE_PATTERN) }
  }
  return { signal: 'none' }
}

const DOMAIN_RULES: Array<{ domain: RumorDomain; pattern: RegExp }> = [
  { domain: 'sports', pattern: /转会|伤病|换帅|季后赛|英超|西甲|欧冠|国足|主帅|球员|nba|nfl|mlb|ufc|f1|transfer|injury|coach|playoff/i },
  { domain: 'ent-gossip', pattern: /明星|演员|歌手|导演|塌房|恋情|离婚|撤档|综艺|剧集|票房|游戏|主机|手游|吃瓜|瓜田|celebrity|box office|movie|album|casting|console|gaming/i },
  { domain: 'tech-ai', pattern: /ai|大模型|芯片|手机|苹果|华为|小米|英伟达|开源|算力|机器人|自动驾驶|openai|anthropic|claude|gpt|gemini|nvidia|iphone|macbook|semiconductor|gpu/i },
  { domain: 'finance-biz', pattern: /融资|估值|并购|收购|裁员|财报|营收|降息|加息|利率|上市|ipo|股价|银行|房贷|merger|acquisition|layoff|valuation|funding|earnings|fed|stock/i },
  { domain: 'society', pattern: /地铁|高校|社保|医保|票价|政策|停运|停服|交通|食品安全|警方|通报|官方回应|subway|university|policy|police|public/i },
]

/** 泛领域 6 档传闻分类（tech-ai / finance-biz / society / ent-gossip / sports / general）。 */
export function classifyRumorDomain(category: string, title: string, excerpt = ''): RumorDomain {
  const cat = category.toLowerCase()
  const text = `${title} ${excerpt}`
  if (cat === 'sports') return 'sports'
  if (cat === 'ai' || cat === 'tech') return 'tech-ai'
  if (cat === 'finance') return 'finance-biz'
  if (cat === 'culture') return 'ent-gossip'
  for (const rule of DOMAIN_RULES) {
    if (rule.pattern.test(text)) return rule.domain
  }
  if (cat === 'society') return 'society'
  return 'general'
}

/** 事件级传言聚合所需的单条已分类来源。 */
export interface RumorSignalItem {
  sourceId: string
  title: string
  signal: RumorSignal
  rumorSnippet?: string
  capturedAt?: string
  publishedAt?: string
}

export interface RumorTransitionResult {
  autoState: RumorState
  beforeSourceId: string | null
  beforeSnippet: string | null
  afterSourceId: string | null
  afterSnippet: string | null
  transitionedAt: string | null
}

/**
 * 确定性事件级自动传闻状态聚合与双向原句提取（Zero-AI，纯函数）。
 * 输入已剔除被证据排除的来源；输出 autoState 与 before/after 原句线索。
 * 用户手动覆写由调用方在持久层处理（本函数只计算自动态）。
 */
export function resolveRumorTransition(items: RumorSignalItem[], nowIso: string): RumorTransitionResult {
  const marketItems = items.filter((x) => x.signal === 'market_signal')
  const rumorItems = items.filter((x) => x.signal === 'rumor')
  const confirmItems = items.filter((x) => x.signal === 'confirmed')
  const debunkItems = items.filter((x) => x.signal === 'debunked')
  const disputedItems = items.filter((x) => x.signal === 'disputed')

  let autoState: RumorState = 'none'
  let beforeSourceId: string | null = null
  let beforeSnippet: string | null = null
  let afterSourceId: string | null = null
  let afterSnippet: string | null = null
  let transitionedAt: string | null = null

  if (marketItems.length > 0 && rumorItems.length === 0 && confirmItems.length === 0 && debunkItems.length === 0) {
    autoState = 'market_signal'
    beforeSourceId = marketItems[0].sourceId
    beforeSnippet = marketItems[0].rumorSnippet ?? marketItems[0].title
  } else if (disputedItems.length > 0 || (confirmItems.length > 0 && debunkItems.length > 0)) {
    autoState = 'disputed'
    const anchor = rumorItems[0] ?? confirmItems[0] ?? disputedItems[0]
    beforeSourceId = anchor?.sourceId ?? null
    beforeSnippet = anchor?.rumorSnippet ?? null
    const tail = debunkItems[debunkItems.length - 1] ?? disputedItems[disputedItems.length - 1]
    afterSourceId = tail?.sourceId ?? null
    afterSnippet = tail?.rumorSnippet ?? null
    transitionedAt = (debunkItems[debunkItems.length - 1] ?? disputedItems[0])?.capturedAt ?? nowIso
  } else if (rumorItems.length > 0 && debunkItems.length > 0) {
    autoState = 'debunked'
    const before = rumorItems[0]
    const after = debunkItems[debunkItems.length - 1]
    beforeSourceId = before.sourceId
    beforeSnippet = before.rumorSnippet ?? before.title
    afterSourceId = after.sourceId
    afterSnippet = after.rumorSnippet ?? after.title
    transitionedAt = after.capturedAt ?? after.publishedAt ?? nowIso
  } else if (rumorItems.length > 0 && confirmItems.length > 0) {
    autoState = 'confirmed'
    const before = rumorItems[0]
    const after = confirmItems[confirmItems.length - 1]
    beforeSourceId = before.sourceId
    beforeSnippet = before.rumorSnippet ?? before.title
    afterSourceId = after.sourceId
    afterSnippet = after.rumorSnippet ?? after.title
    transitionedAt = after.capturedAt ?? after.publishedAt ?? nowIso
  } else if (rumorItems.length > 0) {
    autoState = 'unverified'
    beforeSourceId = rumorItems[0].sourceId
    beforeSnippet = rumorItems[0].rumorSnippet ?? rumorItems[0].title
  } else if (debunkItems.length > 0) {
    // 单条辟谣报道（无先前入库传闻，但明确辟谣）归为 debunked 以便观察室可检索，无 beforeSourceId 故不进头版双向变化位
    autoState = 'debunked'
    afterSourceId = debunkItems[debunkItems.length - 1].sourceId
    afterSnippet = debunkItems[debunkItems.length - 1].rumorSnippet ?? debunkItems[debunkItems.length - 1].title
    transitionedAt = debunkItems[debunkItems.length - 1].capturedAt ?? nowIso
  }

  return { autoState, beforeSourceId, beforeSnippet, afterSourceId, afterSnippet, transitionedAt }
}
