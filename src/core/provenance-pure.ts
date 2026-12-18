import type { TimeBasis } from '../contracts/glassnews'
import type {
  ProvenanceKind,
  RumorSignal,
  SourceProvenanceRecord,
} from '../contracts/provenance'

export const RUMOR_NEUTRAL_DISCLAIMER = '公开线索汇总 · 未经本应用独立核实'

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

function canonicalizeReferenceUrlPure(rawUrl: string): string | null {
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

const AGGREGATOR_PLATFORMS = new Set([
  'weibo', 'baidu', 'douyin', 'toutiao', 'zhihu', 'tieba', 'hupu', 'bilibili',
  'googletrends', 'google-trends-uk', 'google-trends-jp', 'google-news-us', 'smzdm',
])

const PRIMARY_OFFICIAL_DOMAINS = new Set([
  'openai.com', 'anthropic.com', 'deepmind.google', 'blog.google', 'huggingface.co',
  'arxiv.org', 'github.com', 'cloudflare.com', 'cisa.gov', 'sec.gov', 'federalreserve.gov',
  'ecb.europa.eu', 'pbc.gov.cn', 'gov.cn', 'reuters.com', 'apnews.com', 'bloomberg.com',
  'ft.com', 'wsj.com', 'nytimes.com', 'bbc.com', 'bbc.co.uk', 'nhk.or.jp', 'nikkei.com',
  'thepaper.cn', 'caixin.com', 'cls.cn', 'xinhuanet.com', 'news.cn',
])

const OUTLET_DOMAIN_MAP: Record<string, string> = {
  路透: 'reuters.com',
  路透社: 'reuters.com',
  reuters: 'reuters.com',
  彭博: 'bloomberg.com',
  彭博社: 'bloomberg.com',
  bloomberg: 'bloomberg.com',
  华尔街日报: 'wsj.com',
  wsj: 'wsj.com',
  'wall street journal': 'wsj.com',
  金融时报: 'ft.com',
  'financial times': 'ft.com',
  纽约时报: 'nytimes.com',
  'new york times': 'nytimes.com',
  美联社: 'apnews.com',
  'associated press': 'apnews.com',
  bbc: 'bbc.com',
  新华社: 'news.cn',
  央视新闻: 'cctv.com',
  澎湃新闻: 'thepaper.cn',
  财新: 'caixin.com',
  财联社: 'cls.cn',
  界面新闻: 'jiemian.com',
  第一财经: 'yicai.com',
  晚点latepost: 'latepost.com',
  '36氪': '36kr.com',
  theverge: 'theverge.com',
  'the verge': 'theverge.com',
  techcrunch: 'techcrunch.com',
  'the information': 'theinformation.com',
  cnbc: 'cnbc.com',
  nhk: 'nhk.or.jp',
}

const WIRE_DECORATION_PREFIX = /^(?:【[^】]{1,16}】|\[[^\]]{1,16}\]|(?:财联社|格隆汇|金十数据|澎湃新闻|界面新闻|第一财经|每经|快讯|电报)\s*\d{0,2}月?\d{0,2}日?[电讯]?)\s*[：:｜|，,-]?\s*/u
const MEDIA_SUFFIX = /\s*(?:[-–—|｜]\s*(?:Reuters|Bloomberg|AP News|BBC|WSJ|CNBC|The Verge|澎湃新闻|财联社|第一财经|新浪财经|网易新闻|腾讯新闻|凤凰网|界面新闻|环球网|观察者网|IT之家|36氪))\s*$/iu

/** 清洗电头与媒体前后缀，保留核心报道文本用于相似转载比对。 */
export function cleanForReprintCompare(text: string): string {
  let s = text.normalize('NFKC').trim()
  for (let i = 0; i < 3; i += 1) {
    const next = s.replace(WIRE_DECORATION_PREFIX, '').replace(MEDIA_SUFFIX, '').trim()
    if (next === s) break
    s = next
  }
  return s.toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, ' ').trim()
}

/** 抽取 4-gram 字符/词 Shingles。 */
export function extractShingles(text: string): Set<string> {
  const cleaned = cleanForReprintCompare(text)
  const shingles = new Set<string>()
  if (!cleaned) return shingles
  const compact = cleaned.replace(/\s+/g, '')
  if (compact.length <= 4) {
    shingles.add(compact)
    return shingles
  }
  const hasCjk = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(compact)
  if (hasCjk) {
    for (let i = 0; i <= compact.length - 4; i += 1) {
      shingles.add(compact.slice(i, i + 4))
    }
  } else {
    const words = cleaned.split(/\s+/).filter((w) => w.length >= 2)
    if (words.length >= 4) {
      for (let i = 0; i <= words.length - 4; i += 1) {
        shingles.add(words.slice(i, i + 4).join(' '))
      }
    }
    for (let i = 0; i <= compact.length - 4; i += 2) {
      shingles.add(compact.slice(i, i + 4))
    }
  }
  return shingles
}

