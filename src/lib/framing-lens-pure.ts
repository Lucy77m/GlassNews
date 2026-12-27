import type { TimeBasis } from '../contracts/glassnews'
import type { ProvenanceKind } from '../contracts/provenance'
import type { CoverageLensDimension } from '../contracts/r20'
import type {
  FramingCampColumn,
  FramingHeadlineItem,
  FramingLensResult,
} from '../contracts/r34'
import { extractEntityCandidates } from '../core/entity-extract-pure'
import { computeTopicProvenanceRecords } from '../core/provenance-pure'
import { extractDates, extractQuantities } from '../core/report-diff-pure'
import { COVERAGE_DIMENSIONS, classifyCoverageDimension } from './coverage-lens'

/* i18n-exempt-start: neutral structural framing disclaimer & NLP CJK stop-words */
const NEUTRALITY_NOTE =
  '仅按独立来源结构分栏呈现标题、数字/日期、实体侧重与可核验发布时间差，不构成政治光谱或真伪定性。'

const METRIC_DISPLAY_PATTERN =
  /(?:(?:US\$|RMB|CNY|USD|HKD|EUR|GBP|JPY|[$¥￥€£])\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:万亿|亿|万|千|billion|million|thousand|bn|mn))?)|(?:\d[\d,]*(?:\.\d+)?\s*(?:万亿|亿|万|千|billion|million|thousand)?\s*(?:%|％|个百分点|美元|元|港元|港币|欧元|英镑|日元|Wh\/kg|kWh|MWh|GW|MW|km|mm|nm|ms|fps|GB|TB|MB|GHz|MHz|cycles|分钟|小时|天|周|个月|倍|℃|度))/gi

const CJK_STOP_TERMS = new Set([
  '发布', '公布', '表示', '最新', '消息', '报道', '回应', '今天', '今日', '目前',
  '相关', '进行', '已经', '同比', '环比', '时间', '问题', '领域', '行业', '公司',
  '市场', '全球', '国内', '海外', '官方', '网友', '媒体', '视频', '新闻', '进展',
])
/* i18n-exempt-end */

const NON_PRIMARY_MEDIA_HOSTS = [
  'reuters.com', 'apnews.com', 'bloomberg.com', 'ft.com', 'wsj.com', 'nytimes.com',
  'bbc.com', 'bbc.co.uk', 'nhk.or.jp', 'nikkei.com',
  'thepaper.cn', 'caixin.com', 'cls.cn', 'xinhuanet.com', 'news.cn',
  'github.com', 'arxiv.org', 'huggingface.co',
]

export interface FramingRawSource {
  id: string
  url: string
  platform: string
  region: string
  sourceLabel: string
  title: string
  excerpt: string
  publishedAt?: string
  capturedAt: string
  timeBasis: TimeBasis
  provenanceKind?: ProvenanceKind
  isReprint?: boolean
  reprintGroupKey?: string
}

interface CampTokenBag {
  numbers: Map<string, string>
  entities: Map<string, string>
}

function isTrustedTimeBasis(basis: TimeBasis): boolean {
  return basis === 'source-published' || basis === 'source-updated'
}

function parseIsoMs(raw?: string): number {
  if (!raw) return Number.NaN
  const ms = Date.parse(raw)
  return Number.isFinite(ms) ? ms : Number.NaN
}

function normalizeTokenKey(raw: string): string {
  return raw.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
}

function hostOfUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

function classifyFramingDimension(row: FramingRawSource, provenanceKind: ProvenanceKind): CoverageLensDimension {
  const host = hostOfUrl(row.url)
  const isKnownMediaOrDevHost =
    Boolean(host) && NON_PRIMARY_MEDIA_HOSTS.some((d) => host === d || host.endsWith(`.${d}`))
  return classifyCoverageDimension({
    id: row.id,
    platform: row.platform,
    sourceLabel: row.sourceLabel,
    url: row.url,
    region: row.region,
    title: row.title,
    excerpt: row.excerpt,
    provenanceKind: isKnownMediaOrDevHost ? undefined : provenanceKind,
    isReprint: false,
  })
}

function extractNumericAndDateTokens(text: string): Map<string, string> {
  const out = new Map<string, string>()
  const add = (key: string, display: string) => {
    const clean = display.trim().replace(/\s+/g, ' ')
    if (!clean || clean.length > 32) return
    if (!out.has(key)) out.set(key, clean)
  }
  for (const d of extractDates(text)) add(`date:${d.value}`, d.value)
  for (const m of text.matchAll(METRIC_DISPLAY_PATTERN)) {
    const raw = m[0].trim()
    if (!raw || /^(?:19|20)\d{2}$/.test(raw)) continue
    add(`metric:${normalizeTokenKey(raw)}`, raw)
  }
  for (const q of extractQuantities(text)) {
    const key = `qty:${q.unit}:${q.value}`
    const alreadySimilar = [...out.keys()].some(
      (k) => k.startsWith('metric:') && k.includes(String(q.value).replace(/0+$/, '')),
    )
    if (!alreadySimilar) add(key, q.text)
  }
  return out
}

