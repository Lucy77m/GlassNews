import type { NetworkMode, Platform, TopicCategory } from './glassnews'

export type SourceErrorKind =
  | 'ok'
  | 'not_modified'
  | 'timeout'
  | 'http_403'
  | 'http_429'
  | 'http_4xx'
  | 'http_5xx'
  | 'network'
  | 'parse_empty'

export type SourceHealthLevel = 'healthy' | 'slow' | 'cooldown' | 'failing' | 'idle'

export interface SourceHealthProbeItem {
  targetType: 'adapter' | 'rss'
  id: string
  label: string
  url?: string
  networkTier: NetworkMode
  category?: Exclude<TopicCategory, 'all'>
  ok: boolean
  skipped?: boolean
  skippedReason?: 'cooldown'
  httpStatus?: number
  errorKind: SourceErrorKind
  latencyMs: number
  itemCount: number
  error?: string
  hint: string
}

interface ProbeFeed {
  id?: string
  url: string
  label?: string
  category?: Exclude<TopicCategory, 'all'>
}

export interface SourceHealthProbeRequest {
  networkMode?: NetworkMode
  scope?: 'enabled' | 'failed-only' | 'single'
  targetType?: 'adapter' | 'rss'
  adapterId?: Platform
  feedUrl?: string
  enabledAdapterIds?: Platform[]
  cnRssFeeds?: ProbeFeed[]
  globalRssFeeds?: ProbeFeed[]
  customRssUrls?: string[]
  bypassCooldown?: boolean
}

export interface SourceHealthProbeSummary {
  total: number
  healthy: number
  slow: number
  failing: number
  notModified: number
  avgLatencyMs: number
}

export interface SourceHealthProbeResult {
  probedAt: string
  items: SourceHealthProbeItem[]
  summary: SourceHealthProbeSummary
  error?: string
}

export interface ReclusterRecentOptions {
  windowHours?: number
  clusterSensitivity?: 'conservative' | 'balanced' | 'sensitive'
}

export interface ReclusterRecentResult {
  ok: boolean
  windowHours: number
  scannedSources: number
  topicsBefore: number
  topicsAfter: number
  mergedTopics: number
  protectedTopics: number
  durationMs: number
  rebuiltSearchDocs?: number
  error?: string
}
