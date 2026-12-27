/**
 * Pure TS shared core: R29 real entity extraction for entity archives.
 * Zero Node / Electron / DOM dependencies. Shared by desktop views and tests.
 */

export const MAX_ENTITY_LENGTH = 24

interface DictionaryEntry {
  canonical: string
  aliases: string[]
}

const ENTITY_DICTIONARY: DictionaryEntry[] = [
  { canonical: 'OpenAI', aliases: ['openai', 'chatgpt'] },
  { canonical: 'Anthropic', aliases: ['anthropic'] },
  { canonical: 'Claude', aliases: ['claude'] },
  { canonical: 'Google DeepMind', aliases: ['google deepmind', 'deepmind', '深度思维'] },
  { canonical: 'Gemini', aliases: ['gemini'] },
  { canonical: 'xAI', aliases: ['xai', 'x.ai'] },
  { canonical: 'Grok', aliases: ['grok'] },
  { canonical: 'DeepSeek', aliases: ['deepseek', '深度求索'] },
  { canonical: 'Kimi', aliases: ['kimi', 'moonshot'] },
  { canonical: '月之暗面', aliases: ['月之暗面'] },
  { canonical: '通义千问', aliases: ['通义千问', '千问'] },
  { canonical: 'Qwen', aliases: ['qwen'] },
  { canonical: '智谱', aliases: ['智谱', 'zhipu'] },
  { canonical: 'GLM', aliases: ['glm', 'chatglm'] },
  { canonical: '豆包', aliases: ['豆包', 'doubao'] },
  { canonical: '文心一言', aliases: ['文心一言', '文心大模型'] },
  { canonical: '腾讯混元', aliases: ['腾讯混元', '混元'] },
  { canonical: 'MiniMax', aliases: ['minimax'] },
  { canonical: '零一万物', aliases: ['零一万物'] },
  { canonical: '百川智能', aliases: ['百川智能'] },
  { canonical: '阶跃星辰', aliases: ['阶跃星辰'] },
  { canonical: '英伟达', aliases: ['英伟达', 'nvidia'] },
  { canonical: 'AMD', aliases: ['amd', '超威'] },
  { canonical: '台积电', aliases: ['台积电', 'tsmc'] },
  { canonical: '华为', aliases: ['华为', 'huawei'] },
  { canonical: '昇腾', aliases: ['昇腾'] },
  { canonical: '寒武纪', aliases: ['寒武纪'] },
  { canonical: 'Hugging Face', aliases: ['hugging face', 'huggingface'] },
  { canonical: 'Midjourney', aliases: ['midjourney'] },
  { canonical: 'Cursor', aliases: ['cursor'] },
  { canonical: 'Perplexity', aliases: ['perplexity'] },
  { canonical: 'Llama', aliases: ['llama'] },
  { canonical: 'Mistral', aliases: ['mistral'] },
  { canonical: 'Sora', aliases: ['sora'] },
  { canonical: '可灵', aliases: ['可灵'] },
  { canonical: '即梦', aliases: ['即梦'] },
  { canonical: 'Ollama', aliases: ['ollama'] },
  { canonical: '苹果', aliases: ['苹果', 'apple'] },
  { canonical: '微软', aliases: ['微软', 'microsoft'] },
  { canonical: '谷歌', aliases: ['谷歌', 'google'] },
  { canonical: '三星', aliases: ['三星', 'samsung'] },
  { canonical: '小米', aliases: ['小米', 'xiaomi'] },
  { canonical: '字节跳动', aliases: ['字节跳动', 'bytedance'] },
  { canonical: '腾讯', aliases: ['腾讯', 'tencent'] },
  { canonical: '阿里巴巴', aliases: ['阿里巴巴', '阿里', 'alibaba'] },
  { canonical: '百度', aliases: ['百度', 'baidu'] },
  { canonical: '特斯拉', aliases: ['特斯拉', 'tesla'] },
  { canonical: 'SpaceX', aliases: ['spacex'] },
  { canonical: '华为鸿蒙', aliases: ['鸿蒙', 'harmonyos'] },
  { canonical: '比亚迪', aliases: ['比亚迪', 'byd'] },
  { canonical: '宁德时代', aliases: ['宁德时代', 'catl'] },
  { canonical: '索尼', aliases: ['索尼', 'sony'] },
  { canonical: '任天堂', aliases: ['任天堂', 'nintendo'] },
  { canonical: '英特尔', aliases: ['英特尔', 'intel'] },
  { canonical: '高通', aliases: ['高通', 'qualcomm'] },
  { canonical: 'GitHub', aliases: ['github'] },
  { canonical: 'Linux', aliases: ['linux'] },
  { canonical: '马斯克', aliases: ['马斯克', 'musk', 'elon musk'] },
  { canonical: '奥特曼', aliases: ['奥特曼', '奥尔特曼', 'sam altman', 'altman'] },
  { canonical: '黄仁勋', aliases: ['黄仁勋', 'jensen huang'] },
  { canonical: '梁文锋', aliases: ['梁文锋'] },
  { canonical: '杨植麟', aliases: ['杨植麟'] },
  { canonical: '李飞飞', aliases: ['李飞飞', 'fei-fei li'] },
  { canonical: '辛顿', aliases: ['辛顿', 'hinton'] },
  { canonical: '杨立昆', aliases: ['杨立昆', 'lecun'] },
  { canonical: '特朗普', aliases: ['特朗普', '川普', 'trump'] },
  { canonical: '美联储', aliases: ['美联储', 'federal reserve'] },
  { canonical: '央行', aliases: ['央行', '中国人民银行'] },
  { canonical: '欧盟', aliases: ['欧盟'] },
  { canonical: '比特币', aliases: ['比特币', 'bitcoin'] },
  { canonical: '纳斯达克', aliases: ['纳斯达克', 'nasdaq'] },
  { canonical: '伊朗', aliases: ['伊朗', 'iran'] },
  { canonical: '俄罗斯', aliases: ['俄罗斯', 'russia'] },
  { canonical: '乌克兰', aliases: ['乌克兰', 'ukraine'] },
  { canonical: '以色列', aliases: ['以色列', 'israel'] },
  { canonical: '日本', aliases: ['日本', 'japan'] },
  { canonical: '韩国', aliases: ['韩国', 'south korea'] },
  { canonical: '印度', aliases: ['印度', 'india'] },
  { canonical: '美国', aliases: ['美国', 'united states'] },
  { canonical: '中国', aliases: ['中国', 'china'] },
  { canonical: 'NBA', aliases: ['nba'] },
  { canonical: '国足', aliases: ['国足'] },
  { canonical: '英超', aliases: ['英超'] },
  { canonical: '欧冠', aliases: ['欧冠'] },
  { canonical: '世界杯', aliases: ['世界杯'] },
  { canonical: '奥斯卡', aliases: ['奥斯卡', 'oscar'] },
  { canonical: '格莱美', aliases: ['格莱美', 'grammy'] },
  { canonical: '迪士尼', aliases: ['迪士尼', 'disney'] },
  { canonical: '奈飞', aliases: ['奈飞', '网飞', 'netflix'] },
]

