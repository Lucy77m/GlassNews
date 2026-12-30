import type { LibraryFiltersInput } from './library-match'
import type { ArticleBlock } from './backend'
import type { AudioPlaybackState } from './r21'
import type { SearchScope, SearchTimeRange } from './r8'
import type { ClipIntent } from './r37'

/* ------------------------------------------------------------------ */
/* SettingsV1 optional extensions (defaults live in settings/defaults) */
/* ------------------------------------------------------------------ */

export type ReaderFontFamily = 'serif' | 'sans' | 'mono'
export type ReaderMeasure = 'narrow' | 'standard' | 'wide'
export type AutoBackupCadence = 'daily' | 'weekly'

export interface AutoBackupSettings {
  enabled: boolean
  cadence: AutoBackupCadence
  /** 保留最近副本数量，范围 3–20，默认 5。 */
  keepCount: number
  lastRunAt?: string
}

export interface BackupSettings {
  autoBackup: AutoBackupSettings
}

/* ------------------------------------------------------------------ */
/* Reading history (local-only, never exported in Backup v4)           */
/* ------------------------------------------------------------------ */

export interface ReadingHistoryEntry {
  normalizedUrl: string
  url: string
  title: string
  platform: string
  sourceLabel?: string
  topicId?: string
  progressRatio: number
  visitCount: number
  firstReadAt: string
  lastReadAt: string
}

export interface RecordReadingHistoryInput {
  url: string
  title: string
  platform?: string
  sourceLabel?: string
  topicId?: string
  progressRatio?: number
  /** 同一篇后续进度刷新传 `false`，仅更新进度与时间而不累加访问次数。 */
  countVisit?: boolean
}

export interface ReadingHistoryRecordResult {
  ok: boolean
  item?: ReadingHistoryEntry
  error?: string
}

export interface ReadingHistoryMutationResult {
  ok: boolean
  removed?: number
  error?: string
}

export interface ReadingHistoryQuery {
  query?: string
  limit?: number
  offset?: number
}

export interface ReadingHistoryListResult {
  ok: boolean
  items: ReadingHistoryEntry[]
  total: number
  error?: string
}

/* ------------------------------------------------------------------ */
/* Saved searches (Backup v4 data.r23)                                 */
/* ------------------------------------------------------------------ */

export interface SavedSearchFilters extends LibraryFiltersInput {
  timeRange?: SearchTimeRange
  [key: string]: unknown
}

export interface SavedSearch {
  id: string
  name: string
  query: string
  scope: SearchScope
  filters: SavedSearchFilters
  pinned: boolean
  createdAt: string
  updatedAt: string
}

export interface SavedSearchInput {
  id?: string
  name: string
  query: string
  scope?: SearchScope
  filters?: SavedSearchFilters
  pinned?: boolean
}

export interface SavedSearchMutationResult {
  ok: boolean
  item?: SavedSearch
  error?: string
}

/* ------------------------------------------------------------------ */
/* Highlight semantic categories                                       */
/* ------------------------------------------------------------------ */

export type HighlightCategory = 'fact' | 'insight' | 'quote' | 'verify'

export const HIGHLIGHT_CATEGORIES: readonly HighlightCategory[] = ['fact', 'insight', 'quote', 'verify']

/* ------------------------------------------------------------------ */
/* Topic curation overrides (merge / split, reversible)                */
/* ------------------------------------------------------------------ */

export type TopicCurationKind = 'merge' | 'split'

export interface TopicCurationOverride {
  id: string
  kind: TopicCurationKind
  sourceId?: string
  fromTopicId: string
  toTopicId: string
  reason: string
  active: boolean
  createdAt: string
  revertedAt?: string
}

export interface MergeTopicsInput {
  sourceTopicId: string
  targetTopicId: string
  reason?: string
}

export interface SplitTopicSourceInput {
  topicId: string
  sourceId: string
  newHeadline?: string
}

export interface TopicCurationResult {
  ok: boolean
  override?: TopicCurationOverride
  topicId?: string
  createdTopicId?: string
  /** 合并后因为有历史记录而保留的原专题。它不再出现在当前列表里，撤销合并即可恢复。 */
  keptTopicId?: string
  error?: string
  /** 因会删除历史记录而拒绝时，列出仍有记录的数据表。 */
  blockedBy?: string[]
}

/* ------------------------------------------------------------------ */
/* Local imported documents (.md/.html/.txt/.eml <= 5MB, .pdf <= 20MB) */
/* ------------------------------------------------------------------ */

export type LocalDocFormat = 'md' | 'html' | 'txt' | 'pdf' | 'eml'

export interface LocalImportedDocMeta {
  id: string
  docUrl: string
  fileName: string
  format: LocalDocFormat
  title: string
  byteSize: number
  author?: string
  publishedAt?: string
  pageCount?: number
  sourceMeta?: Record<string, string | number | boolean>
  createdAt: string
  updatedAt: string
}

export interface LocalImportedDoc extends LocalImportedDocMeta {
  blocks: ArticleBlock[]
  plainText: string
}

export interface LocalDocImportInput {
  fileName: string
  content: string
  encoding?: 'utf8' | 'base64'
  /** R37：采集来源页 URL（仅公网 http/https，严格校验）。 */
  sourceUrl?: string
  /** R37：作者（采集元信息或用户确认值）。 */
  author?: string
  /** R37：明确出版时间（仅 ISO 日期/时间，无效则不写入、不伪造）。 */
  publishedAt?: string
  /** R37：剪藏来源标签（如 `glassnews-clip` / `clipper-bridge` / `snapshot`）。 */
  clipOrigin?: string
}

export interface LocalDocImportResult {
  ok: boolean
  doc?: LocalImportedDocMeta
  error?: string
}