function extractFocusTerms(title: string, excerpt: string): Map<string, string> {
  const out = new Map<string, string>()
  const entities = extractEntityCandidates({ headline: `${title} ${excerpt}`.trim() }, 10)
  for (const entity of entities) {
    const clean = entity.trim()
    if (!clean || CJK_STOP_TERMS.has(clean)) continue
    const key = normalizeTokenKey(clean)
    if (!out.has(key)) out.set(key, clean)
  }
  return out
}

function buildReprintMeta(
  topicId: string,
  rows: FramingRawSource[],
): Map<string, { isReprint: boolean; groupKey: string; provenanceKind: ProvenanceKind }> {
  const result = new Map<string, { isReprint: boolean; groupKey: string; provenanceKind: ProvenanceKind }>()
  let hasMissing = false
  for (const row of rows) {
    if (row.reprintGroupKey !== undefined && row.isReprint !== undefined) {
      result.set(row.id, {
        isReprint: row.isReprint,
        groupKey: row.reprintGroupKey,
        provenanceKind: row.provenanceKind ?? 'unknown',
      })
    } else {
      hasMissing = true
    }
  }
  if (hasMissing) {
    const computed = computeTopicProvenanceRecords(
      topicId,
      rows.map((r) => ({
        id: r.id,
        url: r.url,
        platform: r.platform,
        sourceLabel: r.sourceLabel,
        title: r.title,
        excerpt: r.excerpt,
        publishedAt: isTrustedTimeBasis(r.timeBasis) ? r.publishedAt : undefined,
        capturedAt: r.capturedAt,
        timeBasis: r.timeBasis,
      })),
    )
    for (const rec of computed) {
      if (!result.has(rec.sourceId)) {
        result.set(rec.sourceId, {
          isReprint: rec.isReprint,
          groupKey: rec.reprintGroupKey,
          provenanceKind: rec.provenanceKind,
        })
      }
    }
  }
  return result
}

