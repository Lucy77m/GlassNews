import { showToast } from '@/lib/toast-store'
import { unavailableConnectivity, unavailableRecluster, unavailableSourceProbe } from './source-health-fallback'
import type {
  TranslationBatchRequest,
  TranslationBatchResponse,
  TranslationCacheStoreV1,
} from '@/contracts/translation'
import type { WorkspaceV1 } from '@/contracts/workspace'
import type {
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
  BackendImageProxyResult,
  BackendReadArticleInput,
  BackendSearchHit,
  BackendSearchQuery,
  BackendSnapshotRecord,
  BackendSyncAllOptions,
  BackendSyncAllResult,
  BackendSyncProgress,
  BackendSyncResult,
  BackendTopicDetail,
  BackendTopicRefreshResult,
  FeedSubscription,
  ReaderWebBilingualEngine,
  ReaderWebState,
  SourceAdapterStatus,
} from '@/contracts/backend'
import type { NetworkMode, Platform, SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { BurstRadarOptions, BurstRadarSnapshot, TopicTimelineResult } from '@/contracts/lifecycle'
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
  AlertBatchEvent,
  AlertItem,
  ArticleHighlight,
  CreateHighlightInput,
  DailyBriefing,
  DailyBriefingQuery,
  DailyBriefingSummary,
  HighlightColor,
  OfflineMediaStats,
  OfflineSnapshotResult,
  ReadingProgress,
  ReadingProgressWriteInput,
  SearchIndexStats,
  SearchQueryInput,
  SearchQueryResult,
  UpdateHighlightInput,
  VaultDirectoryPickResult,
  VaultExportRequest,
  VaultExportResult,
} from '@/contracts/r8'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { createBrowserPlatformAdapter } from './browser-adapter'
import type {
  GlassNewsDesktopBridge,
  PlatformAdapter,
  PlatformCredentialSummary,
} from './types'
import { tr } from '@/i18n/runtime'

function readerWebUnavailable(engine: ReaderWebBilingualEngine = 'free-direct'): ReaderWebState {
  return {
    visible: false,
    url: '',
    title: '',
    loading: false,
    canGoBack: false,
    canGoForward: false,
    audible: false,
    muted: false,
    bilingual: {
      active: false, status: 'idle', engine, targetLang: 'zh-CN', translated: 0, pending: 0, total: 0,
    },
    error: tr('common.theCurrentOperatingEnvironmentDoes'),
  }
}