/** FNV-1a 64-bit 哈希（返回 unsigned 64-bit BigInt）。 */
function fnv1a64(str: string): bigint {
  let hash = 0xcbf29ce484222325n
  const prime = 0x100000001b3n
  const mask = 0xffffffffffffffffn
  for (let i = 0; i < str.length; i += 1) {
    hash ^= BigInt(str.charCodeAt(i))
    hash = (hash * prime) & mask
  }
  return hash
}

/** 计算 64-bit SimHash（以 16 位十六进制字符串存储）。 */
export function computeSimHash64(shingles: ReadonlySet<string>): string {
  if (shingles.size === 0) return '0000000000000000'
  const acc = new Int32Array(64)
  for (const shingle of shingles) {
    const h = fnv1a64(shingle)
    for (let bit = 0; bit < 64; bit += 1) {
      if ((h >> BigInt(bit)) & 1n) acc[bit] += 1
      else acc[bit] -= 1
    }
  }
  let sig = 0n
  for (let bit = 0; bit < 64; bit += 1) {
    if (acc[bit] > 0) sig |= 1n << BigInt(bit)
  }
  return sig.toString(16).padStart(16, '0')
}

export function hammingDistance64(hexA: string, hexB: string): number {
  let x = BigInt(`0x${hexA || '0'}`) ^ BigInt(`0x${hexB || '0'}`)
  let count = 0
  while (x > 0n) {
    x &= x - 1n
    count += 1
  }
  return count
}

export function shingleJaccard(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  if (left.size === 0 || right.size === 0) return 0
  let inter = 0
  const [small, large] = left.size <= right.size ? [left, right] : [right, left]
  for (const s of small) {
    if (large.has(s)) inter += 1
  }
  if (inter === 0) return 0
  return inter / (left.size + right.size - inter)
}

export function extractHostDomain(rawUrl: string): string | undefined {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '')
    return host || undefined
  } catch {
    return undefined
  }
}

export function isPrimaryOfficialDomain(domain?: string): boolean {
  if (!domain) return false
  if (PRIMARY_OFFICIAL_DOMAINS.has(domain)) return true
  for (const d of PRIMARY_OFFICIAL_DOMAINS) {
    if (domain.endsWith(`.${d}`)) return true
  }
  return false
}

const ZH_ATTRIBUTION_PATTERNS: RegExp[] = [
  /据\s*([A-Za-z0-9\u4e00-\u9fff·.\s]{2,18}?)\s*(?:报道|消息|披露|透露|援引|称)/u,
  /(?:转自|转载自|综合|来源)\s*[:：]?\s*([A-Za-z0-9\u4e00-\u9fff·.\s]{2,18})/u,
]

const EN_ATTRIBUTION_PATTERNS: RegExp[] = [
  /\b(?:according to|reported by|citing|via)\s+([A-Z][A-Za-z0-9&'.-]*(?:\s+[A-Z][A-Za-z0-9&'.-]*){0,3})/,
]

const INVALID_CITED_OUTLETS = new Set([
  '了解', '知情人士', '消息人士', '报道', '统计', '分析', '公开资料', '相关人士', '业内人士',
  'sources', 'reports', 'people', 'officials', 'analysts', 'data', 'a report', 'the report',
])

/** 提取显式二级转述出处（中文“据XX报道/转自XX/来源：XX”，英文“according to / reported by / via”）。 */
export function extractCitedAttribution(title: string, excerpt: string): {
  citedOutlet?: string
  citedDomain?: string
} {
  const combined = `${title} ${excerpt}`.trim()
  for (const pattern of ZH_ATTRIBUTION_PATTERNS) {
    const match = pattern.exec(combined)
    const outlet = match?.[1]?.trim().replace(/[，。；：、（）()【】]+$/g, '')
    if (outlet && outlet.length >= 2 && !INVALID_CITED_OUTLETS.has(outlet.toLowerCase())) {
      const mapped = OUTLET_DOMAIN_MAP[outlet.toLowerCase()] ?? OUTLET_DOMAIN_MAP[outlet]
      return { citedOutlet: outlet, citedDomain: mapped }
    }
  }
  for (const pattern of EN_ATTRIBUTION_PATTERNS) {
    const match = pattern.exec(combined)
    const outlet = match?.[1]?.trim()
    if (outlet && outlet.length >= 2 && !INVALID_CITED_OUTLETS.has(outlet.toLowerCase())) {
      const mapped = OUTLET_DOMAIN_MAP[outlet.toLowerCase()]
      return { citedOutlet: outlet, citedDomain: mapped }
    }
  }
  return {}
}

export interface ProvenanceSourceInput {
  id: string
  url: string
  platform: string
  sourceLabel?: string
  title: string
  excerpt: string
  publishedAt?: string
  capturedAt?: string
  timeBasis?: TimeBasis
  articleCached?: boolean
}

