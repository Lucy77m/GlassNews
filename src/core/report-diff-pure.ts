/**
 * Pure TS shared core: R17 report-difference detection + deterministic front-page
 * scoring + R15 lifecycle badges. Zero Node / Electron / linkedom / Buffer / process.
 * Shared by desktop thin shells and the mobile app.
 */
import type { TimeBasis } from '../contracts/glassnews'
import type { DifferenceKind, EvidenceReference, ReportDifference } from '../contracts/front-page'
import type { LifecycleBadge } from '../contracts/lifecycle'

/** 报道文本标准化：全半角统一、小写、去除标点与空白，用于判断内容是否真正变化。 */
export function normalizeReportText(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, '')
}

export type RevisionInput = {
  id: number
  topicId: string
  sourceId: string
  label: string
  observedAt: string
  title: string
  excerpt: string
  url: string
  publishedAt?: string
  timeBasis: TimeBasis
}

export type PairDifference = {
  kind: DifferenceKind
  key: string
  beforeValue: string
  afterValue: string
  beforeSnippet: string
  afterSnippet: string
}

const CJK_STOP = new Set(['我们', '他们', '这个', '一个', '以及', '表示', '已经', '目前', '今日', '今天', '消息', '报道', '最新', '相关', '记者', '北京', '中国'])

function objectTokens(text: string): Set<string> {
  const tokens = new Set<string>()
  for (const match of text.toLowerCase().matchAll(/[a-z][a-z0-9.+-]{1,}/g)) {
    const token = match[0]
    if (token.length >= 2 && !/^\d+$/.test(token)) tokens.add(token)
  }
  for (const chunk of text.replace(/[^\u4e00-\u9fff]+/g, ' ').split(/\s+/)) {
    for (let i = 0; i < chunk.length - 1; i += 1) {
      const bigram = chunk.slice(i, i + 2)
      if (!CJK_STOP.has(bigram)) tokens.add(bigram)
    }
  }
  return tokens
}

function sharesToken(left: string, right: string): boolean {
  const a = objectTokens(left)
  if (!a.size) return false
  for (const token of objectTokens(right)) if (a.has(token)) return true
  return false
}

function modelTokens(text: string): Set<string> {
  const found = new Set<string>()
  for (const match of text.toLowerCase().matchAll(/[a-z][a-z0-9]*[\s-]?\d+(?:\.\d+)?[a-z0-9]*/g)) {
    found.add(match[0].replace(/\s+/g, '-'))
  }
  return found
}

function yearTokens(text: string): Set<string> {
  const found = new Set<string>()
  for (const match of text.matchAll(/(?:19|20)\d{2}\s*年/g)) found.add(match[0].replace(/\s+/g, ''))
  return found
}

function sameSet(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false
  for (const value of a) if (!b.has(value)) return false
  return true
}

/** 不同型号或年份的报道不进入自动差异比较（保守拒绝）。 */
export function comparableModels(beforeText: string, afterText: string): boolean {
  const aModels = modelTokens(beforeText)
  const bModels = modelTokens(afterText)
  if (aModels.size && bModels.size && !sameSet(aModels, bModels)) return false
  const aYears = yearTokens(beforeText)
  const bYears = yearTokens(afterText)
  if (aYears.size && bYears.size && !sameSet(aYears, bYears)) return false
  return true
}

function clauses(text: string): string[] {
  return text.split(/[。！？!?；;\n]+/).map((part) => part.trim()).filter(Boolean)
}

function snippetFor(text: string, index: number, length: number): string {
  const parts = clauses(text)
  let cursor = 0
  for (const part of parts) {
    const found = text.indexOf(part, cursor)
    if (found < 0) continue
    cursor = found + part.length
    if (index >= found && index <= found + part.length) return part.slice(0, 180)
  }
  return text.slice(Math.max(0, index - 24), Math.min(text.length, index + length + 24)).slice(0, 180)
}

const MULTIPLIERS: Record<string, number> = {
  万亿: 1e12, 亿: 1e8, 万: 1e4, 千: 1e3,
  billion: 1e9, bn: 1e9, million: 1e6, mn: 1e6, thousand: 1e3,
}

