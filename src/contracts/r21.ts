import type { TopicCategory } from './glassnews'

/* ------------------------------------------------------------------ */
/* Feed sync (FreshRSS / Miniflux)                                     */
/* ------------------------------------------------------------------ */

export type FeedSyncProvider = 'freshrss' | 'miniflux'

export interface FeedSyncAccount {
  id: string
  provider: FeedSyncProvider
  name: string
  baseUrl: string
  username: string
  enabled: boolean
  allowLanSelfHosted: boolean
  hasSecretConfigured: boolean
  lastSyncedAt?: string
  lastSuccessAt?: string
  lastError?: string
  cooldownUntil?: string
  consecutiveFailures: number
  itemCount: number
  /** Local groups created by this account's sync. Deleting the account leaves them. */
  syncedGroupCount?: number
  createdAt: string
  updatedAt: string
}

export interface FeedSyncAccountInput {
  id?: string
  provider: FeedSyncProvider
  name?: string
  baseUrl: string
  username?: string
  enabled?: boolean
  allowLanSelfHosted?: boolean
}

export interface FeedSyncSecretPayload {
  password?: string
  apiToken?: string
}

export interface FeedSyncSyncResult {
  ok: boolean
  accountId: string
  provider: FeedSyncProvider
  flushedOutbox: number
  imported: number
  updated: number
  markedRead: number
  markedStarred: number
  groups: number
  skippedReason?: 'disabled' | 'cooldown' | 'missing_secret' | 'canceled'
  error?: string
}

/* ------------------------------------------------------------------ */
/* OPML 2.0 tree                                                       */
/* ------------------------------------------------------------------ */

export interface OpmlFeedNode {
  kind: 'feed'
  title: string
  url: string
  htmlUrl?: string
  category?: string
  description?: string
}

export interface OpmlFolderNode {
  kind: 'folder'
  title: string
  children: OpmlTreeNode[]
}

export type OpmlTreeNode = OpmlFolderNode | OpmlFeedNode

export interface OpmlParseTreeResult {
  title: string
  dateCreated?: string
  folders: OpmlFolderNode[]
  feeds: OpmlFeedNode[]
  totalFeeds: number
  skipped: number
}

export interface FeedGroup {
  id: string
  name: string
  parentId?: string
  sortOrder: number
  source: 'opml' | 'sync' | 'manual'
  createdAt: string
  updatedAt: string
}

export interface FeedGroupMember {
  groupId: string
  feedUrl: string
  feedTitle: string
  createdAt: string
}

/* ------------------------------------------------------------------ */
/* Local-First cross-device sync                                       */
/* ------------------------------------------------------------------ */

export interface WebdavSyncConfig {
  url: string
  username: string
  remotePath: string
  allowLanSelfHosted: boolean
  hasSecretConfigured?: boolean
}

export interface LocalSyncSettings {
  enabled: boolean
  mode: 'folder' | 'webdav'
  folderPath: string
  webdav?: WebdavSyncConfig
  passphraseProtected: boolean
  hasPassphraseConfigured: boolean
  deviceName: string
}

export type LocalSyncEntityKind =
  | 'bookmark'
  | 'tracking'
  | 'highlight'
  | 'read_state'
  | 'dossier'
  | 'dossier_item'
  | 'dossier_draft'
  | 'web_watch'
  | 'search_watch'
  | 'feed_group'
  | 'feed_group_member'
  | 'audio_state'
  | 'smart_channel'
  | 'automation_rule'
  | 'settings_subset'

export interface LocalSyncEntityRecord {
  kind: LocalSyncEntityKind
  id: string
  updatedAt: string
  deletedAt?: string
  deviceId: string
  payload: Record<string, unknown>
}

export interface LocalSyncTombstone {
  kind: LocalSyncEntityKind
  id: string
  deletedAt: string
  deviceId: string
}

export interface LocalSyncEnvelope {
  schema: 1
  deviceId: string
  exportedAt: string
  entities: LocalSyncEntityRecord[]
  tombstones: LocalSyncTombstone[]
}

export interface LocalSyncEncryptedEnvelope {
  schema: 1
  encrypted: true
  algorithm: 'aes-256-gcm'
  kdf: 'scrypt'
  salt: string
  iv: string
  authTag: string
  ciphertext: string
}

export interface LocalSyncRun {
  id: string
  mode: 'folder' | 'webdav'
  status: 'running' | 'completed' | 'failed' | 'aborted'
  startedAt: string
  completedAt?: string
  stats: LocalSyncMergeStats
  errorMessage?: string
}

export interface LocalSyncMergeStats {
  localEntities: number
  remoteEntities: number
  mergedEntities: number
  localWins: number
  remoteWins: number
  tombstones: number
  revivedBlocked: number
}

export interface LocalSyncRunResult {
  ok: boolean
  mode: 'folder' | 'webdav'
  stats?: LocalSyncMergeStats
  uploaded?: boolean
  downloaded?: boolean
  etag?: string
  skippedReason?: 'disabled' | 'not_configured' | 'no_passphrase' | 'conflict' | 'in_flight' | 'unavailable'
  error?: string
}

