import type { ReclusterRecentOptions, ReclusterRecentResult, SourceHealthProbeRequest, SourceHealthProbeResult } from '../contracts/r9'
import type {
  SourceConnectivityRequest,
  SourceConnectivityResult,
  SourceProxyMode,
} from '../contracts/source-routing'
import type { AgentApiSettings, AgentApiStatus, AgentClientKind } from '../contracts/agent'
import type {
  TranslationBatchRequest,
  TranslationBatchResponse,
  TranslationCacheStoreV1,
} from '@/contracts/translation'
import type { WorkspaceV1 } from '@/contracts/workspace'
import type { GitHubRequest, GitHubResponse } from '@/contracts/github'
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
  BackendDebateRun,
  BackendFeedSource,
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
  DailyBriefingSummary,
  HighlightColor,
  OfflineMediaStats,
  OfflineSnapshotResult,
  ReadingProgress,
  SaveReadingProgressInput,
  SearchIndexStats,
  SearchQueryInput,
  SearchQueryResult,
  UpdateHighlightInput,
  VaultDirectoryPickResult,
  VaultExportRequest,
  VaultExportResult,
} from '@/contracts/r8'
import type {
  AppUpdaterState,
  BackgroundSyncNotification,
  BackupExportResult,
  BackupImportResult,
  DesktopDiagnosticsMeta,
  DesktopModelProbePayload,
  DesktopModelProbeResult,
  DesktopOllamaProbeResult,
  DesktopRuntimeCapabilities,
  StoragePruneResponse,
  StorageStats,
} from '@/env'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import type { R20Bridge } from '@/contracts/r20'
import type { R22Bridge } from '@/contracts/r22'

export type PlatformRuntime = 'electron' | 'tauri' | 'browser' | 'mobile-web' | 'capacitor-android'
export type PlatformStorageBackend = 'electron-ipc' | 'tauri-ipc' | 'local-storage' | 'capacitor-storage'

export function isDesktopRuntime(runtime: PlatformRuntime): boolean {
  return runtime === 'electron' || runtime === 'tauri'
}

export function isNativeDesktopStorage(backend: PlatformStorageBackend): boolean {
  return backend === 'electron-ipc' || backend === 'tauri-ipc'
}

export type PlatformCredentialSummary = {
  configured: boolean
  masked: string
  updatedAt: string
  storage: 'safeStorage' | 'session-only' | 'keystore' | 'unavailable'
}

export interface PlatformCapabilities {
  hasWindowControls: boolean
  hasGlobalShortcut: boolean
  hasLocalOllamaProbe: boolean
  hasLiquidGlass: boolean
  hasNativeSecureStorage: boolean
  hasNativeNotifications: boolean
  hasEmbeddedWebView: boolean
}

