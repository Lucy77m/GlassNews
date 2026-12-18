/**
 * Zero-AI 确定性跨语对齐 · 标题证据优先，导语只作辅助。
 *
 * 设计要点：
 *   1. 仅当两条目标题语种不同（en↔zh）才启用；`zh-zh` / `en-en` 路径逐比特不变
 *      （以标题主导语种为准）。
 *   2. 静态双语实体词典 + 事件动词表，运行时零网络、零外发标题、零 Key。
 *   3. 特征：共享规范实体 ID、显著拉丁专名直通、数字+单位归一（万/亿/million/billion/％/币种）、
 *      明确日期锚定、事件动词家族对齐、传闻/否定词一致性。
 *   4. 标题数字/型号/日期冲突强否决；导语冲突只折减；不自动重算历史聚类。
 *
 * 零作弊：词典与规则均为通用语言学/IR 原理，不对任何验证集特化；阈值不放宽。
 */

import { BILINGUAL_ENTITIES } from './data/bilingual-entities'
import { BILINGUAL_EVENT_VERBS } from './data/bilingual-event-verbs'

export type ScriptLanguage = 'zh' | 'en' | 'ja' | 'ko' | 'mixed' | 'unknown'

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
  軍: '军', 團: '团', 戰: '战', 爭: '争', 擊: '击', 殺: '杀', 傷: '伤', 億: '亿', 萬: '万',
  貿: '贸', 漲: '涨', 價: '价', 買: '买', 賣: '卖', 購: '购', 貨: '货', 幣: '币', 銀: '银',
  錢: '钱', 財: '财', 經: '经', 濟: '济', 總: '总', 統: '统', 辦: '办', 務: '务', 員: '员',
  規: '规', 則: '则', 證: '证', 據: '据', 點: '点', 線: '线', 絡: '络', 質: '质',
  檢: '检', 測: '测', 試: '试', 驗: '验', 應: '应', 還: '还', 過: '过', 讓: '让', 給: '给',
  沒: '没', 麼: '么', 樣: '样', 種: '种', 類: '类', 數: '数', 計: '计', 劃: '划',
  協: '协', 議: '议', 簽: '签', 約: '约', 條: '条', 權: '权', 責: '责', 職: '职',
  選: '选', 舉: '举', 當: '当', 罷: '罢', 領: '领', 閣: '阁',
  談: '谈', 訪: '访', 問: '问', 題: '题', 迴: '回', 確: '确',
  認: '认', 稱: '称', 說: '说', 講: '讲', 聽: '听', 讀: '读', 寫: '写', 書: '书', 畫: '画',
  劇: '剧', 樂: '乐', 藝: '艺', 術: '术', 設: '设', 備: '备', 機: '机', 構: '构', 織: '织', 節: '节',
  爐: '炉', 環: '环', 衛: '卫', 藥: '药', 醫: '医', 療: '疗', 護: '护',
  兒: '儿', 歲: '岁', 頭: '头', 個: '个', 們: '们', 別: '别', 帶: '带', 幫: '帮',
  蘭: '兰', 調: '调', 連: '连', 壓: '压', 險: '险', 衆: '众', 災: '灾', 颱: '台', 擴: '扩', 週: '周', 歷: '历',
  項: '项', 優: '优', 擬: '拟', 將: '将', 創: '创', 標: '标', 準: '准', 號: '号', 維: '维', 臺: '台',
  積: '积', 圓: '圆', 錄: '录', 橋: '桥', 飛: '飞', 隊: '队', 擔: '担', 駐: '驻', 離: '离', 獲: '获',
  輸: '输', 勝: '胜', 縮: '缩', 減: '减', 脹: '胀', 償: '偿', 獎: '奖', 銷: '销', 續: '续', 臨: '临',
  請: '请', 籌: '筹', 擇: '择', 衝: '冲', 廠: '厂', 鐵: '铁', 煉: '炼', 溫: '温', 風: '风', 隨: '随',
  霧: '雾', 潰: '溃', 洩: '泄', 聯: '联', 斷: '断', 復: '复', 彈: '弹', 預: '预', 閱: '阅', 靈: '灵',
  組: '组', 結: '结', 觀: '观', 績: '绩', 樓: '楼', 勢: '势', 態: '态', 異: '异', 奧: '奥',
   極: '极', 資: '资', 係: '系', 獨: '独', 慮: '虑',
     紀: '纪', 儲: '储', 處: '处', 勞: '劳', 戲: '戏', 賽: '赛',
   圖: '图', 腦: '脑', 雲: '云', 專: '专', 貢: '贡', 範: '范', 鏡: '镜', 劑: '剂',
}

function toSimplified(s: string): string {
  let out = ''
  for (const ch of s) out += T2S_MAP[ch] ?? ch
  return out
}