function sourcePriorityTuple(s: ProvenanceSourceInput): {
  primaryRank: number
  trustedTimeMs: number
  observedMs: number
  hasFull: number
} {
  const domain = extractHostDomain(s.url)
  const isOfficial = isPrimaryOfficialDomain(domain)
  const isAgg = AGGREGATOR_PLATFORMS.has(s.platform)
  const primaryRank = isOfficial ? 0 : isAgg ? 2 : 1
  const trusted = s.timeBasis === 'source-published' || s.timeBasis === 'source-updated'
  const trustedTimeMs = trusted && s.publishedAt ? Date.parse(s.publishedAt) || Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER
  const observedMs = Date.parse(s.capturedAt ?? s.publishedAt ?? '') || Number.MAX_SAFE_INTEGER
  const hasFull = s.articleCached ? 0 : 1
  return { primaryRank, trustedTimeMs, observedMs, hasFull }
}

function compareRepresentativePriority(a: ProvenanceSourceInput, b: ProvenanceSourceInput): number {
  const pa = sourcePriorityTuple(a)
  const pb = sourcePriorityTuple(b)
  if (pa.primaryRank !== pb.primaryRank) return pa.primaryRank - pb.primaryRank
  if (pa.trustedTimeMs !== pb.trustedTimeMs) return pa.trustedTimeMs - pb.trustedTimeMs
  if (pa.observedMs !== pb.observedMs) return pa.observedMs - pb.observedMs
  if (pa.hasFull !== pb.hasFull) return pa.hasFull - pb.hasFull
  return a.id.localeCompare(b.id)
}

/**
 * 在同一事件簇内计算所有来源的相似转载分组与中性溯源标签（Zero-AI 确定性，纯 TS）。
 */
export function computeTopicProvenanceRecords(
  topicId: string,
  sources: ProvenanceSourceInput[],
  rumorClassifier?: (s: ProvenanceSourceInput) => { signal: RumorSignal; snippet?: string },
  nowIso = new Date().toISOString(),
): SourceProvenanceRecord[] {
  if (sources.length === 0) return []
  const prepared = sources.map((s) => {
    const combined = s.excerpt && s.excerpt !== s.title ? `${s.title} ${s.excerpt}` : s.title
    const shingles = extractShingles(combined)
    const simHash = computeSimHash64(shingles)
    const canonUrl = canonicalizeReferenceUrlPure(s.url) ?? s.url
    const attribution = extractCitedAttribution(s.title, s.excerpt)
    const domain = extractHostDomain(s.url)
    return { source: s, shingles, simHash, canonUrl, attribution, domain }
  })

  // 并查集将相似转载归入同一组
  const parent = prepared.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const union = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[rb] = ra
  }

  for (let i = 0; i < prepared.length; i += 1) {
    for (let j = i + 1; j < prepared.length; j += 1) {
      const a = prepared[i]
      const b = prepared[j]
      const sameUrl = a.canonUrl === b.canonUrl
      const simDist = hammingDistance64(a.simHash, b.simHash)
      const jacc = sameUrl || simDist <= 6 ? 1 : shingleJaccard(a.shingles, b.shingles)
      if (sameUrl || simDist <= 6 || jacc >= 0.62) {
        union(i, j)
      }
    }
  }

  const groups = new Map<number, number[]>()
  for (let i = 0; i < prepared.length; i += 1) {
    const root = find(i)
    const list = groups.get(root) ?? []
    list.push(i)
    groups.set(root, list)
  }

  const nonAggSorted = [...prepared]
    .filter((p) => !AGGREGATOR_PLATFORMS.has(p.source.platform))
    .sort((a, b) => compareRepresentativePriority(a.source, b.source))
  const earliestNonAggId = nonAggSorted[0]?.source.id

  const results: SourceProvenanceRecord[] = new Array(prepared.length)
  let groupSeq = 0
  for (const indices of groups.values()) {
    groupSeq += 1
    const sortedIndices = [...indices].sort((ia, ib) =>
      compareRepresentativePriority(prepared[ia].source, prepared[ib].source),
    )
    const repIndex = sortedIndices[0]
    const repId = prepared[repIndex].source.id
    const groupKey = `${topicId}:rg:${groupSeq}:${repId.slice(0, 12)}`

    for (const idx of sortedIndices) {
      const item = prepared[idx]
      const isReprint = idx !== repIndex
      let provenanceKind: ProvenanceKind = 'unknown'
      if (isReprint) {
        provenanceKind = 'syndicated_reprint'
      } else if (item.attribution.citedOutlet) {
        provenanceKind = 'secondary_attribution'
      } else if (isPrimaryOfficialDomain(item.domain)) {
        provenanceKind = 'primary_clue'
      } else if (item.source.id === earliestNonAggId) {
        provenanceKind = 'earliest_observed'
      }

      const rumor = rumorClassifier ? rumorClassifier(item.source) : { signal: 'none' as RumorSignal }
      results[idx] = {
        sourceId: item.source.id,
        shingleSig: item.simHash,
        reprintGroupKey: groupKey,
        isReprint,
        provenanceKind,
        citedOutlet: item.attribution.citedOutlet,
        citedDomain: item.attribution.citedDomain,
        rumorSignal: rumor.signal,
        rumorSnippet: rumor.snippet,
        computedAt: nowIso,
      }
    }
  }

  return results
}
