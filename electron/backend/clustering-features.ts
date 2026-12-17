/**
 * R18 通用同题聚合特征提取（Zero-AI 确定性语言学/IR 增强）。
 * 严禁硬编码冻结验证集专名或针对样本特化规则。
 */

const DIGEST_TITLE_PATTERNS: RegExp[] = [
  /\b(?:morning|evening|daily|weekly|weekend|midday|afternoon)\s+(?:news\s+)?(?:brief|briefing|digest|roundup|wrap|wrap-up|update|reads|newsletter|bulletin)\b/i,
  /\b(?:news\s+)?(?:roundup|digest|briefing|recap|highlights|top\s+stories|what\s+to\s+know|things\s+to\s+know)\b/i,
  /\b(?:\d+\s+things\s+to\s+know|this\s+week\s+in|week\s+in\s+review|daily\s+brief)\b/i,
  /(?:早报|晚报|日报|周报|午报|晨报|夜报|新闻汇总|热点汇总|一周精选|每日精选|今日要闻|早间必读|晚间必读|热点盘点|一周盘点|全天回顾|限免\s*\d+\s*款|今日限免)/u,
  /\.\s+And,\s+/i,
]

/** 检测是否为早报/汇总/多事件合集类条目（防止把无关单事件吸进合集黑洞）。 */
export function isDigestOrRoundup(title: string, excerpt = ''): boolean {
  const cleanTitle = title.trim()
  if (!cleanTitle) return false
  if (DIGEST_TITLE_PATTERNS.some((pattern) => pattern.test(cleanTitle))) return true
  // 多句拼接标题（如 "A happens. B happens. And, C happens"）
  const sentenceBreaks = cleanTitle.split(/[.。；;]\s+(?=[A-Z\u4e00-\u9fff])/).filter((s) => s.trim().length > 10)
  if (sentenceBreaks.length >= 3) return true
  // 导语含明显编号多条汇总（1. ... 2. ... 3. ...）
  if (excerpt && /(?:^|\s)[1①][、.)]\s*.{6,}[2②][、.)]\s*.{6,}[3③][、.)]/u.test(excerpt)) return true
  return false
}

const EN_ABBREV_CANONICAL: Record<string, string> = {
  pow: 'prisoner',
  pows: 'prisoner',
  prisoners: 'prisoner',
  uk: 'british',
  britain: 'british',
  u_k: 'british',
  us: 'american',
  usa: 'american',
  eu: 'european',
  un: 'united_nations',
  merger: 'merge',
  mergers: 'merge',
  merging: 'merge',
  merged: 'merge',
  acquired: 'acquire',
  acquiring: 'acquire',
  acquisition: 'acquire',
  acquisitions: 'acquire',
  ceo: 'chief_executive',
  cfo: 'chief_financial',
  cto: 'chief_technology',
  ev: 'electric_vehicle',
  evs: 'electric_vehicle',
  ai: 'artificial_intelligence',
  ipo: 'public_offering',
  fed: 'federal_reserve',
  boj: 'bank_of_japan',
  ecb: 'european_central_bank',
  boe: 'bank_of_england',
  gdp: 'gross_domestic_product',
  cpi: 'inflation',
}