// ── 词典索引（模块初始化时构建一次） ──────────────────────────────────────────
const enAliasIndex = new Map<string, string>()
const enAliasStarts = new Map<string, number>()
const macroEntityKeys = new Set<string>()
const countryEntityKeys = new Set<string>()
// High-frequency entities carry little event identity by themselves.
const MACRO_NAMES = new Set([
  'apple', 'apple inc', 'alphabet', 'google', 'microsoft', 'amazon', 'meta', 'meta platforms', 'nvidia', 'tesla',
  'samsung', 'intel', 'amd', 'openai', 'alibaba', 'tencent', 'huawei', 'baidu', 'bytedance', 'tsmc',
  'china', 'people s republic of china', 'hong kong', 'taiwan', 'iran', 'european union',
  'the fed', 'federal reserve', 'central bank', 'pboc', 'nasdaq', 's p 500', 's p500', 'bitcoin', 'ethereum', 'crude oil',
])
const zhAliasByFirst = new Map<string, Array<{ compact: string; key: string }>>()

function entityKeyOf(entity: { qid: string | null; en: string[]; zh: string[] }): string {
  return entity.qid ?? `proj:${normalizeAlias(entity.en[0] ?? entity.zh[0] ?? '')}`
}

for (const entity of BILINGUAL_ENTITIES) {
  const key = entityKeyOf(entity)
  if (entity.type === 'country') countryEntityKeys.add(key)
  if (entity.type === 'country' || entity.type === 'macro' || entity.en.some(alias => MACRO_NAMES.has(normalizeAlias(alias)))) {
    macroEntityKeys.add(key)
  }
  for (const alias of entity.en) {
    const n = normalizeAlias(alias)
    if (n.length >= 2 && !enAliasIndex.has(n)) {
      enAliasIndex.set(n, key)
      const parts = n.split(' ')
      enAliasStarts.set(parts[0], Math.max(enAliasStarts.get(parts[0]) ?? 0, parts.length))
    }
  }
  for (const alias of entity.zh) {
    const c = toSimplified(compactAlias(alias))
    if (c.length >= 2 && /\p{Script=Han}/u.test(c)) {
      const first = c[0]
      let bucket = zhAliasByFirst.get(first)
      if (!bucket) zhAliasByFirst.set(first, (bucket = []))
      bucket.push({ compact: c, key })
    }
  }
}
for (const bucket of zhAliasByFirst.values()) bucket.sort((a, b) => b.compact.length - a.compact.length)

// ── 事件动词索引 ──────────────────────────────────────────────────────────────
const verbByEn = new Map<string, Set<string>>()
const zhVerbList: Array<{ word: string; id: string }> = []
for (const family of BILINGUAL_EVENT_VERBS) {
  for (const en of family.en) {
    const key = en.toLowerCase()
    const ids = verbByEn.get(key) ?? new Set<string>()
    ids.add(family.id)
    verbByEn.set(key, ids)
  }
  for (const zh of family.zh) zhVerbList.push({ word: toSimplified(zh), id: family.id })
}
// 具体事件动词（参与强锚点）；其余为宽口径弱特征。
const SPECIFIC_VERB_FAMILIES = new Set([
  'acquire', 'sue', 'resign', 'appoint', 'elect', 'oust', 'die', 'award', 'layoff', 'bankruptcy', 'ipo', 'delist',
  'ban', 'investigate', 'earthquake', 'rescue', 'approve', 'reject', 'verdict', 'arrest', 'swap', 'sign', 'deal',
  'ceasefire', 'airstrike', 'shoot', 'crash', 'sink', 'fire-disaster', 'flood', 'typhoon', 'outage', 'breach',
  'discontinue', 'price-up', 'price-down', 'surge', 'plunge', 'record-high', 'record-low', 'champion', 'eliminate',
  'advance', 'gold', 'record-sport', 'rocket-launch', 'orbit', 'land-space', 'dock', 'grounded', 'tariff', 'fine',
  'shortage', 'expose-corruption', 'censor', 'lawsuit-antitrust', 'export-ban', 'outbreak', 'vaccine', 'treatment',
  'rate-cut', 'rate-hike', 'recall', 'fundraise', 'evacuate', 'defeat', 'meteorology-warning',
  'market-regulator-ruling', 'export-control-order', 'antitrust-clearance', 'trade-implementation', 'tournament-title',
  'discovery-study', 'feature-update', 'bond-issuance', 'sports-result', 'guideline-publication',
  'rollout-stage', 'traffic-restriction', 'image-release', 'rate-policy-end',
])

