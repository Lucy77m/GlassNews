export interface DesktopCredentialSummary {
  configured: boolean
  masked: string
  updatedAt: string
  storage: 'safeStorage' | 'unavailable'
}

export interface DesktopOllamaProbeResult {
  ok: boolean
  models: string[]
  latencyMs: number
  error?: string
}

export interface DesktopModelProbeResult {
  ok: boolean
  models: string[]
  latencyMs: number
  error?: string
}

export interface DesktopModelProbePayload {
  providerId: string
  kind: 'openai-compatible' | 'anthropic'
  baseUrl: string
}

export interface DesktopDiagnosticsMeta {
  appVersion: string
  electronVersion: string
  chromeVersion: string
  nodeVersion: string
  platform: string
  safeStorageAvailable: boolean
  settingsFileReady: boolean
  credentialVaultPresent?: boolean
}

export interface DesktopRuntimeCapabilities {
  isPackaged: boolean
  isPortable: boolean
  trayEnabled: boolean
  canSetLoginItem: boolean
  linuxLogin?: 'off' | 'visible' | 'hidden'
  loginItemHint?: string
  platform: string
  userDataDir: string
  logsDir: string
}

export interface BackgroundSyncNotification {
  syncedAt: string
  totalImported: number
  clusters: number
  trigger: 'interval' | 'tray'
}

export type AppUpdaterStatus =
  | 'idle'
  | 'unconfigured'
  | 'portable'
  | 'dev'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface AppUpdaterState {
  status: AppUpdaterStatus
  currentVersion: string
  latestVersion?: string
  releaseDate?: string
  releaseNotes?: string
  downloadPercent?: number
  message?: string
  downloadUrl?: string
  portable: boolean
  configured: boolean
  manualOnly?: boolean
  checkedAt?: string
}

export interface StorageTableCounts {
  sources: number
  topics: number
  articleCache: number
  debateRuns: number
  githubTrackedRepos: number
  readItems: number
}

export interface StorageStats {
  pendingDocs?:number
  conflicts?:{legacy:string;title:string;candidates:{id:string;title:string}[]}[]
  dbBytes: number
  walBytes: number
  shmBytes: number
  translationCacheBytes: number
  totalBytes: number
  schemaVersion: number
  counts: StorageTableCounts
  lastPrunedAt?: string
}

export interface StoragePruneResult {
  retentionDays: number
  skipped: boolean
  compacted: boolean
  deletedSources: number
  deletedTopics: number
  deletedArticleCache: number
  deletedGithubCache: number
  deletedReadItems: number
  freedBytes: number
  executedAt: string
}

export interface StoragePruneResponse {
  prune: StoragePruneResult
  stats: StorageStats
}

export interface BackupCounts {
  feeds: number
  debateRuns: number
  githubTrackedRepos: number
  githubRepoSnapshots: number
  readItems: number
  articleHighlights?: number
  readingProgress?: number
  dailyBriefings?: number
  hasSettings: boolean
  hasWorkspace: boolean
}

export interface BackupExportResult {
  ok: boolean
  canceled?: boolean
  filePath?: string
  bytes?: number
  counts?: BackupCounts
  skippedDocs?: number
  error?: string
}

export interface BackupImportResult {
  ok: boolean
  canceled?: boolean
  filePath?: string
  backupDir?: string
  restoredAt?: string
  counts?: BackupCounts
  rolledBack?: boolean
  mobileSubsetRecords?: number
  error?: string
}

import type { BackendCaptureInput, BackendCaptureResult, BackendDebateRun, BackendSyncResult, BackendSyncStatus, FeedSubscription, ReaderWebBounds, ReaderWebState } from './contracts/backend'
import type { TopicCluster } from './contracts/glassnews'

