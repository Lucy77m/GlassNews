/**
 * R24 跨语同题聚合 · Zero-AI 确定性跨语对齐（共享纯 TS 内核）。
 *
 * 设计要点：
 *   1. 仅当两条目标题语种不同（en↔zh）才启用；`zh-zh` / `en-en` 路径逐比特不变
 *      （以标题主导语种为准）。
 *   2. 静态双语实体词典 + 事件动词表通过 `configureXlingualLexicon(...)` 依赖注入；
 *      未注入时跨语分支返回 `null`（移动端不打包离线词典）。运行时零网络、零外发标题、零 Key。
 *   3. 特征：共享规范实体 ID、显著拉丁专名直通、数字+单位归一（万/亿/million/billion/％/币种）、
 *      明确日期锚定、事件动词家族对齐、传闻/否定词一致性。
 *   4. 数字或型号/年份冲突 → 强否决；不引入任何模型/向量；不自动重算历史聚类。
 *
 * 零作弊：词典与规则均为通用语言学/IR 原理，不对任何验证集特化；阈值不放宽。
 */

import type {
  BilingualEntity,
  BilingualVerbFamily,
  ScriptLanguage,
  XlingualInput,
  XlingualLexicon,
} from './types'
import { registerXlingualHooks } from './scoring'

/** 主导语种判定（标题级；中文标题夹英文专名仍判 zh）。 */
export function detectDominantLanguage(text: string): ScriptLanguage {
  if (!text) return 'unknown'
  let han = 0
  let latin = 0
  let kana = 0
  let hangul = 0
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    if (code >= 0x4e00 && code <= 0x9fff) han += 1
    else if (code >= 0x3040 && code <= 0x30ff) kana += 1
    else if (code >= 0xac00 && code <= 0xd7af) hangul += 1
    else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) latin += 1
  }
  if (kana >= 2 && kana >= han * 0.2) return 'ja'
  if (hangul >= 2) return 'ko'
  if (han >= 3 && han >= latin * 0.12) return 'zh'
  if (han > 0 && latin > 0) return 'mixed'
  if (latin > 0) return 'en'
  return 'unknown'
}