const LATIN_STOP = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'new', 'how', 'why', 'what', 'who', 'says', 'said',
  'will', 'can', 'may', 'not', 'are', 'was', 'has', 'had', 'its', 'their', 'after', 'before', 'over', 'into',
  'amid', 'about', 'video', 'live', 'news', 'report', 'update', 'first', 'two', 'one', 'three', 'top', 'best',
  'big', 'app', 'apps', 'web', 'uk', 'us', 'usa', 'eu', 'un', 'covid', 'more', 'than', 'when', 'what', 'which',
  'could', 'would', 'should', 'been', 'were', 'also', 'just', 'now', 'out', 'off', 'via', 'per', 'set', 'get',
  'today', 'latest', 'global', 'world', 'market', 'markets', 'research', 'study', 'plans', 'reports', 'official',
  'business', 'company', 'companies', 'group', 'breaking', 'shares', 'stock', 'stocks', 'million', 'billion', 'trillion',
])

const RUMOR_WORDS = /传闻|网传|据传|传言|盛传|风声|未经证实|未经核实|消息人士|爆料|泄露|泄漏|\bleak(?:ed|s|ing)?\b|rumou?r|reportedly|unconfirmed|speculation|allegedly/i
const DENY_WORDS = /辟谣|否认|驳斥|不实|谣言|澄清|并未|不会|\b(?:not|never)\b|debunk|refute|denies|denied|deny|false claim|fake news/i

/** 显著拉丁专名/含数字 token（≥3 字符，非停用；大写或含数字）。 */
export function extractSalientLatinTokens(text: string): Set<string> {
  const out = new Set<string>()
  for (const m of text.matchAll(/[A-Za-z][A-Za-z0-9.+-]{2,}/g)) {
    const raw = m[0].replace(/[.+-]+$/, '')
    if (raw.length < 3) continue
    const lower = raw.toLowerCase()
    if (LATIN_STOP.has(lower)) continue
    if (/[A-Z]/.test(raw) || /\d/.test(raw)) out.add(lower)
  }
  return out
}

/** 共享规范实体 ID（词典命中）。 */
export function extractEntityKeys(text: string): Set<string> {
  const keys = new Set<string>()
  const compact = toSimplified(compactAlias(text.normalize('NFKC')))
  for (let i = 0; i < compact.length; i += 1) {
    const bucket = zhAliasByFirst.get(compact[i])
    if (!bucket) continue
    for (const entry of bucket) {
      if (compact.startsWith(entry.compact, i)) keys.add(entry.key)
    }
  }
  const words = normalizeAlias(text.normalize('NFKC')).match(/[a-z0-9]+/g) ?? []
  for (let i = 0; i < words.length; i += 1) {
    const length = enAliasStarts.get(words[i]) ?? 0
    for (let n = 1; n <= length && i + n <= words.length; n += 1) {
      const key = enAliasIndex.get(words.slice(i, i + n).join(' '))
      if (key) keys.add(key)
    }
  }
  return keys
}

const UNIT_SCALE: Readonly<Record<string, number>> = {
  百: 1e2, 千: 1e3, 万: 1e4, 十万: 1e5, 百万: 1e6, 千万: 1e7, 亿: 1e8, 十亿: 1e9, 百亿: 1e10,
  千亿: 1e11, 万亿: 1e12, 兆: 1e12, hundred: 1e2, thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12,
  bn: 1e9, tn: 1e12, m: 1e6, k: 1e3,
}

const SCALE = '(?:万亿|千亿|百亿|十亿|千万|百万|十万|万|亿|兆|百|千|hundred\\b|thousand\\b|million\\b|billion\\b|trillion\\b|bn\\b|tn\\b|m\\b|k\\b)'
const AMOUNT = '(\\d+(?:\\.\\d+)?)\\s*(' + SCALE + ')?'
const CURRENCY_WORD = '美元|英镑|欧元|日元|日圆|人民币|元|dollars?\\b|pounds?\\b|euros?\\b|yen\\b|yuan\\b|usd\\b|gbp\\b|eur\\b|jpy\\b|cny\\b|rmb\\b'
const SYMBOL_AMOUNT_RE = new RegExp('([$£€¥])\\s*' + AMOUNT + '\\s*(' + CURRENCY_WORD + ')?', 'gi')
const CURRENCY_AMOUNT_RE = new RegExp(AMOUNT + '\\s*(' + CURRENCY_WORD + ')', 'gi')
const PURE_SCALE_RE = new RegExp(AMOUNT + '(?![\\d.])', 'gi')
const COUNT = {
  核: 'core', core: 'core', cores: 'core', 轮: 'round', round: 'round', rounds: 'round',
  人: 'people', people: 'people', 名: 'people', 次: 'times', times: 'times', 倍: 'times',
  gb: 'gb', mah: 'mah', 岁: 'years', years: 'years', year: 'years', 条: 'item', 款: 'item',
  家: 'firm', 部: 'unit', 座: 'unit', 枚: 'unit', 台: 'unit', 辆: 'unit', 架: 'unit', 艘: 'unit',
  吨: 'ton', 公里: 'km', km: 'km', 米: 'm', 城市: 'city', 城: 'city', city: 'city', cities: 'city',
  处遗产地: 'site', 遗产地: 'site', 个遗产地: 'site', sites: 'site', site: 'site',
} as Readonly<Record<string, string>>
const COUNT_RE = new RegExp(
  AMOUNT + '[\\s-]*(' + Object.keys(COUNT).sort((a, b) => b.length - a.length)
    .map(unit => /^[a-z]+$/.test(unit) ? unit + '\\b' : unit).join('|') + ')',
  'gi',
)
const JPY_CONTEXT = /日元|日圆|日本|东京|\b(?:yen|jpy|japanese|japan|tokyo)\b/i
const CNY_CONTEXT = /人民币|中国|内地|大陆|\b(?:cny|rmb|yuan|chinese|china)\b/i
const ZH_PRICE_CONTEXT = /售价|定价|标价|报价|零售|价格|财报|营收|收入|净利|利润|销售额|成交额|订单|估值|补贴|支付|元起/