export interface GlassNewsDesktopBridge {
  github?: (request: GitHubRequest) => Promise<GitHubResponse>
  frontPage?: import('@/contracts/front-page').FrontPageBridge
  progress?: import('@/contracts/progress').ProgressBridge
  provenance?: import('@/contracts/provenance').ProvenanceBridge
  dossier?: import('@/contracts/dossier').DossierBridge
  r20?: R20Bridge
  r21?: import('@/contracts/r21').R21Bridge
  r22?: R22Bridge
  r23?: import('@/contracts/r23').R23Bridge
  stability?: import('@/contracts/r24').StabilityBridge
  lanTransfer?: import('@/contracts/lan-transfer').LanTransferBridge
  platform: string
  openCapture: () => Promise<void>
  closeCapture: () => Promise<void>
  minimize: () => Promise<void>
  toggleMaximize?: () => Promise<boolean>
  isMaximized?: () => Promise<boolean>
  close: () => Promise<void>
  onMaximizedChange?: (callback: (maximized: boolean) => void) => () => void
  onFocusChange?: (callback: (focused: boolean) => void) => () => void
  openExternal: (url: string) => Promise<boolean>
  readClipboardImageDataUrl: () => Promise<string | null>
  onCaptureFocus: (callback: () => void) => () => void
  getSettings: () => Promise<unknown>
  saveSettings: (settings: unknown) => Promise<boolean>
  getWorkspace?: () => Promise<unknown>
  saveWorkspace?: (workspace: unknown) => Promise<boolean>
  resetWorkspace?: () => Promise<boolean>
  loadTranslationCache?: () => Promise<unknown>
  saveTranslationCache?: (cache: unknown) => Promise<boolean>
  clearTranslationCache?: () => Promise<boolean>
  translateBatch?: (request: TranslationBatchRequest) => Promise<TranslationBatchResponse>
  showDueReviewNotification?: (payload: { title: string; body: string }) => Promise<boolean>
  submitCapture?: (payload: unknown) => Promise<boolean>
  onCaptureSubmitted?: (callback: (payload: unknown) => void) => () => void
  onNavigateReviewQueue?: (callback: () => void) => () => void
  listCredentials: () => Promise<Record<string, PlatformCredentialSummary>>
  saveCredential: (
    providerId: string,
    apiKey: string,
  ) => Promise<{ ok: true; summary: PlatformCredentialSummary } | { ok: false; error: string }>
  deleteCredential: (providerId: string) => Promise<{ ok: boolean }>
  clearAllCredentials: () => Promise<{ ok: boolean }>
  onFlush?: (fn: () => Promise<void>) => void
  getCaptureShortcut: () => Promise<string>
  updateCaptureShortcut: (
    accelerator: string,
  ) => Promise<{ ok: boolean; activeAccelerator: string; error?: string }>
  probeOllama: (baseUrl: string) => Promise<DesktopOllamaProbeResult>
  probeProviderModels?: (
    payload: DesktopModelProbePayload,
  ) => Promise<DesktopModelProbeResult>
  getDiagnosticsMeta: () => Promise<DesktopDiagnosticsMeta>
  backendListClusters?: (page?:{offset:number;limit:number}) => Promise<TopicCluster[]>
  backendListFeeds?: () => Promise<FeedSubscription[]>
  backendSyncFeeds?: (urls: string[], source?: BackendFeedSource) => Promise<BackendSyncResult[]>
  backendCapture?: (input: BackendCaptureInput) => Promise<BackendCaptureResult>
  backendListSnapshots?: (topicId?: string) => Promise<BackendSnapshotRecord[]>
  backendListChanges?: (topicId?: string | string[]) => Promise<BackendChangeRecord[]>
  backendProxyImage?: (url: string) => Promise<BackendImageProxyResult>
  backendTopicDetail?: (topicId: string) => Promise<BackendTopicDetail | null>
  backendTopicTimeline?: (topicId: string) => Promise<TopicTimelineResult | null>
  backendBurstRadar?: (options?: BurstRadarOptions) => Promise<BurstRadarSnapshot>
  backendTopicRefresh?: (topicId: string, urls: string[]) => Promise<BackendTopicRefreshResult>
  backendDebate?: (input: BackendDebateInput) => Promise<BackendDebateResult>
  backendSyncStatus?: () => Promise<BackendSyncStatus[]>
  backendDebateRuns?: (topicId?: string) => Promise<BackendDebateRun[]>
  backendDebateRun?: (runId: string) => Promise<BackendDebateRun | null>
  swarmRun?: (input: BackendSwarmInput) => Promise<BackendSwarmResult>
  swarmAbort?: (runId?: string) => Promise<boolean>
  swarmRuns?: (topicId?: string) => Promise<BackendSwarmRun[]>
  swarmRunDetail?: (runId: string) => Promise<BackendSwarmRun | null>
  swarmDeleteRun?: (runId: string) => Promise<boolean>
  swarmInterviews?: (runId: string, cohortId?: string) => Promise<SwarmInterviewRecord[]>
  swarmInterview?: (input: BackendSwarmInterviewInput) => Promise<BackendSwarmInterviewResult>
  swarmInterviewAbort?: (runId: string, cohortId: string) => Promise<boolean>
  swarmInterviewFailedUsage?: (runId: string, cohortId?: string) => Promise<import('../contracts/swarm').SwarmFailedInterviewUsage[]>
  swarmClearInterviews?: (runId: string, cohortId?: string) => Promise<boolean>
  onSwarmEvent?: (callback: (event: SwarmProgressEvent) => void) => () => void
  backendSyncAll?: (options?: BackendSyncAllOptions) => Promise<BackendSyncAllResult>
  backendSyncAdapter?: (adapterId: Platform) => Promise<BackendAdapterSyncResult>
  backendAdapterStatuses?: (networkMode?: NetworkMode) => Promise<SourceAdapterStatus[]>
  backendChannelItems?: (query?: BackendChannelItemsQuery) => Promise<SourceItem[]>
  backendChannelPreviews?: (
    query: BackendChannelPreviewsQuery,
  ) => Promise<BackendChannelPreviewsResult>
  backendReadArticle?: (input: BackendReadArticleInput) => Promise<ArticleDocument>
  backendSearchLocal?: (query: BackendSearchQuery) => Promise<BackendSearchHit[]>
  backendProbeSources?: (request: SourceHealthProbeRequest) => Promise<SourceHealthProbeResult>
  backendTestConnectivity?: (request: SourceConnectivityRequest) => Promise<SourceConnectivityResult>
  backendSetSourceProxyMode?: (key: string, mode: SourceProxyMode) => Promise<{ ok: boolean; error?: string; sourceProxyModes?: Record<string, SourceProxyMode> }>
  onMenuCommand?: (callback: (command: string) => void) => () => void
  mcpGetStatus?: () => Promise<AgentApiStatus>
  mcpSetConfig?: (patch: AgentApiSettings) => Promise<{ ok: boolean; status: AgentApiStatus; error?: string }>
  mcpRotateToken?: () => Promise<{ ok: boolean; status: AgentApiStatus; error?: string }>
  mcpGetClientConfig?: (kind: AgentClientKind) => Promise<{ ok: boolean; kind?: AgentClientKind; text?: string; error?: string }>
  automationListRuleMatches?: (request?: { ruleId?: string; limit?: number }) => Promise<Array<{ ruleId: string; entityKind: string; entityId: string; matchedAt: string; actions: string[] }>>
  automationSaveWebhookSecret?: (channelId: string, payload: { url: string; signingSecret?: string; authHeader?: string }) => Promise<{ ok: boolean; maskedEndpoint?: string; error?: string }>
  automationDeleteWebhookSecret?: (channelId: string) => Promise<{ ok: boolean }>
  automationTestWebhook?: (channelId: string) => Promise<{ ok: boolean; status?: string; httpStatus?: number; error?: string }>
  automationListDeliveries?: (limit?: number) => Promise<import('../contracts/automation').WebhookDeliveryRecord[]>
  automationRunRulesNow?: () => Promise<{ ok: boolean; newMatchCount: number; matchedRuleIds: string[]; matchedTopicIds: string[] }>
  backendReclusterRecent?: (options: ReclusterRecentOptions) => Promise<ReclusterRecentResult>
  readerWebOpen?: (url: string, bounds: ReaderWebBounds) => Promise<ReaderWebState>
  readerWebSetBounds?: (bounds: ReaderWebBounds) => Promise<boolean>
  readerWebSetVisible?: (visible: boolean) => Promise<boolean>
  readerWebClose?: () => Promise<boolean>
  readerWebReload?: () => Promise<boolean>
  readerWebGoBack?: () => Promise<boolean>
  readerWebGoForward?: () => Promise<boolean>
  readerWebClearSession?: () => Promise<boolean>
  readerWebToggleMute?: () => Promise<boolean>
  readerWebBilingualToggle?: () => Promise<ReaderWebState>
  readerWebBilingualSwitchEngine?: (engine: ReaderWebBilingualEngine) => Promise<ReaderWebState>
  readerWebBilingualRestore?: () => Promise<ReaderWebState>
  readerWebFindInPage?: (query: string, options?: { forward?: boolean; findNext?: boolean }) => Promise<number>
  readerWebStopFind?: (action?: string) => Promise<boolean>
  readerWebScrollToTop?: (smooth?: boolean) => Promise<boolean>
  onReaderWebFindResult?: (callback: (result: import('../contracts/r20').ReaderWebFindResult) => void) => () => void
  onReaderWebState?: (callback: (state: ReaderWebState) => void) => () => void
  onDownloadBlocked?: (callback: (payload: { title: string; body: string }) => void) => () => void
  getRuntimeCapabilities?: () => Promise<DesktopRuntimeCapabilities>
  syncWindowTheme?: (appearance: {
    paperTheme?: string
    followSystemDark?: boolean
    preferredLightTheme?: string
  }) => Promise<{ ok: boolean; canvas?: string; ink?: string; isDark?: boolean }>
  setLinuxLogin?: (mode: 'off' | 'visible' | 'hidden') => Promise<boolean>
  openUserDataDir?: () => Promise<boolean>
  openLogsDir?: () => Promise<boolean>
  relaunchApp?: () => Promise<boolean>
  onBackgroundSynced?: (callback: (payload: BackgroundSyncNotification) => void) => () => void
  onOpenUpdateCheck?: (callback: () => void) => () => void
  updaterGetState?: () => Promise<AppUpdaterState>
  updaterCheck?: (options?: { includePrerelease?: boolean }) => Promise<AppUpdaterState>
  updaterDownload?: () => Promise<AppUpdaterState>
  updaterInstall?: () => Promise<boolean>
  updaterOpenDownloadPage?: () => Promise<boolean>
  onUpdaterState?: (callback: (state: AppUpdaterState) => void) => () => void
  resolveTopic?:(legacy:string,topic:string)=>Promise<void>
  storageGetStats?: () => Promise<StorageStats>
  storagePruneNow?: (retentionDays?: number) => Promise<StoragePruneResponse>
  readStateList?: () => Promise<string[]>
  readStateMarkRead?: (keys: string[]) => Promise<string[]>
  readStateMarkUnread?: (keys: string[]) => Promise<string[]>
  highlightsList?: (filter?: {
    articleUrl?: string
    color?: HighlightColor
    category?: import('@/contracts/r23').HighlightCategory
    query?: string
    limit?: number
  }) => Promise<ArticleHighlight[]>
  highlightsCreate?: (input: CreateHighlightInput) => Promise<ArticleHighlight>
  highlightsUpdate?: (input: UpdateHighlightInput) => Promise<ArticleHighlight | null>
  highlightsDelete?: (id: string) => Promise<boolean>
  readingProgressGet?: (articleUrl: string) => Promise<ReadingProgress | null>
  readingProgressSave?: (input: SaveReadingProgressInput) => Promise<ReadingProgress | null>
  readingProgressList?: (limit?: number) => Promise<ReadingProgress[]>
  offlineCacheArticle?: (input: BackendReadArticleInput) => Promise<OfflineSnapshotResult>
  offlineCacheBatch?: (inputs: BackendReadArticleInput[]) => Promise<OfflineSnapshotResult[]>
  offlineUnpinArticle?: (articleUrl: string) => Promise<boolean>
  offlineMediaStats?: () => Promise<OfflineMediaStats>
  offlineClearMedia?: () => Promise<{ deletedFiles: number; freedBytes: number; stats: OfflineMediaStats }>
  vaultPickDirectory?: () => Promise<VaultDirectoryPickResult>
  vaultExportMarkdown?: (request: VaultExportRequest) => Promise<VaultExportResult>
  vaultSaveAsMarkdown?: (request: {
    title: string
    markdown: string
    suggestedFilename?: string
  }) => Promise<VaultExportResult>
  briefingGet?: (dateKey?: string) => Promise<DailyBriefing | null>
  briefingList?: (limit?: number) => Promise<DailyBriefingSummary[]>
  briefingGenerate?: (options?: { dateKey?: string; sinceAt?: string }) => Promise<DailyBriefing>
  alertsList?: () => Promise<AlertItem[]>
  alertsDismiss?: (id: string) => Promise<AlertItem[]>
  alertsClear?: () => Promise<boolean>
  onAlertsBatch?: (callback: (batch: AlertBatchEvent) => void) => () => void
  searchQuery?: (input: SearchQueryInput) => Promise<SearchQueryResult>
  searchStats?: () => Promise<SearchIndexStats>
  searchRebuild?: () => Promise<SearchIndexStats>
  backupExportFile?: () => Promise<BackupExportResult>
  backupImportFile?: () => Promise<BackupImportResult>
}