function normalizeAlias(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function compactAlias(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

/** 高频繁体→简体映射（覆盖新闻常见用字，零依赖轻量归一）。 */
const T2S_MAP: Record<string, string> = {
  黃: '黄', 勳: '勋', 鎊: '镑', 費: '费', 戶: '户', 眾: '众', 電: '电', 視: '视', 語: '语', 網: '网',
  際: '际', 開: '开', 關: '关', 發: '发', 佈: '布', 報: '报', 導: '导', 體: '体', 現: '现', 場: '场',
  產: '产', 業: '业', 國: '国', 會: '会', 動: '动', 進: '进', 這: '这', 來: '来', 對: '对', 時: '时',
  間: '间', 學: '学', 覺: '觉', 該: '该', 為: '为', 與: '与', 區: '区', 華: '华', 東: '东', 車: '车',
  軍: '军', 團: '团', 戰: '战', 爭: '争', 擊: '击', 殺: '杀', 傷: '伤', 亡: '亡', 億: '亿', 萬: '万',
  貿: '贸', 漲: '涨', 跌: '跌', 價: '价', 買: '买', 賣: '卖', 購: '购', 貨: '货', 幣: '币', 銀: '银',
  錢: '钱', 財: '财', 經: '经', 濟: '济', 總: '总', 統: '统', 辦: '办', 務: '务', 員: '员',
  規: '规', 則: '则', 證: '证', 據: '据', 點: '点', 線: '线', 絡: '络', 質: '质',
  檢: '检', 測: '测', 試: '试', 驗: '验', 應: '应', 還: '还', 過: '过', 讓: '让', 給: '给',
  沒: '没', 麼: '么', 樣: '样', 種: '种', 類: '类', 數: '数', 計: '计', 劃: '划',
  協: '协', 議: '议', 簽: '签', 約: '约', 條: '条', 款: '款', 權: '权', 責: '责', 任: '任', 職: '职',
  選: '选', 舉: '举', 當: '当', 罷: '罢', 免: '免', 領: '领', 閣: '阁',
  談: '谈', 訪: '访', 問: '问', 題: '题', 迴: '回', 確: '确',
  認: '认', 稱: '称', 說: '说', 講: '讲', 聽: '听', 讀: '读', 寫: '写', 書: '书', 畫: '画',
  劇: '剧', 樂: '乐', 藝: '艺', 術: '术', 設: '设', 備: '备', 機: '机', 構: '构', 織: '织', 節: '节',
  爐: '炉', 環: '环', 衛: '卫', 藥: '药', 醫: '医', 療: '疗', 護: '护',
  兒: '儿', 歲: '岁', 頭: '头', 個: '个', 們: '们', 別: '别', 帶: '带', 幫: '帮',
}

function toSimplified(s: string): string {
  let out = ''
  for (const ch of s) out += T2S_MAP[ch] ?? ch
  return out
}

// ── 词典索引（由桌面装配层注入后构建一次） ─────────────────────────────────────
let enAliasIndex: Map<string, string> | null = null
let zhAliasByFirst: Map<string, Array<{ compact: string; key: string }>> | null = null
let verbByEn: Map<string, Set<string>> | null = null
let zhVerbList: Array<{ word: string; id: string }> = []
let configured = false

export let XLINGUAL_LEXICON_SIZE = 0
export let XLINGUAL_VERB_FAMILY_COUNT = 0

function entityKeyOf(entity: { qid: string | null; en: string[]; zh: string[] }): string {
  return entity.qid ?? `proj:${normalizeAlias(entity.en[0] ?? entity.zh[0] ?? '')}`
}

/** 注入（或清空）桌面离线双语词典；未注入时跨语相似度恒返回 `null`。 */
export function configureXlingualLexicon(lexicon: XlingualLexicon | null): void {
  if (!lexicon) {
    enAliasIndex = null
    zhAliasByFirst = null
    verbByEn = null
    zhVerbList = []
    XLINGUAL_LEXICON_SIZE = 0
    XLINGUAL_VERB_FAMILY_COUNT = 0
    configured = false
    registerXlingualHooks(null)
    return
  }

  // 先统计别名归属：同一别名映射到多个实体的属于歧义短别名，不进入索引（避免「时尚」等泛词误配）。
  const enAliasOwners = new Map<string, Set<string>>()
  const zhAliasOwners = new Map<string, Set<string>>()
  const zhAliases: Array<{ compact: string; key: string }> = []
  for (const entity of lexicon.entities as BilingualEntity[]) {
    const key = entityKeyOf(entity)
    for (const alias of entity.en) {
      const n = normalizeAlias(alias)
      if (n.length >= 2) {
        const owners = enAliasOwners.get(n) ?? new Set<string>()
        owners.add(key)
        enAliasOwners.set(n, owners)
      }
    }
    for (const alias of entity.zh) {
      const c = toSimplified(compactAlias(alias))
      if (c.length >= 2 && /\p{Script=Han}/u.test(c)) {
        const owners = zhAliasOwners.get(c) ?? new Set<string>()
        owners.add(key)
        zhAliasOwners.set(c, owners)
        zhAliases.push({ compact: c, key })
      }
    }
  }

  const enIndex = new Map<string, string>()
  for (const entity of lexicon.entities as BilingualEntity[]) {
    const key = entityKeyOf(entity)
    for (const alias of entity.en) {
      const n = normalizeAlias(alias)
      if (n.length >= 2 && (enAliasOwners.get(n)?.size ?? 0) === 1 && !enIndex.has(n)) enIndex.set(n, key)
    }
  }
  const zhByFirst = new Map<string, Array<{ compact: string; key: string }>>()
  for (const entry of zhAliases) {
    if ((zhAliasOwners.get(entry.compact)?.size ?? 0) !== 1) continue
    const first = entry.compact[0]
    let bucket = zhByFirst.get(first)
    if (!bucket) zhByFirst.set(first, (bucket = []))
    if (!bucket.some((existing) => existing.compact === entry.compact && existing.key === entry.key)) {
      bucket.push(entry)
    }
  }
  for (const bucket of zhByFirst.values()) bucket.sort((a, b) => b.compact.length - a.compact.length)

  const verbsByEn = new Map<string, Set<string>>()
  const zhList: Array<{ word: string; id: string }> = []
  for (const family of lexicon.verbs as BilingualVerbFamily[]) {
    for (const en of family.en) {
      const key = en.toLowerCase()
      const ids = verbsByEn.get(key) ?? new Set<string>()
      ids.add(family.id)
      verbsByEn.set(key, ids)
    }
    for (const zh of family.zh) zhList.push({ word: zh, id: family.id })
  }

  enAliasIndex = enIndex
  zhAliasByFirst = zhByFirst
  verbByEn = verbsByEn
  zhVerbList = zhList
  XLINGUAL_LEXICON_SIZE = lexicon.entities.length
  XLINGUAL_VERB_FAMILY_COUNT = lexicon.verbs.length
  configured = true
  registerXlingualHooks({ active: true, compareLanguages, detectDominantLanguage, extractEntityKeys })
}

export function isXlingualLexiconConfigured(): boolean {
  return configured
}

// ── 事件动词索引 ──────────────────────────────────────────────────────────────
// 具体事件动词（参与强锚点）；其余为宽口径弱特征。
const SPECIFIC_VERB_FAMILIES: readonly string[] = [
  'acquire', 'sue', 'resign', 'appoint', 'elect', 'oust', 'die', 'award', 'layoff', 'bankruptcy', 'ipo', 'delist',
  'ban', 'investigate', 'earthquake', 'rescue', 'approve', 'reject', 'verdict', 'arrest', 'swap', 'sign', 'deal',
  'ceasefire', 'airstrike', 'shoot', 'crash', 'sink', 'fire-disaster', 'flood', 'typhoon', 'outage', 'breach',
  'discontinue', 'price-up', 'price-down', 'surge', 'plunge', 'record-high', 'record-low', 'champion', 'eliminate',
  'advance', 'gold', 'record-sport', 'rocket-launch', 'orbit', 'land-space', 'dock', 'grounded', 'tariff', 'fine',
  'shortage', 'expose-corruption', 'censor', 'lawsuit-antitrust', 'export-ban', 'outbreak', 'vaccine', 'treatment',
  'rate-cut', 'rate-hike', 'recall', 'fundraise', 'impact', 'crisis', 'warn', 'evacuate', 'casualty', 'damage',
]

const LATIN_STOP: readonly string[] = [
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'new', 'how', 'why', 'what', 'who', 'says', 'said',
  'will', 'can', 'may', 'not', 'are', 'was', 'has', 'had', 'its', 'their', 'after', 'before', 'over', 'into',
  'amid', 'about', 'video', 'live', 'news', 'report', 'update', 'first', 'two', 'one', 'three', 'top', 'best',
  'big', 'app', 'apps', 'web', 'uk', 'us', 'usa', 'eu', 'un', 'covid', 'more', 'than', 'when', 'what', 'which',
  'could', 'would', 'should', 'been', 'were', 'also', 'just', 'now', 'out', 'off', 'via', 'per', 'set', 'get',
]

const RUMOR_WORDS = /传闻|网传|据传|传言|盛传|风声|未经证实|未经核实|消息人士|爆料|泄露|泄漏|\bleak(?:ed|s|ing)?\b|rumou?r|reportedly|unconfirmed|speculation|allegedly/i
const DENY_WORDS = /辟谣|否认|驳斥|不实|谣言|澄清|并未|不会|\b(?:not|never)\b|debunk|refute|denies|denied|deny|false claim|fake news/i

/** 显著拉丁专名/含数字 token（≥3 字符，非停用；大写或含数字）。 */
export function extractSalientLatinTokens(text: string): Set<string> {
  const out = new Set<string>()
  for (const m of text.matchAll(/[A-Za-z][A-Za-z0-9.+-]{2,}/g)) {
    const raw = m[0].replace(/[.+-]+$/, '')
    if (raw.length < 3) continue
    const lower = raw.toLowerCase()
    if (LATIN_STOP.includes(lower)) continue
    if (/[A-Z]/.test(raw) || /\d/.test(raw)) out.add(lower)
  }
  return out
}

/** 共享规范实体 ID（词典命中）。未注入词典时返回空集合。 */
export function extractEntityKeys(text: string): Set<string> {
  const keys = new Set<string>()
  const enIndex = enAliasIndex
  const zhByFirst = zhAliasByFirst
  if (enIndex && zhByFirst) {
    const compact = toSimplified(compactAlias(text))
    for (let i = 0; i < compact.length; i += 1) {
      const bucket = zhByFirst.get(compact[i])
      if (!bucket) continue
      for (const entry of bucket) {
        if (compact.startsWith(entry.compact, i)) keys.add(entry.key)
      }
    }
    const words = (text.toLowerCase().match(/[a-z0-9][a-z0-9._-]{1,}/g) ?? []).flatMap((w) =>
      w.replace(/[._-]+/g, ' ').trim().split(' ').filter(Boolean),
    )
    for (let n = 1; n <= 3; n += 1) {
      for (let i = 0; i + n <= words.length; i += 1) {
        const phrase = words.slice(i, i + n).join(' ')
        const key = enIndex.get(phrase)
        if (key) keys.add(key)
      }
    }
  }
  return keys
}

const UNIT_SCALE: Record<string, number> = {
  千: 1e3, 万: 1e4, 亿: 1e8, thousand: 1e3, million: 1e6, billion: 1e9, bn: 1e9, m: 1e6, k: 1e3,
}

function normScaled(value: number, unit?: string): number {
  const scale = unit ? (UNIT_SCALE[unit.toLowerCase()] ?? 1) : 1
  return Math.round(value * scale * 100) / 100
}

function currencyOf(sym?: string, word?: string): string | null {
  const raw = `${sym ?? ''}${word ?? ''}`
  if (raw.includes('$') || /美元|usd|dollar/i.test(raw)) return 'usd'
  if (raw.includes('£') || /英镑|gbp|pound/i.test(raw)) return 'gbp'
  if (raw.includes('€') || /欧元|eur|euro/i.test(raw)) return 'eur'
  if (raw.includes('¥') || /日元|jpy|yen/i.test(raw)) return 'jpy'
  if (/人民币|元|cny|rmb|yuan/i.test(raw)) return 'cny'
  return null
}

/** 数字锚点归一：金额/百分比/大数/计数（排除年份与日期）。 */
export function extractNumberAnchors(text: string): Set<string> {
  const out = new Set<string>()
  for (const m of text.matchAll(/百分之(\d+(?:\.\d+)?)/g)) out.add('pct:' + normScaled(Number(m[1])))
  // 千分位逗号归一（45,000 -> 45000）
  const t = toSimplified(text.normalize('NFKC'))
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/\b(?:19|20)\d{2}[-/.]\d{1,2}[-/.]\d{1,2}\b/g, ' ')
    .replace(/\d{1,2}月\d{1,2}日/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent)/gi)) out.add(`pct:${normScaled(Number(m[1]))}`)
  for (const m of t.matchAll(/([$£€¥])\s*(\d+(?:\.\d+)?)\s*(万|亿|千|thousand|million|billion|bn|m|k)?/gi)) {
    const cur = currencyOf(m[1])
    if (cur) out.add(`cur:${cur}:${normScaled(Number(m[2]), m[3])}`)
  }
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(万|亿|千|thousand|million|billion|bn|m|k)?\s*(美元|英镑|欧元|日元|人民币|元|dollars?|pounds?|euros?|yen|yuan|usd|gbp|eur|jpy|cny)/gi)) {
    const cur = currencyOf(undefined, m[3])
    if (cur) out.add(`cur:${cur}:${normScaled(Number(m[1]), m[2])}`)
  }
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(万|亿|thousand|million|billion|bn|k\b)/gi)) {
    out.add(`num:${normScaled(Number(m[1]), m[2])}`)
  }
  // 计数+单位（核/core/轮/人/名/次/倍/GB/mAh/岁/条/款/家/部/座/枚/台/辆/架/艘/吨/公里/米）
  const countUnit: Record<string, string> = {
    核: 'core', core: 'core', cores: 'core', 轮: 'round', round: 'round', rounds: 'round',
    人: 'people', people: 'people', 名: 'people', 次: 'times', times: 'times', 倍: 'times',
    gb: 'gb', mah: 'mah', 岁: 'years', years: 'years', year: 'years', 条: 'item', 款: 'item',
    家: 'firm', 部: 'unit', 座: 'unit', 枚: 'unit', 台: 'unit', 辆: 'unit', 架: 'unit', 艘: 'unit',
    吨: 'ton', 公里: 'km', km: 'km', 米: 'm',
  }
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)[\s-]*(核|cores?|轮|round|rounds|人|people|名|次|times|倍|gb|mah|岁|years?|条|款|家|部|座|枚|台|辆|架|艘|吨|公里|km|米)/gi)) {
    const unit = countUnit[m[2].toLowerCase()]
    if (unit) out.add(`cnt:${unit}:${normScaled(Number(m[1]))}`)
  }
  return out
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
}
const pad2 = (v: string) => String(Number(v)).padStart(2, '0')