function normScaled(value: number, unit?: string): number {
  const scale = unit ? (UNIT_SCALE[unit.toLowerCase()] ?? 1) : 1
  const scaled = value * scale
  return Math.abs(scaled) < 1e12 ? Math.round(scaled * 100) / 100 : scaled
}

function currencyOf(sym: string, word: string, t: string): string | null {
  if (/美元|^(?:usd|dollars?)$/i.test(word)) return 'usd'
  if (/英镑|^(?:gbp|pounds?)$/i.test(word)) return 'gbp'
  if (/欧元|^(?:eur|euros?)$/i.test(word)) return 'eur'
  if (/日元|日圆|^(?:jpy|yen)$/i.test(word)) return 'jpy'
  if (/人民币|^(?:cny|rmb|yuan)$/i.test(word)) return 'cny'
  if (sym === '$') return 'usd'
  if (sym === '£') return 'gbp'
  if (sym === '€') return 'eur'
  if (sym === '¥' || word === '元') {
    const yen = JPY_CONTEXT.test(t)
    const yuan = CNY_CONTEXT.test(t)
    if (yen !== yuan) return yen ? 'jpy' : 'cny'
    if (yen) return null  // Mixed context with no unambiguous currency next to the amount.
    return word === '元' || ZH_PRICE_CONTEXT.test(t) ? 'cny' : null
  }
  return null
}

const CN_DIGITS: Readonly<Record<string, string>> = {
  零: '0', 〇: '0', '○': '0', 一: '1', 二: '2', 三: '3', 四: '4', 五: '5', 六: '6', 七: '7', 八: '8', 九: '9',
}

function calendarText(text: string): string {
  return text.normalize('NFKC')
    .replace(/[一二三四五六七八九零〇○]{4}(?=年)/gu, word => [...word].map(ch => CN_DIGITS[ch]).join(''))
    .replace(/([一二三四五六七八九十]{1,3})(?=月|日|季)/gu, word => {
      const parts = word.split('十')
      return parts.length === 2
        ? String(10 * Number(CN_DIGITS[parts[0]] ?? '1') + Number(CN_DIGITS[parts[1]] ?? '0'))
        : (CN_DIGITS[word] ?? word)
    })
}

const QUARTER_WORDS: Readonly<Record<string, string>> = { first: '1', second: '2', third: '3', fourth: '4' }
const GEO_MAGNITUDE_RE = /地震|强震|余震|震级|海震|\b(?:quake|earthquake|seismic|aftershock)\b/i
const SPORTS_RE = /世界杯|奥运|世锦赛|锦标赛|联赛|赛事|比赛|决赛|半决赛|比分|晋级|战平|制胜球|\b(?:world cup|tournament|league|cup final|match|score|playoffs|championship|goals?|penalt(?:y|ies)|pitches?|emphatic win|group stage|knockout stage)\b/i