/** 通用英文词形、英美拼写与高频缩写确定性归一。 */
export function normalizeEnglishToken(raw: string): string {
  let token = raw.toLowerCase().replace(/^['’]+|['’]+$/g, '')
  if (!token || token.length < 2) return token
  if (token.endsWith("'s") || token.endsWith('’s')) token = token.slice(0, -2)
  if (EN_ABBREV_CANONICAL[token]) return EN_ABBREV_CANONICAL[token]
  if (/\d/.test(token) || token.includes('/') || token.includes('.')) return token

  // 英美拼写归一
  if (token.length >= 6 && token.endsWith('ised')) token = `${token.slice(0, -4)}ized`
  else if (token.length >= 6 && token.endsWith('ising')) token = `${token.slice(0, -5)}izing`
  else if (token.length >= 5 && token.endsWith('ise')) token = `${token.slice(0, -3)}ize`
  else if (token.length >= 6 && token.endsWith('isation')) token = `${token.slice(0, -7)}ization`
  else if (token.length >= 5 && token.endsWith('our') && !['four', 'hour', 'pour', 'sour', 'tour', 'your'].includes(token)) {
    token = `${token.slice(0, -3)}or`
  }

  // 轻量词形归一（仅对较长实词，避免破坏短词/专名）
  if (token.length >= 6 && token.endsWith('ies')) return `${token.slice(0, -3)}y`
  if (token.length >= 7 && token.endsWith('ing')) return token.slice(0, -3)
  if (token.length >= 6 && token.endsWith('ed') && !token.endsWith('eed')) return token.slice(0, -2)
  if (token.length >= 5 && token.endsWith('es') && /(?:ch|sh|ss|x|z)es$/.test(token)) return token.slice(0, -2)
  if (token.length >= 5 && token.endsWith('s') && !token.endsWith('ss') && !token.endsWith('us') && !token.endsWith('is')) {
    return token.slice(0, -1)
  }
  return EN_ABBREV_CANONICAL[token] ?? token
}

const CAP_STOP_WORDS = new Set([
  'the', 'a', 'an', 'in', 'on', 'at', 'to', 'for', 'of', 'by', 'with', 'from', 'after', 'before',
  'as', 'and', 'or', 'but', 'is', 'are', 'was', 'were', 'be', 'will', 'may', 'can', 'how', 'why',
  'what', 'when', 'where', 'who', 'new', 'top', 'best', 'live', 'watch', 'update', 'breaking',
  'exclusive', 'report', 'reports', 'says', 'said', 'over', 'under', 'into', 'amid', 'first',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
])

/**
 * 从原始标题（保留大小写与引号）提取显著专名、引号作品/项目名和稀有核心词，
 * 用于标题级专用相似度计算，不受长导语噪声稀释。
 */
export function extractHeadlineSalientTokens(rawTitle: string): Set<string> {
  const salient = new Set<string>()
  const trimmed = rawTitle.trim()
  if (!trimmed) return salient

  // 1. 引号/书名号内的作品、项目或机构专名
  const quotedPatterns = [
    /《([^》]{2,32})》/g,
    /「([^」]{2,32})」/g,
    /“([^”]{2,32})”/g,
    /"([^"]{2,36})"/g,
  ]
  for (const pattern of quotedPatterns) {
    for (const match of trimmed.matchAll(pattern)) {
      const inner = match[1]?.trim().toLowerCase()
      if (inner && inner.length >= 2) salient.add(`q:${inner}`)
    }
  }

  // 2. 英文非句首首字母大写专名及连续专名短语（如 "OpenAI", "Federal Reserve", "Taylor Swift"）
  const words = trimmed.split(/\s+/)
  let phraseBuf: string[] = []
  const flushPhrase = () => {
    if (phraseBuf.length >= 2) {
      salient.add(`np:${phraseBuf.join(' ')}`)
    }
    phraseBuf = []
  }
  for (let i = 0; i < words.length; i += 1) {
    const clean = words[i].replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9'-]+$/g, '')
    if (!clean) {
      flushPhrase()
      continue
    }
    const lower = clean.toLowerCase()
    const isProper = /^[A-Z][a-zA-Z0-9'-]{1,}$/.test(clean) || /^[A-Z]{2,6}$/.test(clean)
    if (isProper && !CAP_STOP_WORDS.has(lower)) {
      const norm = normalizeEnglishToken(clean)
      if (i > 0 || /^[A-Z]{2,}$/.test(clean) || /[A-Z].*[A-Z]/.test(clean)) {
        salient.add(`p:${norm}`)
      }
      phraseBuf.push(norm)
    } else {
      flushPhrase()
    }
  }
  flushPhrase()

  // 3. 中文 3-6 字连续专名片段（去除常见虚词后）
  const cjkRuns = trimmed.match(/[\u4e00-\u9fff]{2,}/g) ?? []
  for (const run of cjkRuns) {
    if (run.length >= 2 && run.length <= 6) {
      salient.add(`zh:${run}`)
    }
  }

  return salient
}

