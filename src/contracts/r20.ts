import type { LibraryKind, LibraryMatch } from './library-match'
import type { TopicCategory } from './glassnews'
import type { TimeBasis } from './glassnews'

export type WebWatchRegion = 'cn' | 'global'
export type WebWatchTimeBasis = 'source-published' | 'unknown'

export interface WebWatchSource {
  id: string
  name: string
  pageUrl: string
  itemSelector: string
  titleSelector: string
  linkSelector: string
  summarySelector: string
  dateSelector: string
  category: TopicCategory
  region: WebWatchRegion
  enabled: boolean
  lastSyncedAt?: string
  lastSuccessAt?: string
  lastError?: string
  consecutiveFailures: number
  cooldownUntil?: string
  itemCount: number
  createdAt: string
  updatedAt: string
}

export interface WebWatchSourceInput {
  id?: string
  name: string
  pageUrl: string
  itemSelector: string
  titleSelector: string
  linkSelector: string
  summarySelector?: string
  dateSelector?: string
  category?: TopicCategory
  region?: WebWatchRegion
  enabled?: boolean
}

export interface SanitizedPreviewNode {
  tag: 'div' | 'article' | 'li' | 'section' | 'a' | 'span' | 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'time' | 'img' | 'ul' | 'ol'
  text?: string
  href?: string
  src?: string
  classNameHint?: string
  candidateIndex?: number
  /** 稳定 CSS 路径，供可视化点选 1/2 点校准回传主进程。 */
  pickerPath?: string
  children: SanitizedPreviewNode[]
}

export interface WebWatchPreviewResult {
  ok: boolean
  pageUrl?: string
  finalUrl?: string
  title?: string
  nodes: SanitizedPreviewNode[]
  itemCount: number
  inferredRecipe?: SelectorRecipe
  strippedCounts: {
    scripts: number
    iframes: number
    forms: number
    eventAttrs: number
    unsafeLinks: number
    metaRefresh: number
  }
  bytes?: number
  error?: string
}

export interface SelectorRecipe {
  version: 1
  pageUrl?: string
  itemSelector: string
  titleSelector: string
  linkSelector: string
  summarySelector: string
  dateSelector: string
  confidence: number
  matchedCount: number
  totalCandidates: number
}

export interface WebWatchSelectorTestItem {
  title: string
  link: string
  summary: string
  date?: string
}

export interface WebWatchSelectorTestResult {
  ok: boolean
  itemSelector: string
  titleSelector: string
  linkSelector: string
  summarySelector: string
  dateSelector: string
  matchedCount: number
  totalCandidates: number
  coverage: number
  items: WebWatchSelectorTestItem[]
  warnings: string[]
  error?: string
}

export type SearchWatchProviderId =
  | 'bing-news-rss'
  | 'google-news-rss'
  | 'custom-rss-template'
  | 'tavily'
  | 'brave'
  | 'deepseek-web'
  | 'custom-search-api'

export interface SearchWatchFeed {
  id: string
  name: string
  query: string
  excludeTerms: string[]
  provider: SearchWatchProviderId
  customTemplateUrl: string
  language: string
  freshnessDays: number
  category: TopicCategory
  region: WebWatchRegion
  enabled: boolean
  dailyQuotaLimit: number
  dailyRequestsUsed: number
  quotaDate: string
  lastSyncedAt?: string
  lastSuccessAt?: string
  lastError?: string
  consecutiveFailures: number
  cooldownUntil?: string
  itemCount: number
  createdAt: string
  updatedAt: string
}

export interface SearchWatchFeedInput {
  id?: string
  name: string
  query: string
  excludeTerms?: string[]
  provider?: SearchWatchProviderId
  customTemplateUrl?: string
  language?: string
  freshnessDays?: number
  category?: TopicCategory
  region?: WebWatchRegion
  enabled?: boolean
  dailyQuotaLimit?: number
}

export interface SearchProviderSettings {
  defaultProvider?: SearchWatchProviderId
  customTemplateUrl?: string
  tavilyEnabled?: boolean
  braveEnabled?: boolean
  deepseekWebEnabled?: boolean
  customSearchEnabled?: boolean
  customSearchEndpoint?: string
}

export interface SearchWatchSyncResult {
  ok: boolean
  feedId: string
  provider: SearchWatchProviderId
  imported: number
  updated: number
  itemCount?: number
  skippedReason?: 'disabled' | 'cooldown' | 'quota_exceeded' | 'missing_api_key'
  error?: string
  quotaRemaining?: number
}

export interface WebWatchSyncResult {
  ok: boolean
  feedId: string
  provider: 'web-watch'
  imported: number
  updated: number
  itemCount?: number
  skippedReason?: 'disabled' | 'cooldown'
  error?: string
}

export type WebWatchSelectorInferResult = WebWatchSelectorTestResult & { recipe?: SelectorRecipe }

export interface SearchApiKeyStatus {
  provider: SearchWatchProviderId
  configured: boolean
  masked?: string
  updatedAt?: string
}

