import type {
  ArticleBlock,
  ArticleContentSource,
  ArticleDocument,
  BackendAdapterSyncResult,
  BackendCaptureInput,
  BackendCaptureResult,
  BackendChangeRecord,
  BackendChannelItemsQuery,
  BackendChannelPreviewsQuery,
  BackendChannelPreviewsResult,
  BackendDebateInput,
  BackendDebateResult,
  BackendDebateRun,
  BackendImageProxyResult,
  BackendReadArticleInput,
  BackendSearchHit,
  BackendSearchQuery,
  BackendSnapshotRecord,
  BackendSyncAllOptions,
  BackendSyncAllResult,
  BackendSyncResult,
  BackendSyncStatus,
  BackendTopicDetail,
  BackendTopicRefreshResult,
  FeedSubscription,
  ReaderWebBilingualEngine,
  ReaderWebBounds,
  ReaderWebState,
  SourceAdapterStatus,
} from '@/contracts/backend'
import type {
  AiEntityTag,
  CultureSubTag,
  NetworkMode,
  Platform,
  PlatformStance,
  RegionTag,
  SentimentPolarity,
  SourceItem,
  TimeBasis,
  TopicCategory,
  TopicCluster,
} from '@/contracts/glassnews'
import type { BurstRadarOptions, BurstRadarSnapshot, TopicTimelineResult } from '@/contracts/lifecycle'
import type {
  AlertBatchEvent,
  AlertItem,
  ArticleHighlight,
  CreateHighlightInput,
  DailyBriefing,
  DailyBriefingSummary,
  OfflineMediaStats,
  OfflineSnapshotResult,
  ReadingProgress,
  SaveReadingProgressInput,
  SearchDocKind,
  SearchIndexStats,
  SearchQueryInput,
  SearchQueryResult,
  UpdateHighlightInput,
  VaultDirectoryPickResult,
  VaultExportRequest,
  VaultExportResult,
} from '@/contracts/r8'
import type {
  BackendSwarmInput,
  BackendSwarmInterviewInput,
  BackendSwarmInterviewResult,
  BackendSwarmResult,
  BackendSwarmRun,
  SwarmInterviewRecord,
  SwarmProgressEvent,
} from '@/contracts/swarm'
import type {
  TranslationBatchRequest,
  TranslationBatchResponse,
  TranslationCacheStoreV1,
  TranslationErrorCode,
} from '@/contracts/translation'
import type {
  EvidenceReference,
  FrontPageEntry,
  FrontPageOverview,
  FrontPageReason,
  FrontPageReasonKind,
  ReportDifference,
} from '@/contracts/front-page'
import type {
  GitHubReadme,
  GitHubRelease,
  GitHubRepo,
  GitHubRequest,
  GitHubResponse,
} from '@/contracts/github'
import type {
  RumorDomain,
  RumorEvidenceQuote,
  RumorListResult,
  RumorState,
  TopicProvenancePacket,
  TopicRumorItem,
} from '@/contracts/provenance'
import type {
  EntityProfileResult,
  LocalImportedDoc,
  LocalImportedDocMeta,
  ReadingHistoryListResult,
  ReadingHistoryMutationResult,
  ReadingHistoryRecordResult,
  SavedSearch,
  SavedSearchMutationResult,
  TopicCurationOverride,
  TopicCurationResult,
} from '@/contracts/r23'
import type {
  ArticleCommentsResult,
  TopicDiscussionsResult,
} from '@/contracts/r22'
import type {
  CopilotLocalAskResult,
  CopilotMessage,
  CopilotSession,
  CoverageLensResult,
  SecretSaveResult,
  TtsSynthesizeResult,
  TtsTestResult,
} from '@/contracts/r20'
import type {
  AudioPlaybackState,
  BroadsheetHtmlResult,
  BroadsheetPdfResult,
} from '@/contracts/r21'
import type {
  DossierDraftRecord,
  DossierEvidencePacket,
  DossierItem,
  DossierSummary,
  SiyuanExportResult,
  SiyuanNotebook,
  SiyuanTestResult,
  TopicDossier,
} from '@/contracts/dossier'
import type {
  LanTransferGnxferExportResult,
  LanTransferGnxferImportResult,
  LanTransferSessionInfo,
  LanTransferStartResult,
} from '@/contracts/lan-transfer'
import type { BackupExportResult, BackupImportResult } from '@/env'
import type { ReclusterRecentResult } from '@/contracts/r9'
import type { WorkspaceV1 } from '@/contracts/workspace'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { migrateSettings } from '@/settings/defaults'
import { unavailableConnectivity, unavailableSourceProbe } from './source-health-fallback'
import { setActiveDesktopBridge } from './desktop-bridge'
import {
  commands,
  events,
  tauriEvents,
  type ArticleBlockDto_Serialize,
  type ArticleDocumentDto_Serialize,
  type EvidenceReferenceDto_Serialize,
  type FrontPageEntryDto_Serialize,
  type FrontPageOverviewDto_Serialize,
  type FrontPageReasonDto_Serialize,
  type ReaderWebStateDto_Serialize,
  type ReportDifferenceDto_Serialize,
  type RumorEvidenceQuoteDto_Serialize,
  type SourceAdapterStatusDto_Serialize,
  type SourceItemDto_Serialize,
  type TopicClusterDto_Serialize,
  type TopicCurationOverrideDto_Serialize,
  type TopicCurationResultDto_Serialize,
  type TopicRumorItemDto_Serialize,
} from './tauri-bindings'
import type {
  GlassNewsDesktopBridge,
  PlatformAdapter,
  PlatformCredentialSummary,
} from './types'
import { tr } from '@/i18n/runtime'

const m1NotEnabled = () => tr('common.theCurrentOperatingEnvironmentDoes')
const SYNC_SETTINGS_CACHE_KEY = 'glassnews.rust.settings.v1'
const TRANSLATION_CACHE_KEY = 'glassnews.rust.translations.v1'

function toPlatform(raw: string): Platform {
  return raw as Platform
}

function toCategory(raw: string | null | undefined): Exclude<TopicCategory, 'all'> {
  switch (raw) {
    case 'ai':
    case 'hot':
    case 'tech':
    case 'finance':
    case 'society':
    case 'culture':
    case 'sports':
      return raw
    default:
      return 'hot'
  }
}

function toRegion(raw: string): RegionTag {
  if (raw === 'cn' || raw === 'en' || raw === 'global') return raw
  return 'cn'
}

function toSentiment(raw: string): SentimentPolarity {
  if (raw === 'positive' || raw === 'negative' || raw === 'mixed' || raw === 'neutral') return raw
  return 'neutral'
}

function toTimeBasis(raw: string): TimeBasis {
  if (raw === 'source-published' || raw === 'source-updated' || raw === 'unknown') return raw
  return 'unknown'
}

function toNetworkMode(raw: string | null | undefined): NetworkMode {
  return raw === 'global' ? 'global' : 'cn-direct'
}

function mapSourceItem(dto: SourceItemDto_Serialize): SourceItem {
  return {
    id: dto.id,
    platform: toPlatform(dto.platform),
    sourceLabel: dto.sourceLabel ?? undefined,
    region: toRegion(dto.region),
    title: dto.title,
    excerpt: dto.excerpt,
    url: dto.url,
    authorHandle: dto.authorHandle ?? undefined,
    publishedAt: dto.publishedAt,
    timeBasis: toTimeBasis(dto.timeBasis),
    capturedAt: dto.capturedAt ?? undefined,
    engagementScore: dto.engagementScore ?? 0,
    sentiment: toSentiment(dto.sentiment),
    category: dto.category ? toCategory(dto.category) : undefined,
    isAiRelated: dto.isAiRelated,
    aiTags: dto.aiTags as AiEntityTag[],
    cultureTags: dto.cultureTags as CultureSubTag[],
    sourceRank: dto.sourceRank ?? undefined,
    bestRank: dto.bestRank ?? undefined,
    prevRank: dto.prevRank ?? undefined,
    networkTier: dto.networkTier ? toNetworkMode(dto.networkTier) : 'cn-direct',
    articleCached: dto.articleCached,
    externalItemId: dto.externalItemId ?? undefined,
  }
}

function mapTopicCluster(dto: TopicClusterDto_Serialize): TopicCluster {
  const mapStances = (rows: TopicClusterDto_Serialize['cnStances']): PlatformStance[] =>
    rows.map((row) => ({
      sourceLabel: row.sourceLabel ?? undefined,
      platform: toPlatform(row.platform),
      region: toRegion(row.region),
      sentimentScore: row.sentimentScore ?? 0,
      heatShare: row.heatShare ?? 0,
      stanceSummary: row.stanceSummary,
      representativeQuotes: row.representativeQuotes,
    }))

  return {
    id: dto.id,
    headline: dto.headline,
    neutralSummary: dto.neutralSummary,
    category: dto.category ? toCategory(dto.category) : undefined,
    isAiRelated: dto.isAiRelated,
    aiTags: dto.aiTags as AiEntityTag[],
    cultureTags: dto.cultureTags as CultureSubTag[],
    tags: dto.tags,
    heatIndex: dto.heatIndex ?? 0,
    temperatureGapScore: dto.temperatureGapScore ?? 0,
    temperatureGapLabel: dto.temperatureGapLabel,
    sparkline24h: dto.sparkline24h.map((n) => n ?? 0),
    cnStances: mapStances(dto.cnStances),
    enStances: mapStances(dto.enStances),
    sources: dto.sources.map(mapSourceItem),
    hasDebate: dto.hasDebate,
    hasSwarm: dto.hasSwarm,
    platformCount: dto.platformCount,
    updatedAt: dto.updatedAt,
  }
}

function mapAdapterStatus(dto: SourceAdapterStatusDto_Serialize): SourceAdapterStatus {
  return {
    adapterId: toPlatform(dto.adapterId),
    label: dto.label,
    networkTier: toNetworkMode(dto.networkTier),
    defaultCategory: toCategory(dto.defaultCategory),
    enabled: dto.enabled,
    hasFullText: dto.hasFullText,
    lastSyncedAt: dto.lastSyncedAt ?? undefined,
    lastSuccessAt: dto.lastSuccessAt ?? undefined,
    lastError: dto.lastError ?? undefined,
    consecutiveFailures: dto.consecutiveFailures,
    itemCount: dto.itemCount,
    lastLatencyMs: dto.lastLatencyMs ?? undefined,
    lastHttpStatus: dto.lastHttpStatus ?? undefined,
    errorKind: (dto.errorKind ?? undefined) as SourceAdapterStatus['errorKind'],
  }
}

function mapArticleBlock(block: ArticleBlockDto_Serialize): ArticleBlock {
  switch (block.type) {
    case 'heading':
      return { type: 'heading', level: block.level <= 2 ? 2 : 3, text: block.text }
    case 'paragraph':
      return { type: 'paragraph', text: block.text }
    case 'blockquote':
      return { type: 'blockquote', text: block.text }
    case 'list':
      return { type: 'list', ordered: block.ordered, items: block.items }
    case 'code':
      return { type: 'code', text: block.text }
    case 'image':
      return {
        type: 'image',
        proxyUrl: block.proxyUrl,
        alt: block.alt ?? undefined,
        originalUrl: block.originalUrl,
      }
  }
}

function mapArticleDocument(dto: ArticleDocumentDto_Serialize): ArticleDocument {
  const status: ArticleDocument['status'] =
    dto.status === 'ok' || dto.status === 'login_wall' || dto.status === 'failed'
      ? dto.status
      : 'failed'
  const contentSource = (dto.contentSource ?? undefined) as ArticleContentSource | undefined
  return {
    urlHash: dto.urlHash,
    url: dto.url,
    status,
    contentSource,
    title: dto.title,
    byline: dto.byline ?? undefined,
    siteName: dto.siteName ?? undefined,
    publishedAt: dto.publishedAt ?? undefined,
    blocks: dto.blocks.map(mapArticleBlock),
    plainText: dto.plainText,
    fallbackExcerpt: dto.fallbackExcerpt ?? undefined,
    error: dto.error ?? undefined,
    fetchedAt: dto.fetchedAt,
  }
}

function mapReaderWebState(
  dto: ReaderWebStateDto_Serialize,
  engine: ReaderWebBilingualEngine = 'free-direct',
): ReaderWebState {
  return {
    visible: dto.visible,
    url: dto.url,
    title: dto.title,
    loading: dto.loading,
    canGoBack: dto.canGoBack,
    canGoForward: dto.canGoForward,
    audible: dto.audible,
    muted: dto.muted,
    bilingual: {
      active: false,
      status: 'idle',
      engine,
      targetLang: 'zh-CN',
      translated: 0,
      pending: 0,
      total: 0,
    },
    error: dto.error ?? undefined,
  }
}

function mapSearchKind(raw: string): SearchDocKind {
  switch (raw) {
    case 'topic':
    case 'source':
    case 'article':
    case 'saved':
    case 'highlight':
    case 'github':
    case 'debate':
    case 'dossier':
    case 'rumor':
    case 'weekly_review':
    case 'directory':
    case 'comment':
    case 'local_doc':
    case 'reading_history':
      return raw
    default:
      return 'source'
  }
}