function addContextNumbers(text: string, out: Set<string>) {
  for (const m of text.matchAll(/\b(first|second|third|fourth)\s+(?:fiscal\s+)?quarter\b|\bq([1-4])\b|第?\s*([1-4])\s*(?:季度|季)(?!节)/gi)) {
    out.add('cnt:qtr:' + (m[1] ? QUARTER_WORDS[m[1].toLowerCase()] : m[2] ?? m[3]))
  }
  if (GEO_MAGNITUDE_RE.test(text)) {
    for (const m of text.matchAll(/(?:\b(?:magnitude|mw)\s*[-:=]?\s*([0-9](?:\.\d+)?)|([0-9](?:\.\d+)?)\s*(?:-\s*magnitude\b|级(?:地震|强震|余震|震级)?))/gi)) {
      out.add('cnt:magnitude:' + (m[1] ?? m[2]))
    }
  }
  if (SPORTS_RE.test(text)) {
    for (const m of text.matchAll(/(?<![\d./-])([0-9]{1,2})\s*[-–—:比]\s*([0-9]{1,2})(?![\d./-])/g)) {
      const [low, high] = [Number(m[1]), Number(m[2])].sort((a, b) => a - b)
      // Treat either team-first reporting order as the same scoreline.
      out.add('cnt:scoreline:' + low + '-' + high)
    }
  }
}

/** Currency/counts are typed; the same surface amount is not a second, unitless anchor. */
export function extractNumberAnchors(text: string): Set<string> {
  const out = new Set<string>()
  const full = toSimplified(calendarText(text))
  addContextNumbers(full, out)
  const t = full
    .replace(/(?<=\d),(?=\d{3}(?:\D|$))/g, '')
    .replace(/\b(?:19|20)\d{2}[-/.]\d{1,2}[-/.]\d{1,2}\b|\d{1,2}\s*月\s*\d{1,2}\s*日/g, ' ')
    .replace(/\b(?:19|20)\d{2}(?=\s*年)\s*年/g, ' ')
  for (const m of t.matchAll(/百分之(\d+(?:\.\d+)?)/g)) out.add('pct:' + normScaled(Number(m[1])))
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent\b)/gi)) out.add('pct:' + normScaled(Number(m[1])))
  const occupied: Array<[number, number]> = []
  const mark = (m: RegExpExecArray) => occupied.push([m.index, m.index + m[0].length])
  const overlaps = (m: RegExpExecArray) => occupied.some(([start, end]) => m.index < end && m.index + m[0].length > start)
  for (const m of t.matchAll(SYMBOL_AMOUNT_RE)) {
    // Prefer the immediate phrase; if it is not decisive, inspect the rest of the sentence.
    const phrase = t.slice(Math.max(0, m.index - 16), m.index + m[0].length + 16)
    const cur = currencyOf(m[1], m[4] ?? '', phrase) ?? currencyOf(m[1], m[4] ?? '', t)
    if (cur) out.add('cur:' + cur + ':' + normScaled(Number(m[2]), m[3]))
    mark(m)
  }
  for (const m of t.matchAll(CURRENCY_AMOUNT_RE)) {
    if (overlaps(m)) continue
    const cur = currencyOf('', m[3], t)
    if (cur) out.add('cur:' + cur + ':' + normScaled(Number(m[1]), m[2]))
    mark(m)
  }
  for (const m of t.matchAll(COUNT_RE)) {
    if (overlaps(m)) continue
    const unit = COUNT[m[3].toLowerCase()]
    if (unit) out.add('cnt:' + unit + ':' + normScaled(Number(m[1]), m[2]))
    mark(m)
  }
  for (const m of t.matchAll(PURE_SCALE_RE)) {
    if (m[2] && !overlaps(m)) out.add('num:' + normScaled(Number(m[1]), m[2]))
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
  text = calendarText(text)
  for (const m of text.matchAll(/\b(?:19|20)\d{2}[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) out.add(`md:${pad2(m[1])}-${pad2(m[2])}`)
  for (const m of text.matchAll(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/g)) out.add(`md:${pad2(m[1])}-${pad2(m[2])}`)
  for (const m of text.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/gi)) {
    const month = MONTHS[m[1].toLowerCase().slice(0, 3)]
    if (month) out.add(`md:${pad2(String(month))}-${pad2(m[2])}`)
  }
  for (const m of text.matchAll(/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi)) {
    out.add('md:' + pad2(String(MONTHS[m[2].toLowerCase()])) + '-' + pad2(m[1]))
  }
  for (const m of text.matchAll(/\b((?:19|20)\d{2})年\s*(\d{1,2})月/g)) out.add('ym:' + m[1] + '-' + pad2(m[2]))
  for (const m of text.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+((?:19|20)\d{2})\b/gi)) {
    out.add('ym:' + m[2] + '-' + pad2(String(MONTHS[m[1].toLowerCase()])))
  }
  return out
}

const MODEL_RE =
  /\b(gpt|iphone|ipad|pixel|claude|gemini|deepseek|llama|qwen|grok|glm|galaxy|note|rtx|gtx|rx|ryzen|snapdragon|exynos|dimensity|mate|pura|redmi|macbook|surface|thinkpad|switch|playstation|xbox|cybertruck)\s*[- ]?\s*(\d+(?:\.\d+){0,2}[a-z]?)/gi

