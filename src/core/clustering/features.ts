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

/** 中文资讯站常见的「聚合栏目品牌」后缀（如「极客早知道」「科技速览」）。 */
const DIGEST_BRAND_PATTERN = /(?:早知道|速览|速递|简报|必读|要闻|盘点|汇总|一览|早点|夜读|周末版)/u

/** 检测是否为早报/汇总/多事件合集类条目（防止把无关单事件吸进合集黑洞）。 */
export function isDigestOrRoundup(title: string, excerpt = ''): boolean {
  const cleanTitle = title.trim()
  if (!cleanTitle) return false
  if (DIGEST_TITLE_PATTERNS.some((pattern) => pattern.test(cleanTitle))) return true
  // 多栏拼接标题：以「；」「｜」分隔的多条独立要闻（如「A发布；B曝光；C获奖｜极客早知道」）
  const segments = cleanTitle.split(/[；;｜|]/u).map((part) => part.trim()).filter((part) => part.length >= 4)
  if (segments.length >= 3) return true
  if (segments.length >= 2 && DIGEST_BRAND_PATTERN.test(cleanTitle)) return true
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

/**
 * 通用英语不规则动词/高频新闻词形归一表（不针对任何语料特化）：
 * 将过去式/过去分词与第三人称单数映射回原形，保证同事件报道共享词干。
 */
const IRREGULAR_ENGLISH_FORMS: Record<string, string> = {
  won: 'win', beaten: 'beat', became: 'become', began: 'begin', begun: 'begin', bent: 'bend',
  bit: 'bite', bitten: 'bite', bled: 'bleed', blew: 'blow', blown: 'blow', broke: 'break',
  broken: 'break', brought: 'bring', built: 'build', bought: 'buy', caught: 'catch',
  chose: 'choose', chosen: 'choose', came: 'come', dealt: 'deal',
  drew: 'draw', drawn: 'draw', drank: 'drink', drunk: 'drink', drove: 'drive', driven: 'drive',
  ate: 'eat', eaten: 'eat', fed: 'feed',
  fought: 'fight', fled: 'flee', flew: 'fly', flown: 'fly', froze: 'freeze',
  frozen: 'freeze', got: 'get', gotten: 'get', gave: 'give', given: 'give', went: 'go',
  gone: 'go', grew: 'grow', grown: 'grow', hung: 'hang', heard: 'hear', hid: 'hide',
  hidden: 'hide', held: 'hold', kept: 'keep', knew: 'know', known: 'know',
  lent: 'lend', lost: 'lose',
  made: 'make', meant: 'mean', met: 'meet', paid: 'pay', quit: 'quit',
  rode: 'ride', ridden: 'ride', rang: 'ring', rung: 'ring', risen: 'rise',
  ran: 'run', said: 'say', seen: 'see', sought: 'seek',
  sold: 'sell', sent: 'send', shook: 'shake', shaken: 'shake', shone: 'shine', shot: 'shoot',
  shown: 'show', shut: 'shut', sang: 'sing', sung: 'sing', sank: 'sink', sunk: 'sink',
  sat: 'sit', slept: 'sleep', slid: 'slide', spoke: 'speak', spoken: 'speak', spent: 'spend',
  spun: 'spin', split: 'split', sprang: 'spring', stood: 'stand', stole: 'steal',
  stolen: 'steal', stuck: 'stick', struck: 'strike', swept: 'sweep', swam: 'swim', swum: 'swim',
  swung: 'swing', took: 'take', taken: 'take', taught: 'teach', tore: 'tear', torn: 'tear',
  told: 'tell', thought: 'think', threw: 'throw', thrown: 'throw', understood: 'understand',
  woke: 'wake', woken: 'wake', wore: 'wear', worn: 'wear', wove: 'weave', woven: 'weave',
  wept: 'weep', wrote: 'write', written: 'write',
}

/** 通用英文词形、英美拼写与高频缩写确定性归一。 */
export function normalizeEnglishToken(raw: string): string {
  let token = raw.toLowerCase().replace(/^['’]+|['’]+$/g, '')
  if (!token || token.length < 2) return token
  if (token.endsWith("'s") || token.endsWith('’s')) token = token.slice(0, -2)
  if (EN_ABBREV_CANONICAL[token]) return EN_ABBREV_CANONICAL[token]
  if (IRREGULAR_ENGLISH_FORMS[token]) return IRREGULAR_ENGLISH_FORMS[token]
  if (/\d/.test(token) || token.includes('/') || token.includes('.')) return token

  // 派生词缀归一：-ize/-ization 共享词干（finalizes/finalization/final → final），
  // 放在英美拼写归一之前，避免 optimise → optimize 被二次截断。
  if (token.length >= 9 && (token.endsWith('izations') || token.endsWith('isations'))) token = token.slice(0, -8)
  else if (token.length >= 8 && (token.endsWith('ization') || token.endsWith('isation'))) token = token.slice(0, -7)
  else if (token.length >= 7 && (token.endsWith('izes') || token.endsWith('ized'))) token = token.slice(0, -4)
  else if (token.length >= 7 && token.endsWith('izing')) token = token.slice(0, -5)
  else if (token.length >= 7 && token.endsWith('ize')) token = token.slice(0, -3)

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
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
  // 标题体（Title Case）中频繁首字母大写的通用动词/形容词，不应被当作专名
  'bring', 'brings', 'attempt', 'attempts', 'play', 'plays', 'win', 'wins', 'won', 'score', 'scores',
  'hold', 'held', 'punish', 'punishes', 'cost', 'costs', 'extend', 'extends', 'defeat', 'defeats',
  'beat', 'beats', 'die', 'dies', 'died', 'dead', 'tell', 'tells', 'reveal', 'reveals', 'show', 'shows',
  'get', 'gets', 'make', 'makes', 'take', 'takes', 'give', 'gives', 'set', 'sets', 'call', 'calls',
  'ask', 'asks', 'urge', 'urges', 'warn', 'warns', 'face', 'faces', 'join', 'joins', 'leave', 'leaves',
  'return', 'returns', 'open', 'opens', 'close', 'closes', 'cut', 'cuts', 'raise', 'raises', 'buy', 'buys',
  'sell', 'sells', 'plan', 'plans', 'seek', 'seeks', 'hit', 'hits', 'lead', 'leads', 'rise', 'rises',
  'fall', 'falls', 'drop', 'drops', 'gain', 'gains', 'launch', 'launches', 'unveil', 'unveils',
])

