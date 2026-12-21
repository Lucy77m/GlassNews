/**
 * R29 W2 shared pure core: bilingual keyword matchers & built-in keyword subtag rules.
 * Zero Node / Electron / DOM imports — shared by desktop renderer, mobile and backend.
 */

const SYNONYM_GROUPS = [
  ['湖人', 'lakers', 'los angeles lakers'], ['皇马', '皇家马德里', 'real madrid'],
  ['巴萨', '巴塞罗那', 'barcelona', 'fc barcelona'], ['欧冠', '欧洲冠军联赛', 'champions league', 'ucl'],
  ['英超', '英格兰超级联赛', 'premier league', 'epl'], ['中超', 'chinese super league', 'csl'],
  ['国足', '中国男足', 'china national football team'], ['乒乓球', '乒乓', 'table tennis'],
  ['羽毛球', 'badminton'], ['奥运会', '奥运', 'olympics', 'olympic games'],
  ['英伟达', '辉达', 'nvidia'], ['苹果', 'apple'], ['特斯拉', 'tesla'],
  ['华为', 'huawei'], ['鸿蒙', 'harmonyos'], ['人工智能', 'ai', 'artificial intelligence'],
  ['美联储', '联储', 'federal reserve', 'fed'], ['比特币', 'bitcoin', 'btc'],
  ['以太坊', 'ethereum', 'eth'], ['港股', 'hong kong stocks', 'hang seng', '恒生指数'],
  ['标普500', '标普', 's&p 500'], ['谷歌', 'google'], ['微软', 'microsoft'],
  ['开源', 'open source', 'open-source'], ['深度求索', 'deepseek'],
  ['大模型', '大型语言模型', 'llm', 'large language model'],
  ['一级方程式', 'formula 1', 'f1'], ['美国职业棒球', 'major league baseball', 'mlb'],
] as const

const synonyms = new Map<string, readonly string[]>()
for (const group of SYNONYM_GROUPS) for (const item of group) synonyms.set(item, group)

export function normalizeMatchText(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}

export function compileKeywordMatcher(values: readonly string[]): (text: string) => boolean {
  const expanded = new Set(values.flatMap((value) => {
    const word = normalizeMatchText(value)
    return word ? synonyms.get(word) ?? [word] : []
  }))
  const matchers = [...expanded].map((word) => {
    if (!/^[a-z0-9]{1,3}$/.test(word)) return (text: string) => text.includes(word)
    const boundary = new RegExp(`\\b${word}\\b`, 'i')
    return (text: string) => boundary.test(text)
  })
  return (text) => matchers.some((match) => match(text))
}

export type KeywordSubtagCategory = 'sports' | 'tech' | 'finance' | 'society'

