import type { LibraryFiltersInput, LibraryMatch } from './library-match'
import type { TopicCategory } from './glassnews'
import type { HighlightCategory } from './r23'

export type HighlightColor = 'amber' | 'pine' | 'vermilion'

export interface ArticleHighlight {
  id: string
  articleUrl: string
  normalizedUrl: string
  articleTitle: string
  platform: string
  sourceLabel?: string
  blockIndex: number
  startOffset: number
  endOffset: number
  quoteText: string
  prefixText: string
  suffixText: string
  color: HighlightColor
  /** 批注语义分类：事实 / 洞见 / 引述 / 待核；默认 `quote`。 */
  category?: HighlightCategory
  note: string
  reviewCount?: number
  lastReviewedAt?: string
  nextReviewAt?: string
  reviewMuted?: boolean
  createdAt: string
  updatedAt: string
}

export interface ListHighlightsFilter {
  /** Optional desktop deep link. Applied before the row limit. */
  highlightId?: string
  articleUrl?: string
  color?: HighlightColor
  category?: HighlightCategory
  query?: string
  limit?: number
}

export interface CreateHighlightInput {
  articleUrl: string
  articleTitle: string
  platform?: string
  sourceLabel?: string
  blockIndex: number
  startOffset: number
  endOffset: number
  quoteText: string
  prefixText?: string
  suffixText?: string
  color?: HighlightColor
  category?: HighlightCategory
  note?: string
}

export interface UpdateHighlightInput {
  id: string
  color?: HighlightColor
  category?: HighlightCategory
  note?: string
}

export interface ReadingProgress {
  normalizedUrl: string
  articleUrl: string
  scrollRatio: number
  blockIndex: number
  scrollTop: number
  updatedAt: string
}

export interface SaveReadingProgressInput {
  articleUrl: string
  scrollRatio: number
  blockIndex: number
  scrollTop: number
}

/** Explicit Continue Reading actions reuse the existing save channel. */
export type ReadingProgressWriteInput = SaveReadingProgressInput | {
  action: 'complete' | 'remove'
  articleUrl: string
  expectedUpdatedAt: string
}

export type OfflineSnapshotStatus = 'none' | 'saving' | 'ready' | 'failed'

export interface OfflineMediaEntry {
  url: string
  sha256: string
  ext: string
  mimeType: string
  bytes: number
  savedAt: string
}

export interface OfflineSnapshotResult {
  ok: boolean
  articleUrl: string
  normalizedUrl: string
  pinned: boolean
  mediaCount: number
  mediaBytes: number
  savedAt?: string
  error?: string
}

export interface OfflineMediaStats {
  fileCount: number
  totalBytes: number
  limitMb: number
  pinnedArticleCount: number
}

export type VaultExportKind = 'article' | 'briefing' | 'highlights' | 'topic' | 'dossier'
export type VaultConflictPolicy = 'update-owned' | 'suffix'

export interface VaultExportRequest {
  kind: VaultExportKind
  glassnewsId: string
  title: string
  markdown: string
  suggestedFilename?: string
}

export interface VaultExportResult {
  ok: boolean
  canceled?: boolean
  filePath?: string
  relativePath?: string
  action?: 'created' | 'updated' | 'suffixed' | 'saved-as'
  error?: string
}

export interface VaultDirectoryPickResult {
  ok: boolean
  canceled?: boolean
  directory?: string
  error?: string
}

export interface DailyBriefingTopicEntry {
  topicId: string
  headline: string
  category: string
  sourceCount: number
  heatIndex: number
  leadUrl: string
  sourceLabels: string[]
}

export interface DailyBriefingKeywordEntry {
  keyword: string
  title: string
  url: string
  platform: string
  sourceLabel?: string
  publishedAt: string
  topicId?: string
}

export interface DailyBriefingWatchedEntry {
  /** Absent in pre-R29 archives. */
  changeId?: string
  topicId: string
  headline: string
  changeSummary: string
  updatedAt: string
}

export interface DailyBriefingReleaseEntry {
  repoKey: string
  fullName: string
  tagName: string
  title: string
  url: string
  publishedAt: string
}

export interface DailyBriefingQuery {
  dateKey?: string
  sinceAt?: string
  category?: TopicCategory | `custom:${string}`
  includeBroadAi?: boolean
  /** Explicit current custom-category membership; an empty list must match nothing. */
  topicIds?: string[]
}

export interface DailyBriefing {
  id: string
  dateKey: string
  generatedAt: string
  sinceAt?: string
  leadSummary: string
  /** Ephemeral, local export reference for a category edition, never stored in the daily archive. */
  previewRef?: string
  aiPolishedLead?: string
  topTopics: DailyBriefingTopicEntry[]
  keywordHits: DailyBriefingKeywordEntry[]
  watchedUpdates: DailyBriefingWatchedEntry[]
  /** All distinct watched topics in scope before limiting the detail rows. */
  watchedTopicCount?: number
  githubReleases: DailyBriefingReleaseEntry[]
  totalItems: number
}

export interface DailyBriefingSummary {
  id: string
  dateKey: string
  generatedAt: string
  totalItems: number
  hasAiLead: boolean
}

export type AlertEventKind =
  | 'boost-keyword'
  | 'watched-topic'
  | 'github-release'
  | 'daily-briefing'

export interface AlertItem {
  id: string
  kind: AlertEventKind
  title: string
  subtitle?: string
  targetView: 'realtime' | 'channels' | 'github' | 'watchlist' | 'briefing'
  targetId?: string
  targetUrl?: string
  targetPlatform?: string
  targetSourceLabel?: string
  createdAt: string
}

export interface AlertBatchEvent {
  batchId: string
  summaryTitle: string
  summaryBody: string
  items: AlertItem[]
  createdAt: string
}

export type SearchDocKind =
  | 'topic'
  | 'source'
  | 'article'
  | 'saved'
  | 'highlight'
  | 'github'
  | 'debate'
  | 'dossier'
  | 'rumor'
  | 'weekly_review'
  | 'directory'
  | 'comment'
  | 'local_doc'
  | 'reading_history'

export const SEARCH_SCOPES = [
  'all', 'library', 'topics', 'sources', 'articles', 'saved', 'highlights', 'github', 'debates',
] as const
export type SearchScope = typeof SEARCH_SCOPES[number]

export type SearchTimeRange = 'all' | '24h' | '7d' | '30d'

export interface SearchQueryInput extends LibraryFiltersInput {
  query: string
  scope?: SearchScope
  timeRange?: SearchTimeRange
  limit?: number
}

export interface SearchHit {
  docId: string
  kind: SearchDocKind
  entityId: string
  /** Linked news topic, when known; a source's own ID remains entityId. */
  topicId?: string
  title: string
  snippet: string
  matchedTranslation?: boolean
  libraryMatches?: LibraryMatch[]
  platform?: string
  sourceLabel?: string
  url?: string
  publishedAt?: string
  score: number
}

export interface SearchQueryResult {
  query: string
  mode: 'fts5' | 'like' | 'empty' | 'library'
  /** Number meeting all active library filters, before the page limit. */
  totalMatched?: number
  invalidLibraryFilters?: boolean
  hits: SearchHit[]
  totalIndexed: number
  tookMs: number
}

export interface SearchIndexStats {
  totalDocs: number
  byKind: Record<SearchDocKind, number>
  lastRebuiltAt?: string
}