const AI_TAG_ENTITY_MAP: Record<string, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google DeepMind',
  xai: 'xAI',
  deepseek: 'DeepSeek',
  kimi: 'Kimi',
}

const VERSIONED_ENTITY_PATTERN =
  /\b(?:GPT|Claude|Gemini|Gemma|Grok|Llama|Qwen|DeepSeek|Kimi|GLM|Mistral|Sora|Blackwell|H[12]00|B200|GB200|iPhone|iPad|macOS|Windows|Android|HarmonyOS|Switch|RTX|RX)\s*[-_ ]?[vV]?\d+(?:\.\d+)*(?:\s*(?:Pro|Max|Ultra|Mini|Flash|Turbo|Air|Plus|Large|Lightning))?\b|\bKimi\s+K\d+\b/gi

const VERSION_PREFIX_DISPLAY: Record<string, string> = {
  gpt: 'GPT',
  claude: 'Claude',
  gemini: 'Gemini',
  gemma: 'Gemma',
  grok: 'Grok',
  llama: 'Llama',
  qwen: 'Qwen',
  deepseek: 'DeepSeek',
  kimi: 'Kimi',
  glm: 'GLM',
  mistral: 'Mistral',
  sora: 'Sora',
  blackwell: 'Blackwell',
  iphone: 'iPhone',
  ipad: 'iPad',
  macos: 'macOS',
  windows: 'Windows',
  android: 'Android',
  harmonyos: 'HarmonyOS',
  switch: 'Switch',
  rtx: 'RTX',
  rx: 'RX',
}