export type CopilotMode = 'local_evidence' | 'byok_grounded'
export type CopilotMessageRole = 'user' | 'assistant' | 'system'
export type CopilotMessageStatus = 'running' | 'completed' | 'failed' | 'aborted'
export type CopilotScopeKind = 'query' | 'selection' | 'topic' | 'article' | 'library' | 'dossier'

export interface CopilotSession {
  id: string
  title: string
  scopeKind: CopilotScopeKind
  scopeEntityId?: string
  scopeUrl?: string
  createdAt: string
  updatedAt: string
  messageCount?: number
}

export interface CopilotCitation {
  /** `S1`..`Sn` citation anchor used in assistant content. */
  id: string
  kind: 'source' | 'revision' | 'highlight' | 'rumor' | 'topic' | 'article' | 'local_doc' | 'dossier'
  title: string
  url?: string
  sourceLabel?: string
  excerpt: string
  topicId?: string
  highlightId?: string
  dossierId?: string
  localDocId?: string
  /** Present on local personal-library evidence, never on model prompts. */
  libraryKind?: LibraryKind
  libraryMatches?: LibraryMatch[]
  observedAt?: string
  publishedAt?: string
  timeBasis?: TimeBasis
  rumorState?: string
}

export interface CopilotMessage {
  id: string
  sessionId: string
  role: CopilotMessageRole
  mode: CopilotMode
  content: string
  citations: CopilotCitation[]
  providerId?: string
  model?: string
  status: CopilotMessageStatus
  tokenBudget: number
  tokensUsed: number
  usageEstimated: boolean
  errorCode?: string
  errorMessage?: string
  createdAt: string
}

export interface CopilotTimelineEntry {
  at: string
  label: string
  detail: string
  citationId?: string
}

export interface LibraryQaResult {
  query: string
  answer: string
  citations: CopilotCitation[]
  timeline: CopilotTimelineEntry[]
  caveats: string[]
  hasRumorRisk: boolean
  hasUnknownTime: boolean
  generatedAt: string
}

export interface CopilotAskInput {
  query: string
  sessionId?: string
  scopeKind?: CopilotScopeKind
  scopeEntityId?: string
  scopeUrl?: string
  selectionText?: string
  mode?: CopilotMode
  providerId?: string
}

export interface CopilotAskResult {
  ok: boolean
  session?: CopilotSession
  userMessage?: CopilotMessage
  assistantMessage?: CopilotMessage
  localResult?: LibraryQaResult
  errorCode?: string
  errorMessage?: string
}

export interface CopilotLocalAskResult {
  ok: boolean
  session: CopilotSession
  message: CopilotMessage
  result: LibraryQaResult
}

export type BroadsheetTtsEngine = 'system' | 'local-tts' | 'openai-tts' | 'edge-online'

export interface BroadsheetTtsSettings {
  enabled?: boolean
  engine?: BroadsheetTtsEngine
  /** Playback rate 0.8 - 2.0 */
  rate?: number
  localBaseUrl?: string
  localVoice?: string
  localModel?: string
  allowLanLocalTts?: boolean
  cloudBaseUrl?: string
  cloudVoice?: string
  cloudModel?: string
  edgeVoice?: string
  /** Edge 在线语音默认关闭；仅显式开启时才尝试，失败自动回退系统语音。 */
  edgeOnlineEnabled?: boolean
  autoHighlight?: boolean
  hasLocalKeyConfigured?: boolean
  hasCloudKeyConfigured?: boolean
}

export interface TtsSynthesizeRequest {
  text: string
  engine?: BroadsheetTtsEngine
  rate?: number
  voice?: string
  model?: string
}

export interface TtsSynthesizeResult {
  ok: boolean
  engine: BroadsheetTtsEngine
  audioBase64?: string
  mimeType?: string
  fallbackEngine?: BroadsheetTtsEngine
  fallbackReason?: string
  error?: string
  truncated?: boolean
  latencyMs?: number
}

export interface TtsTestRequest {
  engine?: BroadsheetTtsEngine
  baseUrl?: string
  allowLanLocalTts?: boolean
}

export interface TtsTestResult {
  ok: boolean
  engine: BroadsheetTtsEngine
  latencyMs: number
  fallbackEngine?: BroadsheetTtsEngine
  error?: string
}

export type TtsKeyScope = 'local' | 'cloud'
export type SearchKeyProvider = 'tavily' | 'brave' | 'deepseek-web' | 'custom-search-api'

export interface SecretSaveResult {
  ok: boolean
  masked?: string
  error?: string
}

export type CoverageLensDimension =
  | 'primary'
  | 'cn_mainstream'
  | 'cn_social'
  | 'tech_dev'
  | 'global_media'

export interface CoverageLensBucket {
  dimension: CoverageLensDimension
  label: string
  count: number
  share: number
  outlets: string[]
}