/* i18n-exempt-start: Chinese keyword matching data, not UI copy */
export const KEYWORD_SUBTAG_RULES: Record<KeywordSubtagCategory, ReadonlyArray<{ id: string; words: string }>> = {
  sports: [
    { id: 'nba', words: 'nba|湖人|勇士|warriors|celtics|凯尔特人|lebron|詹姆斯|库里' },
    { id: 'ucl', words: '欧冠|欧洲联赛冠军杯|欧联杯|europa league|皇马|巴萨' },
    { id: 'top-leagues', words: '英超|西甲|德甲|意甲|法甲|la liga|bundesliga|serie a|ligue 1' },
    { id: 'cn-football', words: '国足|中超|中甲|中国女足|china women football' },
    { id: 'cba', words: 'cba|中国男篮|男篮联赛|chinese basketball association' },
    { id: 'olympics', words: '乒乓球|羽毛球|奥运会|残奥|paralympic|世乒赛|苏迪曼杯' },
    { id: 'racing-fight', words: '网球|tennis|atp|wta|温网|wimbledon|一级方程式|格斗|ufc|拳击|boxing|mma' },
    { id: 'us-leagues', words: 'nfl|mlb|美式橄榄球|超级碗|super bowl|world series|美国职业棒球' },
  ],
  tech: [
    { id: 'apple', words: '苹果|iphone|ipad|macbook|ios|macos|vision pro' },
    { id: 'huawei', words: '华为|鸿蒙|matebook|麒麟芯片' },
    { id: 'hardware', words: '手机|硬件|笔记本|智能手表|smartphone|android|pixel|laptop|wearable|lithium battery' },
    { id: 'auto', words: '汽车|智驾|自动驾驶|新能源车|特斯拉|electric vehicle|self-driving|ev|robotaxi|byd|比亚迪' },
    { id: 'chips', words: '芯片|半导体|英伟达|chip|semiconductor|tsmc|台积电|gpu|amd|intel' },
    { id: 'open-source', words: '开源|开发者|github|linux|编程|rust|python|javascript|developer|software engineering' },
    { id: 'big-tech', words: '阿里|字节|腾讯|京东|百度|美团|微软|谷歌|amazon|meta platforms|tiktok|alibaba|tencent' },
  ],
  finance: [
    { id: 'cn-stocks', words: 'a股|沪指|深成指|港股|科创板|csi 300|shanghai composite' },
    { id: 'us-stocks', words: '美股|华尔街|纳斯达克|道琼斯|标普500|wall street|nasdaq|dow jones|us stocks' },
    { id: 'macro', words: '央行|宏观|美联储|cpi|gdp|通胀|降息|加息|central bank|inflation|rate cut|rate hike' },
    { id: 'commodities', words: '黄金|白银|原油|大宗商品|gold|silver|crude oil|commodity|commodities|brent' },
    { id: 'earnings', words: '财报|业绩|并购|回购|上市|earnings|quarterly results|revenue|acquisition|merger|ipo' },
    { id: 'crypto', words: '加密货币|加密资产|比特币|以太坊|crypto|stablecoin|稳定币|blockchain' },
    { id: 'property', words: '楼市|房价|房地产|消费|零售|property market|housing market|real estate|retail sales|consumer spending' },
  ],
  society: [
    { id: 'world', words: '外交|停火|联合国|国际局势|大使|diplomacy|ceasefire|united nations|sanctions|nato|北约' },
    { id: 'policy', words: '政府|政务|新规|政策|预算案|government|legislation|public policy|election|选举' },
    { id: 'work', words: '就业|社保|退休|职场|工时|工资|失业|employment|pension|wage|labor market|layoffs' },
    { id: 'education-health', words: '教育|招生|高考|医疗|疫苗|医保|医院|education|university|healthcare|hospital|vaccine' },
    { id: 'law', words: '突发|地震|火灾|事故|警方|法院|判决|earthquake|wildfire|accident|police|court|verdict' },
    { id: 'privacy', words: '监管|隐私|个人信息|数据泄露|privacy|data breach|antitrust|反垄断|regulator' },
  ],
} as const
/* i18n-exempt-end */

const compiledRules: Record<KeywordSubtagCategory, Array<{ id: string; match: (text: string) => boolean }>> = {
  sports: KEYWORD_SUBTAG_RULES.sports.map((rule) => ({ id: rule.id, match: compileKeywordMatcher(rule.words.split('|')) })),
  tech: KEYWORD_SUBTAG_RULES.tech.map((rule) => ({ id: rule.id, match: compileKeywordMatcher(rule.words.split('|')) })),
  finance: KEYWORD_SUBTAG_RULES.finance.map((rule) => ({ id: rule.id, match: compileKeywordMatcher(rule.words.split('|')) })),
  society: KEYWORD_SUBTAG_RULES.society.map((rule) => ({ id: rule.id, match: compileKeywordMatcher(rule.words.split('|')) })),
}

/** Match one selected tag without materialising every keyword match. */
export function isMatchingKeywordSubtag(category: KeywordSubtagCategory, id: string, normalizedText: string): boolean {
  return compiledRules[category].some((rule) => rule.id === id && rule.match(normalizedText))
}

export function isKeywordSubtagCategory(category: string): category is KeywordSubtagCategory {
  return category === 'sports' || category === 'tech' || category === 'finance' || category === 'society'
}

/** 按关键词规则匹配分类子标签 id（输入应为 normalizeMatchText 后的文本）。 */
export function matchKeywordSubtags(category: KeywordSubtagCategory, normalizedText: string): string[] {
  return compiledRules[category].filter(({ match }) => match(normalizedText)).map(({ id }) => id)
}
