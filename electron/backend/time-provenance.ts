import type { Platform, TimeBasis } from '../../src/contracts/glassnews'

/**
 * 适配器时间处理方式登记。
 * - source-declared：来源接口/页面明确给出发布时间，缺失或非法时记为 unknown。
 * - observation-only：来源仅提供榜单/排行，没有可证明的发布时间，一律记为 unknown，
 *   publishedAt 列保留兼容值但不得在界面显示为“报道于”。
 */
export type TimePolicy = 'source-declared' | 'observation-only' | 'source-modified'

const OBSERVATION_ONLY: Platform[] = ['baidu', 'weibo', 'toutiao', 'douyin', 'hupu', 'github', 'googletrends', 'reddit', 'zhihu_daily']

export const ADAPTER_TIME_POLICIES: Readonly<Record<Platform, TimePolicy>> = Object.freeze({
  cls: 'source-declared',
  bilibili: 'source-declared',
  zhihu: 'source-declared',
  weibo: 'observation-only',
  baidu: 'observation-only',
  toutiao: 'observation-only',
  thepaper: 'source-declared',
  douyin: 'observation-only',
  wallstreetcn: 'source-declared',
  kr36: 'source-declared',
  ithome: 'source-declared',
  sspai: 'source-declared',
  juejin: 'source-declared',
  qbitai: 'source-declared',
  aibase: 'source-declared',
  jin10: 'source-declared',
  gelonghui: 'source-declared',
  eastmoney: 'source-declared',
  qqnews: 'source-declared',
  netease: 'source-declared',
  ifeng: 'source-declared',
  chinanews: 'source-declared',
  v2ex: 'source-declared',
  geekpark: 'source-declared',
  tieba: 'source-declared',
  dongqiudi: 'source-declared',
  hupu: 'observation-only',
  smzdm: 'source-declared',
  googletrends: 'observation-only',
  hn: 'source-declared',
  github: 'observation-only',
  producthunt: 'source-declared',
  anthropic: 'source-declared',
  x: 'source-declared',
  reddit: 'observation-only',
  rss: 'source-declared',
  manual: 'observation-only',
  hf_papers: 'source-declared',
  polymarket: 'source-declared',
  zhihu_daily: 'observation-only',
} as Record<Platform, TimePolicy>)

/** 允许的时钟偏移：来源时间超过采集时刻 24 小时视为异常，不当作可信发布时间。 */
export const MAX_FUTURE_SKEW_MS = 24 * 3_600_000

export type ResolvedReportTime = {
  publishedAt: string
  timeBasis: TimeBasis
  sourceUpdatedAt?: string
}

export function adapterTimePolicy(platform: Platform): TimePolicy {
  return ADAPTER_TIME_POLICIES[platform] ?? 'source-declared'
}

function validTimestamp(value: string | undefined, referenceMs: number, maxFutureMs: number): string | undefined {
  if (!value) return undefined
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return undefined
  if (parsed > referenceMs + maxFutureMs) return undefined
  return new Date(parsed).toISOString()
}

export function resolveReportTime(input: {
  platform: Platform
  declaredPublishedAt?: string
  declaredUpdatedAt?: string
  capturedAt: string
}): ResolvedReportTime {
  const referenceMs = Number.isFinite(Date.parse(input.capturedAt)) ? Date.parse(input.capturedAt) : Date.now()
  const policy = adapterTimePolicy(input.platform)
  const declared = policy === 'observation-only' ? undefined : validTimestamp(input.declaredPublishedAt, referenceMs, MAX_FUTURE_SKEW_MS)
  const updated = policy === 'observation-only' ? undefined : validTimestamp(input.declaredUpdatedAt, referenceMs, MAX_FUTURE_SKEW_MS)
  if (declared) {
    return { publishedAt: declared, timeBasis: policy === 'source-modified' && updated ? 'source-updated' : 'source-published', ...(updated ? { sourceUpdatedAt: updated } : {}) }
  }
  if (updated) {
    return { publishedAt: updated, timeBasis: 'source-updated', sourceUpdatedAt: updated }
  }
  return { publishedAt: input.capturedAt, timeBasis: 'unknown' }
}

/** 仅当来源时间可证明时才向读者展示“报道于”。 */
export function hasTrustedPublishedTime(item: { timeBasis?: TimeBasis } | undefined): boolean {
  return item?.timeBasis === 'source-published' || item?.timeBasis === 'source-updated'
}

export { OBSERVATION_ONLY }