/* ------------------------------------------------------------------ */
/* Audio / podcast                                                     */
/* ------------------------------------------------------------------ */

export interface AudioPlaybackState {
  audioUrl: string
  kind: 'article' | 'podcast'
  positionSec: number
  durationSec: number
  rate: number
  updatedAt: string
}

export interface PodcastAudioMeta {
  audioUrl: string
  audioMime: string
  audioDurationSec: number
  title?: string
  sourceLabel?: string
}

/* ------------------------------------------------------------------ */
/* Weekly review / broadsheet export / scheduling / SMTP               */
/* ------------------------------------------------------------------ */

export interface WeeklyReviewTopicDigest {
  topicId: string
  headline: string
  category: string
  sourceCount: number
  heatIndex: number
  isRumor?: boolean
}

export interface WeeklyReview {
  id: string
  weekKey: string
  rangeStart: string
  rangeEnd: string
  generatedAt: string
  topicIds: string[]
  payload: WeeklyReviewPayload
}

export interface WeeklyReviewPayload {
  headline: string
  overview: string
  topTopics: WeeklyReviewTopicDigest[]
  changes: Array<{ label: string; detail: string }>
  reading: ReadingStats
  dossiers: { total: number; updated: number }
  sourceHealth: { total: number; healthy: number; failing: number }
  caveats: string[]
}

export interface ReadingStats {
  generatedAt: string
  windowDays: number
  totalRead: number
  readToday: number
  readLast7d: number
  readLast30d: number
  streakDays: number
  daily: Array<{ date: string; count: number }>
  byCategory: Array<{ category: string; count: number }>
  byDomain: Array<{ domain: string; count: number }>
  noisySources: Array<{ sourceLabel: string; total: number; clicked: number; clickRate: number }>
  topSources: Array<{ sourceLabel: string; count: number }>
  /** R35：来源名 → 降权稳定键，只含能唯一对应的来源。 */
  labelKeys?: Record<string, string>
}

export type BroadsheetExportKind = 'daily' | 'weekly' | 'article'

export interface BroadsheetHtmlRequest {
  /** Exact displayed category preview, if this is not the archived full daily edition. */
  briefingPreviewRef?: string
  kind: BroadsheetExportKind
  dateKey?: string
  weekKey?: string
  topicId?: string
  articleUrl?: string
  paperTheme?: 'studio-white' | 'ivory-carbon' | 'newsprint-burgundy' | 'stone-pine' | 'charcoal-ink'
  language?: 'zh-CN' | 'en-US' | 'ja-JP' | 'ko-KR'
  /** R23：是否在页脚附带 glassnews:// 回跳链（默认 true；设置项关闭时强制 false）。 */
  includeDeepLink?: boolean
}

export interface BroadsheetHtmlResult {
  ok: boolean
  kind: BroadsheetExportKind
  html?: string
  title?: string
  bytes?: number
  error?: string
}

export interface BroadsheetPdfRequest extends BroadsheetHtmlRequest {
  filePath?: string
}

export interface BroadsheetPdfResult {
  ok: boolean
  filePath?: string
  bytes?: number
  error?: string
}

export interface SmtpSettings {
  enabled: boolean
  host: string
  port: number
  security: 'tls' | 'starttls'
  username: string
  from: string
  to: string[]
  subjectPrefix: string
  hasPasswordConfigured: boolean
}

export interface SmtpSendRequest {
  to?: string[]
  subject: string
  text: string
  html?: string
}

export interface SmtpSendResult {
  ok: boolean
  accepted?: string[]
  messageId?: string
  error?: string
  skippedReason?: 'disabled' | 'quiet_hours' | 'rate_limited' | 'missing_config' | 'missing_secret' | 'invalid_header' | 'too_large'
}

export interface BriefingScheduleSlot {
  id: string
  time: string
  enabled: boolean
  kind: 'briefing' | 'weekly'
  days: number[]
  emailEnabled: boolean
}

export interface ScheduleRunResult {
  slotId: string
  dateKey: string
  kind: 'briefing' | 'weekly'
  ok: boolean
  executed: boolean
  skippedReason?: 'disabled' | 'duplicate' | 'not_due'
  error?: string
}

/* ------------------------------------------------------------------ */
/* Batch triage / DB diagnostics                                       */
/* ------------------------------------------------------------------ */

export interface BatchMarkReadRequest {
  scope: 'all' | 'older_than_24h' | 'older_than_7d' | 'channel' | 'category'
  channel?: string
  category?: TopicCategory
  itemKeys?: string[]
  /** R22：仅标记这些 RSS 源地址关联的条目（报摊文件夹批量已读）。 */
  feedUrls?: string[]
}

export interface BatchTriageResult {
  ok: boolean
  affected: number
  error?: string
}

export interface BatchOfflineCacheRequest {
  itemKeys?: string[]
  limit?: number
}