export interface PlatformAdapter {
  readonly runtime: PlatformRuntime
  readonly storageBackend: PlatformStorageBackend
  readonly capabilities: PlatformCapabilities
  workspace: {
    load(): Promise<WorkspaceV1 | null>
    save(data: WorkspaceV1): Promise<void>
    reset(): Promise<void>
  }
  readState: {
    list(): Promise<string[]>
    markRead(keys: string[]): Promise<string[]>
    markUnread(keys: string[]): Promise<string[]>
  }
  highlights: {
    list(filter?: {
      articleUrl?: string
      color?: HighlightColor
      category?: import('@/contracts/r23').HighlightCategory
      query?: string
      limit?: number
    }): Promise<ArticleHighlight[]>
    create(input: CreateHighlightInput): Promise<ArticleHighlight>
    update(input: UpdateHighlightInput): Promise<ArticleHighlight | null>
    remove(id: string): Promise<boolean>
  }
  readingProgress: {
    get(articleUrl: string): Promise<ReadingProgress | null>
    save(input: SaveReadingProgressInput): Promise<ReadingProgress | null>
    list(limit?: number): Promise<ReadingProgress[]>
  }
  offlineMedia: {
    cacheArticle(input: BackendReadArticleInput): Promise<OfflineSnapshotResult>
    cacheBatch(inputs: BackendReadArticleInput[]): Promise<OfflineSnapshotResult[]>
    unpinArticle(articleUrl: string): Promise<boolean>
    getStats(): Promise<OfflineMediaStats>
    clear(): Promise<{ deletedFiles: number; freedBytes: number; stats: OfflineMediaStats }>
  }
  vault: {
    pickDirectory(): Promise<VaultDirectoryPickResult>
    exportMarkdown(request: VaultExportRequest): Promise<VaultExportResult>
    saveAsMarkdown(request: {
      title: string
      markdown: string
      suggestedFilename?: string
    }): Promise<VaultExportResult>
  }
  briefing: {
    get(dateKey?: string): Promise<DailyBriefing | null>
    list(limit?: number): Promise<DailyBriefingSummary[]>
    generate(options?: { dateKey?: string; sinceAt?: string }): Promise<DailyBriefing>
  }
  alerts: {
    list(): Promise<AlertItem[]>
    dismiss(id: string): Promise<AlertItem[]>
    clear(): Promise<void>
    onBatch(callback: (batch: AlertBatchEvent) => void): () => void
  }
  search: {
    query(input: SearchQueryInput): Promise<SearchQueryResult>
    stats(): Promise<SearchIndexStats>
    rebuild(): Promise<SearchIndexStats>
  }
  translation: {
    loadCache(): Promise<TranslationCacheStoreV1 | null>
    saveCache(store: TranslationCacheStoreV1): Promise<void>
    clearCache(): Promise<void>
    translateBatch(request: TranslationBatchRequest): Promise<TranslationBatchResponse>
  }
  settings: {
    loadSyncCache(): SettingsV1 | null
    saveSyncCache(settings: SettingsV1): void
    load(): Promise<unknown | null>
    save(settings: SettingsV1): Promise<void>
  }
  credentials: {
    list(): Promise<Record<string, PlatformCredentialSummary>>
    save(
      providerId: string,
      apiKey: string,
    ): Promise<{ ok: true; summary: PlatformCredentialSummary } | { ok: false; error: string }>
    remove(providerId: string): Promise<void>
    clearAll(): Promise<void>
  }
  external: {
    openUrl(url: string): Promise<void>
  }
  notifications: {
    showDueReview(payload: { title: string; body: string }): Promise<boolean>
  }
  backend: {
    listClusters(page?:{offset:number;limit:number}): Promise<TopicCluster[]>
    listFeeds(): Promise<FeedSubscription[]>
    syncFeeds(urls: string[], source?: BackendFeedSource): Promise<BackendSyncResult[]>
    capture(input: BackendCaptureInput): Promise<BackendCaptureResult>
    listSnapshots(topicId?: string): Promise<BackendSnapshotRecord[]>
    listChanges(topicId?: string | string[]): Promise<BackendChangeRecord[]>
    proxyImage(url: string): Promise<BackendImageProxyResult>
    getTopicDetail(topicId: string): Promise<BackendTopicDetail | null>
    getTopicTimeline(topicId: string): Promise<TopicTimelineResult | null>
    getBurstRadar(options?: BurstRadarOptions): Promise<BurstRadarSnapshot>
    refreshTopic(topicId: string, urls: string[]): Promise<BackendTopicRefreshResult>
    runDebate(input: BackendDebateInput): Promise<BackendDebateResult>
    getSyncStatus(): Promise<BackendSyncStatus[]>
    probeSources(request: SourceHealthProbeRequest): Promise<SourceHealthProbeResult>
    testConnectivity(request: SourceConnectivityRequest): Promise<SourceConnectivityResult>
    setSourceProxyMode(key: string, mode: SourceProxyMode): Promise<{ ok: boolean; error?: string }>
    reclusterRecent(options: ReclusterRecentOptions): Promise<ReclusterRecentResult>
    listDebateRuns(topicId?: string): Promise<BackendDebateRun[]>
    getDebateRun(runId: string): Promise<BackendDebateRun | null>
    syncAll(options?: BackendSyncAllOptions): Promise<BackendSyncAllResult>
    syncAdapter(adapterId: Platform): Promise<BackendAdapterSyncResult>
    listAdapterStatuses(networkMode?: NetworkMode): Promise<SourceAdapterStatus[]>
    listChannelItems(query?: BackendChannelItemsQuery): Promise<SourceItem[]>
    listChannelPreviews(query: BackendChannelPreviewsQuery): Promise<BackendChannelPreviewsResult>
    readArticle(input: BackendReadArticleInput): Promise<ArticleDocument>
    searchLocal(query: BackendSearchQuery): Promise<BackendSearchHit[]>
  }
  swarm: {
    run(input: BackendSwarmInput): Promise<BackendSwarmResult>
    abort(runId?: string): Promise<boolean>
    listRuns(topicId?: string): Promise<BackendSwarmRun[]>
    getRun(runId: string): Promise<BackendSwarmRun | null>
    deleteRun(runId: string): Promise<boolean>
    listInterviews(runId: string, cohortId?: string): Promise<SwarmInterviewRecord[]>
    ask(input: BackendSwarmInterviewInput): Promise<BackendSwarmInterviewResult>
    abortInterview(runId: string, cohortId: string): Promise<boolean>
    listFailedInterviewUsage(runId: string, cohortId?: string): Promise<import('../contracts/swarm').SwarmFailedInterviewUsage[]>
    clearInterviews(runId: string, cohortId?: string): Promise<boolean>
    onEvent(callback: (event: SwarmProgressEvent) => void): () => void
  }
  desktop?: {
    github?: GlassNewsDesktopBridge['github']
    platform: string
    minimizeWindow(): Promise<void>
    toggleMaximizeWindow(): Promise<boolean>
    isWindowMaximized(): Promise<boolean>
    closeWindow(): Promise<void>
    onWindowMaximizedChange(callback: (maximized: boolean) => void): () => void
    onWindowFocusChange(callback: (focused: boolean) => void): () => void
    closeCapture(): Promise<void>
    onCaptureFocus?(callback: () => void): () => void
    submitCapture(payload: unknown): Promise<boolean>
    onCaptureSubmitted(callback: (payload: unknown) => void): () => void
    onNavigateReviewQueue(callback: () => void): () => void
    onFlush?: (fn: () => Promise<void>) => void
    getCaptureShortcut(): Promise<string | null>
    updateCaptureShortcut(
      accelerator: string,
    ): Promise<{ ok: boolean; activeAccelerator: string; error?: string }>
    probeOllama(baseUrl: string): Promise<DesktopOllamaProbeResult>
    probeProviderModels?(
      payload: DesktopModelProbePayload,
    ): Promise<DesktopModelProbeResult>
    getDiagnosticsMeta(): Promise<DesktopDiagnosticsMeta>
    onMenuCommand?(callback: (command: string) => void): () => void
    mcpGetStatus?(): Promise<AgentApiStatus>
    mcpSetConfig?(patch: AgentApiSettings): Promise<{ ok: boolean; status: AgentApiStatus; error?: string }>
    mcpRotateToken?(): Promise<{ ok: boolean; status: AgentApiStatus; error?: string }>
    mcpGetClientConfig?(kind: AgentClientKind): Promise<{ ok: boolean; kind?: AgentClientKind; text?: string; error?: string }>
    automationListRuleMatches?(request?: { ruleId?: string; limit?: number }): Promise<Array<{ ruleId: string; entityKind: string; entityId: string; matchedAt: string; actions: string[] }>>
    automationSaveWebhookSecret?(channelId: string, payload: { url: string; signingSecret?: string; authHeader?: string }): Promise<{ ok: boolean; maskedEndpoint?: string; error?: string }>
    automationDeleteWebhookSecret?(channelId: string): Promise<{ ok: boolean }>
    automationTestWebhook?(channelId: string): Promise<{ ok: boolean; status?: string; httpStatus?: number; error?: string }>
    automationListDeliveries?(limit?: number): Promise<import('../contracts/automation').WebhookDeliveryRecord[]>
    automationRunRulesNow?(): Promise<{ ok: boolean; newMatchCount: number; matchedRuleIds: string[]; matchedTopicIds: string[] }>
    getRuntimeCapabilities?(): Promise<DesktopRuntimeCapabilities>
    syncWindowTheme?(appearance: {
      paperTheme?: string
      followSystemDark?: boolean
      preferredLightTheme?: string
    }): Promise<{ ok: boolean; canvas?: string; ink?: string; isDark?: boolean }>
    setLinuxLogin?(mode: 'off' | 'visible' | 'hidden'): Promise<boolean>
    openUserDataDir?(): Promise<boolean>
    openLogsDir?(): Promise<boolean>
    relaunchApp?(): Promise<boolean>
    onBackgroundSynced?(callback: (payload: BackgroundSyncNotification) => void): () => void
    onDownloadBlocked?(callback: (payload: { title: string; body: string }) => void): () => void
    onOpenUpdateCheck?(callback: () => void): () => void
    updater?: {
      getState(): Promise<AppUpdaterState>
      check(options?: { includePrerelease?: boolean }): Promise<AppUpdaterState>
      download(): Promise<AppUpdaterState>
      install(): Promise<boolean>
      openDownloadPage(): Promise<boolean>
      onState(callback: (state: AppUpdaterState) => void): () => void
    }
    storage?: {
      resolveTopic?:(legacy:string,topic:string)=>Promise<void>
      getStats(): Promise<StorageStats>
      pruneNow(retentionDays?: number): Promise<StoragePruneResponse>
    }
    backup?: {
      exportFile(): Promise<BackupExportResult>
      importFile(): Promise<BackupImportResult>
    }
    readerWeb?: {
      open(url: string, bounds: ReaderWebBounds): Promise<ReaderWebState>
      setBounds(bounds: ReaderWebBounds): Promise<boolean>
      setVisible(visible: boolean): Promise<boolean>
      close(): Promise<boolean>
      reload(): Promise<boolean>
      goBack(): Promise<boolean>
      goForward(): Promise<boolean>
      clearSession(): Promise<boolean>
      toggleMute(): Promise<boolean>
      bilingualToggle(): Promise<ReaderWebState>
      switchBilingualEngine(engine: ReaderWebBilingualEngine): Promise<ReaderWebState>
      restoreBilingual(): Promise<ReaderWebState>
      findInPage(query: string, options?: { forward?: boolean; findNext?: boolean }): Promise<number>
      stopFind(action?: 'clearSelection' | 'keepSelection' | 'activateSelection'): Promise<boolean>
      scrollToTop(smooth?: boolean): Promise<boolean>
      onFindResult(callback: (result: import('../contracts/r20').ReaderWebFindResult) => void): () => void
      onState(callback: (state: ReaderWebState) => void): () => void
    }
  }
}
