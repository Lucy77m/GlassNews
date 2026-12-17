import type { TimeBasis, TopicCategory } from './glassnews'

export type ProgressKind = 'discovered' | 'platform' | 'title' | 'surge' | 'sample'
export type PersonalTrack = {
  id: string
  name: string
  category?: TopicCategory
  keyword?: string
  excludeKeyword?: string
  ruleId?: string
  customTopicId?: string
}

export type ProgressEvidence = {
  seq: number
  sourceId: string
  label: string
  title: string
  priorTitle?: string
  url: string
  publishedAt?: string
  /** R17：仅当可证明来源时间时才向读者展示“报道于”；缺省/unknown 时界面只展示本机观测时间。 */
  timeBasis?: TimeBasis
  /** R17：公开导语片段，用于同题新稿对照。 */
  excerpt?: string
  observedAt: string
  kind: ProgressKind
  rank?: number
  excluded: boolean
}

export type TopicProgress = {
  topicId: string
  headline: string
  version: number
  latestAt: string
}

export type ProgressReceipt = Pick<TopicProgress, 'topicId' | 'version'>

export type TrendCoverage = { successful: number; failed: number; observed: boolean }
export type TrendBucket = TrendCoverage & {
  start: string
  end: string
  active: number
  discovered: number
  platforms: number
  sources: number
  bestRank?: number
  topics: TopicProgress[]
}
export type TrendSeries = { historyStart?: string; buckets: TrendBucket[] }

export type ProgressQuery = {
  category?: TopicCategory
  track?: PersonalTrack
  before?: number
  excludedOnly?: boolean
  days?: 7 | 30
  timeZone?: string
}

export interface ProgressBridge {
  listCatchUp: (input: ProgressQuery) => Promise<TopicProgress[]>
  acknowledgeProgress: (receipts: ProgressReceipt[]) => Promise<void>
  getProgressEvidence: (topicId: string) => Promise<ProgressEvidence[]>
  getTrendSeries: (input: ProgressQuery) => Promise<TrendSeries>
  getTrackOverview: (tracks: PersonalTrack[]) => Promise<Record<string, number>>
  setEvidenceExclusion: (topicId: string, sourceId: string, excluded: boolean) => Promise<void>
}

