import type { NetworkMode, Platform, SourceItem, TopicCategory, TopicCluster } from './glassnews'
import type { TopicChangeKind, TopicSnapshotTrigger } from './workspace'
import type { SourceErrorKind } from './r9'
import type { SourceRoutingConfig } from './source-routing'

export type {
  BackendSwarmInput,
  BackendSwarmInterviewInput,
  BackendSwarmInterviewResult,
  BackendSwarmResult,
  BackendSwarmRun,
  SwarmBacktestPoint,
  SwarmDepth,
  SwarmErrorCode,
  SwarmInterviewRecord,
  SwarmPrediction,
  SwarmProgressEvent,
  SwarmRunDoc,
  SwarmSeed,
  SwarmSeedCohort,
  SwarmStepMeta,
} from './swarm'

interface SourceTelemetry {
  lastLatencyMs?: number
  avgLatencyMs?: number
  lastHttpStatus?: number
  errorKind?: SourceErrorKind
  cooldownUntil?: string
}

interface FeedTelemetry extends SourceTelemetry {
  lastSuccessAt?: string
  consecutiveFailures?: number
}

interface SyncTelemetry {
  skipped?: boolean
  skippedReason?: 'cooldown'
  notModified?: boolean
  httpStatus?: number
  errorKind?: SourceErrorKind
  latencyMs?: number
}

export interface FeedSubscription extends FeedTelemetry {
  itemCount?: number
  id: string
  url: string
  title?: string
  enabled: boolean
  lastSyncedAt?: string
  lastError?: string
}

export interface BackendSyncResult extends SyncTelemetry {
  ok: boolean
  feedId?: string
  imported: number
  updated: number
  clusters: number
  error?: string
  /** 实际使用的网络通路（direct / proxy），由单源路由容错层写入。 */
  routeUsed?: 'direct' | 'proxy'
  /** 首选通路传输层失败后自动切换到备选通路时，记录原首选通路。 */
  switchedFrom?: 'direct' | 'proxy'
}

export interface BackendFeedSource {
  sourceLabel: string
  category: Exclude<TopicCategory, 'all'>
  networkTier: NetworkMode
}

export interface BackendSnapshotRecord {
  id: string
  topicId: string
  trigger: TopicSnapshotTrigger | 'feed_sync'
  createdAt: string
  heatIndex: number
  temperatureGapScore: number
  cnSentimentAvg: number
  enSentimentAvg: number
  sourceIds: string[]
  dominantNarrative: string
}

export interface BackendChangeRecord {
  id: string
  topicId: string
  fromSnapshotId: string
  toSnapshotId: string
  kind: TopicChangeKind
  summary: string
  beforeValue?: string
  afterValue?: string
  magnitude?: number
  direction?: 'up' | 'down' | 'stable' | 'reversed'
  sourceIds: string[]
  evidenceQuality: 'anchored' | 'insufficient'
  createdAt: string
  readAt?: string
}

export interface BackendTopicDetail {
  cluster: TopicCluster
  snapshots: BackendSnapshotRecord[]
  changes: BackendChangeRecord[]
}

export interface BackendTopicRefreshResult {
  ok: boolean
  detail?: BackendTopicDetail
  syncResults: BackendSyncResult[]
  error?: string
}

export interface BackendImageProxyResult {
  ok: boolean
  dataUrl?: string
  contentType?: string
  error?: string
}

export interface BackendDebateInput {
  clusterId: string
  providerId: string
  baseUrl: string
  model: string
  kind: 'openai-compatible' | 'anthropic' | 'ollama'
  maxRounds: 2 | 3
  /** 默认关闭：显式勾选后才附带已缓存真实公开评论摘要（≤15 条，与模拟推演隔离）。 */
  includeCachedComments?: boolean
}

export interface BackendDebateResult {
  ok: boolean
  runId?: string
  status?: 'completed' | 'failed'
  modelUsed?: string
  durationMs?: number
  clusterId?: string
  output?: {
    messages: Array<{ observerRole: string; observerName: string; stanceTag: string; content: string; citedSourceIds: string[]; round: number }>
    consensus: string[]
    coreDivergences: string[]
    branches72h: Array<{ title: string; probabilityRange: string; triggerSignal: string; outcomeSummary: string }>
  }
  error?: string
  errorCode?: BackendErrorCode
}

export type BackendErrorCode =
  | 'feed_invalid'
  | 'feed_network'
  | 'feed_timeout'
  | 'feed_parse'
  | 'topic_missing'
  | 'credential_missing'
  | 'provider_request'
  | 'provider_timeout'
  | 'invalid_json'
  | 'invalid_citation'

export interface BackendDebateRun {
  id: string
  topicId: string
  providerId: string
  providerKind: BackendDebateInput['kind']
  model: string
  status: 'running' | 'completed' | 'failed'
  startedAt: string
  completedAt?: string
  durationMs?: number
  output?: BackendDebateResult['output']
  errorCode?: BackendErrorCode
  errorMessage?: string
}

export interface BackendSyncStatus extends FeedTelemetry {
  enabled?: boolean
  title?: string
  itemCount?: number
  feedId: string
  url: string
  lastSyncedAt?: string
  lastError?: string
}

export interface BackendCaptureInput {
  targetMode?: 'new' | 'existing'
  domainTheme?: import('./glassnews').TopicDomainTheme
  rawInput: string
  title?: string
  excerpt?: string
  url?: string
  clusterId?: string
}

export interface BackendCaptureResult {
  topicId?: string
  sourceId?: string
  ok: boolean
  source?: SourceItem
  cluster?: TopicCluster
  error?: string
}

