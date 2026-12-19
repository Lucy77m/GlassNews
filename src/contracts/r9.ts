import type { NetworkMode, Platform, TopicCategory } from './glassnews'
import type { SourcePackId } from './source-packs'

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
  /** R26：RSS 条件请求命中 304 时标记，计入 summary.notModified 而非失败。 */
  notModified?: boolean
  errorKind: SourceErrorKind
  latencyMs: number
  itemCount: number
  /** R26：最新条目距今天数（仅来源声明时间可信的源返回）。 */
  newestItemAgeDays?: number
  /** R26：最新条目超过 30 天未更新（停更估算）。 */
  stale?: boolean
  /** R26：本次抽样中缺少可证明发布时间的条目数。 */
  missingTimeCount?: number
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
  /** R26：已启用可选专业源包，体检时并入对应网络模式下的源。 */
  enabledSourcePacks?: Partial<Record<SourcePackId, boolean>>
  /** R26：源包内被用户单独禁用的源 ID。 */
  disabledPackSources?: string[]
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