const UNIT_ALIASES: Record<string, string> = {
  '%': 'percent', '％': 'percent', 个百分点: 'pp',
  元: 'CNY', 人民币: 'CNY', RMB: 'CNY', CNY: 'CNY',
  美元: 'USD', USD: 'USD', US$: 'USD', $: 'USD',
  港元: 'HKD', 港币: 'HKD', HKD: 'HKD',
  欧元: 'EUR', EUR: 'EUR', '€': 'EUR',
  英镑: 'GBP', GBP: 'GBP', '£': 'GBP', '￥': 'CNY', '¥': 'CNY',
  日元: 'JPY', JPY: 'JPY',
  人: 'people', 名: 'people', people: 'people', users: 'users',
  家: 'companies', 辆: 'vehicles', 台: 'units', 架: 'units', 枚: 'units',
  款: 'models', 项: 'items', 个: 'items', 次: 'times', 例: 'cases',
  天: 'days', 小时: 'hours', 分钟: 'minutes', 秒: 'seconds', 周: 'weeks', 个月: 'months',
  倍: 'x', 岁: 'years-old', 篇: 'articles', 条: 'posts', 座: 'sites', 套: 'sets',
  部: 'units', 首: 'songs', 场: 'events', 期: 'issues', 所: 'institutions', 间: 'rooms',
}

const QUANTITY_PATTERN = /(?:(US\$|RMB|CNY|USD|HKD|EUR|GBP|JPY|[$¥￥€£])\s*)?(\d[\d,]*(?:\.\d+)?)\s*(万亿|亿|万|千|billion|million|thousand)?\s*(%|％|个百分点|美元|元|港元|港币|欧元|英镑|日元|people|users|人|名|家|辆|台|架|枚|款|项|个|次|小时|分钟|秒|倍|GB|TB|MB|GHz|MHz|nm|mm|cm|km|kg|ms|fps|℃|度|岁|篇|条|座|套|部|首|场|期|所|间|例)?/gi

export type QuantityMention = { value: number; unit: string; key: string; text: string; snippet: string; context: string }

function normalizeNumber(raw: string): number {
  return Number(raw.replace(/,/g, ''))
}

export function extractQuantities(text: string): QuantityMention[] {
  const mentions: QuantityMention[] = []
  for (const match of text.matchAll(QUANTITY_PATTERN)) {
    const prefix = match[1]
    const numeric = match[2]
    const multiplier = match[3]
    const suffix = match[4]
    if (!prefix && !multiplier && !suffix) continue
    const unitRaw = prefix ?? suffix ?? ''
    const unit = UNIT_ALIASES[unitRaw] ?? UNIT_ALIASES[unitRaw.toLowerCase()]
    if (!unit) continue
    const base = normalizeNumber(numeric)
    if (!Number.isFinite(base)) continue
    const value = base * (multiplier ? MULTIPLIERS[multiplier.toLowerCase()] ?? MULTIPLIERS[multiplier] ?? 1 : 1)
    const formatted = Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)))
    const index = match.index ?? 0
    const original = match[0].trim()
    mentions.push({
      value, unit, key: `qty:${unit}`, text: `${formatted} ${unit}`, snippet: snippetFor(text, index, match[0].length),
      context: text.slice(Math.max(0, index - 14), Math.min(text.length, index + match[0].length + 14)),
    })
  }
  return mentions
}

const DATE_PATTERN = /(?:(\d{4})\s*年\s*(\d{1,2})\s*月(?:\s*(\d{1,2})\s*[日号])?)|(?:(\d{1,2})\s*月\s*(\d{1,2})\s*[日号])|(?:(\d{4})-(\d{2})-(\d{2}))|(?:\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:,\s*(\d{4}))?\b)/gi

export type DateMention = { value: string; snippet: string; context: string }

function pad2(value: string): string { return value.padStart(2, '0') }