function toTranslationErrorCode(raw: string | null | undefined): TranslationErrorCode {
  switch (raw) {
    case 'missing_credential':
    case 'auth_failed':
    case 'rate_limited':
    case 'network_error':
    case 'cors_blocked':
    case 'desktop_only':
    case 'parse_error':
    case 'aborted':
    case 'invalid_request':
      return raw
    default:
      return 'network_error'
  }
}

function emptyByKind(): Record<SearchDocKind, number> {
  return {
    topic: 0,
    source: 0,
    article: 0,
    saved: 0,
    highlight: 0,
    github: 0,
    debate: 0,
    dossier: 0,
    rumor: 0,
    weekly_review: 0,
    directory: 0,
    comment: 0,
    local_doc: 0,
    reading_history: 0,
  }
}

function parseJsonSafe<T>(raw: string | null | undefined): T | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function mapEvidenceReference(dto: EvidenceReferenceDto_Serialize): EvidenceReference {
  return {
    revisionId: dto.revisionId,
    sourceId: dto.sourceId,
    label: dto.label,
    url: dto.url,
    title: dto.title,
    excerpt: dto.excerpt,
    observedAt: dto.observedAt,
    publishedAt: dto.publishedAt ?? undefined,
    timeBasis: toTimeBasis(dto.timeBasis),
    snippet: dto.snippet,
    value: dto.value,
  }
}

function mapReportDifference(dto: ReportDifferenceDto_Serialize): ReportDifference {
  const kind: ReportDifference['kind'] =
    dto.kind === 'number' || dto.kind === 'date' || dto.kind === 'status' ? dto.kind : 'status'
  return {
    id: dto.id,
    topicId: dto.topicId,
    kind,
    key: dto.key,
    before: mapEvidenceReference(dto.before),
    after: mapEvidenceReference(dto.after),
    sameSource: dto.sameSource,
    observedAt: dto.observedAt,
  }
}

function mapFrontPageReason(dto: FrontPageReasonDto_Serialize): FrontPageReason {
  return {
    kind: dto.kind as FrontPageReasonKind,
    count: dto.count ?? undefined,
    rank: dto.rank ?? undefined,
    delta: dto.delta ?? undefined,
  }
}

function mapFrontPageEntry(dto: FrontPageEntryDto_Serialize): FrontPageEntry {
  return {
    kind: dto.kind === 'change' ? 'change' : 'headline',
    topicId: dto.topicId,
    headline: dto.headline,
    category: dto.category ? toCategory(dto.category) : undefined,
    version: dto.version,
    latestObservedAt: dto.latestObservedAt,
    reasons: dto.reasons.map(mapFrontPageReason),
    difference: dto.difference ? mapReportDifference(dto.difference) : undefined,
  }
}

function mapFrontPageOverview(dto: FrontPageOverviewDto_Serialize): FrontPageOverview {
  return {
    generatedAt: dto.generatedAt,
    hasHistory: dto.hasHistory,
    headlines: dto.headlines.map(mapFrontPageEntry),
    changes: dto.changes.map(mapFrontPageEntry),
    coverage: {
      windowHours: dto.coverage.windowHours,
      successfulBoards: dto.coverage.successfulBoards,
      failedBoards: dto.coverage.failedBoards,
      lastSuccessfulAt: dto.coverage.lastSuccessfulAt ?? undefined,
      partial: dto.coverage.partial,
      stale: dto.coverage.stale,
    },
  }
}

function toRumorDomain(raw: string): RumorDomain {
  switch (raw) {
    case 'tech-ai':
    case 'finance-biz':
    case 'society':
    case 'ent-gossip':
    case 'sports':
    case 'general':
      return raw
    default:
      return 'general'
  }
}

function toRumorState(raw: string): RumorState {
  switch (raw) {
    case 'none':
    case 'unverified':
    case 'confirmed':
    case 'debunked':
    case 'disputed':
    case 'market_signal':
      return raw
    default:
      return 'none'
  }
}

function mapRumorQuote(dto: RumorEvidenceQuoteDto_Serialize): RumorEvidenceQuote {
  return {
    sourceId: dto.sourceId,
    label: dto.label,
    platform: dto.platform,
    url: dto.url,
    title: dto.title,
    snippet: dto.snippet,
    observedAt: dto.observedAt,
    publishedAt: dto.publishedAt ?? undefined,
    timeBasis: toTimeBasis(dto.timeBasis),
  }
}

function mapTopicRumorItem(dto: TopicRumorItemDto_Serialize): TopicRumorItem {
  return {
    topicId: dto.topicId,
    headline: dto.headline,
    summary: dto.summary,
    category: dto.category,
    rumorDomain: toRumorDomain(dto.rumorDomain),
    autoState: toRumorState(dto.autoState),
    effectiveState: toRumorState(dto.effectiveState),
    userOverrideState: dto.userOverrideState ? toRumorState(dto.userOverrideState) : undefined,
    userOverrideNote: dto.userOverrideNote ?? undefined,
    userOverrideAt: dto.userOverrideAt ?? undefined,
    independentSourceCount: dto.independentSourceCount,
    totalSourceCount: dto.totalSourceCount,
    reprintCollapsedCount: dto.reprintCollapsedCount,
    beforeEvidence: dto.beforeEvidence ? mapRumorQuote(dto.beforeEvidence) : undefined,
    afterEvidence: dto.afterEvidence ? mapRumorQuote(dto.afterEvidence) : undefined,
    transitionedAt: dto.transitionedAt ?? undefined,
    updatedAt: dto.updatedAt,
    topUrl: dto.topUrl ?? undefined,
    topSourceLabel: dto.topSourceLabel ?? undefined,
  }
}

function mapTopicCurationOverride(dto: TopicCurationOverrideDto_Serialize): TopicCurationOverride {
  return {
    id: dto.id,
    kind: dto.kind === 'split' ? 'split' : 'merge',
    sourceId: dto.sourceId ?? undefined,
    fromTopicId: dto.fromTopicId,
    toTopicId: dto.toTopicId,
    reason: dto.reason,
    active: dto.active,
    createdAt: dto.createdAt,
    revertedAt: dto.revertedAt ?? undefined,
  }
}

function mapTopicCurationResult(dto: TopicCurationResultDto_Serialize): TopicCurationResult {
  return {
    ok: dto.ok,
    override: dto.override ? mapTopicCurationOverride(dto.override) : undefined,
    topicId: dto.topicId ?? undefined,
    createdTopicId: dto.createdTopicId ?? undefined,
    error: dto.error ?? undefined,
  }
}

function toGitHubState(raw: string): 'cache' | 'live' | 'fallback' | 'stale' | 'error' {
  switch (raw) {
    case 'cache':
    case 'live':
    case 'fallback':
    case 'stale':
      return raw
    default:
      return 'error'
  }
}

async function handleGitHubRequest(request: GitHubRequest): Promise<GitHubResponse> {
  switch (request.op) {
    case 'list': {
      const res = await commands.githubListRepos({
        board: request.query.board,
        period: request.query.period,
        days: request.query.days,
        language: request.query.language,
        topic: request.query.topic,
        keyword: request.query.keyword,
        minStars: request.query.minStars,
        hideGuides: request.query.hideGuides,
      })
      return {
        data: parseJsonSafe<GitHubRepo[]>(res.payloadJson),
        fetchedAt: res.fetchedAt ?? undefined,
        state: toGitHubState(res.state),
        message: res.message ?? undefined,
      }
    }
    case 'readme': {
      const res = await commands.githubGetReadme(request.repo.name, request.repo.branch ?? null)
      return {
        data: parseJsonSafe<GitHubReadme>(res.payloadJson),
        fetchedAt: res.fetchedAt ?? undefined,
        state: toGitHubState(res.state),
        message: res.message ?? undefined,
      }
    }
    case 'releases': {
      const res = await commands.githubGetReleases(request.repo.name)
      return {
        data: parseJsonSafe<GitHubRelease[]>(res.payloadJson),
        fetchedAt: res.fetchedAt ?? undefined,
        state: toGitHubState(res.state),
        message: res.message ?? undefined,
      }
    }
    case 'metadata':
      return {
        data: request.repo,
        state: 'cache',
      }
    case 'tracks':
      return []
    case 'save-track':
      return {
        repo: request.repo,
        tags: request.tags ?? [],
        note: request.note ?? '',
        stars: [],
        unread: [],
      }
    case 'remove-track':
    case 'acknowledge':
    case 'brief':
      return null
    case 'refresh-track':
      return { data: null, state: 'error', message: m1NotEnabled() }
  }
}

