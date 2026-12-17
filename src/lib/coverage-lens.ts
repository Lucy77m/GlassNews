import type { CoverageLensBucket, CoverageLensDimension, CoverageLensResult } from '../../src/contracts/r20'

export interface CoverageSourceInput {
  id?: string
  platform?: string
  sourceLabel?: string
  url?: string
  region?: string
  title?: string
  excerpt?: string
  provenanceKind?: string
  isReprint?: boolean
  rumorSignal?: string
}

export interface ComputeCoverageLensInput {
  topicId: string
  sources: CoverageSourceInput[]
  collapsedReprintCount?: number
  generatedAt?: string
}

export const COVERAGE_DIMENSIONS: readonly CoverageLensDimension[] = [
  'primary',
  'cn_mainstream',
  'cn_social',
  'tech_dev',
  'global_media',
]

// i18n-exempt: neutral structural dimension labels returned as data; UI maps by key for localization
const DIMENSION_LABELS: Record<CoverageLensDimension, string> = {
  primary: '一手 / 官方',
  cn_mainstream: '国内主流 / 财经',
  cn_social: '中文热榜 / 社交',
  tech_dev: '科技 / 开发社区',
  global_media: '海外媒体',
}

// i18n-exempt: neutral blindspot suggestions; never expresses any political stance
const BLINDSPOT_HINTS: Record<CoverageLensDimension, string> = {
  primary: '暂缺一手或官方来源，可等待官方公告、财报或原始文件核对。',
  cn_mainstream: '暂缺国内主流或财经媒体来源，可补充主流媒体交叉核对。',
  cn_social: '暂缺中文榜单或社交平台来源，可观察中文舆论场讨论热度。',
  tech_dev: '暂缺科技或开发社区来源，可补充工程与开发者视角。',
  global_media: '暂缺海外媒体来源，可切换全球全源查看外部报道。',
}

const NEUTRALITY_NOTE = '仅基于独立来源的结构性覆盖提示，不评价任何立场、倾向或真实性结论。'

const CN_SOCIAL_PLATFORMS = new Set([
  'weibo', 'zhihu', 'bilibili', 'douyin', 'toutiao', 'hupu', 'xiaohongshu', 'baidu', 'kuaishou', 'tieba', 'wechat',
])
const CN_MAINSTREAM_PLATFORMS = new Set([
  'cls', 'caixin', 'yicai', '36kr', 'thepaper', 'sina', 'sohu', 'netease', 'people', 'xinhua', 'cctv',
  'jiemian', 'stcn', 'eastmoney', 'chinanews', 'cnstock', 'wallstreetcn', 'huxiu', 'geekpark', 'ifanr',
])
const TECH_DEV_PLATFORMS = new Set([
  'github', 'hn', 'hackernews', 'reddit', 'devto', 'stackoverflow', 'arxiv', 'huggingface', 'paperswithcode',
  'producthunt', 'lobsters', 'v2ex', 'juejin', 'csdn', 'infoq', 'solidot',
])
const PRIMARY_PLATFORMS = new Set([
  'gov', 'government', 'official', 'company', 'sec', 'nasdaq', 'nyse', 'nature', 'science', 'pubmed',
  'who', 'un', 'worldbank', 'imf', 'eurostat', 'stats',
])
const TECH_DEV_HOSTS = [
  'github.com', 'news.ycombinator.com', 'reddit.com', 'dev.to', 'stackoverflow.com', 'arxiv.org',
  'huggingface.co', 'paperswithcode.com', 'producthunt.com', 'lobste.rs', 'v2ex.com', 'juejin.cn', 'infoq.cn',
]
const CN_SOCIAL_HOSTS = [
  'weibo.com', 'weibo.cn', 'zhihu.com', 'bilibili.com', 'douyin.com', 'toutiao.com', 'hupu.com',
  'xiaohongshu.com', 'baidu.com', 'kuaishou.com', 'tieba.baidu.com',
]
const CN_MAINSTREAM_HOSTS = [
  'cls.cn', 'caixin.com', 'yicai.com', '36kr.com', 'thepaper.cn', 'sina.com.cn', 'sina.cn', 'sohu.com',
  '163.com', 'people.com.cn', 'xinhuanet.com', 'news.cn', 'cctv.com', 'jiemian.com', 'stcn.com',
  'eastmoney.com', 'chinanews.com.cn', 'wallstreetcn.com', 'huxiu.com', 'geekpark.net', 'ifanr.com',
]
const PRIMARY_HOSTS = [
  'gov.cn', 'gov.uk', 'whitehouse.gov', 'sec.gov', 'nature.com', 'science.org', 'nih.gov', 'who.int',
  'un.org', 'worldbank.org', 'imf.org', 'europa.eu', 'stats.gov.cn', 'pbc.gov.cn', 'csrc.gov.cn',
]