export function computeSalientOverlap(left: Set<string>, right: Set<string>): {
  shared: number
  jaccard: number
  overlapCoeff: number
} {
  if (left.size === 0 || right.size === 0) return { shared: 0, jaccard: 0, overlapCoeff: 0 }
  let shared = 0
  for (const token of left) {
    if (right.has(token)) shared += 1
  }
  if (shared === 0) return { shared: 0, jaccard: 0, overlapCoeff: 0 }
  const union = left.size + right.size - shared
  const minSize = Math.min(left.size, right.size)
  return {
    shared,
    jaccard: shared / union,
    overlapCoeff: shared / minSize,
  }
}

type FrameRule = { id: string; pattern: RegExp }
const EVENT_FRAMES: FrameRule[] = [
  { id: 'stock-rating', pattern: /\b(?:stock\s+price|share\s+price|price\s+target|analyst\s+rating|buy\s+rating|sell\s+rating|valuation|market\s+cap|earnings\s+call|dividend)\b|股价|目标价|评级|市值|估值|涨停|跌停/i },
  { id: 'scandal-diplomacy', pattern: /\b(?:scandal|misconduct|diplomatic|phone\s+call|spoke\s+with|summit|ambassador|sanction)\b|丑闻|外交通话|通电话|会晤|大使/i },
  { id: 'prisoner-swap', pattern: /\b(?:prisoner\s+swap|prisoner\s+exchange|pow\s+exchange|hostage\s+release|hostage\s+deal)\b|战俘交换|换俘|人质释放/i },
  { id: 'resignation-talks', pattern: /\b(?:resigns?|resignation|steps?\s+down|ceasefire\s+talks|peace\s+talks)\b|辞职|下台|停火谈判|和平谈判/i },
  { id: 'game-review', pattern: /\b(?:review|retrospective|impressions|hands-on|walkthrough|guide|tier\s+list)\b|评测|回顾|上手体验|攻略/i },
  { id: 'sale-promo', pattern: /\b(?:discount|on\s+sale|deals?|% off|free\s+to\s+keep|giveaway|bundle|promo)\b|打折|促销|限免|特惠|史低|优惠/i },
  { id: 'esports-match', pattern: /\b(?:esports|tournament|grand\s+finals|playoffs|worlds|major|match\s+result|defeats|beats)\b|电竞|锦标赛|总决赛|战队|击败/i },
  { id: 'corp-ma', pattern: /\b(?:acquires?|acquisition|merger|buyout|takeover|sec\s+filing)\b|并购|收购|合并案/i },
]

const MUTUALLY_EXCLUSIVE_FRAME_PAIRS: Array<[string, string]> = [
  ['stock-rating', 'scandal-diplomacy'],
  ['prisoner-swap', 'resignation-talks'],
  ['game-review', 'sale-promo'],
  ['esports-match', 'corp-ma'],
]

function detectFrames(text: string): Set<string> {
  const frames = new Set<string>()
  for (const rule of EVENT_FRAMES) {
    if (rule.pattern.test(text)) frames.add(rule.id)
  }
  return frames
}

/** 识别同实体下明确互斥的事件动作框架，防止共享大厂/国家名导致误合并。 */
export function hasContradictoryEventFrame(leftHeadline: string, rightHeadline: string): boolean {
  const left = detectFrames(leftHeadline)
  const right = detectFrames(rightHeadline)
  if (left.size === 0 || right.size === 0) return false
  for (const frame of left) {
    if (right.has(frame)) return false
  }
  return MUTUALLY_EXCLUSIVE_FRAME_PAIRS.some(
    ([a, b]) => (left.has(a) && right.has(b)) || (left.has(b) && right.has(a)),
  )
}