const PROPER_NOUN_PATTERN = /\b[A-Z][A-Za-z0-9]+(?:\s+[A-Z][A-Za-z0-9]+){0,2}\b/g
const PROPER_NOUN_STOP_WORDS = new Set([
  'The', 'This', 'That', 'These', 'Those', 'New', 'First', 'Last', 'Next', 'Breaking', 'Update',
  'Exclusive', 'Video', 'Watch', 'Live', 'Report', 'Reports', 'Analysis', 'Opinion', 'Review',
  'Why', 'How', 'What', 'When', 'Where', 'Who', 'AI', 'US', 'UK', 'EU', 'UN', 'CEO', 'CTO', 'IPO',
  'GPT', 'Claude', 'Gemini', 'Grok', 'Llama', 'Qwen', 'DeepSeek', 'Kimi', 'GLM', 'Mistral', 'Sora',
])

export interface EntityExtractionInput {
  headline: string
  summary?: string
  aiTags?: readonly string[]
  tags?: readonly string[]
}

interface EntityMatch {
  name: string
  rank: number
  index: number
  /** Literal text for actions that match title substrings rather than canonical entities. */
  keyword?: string
}

function charLength(value: string): number {
  return Array.from(value).length
}

function isAsciiWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[a-z0-9]/i.test(ch)
}

function containsAsciiAlias(lowerText: string, alias: string): number {
  let from = 0
  while (from <= lowerText.length) {
    const index = lowerText.indexOf(alias, from)
    if (index < 0) return -1
    const before = index > 0 ? lowerText[index - 1] : undefined
    const after = lowerText[index + alias.length]
    if (!isAsciiWordChar(before) && !isAsciiWordChar(after)) return index
    from = index + 1
  }
  return -1
}

function findDictionaryMatches(text: string): EntityMatch[] {
  const lower = text.toLowerCase()
  const matches: EntityMatch[] = []
  for (const entry of ENTITY_DICTIONARY) {
    let bestIndex = -1
    let bestLength = 0
    for (const alias of entry.aliases) {
      const lowerAlias = alias.toLowerCase()
      const ascii = /^[\x20-\x7e]+$/.test(lowerAlias)
      const index = ascii ? containsAsciiAlias(lower, lowerAlias) : lower.indexOf(lowerAlias)
      if (index >= 0 && (bestIndex < 0 || index < bestIndex || (index === bestIndex && lowerAlias.length > bestLength))) {
        bestIndex = index
        bestLength = lowerAlias.length
      }
    }
    if (bestIndex >= 0) {
      const alias = lower.slice(bestIndex, bestIndex + bestLength)
      const original = text.slice(bestIndex, bestIndex + bestLength)
      matches.push({ name: entry.canonical, rank: 1, index: bestIndex,
        keyword: original.toLowerCase() === alias ? original : alias })
    }
  }
  return matches
}

function findVersionedMatches(text: string): EntityMatch[] {
  const out: EntityMatch[] = []
  for (const match of text.matchAll(VERSIONED_ENTITY_PATTERN)) {
    const raw = match[0].trim().replace(/\s+/g, ' ')
    if (!raw) continue
    const prefix = raw.match(/^[A-Za-z]+/)?.[0] ?? ''
    const displayPrefix = VERSION_PREFIX_DISPLAY[prefix.toLowerCase()] ?? prefix
    const normalized = displayPrefix ? `${displayPrefix}${raw.slice(prefix.length)}` : raw
    out.push({ name: normalized, rank: 0, index: match.index ?? 0, keyword: match[0].trim() })
  }
  return out
}

