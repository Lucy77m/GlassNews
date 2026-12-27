import type { TimeBasis } from './glassnews'
import type { ProvenanceKind } from './provenance'
import type { CoverageLensDimension } from './r20'

export interface FramingHeadlineItem {
  sourceId: string
  platform: string
  sourceLabel: string
  region: string
  title: string
  excerpt: string
  url: string
  publishedAt?: string
  observedAt: string
  timeBasis: TimeBasis
  provenanceKind: ProvenanceKind
  reprintCount: number
}

export interface FramingCampColumn {
  dimension: CoverageLensDimension
  sourceCount: number
  collapsedReprintCount: number
  outlets: string[]
  headlines: FramingHeadlineItem[]
  uniqueNumbers: string[]
  uniqueFocusTerms: string[]
  earliestPublishedAt?: string
  earliestTimeBasis: TimeBasis
  leadLagMinutes?: number
}

export interface FramingLensResult {
  topicId: string
  headline: string
  independentSourceCount: number
  collapsedReprintCount: number
  coveredDimensions: CoverageLensDimension[]
  blindspotDimensions: CoverageLensDimension[]
  camps: FramingCampColumn[]
  sharedNumbers: string[]
  sharedFocusTerms: string[]
  earliestTrustedPublishedAt?: string
  earliestTrustedDimension?: CoverageLensDimension
  hasTrustedTimeline: boolean
  neutralityNote: string
  generatedAt: string
}

export interface FramingLensInput {
  topicId: string
  collapseReprints?: boolean
}

export interface FramingBriefInput {
  topicId: string
  collapseReprints?: boolean
  abort?: boolean
}

export interface FramingBriefCitation {
  id: string
  sourceId: string
  dimension: CoverageLensDimension
  sourceLabel: string
  title: string
  url: string
  publishedAt?: string
  observedAt: string
  timeBasis: TimeBasis
}

export interface FramingBriefItem {
  text: string
  citationIds: string[]
}

export type FramingBriefErrorCode =
  | 'credential_missing'
  | 'no_provider'
  | 'insufficient_sources'
  | 'aborted'
  | 'provider_request'
  | 'internal_error'

export interface FramingBriefResult {
  ok: boolean
  topicId: string
  divergences?: FramingBriefItem[]
  blindspots?: FramingBriefItem[]
  citations?: FramingBriefCitation[]
  providerId?: string
  model?: string
  tokensUsed?: number
  usageEstimated?: boolean
  strippedInvalidCitationCount?: number
  errorCode?: FramingBriefErrorCode
  errorMessage?: string
}

export type ContextRecallItemKind = 'highlight' | 'dossier' | 'local_doc'

export interface ContextRecallInput {
  topicId?: string
  articleUrl?: string
  headline?: string
  summary?: string
  keywords?: string[]
  limit?: number
}

export interface ContextRecallItem {
  id: string
  kind: ContextRecallItemKind
  title: string
  snippet: string
  matchedTerms: string[]
  score: number
  updatedAt: string
  articleUrl?: string
  highlightId?: string
  dossierId?: string
  localDocId?: string
  sourceLabel?: string
  category?: string
}

export interface ContextRecallResult {
  items: ContextRecallItem[]
  queryTerms: string[]
  generatedAt: string
}

export type HighlightReviewAction = 'remembered' | 'snooze_1d' | 'mute' | 'unmute'

export interface HighlightReviewItem {
  id: string
  articleUrl: string
  articleTitle: string
  sourceLabel?: string
  quoteText: string
  note: string
  color: string
  category?: string
  blockIndex: number
  createdAt: string
  reviewCount: number
  lastReviewedAt?: string
  nextReviewAt?: string
  reviewMuted: boolean
}

export interface HighlightReviewQueueResult {
  items: HighlightReviewItem[]
  dueCount: number
  totalActiveCount: number
  mutedCount: number
  generatedAt: string
}

export interface HighlightReviewListInput {
  limit?: number
  includeMuted?: boolean
}

export interface HighlightReviewActInput {
  id: string
  action: HighlightReviewAction
}

export interface HighlightReviewActResult {
  ok: boolean
  id: string
  action: HighlightReviewAction
  reviewCount?: number
  lastReviewedAt?: string
  nextReviewAt?: string
  reviewMuted?: boolean
  error?: string
}

export interface R34Bridge {
  getFramingLens: (input: FramingLensInput) => Promise<FramingLensResult | null>
  generateFramingBrief: (input: FramingBriefInput) => Promise<FramingBriefResult>
  queryContextRecall: (input: ContextRecallInput) => Promise<ContextRecallResult>
  listHighlightReview: (input?: HighlightReviewListInput) => Promise<HighlightReviewQueueResult>
  actHighlightReview: (input: HighlightReviewActInput) => Promise<HighlightReviewActResult>
}