function hostOf(rawUrl?: string): string {
  if (!rawUrl) return ''
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

function hostMatches(host: string, domains: string[]): boolean {
  if (!host) return false
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`))
}

/**
 * 确定性单源结构归类（零 AI）：优先级 一手/官方 → 科技/开发 → 中文社交 → 国内主流 → 海外媒体。
 * 绝不使用任何政治立场或倾向标签。
 */
export function classifyCoverageDimension(source: CoverageSourceInput): CoverageLensDimension {
  const platform = String(source.platform ?? '').trim().toLowerCase()
  const provenance = String(source.provenanceKind ?? '').trim().toLowerCase()
  const host = hostOf(source.url)

  if (
    provenance === 'primary_clue' ||
    PRIMARY_PLATFORMS.has(platform) ||
    hostMatches(host, PRIMARY_HOSTS)
  ) {
    return 'primary'
  }
  if (TECH_DEV_PLATFORMS.has(platform) || hostMatches(host, TECH_DEV_HOSTS)) {
    return 'tech_dev'
  }
  if (CN_SOCIAL_PLATFORMS.has(platform) || hostMatches(host, CN_SOCIAL_HOSTS)) {
    return 'cn_social'
  }
  if (CN_MAINSTREAM_PLATFORMS.has(platform) || hostMatches(host, CN_MAINSTREAM_HOSTS)) {
    return 'cn_mainstream'
  }
  if (platform === 'rss' || platform === 'web_watch' || platform === 'search_watch') {
    // 自定义订阅/监测/搜索源按区域归入主流或海外，避免制造偏置
    return source.region === 'global' || String(source.region ?? '').toLowerCase() === 'en'
      ? 'global_media'
      : 'cn_mainstream'
  }
  const region = String(source.region ?? '').trim().toLowerCase()
  if (region === 'cn' && !host) return 'cn_mainstream'
  return 'global_media'
}

export function computeCoverageLens(input: ComputeCoverageLensInput): CoverageLensResult {
  const seen = new Set<string>()
  const independent: CoverageSourceInput[] = []
  let collapsedReprints = Math.max(0, Math.floor(input.collapsedReprintCount ?? 0))

  for (const source of input.sources) {
    if (!source || source.isReprint === true) {
      if (source?.isReprint === true) collapsedReprints += 1
      continue
    }
    const key = String(source.id ?? '').trim() || `${source.platform ?? ''}|${source.url ?? source.title ?? ''}`
    if (!key || seen.has(key)) continue
    seen.add(key)
    independent.push(source)
  }

  const grouped = new Map<CoverageLensDimension, { count: number; outlets: string[] }>()
  for (const dimension of COVERAGE_DIMENSIONS) grouped.set(dimension, { count: 0, outlets: [] })

  for (const source of independent) {
    const dimension = classifyCoverageDimension(source)
    const entry = grouped.get(dimension)!
    entry.count += 1
    const outlet = String(source.sourceLabel ?? source.platform ?? '').trim()
    if (outlet && !entry.outlets.includes(outlet) && entry.outlets.length < 6) entry.outlets.push(outlet)
  }

  const total = independent.length
  const buckets: CoverageLensBucket[] = COVERAGE_DIMENSIONS.map((dimension) => {
    const entry = grouped.get(dimension)!
    return {
      dimension,
      label: DIMENSION_LABELS[dimension],
      count: entry.count,
      share: total > 0 ? Math.round((entry.count / total) * 1000) / 1000 : 0,
      outlets: entry.outlets,
    }
  })

  const coveredDimensions = buckets.filter((b) => b.count > 0).map((b) => b.dimension)
  const missingDimensions = buckets.filter((b) => b.count === 0).map((b) => b.dimension)
  const blindspots = missingDimensions.map((dimension) => BLINDSPOT_HINTS[dimension])

  return {
    topicId: input.topicId,
    independentSourceCount: total,
    collapsedReprintCount: collapsedReprints,
    buckets,
    coveredDimensions,
    missingDimensions,
    blindspots,
    neutralityNote: NEUTRALITY_NOTE,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
  }
}