function findProperNounMatches(text: string): EntityMatch[] {
  const out: EntityMatch[] = []
  for (const match of text.matchAll(PROPER_NOUN_PATTERN)) {
    const raw = match[0].trim()
    if (!raw) continue
    const words = raw.split(/\s+/)
    if (words.every((word) => PROPER_NOUN_STOP_WORDS.has(word))) continue
    const filtered = words.filter((word) => !PROPER_NOUN_STOP_WORDS.has(word))
    const name = filtered.join(' ')
    if (!name || charLength(name) < 2 || /^\d+$/.test(name)) continue
    if (PROPER_NOUN_STOP_WORDS.has(name)) continue
    out.push({ name, rank: 2, index: match.index ?? 0, keyword: raw.toLowerCase().includes(name.toLowerCase()) ? name : filtered[0] })
  }
  return out
}

function normalizeInput(input: EntityExtractionInput | string): EntityExtractionInput {
  return typeof input === 'string' ? { headline: input } : input
}

function collectMatches(input: EntityExtractionInput): EntityMatch[] {
  const headline = String(input.headline ?? '').trim()
  const matches: EntityMatch[] = [...findVersionedMatches(headline), ...findDictionaryMatches(headline), ...findProperNounMatches(headline)]
  for (const tag of input.aiTags ?? []) {
    const canonical = AI_TAG_ENTITY_MAP[String(tag).toLowerCase()]
    if (canonical) matches.push({ name: canonical, rank: 3, index: headline.length + 1 })
  }
  matches.sort((a, b) => a.rank - b.rank || a.index - b.index || b.name.length - a.name.length)
  return matches
}

/** 词典里同一实体的全部写法；词典外的实体只有它自己。 */
export function entityAliases(name: string): readonly string[] {
  return ENTITY_DICTIONARY.find(({ canonical }) => canonical === name)?.aliases ?? [name]
}

/** 从标题提取 ≤24 字符的真实核心实体候选列表（版本号/本体词典/专名/AI 标签）。 */
export function extractEntityCandidates(input: EntityExtractionInput | string, limit = 6): string[] {
  const normalized = normalizeInput(input)
  const candidates: string[] = []
  const seen = new Set<string>()
  for (const match of collectMatches(normalized)) {
    const name = match.name.trim()
    if (!name || charLength(name) > MAX_ENTITY_LENGTH) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    candidates.push(name)
    if (candidates.length >= limit) break
  }
  return candidates
}

/** R30 chips are exact title substrings, not translated labels or inferred AI tags. */
export function extractLiteralHeadlineEntities(title: string): string[] {
  return collectMatches({ headline: title }).flatMap(({ keyword }) => keyword ? [keyword] : [])
}

/** 返回最核心实体；无法提取时返回空字符串，绝不把整句标题当作实体。 */
export function extractCoreEntity(input: EntityExtractionInput | string): string {
  return extractEntityCandidates(input, 1)[0] ?? ''
}

export interface RecentEntityCluster {
  headline: string
  neutralSummary?: string
  aiTags?: readonly string[]
  updatedAt?: string
}

/** 从近 N 天（默认 7 天）议题中按出现频次生成热词实体建议。 */
export function suggestHotEntities(
  clusters: readonly RecentEntityCluster[],
  options: { nowMs?: number; days?: number; limit?: number } = {},
): string[] {
  const nowMs = options.nowMs ?? Date.now()
  const days = options.days ?? 7
  const limit = options.limit ?? 8
  const windowStart = nowMs - days * 86_400_000
  const counts = new Map<string, { name: string; count: number; lastSeen: number }>()
  for (const cluster of clusters) {
    const updatedAt = cluster.updatedAt ? Date.parse(cluster.updatedAt) : Number.NaN
    if (!Number.isFinite(updatedAt) || updatedAt < windowStart || updatedAt > nowMs + 86_400_000) continue
    const candidates = extractEntityCandidates(
      { headline: cluster.headline, summary: cluster.neutralSummary, aiTags: cluster.aiTags },
      4,
    )
    for (const name of candidates) {
      const key = name.toLowerCase()
      const existing = counts.get(key)
      if (existing) {
        existing.count += 1
        existing.lastSeen = Math.max(existing.lastSeen, updatedAt)
      } else {
        counts.set(key, { name, count: 1, lastSeen: updatedAt })
      }
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || b.lastSeen - a.lastSeen || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((entry) => entry.name)
}