/**
 * 从原始标题（保留大小写与引号）提取显著专名、引号作品/项目名和稀有核心词，
 * 用于标题级专用相似度计算，不受长导语噪声稀释。
 * 连续多词专名合并为单个 `np:` 单元（不再拆成多个 `p:` 重复计数）。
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
  let phraseBuf: Array<{ norm: string; eligible: boolean }> = []
  const flushPhrase = () => {
    if (phraseBuf.length >= 2 && phraseBuf.length <= 3) {
      salient.add(`np:${phraseBuf.map((item) => item.norm).join(' ')}`)
    } else {
      // 超过 3 个连续首字母大写词通常不是单一机构名（标题体里夹带普通名词），拆回单token
      for (const item of phraseBuf) {
        if (item.eligible) salient.add(`p:${item.norm}`)
      }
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
      const eligible = i > 0 || /^[A-Z]{2,}$/.test(clean) || /[A-Z].*[A-Z]/.test(clean)
      phraseBuf.push({ norm, eligible })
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

function salientTokenWeight(token: string): number {
  if (token.startsWith('np:')) return 2
  return 1
}

export function computeSalientOverlap(left: Set<string>, right: Set<string>): {
  shared: number
  jaccard: number
  overlapCoeff: number
} {
  if (left.size === 0 || right.size === 0) return { shared: 0, jaccard: 0, overlapCoeff: 0 }
  let shared = 0
  let leftWeight = 0
  let rightWeight = 0
  for (const token of left) leftWeight += salientTokenWeight(token)
  for (const token of right) rightWeight += salientTokenWeight(token)
  for (const token of left) {
    if (right.has(token)) shared += salientTokenWeight(token)
  }
  if (shared === 0) return { shared: 0, jaccard: 0, overlapCoeff: 0 }
  const union = leftWeight + rightWeight - shared
  const minSize = Math.min(leftWeight, rightWeight)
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

/**
 * 静态新闻词频先验（IR 稀有度先验，不依赖候选池动态统计）：
 * 高频新闻套话降权，含数字/版本/长专名等稀有词升权。
 */
const COMMON_NEWS_TERMS = new Set([
  'year', 'years', 'week', 'weeks', 'month', 'months', 'day', 'days', 'time', 'times',
  'today', 'yesterday', 'tomorrow', 'recent', 'recently', 'latest', 'earlier', 'later',
  'first', 'second', 'third', 'last', 'next', 'past', 'future', 'many', 'some', 'more', 'most',
  'other', 'others', 'several', 'various', 'including', 'according', 'reportedly', 'expected',
  'likely', 'possible', 'still', 'even', 'back', 'way', 'ways', 'part', 'parts', 'number', 'numbers',
  'group', 'groups', 'member', 'members', 'leader', 'leaders', 'people', 'person', 'official', 'officials',
  'company', 'companies', 'country', 'countries', 'city', 'cities', 'state', 'states', 'government',
  'million', 'billion', 'percent', 'deal', 'deals', 'plan', 'plans', 'report', 'reports', 'news',
  'said', 'says', 'told', 'made', 'make', 'makes', 'take', 'takes', 'took', 'give', 'gives', 'gave',
  'come', 'comes', 'came', 'going', 'went', 'know', 'think', 'want', 'need', 'needs', 'use', 'uses',
  'used', 'work', 'works', 'help', 'helps', 'start', 'starts', 'started', 'end', 'ends', 'ended',
  'show', 'shows', 'showed', 'called', 'named', 'set', 'sets', 'put', 'puts', 'keep', 'keeps',
])