export interface DbDiagnosticsReport {
  ok: boolean
  generatedAt: string
  schemaVersion: number
  integrity: string
  pageCount: number
  pageSize: number
  freelistCount: number
  dbBytes: number
  tables: Array<{ name: string; rows: number }>
  fts: { docs: number; ftsRows: number; healthy: boolean }
  syncQueue: { outbox: number; outboxFailed: number; runningRuns: number; tombstones: number }
  /** R22：外部评论 TTL 缓存（可再生公网缓存，不进 Backup v4）。 */
  commentCache?: { rows: number; expired: number }
  /** R23：SQLite v22 新增本地表统计。 */
  r23?: import('./r23').DbDiagnosticsR23Summary
  lastVacuumAt?: string
}

/* ------------------------------------------------------------------ */
/* Embedding rerank                                                    */
/* ------------------------------------------------------------------ */

export interface EmbeddingRerankSettings {
  enabled?: boolean
  provider?: 'ollama' | 'openai'
  baseUrl?: string
  model?: string
  allowLan?: boolean
  timeoutMs?: number
}

export interface EmbeddingRerankResult {
  applied: boolean
  reason?: 'disabled' | 'no_provider' | 'timeout' | 'error' | 'not_boundary'
  score?: number
  cacheHits?: number
}

/* ------------------------------------------------------------------ */
/* IPC bridge                                                          */
/* ------------------------------------------------------------------ */

export interface R21Bridge {
  feedSync: {
    listAccounts: () => Promise<FeedSyncAccount[]>
    saveAccount: (input: FeedSyncAccountInput) => Promise<{ ok: boolean; account?: FeedSyncAccount; error?: string }>
    deleteAccount: (id: string) => Promise<{ ok: boolean }>
    saveSecret: (accountId: string, payload: FeedSyncSecretPayload) => Promise<{ ok: boolean; masked?: string; error?: string }>
    deleteSecret: (accountId: string) => Promise<{ ok: boolean }>
    syncNow: (id: string) => Promise<FeedSyncSyncResult>
  }
  opml: {
    importTree: (xml: string) => Promise<{ ok: boolean; totalFeeds: number; folders: number; error?: string }>
    exportTree: () => Promise<{ ok: boolean; xml?: string; error?: string }>
  }
  localSync: {
    getSettings: () => Promise<LocalSyncSettings>
    saveSettings: (patch: Partial<LocalSyncSettings>) => Promise<{ ok: boolean; settings?: LocalSyncSettings; error?: string }>
    savePassphrase: (passphrase: string) => Promise<{ ok: boolean; error?: string }>
    deletePassphrase: () => Promise<{ ok: boolean }>
    saveWebdavSecret: (secret: string) => Promise<{ ok: boolean; error?: string }>
    syncNow: () => Promise<LocalSyncRunResult>
    listRuns: (limit?: number) => Promise<LocalSyncRun[]>
  }
  audio: {
    getState: (audioUrl: string) => Promise<AudioPlaybackState | null>
    saveState: (state: Omit<AudioPlaybackState, 'updatedAt'>) => Promise<{ ok: boolean }>
  }
  briefing: {
    getWeeklyReview: (weekKey?: string) => Promise<WeeklyReview | null>
    generateWeeklyReview: (weekKey?: string) => Promise<{ ok: boolean; review?: WeeklyReview; error?: string }>
    exportBroadsheetHtml: (request: BroadsheetHtmlRequest) => Promise<BroadsheetHtmlResult>
    exportArticlePdf: (request: BroadsheetPdfRequest) => Promise<BroadsheetPdfResult>
    getScheduleSlots: () => Promise<BriefingScheduleSlot[]>
    saveScheduleSlots: (slots: BriefingScheduleSlot[]) => Promise<{ ok: boolean; slots?: BriefingScheduleSlot[]; error?: string }>
    saveSmtpSecret: (password: string) => Promise<{ ok: boolean; error?: string }>
    deleteSmtpSecret: () => Promise<{ ok: boolean }>
    sendEmail: (request: SmtpSendRequest) => Promise<SmtpSendResult>
  }
  stats: {
    getReadingStats: (days?: number) => Promise<ReadingStats>
    batchMarkRead: (request: BatchMarkReadRequest) => Promise<BatchTriageResult>
    batchAddToDossier: (request: { itemKeys: string[]; dossierId?: string; title?: string }) => Promise<{ ok: boolean; affected: number; dossierId?: string; error?: string }>
    batchOfflineCache: (request: BatchOfflineCacheRequest) => Promise<BatchTriageResult>
    disableDeadSources: () => Promise<{ ok: boolean; disabled: string[]; error?: string }>
  }
  diagnostics: {
    runCheck: () => Promise<DbDiagnosticsReport>
    vacuum: () => Promise<DbDiagnosticsReport>
    rebuildFts: () => Promise<{ ok: boolean; rebuilt: number }>
  }
}

export const FEED_SYNC_PROVIDERS: readonly FeedSyncProvider[] = ['freshrss', 'miniflux']
export const AUDIO_MIME_ALLOWLIST: readonly string[] = [
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/ogg',
  'audio/opus',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
]
export const AUDIO_EXT_ALLOWLIST: readonly string[] = ['.mp3', '.m4a', '.ogg', '.opus', '.wav', '.aac']