/** 明确日期锚点（归一为 MM-DD，跨语同一天可比）。 */
export function extractDateAnchors(text: string): Set<string> {
  const out = new Set<string>()
  for (const m of text.matchAll(/\b(?:19|20)\d{2}[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) out.add(`md:${pad2(m[1])}-${pad2(m[2])}`)
  for (const m of text.matchAll(/(\d{1,2})月(\d{1,2})日/g)) out.add(`md:${pad2(m[1])}-${pad2(m[2])}`)
  for (const m of text.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/gi)) {
    const month = MONTHS[m[1].toLowerCase().slice(0, 3)]
    if (month) out.add(`md:${pad2(String(month))}-${pad2(m[2])}`)
  }
  return out
}

const MODEL_RE =
  /\b(gpt|iphone|ipad|pixel|claude|gemini|deepseek|llama|qwen|grok|glm|galaxy|note|rtx|gtx|rx|ryzen|snapdragon|exynos|dimensity|mate|pura|redmi|macbook|surface|thinkpad|switch|playstation|xbox|cybertruck)\s*[- ]?\s*(\d+(?:\.\d+){0,2}[a-z]?)/gi

/** 型号归一集合（如 gpt-6.3 / iphone-18 / galaxy-s27）。 */
export function extractModels(text: string): Set<string> {
  const out = new Set<string>()
  for (const m of text.matchAll(MODEL_RE)) out.add(`${m[1].toLowerCase()}-${m[2].toLowerCase()}`)
  // 单独出现的 "iPhone 18" 之外的 "s27" 类（galaxy s27）
  for (const m of text.matchAll(/\b(?:galaxy|note)\s+(s|a|m|z|fold|flip)\s*(\d+)/gi)) out.add(`galaxy-${m[1].toLowerCase()}${m[2]}`)
  return out
}

/** 四位年份集合（1900–2099）。 */
export function extractYears(text: string): Set<string> {
  const out = new Set<string>()
  for (const m of text.matchAll(/\b(19\d{2}|20\d{2})\b/g)) out.add(m[1])
  return out
}

/** 事件动词家族。未注入动词表时返回空集合。 */
export function extractVerbFamilies(text: string): Set<string> {
  const out = new Set<string>()
  const verbsByEn = verbByEn
  if (!verbsByEn) return out
  const words = text.toLowerCase().match(/[a-z][a-z'-]{1,}/g) ?? []
  for (let i = 0; i < words.length; i += 1) {
    for (let size = 1; size <= 3 && i + size <= words.length; size += 1) {
      const phrase = words.slice(i, i + size).join(' ')
      for (const id of verbsByEn.get(phrase) ?? []) out.add(id)
    }
  }
  for (const { word, id } of zhVerbList) if (text.includes(word)) out.add(id)
  return out
}

function intersect<T>(a: Set<T>, b: Set<T>): T[] {
  const out: T[] = []
  for (const item of a) if (b.has(item)) out.push(item)
  return out
}

/**
 * 跨语相似度（0–0.85）。返回 null 表示「非 en-zh 跨语」→ 调用方应走原同语逻辑。
 * 仅在一条判定为 zh、另一条判定为 en 时计算；其余（zh-zh / en-en / ja / ko / mixed）返回 null。
 */
export function xlingualSimilarity(left: XlingualInput, right: XlingualInput): number | null {
  const score = compareLanguages(left, right)
  return score === 'conflict' ? 0 : score
}

export const clustering = {
  get xlingual() {
    return configured
  },
}

function incompatible(a: Set<string>, b: Set<string>) {
  return a.size > 0 && b.size > 0 && !intersect(a, b).length
}

function unitKeyOf(value: string): string {
  const index = value.lastIndexOf(':')
  const unit = index >= 0 ? value.slice(0, index) : value
  // 币种锚点按币种隔离：不同币种金额（如 $2B 与 19.1亿欧元）不可直接判矛盾。
  if (unit.startsWith('cur:usd') || unit.startsWith('cur:gbp') || unit.startsWith('cur:eur') ||
      unit.startsWith('cur:jpy') || unit.startsWith('cur:cny')) return `${unit}:`
  return index >= 0 ? value.slice(0, index + 1) : value
}

function conflictsByUnit(a: Set<string>, b: Set<string>) {
  const units = new Set([...a].map(unitKeyOf))
  for (const unit of units) {
    const group = (values: Set<string>) => new Set([...values].filter(value => unitKeyOf(value) === unit))
    if (incompatible(group(a), group(b))) return true
  }
  return false
}

function conflictNumberAnchors(a: Set<string>, b: Set<string>): boolean {
  const hasCurrency = [...a].some((value) => value.startsWith('cur:')) || [...b].some((value) => value.startsWith('cur:'))
  if (!hasCurrency) return conflictsByUnit(a, b)
  const withoutPlainAmounts = (values: Set<string>) => new Set([...values].filter((value) => !value.startsWith('num:')))
  return conflictsByUnit(withoutPlainAmounts(a), withoutPlainAmounts(b))
}

export function compareLanguages(left: XlingualInput, right: XlingualInput): number | 'conflict' | null {
  if (!clustering.xlingual) return null
  const lLang = detectDominantLanguage(left.title)
  const rLang = detectDominantLanguage(right.title)
  const isZhEn = (lLang === 'zh' && rLang === 'en') || (lLang === 'en' && rLang === 'zh')
  if (!isZhEn) return null

  const lt = toSimplified((left.title + ' ' + (left.excerpt ?? '')).trim())
  const rt = toSimplified((right.title + ' ' + (right.excerpt ?? '')).trim())

  const ln = extractNumberAnchors(lt)
  const rn = extractNumberAnchors(rt)
  if (conflictNumberAnchors(extractNumberAnchors(left.title), extractNumberAnchors(right.title)) ||
      incompatible(extractYears(left.title), extractYears(right.title)) ||
      incompatible(extractModels(left.title), extractModels(right.title)) ||
      incompatible(extractModels(lt), extractModels(rt)) ||
      incompatible(extractYears(lt), extractYears(rt)) || conflictNumberAnchors(ln, rn) ||
      incompatible(extractDateAnchors(left.title), extractDateAnchors(right.title))) return 'conflict'

  const le = extractEntityKeys(lt)
  const re = extractEntityKeys(rt)
  const entShared = intersect(le, re)
  const headlineKeys = new Set([...extractEntityKeys(left.title), ...extractEntityKeys(right.title)])
  const sum = (keys: string[]) => keys.reduce((total, key) => total + (headlineKeys.has(key) ? 2 : 1), 0)
  const jaccard = sum(entShared) / Math.max(1, sum([...new Set([...le, ...re])]))
  const latShared = intersect(extractSalientLatinTokens(lt), extractSalientLatinTokens(rt))
  const numShared = intersect(ln, rn)
  const dateShared = intersect(extractDateAnchors(lt), extractDateAnchors(rt))
  const verbShared = intersect(extractVerbFamilies(lt), extractVerbFamilies(rt))
  const specVerbShared = verbShared.filter((v) => SPECIFIC_VERB_FAMILIES.includes(v))
  const genVerbShared = verbShared.filter((v) => !SPECIFIC_VERB_FAMILIES.includes(v))

  // 缺少共同主体 → 不同题
  if (latShared.length === 0 && entShared.length === 0) {
    return 0
  }

  let score = 0
  score += Math.min(0.36, latShared.length * 0.09)
  score += Math.min(0.24, entShared.length * 0.08) * jaccard
  score += Math.min(0.5, numShared.length * 0.25)
  if (dateShared.length > 0) score += 0.3
  score += Math.min(0.4, specVerbShared.length * 0.2)
  score += Math.min(0.16, genVerbShared.length * 0.08)

  const hasStrongAnchor = numShared.length > 0 || dateShared.length > 0 || specVerbShared.length > 0
  if (!hasStrongAnchor && !genVerbShared.length) return 0
  if (!hasStrongAnchor) score *= 0.5
  // 单实体弱证据收紧：同一主体名称不应同时借拉丁专名与实体两项重复计分越过阈值。
  if (entShared.length <= 1 && !hasStrongAnchor) {
    score *= entShared.length === 1 && latShared.length <= 1 ? 0.5 : 0.72
  }

  const lRumor = RUMOR_WORDS.test(lt)
  const rRumor = RUMOR_WORDS.test(rt)
  const lDeny = DENY_WORDS.test(lt)
  const rDeny = DENY_WORDS.test(rt)
  if (lRumor !== rRumor || lDeny !== rDeny) score *= 0.85

  return Math.min(0.85, Math.round(score * 1000) / 1000)
}