export function createElectronPlatformAdapter(
  desktopApi: GlassNewsDesktopBridge,
): PlatformAdapter {
  const browserFallback = createBrowserPlatformAdapter({
    runtime: 'browser',
    storagePrefix: 'glassnews',
  })

  return {
    runtime: 'electron',
    storageBackend: 'electron-ipc',
    capabilities: {
      hasWindowControls: true,
      hasGlobalShortcut: true,
      hasLocalOllamaProbe: true,
      hasLiquidGlass: true,
      hasNativeSecureStorage: true,
      hasNativeNotifications: true,
      hasEmbeddedWebView: Boolean(desktopApi.readerWebOpen),
    },
    workspace: {
      async load(): Promise<WorkspaceV1 | null> {
        if (desktopApi.getWorkspace) {
          return (await desktopApi.getWorkspace()) as WorkspaceV1 | null
        }
        return browserFallback.workspace.load()
      },
      async save(data: WorkspaceV1): Promise<void> {
        if (desktopApi.saveWorkspace) {
          if (await desktopApi.saveWorkspace(data) === false) throw new Error(tr('common.failedToSaveWorkbench'))
          return
        }
        await browserFallback.workspace.save(data)
      },
      async reset(): Promise<void> {
        if (desktopApi.resetWorkspace) {
          if (await desktopApi.resetWorkspace() === false) throw new Error(tr('common.workbenchResetFailed'))
          return
        }
        await browserFallback.workspace.reset()
      },
    },
    readState: {
      async list(): Promise<string[]> {
        if (desktopApi.readStateList) {
          return desktopApi.readStateList()
        }
        return browserFallback.readState.list()
      },
      async markRead(keys: string[]): Promise<string[]> {
        if (desktopApi.readStateMarkRead) {
          return desktopApi.readStateMarkRead(keys)
        }
        return browserFallback.readState.markRead(keys)
      },
      async markUnread(keys: string[]): Promise<string[]> {
        if (desktopApi.readStateMarkUnread) {
          return desktopApi.readStateMarkUnread(keys)
        }
        return browserFallback.readState.markUnread(keys)
      },
    },
    highlights: {
      async list(filter?: {
        articleUrl?: string
        color?: HighlightColor
        query?: string
        limit?: number
      }): Promise<ArticleHighlight[]> {
        if (desktopApi.highlightsList) {
          return desktopApi.highlightsList(filter)
        }
        return browserFallback.highlights.list(filter)
      },
      async create(input: CreateHighlightInput): Promise<ArticleHighlight> {
        if (desktopApi.highlightsCreate) {
          return desktopApi.highlightsCreate(input)
        }
        return browserFallback.highlights.create(input)
      },
      async update(input: UpdateHighlightInput): Promise<ArticleHighlight | null> {
        if (desktopApi.highlightsUpdate) {
          return desktopApi.highlightsUpdate(input)
        }
        return browserFallback.highlights.update(input)
      },
      async remove(id: string): Promise<boolean> {
        if (desktopApi.highlightsDelete) {
          return desktopApi.highlightsDelete(id)
        }
        return browserFallback.highlights.remove(id)
      },
    },
    readingProgress: {
      async get(articleUrl: string): Promise<ReadingProgress | null> {
        if (desktopApi.readingProgressGet) {
          return desktopApi.readingProgressGet(articleUrl)
        }
        return browserFallback.readingProgress.get(articleUrl)
      },
      async save(input: ReadingProgressWriteInput): Promise<ReadingProgress | null> {
        if (desktopApi.readingProgressSave) {
          return desktopApi.readingProgressSave(input)
        }
        return browserFallback.readingProgress.save(input)
      },
      async list(limit?: number): Promise<ReadingProgress[]> {
        if (desktopApi.readingProgressList) {
          return desktopApi.readingProgressList(limit)
        }
        return browserFallback.readingProgress.list(limit)
      },
    },
    offlineMedia: {
      async cacheArticle(input: BackendReadArticleInput): Promise<OfflineSnapshotResult> {
        if (desktopApi.offlineCacheArticle) {
          return desktopApi.offlineCacheArticle(input)
        }
        return browserFallback.offlineMedia.cacheArticle(input)
      },
      async cacheBatch(inputs: BackendReadArticleInput[]): Promise<OfflineSnapshotResult[]> {
        if (desktopApi.offlineCacheBatch) {
          return desktopApi.offlineCacheBatch(inputs)
        }
        return browserFallback.offlineMedia.cacheBatch(inputs)
      },
      async unpinArticle(articleUrl: string): Promise<boolean> {
        if (desktopApi.offlineUnpinArticle) {
          return desktopApi.offlineUnpinArticle(articleUrl)
        }
        return browserFallback.offlineMedia.unpinArticle(articleUrl)
      },
      async getStats(): Promise<OfflineMediaStats> {
        if (desktopApi.offlineMediaStats) {
          return desktopApi.offlineMediaStats()
        }
        return browserFallback.offlineMedia.getStats()
      },
      async clear(): Promise<{ deletedFiles: number; freedBytes: number; stats: OfflineMediaStats }> {
        if (desktopApi.offlineClearMedia) {
          return desktopApi.offlineClearMedia()
        }
        return browserFallback.offlineMedia.clear()
      },
    },
    vault: {
      async pickDirectory(): Promise<VaultDirectoryPickResult> {
        if (desktopApi.vaultPickDirectory) {
          return desktopApi.vaultPickDirectory()
        }
        return browserFallback.vault.pickDirectory()
      },
      async exportMarkdown(request: VaultExportRequest): Promise<VaultExportResult> {
        if (desktopApi.vaultExportMarkdown) {
          return desktopApi.vaultExportMarkdown(request)
        }
        return browserFallback.vault.exportMarkdown(request)
      },
      async saveAsMarkdown(request: {
        title: string
        markdown: string
        suggestedFilename?: string
      }): Promise<VaultExportResult> {
        if (desktopApi.vaultSaveAsMarkdown) {
          return desktopApi.vaultSaveAsMarkdown(request)
        }
        return browserFallback.vault.saveAsMarkdown(request)
      },
    },
    briefing: {
      async get(dateKey?: string): Promise<DailyBriefing | null> {
        if (desktopApi.briefingGet) {
          return desktopApi.briefingGet(dateKey)
        }
        return browserFallback.briefing.get(dateKey)
      },
      async list(limit?: number): Promise<DailyBriefingSummary[]> {
        if (desktopApi.briefingList) {
          return desktopApi.briefingList(limit)
        }
        return browserFallback.briefing.list(limit)
      },
      async generate(options?: DailyBriefingQuery): Promise<DailyBriefing> {
        if (desktopApi.briefingGenerate) {
          return desktopApi.briefingGenerate(options)
        }
        return browserFallback.briefing.generate(options)
      },
    },
    alerts: {
      async list(): Promise<AlertItem[]> {
        if (desktopApi.alertsList) {
          return desktopApi.alertsList()
        }
        return browserFallback.alerts.list()
      },
      async dismiss(id: string): Promise<AlertItem[]> {
        if (desktopApi.alertsDismiss) {
          return desktopApi.alertsDismiss(id)
        }
        return browserFallback.alerts.dismiss(id)
      },
      async clear(): Promise<void> {
        if (desktopApi.alertsClear) {
          await desktopApi.alertsClear()
          return
        }
        await browserFallback.alerts.clear()
      },
      onBatch(callback: (batch: AlertBatchEvent) => void): () => void {
        if (desktopApi.onAlertsBatch) {
          return desktopApi.onAlertsBatch(callback)
        }
        return browserFallback.alerts.onBatch(callback)
      },
    },
    search: {
      async query(input: SearchQueryInput): Promise<SearchQueryResult> {
        if (desktopApi.searchQuery) {
          return desktopApi.searchQuery(input)
        }
        return browserFallback.search.query(input)
      },
      async stats(): Promise<SearchIndexStats> {
        if (desktopApi.searchStats) {
          return desktopApi.searchStats()
        }
        return browserFallback.search.stats()
      },
      async rebuild(): Promise<SearchIndexStats> {
        if (desktopApi.searchRebuild) {
          return desktopApi.searchRebuild()
        }
        return browserFallback.search.rebuild()
      },
    },
    translation: {
      async loadCache(): Promise<TranslationCacheStoreV1 | null> {
        if (desktopApi.loadTranslationCache) {
          return (await desktopApi.loadTranslationCache()) as TranslationCacheStoreV1 | null
        }
        return browserFallback.translation.loadCache()
      },
      async saveCache(store: TranslationCacheStoreV1): Promise<void> {
        if (desktopApi.saveTranslationCache) {
          if (await desktopApi.saveTranslationCache(store) === false) throw new Error(tr('common.translationCacheFailedToSave'))
          return
        }
        await browserFallback.translation.saveCache(store)
      },
      async clearCache(): Promise<void> {
        if (desktopApi.clearTranslationCache) {
          await desktopApi.clearTranslationCache()
          return
        }
        await browserFallback.translation.clearCache()
      },
      async translateBatch(request: TranslationBatchRequest): Promise<TranslationBatchResponse> {
        if (desktopApi.translateBatch) {
          return desktopApi.translateBatch(request)
        }
        return {
          ok: false,
          errorCode: 'desktop_only',
          message: tr('common.theCurrentDesktopBridgeDoes'),
        }
      },
    },
    settings: {
      loadSyncCache(): SettingsV1 | null {
        return browserFallback.settings.loadSyncCache()
      },
      saveSyncCache(settings: SettingsV1): void {
        browserFallback.settings.saveSyncCache(settings)
      },
      async load(): Promise<unknown | null> {
        return desktopApi.getSettings()
      },
      async save(settings: SettingsV1): Promise<void> {
        if (await desktopApi.saveSettings(settings) === false) throw new Error(tr('common.failedToSaveSettings'))
      },
    },
    credentials: {
      async list(): Promise<Record<string, PlatformCredentialSummary>> {
        return desktopApi.listCredentials()
      },
      async save(providerId: string, apiKey: string) {
        return desktopApi.saveCredential(providerId, apiKey)
      },
      async remove(providerId: string): Promise<void> {
        const result = await desktopApi.deleteCredential(providerId)
        if (!result.ok) throw new Error(tr('common.pleaseUnlockTheSystemKeychain'))
      },
      async clearAll(): Promise<void> {
        const result = await desktopApi.clearAllCredentials()
        if (!result.ok) throw new Error(tr('common.unableToDeleteLocalKey'))
      },
    },
    external: {
      async openUrl(url: string): Promise<void> {
        if (!/^https?:\/\//i.test(url)) return
        if (desktopApi.platform !== 'linux') {
          await desktopApi.openExternal(url)
          return
        }
        // This operation is fire-and-forget in the reader, feeds and GitHub view.
        // Never echo the link (which can include a token) or open an unsafe fallback.
        if (!await desktopApi.openExternal(url).catch(() => false)) {
          showToast(tr('common.unableToOpenTheLink'), 'error')
        }
      },
    },
    notifications: {
      async showDueReview(payload: { title: string; body: string }): Promise<boolean> {
        if (!desktopApi.showDueReviewNotification) return false
        return desktopApi.showDueReviewNotification(payload)
      },
    },
    backend: {
      async listClusters(page?:{offset:number;limit:number}): Promise<TopicCluster[]> {
        return desktopApi.backendListClusters ? desktopApi.backendListClusters(page) : []
      },
      async listFeeds(): Promise<FeedSubscription[]> {
        return desktopApi.backendListFeeds ? desktopApi.backendListFeeds() : []
      },
      async syncFeeds(urls, source): Promise<BackendSyncResult[]> {
        return desktopApi.backendSyncFeeds ? desktopApi.backendSyncFeeds(urls, source) : []
      },
      async capture(input: BackendCaptureInput): Promise<BackendCaptureResult> {
        return desktopApi.backendCapture ? desktopApi.backendCapture(input) : { ok: false, error: tr('common.theLocalDataServiceIs') }
      },
      async listSnapshots(topicId?: string): Promise<BackendSnapshotRecord[]> {
        return desktopApi.backendListSnapshots ? desktopApi.backendListSnapshots(topicId) : []
      },
      async listChanges(topicId?: string | string[]): Promise<BackendChangeRecord[]> {
        return desktopApi.backendListChanges ? desktopApi.backendListChanges(topicId) : []
      },
      async proxyImage(url: string): Promise<BackendImageProxyResult> {
        return desktopApi.backendProxyImage ? desktopApi.backendProxyImage(url) : { ok: false, error: tr('common.imageProxyIsNotEnabled') }
      },
      async getTopicDetail(topicId: string): Promise<BackendTopicDetail | null> {
        return desktopApi.backendTopicDetail ? desktopApi.backendTopicDetail(topicId) : null
      },
      async getTopicTimeline(topicId: string): Promise<TopicTimelineResult | null> {
        return desktopApi.backendTopicTimeline ? desktopApi.backendTopicTimeline(topicId) : null
      },
      async getBurstRadar(options?: BurstRadarOptions): Promise<BurstRadarSnapshot> {
        if (desktopApi.backendBurstRadar) return desktopApi.backendBurstRadar(options)
        const windowHours = options?.windowHours ?? 24
        const now = Date.now()
        const currentHourMs = Math.floor(now / 3_600_000) * 3_600_000
        return {
          generatedAt: new Date(now).toISOString(),
          windowHours,
          hourlyMatrix: Array.from({ length: windowHours }, (_, i) => {
            const hourIso = new Date(currentHourMs - (windowHours - 1 - i) * 3_600_000).toISOString()
            return { hourIso, hourLabel: `${hourIso.slice(11, 13)}:00`, newCount: 0, surgingCount: 0, crossPlatformCount: 0, intensity: 0 }
          }),
          surgingTopics: [],
          newlyAppearedTopics: [],
          crossPlatformTopics: [],
          crossRegionLagTopics: [],
        }
      },
      async refreshTopic(topicId: string, urls: string[]): Promise<BackendTopicRefreshResult> {
        return desktopApi.backendTopicRefresh ? desktopApi.backendTopicRefresh(topicId, urls) : { ok: false, syncResults: [], error: tr('common.theLocalDataServiceIs') }
      },
      async runDebate(input: BackendDebateInput): Promise<BackendDebateResult> {
        return desktopApi.backendDebate ? desktopApi.backendDebate(input) : { ok: false, error: tr('common.theLocalResearchAndJudgment') }
      },
      async getSyncStatus() { return desktopApi.backendSyncStatus ? desktopApi.backendSyncStatus() : [] },
      async probeSources(request) {
        return desktopApi.backendProbeSources?.(request) ?? unavailableSourceProbe()
      },
      async testConnectivity(request) {
        return desktopApi.backendTestConnectivity?.(request) ?? unavailableConnectivity(request)
      },
      async setSourceProxyMode(key, mode) {
        return desktopApi.backendSetSourceProxyMode?.(key, mode) ?? { ok: false, error: tr('common.theCurrentOperatingEnvironmentDoes2') }
      },
      async reclusterRecent(options) {
        return desktopApi.backendReclusterRecent?.(options) ?? unavailableRecluster(options)
      },
      async listDebateRuns(topicId?: string) { return desktopApi.backendDebateRuns ? desktopApi.backendDebateRuns(topicId) : [] },
      async getDebateRun(runId: string) { return desktopApi.backendDebateRun ? desktopApi.backendDebateRun(runId) : null },
      async syncAll(options?: BackendSyncAllOptions): Promise<BackendSyncAllResult> {
        return desktopApi.backendSyncAll
          ? desktopApi.backendSyncAll(options)
          : {
              ok: false,
              networkMode: options?.networkMode ?? 'cn-direct',
              syncedAt: new Date().toISOString(),
              adapterResults: [],
              feedResults: [],
              totalImported: 0,
              clusters: 0,
            }
      },
      async syncAdapter(adapterId: Platform): Promise<BackendAdapterSyncResult> {
        return desktopApi.backendSyncAdapter
          ? desktopApi.backendSyncAdapter(adapterId)
          : {
              adapterId,
              ok: false,
              imported: 0,
              updated: 0,
              itemCount: 0,
              durationMs: 0,
              error: tr('common.theLocalDataServiceIs'),
            }
      },
      async listAdapterStatuses(networkMode?: NetworkMode): Promise<SourceAdapterStatus[]> {
        return desktopApi.backendAdapterStatuses ? desktopApi.backendAdapterStatuses(networkMode) : []
      },
      async listChannelItems(query?: BackendChannelItemsQuery): Promise<SourceItem[]> {
        return desktopApi.backendChannelItems ? desktopApi.backendChannelItems(query) : []
      },
      async listChannelPreviews(
        query: BackendChannelPreviewsQuery,
      ): Promise<BackendChannelPreviewsResult> {
        return desktopApi.backendChannelPreviews
          ? desktopApi.backendChannelPreviews(query)
          : { previews: [], generatedAt: new Date().toISOString() }
      },
      async readArticle(input: BackendReadArticleInput): Promise<ArticleDocument> {
        return desktopApi.backendReadArticle
          ? desktopApi.backendReadArticle(input)
          : {
              urlHash: 'unavailable',
              url: input.url,
              status: 'failed',
              title: input.title ?? input.url,
              blocks: [],
              plainText: '',
              fallbackExcerpt: input.fallbackExcerpt,
              error: tr('common.theLocalTextReadingService'),
              fetchedAt: new Date().toISOString(),
            }
      },
      async searchLocal(query: BackendSearchQuery): Promise<BackendSearchHit[]> {
        return desktopApi.backendSearchLocal ? desktopApi.backendSearchLocal(query) : []
      },
    },
    swarm: {
      async run(input: BackendSwarmInput): Promise<BackendSwarmResult> {
        return desktopApi.swarmRun
          ? desktopApi.swarmRun(input)
          : { ok: false, errorCode: 'unsupported', error: tr('common.theTrendDeductionServiceIs') }
      },
      async abort(runId?: string): Promise<boolean> {
        return desktopApi.swarmAbort ? desktopApi.swarmAbort(runId) : false
      },
      async listRuns(topicId?: string): Promise<BackendSwarmRun[]> {
        return desktopApi.swarmRuns ? desktopApi.swarmRuns(topicId) : []
      },
      async getRun(runId: string): Promise<BackendSwarmRun | null> {
        return desktopApi.swarmRunDetail ? desktopApi.swarmRunDetail(runId) : null
      },
      async deleteRun(runId: string): Promise<boolean> {
        return desktopApi.swarmDeleteRun ? desktopApi.swarmDeleteRun(runId) : false
      },
      async listInterviews(runId: string, cohortId?: string): Promise<SwarmInterviewRecord[]> {
        return desktopApi.swarmInterviews ? desktopApi.swarmInterviews(runId, cohortId) : []
      },
      async ask(input: BackendSwarmInterviewInput): Promise<BackendSwarmInterviewResult> {
        return desktopApi.swarmInterview
          ? desktopApi.swarmInterview(input)
          : { ok: false, errorCode: 'unsupported', error: tr('common.simulatedGroupInterviewsAreNot') }
      },
      async abortInterview(runId: string, cohortId: string): Promise<boolean> {
        return desktopApi.swarmInterviewAbort
          ? desktopApi.swarmInterviewAbort(runId, cohortId)
          : false
      },
      async listFailedInterviewUsage(runId: string, cohortId?: string) {
        return desktopApi.swarmInterviewFailedUsage
          ? desktopApi.swarmInterviewFailedUsage(runId, cohortId)
          : []
      },
      async clearInterviews(runId: string, cohortId?: string): Promise<boolean> {
        return desktopApi.swarmClearInterviews
          ? desktopApi.swarmClearInterviews(runId, cohortId)
          : false
      },
      onEvent(callback: (event: SwarmProgressEvent) => void): () => void {
        if (!desktopApi.onSwarmEvent) return () => {}
        return desktopApi.onSwarmEvent(callback)
      },
    },
    desktop: {
      onFlush: desktopApi.onFlush,
      platform: desktopApi.platform,
      async minimizeWindow(): Promise<void> {
        await desktopApi.minimize()
      },
      async toggleMaximizeWindow(): Promise<boolean> {
        if (!desktopApi.toggleMaximize) return false
        return desktopApi.toggleMaximize()
      },
      async isWindowMaximized(): Promise<boolean> {
        if (!desktopApi.isMaximized) return false
        return desktopApi.isMaximized()
      },
      async closeWindow(): Promise<void> {
        await desktopApi.close()
      },
      onWindowMaximizedChange(callback: (maximized: boolean) => void): () => void {
        if (!desktopApi.onMaximizedChange) return () => {}
        return desktopApi.onMaximizedChange(callback)
      },
      onWindowFocusChange(callback: (focused: boolean) => void): () => void {
        if (!desktopApi.onFocusChange) return () => {}
        return desktopApi.onFocusChange(callback)
      },
      async closeCapture(): Promise<void> {
        await desktopApi.closeCapture()
      },
      onCaptureFocus(callback: () => void): () => void {
        if (!desktopApi.onCaptureFocus) return () => {}
        return desktopApi.onCaptureFocus(callback)
      },
      async submitCapture(payload: unknown): Promise<boolean> {
        if (!desktopApi.submitCapture) return false
        return desktopApi.submitCapture(payload)
      },
      onCaptureSubmitted(callback: (payload: unknown) => void): () => void {
        if (!desktopApi.onCaptureSubmitted) return () => {}
        return desktopApi.onCaptureSubmitted(callback)
      },
      onNavigateReviewQueue(callback: () => void): () => void {
        if (!desktopApi.onNavigateReviewQueue) return () => {}
        return desktopApi.onNavigateReviewQueue(callback)
      },
      async getCaptureShortcut(): Promise<string | null> {
        return desktopApi.getCaptureShortcut()
      },
      async updateCaptureShortcut(accelerator: string) {
        return desktopApi.updateCaptureShortcut(accelerator)
      },
      async probeOllama(baseUrl: string) {
        return desktopApi.probeOllama(baseUrl)
      },
      async probeProviderModels(payload) {
        if (!desktopApi.probeProviderModels) {
          return {
            ok: false,
            models: [],
            latencyMs: 0,
            error: tr('common.theCurrentBridgeDoesNot'),
          }
        }
        return desktopApi.probeProviderModels(payload)
      },
      async getDiagnosticsMeta() {
        return desktopApi.getDiagnosticsMeta()
      },
      onMenuCommand(callback: (command: string) => void) {
        return desktopApi.onMenuCommand ? desktopApi.onMenuCommand(callback) : () => {}
      },
      async mcpGetStatus() {
        if (!desktopApi.mcpGetStatus) {
          return { enabled: false, running: false, port: 18421, url: 'http://127.0.0.1:18421', tokenConfigured: false, allowWrites: false, allowAiExecution: false, allowWebhookPush: false, error: tr('common.theCurrentOperatingEnvironmentDoes3') }
        }
        return desktopApi.mcpGetStatus()
      },
      async mcpSetConfig(patch) {
        if (!desktopApi.mcpSetConfig) {
          return { ok: false, status: await this.mcpGetStatus!(), error: tr('common.theCurrentOperatingEnvironmentDoes3') }
        }
        return desktopApi.mcpSetConfig(patch)
      },
      async mcpRotateToken() {
        if (!desktopApi.mcpRotateToken) {
          return { ok: false, status: await this.mcpGetStatus!(), error: tr('common.theCurrentOperatingEnvironmentDoes3') }
        }
        return desktopApi.mcpRotateToken()
      },
      async mcpGetClientConfig(kind) {
        if (!desktopApi.mcpGetClientConfig) return { ok: false, error: tr('common.theCurrentOperatingEnvironmentDoes3') }
        return desktopApi.mcpGetClientConfig(kind)
      },
      automationListRuleMatches(request) {
        return desktopApi.automationListRuleMatches?.(request) ?? Promise.resolve([])
      },
      automationSaveWebhookSecret(channelId, payload) {
        return desktopApi.automationSaveWebhookSecret?.(channelId, payload) ??
          Promise.resolve({ ok: false, error: tr('common.theCurrentOperatingEnvironmentDoes4') })
      },
      automationDeleteWebhookSecret(channelId) {
        return desktopApi.automationDeleteWebhookSecret?.(channelId) ?? Promise.resolve({ ok: false })
      },
      automationTestWebhook(channelId) {
        return desktopApi.automationTestWebhook?.(channelId) ??
          Promise.resolve({ ok: false, error: tr('common.theCurrentRunningEnvironmentDoes') })
      },
      automationListDeliveries(limit) {
        return desktopApi.automationListDeliveries?.(limit) ?? Promise.resolve([])
      },
      automationRunRulesNow() {
        return desktopApi.automationRunRulesNow?.() ??
          Promise.resolve({ ok: false, newMatchCount: 0, matchedRuleIds: [], matchedTopicIds: [] })
      },
      async getRuntimeCapabilities() {
        if (desktopApi.getRuntimeCapabilities) {
          return desktopApi.getRuntimeCapabilities()
        }
        return {
          isPackaged: false,
          isPortable: false,
          trayEnabled: false,
          canSetLoginItem: false,
          loginItemHint: tr('common.onlyTheOfficiallyInstalledDesktop'),
          platform: desktopApi.platform,
          userDataDir: '',
          logsDir: '',
        }
      },
      async syncWindowTheme(appearance) {
        if (!desktopApi.syncWindowTheme) return { ok: false }
        return desktopApi.syncWindowTheme(appearance)
      },
      async setLinuxLogin(mode) {
        return desktopApi.setLinuxLogin ? desktopApi.setLinuxLogin(mode) : false
      },
      async openUserDataDir() {
        return desktopApi.openUserDataDir ? desktopApi.openUserDataDir() : false
      },
      async openLogsDir() {
        return desktopApi.openLogsDir ? desktopApi.openLogsDir() : false
      },
      async relaunchApp() {
        return desktopApi.relaunchApp ? desktopApi.relaunchApp() : false
      },
      onBackgroundSynced(callback) {
        return desktopApi.onBackgroundSynced ? desktopApi.onBackgroundSynced(callback) : () => {}
      },
      onSyncProgress(callback: (progress: BackendSyncProgress) => void) {
        return desktopApi.onSyncProgress ? desktopApi.onSyncProgress(callback) : () => {}
      },
      onDownloadBlocked(callback) {
        return desktopApi.onDownloadBlocked ? desktopApi.onDownloadBlocked(callback) : () => {}
      },
      onOpenUpdateCheck(callback) {
        return desktopApi.onOpenUpdateCheck ? desktopApi.onOpenUpdateCheck(callback) : () => {}
      },
      updater: desktopApi.updaterGetState
        ? {
            getState: () => desktopApi.updaterGetState!(),
            check: (options) =>
              desktopApi.updaterCheck ? desktopApi.updaterCheck(options) : desktopApi.updaterGetState!(),
            download: () =>
              desktopApi.updaterDownload ? desktopApi.updaterDownload() : desktopApi.updaterGetState!(),
            install: () => (desktopApi.updaterInstall ? desktopApi.updaterInstall() : Promise.resolve(false)),
            openDownloadPage: () =>
              desktopApi.updaterOpenDownloadPage
                ? desktopApi.updaterOpenDownloadPage()
                : Promise.resolve(false),
            onState: (callback) =>
              desktopApi.onUpdaterState ? desktopApi.onUpdaterState(callback) : () => {},
          }
        : undefined,
      storage: desktopApi.storageGetStats
        ? {
            resolveTopic:desktopApi.resolveTopic,
            getStats: () => desktopApi.storageGetStats!(),
            pruneNow: (retentionDays) =>
              desktopApi.storagePruneNow
                ? desktopApi.storagePruneNow(retentionDays)
                : desktopApi.storageGetStats!().then((stats) => ({
                    prune: {
                      retentionDays: retentionDays ?? 30,
                      skipped: true,
                      compacted: false,
                      deletedSources: 0,
                      deletedTopics: 0,
                      deletedArticleCache: 0,
                      deletedGithubCache: 0,
                      deletedReadItems: 0,
                      freedBytes: 0,
                      executedAt: new Date().toISOString(),
                    },
                    stats,
                  })),
          }
        : undefined,
      backup: desktopApi.backupExportFile
        ? {
            exportFile: () => desktopApi.backupExportFile!(),
            importFile: () =>
              desktopApi.backupImportFile
                ? desktopApi.backupImportFile()
                : Promise.resolve({ ok: false, error: tr('common.theCurrentOperatingEnvironmentDoes5') }),
          }
        : undefined,
      github: desktopApi.github,
      readerWeb: desktopApi.readerWebOpen
        ? {
            open: (url, bounds) => desktopApi.readerWebOpen!(url, bounds),
            setBounds: (bounds) =>
              desktopApi.readerWebSetBounds ? desktopApi.readerWebSetBounds(bounds) : Promise.resolve(false),
            setVisible: (visible) =>
              desktopApi.readerWebSetVisible ? desktopApi.readerWebSetVisible(visible) : Promise.resolve(false),
            close: () =>
              desktopApi.readerWebClose ? desktopApi.readerWebClose() : Promise.resolve(false),
            reload: () =>
              desktopApi.readerWebReload ? desktopApi.readerWebReload() : Promise.resolve(false),
            goBack: () =>
              desktopApi.readerWebGoBack ? desktopApi.readerWebGoBack() : Promise.resolve(false),
            goForward: () =>
              desktopApi.readerWebGoForward ? desktopApi.readerWebGoForward() : Promise.resolve(false),
            clearSession: () =>
              desktopApi.readerWebClearSession
                ? desktopApi.readerWebClearSession()
                : Promise.resolve(false),
            toggleMute: () =>
              desktopApi.readerWebToggleMute ? desktopApi.readerWebToggleMute() : Promise.resolve(false),
            bilingualToggle: () =>
              desktopApi.readerWebBilingualToggle
                ? desktopApi.readerWebBilingualToggle()
                : Promise.resolve(readerWebUnavailable()),
            switchBilingualEngine: (engine) =>
              desktopApi.readerWebBilingualSwitchEngine
                ? desktopApi.readerWebBilingualSwitchEngine(engine)
                : Promise.resolve(readerWebUnavailable(engine)),
            restoreBilingual: () =>
              desktopApi.readerWebBilingualRestore
                ? desktopApi.readerWebBilingualRestore()
                : Promise.resolve(readerWebUnavailable()),
            findInPage: (query, options) =>
              desktopApi.readerWebFindInPage
                ? desktopApi.readerWebFindInPage(query, options)
                : Promise.resolve(0),
            stopFind: (action) =>
              desktopApi.readerWebStopFind
                ? desktopApi.readerWebStopFind(action)
                : Promise.resolve(false),
            scrollToTop: (smooth) =>
              desktopApi.readerWebScrollToTop
                ? desktopApi.readerWebScrollToTop(smooth)
                : Promise.resolve(false),
            onFindResult: (callback) =>
              desktopApi.onReaderWebFindResult ? desktopApi.onReaderWebFindResult(callback) : () => {},
            onState: (callback) =>
              desktopApi.onReaderWebState ? desktopApi.onReaderWebState(callback) : () => {},
          }
        : undefined,
    },
  }
}