export interface SourceAdapterStatus extends SourceTelemetry {
  adapterId: Platform
  label: string
  networkTier: NetworkMode
  defaultCategory: Exclude<TopicCategory, 'all'>
  enabled: boolean
  hasFullText: boolean
  lastSyncedAt?: string
  lastSuccessAt?: string
  lastError?: string
  consecutiveFailures: number
  itemCount: number
}

export type ArticleBlock =
  | { type: 'heading'; level: 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'blockquote'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'code'; text: string }
  | { type: 'image'; proxyUrl: string; alt?: string; originalUrl: string }

export type ArticleContentSource =
  | 'fast_path'
  | 'custom_selector'
  | 'site_recipe'
  | 'state_json'
  | 'readability'
  | 'json_ld'
  | 'rich_card'
  | 'local_doc'
  | 'fallback'

export interface ArticleRichMeta {
  coverUrl?: string
  author?: string
  durationSec?: number
  tags?: string[]
  stats?: Array<{ label: string; value: string }>
  platformHint?: string
}

export interface ArticleDocument {
  selectorMissed?: boolean
  urlHash: string
  url: string
  status: 'ok' | 'login_wall' | 'failed'
  contentSource?: ArticleContentSource
  title: string
  byline?: string
  siteName?: string
  publishedAt?: string
  blocks: ArticleBlock[]
  plainText: string
  fallbackExcerpt?: string
  richMeta?: ArticleRichMeta
  relatedSources?: SourceItem[]
  error?: string
  fetchedAt: string
}

export interface ReaderWebBounds {
  x: number
  y: number
  width: number
  height: number
}

export type ReaderWebBilingualEngine = 'free-direct' | 'byok-llm' | 'deepl'

export type ReaderWebBilingualStatus = 'idle' | 'running' | 'complete' | 'error'

export interface ReaderWebBilingualState {
  active: boolean
  status: ReaderWebBilingualStatus
  engine: ReaderWebBilingualEngine
  targetLang: import('./translation').TranslationTargetLang
  translated: number
  pending: number
  total: number
  error?: string
  engineLabel?: string
}

export interface ReaderWebState {
  visible: boolean
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  audible: boolean
  muted: boolean
  bilingual: ReaderWebBilingualState
  error?: string
}

export interface BackendAdapterSyncResult extends SyncTelemetry {
  adapterId: Platform
  ok: boolean
  imported: number
  updated: number
  itemCount: number
  durationMs: number
  error?: string
  routeUsed?: 'direct' | 'proxy'
  switchedFrom?: 'direct' | 'proxy'
  /** 被 expectedDomains 白名单拦截并丢弃的异常/劫持链接条数。 */
  blockedDomainCount?: number
}

export interface BackendGlobalRssFeedInput {
  url: string
  label?: string
  category?: Exclude<TopicCategory, 'all'>
}

export interface BackendSyncAllOptions {
  /** Explicit refresh only: do not wait for a source's saved failure cooldown. */
  bypassCooldown?: boolean
  networkMode?: NetworkMode
  enabledAdapterIds?: Platform[]
  cnRssFeeds?: BackendGlobalRssFeedInput[]
  globalRssFeeds?: BackendGlobalRssFeedInput[]
  customRssUrls?: string[]
  mutedKeywords?: string[]
  boostKeywords?: string[]
  clusterSensitivity?: 'conservative' | 'balanced' | 'sensitive'
  sourceRouting?: SourceRoutingConfig
}

export interface BackendSyncProgress {
  phase: 'start' | 'running' | 'done'
  completed: number
  total: number
  networkMode: NetworkMode
  currentLabel?: string
}

export interface BackendSyncAllResult {
  ok: boolean
  networkMode: NetworkMode
  syncedAt: string
  adapterResults: BackendAdapterSyncResult[]
  feedResults: BackendSyncResult[]
  totalImported: number
  clusters: number
  error?: string
}

export interface BackendChannelItemsQuery {
  feedId?: string
  sourceLabel?: string
  anchorUrl?: string
  networkMode?: NetworkMode
  platform?: Platform
  category?: TopicCategory
  limit?: number
  offset?: number
  mutedKeywords?: string[]
  boostKeywords?: string[]
}

export interface BackendChannelPreviewTarget {
  feedId?: string
  platform: Platform
  sourceLabel?: string
}

export interface BackendChannelPreviewsQuery {
  networkMode?: NetworkMode
  channels: BackendChannelPreviewTarget[]
  /** 每个频道返回的标题条数，默认 5，夹在 1–10。 */
  limit?: number
  mutedKeywords?: string[]
  boostKeywords?: string[]
}

export interface BackendChannelPreview {
  feedId?: string
  platform: Platform
  sourceLabel?: string
  items: SourceItem[]
  itemCount: number
  lastUpdatedAt?: string | null
  error?: string
}

export interface BackendChannelPreviewsResult {
  previews: BackendChannelPreview[]
  generatedAt: string
}

export interface BackendReadArticleInput {
  url: string
  title?: string
  fallbackExcerpt?: string
  forceRefresh?: boolean
  /** Read-only plain-text preview, even after expiry. No media blocks, network or re-indexing. Overrides forceRefresh. */
  cacheOnly?: boolean
}

export interface BackendSearchQuery {
  query: string
  category?: TopicCategory
  platform?: Platform
  limit?: number
}

export interface BackendSearchHit {
  sourceLabel?: string
  kind: 'topic' | 'source' | 'article'
  id: string
  topicId?: string
  sourceId?: string
  platform?: Platform
  category?: Exclude<TopicCategory, 'all'>
  title: string
  snippet: string
  url?: string
  updatedAt: string
}
