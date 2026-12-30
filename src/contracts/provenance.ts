import type { TimeBasis } from './glassnews'

export type ProvenanceKind =
  | 'primary_clue'
  | 'earliest_observed'
  | 'secondary_attribution'
  | 'syndicated_reprint'
  | 'unknown'

export type RumorDomain =
  | 'tech-ai'
  | 'finance-biz'
  | 'society'
  | 'ent-gossip'
  | 'sports'
  | 'general'

export type RumorState =
  | 'none'
  | 'unverified'
  | 'confirmed'
  | 'debunked'
  | 'disputed'
  | 'market_signal'

export type RumorSignal =
  | 'none'
  | 'rumor'
  | 'confirmed'
  | 'debunked'
  | 'disputed'
  | 'market_signal'

export interface SourceProvenanceRecord {
  sourceId: string
  shingleSig: string
  reprintGroupKey: string
  isReprint: boolean
  provenanceKind: ProvenanceKind
  citedOutlet?: string
  citedDomain?: string
  rumorSignal: RumorSignal
  rumorSnippet?: string
  computedAt: string
}

export interface ReprintGroupSummary {
  reprintGroupKey: string
  representativeSourceId: string
  reprintCount: number
  memberSourceIds: string[]
}

export interface RumorEvidenceQuote {
  sourceId: string
  label: string
  platform: string
  url: string
  title: string
  snippet: string
  observedAt: string
  publishedAt?: string
  timeBasis: TimeBasis
}

export interface TopicRumorItem {
  topicId: string
  headline: string
  summary: string
  category: string
  rumorDomain: RumorDomain
  autoState: RumorState
  effectiveState: RumorState
  userOverrideState?: RumorState
  userOverrideNote?: string
  userOverrideAt?: string
  independentSourceCount: number
  totalSourceCount: number
  reprintCollapsedCount: number
  beforeEvidence?: RumorEvidenceQuote
  afterEvidence?: RumorEvidenceQuote
  transitionedAt?: string
  updatedAt: string
  topUrl?: string
  topSourceLabel?: string
}

export interface RumorListQuery {
  domain?: RumorDomain | 'all'
  status?: Exclude<RumorState, 'none'> | 'all'
  hours?: number
  search?: string
  limit?: number
}

export interface RumorListResult {
  generatedAt: string
  disclaimer: string
  total: number
  countsByStatus: Record<Exclude<RumorState, 'none'>, number>
  countsByDomain: Record<RumorDomain, number>
  items: TopicRumorItem[]
}

export interface RumorOverrideInput {
  topicId: string
  state: RumorState | null
  note?: string
}

export interface ProvenanceTimelineEntry {
  sourceId: string
  platform: string
  sourceLabel: string
  region: string
  title: string
  url: string
  observedAt: string
  publishedAt?: string
  timeBasis: TimeBasis
  provenanceKind: ProvenanceKind
  isReprint: boolean
  reprintGroupKey: string
  citedOutlet?: string
  citedDomain?: string
  rumorSignal: RumorSignal
}

export interface VerifiableQuoteItem {
  kind: 'number' | 'date' | 'status' | 'perspective'
  key: string
  beforeValue?: string
  afterValue?: string
  beforeSnippet?: string
  afterSnippet?: string
  beforeUrl?: string
  afterUrl?: string
  beforeLabel?: string
  afterLabel?: string
  region?: string
  quote?: string
  url?: string
  label?: string
}

/**
 * R18 `get_topic_provenance` / R19 创作流证据包底层契约（按 Q8 优先级组织）：
 * 1. primaryAndTimeline（一手源头与可信时间线）
 * 2. verifiableQuotesAndContrast（可引用关键数字/原句出处与多方观点对比）
 * 3. rumorVerification（传闻->实锤/辟谣证据链）
 * 4. coverageMeta（覆盖、排除与中立免责）
 */
export interface TopicProvenancePacket {
  topicId: string
  headline: string
  category: string
  updatedAt: string
  primaryAndTimeline: {
    independentSourceCount: number
    totalSourceCount: number
    reprintCollapsedCount: number
    primaryClues: ProvenanceTimelineEntry[]
    reprintGroups: ReprintGroupSummary[]
    timeline: ProvenanceTimelineEntry[]
  }
  verifiableQuotesAndContrast: {
    verifiableDifferences: VerifiableQuoteItem[]
    multiPerspectiveQuotes: VerifiableQuoteItem[]
  }
  rumorVerification: {
    rumorDomain: RumorDomain
    autoState: RumorState
    effectiveState: RumorState
    userOverrideState?: RumorState
    userOverrideNote?: string
    transitionedAt?: string
    beforeEvidence?: RumorEvidenceQuote
    afterEvidence?: RumorEvidenceQuote
  }
  coverageMeta: {
    excludedSourceIds: string[]
    generatedAt: string
    disclaimer: string
  }
}

export interface DiscoveredFeedCandidate {
  url: string
  title: string
  format: 'rss' | 'atom' | 'json'
  itemCount: number
  sampleTitles: string[]
}

export interface FeedDiscoveryResult {
  ok: boolean
  targetUrl: string
  candidates: DiscoveredFeedCandidate[]
  error?: string
  blockedByGuard?: boolean
}

export interface SourceQualityMetric {
  qualityScore?: number
  qualityGrade?: 'A' | 'B' | 'C'
  qualityReasons?: string[]
  readabilityRate?: number
  readabilitySamples?: number
  wallRate?: number
  avgLatencyMs?: number
  contentProfile?: 'editorial' | 'wire' | 'community' | 'hotboard'
  paywallHint?: 'free' | 'metered' | 'hard'
  platform: string
  sourceLabel: string
  totalItems: number
  reprintCount: number
  reprintRatio: number
  primaryClueCount: number
  primaryClueRatio: number
  rumorItems: number
  confirmedCount: number
  debunkedCount: number
  /** R43：读不到同步记录时缺省，不写成 0。 */
  failureRate?: number
  consecutiveFailures: number
  lastErrorKind?: string
  /** R26：本地停更估算——最新条目距今天数。 */
  newestItemAgeDays?: number
  /** R26：本地停更估算——最新条目超过 30 天未更新。 */
  stale?: boolean
  /** R26：窗口内缺少可证明发布时间的条目数。 */
  missingTimeCount?: number
}

export interface SuggestedPrimaryDomain {
  domain: string
  citedCount: number
  sampleOutlets: string[]
  sampleUrl?: string
}

/** R43：没能读出的指标组。 */
export type SourceQualityGap = 'time' | 'health' | 'runs' | 'readability' | 'cited'

export interface SourceQualityReport {
  /** R43：有指标没读出来时列出；`cited` 以外的缺口会让评级一并缺省。 */
  unavailable?: SourceQualityGap[]
  summary?: Record<'A' | 'B' | 'C', number>
  generatedAt: string
  windowDays: number
  sources: SourceQualityMetric[]
  suggestedPrimaryDomains: SuggestedPrimaryDomain[]
  /** R35：来源名 → 降权稳定键，只含能唯一对应的来源。 */
  labelKeys?: Record<string, string>
}

export interface ProvenanceBridge {
  getTopicProvenance: (topicId: string) => Promise<TopicProvenancePacket | null>
  listRumors: (query?: RumorListQuery) => Promise<RumorListResult>
  setRumorOverride: (input: RumorOverrideInput) => Promise<{ ok: boolean }>
  discoverFeeds: (url: string) => Promise<FeedDiscoveryResult>
  getSourceQuality: (days?: number) => Promise<SourceQualityReport>
}