export function createTauriPlatformAdapter(): PlatformAdapter {
  let currentReaderUrl = ''
  let currentReaderBounds: ReaderWebBounds | null = null
  let currentReaderMuted = false
  let lastReaderState: ReaderWebState = {
    visible: false,
    url: '',
    title: '',
    loading: false,
    canGoBack: false,
    canGoForward: false,
    audible: false,
    muted: false,
    bilingual: {
      active: false,
      status: 'idle',
      engine: 'free-direct',
      targetLang: 'zh-CN',
      translated: 0,
      pending: 0,
      total: 0,
    },
  }

  const readerWebApi: NonNullable<NonNullable<PlatformAdapter['desktop']>['readerWeb']> = {
    async open(url: string, bounds: ReaderWebBounds): Promise<ReaderWebState> {
      currentReaderUrl = url
      currentReaderBounds = bounds
      const dto = await commands.setReaderWebviewUrl(url, bounds)
      lastReaderState = mapReaderWebState(dto)
      currentReaderMuted = dto.muted
      return lastReaderState
    },
    async setBounds(bounds: ReaderWebBounds): Promise<boolean> {
      currentReaderBounds = bounds
      return commands.setReaderWebviewBounds(bounds)
    },
    async setVisible(visible: boolean): Promise<boolean> {
      const next = await commands.setReaderWebviewVisible(visible)
      lastReaderState = { ...lastReaderState, visible: next }
      return next
    },
    async close(): Promise<boolean> {
      const ok = await commands.closeReaderWebview()
      lastReaderState = { ...lastReaderState, visible: false, loading: false }
      return ok
    },
    async reload(): Promise<boolean> {
      if (!currentReaderUrl) return false
      const dto = await commands.setReaderWebviewUrl(currentReaderUrl, currentReaderBounds)
      lastReaderState = mapReaderWebState(dto)
      return true
    },
    async goBack(): Promise<boolean> {
      return commands.readerWebviewGoBack()
    },
    async goForward(): Promise<boolean> {
      return commands.readerWebviewGoForward()
    },
    async clearSession(): Promise<boolean> {
      const ok = await commands.clearReaderWebviewSession()
      currentReaderUrl = ''
      currentReaderMuted = false
      lastReaderState = { ...lastReaderState, visible: false, url: '', title: '', muted: false }
      return ok
    },
    async toggleMute(): Promise<boolean> {
      const next = await commands.setReaderWebviewMuted(!currentReaderMuted)
      currentReaderMuted = next
      lastReaderState = { ...lastReaderState, muted: next }
      return next
    },
    async bilingualToggle(): Promise<ReaderWebState> {
      const nextActive = !lastReaderState.bilingual.active
      const cachedSettings = adapter.settings.loadSyncCache()
      const targetLang = cachedSettings?.translation?.targetLang ?? 'zh-CN'
      const dto = await commands.readerWebviewBilingualToggle(nextActive, targetLang)
      const mapped = mapReaderWebState(dto, lastReaderState.bilingual.engine)
      lastReaderState = {
        ...mapped,
        bilingual: {
          ...mapped.bilingual,
          active: nextActive,
          status: nextActive ? 'complete' : 'idle',
          targetLang,
        },
      }
      return lastReaderState
    },
    async switchBilingualEngine(engine: ReaderWebBilingualEngine): Promise<ReaderWebState> {
      lastReaderState = {
        ...lastReaderState,
        bilingual: { ...lastReaderState.bilingual, engine },
      }
      if (lastReaderState.bilingual.active) {
        const cachedSettings = adapter.settings.loadSyncCache()
        const targetLang = cachedSettings?.translation?.targetLang ?? 'zh-CN'
        const dto = await commands.readerWebviewBilingualToggle(true, targetLang)
        const mapped = mapReaderWebState(dto, engine)
        lastReaderState = {
          ...mapped,
          bilingual: { ...mapped.bilingual, active: true, status: 'complete', engine, targetLang },
        }
      }
      return lastReaderState
    },
    async restoreBilingual(): Promise<ReaderWebState> {
      const dto = await commands.readerWebviewBilingualRestore()
      lastReaderState = mapReaderWebState(dto, lastReaderState.bilingual.engine)
      return lastReaderState
    },
    async findInPage(query: string, options?: { forward?: boolean; findNext?: boolean }): Promise<number> {
      return commands.readerWebviewFindInPage(query, options?.forward ?? true)
    },
    async stopFind(): Promise<boolean> {
      return commands.readerWebviewStopFind()
    },
    async scrollToTop(smooth?: boolean): Promise<boolean> {
      return commands.readerWebviewScrollToTop(smooth ?? true)
    },
    onFindResult(): () => void {
      return () => {}
    },
    onState(callback: (state: ReaderWebState) => void): () => void {
      let active = true
      let unlisten: (() => void) | null = null
      void events.readerWebStateEvent
        .listen((ev) => {
          if (!active) return
          const mapped = mapReaderWebState(ev.payload.state)
          lastReaderState = mapped
          currentReaderMuted = mapped.muted
          callback(mapped)
        })
        .then((fn) => {
          if (active) unlisten = fn
          else fn()
        })
        .catch(() => {})
      return () => {
        active = false
        unlisten?.()
      }
    },
  }

  const adapter: PlatformAdapter = {
    runtime: 'tauri',
    storageBackend: 'tauri-ipc',
    capabilities: {
      hasWindowControls: true,
      hasGlobalShortcut: false,
      hasLocalOllamaProbe: false,
      hasLiquidGlass: true,
      hasNativeSecureStorage: true,
      hasNativeNotifications: false,
      hasEmbeddedWebView: true,
    },
    workspace: {
      async load(): Promise<WorkspaceV1 | null> {
        const raw = await commands.getWorkspace()
        if (!raw) return null
        try {
          return JSON.parse(raw) as WorkspaceV1
        } catch {
          return null
        }
      },
      async save(data: WorkspaceV1): Promise<void> {
        const ok = await commands.saveWorkspace(JSON.stringify(data))
        if (!ok) throw new Error(tr('common.failedToSaveWorkbench'))
      },
      async reset(): Promise<void> {
        await commands.resetWorkspace()
      },
    },
    readState: {
      async list(): Promise<string[]> {
        return commands.getReadIds(null)
      },
      async markRead(keys: string[]): Promise<string[]> {
        if (keys.length === 0) return []
        return commands.markRead(keys, 'article')
      },
      async markUnread(keys: string[]): Promise<string[]> {
        if (keys.length === 0) return []
        return commands.markUnread(keys)
      },
    },
    highlights: {
      async list(filter): Promise<ArticleHighlight[]> {
        const res = await commands.listHighlightsCmd(filter ? JSON.stringify(filter) : null)
        return parseJsonSafe<ArticleHighlight[]>(res.payloadJson) ?? []
      },
      async create(input: CreateHighlightInput): Promise<ArticleHighlight> {
        const res = await commands.createHighlightCmd(JSON.stringify(input))
        const parsed = parseJsonSafe<ArticleHighlight>(res.payloadJson)
        if (!parsed) throw new Error(m1NotEnabled())
        return parsed
      },
      async update(input: UpdateHighlightInput): Promise<ArticleHighlight | null> {
        const res = await commands.updateHighlightCmd(JSON.stringify(input))
        return parseJsonSafe<ArticleHighlight>(res.payloadJson)
      },
      async remove(id: string): Promise<boolean> {
        return commands.deleteHighlightCmd(id)
      },
    },
    readingProgress: {
      async get(articleUrl: string): Promise<ReadingProgress | null> {
        const res = await commands.getReadingProgressCmd(articleUrl)
        return parseJsonSafe<ReadingProgress>(res.payloadJson)
      },
      async save(input: SaveReadingProgressInput): Promise<ReadingProgress | null> {
        const res = await commands.saveReadingProgressCmd(
          input.articleUrl,
          input.scrollRatio,
          input.blockIndex,
          input.scrollTop,
        )
        return parseJsonSafe<ReadingProgress>(res.payloadJson)
      },
      async list(limit?: number): Promise<ReadingProgress[]> {
        const res = await commands.listReadingProgressCmd(limit ?? null)
        return parseJsonSafe<ReadingProgress[]>(res.payloadJson) ?? []
      },
    },
    offlineMedia: {
      async cacheArticle(input: BackendReadArticleInput): Promise<OfflineSnapshotResult> {
        const res = await commands.offlineCacheArticleCmd({
          url: input.url,
          title: input.title ?? null,
          fallbackExcerpt: input.fallbackExcerpt ?? null,
          forceRefresh: input.forceRefresh ?? null,
          cacheOnly: input.cacheOnly ?? null,
        })
        return (
          parseJsonSafe<OfflineSnapshotResult>(res.payloadJson) ?? {
            ok: false,
            articleUrl: input.url,
            normalizedUrl: input.url,
            pinned: false,
            mediaCount: 0,
            mediaBytes: 0,
          }
        )
      },
      async cacheBatch(inputs: BackendReadArticleInput[]): Promise<OfflineSnapshotResult[]> {
        return Promise.all(inputs.map((item) => this.cacheArticle(item)))
      },
      async unpinArticle(articleUrl: string): Promise<boolean> {
        return commands.offlineUnpinArticleCmd(articleUrl)
      },
      async getStats(): Promise<OfflineMediaStats> {
        const res = await commands.offlineMediaStatsCmd()
        return (
          parseJsonSafe<OfflineMediaStats>(res.payloadJson) ?? {
            fileCount: 0,
            totalBytes: 0,
            limitMb: 200,
            pinnedArticleCount: 0,
          }
        )
      },
      async clear(): Promise<{ deletedFiles: number; freedBytes: number; stats: OfflineMediaStats }> {
        const res = await commands.offlineClearMediaCmd()
        return (
          parseJsonSafe<{ deletedFiles: number; freedBytes: number; stats: OfflineMediaStats }>(
            res.payloadJson,
          ) ?? {
            deletedFiles: 0,
            freedBytes: 0,
            stats: { fileCount: 0, totalBytes: 0, limitMb: 200, pinnedArticleCount: 0 },
          }
        )
      },
    },
    vault: {
      async pickDirectory(): Promise<VaultDirectoryPickResult> {
        const res = await commands.vaultPickDirectoryCmd()
        return parseJsonSafe<VaultDirectoryPickResult>(res.payloadJson) ?? { ok: false }
      },
      async exportMarkdown(request: VaultExportRequest): Promise<VaultExportResult> {
        const res = await commands.vaultExportMarkdownCmd(JSON.stringify(request))
        return parseJsonSafe<VaultExportResult>(res.payloadJson) ?? { ok: false }
      },
      async saveAsMarkdown(request: {
        title: string
        markdown: string
        suggestedFilename?: string
      }): Promise<VaultExportResult> {
        const res = await commands.vaultSaveAsMarkdownCmd(
          request.title,
          request.markdown,
          request.suggestedFilename ?? null,
        )
        return parseJsonSafe<VaultExportResult>(res.payloadJson) ?? { ok: false }
      },
    },
    briefing: {
      async get(dateKey?: string): Promise<DailyBriefing | null> {
        const res = await commands.briefingGetCmd(dateKey ?? null)
        return parseJsonSafe<DailyBriefing>(res.payloadJson)
      },
      async list(limit?: number): Promise<DailyBriefingSummary[]> {
        const res = await commands.briefingListCmd(limit ?? null)
        return parseJsonSafe<DailyBriefingSummary[]>(res.payloadJson) ?? []
      },
      async generate(options?: { dateKey?: string; sinceAt?: string }): Promise<DailyBriefing> {
        const res = await commands.briefingGenerateCmd(options?.dateKey ?? null)
        const parsed = parseJsonSafe<DailyBriefing>(res.payloadJson)
        if (parsed) return parsed
        const now = new Date()
        const dateKey = options?.dateKey || now.toISOString().slice(0, 10)
        return {
          id: `briefing:${dateKey}`,
          dateKey,
          generatedAt: now.toISOString(),
          sinceAt: options?.sinceAt,
          leadSummary: '',
          topTopics: [],
          keywordHits: [],
          watchedUpdates: [],
          githubReleases: [],
          totalItems: 0,
        }
      },
    },
    alerts: {
      async list(): Promise<AlertItem[]> {
        return []
      },
      async dismiss(): Promise<AlertItem[]> {
        return []
      },
      async clear(): Promise<void> {},
      onBatch(_callback: (batch: AlertBatchEvent) => void): () => void {
        return () => {}
      },
    },
    search: {
      async query(input: SearchQueryInput): Promise<SearchQueryResult> {
        const res = await commands.searchLibrary({
          query: input.query,
          scope: input.scope ?? null,
          platform: null,
          timeRange: input.timeRange ?? null,
          limit: input.limit ?? 30,
        })
        const mode: SearchQueryResult['mode'] =
          res.mode === 'fts5' || res.mode === 'like' ? res.mode : 'empty'
        return {
          query: res.query,
          mode,
          totalIndexed: res.totalIndexed,
          tookMs: res.tookMs ?? 0,
          hits: res.hits.map((hit) => ({
            docId: hit.docId,
            kind: mapSearchKind(hit.kind),
            entityId: hit.entityId,
            title: hit.title,
            snippet: hit.snippet,
            platform: hit.platform ?? undefined,
            sourceLabel: hit.sourceLabel ?? undefined,
            url: hit.url ?? undefined,
            publishedAt: hit.publishedAt ?? undefined,
            score: hit.score ?? 0,
          })),
        }
      },
      async stats(): Promise<SearchIndexStats> {
        const overview = await commands.getSyncStatus()
        const byKind = emptyByKind()
        byKind.source = overview.totalSources
        byKind.topic = overview.totalTopics
        return {
          totalDocs: overview.indexedDocs,
          byKind,
          lastRebuiltAt: overview.lastSyncedAt ?? undefined,
        }
      },
      async rebuild(): Promise<SearchIndexStats> {
        return this.stats()
      },
    },
    translation: {
      async loadCache(): Promise<TranslationCacheStoreV1 | null> {
        if (typeof localStorage === 'undefined') return null
        try {
          const raw = localStorage.getItem(TRANSLATION_CACHE_KEY)
          return raw ? (JSON.parse(raw) as TranslationCacheStoreV1) : null
        } catch {
          return null
        }
      },
      async saveCache(store: TranslationCacheStoreV1): Promise<void> {
        if (typeof localStorage === 'undefined') return
        localStorage.setItem(TRANSLATION_CACHE_KEY, JSON.stringify(store))
      },
      async clearCache(): Promise<void> {
        if (typeof localStorage === 'undefined') return
        localStorage.removeItem(TRANSLATION_CACHE_KEY)
      },
      async translateBatch(request: TranslationBatchRequest): Promise<TranslationBatchResponse> {
        const res = await commands.translateBatch({
          engine: request.engine,
          networkMode: request.networkMode ?? null,
          targetLang: request.targetLang,
          glossary: request.glossary.map((g) => ({
            source: g.source,
            target: g.target ?? null,
          })),
          units: request.units.map((u) => ({
            unitId: u.unitId,
            text: u.text,
          })),
        })
        if (!res.ok) {
          return {
            ok: false,
            errorCode: toTranslationErrorCode(res.errorCode),
            message: res.message ?? tr('common.theCurrentDesktopBridgeDoes'),
          }
        }
        return {
          ok: true,
          engineLabel: res.engineLabel ?? tr('settings.freeLiteralTranslationKeyless'),
          engineTier: res.engineTier === 'ai' || res.engineTier === 'deepl' ? res.engineTier : 'free',
          items: res.items.map((item) => ({
            unitId: item.unitId,
            translatedText: item.translatedText,
          })),
        }
      },
    },
    settings: {
      loadSyncCache(): SettingsV1 | null {
        if (typeof localStorage === 'undefined') return null
        try {
          const raw = localStorage.getItem(SYNC_SETTINGS_CACHE_KEY)
          return raw ? migrateSettings(JSON.parse(raw)) : null
        } catch {
          return null
        }
      },
      saveSyncCache(settings: SettingsV1): void {
        if (typeof localStorage === 'undefined') return
        localStorage.setItem(SYNC_SETTINGS_CACHE_KEY, JSON.stringify(settings))
      },
      async load(): Promise<unknown | null> {
        const raw = await commands.getSettings()
        if (!raw) return null
        try {
          return JSON.parse(raw) as unknown
        } catch {
          return null
        }
      },
      async save(settings: SettingsV1): Promise<void> {
        const ok = await commands.saveSettings(JSON.stringify(settings))
        if (!ok) throw new Error(tr('common.failedToSaveSettings'))
      },
    },
    credentials: {
      async list(): Promise<Record<string, PlatformCredentialSummary>> {
        const rows = await commands.getCredentialSummary()
        const out: Record<string, PlatformCredentialSummary> = {}
        for (const row of rows) {
          out[row.providerId] = {
            configured: row.configured,
            masked: row.masked,
            updatedAt: row.updatedAt,
            storage: row.storage === 'safeStorage' ? 'safeStorage' : 'unavailable',
          }
        }
        return out
      },
      async save(
        providerId: string,
        apiKey: string,
      ): Promise<{ ok: true; summary: PlatformCredentialSummary } | { ok: false; error: string }> {
        try {
          const row = await commands.setCredential(providerId, apiKey)
          return {
            ok: true,
            summary: {
              configured: row.configured,
              masked: row.masked,
              updatedAt: row.updatedAt,
              storage: 'safeStorage',
            },
          }
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          }
        }
      },
      async remove(providerId: string): Promise<void> {
        await commands.deleteCredential(providerId)
      },
      async clearAll(): Promise<void> {
        await commands.clearAllCredentials()
      },
    },
    external: {
      async openUrl(url: string): Promise<void> {
        if (!/^https?:\/\//i.test(url)) return
        await commands.openExternalUrl(url)
      },
    },
    notifications: {
      async showDueReview(): Promise<boolean> {
        return false
      },
    },
    backend: {
      async listClusters(page?: { offset: number; limit: number }): Promise<TopicCluster[]> {
        const rows = await commands.getTopics({
          category: null,
          offset: page?.offset ?? 0,
          limit: page?.limit ?? 200,
        })
        return rows.map(mapTopicCluster)
      },
      async listFeeds(): Promise<FeedSubscription[]> {
        const res = await commands.listFeedsCmd()
        return parseJsonSafe<FeedSubscription[]>(res.payloadJson) ?? []
      },
      async syncFeeds(urls: string[]): Promise<BackendSyncResult[]> {
        return urls.map((url) => ({
          ok: false,
          feedId: url,
          imported: 0,
          updated: 0,
          clusters: 0,
          error: m1NotEnabled(),
        }))
      },
      async capture(_input: BackendCaptureInput): Promise<BackendCaptureResult> {
        return { ok: false, error: m1NotEnabled() }
      },
      async listSnapshots(): Promise<BackendSnapshotRecord[]> {
        return []
      },
      async listChanges(): Promise<BackendChangeRecord[]> {
        return []
      },
      async proxyImage(url: string): Promise<BackendImageProxyResult> {
        const res = await commands.proxyImageDataUrl(url)
        return {
          ok: res.ok,
          dataUrl: res.dataUrl ?? undefined,
          contentType: res.contentType ?? undefined,
          error: res.error ?? undefined,
        }
      },
      async getTopicDetail(topicId: string): Promise<BackendTopicDetail | null> {
        const detail = await commands.getTopicDetail(topicId)
        if (!detail) return null
        return {
          cluster: mapTopicCluster(detail.cluster),
          snapshots: [],
          changes: [],
        }
      },
      async getTopicTimeline(topicId: string): Promise<TopicTimelineResult | null> {
        const dto = await commands.getTopicTimeline(topicId)
        return parseJsonSafe<TopicTimelineResult>(dto?.payloadJson)
      },
      async getBurstRadar(options?: BurstRadarOptions): Promise<BurstRadarSnapshot> {
        const windowHours = options?.windowHours ?? 24
        const dto = await commands.getBurstRadar(windowHours, options?.category ?? null)
        const parsed = parseJsonSafe<BurstRadarSnapshot>(dto.payloadJson)
        if (parsed) return parsed
        const now = Date.now()
        const currentHourMs = Math.floor(now / 3_600_000) * 3_600_000
        return {
          generatedAt: new Date(now).toISOString(),
          windowHours,
          hourlyMatrix: Array.from({ length: windowHours }, (_, i) => {
            const hourIso = new Date(currentHourMs - (windowHours - 1 - i) * 3_600_000).toISOString()
            return {
              hourIso,
              hourLabel: `${hourIso.slice(11, 13)}:00`,
              newCount: 0,
              surgingCount: 0,
              crossPlatformCount: 0,
              intensity: 0,
            }
          }),
          surgingTopics: [],
          newlyAppearedTopics: [],
          crossPlatformTopics: [],
          crossRegionLagTopics: [],
        }
      },
      async refreshTopic(): Promise<BackendTopicRefreshResult> {
        return { ok: false, syncResults: [], error: m1NotEnabled() }
      },
      async runDebate(input: BackendDebateInput): Promise<BackendDebateResult> {
        const res = await commands.debateRunCmd(JSON.stringify(input))
        return parseJsonSafe<BackendDebateResult>(res.payloadJson) ?? { ok: false, error: m1NotEnabled() }
      },
      async getSyncStatus(): Promise<BackendSyncStatus[]> {
        await commands.getSyncStatus()
        return []
      },
      async probeSources() {
        return unavailableSourceProbe()
      },
      async testConnectivity(request) {
        return unavailableConnectivity(request)
      },
      async setSourceProxyMode(key, mode) {
        const ok = await commands.setSourceProxyMode(key, mode)
        return { ok }
      },
      async reclusterRecent(options): Promise<ReclusterRecentResult> {
        const started = typeof performance !== 'undefined' ? performance.now() : Date.now()
        const windowHours = options.windowHours ?? 72
        const report = await commands.reclusterRecent(windowHours)
        const durationMs = Math.max(
          0,
          Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started),
        )
        return {
          ok: true,
          windowHours,
          scannedSources: report.scannedSources,
          topicsBefore: report.topicsBefore,
          topicsAfter: report.topicsAfter,
          mergedTopics: Math.max(0, report.topicsBefore - report.topicsAfter),
          protectedTopics: report.curationOverridesReplayed,
          durationMs,
        }
      },
      async listDebateRuns(topicId?: string): Promise<BackendDebateRun[]> {
        const res = await commands.debateListRunsCmd(topicId ?? null)
        return parseJsonSafe<BackendDebateRun[]>(res.payloadJson) ?? []
      },
      async getDebateRun(runId: string): Promise<BackendDebateRun | null> {
        const res = await commands.debateGetRunCmd(runId)
        return parseJsonSafe<BackendDebateRun>(res.payloadJson)
      },
      async syncAll(options?: BackendSyncAllOptions): Promise<BackendSyncAllResult> {
        const cachedSettings = adapter.settings.loadSyncCache()
        const enabledPacksObj = cachedSettings?.sources?.enabledSourcePacks
        const enabledPackIds = enabledPacksObj
          ? Object.entries(enabledPacksObj)
              .filter(([, enabled]) => Boolean(enabled))
              .map(([id]) => id)
          : null
        const disabledPackSources = cachedSettings?.sources?.disabledPackSources ?? null
        const res = await commands.syncBackendAll({
          networkMode: options?.networkMode ?? 'cn-direct',
          enabledAdapterIds: options?.enabledAdapterIds ?? null,
          enabledPackIds: enabledPackIds && enabledPackIds.length > 0 ? enabledPackIds : null,
          disabledPackSources: disabledPackSources && disabledPackSources.length > 0 ? disabledPackSources : null,
          concurrency: 6,
        })
        return {
          ok: res.ok,
          networkMode: toNetworkMode(res.networkMode),
          syncedAt: res.syncedAt,
          adapterResults: res.adapterResults.map((row): BackendAdapterSyncResult => ({
            adapterId: toPlatform(row.adapterId),
            ok: row.ok,
            imported: row.imported,
            updated: row.updated,
            itemCount: row.itemCount,
            durationMs: row.durationMs,
            httpStatus: row.httpStatus ?? undefined,
            errorKind: (row.errorKind ?? undefined) as BackendAdapterSyncResult['errorKind'],
            error: row.error ?? undefined,
            routeUsed: row.routeUsed === 'proxy' ? 'proxy' : row.routeUsed === 'direct' ? 'direct' : undefined,
            blockedDomainCount: row.blockedDomainCount ?? undefined,
          })),
          feedResults: [],
          totalImported: res.totalImported,
          clusters: res.clusters,
          error: res.error ?? undefined,
        }
      },
      async syncAdapter(adapterId: Platform): Promise<BackendAdapterSyncResult> {
        const row = await commands.syncSingleSource(adapterId)
        return {
          adapterId: toPlatform(row.adapterId),
          ok: row.ok,
          imported: row.imported,
          updated: row.updated,
          itemCount: row.itemCount,
          durationMs: row.durationMs,
          httpStatus: row.httpStatus ?? undefined,
          errorKind: (row.errorKind ?? undefined) as BackendAdapterSyncResult['errorKind'],
          error: row.error ?? undefined,
          routeUsed: row.routeUsed === 'proxy' ? 'proxy' : row.routeUsed === 'direct' ? 'direct' : undefined,
          blockedDomainCount: row.blockedDomainCount ?? undefined,
        }
      },
      async listAdapterStatuses(networkMode?: NetworkMode): Promise<SourceAdapterStatus[]> {
        const rows = await commands.getSourceStatuses(networkMode ?? null)
        return rows.map(mapAdapterStatus)
      },
      async listChannelItems(query?: BackendChannelItemsQuery): Promise<SourceItem[]> {
        const rows = await commands.getChannelItems({
          platform: query?.platform ?? null,
          sourceLabel: query?.sourceLabel ?? null,
          category: query?.category ?? null,
          offset: query?.offset ?? 0,
          limit: query?.limit ?? 60,
        })
        return rows.map(mapSourceItem)
      },
      async listChannelPreviews(
        query: BackendChannelPreviewsQuery,
      ): Promise<BackendChannelPreviewsResult> {
        const res = await commands.getChannelPreviews({
          networkMode: query.networkMode ?? null,
          channels: query.channels.map((ch) => ({
            feedId: ch.feedId ?? null,
            platform: ch.platform,
            sourceLabel: ch.sourceLabel ?? null,
          })),
          limit: query.limit ?? 5,
        })
        return {
          generatedAt: res.generatedAt,
          previews: res.previews.map((p) => ({
            feedId: p.feedId ?? undefined,
            platform: toPlatform(p.platform),
            sourceLabel: p.sourceLabel ?? undefined,
            items: p.items.map(mapSourceItem),
            itemCount: p.itemCount,
            lastUpdatedAt: p.lastUpdatedAt,
            error: p.error ?? undefined,
          })),
        }
      },
      async readArticle(input: BackendReadArticleInput): Promise<ArticleDocument> {
        const doc = await commands.readArticle({
          url: input.url,
          title: input.title ?? null,
          fallbackExcerpt: input.fallbackExcerpt ?? null,
          forceRefresh: input.forceRefresh ?? null,
          cacheOnly: input.cacheOnly ?? null,
        })
        return mapArticleDocument(doc)
      },
      async searchLocal(query: BackendSearchQuery): Promise<BackendSearchHit[]> {
        const res = await commands.searchLibrary({
          query: query.query,
          scope: null,
          platform: query.platform ?? null,
          timeRange: null,
          limit: query.limit ?? 30,
        })
        return res.hits.map((hit): BackendSearchHit => ({
          kind: hit.kind === 'topic' || hit.kind === 'article' ? hit.kind : 'source',
          id: hit.entityId,
          topicId: hit.kind === 'topic' ? hit.entityId : undefined,
          sourceId: hit.kind === 'source' ? hit.entityId : undefined,
          platform: hit.platform ? toPlatform(hit.platform) : undefined,
          sourceLabel: hit.sourceLabel ?? undefined,
          title: hit.title,
          snippet: hit.snippet,
          url: hit.url ?? undefined,
          updatedAt: hit.updatedAt,
        }))
      },
    },
    swarm: {
      async run(input: BackendSwarmInput): Promise<BackendSwarmResult> {
        const res = await commands.swarmRunCmd(JSON.stringify(input))
        return parseJsonSafe<BackendSwarmResult>(res.payloadJson) ?? { ok: false, errorCode: 'unsupported', error: m1NotEnabled() }
      },
      async abort(runId?: string): Promise<boolean> {
        return commands.swarmAbortCmd(runId ?? null)
      },
      async listRuns(topicId?: string): Promise<BackendSwarmRun[]> {
        const res = await commands.swarmListRunsCmd(topicId ?? null)
        return parseJsonSafe<BackendSwarmRun[]>(res.payloadJson) ?? []
      },
      async getRun(runId: string): Promise<BackendSwarmRun | null> {
        const res = await commands.swarmGetRunCmd(runId)
        return parseJsonSafe<BackendSwarmRun>(res.payloadJson)
      },
      async deleteRun(runId: string): Promise<boolean> {
        return commands.swarmDeleteRunCmd(runId)
      },
      async listInterviews(runId: string, cohortId?: string): Promise<SwarmInterviewRecord[]> {
        const res = await commands.swarmListInterviewsCmd(runId, cohortId ?? null)
        return parseJsonSafe<SwarmInterviewRecord[]>(res.payloadJson) ?? []
      },
      async ask(input: BackendSwarmInterviewInput): Promise<BackendSwarmInterviewResult> {
        const res = await commands.swarmAskInterviewCmd(JSON.stringify(input))
        return parseJsonSafe<BackendSwarmInterviewResult>(res.payloadJson) ?? { ok: false, errorCode: 'unsupported', error: m1NotEnabled() }
      },
      async abortInterview(runId: string, cohortId: string): Promise<boolean> {
        return commands.swarmAbortCmd(`interview:${runId}:${cohortId}`)
      },
      async listFailedInterviewUsage(runId: string, cohortId?: string) {
        const res = await commands.swarmFailedUsageCmd(runId, cohortId ?? null)
        return parseJsonSafe<import('@/contracts/swarm').SwarmFailedInterviewUsage[]>(res.payloadJson) ?? []
      },
      async clearInterviews(runId: string, cohortId?: string): Promise<boolean> {
        return commands.swarmClearInterviewsCmd(runId, cohortId ?? null)
      },
      onEvent(_callback: (event: SwarmProgressEvent) => void): () => void {
        return () => {}
      },
    },
    desktop: {
      github: handleGitHubRequest,
      platform: 'win32',
      async minimizeWindow(): Promise<void> {
        await commands.minimizeWindow()
      },
      async toggleMaximizeWindow(): Promise<boolean> {
        return commands.toggleMaximizeWindow()
      },
      async isWindowMaximized(): Promise<boolean> {
        return commands.isWindowMaximized()
      },
      async closeWindow(): Promise<void> {
        await commands.closeWindow()
      },
      onWindowMaximizedChange(callback: (maximized: boolean) => void): () => void {
        let active = true
        let unlisten: (() => void) | null = null
        void tauriEvents.windowResized
          .listen(() => {
            if (!active) return
            void commands
              .isWindowMaximized()
              .then((max) => {
                if (active) callback(max)
              })
              .catch(() => {})
          })
          .then((fn) => {
            if (active) unlisten = fn
            else fn()
          })
          .catch(() => {})
        return () => {
          active = false
          unlisten?.()
        }
      },
      onWindowFocusChange(callback: (focused: boolean) => void): () => void {
        let active = true
        const unsubs: Array<() => void> = []
        void tauriEvents.windowFocus
          .listen(() => {
            if (active) callback(true)
          })
          .then((fn) => {
            if (active) unsubs.push(fn)
            else fn()
          })
          .catch(() => {})
        void tauriEvents.windowBlur
          .listen(() => {
            if (active) callback(false)
          })
          .then((fn) => {
            if (active) unsubs.push(fn)
            else fn()
          })
          .catch(() => {})
        return () => {
          active = false
          for (const fn of unsubs) fn()
        }
      },
      async closeCapture(): Promise<void> {},
      async submitCapture(): Promise<boolean> {
        return false
      },
      onCaptureSubmitted(): () => void {
        return () => {}
      },
      onNavigateReviewQueue(): () => void {
        return () => {}
      },
      async getCaptureShortcut(): Promise<string | null> {
        return null
      },
      async updateCaptureShortcut(accelerator: string) {
        return { ok: false, activeAccelerator: accelerator, error: m1NotEnabled() }
      },
      async probeOllama(baseUrl: string) {
        const res = await commands.probeOllamaCmd(baseUrl)
        return parseJsonSafe<{ ok: boolean; models: string[]; latencyMs: number; error?: string }>(res.payloadJson) ?? { ok: false, models: [], latencyMs: 0, error: m1NotEnabled() }
      },
      async getDiagnosticsMeta() {
        const ping = await commands.appPing()
        return {
          appVersion: ping.version,
          electronVersion: 'tauri-v2',
          chromeVersion: 'WebView2',
          nodeVersion: 'rust-core',
          platform: 'win32',
          safeStorageAvailable: true,
          settingsFileReady: ping.dbReady,
          credentialVaultPresent: true,
        }
      },
      async getRuntimeCapabilities() {
        const res = await commands.runtimeGetCapabilitiesCmd()
        const parsed = parseJsonSafe<import('@/env').DesktopRuntimeCapabilities>(res.payloadJson)
        if (parsed) return parsed
        const ping = await commands.appPing()
        return {
          isPackaged: false,
          isPortable: false,
          trayEnabled: false,
          canSetLoginItem: false,
          loginItemHint: m1NotEnabled(),
          platform: 'win32',
          userDataDir: ping.dataDir,
          logsDir: ping.dataDir,
        }
      },
      async openUserDataDir() {
        return commands.openAppDirCmd(false)
      },
      async openLogsDir() {
        return commands.openAppDirCmd(true)
      },
      async relaunchApp() {
        return commands.stabilityEnterNormalModeCmd(false)
      },
      backup: {
        async exportFile(): Promise<BackupExportResult> {
          const res = await commands.backupExportFileCmd(null)
          return parseJsonSafe<BackupExportResult>(res.payloadJson) ?? { ok: false }
        },
        async importFile(): Promise<BackupImportResult> {
          const res = await commands.backupImportFileCmd(null)
          return parseJsonSafe<BackupImportResult>(res.payloadJson) ?? { ok: false }
        },
      },
      readerWeb: readerWebApi,
    },
  }

  // Live stability state cache hydrated from Rust + `stability-changed-event`.
  let stabilitySnapshot: import('@/contracts/r24').StabilityState = {
    safe: false,
    unclean: false,
    suspended: false,
    fault: '',
  }
  const stabilityListeners = new Set<() => void>()
  const notifyStability = () => {
    for (const fn of stabilityListeners) {
      try {
        fn()
      } catch {
        // ignore listener failure
      }
    }
  }
  void commands.stabilityGetStateCmd().then((res) => {
    const parsed = parseJsonSafe<import('@/contracts/r24').StabilityState>(res.payloadJson)
    if (parsed) {
      stabilitySnapshot = {
        safe: Boolean(parsed.safe),
        unclean: Boolean(parsed.unclean),
        suspended: Boolean(parsed.suspended),
        fault: typeof parsed.fault === 'string' ? parsed.fault : '',
      }
      notifyStability()
    }
  }).catch(() => {})
  void events.stabilityChangedEvent.listen((ev) => {
    stabilitySnapshot = {
      safe: Boolean(ev.payload.safe),
      unclean: Boolean(ev.payload.unclean),
      suspended: Boolean(ev.payload.suspended),
      fault: typeof ev.payload.fault === 'string' ? ev.payload.fault : '',
    }
    notifyStability()
  }).catch(() => {})

  // Expose unified desktop bridge for `src/platform/*-bridge.ts` callers.
  const bridge: GlassNewsDesktopBridge = {
    github: handleGitHubRequest,
    stability: {
      state: () => ({ ...stabilitySnapshot }),
      subscribe(fn) {
        stabilityListeners.add(fn)
        return () => {
          stabilityListeners.delete(fn)
        }
      },
      async getHealth() {
        const res = await commands.stabilityGetHealthCmd()
        return (
          parseJsonSafe<import('@/contracts/r24').HealthSummary>(res.payloadJson) ?? {
            counts: {},
            dbBytes: 0,
            walBytes: 0,
            rssMb: 0,
            events: [],
            trend: [],
          }
        )
      },
      async probeStorage() {
        const ok = await commands.stabilityProbeStorageCmd()
        stabilitySnapshot = {
          ...stabilitySnapshot,
          fault: ok ? '' : stabilitySnapshot.fault || 'storage-probe-failed',
        }
        notifyStability()
        return ok
      },
      async preview(days) {
        const res = await commands.stabilityPreviewRetentionCmd(days)
        return (
          parseJsonSafe<{ rows: Record<string, number>; bytes: number }>(res.payloadJson) ?? {
            rows: {},
            bytes: 0,
          }
        )
      },
      async run(days) {
        return commands.stabilityRunRetentionCmd(days)
      },
      async list() {
        return commands.stabilityListSnapshotsCmd()
      },
      async restore(name) {
        return commands.stabilityRestoreSnapshotCmd(name)
      },
      async restart() {
        await commands.stabilityEnterNormalModeCmd(false)
      },
    },
    frontPage: {
      async getFrontPageOverview(input) {
        const dto = await commands.getFrontPageOverview(input.category ?? null)
        return mapFrontPageOverview(dto)
      },
      async getReportDifference(topicId, differenceId) {
        const dto = await commands.getReportDifference(topicId, differenceId)
        return dto ? mapReportDifference(dto) : null
      },
    },
    provenance: {
      async getTopicProvenance(topicId) {
        const dto = await commands.getTopicProvenance(topicId)
        return parseJsonSafe<TopicProvenancePacket>(dto?.payloadJson)
      },
      async listRumors(query): Promise<RumorListResult> {
        const dto = await commands.listRumors(
          query
            ? {
                domain: query.domain ?? null,
                status: query.status ?? null,
                hours: query.hours ?? null,
                search: query.search ?? null,
                limit: query.limit ?? null,
              }
            : null,
        )
        return {
          generatedAt: dto.generatedAt,
          disclaimer: dto.disclaimer,
          total: dto.total,
          countsByStatus: parseJsonSafe<RumorListResult['countsByStatus']>(dto.countsByStatusJson) ?? {
            unverified: 0,
            confirmed: 0,
            debunked: 0,
            disputed: 0,
            market_signal: 0,
          },
          countsByDomain: parseJsonSafe<RumorListResult['countsByDomain']>(dto.countsByDomainJson) ?? {
            'tech-ai': 0,
            'finance-biz': 0,
            society: 0,
            'ent-gossip': 0,
            sports: 0,
            general: 0,
          },
          items: dto.items.map(mapTopicRumorItem),
        }
      },
      async setRumorOverride(input) {
        const ok = await commands.setRumorOverride(input.topicId, input.state, input.note ?? null)
        return { ok }
      },
      async discoverFeeds(targetUrl) {
        return { ok: false, targetUrl, candidates: [], error: m1NotEnabled() }
      },
      async getSourceQuality(days = 7) {
        return {
          generatedAt: new Date().toISOString(),
          windowDays: days,
          sources: [],
          suggestedPrimaryDomains: [],
        }
      },
    },
    progress: {
      async listCatchUp() {
        return []
      },
      async acknowledgeProgress() {},
      async getProgressEvidence() {
        return []
      },
      async getTrendSeries() {
        return { buckets: [] }
      },
      async getTrackOverview() {
        return {}
      },
      async setEvidenceExclusion(topicId, sourceId, excluded) {
        await commands.setTopicEvidenceExclusion(topicId, sourceId, excluded)
      },
    },
    dossier: {
      async list(filter): Promise<DossierSummary[]> {
        const res = await commands.dossierListCmd(filter ? JSON.stringify(filter) : null)
        return parseJsonSafe<DossierSummary[]>(res.payloadJson) ?? []
      },
      async get(dossierId): Promise<TopicDossier | null> {
        const res = await commands.dossierGetCmd(dossierId)
        return parseJsonSafe<TopicDossier>(res.payloadJson)
      },
      async create(input): Promise<TopicDossier> {
        const res = await commands.dossierCreateCmd(JSON.stringify(input))
        const parsed = parseJsonSafe<TopicDossier>(res.payloadJson)
        if (!parsed) throw new Error(m1NotEnabled())
        return parsed
      },
      async update(dossierId, patch): Promise<TopicDossier | null> {
        const res = await commands.dossierUpdateCmd(dossierId, JSON.stringify(patch))
        return parseJsonSafe<TopicDossier>(res.payloadJson)
      },
      async delete(dossierId) {
        const ok = await commands.dossierDeleteCmd(dossierId)
        return { ok }
      },
      async addItem(dossierId, input): Promise<DossierItem | null> {
        const res = await commands.dossierAddItemCmd(dossierId, JSON.stringify(input))
        return parseJsonSafe<DossierItem>(res.payloadJson)
      },
      async removeItem(dossierId, itemId) {
        const ok = await commands.dossierRemoveItemCmd(dossierId, itemId)
        return { ok }
      },
      async reorderItems(dossierId, itemIds) {
        const ok = await commands.dossierReorderItemsCmd(dossierId, itemIds)
        return { ok }
      },
      async updateItemNote(dossierId, itemId, userNote): Promise<DossierItem | null> {
        const res = await commands.dossierUpdateItemNoteCmd(dossierId, itemId, userNote)
        return parseJsonSafe<DossierItem>(res.payloadJson)
      },
      async getPacket(dossierId): Promise<DossierEvidencePacket | null> {
        const res = await commands.dossierGetPacketCmd(dossierId)
        return parseJsonSafe<DossierEvidencePacket>(res?.payloadJson)
      },
      async listDrafts(dossierId): Promise<DossierDraftRecord[]> {
        const res = await commands.dossierListDraftsCmd(dossierId)
        return parseJsonSafe<DossierDraftRecord[]>(res.payloadJson) ?? []
      },
      async runAiOutline() {
        return { ok: false, status: 'failed' as const, errorMessage: m1NotEnabled() }
      },
      async runAiFactCheck() {
        return { ok: false, status: 'failed' as const, errorMessage: m1NotEnabled() }
      },
      async abortAi() {
        return { ok: true }
      },
      async exportVault(dossierId, customMarkdown): Promise<VaultExportResult> {
        const dossier = await bridge.dossier!.get(dossierId)
        if (!dossier) return { ok: false, error: m1NotEnabled() }
        return adapter.vault.exportMarkdown({
          kind: 'dossier',
          glassnewsId: dossier.id,
          title: dossier.title,
          markdown: customMarkdown ?? dossier.draftMarkdown,
        })
      },
      async saveTextFile(req): Promise<VaultExportResult> {
        const res = await commands.saveTextFileCmd(
          req.title,
          req.content,
          req.suggestedFilename,
          req.filterName,
          req.extensions,
        )
        return parseJsonSafe<VaultExportResult>(res.payloadJson) ?? { ok: false }
      },
      async savePngCards(req) {
        const res = await commands.savePngCardsCmd(req.folderHint, JSON.stringify(req.cards))
        return (
          parseJsonSafe<{
            ok: boolean
            canceled?: boolean
            directory?: string
            savedCount?: number
            files?: string[]
            error?: string
          }>(res.payloadJson) ?? { ok: false }
        )
      },
      async writeRichClipboard(payload) {
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard && typeof ClipboardItem !== 'undefined') {
            const item = new ClipboardItem({
              'text/html': new Blob([payload.html], { type: 'text/html' }),
              'text/plain': new Blob([payload.text], { type: 'text/plain' }),
            })
            await navigator.clipboard.write([item])
            return { ok: true }
          }
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(payload.text)
            return { ok: true }
          }
          return { ok: false, error: m1NotEnabled() }
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : String(err) }
        }
      },
      async siyuanSaveToken(token) {
        const res = await commands.siyuanSaveTokenCmd(token)
        return parseJsonSafe<{ ok: boolean; masked?: string; error?: string }>(res.payloadJson) ?? { ok: false }
      },
      async siyuanDeleteToken() {
        const ok = await commands.siyuanDeleteTokenCmd()
        return { ok }
      },
      async siyuanTestConnection(baseUrl): Promise<SiyuanTestResult> {
        const res = await commands.siyuanTestConnectionCmd(baseUrl ?? null)
        return parseJsonSafe<SiyuanTestResult>(res.payloadJson) ?? { ok: false }
      },
      async siyuanListNotebooks(baseUrl) {
        const res = await commands.siyuanListNotebooksCmd(baseUrl ?? null)
        return (
          parseJsonSafe<{ ok: boolean; notebooks: SiyuanNotebook[]; error?: string }>(res.payloadJson) ?? {
            ok: false,
            notebooks: [],
          }
        )
      },
      async siyuanExportDossier(req): Promise<SiyuanExportResult> {
        const res = await commands.siyuanExportDossierCmd(
          req.dossierId,
          req.markdown ?? null,
          req.baseUrl ?? null,
          req.notebookId ?? null,
          req.basePath ?? null,
        )
        return parseJsonSafe<SiyuanExportResult>(res.payloadJson) ?? { ok: false }
      },
    },
    r20: {
      webWatch: {
        async list() {
          const res = await commands.webWatchListCmd()
          return parseJsonSafe<import('@/contracts/r20').WebWatchSource[]>(res.payloadJson) ?? []
        },
        async create(input) {
          const res = await commands.webWatchSaveCmd(JSON.stringify(input))
          return parseJsonSafe<{ ok: boolean; source?: import('@/contracts/r20').WebWatchSource; error?: string }>(res.payloadJson) ?? { ok: false }
        },
        async update(id, patch) {
          const res = await commands.webWatchSaveCmd(JSON.stringify({ ...patch, id }))
          return parseJsonSafe<{ ok: boolean; source?: import('@/contracts/r20').WebWatchSource; error?: string }>(res.payloadJson) ?? { ok: false }
        },
        async remove(id) {
          const ok = await commands.webWatchDeleteCmd(id)
          return { ok }
        },
        async preview(pageUrl) {
          const res = await commands.webWatchPreviewCmd(pageUrl)
          return parseJsonSafe<import('@/contracts/r20').WebWatchPreviewResult>(res.payloadJson) ?? {
            ok: false,
            nodes: [],
            itemCount: 0,
            strippedCounts: { scripts: 0, iframes: 0, forms: 0, eventAttrs: 0, unsafeLinks: 0, metaRefresh: 0 },
            error: m1NotEnabled(),
          }
        },
        async testSelectors(input) {
          const res = await commands.webWatchTestSelectorsCmd(JSON.stringify(input))
          return parseJsonSafe<import('@/contracts/r20').WebWatchSelectorTestResult>(res.payloadJson) ?? {
            ok: false,
            itemSelector: input.itemSelector,
            titleSelector: input.titleSelector,
            linkSelector: input.linkSelector,
            summarySelector: input.summarySelector ?? '',
            dateSelector: input.dateSelector ?? '',
            matchedCount: 0,
            totalCandidates: 0,
            coverage: 0,
            items: [],
            warnings: [],
            error: m1NotEnabled(),
          }
        },
        async inferSelectors(input) {
          const res = await commands.webWatchInferSelectorsCmd(input.pageUrl, input.pointPaths)
          return parseJsonSafe<import('@/contracts/r20').WebWatchSelectorInferResult>(res.payloadJson) ?? {
            ok: false,
            itemSelector: '',
            titleSelector: '',
            linkSelector: '',
            summarySelector: '',
            dateSelector: '',
            matchedCount: 0,
            totalCandidates: 0,
            coverage: 0,
            items: [],
            warnings: [],
            error: m1NotEnabled(),
          }
        },
        async syncNow(id) {
          const res = await commands.webWatchSyncNowCmd(id)
          return parseJsonSafe<import('@/contracts/r20').WebWatchSyncResult>(res.payloadJson) ?? { ok: false, feedId: id, provider: 'web-watch' as const, imported: 0, updated: 0 }
        },
      },
      searchWatch: {
        async list() {
          const res = await commands.searchWatchListCmd()
          return parseJsonSafe<import('@/contracts/r20').SearchWatchFeed[]>(res.payloadJson) ?? []
        },
        async create(input) {
          const res = await commands.searchWatchSaveCmd(JSON.stringify(input))
          return parseJsonSafe<{ ok: boolean; feed?: import('@/contracts/r20').SearchWatchFeed; error?: string }>(res.payloadJson) ?? { ok: false }
        },
        async update(id, patch) {
          const res = await commands.searchWatchSaveCmd(JSON.stringify({ ...patch, id }))
          return parseJsonSafe<{ ok: boolean; feed?: import('@/contracts/r20').SearchWatchFeed; error?: string }>(res.payloadJson) ?? { ok: false }
        },
        async remove(id) {
          const ok = await commands.searchWatchDeleteCmd(id)
          return { ok }
        },
        async syncNow(id) {
          const res = await commands.searchWatchSyncNowCmd(id)
          return parseJsonSafe<import('@/contracts/r20').SearchWatchSyncResult>(res.payloadJson) ?? {
            ok: false,
            feedId: id,
            provider: 'bing-news-rss' as const,
            imported: 0,
            updated: 0,
          }
        },
        async saveApiKey(provider, apiKey) {
          const res = await commands.searchWatchSaveApiKeyCmd(provider, apiKey)
          return parseJsonSafe<SecretSaveResult>(res.payloadJson) ?? { ok: false }
        },
        async deleteApiKey(provider) {
          const ok = await commands.searchWatchDeleteApiKeyCmd(provider)
          return { ok }
        },
        async listApiKeyStatus() {
          const res = await commands.searchWatchListApiKeyStatusCmd()
          return parseJsonSafe<import('@/contracts/r20').SearchApiKeyStatus[]>(res.payloadJson) ?? []
        },
      },
      copilot: {
        async listSessions(): Promise<CopilotSession[]> {
          const res = await commands.copilotListSessionsCmd()
          return parseJsonSafe<CopilotSession[]>(res.payloadJson) ?? []
        },
        async listMessages(sessionId): Promise<CopilotMessage[]> {
          const res = await commands.copilotListMessagesCmd(sessionId)
          return parseJsonSafe<CopilotMessage[]>(res.payloadJson) ?? []
        },
        async deleteSession(sessionId) {
          const ok = await commands.copilotDeleteSessionCmd(sessionId)
          return { ok }
        },
        async askLocal(input): Promise<CopilotLocalAskResult> {
          const res = await commands.copilotAskLocalCmd(JSON.stringify(input))
          const parsed = parseJsonSafe<CopilotLocalAskResult>(res.payloadJson)
          if (!parsed) throw new Error(m1NotEnabled())
          return parsed
        },
        async askGrounded(input) {
          const res = await commands.copilotAskGroundedCmd(JSON.stringify(input))
          return parseJsonSafe<import('@/contracts/r20').CopilotAskResult>(res.payloadJson) ?? { ok: false, errorCode: 'unsupported', errorMessage: m1NotEnabled() }
        },
        async abort() {
          const ok = await commands.swarmAbortCmd('copilot:grounded')
          return { ok }
        },
        async getTopicCoverage(topicId): Promise<CoverageLensResult | null> {
          const res = await commands.getTopicCoverageCmd(topicId)
          return parseJsonSafe<CoverageLensResult>(res.payloadJson)
        },
      },
      tts: {
        async synthesize(request): Promise<TtsSynthesizeResult> {
          const res = await commands.ttsSynthesizeCmd(JSON.stringify(request))
          return (
            parseJsonSafe<TtsSynthesizeResult>(res.payloadJson) ?? {
              ok: false,
              engine: request.engine ?? 'system',
              error: m1NotEnabled(),
            }
          )
        },
        async testConnection(request): Promise<TtsTestResult> {
          const res = await commands.ttsTestConnectionCmd(
            request?.engine ?? null,
            request?.baseUrl ?? null,
            request?.allowLanLocalTts ?? null,
          )
          return (
            parseJsonSafe<TtsTestResult>(res.payloadJson) ?? {
              ok: false,
              engine: request?.engine ?? 'system',
              latencyMs: 0,
              error: m1NotEnabled(),
            }
          )
        },
        async saveApiKey(scope, apiKey): Promise<SecretSaveResult> {
          const res = await commands.ttsSaveApiKeyCmd(scope, apiKey)
          return parseJsonSafe<SecretSaveResult>(res.payloadJson) ?? { ok: false }
        },
        async deleteApiKey(scope) {
          const ok = await commands.ttsDeleteApiKeyCmd(scope)
          return { ok }
        },
        async getStatus() {
          const res = await commands.ttsGetStatusCmd()
          return (
            parseJsonSafe<{ hasLocalKeyConfigured: boolean; hasCloudKeyConfigured: boolean }>(
              res.payloadJson,
            ) ?? { hasLocalKeyConfigured: false, hasCloudKeyConfigured: false }
          )
        },
      },
    },
    r21: {
      feedSync: {
        async listAccounts() {
          const res = await commands.feedSyncListAccountsCmd()
          return parseJsonSafe<import('@/contracts/r21').FeedSyncAccount[]>(res.payloadJson) ?? []
        },
        async saveAccount(input) {
          const res = await commands.feedSyncSaveAccountCmd(JSON.stringify(input))
          return parseJsonSafe<{ ok: boolean; account?: import('@/contracts/r21').FeedSyncAccount; error?: string }>(res.payloadJson) ?? { ok: false }
        },
        async deleteAccount(id) {
          const ok = await commands.feedSyncDeleteAccountCmd(id)
          return { ok }
        },
        async saveSecret(accountId, payload) {
          const res = await commands.feedSyncSaveSecretCmd(accountId, JSON.stringify(payload))
          return parseJsonSafe<{ ok: boolean; masked?: string; error?: string }>(res.payloadJson) ?? { ok: false }
        },
        async deleteSecret(accountId) {
          const ok = await commands.feedSyncDeleteSecretCmd(accountId)
          return { ok }
        },
        async syncNow(id) {
          const res = await commands.feedSyncSyncNowCmd(id)
          return parseJsonSafe<import('@/contracts/r21').FeedSyncSyncResult>(res.payloadJson) ?? {
            ok: false,
            accountId: id,
            provider: 'freshrss' as const,
            flushedOutbox: 0,
            imported: 0,
            updated: 0,
            markedRead: 0,
            markedStarred: 0,
            groups: 0,
          }
        },
      },
      opml: {
        async importTree(xml) {
          const res = await commands.opmlImportTreeCmd(xml)
          return parseJsonSafe<{ ok: boolean; totalFeeds: number; folders: number; error?: string }>(res.payloadJson) ?? { ok: false, totalFeeds: 0, folders: 0 }
        },
        async exportTree() {
          const res = await commands.opmlExportTreeCmd()
          return parseJsonSafe<{ ok: boolean; xml?: string; error?: string }>(res.payloadJson) ?? { ok: false }
        },
      },
      localSync: {
        async getSettings() {
          const res = await commands.localSyncGetSettingsCmd()
          return parseJsonSafe<import('@/contracts/r21').LocalSyncSettings>(res.payloadJson) ?? {
            enabled: false,
            mode: 'folder' as const,
            folderPath: '',
            passphraseProtected: false,
            hasPassphraseConfigured: false,
            deviceName: 'GlassNews Desktop',
          }
        },
        async saveSettings(patch) {
          const res = await commands.localSyncSaveSettingsCmd(JSON.stringify(patch))
          return parseJsonSafe<{ ok: boolean; settings?: import('@/contracts/r21').LocalSyncSettings; error?: string }>(res.payloadJson) ?? { ok: false }
        },
        async savePassphrase(passphrase) {
          const res = await commands.localSyncSavePassphraseCmd(passphrase)
          return parseJsonSafe<{ ok: boolean; error?: string }>(res.payloadJson) ?? { ok: false }
        },
        async deletePassphrase() {
          const ok = await commands.localSyncDeletePassphraseCmd()
          return { ok }
        },
        async saveWebdavSecret(secret) {
          const res = await commands.localSyncSaveWebdavSecretCmd(secret)
          return parseJsonSafe<{ ok: boolean; error?: string }>(res.payloadJson) ?? { ok: false }
        },
        async syncNow() {
          const res = await commands.localSyncSyncNowCmd()
          return parseJsonSafe<import('@/contracts/r21').LocalSyncRunResult>(res.payloadJson) ?? { ok: false, mode: 'folder' as const }
        },
        async listRuns(limit) {
          const res = await commands.localSyncListRunsCmd(limit ?? null)
          return parseJsonSafe<import('@/contracts/r21').LocalSyncRun[]>(res.payloadJson) ?? []
        },
      },
      audio: {
        async getState(audioUrl): Promise<AudioPlaybackState | null> {
          const res = await commands.getAudioStateCmd(audioUrl)
          return parseJsonSafe<AudioPlaybackState>(res.payloadJson)
        },
        async saveState(state) {
          const ok = await commands.saveAudioStateCmd(
            state.audioUrl,
            state.kind,
            state.positionSec,
            state.durationSec,
            state.rate,
          )
          return { ok }
        },
      },
      briefing: {
        async getWeeklyReview(weekKey) {
          const res = await commands.weeklyReviewGetCmd(weekKey ?? null)
          return parseJsonSafe<import('@/contracts/r21').WeeklyReview>(res.payloadJson)
        },
        async generateWeeklyReview(weekKey) {
          const res = await commands.weeklyReviewGenerateCmd(weekKey ?? null)
          return parseJsonSafe<{ ok: boolean; review?: import('@/contracts/r21').WeeklyReview; error?: string }>(res.payloadJson) ?? { ok: false }
        },
        async exportBroadsheetHtml(request): Promise<BroadsheetHtmlResult> {
          const res = await commands.exportBroadsheetHtmlCmd(JSON.stringify(request))
          return (
            parseJsonSafe<BroadsheetHtmlResult>(res.payloadJson) ?? {
              ok: false,
              kind: request.kind,
              error: m1NotEnabled(),
            }
          )
        },
        async exportArticlePdf(request): Promise<BroadsheetPdfResult> {
          const res = await commands.exportBroadsheetPdfCmd(JSON.stringify(request))
          return parseJsonSafe<BroadsheetPdfResult>(res.payloadJson) ?? { ok: false }
        },
        async getScheduleSlots() {
          const res = await commands.scheduleSlotsGetCmd()
          return parseJsonSafe<import('@/contracts/r21').BriefingScheduleSlot[]>(res.payloadJson) ?? []
        },
        async saveScheduleSlots(slots) {
          const res = await commands.scheduleSlotsSaveCmd(JSON.stringify(slots))
          return parseJsonSafe<{ ok: boolean; slots?: import('@/contracts/r21').BriefingScheduleSlot[]; error?: string }>(res.payloadJson) ?? { ok: false }
        },
        async saveSmtpSecret(password) {
          const res = await commands.smtpSaveSecretCmd(password)
          return parseJsonSafe<{ ok: boolean; error?: string }>(res.payloadJson) ?? { ok: false }
        },
        async deleteSmtpSecret() {
          const ok = await commands.smtpDeleteSecretCmd()
          return { ok }
        },
        async sendEmail(request) {
          const res = await commands.smtpSendEmailCmd(JSON.stringify(request))
          return parseJsonSafe<import('@/contracts/r21').SmtpSendResult>(res.payloadJson) ?? { ok: false }
        },
      },
      stats: {
        async getReadingStats(days = 30) {
          const res = await commands.readingStatsGetCmd(days)
          return parseJsonSafe<import('@/contracts/r21').ReadingStats>(res.payloadJson) ?? {
            generatedAt: new Date().toISOString(),
            windowDays: days,
            totalRead: 0,
            readToday: 0,
            readLast7d: 0,
            readLast30d: 0,
            streakDays: 0,
            daily: [],
            byCategory: [],
            byDomain: [],
            noisySources: [],
            topSources: [],
          }
        },
        async batchMarkRead(request) {
          const res = await commands.batchMarkReadCmd(request.itemKeys ?? [])
          return parseJsonSafe<import('@/contracts/r21').BatchTriageResult>(res.payloadJson) ?? { ok: false, affected: 0 }
        },
        async batchAddToDossier() {
          return { ok: false, affected: 0, error: m1NotEnabled() }
        },
        async batchOfflineCache() {
          return { ok: false, affected: 0, error: m1NotEnabled() }
        },
        async disableDeadSources() {
          const res = await commands.disableDeadSourcesCmd()
          return parseJsonSafe<{ ok: boolean; disabled: string[]; error?: string }>(res.payloadJson) ?? { ok: false, disabled: [] }
        },
      },
      diagnostics: {
        async runCheck() {
          const res = await commands.diagnosticsRunCheckCmd()
          return parseJsonSafe<import('@/contracts/r21').DbDiagnosticsReport>(res.payloadJson) ?? {
            ok: true,
            generatedAt: new Date().toISOString(),
            schemaVersion: 1,
            integrity: 'ok',
            pageCount: 0,
            pageSize: 4096,
            freelistCount: 0,
            dbBytes: 0,
            tables: [],
            fts: { docs: 0, ftsRows: 0, healthy: true },
            syncQueue: { outbox: 0, outboxFailed: 0, runningRuns: 0, tombstones: 0 },
          }
        },
        async vacuum() {
          const res = await commands.diagnosticsVacuumCmd()
          return parseJsonSafe<import('@/contracts/r21').DbDiagnosticsReport>(res.payloadJson) ?? bridge.r21!.diagnostics.runCheck()
        },
        async rebuildFts() {
          const res = await commands.diagnosticsRebuildFtsCmd()
          return parseJsonSafe<{ ok: boolean; rebuilt: number }>(res.payloadJson) ?? { ok: true, rebuilt: 0 }
        },
      },
    },
    r22: {
      feedGroups: {
        async list() {
          const res = await commands.feedGroupsListCmd()
          return parseJsonSafe<import('@/contracts/r22').FeedGroupsListResult>(res.payloadJson) ?? { groups: [] }
        },
        async assign(input) {
          const res = await commands.feedGroupsAssignCmd(
            input.groupName ?? 'Default',
            input.feedUrl,
            input.feedTitle ?? input.feedUrl,
          )
          return parseJsonSafe<import('@/contracts/r22').FeedGroupAssignResult>(res.payloadJson) ?? { ok: false }
        },
      },
      comments: {
        async fetchArticle(request): Promise<ArticleCommentsResult> {
          const res = await commands.fetchArticleCommentsCmd(JSON.stringify(request))
          return (
            parseJsonSafe<ArticleCommentsResult>(res.payloadJson) ?? {
              ok: false,
              scope: 'article',
              targetId: request.url,
              url: request.url,
              title: request.title ?? request.url,
              sources: [],
              comments: [],
              totalCount: 0,
              fromCache: false,
              fetchedAt: new Date().toISOString(),
              error: m1NotEnabled(),
            }
          )
        },
        async fetchTopic(request): Promise<TopicDiscussionsResult> {
          const res = await commands.fetchTopicDiscussionsCmd(
            request.topicId,
            request.forceRefresh ?? null,
            request.searchHackerNews ?? null,
            request.allowLiveFetch ?? null,
          )
          return (
            parseJsonSafe<TopicDiscussionsResult>(res.payloadJson) ?? {
              ok: false,
              scope: 'topic',
              topicId: request.topicId,
              headline: request.topicId,
              sources: [],
              comments: [],
              totalCount: 0,
              fromCache: false,
              fetchedAt: new Date().toISOString(),
              error: m1NotEnabled(),
            }
          )
        },
        async synthesize(request) {
          const res = await commands.commentSynthesizeCmd(request.title, JSON.stringify(request.comments))
          return (
            parseJsonSafe<import('@/contracts/r22').CommentSynthesisResult>(res.payloadJson) ?? {
              ok: false,
              status: 'failed' as const,
              errorCode: 'no_provider' as const,
              errorMessage: m1NotEnabled(),
              disclaimer: '',
              summary: '',
              viewpoints: [],
              citations: [],
              citedCommentIds: [],
              promptTokens: 0,
              completionTokens: 0,
              usageEstimated: false,
              durationMs: 0,
            }
          )
        },
      },
    },
    lanTransfer: {
      async startSession(): Promise<LanTransferStartResult> {
        const res = await commands.lanTransferStartSessionCmd()
        return parseJsonSafe<LanTransferStartResult>(res.payloadJson) ?? { ok: false }
      },
      async stopSession() {
        const ok = await commands.lanTransferStopSessionCmd()
        return { ok }
      },
      async status() {
        const res = await commands.lanTransferStatusCmd()
        return (
          parseJsonSafe<{ active: boolean; session?: LanTransferSessionInfo; syncCount?: number }>(
            res.payloadJson,
          ) ?? { active: false, syncCount: 0 }
        )
      },
      async exportGnxfer(input): Promise<LanTransferGnxferExportResult> {
        const res = await commands.lanTransferExportGnxferCmd(
          input.passphrase,
          input.includeCredentials ?? false,
        )
        return (
          parseJsonSafe<LanTransferGnxferExportResult>(res.payloadJson) ?? {
            ok: false,
            byteSize: 0,
          }
        )
      },
      async importGnxfer(input): Promise<LanTransferGnxferImportResult> {
        const res = await commands.lanTransferImportGnxferCmd(input.packageText, input.passphrase)
        return parseJsonSafe<LanTransferGnxferImportResult>(res.payloadJson) ?? { ok: false }
      },
    },
    r23: {
      savedSearches: {
        async list(): Promise<SavedSearch[]> {
          const res = await commands.listSavedSearchesCmd()
          return parseJsonSafe<SavedSearch[]>(res.payloadJson) ?? []
        },
        async save(input): Promise<SavedSearchMutationResult> {
          const res = await commands.saveSavedSearchCmd(JSON.stringify(input))
          return parseJsonSafe<SavedSearchMutationResult>(res.payloadJson) ?? { ok: false }
        },
        async remove(id) {
          const ok = await commands.deleteSavedSearchCmd(id)
          return { ok }
        },
        async setPinned(id, pinned) {
          const ok = await commands.setSavedSearchPinnedCmd(id, pinned)
          return { ok }
        },
      },
      deepLink: {
        async getStatus() {
          const res = await commands.deepLinkGetStatusCmd()
          return (
            parseJsonSafe<import('@/contracts/r23').DeepLinkProtocolStatus>(res.payloadJson) ?? {
              portable: false,
              supported: false,
              enabled: false,
              registered: false,
            }
          )
        },
        async setEnabled(enabled) {
          const res = await commands.deepLinkSetEnabledCmd(enabled)
          return (
            parseJsonSafe<import('@/contracts/r23').DeepLinkProtocolStatus>(res.payloadJson) ?? {
              portable: false,
              supported: false,
              enabled: false,
              registered: false,
            }
          )
        },
        async consumePending() {
          const res = await commands.deepLinkConsumePendingCmd()
          return parseJsonSafe<import('@/contracts/r23').DeepLinkEventPayload[]>(res.payloadJson) ?? []
        },
        onOpen(listener) {
          let active = true
          let unlisten: (() => void) | null = null
          void events.deepLinkOpenEvent
            .listen((ev) => {
              if (!active) return
              const parsed = parseJsonSafe<import('@/contracts/r23').DeepLinkEventPayload>(
                ev.payload.payloadJson,
              )
              if (parsed) listener(parsed)
            })
            .then((fn) => {
              if (!active) {
                fn()
              } else {
                unlisten = fn
              }
            })
            .catch(() => {})
          return () => {
            active = false
            unlisten?.()
          }
        },
      },
      localDocs: {
        async import(input) {
          const res = await commands.importLocalDocCmd(input.fileName, input.content)
          return parseJsonSafe<{ ok: boolean; doc?: LocalImportedDocMeta; error?: string }>(res.payloadJson) ?? {
            ok: false,
          }
        },
        async list(): Promise<LocalImportedDocMeta[]> {
          const res = await commands.listLocalDocsCmd()
          return parseJsonSafe<LocalImportedDocMeta[]>(res.payloadJson) ?? []
        },
        async get(id): Promise<LocalImportedDoc | null> {
          const res = await commands.getLocalDocCmd(id)
          return parseJsonSafe<LocalImportedDoc>(res.payloadJson)
        },
        async remove(id) {
          const ok = await commands.deleteLocalDocCmd(id)
          return { ok }
        },
      },
      readingHistory: {
        async record(input): Promise<ReadingHistoryRecordResult> {
          const res = await commands.recordReadingHistoryCmd(JSON.stringify(input))
          return parseJsonSafe<ReadingHistoryRecordResult>(res.payloadJson) ?? { ok: false }
        },
        async list(query): Promise<ReadingHistoryListResult> {
          const res = await commands.listReadingHistoryCmd(
            query?.query ?? null,
            query?.limit ?? null,
            query?.offset ?? null,
          )
          return (
            parseJsonSafe<ReadingHistoryListResult>(res.payloadJson) ?? {
              ok: true,
              items: [],
              total: 0,
            }
          )
        },
        async remove(url): Promise<ReadingHistoryMutationResult> {
          const res = await commands.removeReadingHistoryCmd(url)
          return parseJsonSafe<ReadingHistoryMutationResult>(res.payloadJson) ?? { ok: false }
        },
        async clear(): Promise<ReadingHistoryMutationResult> {
          const res = await commands.clearReadingHistoryCmd()
          return parseJsonSafe<ReadingHistoryMutationResult>(res.payloadJson) ?? { ok: false }
        },
      },
      audio: {
        async recentStates(options): Promise<AudioPlaybackState[]> {
          const res = await commands.recentAudioStatesCmd(
            options?.kind ?? null,
            options?.limit ?? null,
          )
          return parseJsonSafe<AudioPlaybackState[]>(res.payloadJson) ?? []
        },
        async removeState(audioUrl) {
          const ok = await commands.removeAudioStateCmd(audioUrl)
          return { ok }
        },
      },
      articleExport: {
        async exportPdf(input) {
          const res = await commands.exportArticlePdfCmd(JSON.stringify(input))
          return (
            parseJsonSafe<{ ok: boolean; filePath?: string; bytes?: number; error?: string }>(
              res.payloadJson,
            ) ?? { ok: false }
          )
        },
      },
      entityProfile: {
        async get(input): Promise<EntityProfileResult> {
          const dto = await commands.getEntityProfile(input.entity, input.days ?? 30)
          const parsed = parseJsonSafe<EntityProfileResult>(dto.payloadJson)
          if (parsed) return parsed
          return {
            entity: input.entity,
            aliases: [],
            days: input.days ?? 30,
            generatedAt: new Date().toISOString(),
            topicCount: 0,
            sourceCount: 0,
            daily: [],
            topics: [],
            rumors: { unverified: 0, confirmed: 0, debunked: 0, disputed: 0, marketSignal: 0, items: [] },
            differences: { total: 0, numeric: 0, date: 0, status: 0, samples: [] },
            coverage: { averageBlindspotCount: 0, averageTemperatureGap: 0, cnSentimentAvg: 0, enSentimentAvg: 0 },
            githubRepos: [],
            dossierIds: [],
          }
        },
      },
      curation: {
        async list() {
          const rows = await commands.listTopicCurations()
          return rows.map(mapTopicCurationOverride)
        },
        async merge(input) {
          const dto = await commands.mergeTopicsManual(
            input.sourceTopicId,
            input.targetTopicId,
            input.reason ?? null,
          )
          return mapTopicCurationResult(dto)
        },
        async split(input) {
          const dto = await commands.splitTopicSourceManual(
            input.topicId,
            input.sourceId,
            input.newHeadline ?? null,
          )
          return mapTopicCurationResult(dto)
        },
        async revert(id) {
          const dto = await commands.revertTopicCurationManual(id)
          return mapTopicCurationResult(dto)
        },
      },
      github: {
        async releaseHighlights() {
          return []
        },
        async relatedTopics() {
          return []
        },
      },
      diagnostics: {
        async exportBundle() {
          const res = await commands.diagnosticsExportBundleCmd(null)
          return (
            parseJsonSafe<{ ok: boolean; filePath?: string; error?: string }>(res.payloadJson) ?? {
              ok: false,
              error: m1NotEnabled(),
            }
          )
        },
      },
    },
    platform: 'win32',
    openCapture: async () => {},
    closeCapture: async () => {},
    minimize: () => adapter.desktop!.minimizeWindow(),
    toggleMaximize: () => adapter.desktop!.toggleMaximizeWindow(),
    isMaximized: () => adapter.desktop!.isWindowMaximized(),
    close: () => adapter.desktop!.closeWindow(),
    onMaximizedChange: (cb) => adapter.desktop!.onWindowMaximizedChange(cb),
    onFocusChange: (cb) => adapter.desktop!.onWindowFocusChange(cb),
    openExternal: (url) => commands.openExternalUrl(url),
    readClipboardImageDataUrl: async () => null,
    onCaptureFocus: () => () => {},
    getSettings: () => adapter.settings.load(),
    saveSettings: async (settings) => {
      await adapter.settings.save(settings as SettingsV1)
      return true
    },
    getWorkspace: () => adapter.workspace.load(),
    saveWorkspace: async (ws) => {
      await adapter.workspace.save(ws as WorkspaceV1)
      return true
    },
    resetWorkspace: async () => {
      await adapter.workspace.reset()
      return true
    },
    translateBatch: (req) => adapter.translation.translateBatch(req),
    listCredentials: () => adapter.credentials.list(),
    saveCredential: (id, key) => adapter.credentials.save(id, key),
    deleteCredential: async (id) => {
      await adapter.credentials.remove(id)
      return { ok: true }
    },
    clearAllCredentials: async () => {
      await adapter.credentials.clearAll()
      return { ok: true }
    },
    getCaptureShortcut: async () => '',
    updateCaptureShortcut: (acc) => adapter.desktop!.updateCaptureShortcut(acc),
    probeOllama: (baseUrl) => adapter.desktop!.probeOllama(baseUrl),
    probeProviderModels: async (payload) => {
      const res = await commands.probeProviderModelsCmd(payload.providerId ?? '', payload.kind, payload.baseUrl)
      return parseJsonSafe<import('@/env').DesktopModelProbeResult>(res.payloadJson) ?? { ok: false, models: [], latencyMs: 0 }
    },
    getDiagnosticsMeta: () => adapter.desktop!.getDiagnosticsMeta(),
    backendListClusters: (page) => adapter.backend.listClusters(page),
    backendListFeeds: () => adapter.backend.listFeeds(),
    backendDebate: (input) => adapter.backend.runDebate(input),
    backendDebateRuns: (topicId) => adapter.backend.listDebateRuns(topicId),
    backendDebateRun: (runId) => adapter.backend.getDebateRun(runId),
    swarmRun: (input) => adapter.swarm.run(input),
    swarmAbort: (runId) => adapter.swarm.abort(runId),
    swarmRuns: (topicId) => adapter.swarm.listRuns(topicId),
    swarmRunDetail: (runId) => adapter.swarm.getRun(runId),
    swarmDeleteRun: (runId) => adapter.swarm.deleteRun(runId),
    swarmInterviews: (runId, cohortId) => adapter.swarm.listInterviews(runId, cohortId),
    swarmInterview: (input) => adapter.swarm.ask(input),
    swarmInterviewAbort: (runId, cohortId) => adapter.swarm.abortInterview(runId, cohortId),
    swarmInterviewFailedUsage: (runId, cohortId) => adapter.swarm.listFailedInterviewUsage(runId, cohortId),
    swarmClearInterviews: (runId, cohortId) => adapter.swarm.clearInterviews(runId, cohortId),
    mcpGetStatus: async () => {
      const res = await commands.mcpGetStatusCmd()
      return parseJsonSafe<import('@/contracts/agent').AgentApiStatus>(res.payloadJson) ?? {
        enabled: false,
        running: false,
        port: 18421,
        url: 'http://127.0.0.1:18421/mcp',
        tokenConfigured: false,
        allowWrites: false,
        allowAiExecution: false,
        allowWebhookPush: false,
      }
    },
    mcpSetConfig: async (patch) => {
      const res = await commands.mcpSetConfigCmd(JSON.stringify(patch))
      return parseJsonSafe<{ ok: boolean; status: import('@/contracts/agent').AgentApiStatus; error?: string }>(res.payloadJson) ?? {
        ok: false,
        status: await bridge.mcpGetStatus!(),
      }
    },
    mcpRotateToken: async () => {
      const res = await commands.mcpRotateTokenCmd()
      return parseJsonSafe<{ ok: boolean; status: import('@/contracts/agent').AgentApiStatus; error?: string }>(res.payloadJson) ?? {
        ok: false,
        status: await bridge.mcpGetStatus!(),
      }
    },
    mcpGetClientConfig: async (kind) => {
      const res = await commands.mcpGetClientConfigCmd(kind)
      return parseJsonSafe<{ ok: boolean; kind?: import('@/contracts/agent').AgentClientKind; text?: string; error?: string }>(res.payloadJson) ?? { ok: false }
    },
    automationListRuleMatches: async (req) => {
      const res = await commands.automationListRuleMatchesCmd(req?.ruleId ?? null, req?.limit ?? null)
      return parseJsonSafe<Array<{ ruleId: string; entityKind: string; entityId: string; matchedAt: string; actions: string[] }>>(res.payloadJson) ?? []
    },
    automationSaveWebhookSecret: async (channelId, payload) => {
      const res = await commands.automationSaveWebhookSecretCmd(channelId, JSON.stringify(payload))
      return parseJsonSafe<{ ok: boolean; maskedEndpoint?: string; error?: string }>(res.payloadJson) ?? { ok: false }
    },
    automationDeleteWebhookSecret: async (channelId) => {
      const ok = await commands.automationDeleteWebhookSecretCmd(channelId)
      return { ok }
    },
    automationTestWebhook: async (channelId) => {
      const res = await commands.automationTestWebhookCmd(channelId)
      return parseJsonSafe<{ ok: boolean; status?: string; httpStatus?: number; error?: string }>(res.payloadJson) ?? { ok: false }
    },
    automationListDeliveries: async (limit) => {
      const res = await commands.automationListDeliveriesCmd(limit ?? null)
      return parseJsonSafe<import('@/contracts/automation').WebhookDeliveryRecord[]>(res.payloadJson) ?? []
    },
    briefingGet: (dateKey) => adapter.briefing.get(dateKey),
    briefingList: (limit) => adapter.briefing.list(limit),
    briefingGenerate: (opts) => adapter.briefing.generate(opts),
    backendTopicDetail: (id) => adapter.backend.getTopicDetail(id),
    backendTopicTimeline: (id) => adapter.backend.getTopicTimeline(id),
    backendBurstRadar: (opts) => adapter.backend.getBurstRadar(opts),
    backendReclusterRecent: (opts) => adapter.backend.reclusterRecent(opts),
    backendSetSourceProxyMode: (key, mode) => adapter.backend.setSourceProxyMode(key, mode),
    backendSyncAll: (opts) => adapter.backend.syncAll(opts),
    backendSyncAdapter: (id) => adapter.backend.syncAdapter(id),
    backendAdapterStatuses: (mode) => adapter.backend.listAdapterStatuses(mode),
    backendChannelItems: (q) => adapter.backend.listChannelItems(q),
    backendChannelPreviews: (q) => adapter.backend.listChannelPreviews(q),
    backendReadArticle: (input) => adapter.backend.readArticle(input),
    backendSearchLocal: (q) => adapter.backend.searchLocal(q),
    backendProxyImage: (url) => adapter.backend.proxyImage(url),
    readStateList: () => adapter.readState.list(),
    readStateMarkRead: (keys) => adapter.readState.markRead(keys),
    readStateMarkUnread: (keys) => adapter.readState.markUnread(keys),
    highlightsList: (filter) => adapter.highlights.list(filter),
    highlightsCreate: (input) => adapter.highlights.create(input),
    highlightsUpdate: (input) => adapter.highlights.update(input),
    highlightsDelete: (id) => adapter.highlights.remove(id),
    readingProgressGet: (url) => adapter.readingProgress.get(url),
    readingProgressSave: (input) => adapter.readingProgress.save(input),
    readingProgressList: (limit) => adapter.readingProgress.list(limit),
    offlineCacheArticle: (input) => adapter.offlineMedia.cacheArticle(input),
    offlineCacheBatch: (inputs) => adapter.offlineMedia.cacheBatch(inputs),
    offlineUnpinArticle: (url) => adapter.offlineMedia.unpinArticle(url),
    offlineMediaStats: () => adapter.offlineMedia.getStats(),
    offlineClearMedia: () => adapter.offlineMedia.clear(),
    vaultPickDirectory: () => adapter.vault.pickDirectory(),
    vaultExportMarkdown: (req) => adapter.vault.exportMarkdown(req),
    vaultSaveAsMarkdown: (req) => adapter.vault.saveAsMarkdown(req),
    backupExportFile: () => adapter.desktop!.backup!.exportFile(),
    backupImportFile: () => adapter.desktop!.backup!.importFile(),
    searchQuery: (input) => adapter.search.query(input),
    searchStats: () => adapter.search.stats(),
    searchRebuild: () => adapter.search.rebuild(),
    readerWebOpen: (url, bounds) => readerWebApi.open(url, bounds),
    readerWebSetBounds: (bounds) => readerWebApi.setBounds(bounds),
    readerWebSetVisible: (visible) => readerWebApi.setVisible(visible),
    readerWebClose: () => readerWebApi.close(),
    readerWebReload: () => readerWebApi.reload(),
    readerWebGoBack: () => readerWebApi.goBack(),
    readerWebGoForward: () => readerWebApi.goForward(),
    readerWebClearSession: () => readerWebApi.clearSession(),
    readerWebToggleMute: () => readerWebApi.toggleMute(),
    readerWebBilingualToggle: () => readerWebApi.bilingualToggle(),
    readerWebBilingualSwitchEngine: (engine) => readerWebApi.switchBilingualEngine(engine),
    readerWebBilingualRestore: () => readerWebApi.restoreBilingual(),
    readerWebFindInPage: (query, opts) => readerWebApi.findInPage(query, opts),
    readerWebStopFind: () => readerWebApi.stopFind(),
    readerWebScrollToTop: (smooth) => readerWebApi.scrollToTop(smooth),
    onReaderWebState: (cb) => readerWebApi.onState(cb),
    getRuntimeCapabilities: () => adapter.desktop!.getRuntimeCapabilities!(),
    openUserDataDir: () => adapter.desktop!.openUserDataDir!(),
    openLogsDir: () => adapter.desktop!.openLogsDir!(),
    relaunchApp: () => adapter.desktop!.relaunchApp!(),
  }
  setActiveDesktopBridge(bridge)

  return adapter
}