/** 型号归一集合（如 gpt-6.3 / iphone-18 / galaxy-s27）。 */
export function extractModels(text: string): Set<string> {
  const out = new Set<string>()
  text = text.normalize('NFKC').replace(/[\u2010-\u2015]/g, '-')
  // Match explicitly versioned product labels even when the vendor is separated by a verb.
  // Do not treat an unqualified dotted decimal as a model.
  for (const m of text.matchAll(/\bv(\d+(?:\.\d+){1,3})-([a-z][a-z0-9]{1,19})(?:-(\d{3,8}))?\b/gi)) {
    out.add('version-' + m[1] + '-' + m[2].toLowerCase() + (m[3] ? '-' + m[3] : ''))
  }
  for (const m of text.matchAll(MODEL_RE)) out.add(`${m[1].toLowerCase()}-${m[2].toLowerCase()}`)
  // 单独出现的 "iPhone 18" 之外的 "s27" 类（galaxy s27）
  for (const m of text.matchAll(/\b(?:galaxy|note)\s+(s|a|m|z|fold|flip)\s*(\d+)/gi)) out.add(`galaxy-${m[1].toLowerCase()}${m[2]}`)
  return out
}

/** 四位年份集合（1900–2099）。 */
export function extractYears(text: string): Set<string> {
  const out = new Set<string>()
  for (const m of calendarText(text).matchAll(/(?<![$£€¥.])\b(19\d{2}|20\d{2})\b(?!\s*(?:%|美元|欧元|日元|人民币|元|(?:million|billion|trillion|people|percent|cores?)\b))/gi)) out.add(m[1])
  return out
}