export function staticNewsTermWeight(token: string): number {
  if (!token) return 1
  if (token.startsWith('ent:') || token.startsWith('act:')) return 1.25
  if (/^\d/.test(token) || /\d/.test(token)) return 1.15
  if (COMMON_NEWS_TERMS.has(token)) return 0.55
  if (token.length >= 10) return 1.12
  if (token.length <= 3) return 0.9
  return 1
}

type ActionFamilyRule = { id: string; pattern: RegExp }

/**
 * 通用中英文事件动作谓词家族（动作谓词规范化）：
 * 把同一语义动作的不同表述（finalizes / final rules / issue final rules）归入同一家族。
 */
const EVENT_ACTION_FAMILIES: ActionFamilyRule[] = [
  { id: 'finalize-rule', pattern: /\b(?:finali[sz](?:e|es|ed|ing|ation)|final\s+rules?|issue[sd]?\s+(?:the\s+)?final\s+rules?|rules?\s+(?:finali[sz]ed|issued|approved|moderni[sz]ed))\b|(?:最终规则|定稿规则|正式规则|敲定规则|规则落地)/i },
  { id: 'approve', pattern: /\b(?:approv(?:e|es|ed|al)|greenlights?|greenlit|clears?|cleared)\b|(?:批准|获批|核准|放行)/i },
  { id: 'reject', pattern: /\b(?:reject(?:s|ed|ion)?|den(?:y|ies|ied)|blocks?|blocked|veto(?:es|ed)?|turns?\s+down)\b|(?:否决|驳回|拒绝|叫停)/i },
  { id: 'acquire', pattern: /\b(?:acquir(?:e|es|ed|ing)|acquisitions?|merg(?:e|es|ed|er)|buyouts?|takeovers?)\b|(?:收购|并购|合并|买断)/i },
  { id: 'launch', pattern: /\b(?:launch(?:es|ed|ing)?|unveil(?:s|ed)?|introduc(?:e|es|ed|ing)|debut(?:s|ed)?|rolls?\s+out)\b|(?:发布|推出|上线|首发|亮相)/i },
  { id: 'release', pattern: /\b(?:releas(?:e|es|ed|ing)|ships?\s+(?:a|the|new))\b|(?:发售|上市|开售)/i },
  { id: 'defeat', pattern: /\b(?:defeat(?:s|ed)?|beat(?:s|en)?|loss\s+to|lose\s+to|lost\s+to|beaten\s+by|held\s+by|draw(?:s|n)?|punish(?:es|ed)?)\b|(?:击败|战胜|负于|不敌|战平|逼平)/i },
  { id: 'die', pattern: /\b(?:dies?|died|death|dead|passes?\s+away|passed\s+away|obituary)\b|(?:去世|逝世|离世|身亡|讣告)/i },
  { id: 'win-award', pattern: /\b(?:wins?|won|crowned|named|awarded|honou?red|scoops?|takes?\s+home)\b|(?:获得|荣获|当选|夺得|加冕|获奖)/i },
  { id: 'sue', pattern: /\b(?:sue[sd]?|suing|lawsuit|legal\s+action)\b|(?:起诉|诉讼|控告)/i },
  { id: 'resign', pattern: /\b(?:resign(?:s|ed|ation)?|steps?\s+down|stepped\s+down|quits?|leaves?\s+role)\b|(?:辞职|卸任|下台|离任)/i },
  { id: 'appoint', pattern: /\b(?:appoint(?:s|ed|ment)?|names?\s+(?:as|to)|hires?|hired)\b|(?:任命|提名|聘请)/i },
  { id: 'transfer', pattern: /\b(?:transfers?|transferring|signing|joins?|joined)\b|(?:转会|加盟|签约)/i },
  { id: 'rescue', pattern: /\b(?:rescu(?:e|es|ed|ing|ers?)|search\s+and\s+rescue|survivors?)\b|(?:救援|搜救|幸存者)/i },
  { id: 'quake', pattern: /\b(?:earthquakes?|quakes?|tremors?|magnitude)\b|(?:地震|震级|余震)/i },
  { id: 'ban', pattern: /\b(?:bans?|banned|banning|prohibit(?:s|ed)?|restrict(?:s|ed|ion)?)\b|(?:禁令|禁止|封禁|限制)/i },
  { id: 'investigate', pattern: /\b(?:probe[sd]?|investigat(?:e|es|ed|ion|ing)|inquiry|inquiries)\b|(?:调查|审查|问询)/i },
  { id: 'recall', pattern: /\b(?:recall(?:s|ed|ing)?)\b|(?:召回)/i },
  { id: 'layoff', pattern: /\b(?:layoffs?|lays?\s+off|job\s+cuts?|cuts?\s+jobs?|redundanc(?:y|ies))\b|(?:裁员|岗位削减)/i },
  { id: 'delay', pattern: /\b(?:delay(?:s|ed|ing)?|postpon(?:e|es|ed|ing)|pushes?\s+back|pushed\s+back)\b|(?:推迟|延期|延后)/i },
  { id: 'partner', pattern: /\b(?:partners?\s+with|partnership|teams?\s+up|tie-?up)\b|(?:合作|联手|达成合作)/i },
]

