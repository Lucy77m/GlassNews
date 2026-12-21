import type { TimeBasis, TopicCategory } from './glassnews'
import type { PersonalTrack } from './progress'

/** R17 变化证据：定位到某个报道版本的原句与来源。 */
export type EvidenceReference = {
  revisionId: number
  sourceId: string
  label: string
  url: string
  title: string
  excerpt: string
  observedAt: string
  publishedAt?: string
  timeBasis: TimeBasis
  /** 原句片段，用于读者直接核对。 */
  snippet: string
  /** 提取出的值：数字（含单位）、日期或状态词。 */
  value: string
}

export type DifferenceKind = 'number' | 'date' | 'status'

export type ReportDifference = {
  id: string
  topicId: string
  kind: DifferenceKind
  key: string
  before: EvidenceReference
  after: EvidenceReference
  sameSource: boolean
  observedAt: string
}

export type FrontPageReasonKind =
  | 'platforms'
  | 'topRank'
  | 'rankRise'
  | 'newEvent'
  | 'updated'
  | 'numberChange'
  | 'dateChange'
  | 'statusChange'

export type FrontPageReason = {
  kind: FrontPageReasonKind
  count?: number
  rank?: number
  delta?: number
}

export type FrontPageEntry = {
  kind: 'headline' | 'change'
  topicId: string
  headline: string
  category?: TopicCategory
  /** 该条目所依据的事件观测版本（最大观测序号），确认时原样提交。 */
  version: number
  latestObservedAt: string
  reasons: FrontPageReason[]
  difference?: ReportDifference
}

export type FrontPageLifecycleFilter = 'all' | 'new' | 'surging' | 'cross'
export type FrontPageRegionFilter = 'all' | 'cn' | 'en'

export type FrontPageCoverage = {
  windowHours: number
  successfulBoards: number
  failedBoards: number
  lastSuccessfulAt?: string
  partial: boolean
  stale: boolean
  /** R29：底层源/网络失败原因，空态直报，不吞错。 */
  failureReasons?: string[]
}

export type FrontPageOverview = {
  generatedAt: string
  hasHistory: boolean
  headlines: FrontPageEntry[]
  changes: FrontPageEntry[]
  coverage: FrontPageCoverage
}

export type FrontPageQuery = {
  category?: TopicCategory
  track?: PersonalTrack
  /** Read-only membership of the current local custom category. Empty means no topics. */
  customScope?: { key: `custom:${string}`; topicIds: string[] }
  /** R29：头版跟随当前列表筛选条件实时重算。 */
  lifecycleFilter?: FrontPageLifecycleFilter
  regionFilter?: FrontPageRegionFilter
  unreadOnly?: boolean
  subfilter?: string
  includeBroadAi?: boolean
  readTopicIds?: string[]
}

export interface FrontPageBridge {
  getFrontPageOverview: (input: FrontPageQuery) => Promise<FrontPageOverview>
  getReportDifference: (topicId: string, differenceId: string) => Promise<ReportDifference | null>
}