export function computeFramingLensFromSources(input: {
  topicId: string
  headline: string
  sources: FramingRawSource[]
  collapseReprints?: boolean
  generatedAt?: string
}): FramingLensResult {
  const collapseReprints = input.collapseReprints !== false
  const provMap = buildReprintMeta(input.topicId, input.sources)
  const reprintsByGroup = new Map<string, number>()
  for (const row of input.sources) {
    const prov = provMap.get(row.id)
    if (prov?.isReprint) {
      reprintsByGroup.set(prov.groupKey, (reprintsByGroup.get(prov.groupKey) ?? 0) + 1)
    }
  }

  const seenSource = new Set<string>()
  const campBuckets = new Map<
    CoverageLensDimension,
    {
      headlines: FramingHeadlineItem[]
      outlets: string[]
      collapsedReprintCount: number
      tokens: CampTokenBag
      earliestTrustedMs: number
      earliestTrustedIso?: string
      earliestBasis: TimeBasis
    }
  >()

  let totalIndependent = 0
  let totalCollapsedReprints = 0

  for (const row of input.sources) {
    if (!row.id || seenSource.has(row.id)) continue
    seenSource.add(row.id)
    const prov = provMap.get(row.id) ?? {
      isReprint: false,
      groupKey: `${input.topicId}:single:${row.id}`,
      provenanceKind: 'unknown' as ProvenanceKind,
    }
    if (collapseReprints && prov.isReprint) {
      totalCollapsedReprints += 1
      continue
    }
    totalIndependent += 1
    const dimension = classifyFramingDimension(row, prov.provenanceKind)
    let bucket = campBuckets.get(dimension)
    if (!bucket) {
      bucket = {
        headlines: [],
        outlets: [],
        collapsedReprintCount: 0,
        tokens: { numbers: new Map(), entities: new Map() },
        earliestTrustedMs: Number.POSITIVE_INFINITY,
        earliestBasis: 'unknown',
      }
      campBuckets.set(dimension, bucket)
    }
    const trusted = isTrustedTimeBasis(row.timeBasis)
    const trustedMs = trusted ? parseIsoMs(row.publishedAt) : Number.NaN
    const trustedIso = Number.isFinite(trustedMs) ? row.publishedAt : undefined
    const groupReprints = collapseReprints ? reprintsByGroup.get(prov.groupKey) ?? 0 : 0
    bucket.collapsedReprintCount += groupReprints
    if (trustedIso && trustedMs < bucket.earliestTrustedMs) {
      bucket.earliestTrustedMs = trustedMs
      bucket.earliestTrustedIso = trustedIso
      bucket.earliestBasis = row.timeBasis
    } else if (!bucket.earliestTrustedIso && bucket.earliestBasis === 'unknown' && row.timeBasis !== 'unknown') {
      bucket.earliestBasis = row.timeBasis
    }
    const outlet = (row.sourceLabel || row.platform).trim()
    if (outlet && !bucket.outlets.includes(outlet) && bucket.outlets.length < 8) bucket.outlets.push(outlet)
    bucket.headlines.push({
      sourceId: row.id,
      platform: row.platform,
      sourceLabel: outlet || row.platform,
      region: row.region,
      title: row.title,
      excerpt: row.excerpt,
      url: row.url,
      ...(trustedIso ? { publishedAt: trustedIso } : {}),
      observedAt: row.capturedAt,
      timeBasis: row.timeBasis,
      provenanceKind: prov.provenanceKind,
      reprintCount: groupReprints,
    })
    for (const [k, v] of extractNumericAndDateTokens(`${row.title} ${row.excerpt}`)) {
      if (!bucket.tokens.numbers.has(k)) bucket.tokens.numbers.set(k, v)
    }
    for (const [k, v] of extractFocusTerms(row.title, row.excerpt)) {
      if (!bucket.tokens.entities.has(k)) bucket.tokens.entities.set(k, v)
    }
  }

  const covered = COVERAGE_DIMENSIONS.flatMap((dim) => {
    const bucket = campBuckets.get(dim)
    return bucket ? [{ dim, bucket }] : []
  })
  const coveredDimensions = covered.map(({ dim }) => dim)
  const blindspotDimensions = COVERAGE_DIMENSIONS.filter((dim) => !campBuckets.has(dim))
  const numFreq = new Map<string, { count: number; display: string }>()
  const entFreq = new Map<string, { count: number; display: string }>()
  for (const { bucket: { tokens: bag } } of covered) {
    for (const [k, v] of bag.numbers) {
      const cur = numFreq.get(k)
      if (cur) cur.count += 1
      else numFreq.set(k, { count: 1, display: v })
    }
    for (const [k, v] of bag.entities) {
      const cur = entFreq.get(k)
      if (cur) cur.count += 1
      else entFreq.set(k, { count: 1, display: v })
    }
  }

  const sharedNumbers = [...numFreq.values()].filter((e) => e.count >= 2).map((e) => e.display).slice(0, 6)
  const sharedFocusTerms = [...entFreq.values()].filter((e) => e.count >= 2).map((e) => e.display).slice(0, 8)
  let globalEarliestMs = Number.POSITIVE_INFINITY
  let earliestTrustedPublishedAt: string | undefined
  let earliestTrustedDimension: CoverageLensDimension | undefined
  for (const { dim, bucket } of covered) {
    if (bucket.earliestTrustedIso && bucket.earliestTrustedMs < globalEarliestMs) {
      globalEarliestMs = bucket.earliestTrustedMs
      earliestTrustedPublishedAt = bucket.earliestTrustedIso
      earliestTrustedDimension = dim
    }
  }
  const hasTrustedTimeline = Number.isFinite(globalEarliestMs) && Boolean(earliestTrustedPublishedAt)

  const camps: FramingCampColumn[] = covered.map(({ dim, bucket }) => {
    bucket.headlines.sort((a, b) => {
      const aMs = a.publishedAt ? parseIsoMs(a.publishedAt) : parseIsoMs(a.observedAt)
      const bMs = b.publishedAt ? parseIsoMs(b.publishedAt) : parseIsoMs(b.observedAt)
      if (Number.isFinite(aMs) && Number.isFinite(bMs) && aMs !== bMs) return aMs - bMs
      return a.sourceId.localeCompare(b.sourceId)
    })
    const uniqueNumbers = [...bucket.tokens.numbers.entries()]
      .filter(([k]) => coveredDimensions.length <= 1 || (numFreq.get(k)?.count ?? 0) === 1)
      .map(([, v]) => v)
      .slice(0, 6)
    const uniqueFocusTerms = [...bucket.tokens.entities.entries()]
      .filter(([k]) => coveredDimensions.length <= 1 || (entFreq.get(k)?.count ?? 0) === 1)
      .map(([, v]) => v)
      .slice(0, 6)
    const leadLagMinutes =
      hasTrustedTimeline && bucket.earliestTrustedIso && Number.isFinite(bucket.earliestTrustedMs)
        ? Math.max(0, Math.round((bucket.earliestTrustedMs - globalEarliestMs) / 60_000))
        : undefined
    return {
      dimension: dim,
      sourceCount: bucket.headlines.length,
      collapsedReprintCount: bucket.collapsedReprintCount,
      outlets: bucket.outlets,
      headlines: bucket.headlines.slice(0, 8),
      uniqueNumbers,
      uniqueFocusTerms,
      ...(bucket.earliestTrustedIso ? { earliestPublishedAt: bucket.earliestTrustedIso } : {}),
      earliestTimeBasis: bucket.earliestBasis,
      ...(leadLagMinutes !== undefined ? { leadLagMinutes } : {}),
    }
  })

  return {
    topicId: input.topicId,
    headline: input.headline,
    independentSourceCount: totalIndependent,
    collapsedReprintCount: totalCollapsedReprints,
    coveredDimensions,
    blindspotDimensions,
    camps,
    sharedNumbers,
    sharedFocusTerms,
    ...(earliestTrustedPublishedAt ? { earliestTrustedPublishedAt } : {}),
    ...(earliestTrustedDimension ? { earliestTrustedDimension } : {}),
    hasTrustedTimeline,
    neutralityNote: NEUTRALITY_NOTE,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
  }
}