/** 仅语义较具体的动作家族参与语义佐证；launch/defeat/win-award 等宽口径动词只做弱特征。 */
export const CORROBORATING_ACTION_FAMILIES = new Set([
  'finalize-rule', 'reject', 'acquire', 'die', 'sue', 'resign', 'appoint', 'transfer',
  'rescue', 'quake', 'ban', 'investigate', 'recall', 'layoff', 'delay', 'partner',
])

export function extractEventActionFamilies(text: string): Set<string> {
  const families = new Set<string>()
  if (!text) return families
  for (const rule of EVENT_ACTION_FAMILIES) {
    if (rule.pattern.test(text)) families.add(rule.id)
  }
  return families
}

const WOMENS_SPORT_PATTERN = /women['’]s\s+(?:super league|football|soccer|team|national team|singles|doubles|title|game|match)|\bwsl\b|女足|女子足球|女子单打|女子双打|女单|女双/i
const MENS_SPORT_PATTERN = /\bpremier league\b|\bchampions league\b|\bla liga\b|\bserie a\b|\bbundesliga\b|\bligue 1\b|men['’]s\s+(?:football|soccer|team|national team|singles|doubles|title|game|match)|男足|男子足球|男子单打|男子双打|男单|男双/i

export function detectSportGender(text: string): { womens: boolean; mens: boolean } {
  return { womens: WOMENS_SPORT_PATTERN.test(text), mens: MENS_SPORT_PATTERN.test(text) }
}

/** 女子赛事与男子赛事报道不可互并为同一事件（如女足英超 vs 男足英超）。 */
export function hasGenderCompetitionMismatch(
  left: { womensSport: boolean; mensSport: boolean },
  right: { womensSport: boolean; mensSport: boolean },
): boolean {
  if (left.womensSport === right.womensSport) return false
  // 仅一侧明确指向女子赛事时，另一侧要么明确是男子赛事、要么完全未提女子赛事，均视为不同赛事语境。
  return true
}

/**
 * 时间跨度衰减（通用 IR 原则）：两篇报道在聚类窗口内相距越远，可信度越低。
 * 仅用于运行时增量匹配，不改变冻结验证集的相似度标定。
 */
export function timeSpanDecayFactor(distanceMs: number, windowMs: number, maxPenalty = 0.15): number {
  if (!Number.isFinite(distanceMs) || distanceMs <= 0) return 1
  if (!Number.isFinite(windowMs) || windowMs <= 0) return 1
  const ratio = Math.min(1, Math.max(0, distanceMs / windowMs))
  return 1 - Math.max(0, Math.min(1, maxPenalty)) * ratio
}

export interface GeneralizationPenaltyInput {
  entities: number
  notable: number
  strongFacets: number
  models: number
  dates: number
  actions: number
  salientShared: number
  lexical: number
}

/**
 * Stratum 2 低重叠泛化实体惩罚：仅命中泛实体、且无型号/日期/动作/强 facet、
 * 显著专名重叠不足且字面重合低时，按比例降权，抑制“只因提到同一泛实体就误并”。
 */
export function generalizationPenaltyFactor(input: GeneralizationPenaltyInput): number {
  if (
    input.entities >= 1 &&
    input.notable === 0 &&
    input.strongFacets === 0 &&
    input.models === 0 &&
    input.dates === 0 &&
    input.actions === 0 &&
    input.salientShared < 2 &&
    input.lexical < 0.4
  ) {
    return 0.6
  }
  return 1
}
