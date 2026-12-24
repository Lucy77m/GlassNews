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
import type { WorkspaceV1 } from '@/contracts/workspace'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { migrateSettings } from '@/settings/defaults'
import { unavailableConnectivity, unavailableRecluster, unavailableSourceProbe } from './source-health-fallback'
import { setActiveDesktopBridge } from './desktop-bridge'
import {
  commands,
  events,
  tauriEvents,
  type ArticleBlockDto_Serialize,
  type ArticleDocumentDto_Serialize,
  type ReaderWebStateDto_Serialize,
  type SourceAdapterStatusDto_Serialize,
  type SourceItemDto_Serialize,
  type TopicClusterDto_Serialize,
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
      return false
    },
    async goForward(): Promise<boolean> {
      return false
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
      return {
        ...lastReaderState,
        bilingual: { ...lastReaderState.bilingual, error: m1NotEnabled() },
      }
    },
    async switchBilingualEngine(engine: ReaderWebBilingualEngine): Promise<ReaderWebState> {
      return {
        ...lastReaderState,
        bilingual: { ...lastReaderState.bilingual, engine, error: m1NotEnabled() },
      }
    },
    async restoreBilingual(): Promise<ReaderWebState> {
      return lastReaderState
    },
    async findInPage(): Promise<number> {
      return 0
    },
    async stopFind(): Promise<boolean> {
      return false
    },
    async scrollToTop(): Promise<boolean> {
      return false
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
      async list(): Promise<ArticleHighlight[]> {
        return []
      },
      async create(_input: CreateHighlightInput): Promise<ArticleHighlight> {
        throw new Error(m1NotEnabled())
      },
      async update(_input: UpdateHighlightInput): Promise<ArticleHighlight | null> {
        return null
      },
      async remove(): Promise<boolean> {
        return false
      },
    },
    readingProgress: {
      async get(): Promise<ReadingProgress | null> {
        return null
      },
      async save(_input: SaveReadingProgressInput): Promise<ReadingProgress | null> {
        return null
      },
      async list(): Promise<ReadingProgress[]> {
        return []
      },
    },
    offlineMedia: {
      async cacheArticle(input: BackendReadArticleInput): Promise<OfflineSnapshotResult> {
        return {
          ok: false,
          articleUrl: input.url,
          normalizedUrl: input.url,
          pinned: false,
          mediaCount: 0,
          mediaBytes: 0,
          error: m1NotEnabled(),
        }
      },
      async cacheBatch(inputs: BackendReadArticleInput[]): Promise<OfflineSnapshotResult[]> {
        return Promise.all(inputs.map((item) => this.cacheArticle(item)))
      },
      async unpinArticle(): Promise<boolean> {
        return false
      },
      async getStats(): Promise<OfflineMediaStats> {
        return { fileCount: 0, totalBytes: 0, limitMb: 200, pinnedArticleCount: 0 }
      },
      async clear(): Promise<{ deletedFiles: number; freedBytes: number; stats: OfflineMediaStats }> {
        return {
          deletedFiles: 0,
          freedBytes: 0,
          stats: { fileCount: 0, totalBytes: 0, limitMb: 200, pinnedArticleCount: 0 },
        }
      },
    },
    vault: {
      async pickDirectory(): Promise<VaultDirectoryPickResult> {
        return { ok: false, error: m1NotEnabled() }
      },
      async exportMarkdown(_request: VaultExportRequest): Promise<VaultExportResult> {
        return { ok: false, error: m1NotEnabled() }
      },
      async saveAsMarkdown(): Promise<VaultExportResult> {
        return { ok: false, error: m1NotEnabled() }
      },
    },
    briefing: {
      async get(): Promise<DailyBriefing | null> {
        return null
      },
      async list(): Promise<DailyBriefingSummary[]> {
        return []
      },
      async generate(options?: { dateKey?: string; sinceAt?: string }): Promise<DailyBriefing> {
        const now = new Date()
        const dateKey = options?.dateKey || now.toISOString().slice(0, 10)
        return {
          id: `briefing:${dateKey}`,
          dateKey,
          generatedAt: now.toISOString(),
          sinceAt: options?.sinceAt,
          leadSummary: m1NotEnabled(),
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
        return []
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
      async getTopicTimeline(): Promise<TopicTimelineResult | null> {
        return null
      },
      async getBurstRadar(options?: BurstRadarOptions): Promise<BurstRadarSnapshot> {
        const windowHours = options?.windowHours ?? 24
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
      async runDebate(_input: BackendDebateInput): Promise<BackendDebateResult> {
        return { ok: false, error: m1NotEnabled() }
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
      async setSourceProxyMode() {
        return { ok: false, error: m1NotEnabled() }
      },
      async reclusterRecent(options) {
        return unavailableRecluster(options)
      },
      async listDebateRuns(): Promise<BackendDebateRun[]> {
        return []
      },
      async getDebateRun(): Promise<BackendDebateRun | null> {
        return null
      },
      async syncAll(options?: BackendSyncAllOptions): Promise<BackendSyncAllResult> {
        const res = await commands.syncBackendAll({
          networkMode: options?.networkMode ?? 'cn-direct',
          enabledAdapterIds: options?.enabledAdapterIds ?? null,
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
      async run(_input: BackendSwarmInput): Promise<BackendSwarmResult> {
        return { ok: false, errorCode: 'unsupported', error: m1NotEnabled() }
      },
      async abort(): Promise<boolean> {
        return false
      },
      async listRuns(): Promise<BackendSwarmRun[]> {
        return []
      },
      async getRun(): Promise<BackendSwarmRun | null> {
        return null
      },
      async deleteRun(): Promise<boolean> {
        return false
      },
      async listInterviews(): Promise<SwarmInterviewRecord[]> {
        return []
      },
      async ask(_input: BackendSwarmInterviewInput): Promise<BackendSwarmInterviewResult> {
        return { ok: false, errorCode: 'unsupported', error: m1NotEnabled() }
      },
      async abortInterview(): Promise<boolean> {
        return false
      },
      async listFailedInterviewUsage() {
        return []
      },
      async clearInterviews(): Promise<boolean> {
        return false
      },
      onEvent(_callback: (event: SwarmProgressEvent) => void): () => void {
        return () => {}
      },
    },
    desktop: {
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
      async probeOllama() {
        return { ok: false, models: [], latencyMs: 0, error: m1NotEnabled() }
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
      readerWeb: readerWebApi,
    },
  }

  // Expose unified desktop bridge for `src/platform/*-bridge.ts` callers.
  const bridge: GlassNewsDesktopBridge = {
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
    getDiagnosticsMeta: () => adapter.desktop!.getDiagnosticsMeta(),
    backendListClusters: (page) => adapter.backend.listClusters(page),
    backendTopicDetail: (id) => adapter.backend.getTopicDetail(id),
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
    searchQuery: (input) => adapter.search.query(input),
    searchStats: () => adapter.search.stats(),
    searchRebuild: () => adapter.search.rebuild(),
    readerWebOpen: (url, bounds) => readerWebApi.open(url, bounds),
    readerWebSetBounds: (bounds) => readerWebApi.setBounds(bounds),
    readerWebSetVisible: (visible) => readerWebApi.setVisible(visible),
    readerWebClose: () => readerWebApi.close(),
    readerWebReload: () => readerWebApi.reload(),
    readerWebClearSession: () => readerWebApi.clearSession(),
    readerWebToggleMute: () => readerWebApi.toggleMute(),
    onReaderWebState: (cb) => readerWebApi.onState(cb),
  }
  setActiveDesktopBridge(bridge)

  return adapter
}