export function extractDates(text: string): DateMention[] {
  const mentions: DateMention[] = []
  for (const match of text.matchAll(DATE_PATTERN)) {
    const index = match.index ?? 0
    let value: string | undefined
    if (match[1]) value = `${match[1]}-${pad2(match[2])}-${match[3] ? pad2(match[3]) : '01'}`
    else if (match[4]) value = `--${pad2(match[4])}-${pad2(match[5])}`
    else if (match[6]) value = `${match[6]}-${match[7]}-${match[8]}`
    else if (match[9]) {
      const month = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(match[9].slice(0, 3).toLowerCase()) + 1
      value = match[11] ? `${match[11]}-${pad2(String(month))}-${pad2(match[10])}` : `--${pad2(String(month))}-${pad2(match[10])}`
    }
    if (!value) continue
    mentions.push({ value, snippet: snippetFor(text, index, match[0].length), context: text.slice(Math.max(0, index - 14), Math.min(text.length, index + match[0].length + 14)) })
  }
  return mentions
}

type StatusRule = { key: string; before: RegExp; after: RegExp }
const STATUS_RULES: StatusRule[] = [
  { key: 'release-state', before: /预告|预热|即将发布|将发布|计划发布|拟发布|将于[^，。]{0,8}(?:发布|上市|开售)|teaser|coming soon/i, after: /正式发布|已发布|正式上线|已上线|已开售|开售|released|now available|officially launched/i },
  { key: 'confirmation', before: /网传|据传|传闻|爆料|疑似|小道消息|rumou?r|leak(?:ed)?|allegedly|reportedly|unconfirmed/i, after: /官宣|确认|证实|正式宣布|confirmed|officially announced/i },
  { key: 'debunk', before: /网传|据传|传闻|爆料|疑似|小道消息|rumou?r|leak(?:ed)?|allegedly|reportedly|unconfirmed/i, after: /辟谣|否认|不实|系谣言|假消息|回应称不属实|澄清无此事|debunked|denied|false claim|refutes?/i },
  { key: 'approval', before: /未通过|否决|驳回|拒绝批准|rejected/i, after: /获批|批准|通过审批|approved/i },
  { key: 'operation-state', before: /暂停|停运|停摆|服务中断|suspended|halted|paused/i, after: /恢复运营|已恢复|重启服务|resumed|restored/i },
  { key: 'sale-state', before: /在售|仍在售|正常发售|on sale|available/i, after: /停售|下架|停止服务|停运关停|discontinued|shut down|pulled/i },
]

type TextSpan = { index: number; text: string }

const SENTENCE_BREAK = /[。！？!?；;\n]/
const CLAUSE_BREAK = /[，,。！？!?；;\n]/
/** 将来时/计划语境标记：其后出现的“已达成状态词”只是预告，不构成反向状态断言。 */
const PROSPECTIVE_MARKER = /(?:将于|将在|即将|计划|拟于?|预计|有望|稍后|明年|年底|月底|下月|下周|will|plans?\s+to|expected\s+to|scheduled\s+to|upcoming)\s*[^，。；;]{0,8}$/i
const NEGATED_OBJECT_WINDOW = 80