interface GlassNewsDesktopApi {
  progress?: import('./contracts/progress').ProgressBridge
  frontPage?: import('./contracts/front-page').FrontPageBridge
  provenance?: import('./contracts/provenance').ProvenanceBridge
  r34?: import('./contracts/r34').R34Bridge
  r35?: import('./contracts/r35').R35Bridge
  onFlush?: (fn: () => Promise<void>) => void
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
  translateBatch?: (request: unknown) => Promise<unknown>
  showDueReviewNotification?: (payload: { title: string; body: string }) => Promise<boolean>
  submitCapture?: (payload: unknown) => Promise<boolean>
  onCaptureSubmitted?: (callback: (payload: unknown) => void) => () => void
  onNavigateReviewQueue?: (callback: () => void) => () => void
  listCredentials: () => Promise<Record<string, DesktopCredentialSummary>>
  saveCredential: (
    providerId: string,
    apiKey: string,
  ) => Promise<{ ok: true; summary: DesktopCredentialSummary } | { ok: false; error: string }>
  deleteCredential: (providerId: string) => Promise<{ ok: boolean }>
  clearAllCredentials: () => Promise<{ ok: boolean }>
  getCaptureShortcut: () => Promise<string>
  updateCaptureShortcut: (
    accelerator: string,
  ) => Promise<{ ok: boolean; activeAccelerator: string; error?: string }>
  probeOllama: (baseUrl: string) => Promise<DesktopOllamaProbeResult>
  probeProviderModels?: (payload: DesktopModelProbePayload) => Promise<DesktopModelProbeResult>
  getDiagnosticsMeta: () => Promise<DesktopDiagnosticsMeta>
  backendListClusters?: () => Promise<TopicCluster[]>
  backendListFeeds?: () => Promise<FeedSubscription[]>
  backendSyncFeeds?: (urls: string[]) => Promise<BackendSyncResult[]>
  backendCapture?: (input: BackendCaptureInput) => Promise<BackendCaptureResult>
  backendListSnapshots?: (topicId?: string) => Promise<import('./contracts/backend').BackendSnapshotRecord[]>
  backendListChanges?: (topicId?: string | string[]) => Promise<import('./contracts/backend').BackendChangeRecord[]>
  backendProxyImage?: (url: string) => Promise<import('./contracts/backend').BackendImageProxyResult>
  backendTopicDetail?: (topicId: string) => Promise<import('./contracts/backend').BackendTopicDetail | null>
  backendTopicTimeline?: (topicId: string) => Promise<import('./contracts/lifecycle').TopicTimelineResult | null>
  backendBurstRadar?: (options?: import('./contracts/lifecycle').BurstRadarOptions) => Promise<import('./contracts/lifecycle').BurstRadarSnapshot>
  backendTopicRefresh?: (topicId: string, urls: string[]) => Promise<import('./contracts/backend').BackendTopicRefreshResult>
  backendDebate?: (input: import('./contracts/backend').BackendDebateInput) => Promise<import('./contracts/backend').BackendDebateResult>
  backendSyncStatus?: () => Promise<BackendSyncStatus[]>
  backendDebateRuns?: (topicId?: string) => Promise<BackendDebateRun[]>
  backendDebateRun?: (runId: string) => Promise<BackendDebateRun | null>
  readerWebOpen?: (url: string, bounds: ReaderWebBounds) => Promise<ReaderWebState>
  readerWebSetBounds?: (bounds: ReaderWebBounds) => Promise<boolean>
  readerWebSetVisible?: (visible: boolean) => Promise<boolean>
  readerWebClose?: () => Promise<boolean>
  readerWebReload?: () => Promise<boolean>
  readerWebGoBack?: () => Promise<boolean>
  readerWebGoForward?: () => Promise<boolean>
  readerWebClearSession?: () => Promise<boolean>
  onReaderWebState?: (callback: (state: ReaderWebState) => void) => () => void
  onDownloadBlocked?: (callback: (payload: { title: string; body: string }) => void) => () => void
  readerWebFindInPage?: (query: string, options?: unknown) => Promise<number>
  readerWebStopFind?: (action?: string) => Promise<boolean>
  readerWebScrollToTop?: (smooth?: boolean) => Promise<boolean>
  onReaderWebFindResult?: (callback: (result: import('./contracts/r20').ReaderWebFindResult) => void) => () => void
  r20?: import('./contracts/r20').R20Bridge
  r22?: import('./contracts/r22').R22Bridge
  lanTransfer?: import('./contracts/lan-transfer').LanTransferBridge
  getRuntimeCapabilities?: () => Promise<DesktopRuntimeCapabilities>
  syncWindowTheme?: (appearance: Partial<import('./settings/schema').DesktopSettingsV1['appearance']>) => Promise<{ ok: boolean; canvas?: string; ink?: string; isDark?: boolean }>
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
  stability?: import('./contracts/r24').StabilityBridge
  storageGetStats?: () => Promise<StorageStats>
  storagePruneNow?: (retentionDays?: number) => Promise<StoragePruneResponse>
  readStateList?: () => Promise<string[]>
  readStateMarkRead?: (keys: string[]) => Promise<string[]>
  readStateMarkUnread?: (keys: string[]) => Promise<string[]>
  backupExportFile?: () => Promise<BackupExportResult>
  backupImportFile?: () => Promise<BackupImportResult>
  swarmRun?: (input: import('./contracts/swarm').BackendSwarmInput) => Promise<import('./contracts/swarm').BackendSwarmResult>
  swarmAbort?: (runId?: string) => Promise<boolean>
  swarmRuns?: (topicId?: string) => Promise<import('./contracts/swarm').BackendSwarmRun[]>
  swarmRunDetail?: (runId: string) => Promise<import('./contracts/swarm').BackendSwarmRun | null>
  swarmDeleteRun?: (runId: string) => Promise<boolean>
  swarmInterviews?: (
    runId: string,
    cohortId?: string,
  ) => Promise<import('./contracts/swarm').SwarmInterviewRecord[]>
  swarmInterview?: (
    input: import('./contracts/swarm').BackendSwarmInterviewInput,
  ) => Promise<import('./contracts/swarm').BackendSwarmInterviewResult>
  swarmInterviewAbort?: (runId: string, cohortId: string) => Promise<boolean>
  swarmInterviewFailedUsage?: (
    runId: string,
    cohortId?: string,
  ) => Promise<import('./contracts/swarm').SwarmFailedInterviewUsage[]>
  swarmClearInterviews?: (runId: string, cohortId?: string) => Promise<boolean>
  onSwarmEvent?: (callback: (event: import('./contracts/swarm').SwarmProgressEvent) => void) => () => void
  automationListRuleMatches?: (request?: { ruleId?: string; limit?: number }) => Promise<Array<{ ruleId: string; entityKind: string; entityId: string; matchedAt: string; actions: string[] }>>
  automationSaveWebhookSecret?: (channelId: string, payload: { url: string; signingSecret?: string; authHeader?: string }) => Promise<{ ok: boolean; maskedEndpoint?: string; error?: string }>
  automationDeleteWebhookSecret?: (channelId: string) => Promise<{ ok: boolean }>
  automationTestWebhook?: (channelId: string) => Promise<{ ok: boolean; status?: string; httpStatus?: number; error?: string }>
  automationListDeliveries?: (limit?: number) => Promise<import('./contracts/automation').WebhookDeliveryRecord[]>
  automationRunRulesNow?: () => Promise<{ ok: boolean; newMatchCount: number; matchedRuleIds: string[]; matchedTopicIds: string[] }>
}

interface Window {
  glassNewsDesktop?: GlassNewsDesktopApi
}