/* ------------------------------------------------------------------ */
/* Entity 30-day profile (Zero-AI deterministic)                       */
/* ------------------------------------------------------------------ */

export interface EntityProfileDailyPoint {
  day: string
  topicCount: number
  sourceCount: number
  heat: number
}

export interface EntityProfileTopicRef {
  topicId: string
  headline: string
  category?: string
  heatIndex: number
  updatedAt: string
  sourceCount: number
}

export interface EntityProfileRumorSummary {
  unverified: number
  confirmed: number
  debunked: number
  disputed: number
  marketSignal: number
  items: Array<{ topicId: string; headline: string; state: string }>
}

export interface EntityProfileDifferenceSummary {
  total: number
  numeric: number
  date: number
  status: number
  samples: Array<{ topicId: string; headline: string; kind: string; summary: string }>
}

export interface EntityProfileCoverage {
  averageBlindspotCount: number
  averageTemperatureGap: number
  cnSentimentAvg: number
  enSentimentAvg: number
}

export interface EntityProfileResult {
  entity: string
  aliases: string[]
  days: 7 | 30
  generatedAt: string
  topicCount: number
  sourceCount: number
  daily: EntityProfileDailyPoint[]
  topics: EntityProfileTopicRef[]
  rumors: EntityProfileRumorSummary
  differences: EntityProfileDifferenceSummary
  coverage: EntityProfileCoverage
  githubRepos: Array<{ key: string; fullName: string; url?: string }>
  dossierIds: string[]
}

/* ------------------------------------------------------------------ */
/* Diagnostics summary (R23)                                           */
/* ------------------------------------------------------------------ */
export interface DbDiagnosticsR23Summary {
  readingHistory: number
  savedSearches: number
  topicCurationOverrides: number
  activeTopicCurationOverrides: number
  localImportedDocs: number
}

/* ------------------------------------------------------------------ */
/* GitHub tracked-repo release highlights & related local topics       */
/* ------------------------------------------------------------------ */

export interface GitHubReleaseHighlight {
  key: string
  fullName: string
  tag: string
  url?: string
  publishedAt?: string
}

export interface RepoRelatedTopic {
  topicId: string
  headline: string
  heatIndex: number
  category?: string
}

/* ------------------------------------------------------------------ */
/* Deep links (glassnews://) & bookmarklet                             */
/* ------------------------------------------------------------------ */

export type DeepLinkRoute =
  | { kind: 'topic'; id: string }
  | { kind: 'dossier'; id: string }
  | { kind: 'entity'; name: string }
  | { kind: 'rumors' }
  | { kind: 'radar' }
  | { kind: 'search'; q: string }
  | { kind: 'article'; url: string; title?: string }
  | { kind: 'clip'; url: string; title?: string; quote?: string; intent?: ClipIntent; feed?: string }

export interface DeepLinkEventPayload {
  route: DeepLinkRoute
  rawUrl: string
  receivedAt: string
}

export interface DeepLinkProtocolStatus {
  portable: boolean
  supported: boolean
  enabled: boolean
  registered: boolean
}

/* ------------------------------------------------------------------ */
/* R23 IPC bridge                                                      */
/* ------------------------------------------------------------------ */

export interface R23Bridge {
  savedSearches: {
    list: () => Promise<SavedSearch[]>
    save: (input: SavedSearchInput) => Promise<SavedSearchMutationResult>
    remove: (id: string) => Promise<{ ok: boolean }>
    setPinned: (id: string, pinned: boolean) => Promise<{ ok: boolean }>
  }
  deepLink: {
    getStatus: () => Promise<DeepLinkProtocolStatus>
    setEnabled: (enabled: boolean) => Promise<DeepLinkProtocolStatus>
    consumePending: () => Promise<DeepLinkEventPayload[]>
    onOpen: (listener: (payload: DeepLinkEventPayload) => void) => () => void
  }
  localDocs: {
    import: (input: LocalDocImportInput) => Promise<LocalDocImportResult>
    list: () => Promise<LocalImportedDocMeta[]>
    get: (id: string) => Promise<LocalImportedDoc | null>
    remove: (id: string) => Promise<{ ok: boolean }>
  }
  readingHistory: {
    record: (input: RecordReadingHistoryInput) => Promise<ReadingHistoryRecordResult>
    list: (query?: ReadingHistoryQuery) => Promise<ReadingHistoryListResult>
    remove: (url: string) => Promise<ReadingHistoryMutationResult>
    clear: () => Promise<ReadingHistoryMutationResult>
  }
  audio: {
    recentStates: (options?: { kind?: 'podcast' | 'article' | 'all'; limit?: number }) => Promise<AudioPlaybackState[]>
    removeState: (audioUrl: string) => Promise<{ ok: boolean }>
  }
  articleExport: {
    exportPdf: (input: {
      title: string
      subtitle?: string
      blocks: ArticleBlock[]
      sourceUrl?: string
      filePath?: string
    }) => Promise<{ ok: boolean; filePath?: string; bytes?: number; error?: string }>
  }
  entityProfile: {
    get: (input: { entity: string; days?: 7 | 30 }) => Promise<EntityProfileResult>
  }
  curation: {
    list: () => Promise<TopicCurationOverride[]>
    merge: (input: MergeTopicsInput) => Promise<TopicCurationResult>
    split: (input: SplitTopicSourceInput) => Promise<TopicCurationResult>
    revert: (id: string) => Promise<TopicCurationResult>
  }
  github: {
    releaseHighlights: () => Promise<GitHubReleaseHighlight[]>
    relatedTopics: (key: string) => Promise<RepoRelatedTopic[]>
  }
  diagnostics: {
    exportBundle: () => Promise<{ ok: boolean; filePath?: string; error?: string }>
  }
}