function collectSpans(pattern: RegExp, text: string): TextSpan[] {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`
  const re = new RegExp(pattern.source, flags)
  const spans: TextSpan[] = []
  let match: RegExpExecArray | null
  while ((match = re.exec(text))) {
    if (!match[0]) { re.lastIndex += 1; continue }
    spans.push({ index: match.index, text: match[0] })
  }
  return spans
}

function sentenceStart(text: string, index: number): number {
  for (let i = index - 1; i >= 0; i -= 1) {
    if (SENTENCE_BREAK.test(text[i])) return i + 1
  }
  return 0
}

function clauseStart(text: string, index: number): number {
  for (let i = index - 1; i >= 0; i -= 1) {
    if (CLAUSE_BREAK.test(text[i])) return i + 1
  }
  return 0
}

function spanContains(outer: TextSpan, inner: TextSpan): boolean {
  return inner.index >= outer.index && inner.index + inner.text.length <= outer.index + outer.text.length
}

/** 计划语境中的反向状态词（如“将于下周开售”）尚未落地，不视作同文本自相矛盾。 */
function isProspectiveMention(text: string, mention: TextSpan): boolean {
  const prefix = text.slice(clauseStart(text, mention.index), mention.index).slice(-24)
  return PROSPECTIVE_MARKER.test(prefix)
}

/**
 * 辟谣方合法引用“网传/传闻/rumor/leak”作为被否定对象：
 * 辟谣词必须先于传闻词出现且处于同一句的宾语窗口内（如“官方辟谣：网传……系不实消息”）。
 * 若传闻词先出现（如“传闻与官方辟谣完整时间线”），则视为同文本双状态并存，放弃自动判断。
 */
function isNegatedRumorObject(text: string, ownSpans: TextSpan[], mention: TextSpan): boolean {
  const start = sentenceStart(text, mention.index)
  return ownSpans.some((own) => own.index >= start && own.index <= mention.index && mention.index - own.index <= NEGATED_OBJECT_WINDOW)
}

function detectStatus(text: string, side: 'before' | 'after'): { key: string; token: string; snippet: string }[] {
  const results: { key: string; token: string; snippet: string }[] = []
  for (const rule of STATUS_RULES) {
    const own = side === 'before' ? rule.before : rule.after
    const opposite = side === 'before' ? rule.after : rule.before
    const ownSpans = collectSpans(own, text)
    if (!ownSpans.length) continue
    const oppositeSpans = collectSpans(opposite, text)
    let contradictory = false
    for (const mention of oppositeSpans) {
      // 反向词被自身短语包含（如“拒绝批准”中的“批准”、“将于下周开售”中的“开售”）。
      if (ownSpans.some((span) => spanContains(span, mention))) continue
      if (side === 'before' && isProspectiveMention(text, mention)) continue
      if (side === 'after' && rule.key === 'debunk' && isNegatedRumorObject(text, ownSpans, mention)) continue
      contradictory = true
      break
    }
    // 同一文本同时独立断言两侧状态（如同时写“预告”和“已发布”）时放弃自动判断。
    if (contradictory) continue
    const first = ownSpans[0]
    results.push({ key: `status:${rule.key}`, token: first.text, snippet: snippetFor(text, first.index, first.text.length) })
  }
  return results
}

function uniqueQuantityByValue(list: QuantityMention[]): QuantityMention[] {
  const seen = new Map<number, QuantityMention>()
  for (const item of list) {
    if (!seen.has(item.value)) seen.set(item.value, item)
  }
  return [...seen.values()]
}

function uniqueDateByValue(list: DateMention[]): DateMention[] {
  const seen = new Map<string, DateMention>()
  for (const item of list) {
    if (!seen.has(item.value)) seen.set(item.value, item)
  }
  return [...seen.values()]
}

function quantityDiffs(beforeText: string, afterText: string, dedupSameValue: boolean): PairDifference[] {
  const before = extractQuantities(beforeText)
  const after = extractQuantities(afterText)
  const keys = new Set([...before.map((item) => item.key), ...after.map((item) => item.key)])
  const diffs: PairDifference[] = []
  for (const key of keys) {
    const rawB = before.filter((item) => item.key === key)
    const rawA = after.filter((item) => item.key === key)
    const b = dedupSameValue ? uniqueQuantityByValue(rawB) : rawB
    const a = dedupSameValue ? uniqueQuantityByValue(rawA) : rawA
    if (b.length !== 1 || a.length !== 1) continue
    if (b[0].value === a[0].value) continue
    if (!sharesToken(b[0].context, a[0].context)) continue
    diffs.push({ kind: 'number', key, beforeValue: b[0].text, afterValue: a[0].text, beforeSnippet: b[0].snippet, afterSnippet: a[0].snippet })
  }
  return diffs
}

function dateDiffs(beforeText: string, afterText: string, dedupSameValue: boolean): PairDifference[] {
  const rawB = extractDates(beforeText)
  const rawA = extractDates(afterText)
  const before = dedupSameValue ? uniqueDateByValue(rawB) : rawB
  const after = dedupSameValue ? uniqueDateByValue(rawA) : rawA
  if (before.length !== 1 || after.length !== 1) return []
  if (before[0].value === after[0].value) return []
  if (!sharesToken(before[0].context, after[0].context)) return []
  return [{ kind: 'date', key: 'date', beforeValue: before[0].value, afterValue: after[0].value, beforeSnippet: before[0].snippet, afterSnippet: after[0].snippet }]
}

function statusDiffs(beforeText: string, afterText: string): PairDifference[] {
  const before = detectStatus(beforeText, 'before')
  const after = detectStatus(afterText, 'after')
  const diffs: PairDifference[] = []
  for (const b of before) {
    for (const a of after) {
      if (a.key !== b.key) continue
      if (!sharesToken(beforeText, afterText)) continue
      diffs.push({ kind: 'status', key: a.key, beforeValue: b.token, afterValue: a.token, beforeSnippet: b.snippet, afterSnippet: a.snippet })
      break
    }
  }
  return diffs
}

/** 比较两个报道版本，只返回可核对且保守判定成立的差异。 */
export function diffRevisionPair(before: RevisionInput, after: RevisionInput): PairDifference[] {
  const beforeText = `${before.title}。${before.excerpt}`
  const afterText = `${after.title}。${after.excerpt}`
  if (normalizeReportText(before.title + before.excerpt) === normalizeReportText(after.title + after.excerpt)) return []
  if (!comparableModels(beforeText, afterText)) return []
  const dedupSameValue = before.excerpt !== before.title && after.excerpt !== after.title
  return [...quantityDiffs(beforeText, afterText, dedupSameValue), ...dateDiffs(beforeText, afterText, dedupSameValue), ...statusDiffs(beforeText, afterText)]
}

function evidence(revision: RevisionInput, snippet: string, value: string): EvidenceReference {
  const trusted = revision.timeBasis === 'source-published' || revision.timeBasis === 'source-updated'
  return {
    revisionId: revision.id,
    sourceId: revision.sourceId,
    label: revision.label || revision.sourceId,
    url: revision.url,
    title: revision.title,
    excerpt: revision.excerpt,
    observedAt: revision.observedAt,
    ...(trusted && revision.publishedAt ? { publishedAt: revision.publishedAt } : {}),
    timeBasis: revision.timeBasis,
    snippet,
    value,
  }
}

export function buildReportDifference(
  before: RevisionInput, after: RevisionInput, diff: PairDifference,
): ReportDifference {
  return {
    id: `${after.topicId}|${diff.kind}|${diff.key}|${before.id}|${after.id}`,
    topicId: after.topicId,
    kind: diff.kind,
    key: diff.key,
    before: evidence(before, diff.beforeSnippet, diff.beforeValue),
    after: evidence(after, diff.afterSnippet, diff.afterValue),
    sameSource: before.sourceId === after.sourceId,
    observedAt: after.observedAt,
  }
}

export function parseDifferenceId(differenceId: string): { topicId: string; kind: DifferenceKind; key: string; beforeId: number; afterId: number } | undefined {
  const parts = differenceId.split('|')
  if (parts.length !== 5) return undefined
  const [topicId, kind, key, beforeRaw, afterRaw] = parts
  const beforeId = Number(beforeRaw)
  const afterId = Number(afterRaw)
  if (!topicId || !key || !['number', 'date', 'status'].includes(kind)) return undefined
  if (!Number.isSafeInteger(afterId) || !Number.isSafeInteger(beforeId) || beforeId <= 0 || afterId <= 0) return undefined
  return { topicId, kind: kind as DifferenceKind, key, beforeId, afterId }
}

/* ------------------------------------------------------------------ */
/* R17 deterministic front-page scoring (35% / 30% / 20% / 15%)        */
/* ------------------------------------------------------------------ */

const DAY_MS = 24 * 3_600_000

export function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
}

export interface FrontPageScoreInput {
  /** 去重后的报道覆盖数（转载按分组键归并后的独立内容数）。 */
  coverageCount: number
  /** 当前榜单最佳名次（1 为最高）；缺失按 0 分。 */
  bestRank?: number | null
  nowMs: number
  /** 最近可信修订/观测时间戳（毫秒）。 */
  latestRevisionMs: number
  /** 是否发生有效更新（新上榜或标题/导语变化）。 */
  effectiveUpdate: boolean
  /** 近 1 小时名次上升幅度。 */
  surgeDelta: number
}

/**
 * R17 确定性头版权重：去重覆盖 35% / 当前榜单位置 30% / 新鲜度 20% / 近期排名上升 15%。
 * 纯函数、无 IO，桌面与移动端共享同一份公式。
 */
export function scoreFrontPageHeadline(input: FrontPageScoreInput): number {
  const coverageScore = clamp01(input.coverageCount / 3)
  const rankScore = input.bestRank != null ? clamp01((51 - input.bestRank) / 50) : 0
  const freshness = input.effectiveUpdate ? 1 : clamp01(1 - (input.nowMs - input.latestRevisionMs) / DAY_MS)
  const surgeScore = clamp01(input.surgeDelta / 20)
  return Number((coverageScore * 0.35 + rankScore * 0.30 + freshness * 0.20 + surgeScore * 0.15).toFixed(6))
}

/* ------------------------------------------------------------------ */
/* R15 lifecycle micro-badges (new / surging / evergreen)             */
/* ------------------------------------------------------------------ */

export function platformKeyOf(platform: string, sourceLabel?: string | null): string {
  if (platform === 'rss') return `rss:${sourceLabel?.trim() || 'rss'}`
  return platform
}

export function computeLifecycleBadges(
  input: {
    firstSeenAt?: string
    lastSeenAt?: string
    consecutiveRuns?: number
    rankDelta?: number
    /** 兼容保留：跨平台扩散不再等价于飙升，仅由多轮确认的新增平台跃变（confirmedPlatformJump）参与判定。 */
    recentPlatformCount?: number
    /** R29：新增平台在连续 ≥2 轮观测中确认到位，才视作真实平台跃变。 */
    confirmedPlatformJump?: boolean
  },
  nowMs = Date.now(),
): LifecycleBadge[] {
  const badges: LifecycleBadge[] = []
  const consecutive = Math.max(1, Number(input.consecutiveRuns ?? 1))
  const seenRaw = input.firstSeenAt ?? input.lastSeenAt
  const seenMs = seenRaw ? Date.parse(seenRaw) : NaN
  const age = Number.isFinite(seenMs) ? nowMs - seenMs : Number.POSITIVE_INFINITY
  const isNew = age <= 120 * 60_000 || (consecutive <= 1 && age <= 180 * 60_000)
  if (isNew) badges.push('new')
  // R29：飙升只认真实排名跃升（rankDelta >= 5）或多轮确认的新增平台跃变，不再与首启/跨平台等价。
  const isSurging = Number(input.rankDelta ?? 0) >= 5 || input.confirmedPlatformJump === true
  if (isSurging) badges.push('surging')
  if (consecutive >= 6) badges.push('evergreen')
  return badges
}

export interface ClusterLifecycleInput {
  firstSeenAt?: string
  sources: Array<{
    id?: string
    platform?: string
    sourceLabel?: string | null
    firstSeenAt?: string
    lastSeenAt?: string
    consecutiveRuns?: number
    rankDelta?: number
    publishedAt?: string
  }>
}

export function computeClusterLifecycleBadges(
  input: ClusterLifecycleInput,
  nowMs = Date.now(),
): LifecycleBadge[] {
  const seenTimes = input.sources
    .map((source) => Date.parse(source.firstSeenAt ?? source.lastSeenAt ?? source.publishedAt ?? ''))
    .filter((value) => Number.isFinite(value))
  const firstSeenMs = input.firstSeenAt ? Date.parse(input.firstSeenAt) : Math.min(...seenTimes)
  const firstSeenAt = Number.isFinite(firstSeenMs) ? new Date(firstSeenMs).toISOString() : undefined
  const consecutive = Math.max(1, ...input.sources.map((source) => Number(source.consecutiveRuns ?? 1)))
  const maxRankDelta = Math.max(0, ...input.sources.map((source) => Number(source.rankDelta ?? 0)))
  const recentPlatformKeys = new Set<string>()
  const confirmedPlatformKeys = new Set<string>()
  for (const source of input.sources) {
    const seen = Date.parse(source.firstSeenAt ?? '')
    if (Number.isFinite(seen) && nowMs - seen <= 120 * 60_000) {
      const key = platformKeyOf(source.platform ?? 'rss', source.sourceLabel)
      recentPlatformKeys.add(key)
      if (Number(source.consecutiveRuns ?? 1) >= 2) confirmedPlatformKeys.add(key)
    }
  }
  return computeLifecycleBadges(
    {
      firstSeenAt,
      lastSeenAt: input.sources[0]?.lastSeenAt,
      consecutiveRuns: consecutive,
      rankDelta: maxRankDelta,
      recentPlatformCount: recentPlatformKeys.size,
      confirmedPlatformJump: confirmedPlatformKeys.size >= 2,
    },
    nowMs,
  )
}
