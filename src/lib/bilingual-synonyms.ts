const groups = [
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
for (const group of groups) for (const item of group) synonyms.set(item, group)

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