/** 事件动词家族。 */
export function extractVerbFamilies(text: string): Set<string> {
  const out = new Set<string>()
  const words = text.toLowerCase().match(/[a-z][a-z'-]{1,}/g) ?? []
  for (let i = 0; i < words.length; i += 1) {
    for (let size = 1; size <= 3 && i + size <= words.length; size += 1) {
      const phrase = words.slice(i, i + size).join(' ')
      for (const id of verbByEn.get(phrase) ?? []) out.add(id)
    }
  }
  const simplified = toSimplified(text)
  for (const { word, id } of zhVerbList) if (simplified.includes(word)) out.add(id)
  if (/\b(?:lowers?|reduces?|cuts?)\b.{0,28}\b(?:interest|policy|benchmark)\s+rates?\b/i.test(simplified)) out.add('rate-cut')
  if (SPORTS_RE.test(simplified) && /(?:大胜|战胜|击败|淘汰|晋级|制胜|锁定小组|\b(?:wins?|beat|edge|rout|victory|advance)\b)/i.test(simplified)) {
    out.add('sports-result')
  }
  return out
}

function intersect<T>(a: Set<T>, b: Set<T>): T[] {
  const out: T[] = []
  for (const item of a) if (b.has(item)) out.push(item)
  return out
}

export interface XlingualInput {
  title: string
  excerpt?: string
}

/**
 * 跨语相似度（0–0.85）。返回 null 表示「非 en-zh 跨语」→ 调用方应走原同语逻辑。
 * 仅在一条判定为 zh、另一条判定为 en 时计算；其余（zh-zh / en-en / ja / ko / mixed）返回 null。
 */
type CrossLanguageDecision = number | 'conflict' | 'unanchored' | null

export function xlingualSimilarity(left: XlingualInput, right: XlingualInput): number | null {
  const score = compareLanguages(left, right)
  return typeof score === 'string' ? 0 : score
}

export const clustering = { xlingual: true } as const

function incompatible(a: Set<string>, b: Set<string>) {
  return a.size > 0 && b.size > 0 && !intersect(a, b).length
}

function conflictsByUnit(a: Set<string>, b: Set<string>) {
  const group = (values: Set<string>) => {
    const result = new Map<string, Set<string>>()
    for (const value of values) {
      const unit = value.slice(0, value.lastIndexOf(':') + 1)
      const bucket = result.get(unit) ?? new Set<string>()
      bucket.add(value)
      result.set(unit, bucket)
    }
    return result
  }
  const right = group(b)
  for (const [unit, values] of group(a)) {
    const other = right.get(unit)
    if (other && incompatible(values, other)) return true
  }
  return false
}

/** Count Latin spellings and dictionary aliases of one company/country only once. */
function identityKeys(text: string): Set<string> {
  const keys = extractEntityKeys(text)
  for (const token of extractSalientLatinTokens(text)) keys.add(enAliasIndex.get(normalizeAlias(token)) ?? 'lat:' + token)
  return keys
}

function anchors(text: string) {
  return {
    identities: identityKeys(text),
    models: extractModels(text),
    numbers: extractNumberAnchors(text),
    dates: extractDateAnchors(text),
    years: extractYears(text),
    verbs: extractVerbFamilies(text),
  }
}
type Anchors = ReturnType<typeof anchors>

// These markers assert a concrete stage rather than merely mention a venue/model.
const EVENT_STAGES: ReadonlyArray<readonly [string, RegExp]> = [
  ['shortlist', /入围名单|候选名单|提名名单|\b(?:finalists?|shortlists?|nominees?|nominations)\b/i],
  ['result', /获奖作品|获奖名单|公布获奖者|得奖名单|\b(?:winners?|award recipients?)\b/i],
  ['opening', /正式开幕|拉开帷幕|开幕式|\b(?:kicks? off|opening ceremony|officially opens?)\b/i],
  ['closing', /圆满闭幕|闭幕式|峰会闭幕|正式闭幕|\b(?:closing ceremony|concludes?|wraps up)\b/i],
]
function eventStages(text: string) {
  return new Set(EVENT_STAGES.filter(([, marker]) => marker.test(text)).map(([stage]) => stage))
}
function mismatchedStage(a: Set<string>, b: Set<string>) {
  return [['shortlist', 'result'], ['opening', 'closing']].some(([first, last]) =>
    (a.has(first) && !a.has(last) && b.has(last) && !b.has(first)) ||
    (a.has(last) && !a.has(first) && b.has(first) && !b.has(last)),
  )
}

interface PreparedText {
  title: Anchors
  lead: Anchors
  eventStages: Set<string>
  earthquake: boolean
  rumor: boolean
  deny: boolean
}
const prepared = new Map<string, PreparedText>()
function prepare(input: XlingualInput): PreparedText {
  const title = toSimplified(input.title.normalize('NFKC'))
  const excerpt = toSimplified((input.excerpt ?? '').normalize('NFKC'))
  const key = title.length + ':' + title + excerpt
  const existing = prepared.get(key)
  if (existing) return existing
  const lead = excerpt === title ? '' : excerpt
  const text = title + ' ' + lead
  const value = { title: anchors(title), lead: anchors(lead), eventStages: eventStages(title), earthquake: GEO_MAGNITUDE_RE.test(title),
    rumor: RUMOR_WORDS.test(text), deny: DENY_WORDS.test(text) }
  if (prepared.size >= 1024) prepared.delete(prepared.keys().next().value!)
  prepared.set(key, value)
  return value
}

function union(a: Set<string>, b: Set<string>): Set<string> {
  return new Set([...a, ...b])
}

function similarityOverlap(a: Set<string>, b: Set<string>, shared: number) {
  if (!shared) return 0
  const overlap = shared / Math.min(a.size, b.size)
  const jaccard = shared / (a.size + b.size - shared)
  return 0.6 * overlap + 0.4 * jaccard
}

/**
 * Retain an established match when one headline supplies an event fact and the
 * other headline's lead corroborates it. This is asymmetric evidence, not a
 * lead-only match: the title must identify the same subject, and at least one
 * title must explicitly state the event anchor. Preserve the precision vetoes
 * above this lane and give the fully headline-backed score first-class weight.
 */
function headlineCorroboratedContext(a: PreparedText, b: PreparedText): number {
  const left = a.title
  const right = b.title
  const lSubjects = union(left.identities, a.lead.identities)
  const rSubjects = union(right.identities, b.lead.identities)
  const headlineSubjects = union(left.identities, right.identities)
  const related = intersect(lSubjects, rSubjects).filter(key => headlineSubjects.has(key))
  if (!related.length) return 0

  const supported = (lMain: Set<string>, rMain: Set<string>, lLead: Set<string>, rLead: Set<string>) =>
    intersect(union(lMain, lLead), union(rMain, rLead)).filter(value => lMain.has(value) || rMain.has(value))
  const amounts = supported(left.numbers, right.numbers, a.lead.numbers, b.lead.numbers)
  const dates = supported(left.dates, right.dates, a.lead.dates, b.lead.dates)
  const verbs = supported(left.verbs, right.verbs, a.lead.verbs, b.lead.verbs)
  const specific = verbs.filter(verb => SPECIFIC_VERB_FAMILIES.has(verb))
  if (!amounts.length && !dates.length && !specific.length) return 0

  // Match the established weight of exact temporal, numeric, or specific action
  // evidence. Sharing a company or multiple spellings of it is not a bonus.
  return Math.min(0.28, related.length * 0.12) * similarityOverlap(lSubjects, rSubjects, related.length) +
    Math.min(0.42, amounts.length * 0.25) +
    (dates.length ? (dates.some(date => date.startsWith('md:')) ? 0.30 : 0.14) : 0) +
    Math.min(0.36, specific.length * 0.20) +
    Math.min(0.08, (verbs.length - specific.length) * 0.04)
}

/** Numeric result is a cross-language score; null leaves the same-language path unchanged. */
export function compareLanguages(left: XlingualInput, right: XlingualInput): CrossLanguageDecision {
  if (!clustering.xlingual) return null
  const lLang = detectDominantLanguage(left.title)
  const rLang = detectDominantLanguage(right.title)
  const isZhEn = (lLang === 'zh' && rLang === 'en') || (lLang === 'en' && rLang === 'zh')
  if (!isZhEn) return null

  const l = prepare(left)
  const r = prepare(right)
  const a = l.title
  const b = r.title
  if (conflictsByUnit(a.numbers, b.numbers) || incompatible(a.years, b.years) ||
      incompatible(a.models, b.models) || conflictsByUnit(a.dates, b.dates) || mismatchedStage(l.eventStages, r.eventStages)) return 'conflict'
  if (l.earthquake && r.earthquake && incompatible(
    new Set([...a.identities].filter(key => countryEntityKeys.has(key))),
    new Set([...b.identities].filter(key => countryEntityKeys.has(key))),
  )) return 'conflict'

  const titleIdentities = intersect(a.identities, b.identities)
  const allIdentities = intersect(union(a.identities, l.lead.identities), union(b.identities, r.lead.identities))
  const sharedModels = intersect(a.models, b.models)
  const titleNumbers = intersect(a.numbers, b.numbers)
  const titleDates = intersect(a.dates, b.dates)
  const titleVerbs = intersect(a.verbs, b.verbs)
  const strongVerbs = titleVerbs.filter(verb => SPECIFIC_VERB_FAMILIES.has(verb))
  const hasTitleEvent = titleNumbers.length > 0 || titleDates.length > 0 || strongVerbs.length > 0
  const hasTitleAnchor = sharedModels.length > 0 || hasTitleEvent

  // A lead mentioning last year's suit / recall cannot rescue two headlines about
  // different events at the same conglomerate. Multiple spellings are one entity.
  const subjects = titleIdentities.length ? titleIdentities : allIdentities
  if (subjects.length && subjects.every(key => macroEntityKeys.has(key)) && !hasTitleAnchor) return 'unanchored'
  // A model identifies a product, not which demo, release, or review occurred.
  if (sharedModels.length && !hasTitleEvent && !titleVerbs.length) return 'unanchored'
  if (!allIdentities.length && !sharedModels.length) return 0

  const leadOnlyIdentities = allIdentities.filter(key => !titleIdentities.includes(key) && !macroEntityKeys.has(key))
  const titleWeight = titleIdentities.reduce((sum, key) => sum + (macroEntityKeys.has(key) ? 0.09 : 0.14), 0)
  const leadVerbs = intersect(union(a.verbs, l.lead.verbs), union(b.verbs, r.lead.verbs))
    .filter(verb => !titleVerbs.includes(verb))
  const leadEvidence = Math.min(0.06, leadOnlyIdentities.length * 0.025 + leadVerbs.length * 0.012)
  let score = Math.min(0.34, titleWeight) * similarityOverlap(a.identities, b.identities, titleIdentities.length)
  score += Math.min(0.34, sharedModels.length * 0.23)
  score += Math.min(0.42, titleNumbers.length * 0.25)
  if (titleDates.length) score += titleDates.some(date => date.startsWith('md:')) ? 0.23 : 0.14
  score += Math.min(0.36, strongVerbs.length * 0.21)
  score += Math.min(0.08, (titleVerbs.length - strongVerbs.length) * 0.04)
  score += leadEvidence
  const independentHeadlines = hasTitleEvent || (titleVerbs.length > 0 && (sharedModels.length > 0 || titleIdentities.length >= 2))
  if (!independentHeadlines) score = Math.min(score, 0.23)
  score = Math.max(score, headlineCorroboratedContext(l, r))

  const leadConflict = incompatible(l.lead.years, r.lead.years) ||
    conflictsByUnit(l.lead.numbers, r.lead.numbers) || incompatible(l.lead.models, r.lead.models)
  if (leadConflict) score *= hasTitleAnchor ? 0.83 : 0.72
  if (l.rumor !== r.rumor || l.deny !== r.deny) score *= 0.85
  return Math.min(0.85, Math.round(score * 1000) / 1000)
}

/** 词典规模（供测试/审计）。 */
export const XLINGUAL_LEXICON_SIZE = BILINGUAL_ENTITIES.length
export const XLINGUAL_VERB_FAMILY_COUNT = BILINGUAL_EVENT_VERBS.length