export interface CoverageLensResult {
  topicId: string
  independentSourceCount: number
  collapsedReprintCount: number
  buckets: CoverageLensBucket[]
  coveredDimensions: CoverageLensDimension[]
  missingDimensions: CoverageLensDimension[]
  blindspots: string[]
  neutralityNote: string
  generatedAt: string
}

export type ShortcutActionId =
  | 'openCopilot'
  | 'openPalette'
  | 'toggleTts'
  | 'nextTab'
  | 'closeTab'
  | 'toggleFind'
  | 'toggleSpotlight'
  | 'openQuickCapture'
  | 'cycleSplit'

export type EditorialShortcutActionId = 'scrollToTop' | 'toggleDiscussions'

export type KeymapSettings = Partial<Record<ShortcutActionId | EditorialShortcutActionId, string>>

export interface ReaderTabState {
  id: string
  sourceId: string
  url: string
  title: string
  sourceLabel?: string
  openedAt: string
}

export type R20TopicCoverageResult = CoverageLensResult

export interface R20WebWatchBridge {
  list: () => Promise<WebWatchSource[]>
  create: (input: WebWatchSourceInput) => Promise<{ ok: boolean; source?: WebWatchSource; error?: string }>
  update: (id: string, patch: Partial<WebWatchSourceInput>) => Promise<{ ok: boolean; source?: WebWatchSource; error?: string }>
  remove: (id: string) => Promise<{ ok: boolean }>
  preview: (pageUrl: string) => Promise<WebWatchPreviewResult>
  testSelectors: (input: {
    pageUrl: string
    itemSelector: string
    titleSelector: string
    linkSelector: string
    summarySelector?: string
    dateSelector?: string
  }) => Promise<WebWatchSelectorTestResult>
  inferSelectors: (input: { pageUrl: string; pointPaths: string[] }) => Promise<WebWatchSelectorInferResult>
  syncNow: (id: string) => Promise<WebWatchSyncResult>
}

export interface R20SearchWatchBridge {
  list: () => Promise<SearchWatchFeed[]>
  create: (input: SearchWatchFeedInput) => Promise<{ ok: boolean; feed?: SearchWatchFeed; error?: string }>
  update: (id: string, patch: Partial<SearchWatchFeedInput>) => Promise<{ ok: boolean; feed?: SearchWatchFeed; error?: string }>
  remove: (id: string) => Promise<{ ok: boolean }>
  syncNow: (id: string) => Promise<SearchWatchSyncResult>
  saveApiKey: (provider: SearchKeyProvider, apiKey: string) => Promise<SecretSaveResult>
  deleteApiKey: (provider: SearchKeyProvider) => Promise<{ ok: boolean }>
  listApiKeyStatus: () => Promise<SearchApiKeyStatus[]>
}

export interface R20CopilotBridge {
  listSessions: () => Promise<CopilotSession[]>
  listMessages: (sessionId: string) => Promise<CopilotMessage[]>
  deleteSession: (sessionId: string) => Promise<{ ok: boolean }>
  askLocal: (input: CopilotAskInput) => Promise<CopilotLocalAskResult>
  askGrounded: (input: CopilotAskInput) => Promise<CopilotAskResult>
  abort: (sessionId?: string) => Promise<{ ok: boolean }>
  getTopicCoverage: (topicId: string) => Promise<CoverageLensResult | null>
}

export interface R20TtsBridge {
  synthesize: (request: TtsSynthesizeRequest) => Promise<TtsSynthesizeResult>
  testConnection: (request?: TtsTestRequest) => Promise<TtsTestResult>
  saveApiKey: (scope: TtsKeyScope, apiKey: string) => Promise<SecretSaveResult>
  deleteApiKey: (scope: TtsKeyScope) => Promise<{ ok: boolean }>
  getStatus: () => Promise<{ hasLocalKeyConfigured: boolean; hasCloudKeyConfigured: boolean }>
}

export interface ReaderWebFindOptions {
  forward?: boolean
  findNext?: boolean
}

export interface ReaderWebFindResult {
  requestId: number
  activeMatchOrdinal: number
  matches: number
  finalUpdate: boolean
}

export interface R20Bridge {
  webWatch: R20WebWatchBridge
  searchWatch: R20SearchWatchBridge
  copilot: R20CopilotBridge
  tts: R20TtsBridge
}

export const SEARCH_WATCH_ZERO_KEY_PROVIDERS: readonly SearchWatchProviderId[] = [
  'bing-news-rss',
  'google-news-rss',
  'custom-rss-template',
]

export const SEARCH_WATCH_BYOK_PROVIDERS: readonly SearchWatchProviderId[] = [
  'tavily',
  'brave',
  'deepseek-web',
  'custom-search-api',
]

export function isSearchWatchProviderId(value: unknown): value is SearchWatchProviderId {
  return (
    typeof value === 'string' &&
    (SEARCH_WATCH_ZERO_KEY_PROVIDERS as readonly string[]).includes(value) ||
    (typeof value === 'string' && (SEARCH_WATCH_BYOK_PROVIDERS as readonly string[]).includes(value))
  )
}
