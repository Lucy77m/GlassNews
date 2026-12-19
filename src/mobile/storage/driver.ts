import type { LocalSyncEntityKind } from '@/contracts/r21'
import { atomicMemoryWrites, type MobileAtomicWriter } from './atomic-writes'
import { settingsKvWrites, type SettingsSyncRevision } from './settings-sync-revision'
import {
  DEFAULT_MOBILE_SETTINGS,
  MOBILE_SCHEMA_VERSION,
  normalizeMobileTombstoneKind,
  type MobileAdapterStateRow,
  type MobileArticleCacheRow,
  type MobileAudioStateRow,
  type MobileBookmarkRow,
  type MobileCommentCacheRow,
  type MobileFeedGroupMemberRow,
  type MobileFeedGroupRow,
  type MobileFeedRow,
  type MobileHighlightRow,
  type MobileLocalSyncRunRow,
  type MobileReadItemRow,
  type MobileReadingProgressRow,
  type MobileSettings,
  type MobileSourceRow,
  type MobileSyncPassthroughRow,
  type MobileTombstoneKind,
  type MobileTombstoneRow,
  type MobileTopicRow,
  type MobileTopicSourceRow,
  type MobileTopicTrackingRow,
  type MobileTranslationCacheRow,
  type MobileReportRevisionRow,
  type MobileSourceRankHistoryRow,
  type MobileTopicRumorStateRow,
  type MobileDossierRow,
  type MobileDossierItemRow,
  type MobileFeedSyncAccountRow,
  type MobileFeedSyncItemMapRow,
  type MobileFeedSyncOutboxRow,
  type MobileWebWatchSourceRow,
  type MobileSearchWatchFeedRow,
  type MobileCopilotSessionRow,
  type MobileCopilotMessageRow,
  type MobileWeeklyReviewRow,
  type MobileSmartChannelRow,
  type MobileLocalAutomationRuleRow,
  type MobileRuleMatchLogRow,
  type MobileAudioQueueRow,
  type MobileOfflineImageCacheRow,
  type MobileLanTransferRunRow,
  type MobileStorageStats,
  type MobileStorageTableStat,
  type MobileStorageCleanupCategory,
  type MobileStorageCleanupReport,
  type MobileIntegrityReport,
  type MobileByokProviderConfig,
} from './schema'
import { parseMobileWebdavAddress, safeMobileWebdavAddressForExport, WEBDAV_UNSAFE_ADDRESS } from '../native/webdav-address-policy'

export interface MobileRepository {
  readonly driverName: 'capacitor-sqlite' | 'indexeddb' | 'memory'
  withAtomicWrite<T>(plan: (tx: MobileAtomicWriter) => Promise<T>): Promise<T>
  init(): Promise<void>
  getSchemaVersion(): Promise<number>

  // Sources & Topics
  upsertSources(rows: MobileSourceRow[]): Promise<void>
  listSources(filter?: { platform?: string; limit?: number }): Promise<MobileSourceRow[]>
  deleteSourcesByIds(ids: string[]): Promise<void>

  replaceTopicsAndLinks(topics: MobileTopicRow[], links: MobileTopicSourceRow[]): Promise<void>
  listTopics(): Promise<MobileTopicRow[]>
  listTopicSources(topicId?: string): Promise<MobileTopicSourceRow[]>
  deleteTopicsByIds(ids: string[]): Promise<void>

  // Adapter health state
  upsertAdapterState(row: MobileAdapterStateRow): Promise<void>
  listAdapterStates(): Promise<MobileAdapterStateRow[]>

  // Custom RSS feeds
  upsertFeed(row: MobileFeedRow): Promise<void>
  listFeeds(): Promise<MobileFeedRow[]>
  deleteFeed(id: string): Promise<void>

  // Article cache
  upsertArticleCache(row: MobileArticleCacheRow): Promise<void>
  getArticleCache(urlHash: string): Promise<MobileArticleCacheRow | null>
  listArticleCache(): Promise<MobileArticleCacheRow[]>
  setArticlePinnedOffline(urlHash: string, pinned: boolean): Promise<void>
  deleteArticleCacheByHashes(urlHashes: string[]): Promise<void>

  // Read items
  markRead(itemKey: string, readAt?: string): Promise<void>
  markReadBatch(items: MobileReadItemRow[]): Promise<void>
  unmarkRead(itemKey: string): Promise<void>
  listReadItems(): Promise<MobileReadItemRow[]>

  // Bookmarks
  upsertBookmark(row: MobileBookmarkRow): Promise<void>
  deleteBookmark(itemKey: string): Promise<void>
  listBookmarks(): Promise<MobileBookmarkRow[]>

  // Topic trackings
  upsertTopicTracking(row: MobileTopicTrackingRow): Promise<void>
  deleteTopicTracking(topicId: string): Promise<void>
  listTopicTrackings(): Promise<MobileTopicTrackingRow[]>

  // Sync tombstones
  recordTombstone(row: MobileTombstoneRow): Promise<void>
  clearTombstone(entityKind: MobileTombstoneKind, entityId: string): Promise<void>
  listTombstones(): Promise<MobileTombstoneRow[]>

  // Translation cache
  getTranslationCache(cacheKey: string): Promise<MobileTranslationCacheRow | null>
  upsertTranslationCache(row: MobileTranslationCacheRow): Promise<void>
  listTranslationCache(): Promise<MobileTranslationCacheRow[]>
  deleteTranslationCacheByKeys(keys: string[]): Promise<void>

  // Stage A2: Article highlights
  upsertHighlight(row: MobileHighlightRow): Promise<void>
  deleteHighlight(id: string): Promise<void>
  listHighlights(normalizedUrl?: string): Promise<MobileHighlightRow[]>

  // Stage A2: Reading progress
  upsertReadingProgress(row: MobileReadingProgressRow): Promise<void>
  getReadingProgress(urlHash: string): Promise<MobileReadingProgressRow | null>
  listReadingProgress(): Promise<MobileReadingProgressRow[]>

  // Stage A2: Audio playback state (TTS / Podcast)
  upsertAudioState(row: MobileAudioStateRow): Promise<void>
  getAudioState(audioUrl: string): Promise<MobileAudioStateRow | null>
  listAudioStates(): Promise<MobileAudioStateRow[]>
  deleteAudioState(audioUrl: string): Promise<void>

  // Stage A2: Feed groups & members
  upsertFeedGroup(row: MobileFeedGroupRow): Promise<void>
  deleteFeedGroup(id: string): Promise<void>
  listFeedGroups(): Promise<MobileFeedGroupRow[]>
  upsertFeedGroupMember(row: MobileFeedGroupMemberRow): Promise<void>
  deleteFeedGroupMember(groupId: string, feedUrl: string): Promise<void>
  listFeedGroupMembers(groupId?: string): Promise<MobileFeedGroupMemberRow[]>

  // Stage A2: External comment cache (15m TTL, LRU <= 500, never exported/synced)
  getExternalCommentCache(cacheKey: string): Promise<MobileCommentCacheRow | null>
  upsertExternalCommentCache(row: MobileCommentCacheRow): Promise<void>
  listExternalCommentCache(): Promise<MobileCommentCacheRow[]>
  deleteExternalCommentCacheByKeys(keys: string[]): Promise<void>

  // Stage A2: Sync passthrough entities (desktop-only kinds preserved losslessly)
  upsertSyncPassthroughEntity(row: MobileSyncPassthroughRow): Promise<void>
  deleteSyncPassthroughEntity(entityKind: LocalSyncEntityKind, entityId: string): Promise<void>
  listSyncPassthroughEntities(): Promise<MobileSyncPassthroughRow[]>

  // Stage A2: Local sync runs audit log
  upsertLocalSyncRun(row: MobileLocalSyncRunRow): Promise<void>
  listLocalSyncRuns(limit?: number): Promise<MobileLocalSyncRunRow[]>

  // KV & Settings
  getKv(key: string): Promise<string | null>
  setKv(key: string, value: string): Promise<void>
  getSettings(): Promise<MobileSettings>
  saveSettings(patch: Partial<MobileSettings>, acceptedRevision?: SettingsSyncRevision): Promise<MobileSettings>
  getOrCreateDeviceId(): Promise<string>

  // Stage A3 schema v3 — R17 report revisions & R15 rank history
  insertReportRevision(row: Omit<MobileReportRevisionRow, 'id'>): Promise<number>
  listReportRevisions(topicId?: string): Promise<MobileReportRevisionRow[]>
  upsertSourceRankHistory(row: Omit<MobileSourceRankHistoryRow, 'id'>): Promise<void>
  listSourceRankHistory(topicId?: string): Promise<MobileSourceRankHistoryRow[]>

  // Stage A3 schema v3 — R18 rumor state
  upsertTopicRumorState(row: MobileTopicRumorStateRow): Promise<void>
  getTopicRumorState(topicId: string): Promise<MobileTopicRumorStateRow | null>
  listTopicRumorStates(): Promise<MobileTopicRumorStateRow[]>

  // Stage A3 schema v3 — R19 dossiers
  upsertTopicDossier(row: MobileDossierRow): Promise<void>
  getTopicDossier(id: string): Promise<MobileDossierRow | null>
  listTopicDossiers(): Promise<MobileDossierRow[]>
  deleteTopicDossier(id: string): Promise<void>
  upsertDossierItem(row: MobileDossierItemRow): Promise<void>
  deleteDossierItem(id: string): Promise<void>
  listDossierItems(dossierId?: string): Promise<MobileDossierItemRow[]>

  // Stage A3 schema v3 — R21 feed sync accounts / item map / outbox
  upsertFeedSyncAccount(row: MobileFeedSyncAccountRow): Promise<void>
  listFeedSyncAccounts(): Promise<MobileFeedSyncAccountRow[]>
  deleteFeedSyncAccount(id: string): Promise<void>
  upsertFeedSyncItemMap(row: MobileFeedSyncItemMapRow): Promise<void>
  getFeedSyncItemMap(accountId: string, remoteItemId: string): Promise<MobileFeedSyncItemMapRow | null>
  listFeedSyncItemMaps(accountId?: string): Promise<MobileFeedSyncItemMapRow[]>
  upsertFeedSyncOutbox(row: MobileFeedSyncOutboxRow): Promise<void>
  listFeedSyncOutbox(accountId?: string): Promise<MobileFeedSyncOutboxRow[]>
  deleteFeedSyncOutbox(ids: string[]): Promise<void>

  // Stage A3 schema v3 — R20 web watch / search watch
  upsertWebWatchSource(row: MobileWebWatchSourceRow): Promise<void>
  listWebWatchSources(): Promise<MobileWebWatchSourceRow[]>
  deleteWebWatchSource(id: string): Promise<void>
  upsertSearchWatchFeed(row: MobileSearchWatchFeedRow): Promise<void>
  listSearchWatchFeeds(): Promise<MobileSearchWatchFeedRow[]>
  deleteSearchWatchFeed(id: string): Promise<void>

  // Stage A3 schema v3 — R20 copilot sessions / messages
  upsertCopilotSession(row: MobileCopilotSessionRow): Promise<void>
  listCopilotSessions(): Promise<MobileCopilotSessionRow[]>
  deleteCopilotSession(id: string): Promise<void>
  upsertCopilotMessage(row: MobileCopilotMessageRow): Promise<void>
  listCopilotMessages(sessionId: string): Promise<MobileCopilotMessageRow[]>
  abortRunningCopilotMessages(): Promise<number>

  // Stage A3 schema v3 — R21 weekly reviews
  upsertWeeklyReview(row: MobileWeeklyReviewRow): Promise<void>
  getWeeklyReview(weekKey: string): Promise<MobileWeeklyReviewRow | null>
  listWeeklyReviews(): Promise<MobileWeeklyReviewRow[]>

  // Stage A4 schema v4 — smart channels & local automation rules
  upsertSmartChannel(row: MobileSmartChannelRow): Promise<void>
  getSmartChannel(id: string): Promise<MobileSmartChannelRow | null>
  listSmartChannels(): Promise<MobileSmartChannelRow[]>
  deleteSmartChannel(id: string): Promise<void>

  upsertLocalAutomationRule(row: MobileLocalAutomationRuleRow): Promise<void>
  getLocalAutomationRule(id: string): Promise<MobileLocalAutomationRuleRow | null>
  listLocalAutomationRules(): Promise<MobileLocalAutomationRuleRow[]>
  deleteLocalAutomationRule(id: string): Promise<void>

  // Stage A4 schema v4 — rule match logs (unique dedupe on (rule_id, entity_key))
  insertRuleMatchLog(row: Omit<MobileRuleMatchLogRow, 'id'>): Promise<boolean>
  listRuleMatchLogs(ruleId?: string): Promise<MobileRuleMatchLogRow[]>
  deleteRuleMatchLogsByRule(ruleId: string): Promise<void>
  deleteRuleMatchLogsBefore(cutoffIso: string): Promise<number>

  // Stage A4 schema v4 — TTS / podcast playback queue
  upsertAudioQueueItem(row: MobileAudioQueueRow): Promise<void>
  listAudioPlayQueue(): Promise<MobileAudioQueueRow[]>
  deleteAudioQueueItem(id: string): Promise<void>
  replaceAudioPlayQueue(rows: MobileAudioQueueRow[]): Promise<void>
  clearAudioPlayQueue(): Promise<void>

  // Stage A4 schema v4 — offline image cache LRU index
  upsertOfflineImageCache(row: MobileOfflineImageCacheRow): Promise<void>
  getOfflineImageCache(cacheKey: string): Promise<MobileOfflineImageCacheRow | null>
  listOfflineImageCache(): Promise<MobileOfflineImageCacheRow[]>
  touchOfflineImageCache(cacheKey: string, lastAccessedAt: string): Promise<void>
  setOfflineImagePinned(cacheKey: string, pinned: boolean): Promise<void>
  deleteOfflineImageCacheByKeys(keys: string[]): Promise<void>

  // Stage A4 schema v4 — LAN / .gnxfer audit (no pairing codes, fingerprints or secrets)
  insertLanTransferRun(row: MobileLanTransferRunRow): Promise<void>
  listLanTransferRuns(limit?: number): Promise<MobileLanTransferRunRow[]>

  // Stage A3 schema v3 — storage health & maintenance
  getStorageStats(): Promise<MobileStorageStats>
  cleanupStorageByCategory(category: MobileStorageCleanupCategory): Promise<MobileStorageCleanupReport>
  runIntegrityCheck(): Promise<MobileIntegrityReport>
  vacuum(): Promise<MobileIntegrityReport>
}

function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `mob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function sanitizeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((v): v is string => typeof v === 'string')
}

function clampRate(value: unknown, fallback: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(2.0, Math.max(0.8, Math.round(n * 10) / 10))
}

export function settingsForWrite(current: MobileSettings, patch: Partial<MobileSettings>): MobileSettings {
  if (patch.webdavUrl !== undefined && (typeof patch.webdavUrl !== 'string' ||
      patch.webdavUrl.trim() && !parseMobileWebdavAddress(patch.webdavUrl))) {
    throw new Error(WEBDAV_UNSAFE_ADDRESS)
  }
  return { ...current, ...patch }
}

export function mergeMobileSettings(raw: string | null): MobileSettings {
  if (!raw) return { ...DEFAULT_MOBILE_SETTINGS }
  try {
    const parsed = JSON.parse(raw) as Partial<MobileSettings>
    return {
      ...DEFAULT_MOBILE_SETTINGS,
      ...parsed,
      enabledSourcePacks: sanitizeStringList(parsed.enabledSourcePacks),
      disabledAdapters: sanitizeStringList(parsed.disabledAdapters),
      mutedKeywords: sanitizeStringList(parsed.mutedKeywords),
      spotlightKeywords: sanitizeStringList(parsed.spotlightKeywords),
      wifiOnlyImages: Boolean(parsed.wifiOnlyImages),
      wifiAutoRefreshOnLaunch:
        parsed.wifiAutoRefreshOnLaunch === undefined
          ? DEFAULT_MOBILE_SETTINGS.wifiAutoRefreshOnLaunch
          : Boolean(parsed.wifiAutoRefreshOnLaunch),
      hapticsEnabled:
        parsed.hapticsEnabled === undefined
          ? DEFAULT_MOBILE_SETTINGS.hapticsEnabled
          : Boolean(parsed.hapticsEnabled),
      ttsRate: clampRate(parsed.ttsRate, DEFAULT_MOBILE_SETTINGS.ttsRate),
      podcastRate: clampRate(parsed.podcastRate, DEFAULT_MOBILE_SETTINGS.podcastRate),
      webdavEnabled: Boolean(parsed.webdavEnabled && (!parsed.webdavUrl || safeMobileWebdavAddressForExport(parsed.webdavUrl))),
      webdavUrl: safeMobileWebdavAddressForExport(parsed.webdavUrl),
      webdavUsername: typeof parsed.webdavUsername === 'string' ? parsed.webdavUsername : '',
      webdavRemotePath:
        typeof parsed.webdavRemotePath === 'string' && parsed.webdavRemotePath.trim()
          ? parsed.webdavRemotePath
          : DEFAULT_MOBILE_SETTINGS.webdavRemotePath,
      webdavAllowLanSelfHosted: Boolean(parsed.webdavAllowLanSelfHosted),
      webdavPassphraseProtected: Boolean(parsed.webdavPassphraseProtected),
      byokEnabled: Boolean(parsed.byokEnabled),
      byokProviders: sanitizeByokProviders(parsed.byokProviders),
      byokActiveProviderId: typeof parsed.byokActiveProviderId === 'string' ? parsed.byokActiveProviderId : '',
      byokCopilotTokenBudget: clampBudget(parsed.byokCopilotTokenBudget, DEFAULT_MOBILE_SETTINGS.byokCopilotTokenBudget),
      byokCommentTokenBudget: clampBudget(parsed.byokCommentTokenBudget, DEFAULT_MOBILE_SETTINGS.byokCommentTokenBudget),
      hideUnverifiedRumorsInFeed: Boolean(parsed.hideUnverifiedRumorsInFeed),
      readerFontFamily: parsed.readerFontFamily === 'sans' ? 'sans' : 'serif',
      readerLineHeight: clampLineHeight(parsed.readerLineHeight, DEFAULT_MOBILE_SETTINGS.readerLineHeight),
      webdavAutoSync: Boolean(parsed.webdavAutoSync),
      webdavAutoSyncWifiOnly:
        parsed.webdavAutoSyncWifiOnly === undefined
          ? DEFAULT_MOBILE_SETTINGS.webdavAutoSyncWifiOnly
          : Boolean(parsed.webdavAutoSyncWifiOnly),
      searchHistory: sanitizeStringList(parsed.searchHistory).slice(0, 8),
      onboardingCompleted:
        parsed.onboardingCompleted === undefined
          ? DEFAULT_MOBILE_SETTINGS.onboardingCompleted
          : Boolean(parsed.onboardingCompleted),
      backgroundSyncEnabled: Boolean(parsed.backgroundSyncEnabled),
      backgroundSyncIntervalMinutes: clampInt(
        parsed.backgroundSyncIntervalMinutes,
        DEFAULT_MOBILE_SETTINGS.backgroundSyncIntervalMinutes,
        15,
        1440,
      ),
      backgroundSyncWifiOnly:
        parsed.backgroundSyncWifiOnly === undefined
          ? DEFAULT_MOBILE_SETTINGS.backgroundSyncWifiOnly
          : Boolean(parsed.backgroundSyncWifiOnly),
      notificationsEnabled: Boolean(parsed.notificationsEnabled),
      quietHoursStart: sanitizeClockTime(parsed.quietHoursStart, DEFAULT_MOBILE_SETTINGS.quietHoursStart),
      quietHoursEnd: sanitizeClockTime(parsed.quietHoursEnd, DEFAULT_MOBILE_SETTINGS.quietHoursEnd),
      dailyNotificationCap: clampInt(
        parsed.dailyNotificationCap,
        DEFAULT_MOBILE_SETTINGS.dailyNotificationCap,
        1,
        20,
      ),
      sleepTimerMinutes: sanitizeSleepTimer(parsed.sleepTimerMinutes),
      swipeGesturesEnabled:
        parsed.swipeGesturesEnabled === undefined
          ? DEFAULT_MOBILE_SETTINGS.swipeGesturesEnabled
          : Boolean(parsed.swipeGesturesEnabled),
      offlineImageCacheMaxMb: clampInt(
        parsed.offlineImageCacheMaxMb,
        DEFAULT_MOBILE_SETTINGS.offlineImageCacheMaxMb,
        10,
        500,
      ),
    }
  } catch {
    return { ...DEFAULT_MOBILE_SETTINGS }
  }
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined || value === null || value === '') return fallback
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function sanitizeClockTime(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim())
  if (!match) return fallback
  return `${String(Number(match[1])).padStart(2, '0')}:${match[2]}`
}

const SLEEP_TIMER_OPTIONS = new Set([0, 15, 30, 45, 60])

function sanitizeSleepTimer(value: unknown): number {
  if (value === undefined || value === null || value === '') return DEFAULT_MOBILE_SETTINGS.sleepTimerMinutes
  const n = Number(value)
  if (!Number.isFinite(n)) return DEFAULT_MOBILE_SETTINGS.sleepTimerMinutes
  const rounded = Math.round(n)
  return SLEEP_TIMER_OPTIONS.has(rounded) ? rounded : DEFAULT_MOBILE_SETTINGS.sleepTimerMinutes
}

function rawSettingsLacksOnboardingFlag(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return true
    return !Object.prototype.hasOwnProperty.call(parsed, 'onboardingCompleted')
  } catch {
    return true
  }
}

/**
 * True when an existing pre-v4 library/settings blob needs the onboarding guard applied.
 * A fresh A4 install (no settings row and no local data) keeps `onboardingCompleted = false`.
 */
export function legacyMobileSettingsNeedsOnboarding(raw: string | null): boolean {
  if (raw === null || raw === undefined) return true
  return rawSettingsLacksOnboardingFlag(raw)
}

/** Marks a legacy library as already past onboarding without touching other settings. */
export function markLegacyOnboardingCompleted(raw: string | null): string {
  return JSON.stringify({ ...mergeMobileSettings(raw), onboardingCompleted: true })
}

function clampBudget(value: unknown, fallback: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(32_000, Math.max(1000, Math.round(n)))
}

function clampLineHeight(value: unknown, fallback: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(2.2, Math.max(1.3, Math.round(n * 10) / 10))
}

function sanitizeByokProviders(raw: unknown): MobileByokProviderConfig[] {
  if (!Array.isArray(raw)) return []
  const out: MobileByokProviderConfig[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const id = typeof rec.id === 'string' ? rec.id.trim().slice(0, 80) : ''
    if (!id) continue
    const kind = rec.kind === 'anthropic' || rec.kind === 'ollama' ? rec.kind : 'openai-compatible'
    out.push({
      id,
      kind,
      label: typeof rec.label === 'string' ? rec.label.slice(0, 80) : '',
      baseUrl: typeof rec.baseUrl === 'string' ? rec.baseUrl.slice(0, 300) : '',
      model: typeof rec.model === 'string' ? rec.model.slice(0, 120) : '',
      ...(rec.allowLanSelfHosted === true ? { allowLanSelfHosted: true } : {}),
    })
    if (out.length >= 8) break
  }
  return out
}

export class InMemoryMobileRepository implements MobileRepository {
  withAtomicWrite<T>(plan: (tx: MobileAtomicWriter) => Promise<T>): Promise<T> {
    return atomicMemoryWrites(this, plan)
  }
  readonly driverName = 'memory' as const
  private schemaVersion = 0
  private sources = new Map<string, MobileSourceRow>()
  private topics = new Map<string, MobileTopicRow>()
  private topicSources: MobileTopicSourceRow[] = []
  private adapterStates = new Map<string, MobileAdapterStateRow>()
  private feeds = new Map<string, MobileFeedRow>()
  private articleCache = new Map<string, MobileArticleCacheRow>()
  private readItems = new Map<string, MobileReadItemRow>()
  private bookmarks = new Map<string, MobileBookmarkRow>()
  private topicTrackings = new Map<string, MobileTopicTrackingRow>()
  private tombstones = new Map<string, MobileTombstoneRow>()
  private translationCache = new Map<string, MobileTranslationCacheRow>()
  private highlights = new Map<string, MobileHighlightRow>()
  private readingProgress = new Map<string, MobileReadingProgressRow>()
  private audioStates = new Map<string, MobileAudioStateRow>()
  private feedGroups = new Map<string, MobileFeedGroupRow>()
  private feedGroupMembers = new Map<string, MobileFeedGroupMemberRow>()
  private commentCache = new Map<string, MobileCommentCacheRow>()
  private passthroughEntities = new Map<string, MobileSyncPassthroughRow>()
  private syncRuns = new Map<string, MobileLocalSyncRunRow>()
  private kv = new Map<string, { value: string; updated_at: string }>()
  // Stage A3 schema v3
  private reportRevisions: MobileReportRevisionRow[] = []
  private reportRevisionSeq = 0
  private sourceRankHistory: Array<MobileSourceRankHistoryRow & { _seq: number }> = []
  private sourceRankSeq = 0
  private rumorStates = new Map<string, MobileTopicRumorStateRow>()
  private dossiers = new Map<string, MobileDossierRow>()
  private dossierItems = new Map<string, MobileDossierItemRow>()
  private feedSyncAccounts = new Map<string, MobileFeedSyncAccountRow>()
  private feedSyncItemMap = new Map<string, MobileFeedSyncItemMapRow>()
  private feedSyncOutbox = new Map<string, MobileFeedSyncOutboxRow>()
  private webWatchSources = new Map<string, MobileWebWatchSourceRow>()
  private searchWatchFeeds = new Map<string, MobileSearchWatchFeedRow>()
  private copilotSessions = new Map<string, MobileCopilotSessionRow>()
  private copilotMessages = new Map<string, MobileCopilotMessageRow>()
  private weeklyReviews = new Map<string, MobileWeeklyReviewRow>()
  // Stage A4 schema v4
  private smartChannels = new Map<string, MobileSmartChannelRow>()
  private localAutomationRules = new Map<string, MobileLocalAutomationRuleRow>()
  private ruleMatchLogs: MobileRuleMatchLogRow[] = []
  private ruleMatchLogSeq = 0
  private audioQueue = new Map<string, MobileAudioQueueRow>()
  private offlineImages = new Map<string, MobileOfflineImageCacheRow>()
  private lanTransferRuns = new Map<string, MobileLanTransferRunRow>()

  async init(): Promise<void> {
    // Normalize any legacy 'read_item' tombstones to 'read_state' idempotently
    for (const [key, row] of Array.from(this.tombstones.entries())) {
      if (row.entity_kind === 'read_item') {
        const canonicalKey = `read_state:${row.entity_id}`
        const existing = this.tombstones.get(canonicalKey)
        if (!existing || row.deleted_at > existing.deleted_at) {
          this.tombstones.set(canonicalKey, { ...row, entity_kind: 'read_state' })
        }
        this.tombstones.delete(key)
      }
    }
    // Self-heal residual running copilot messages after an unclean shutdown
    for (const [id, msg] of Array.from(this.copilotMessages.entries())) {
      if (msg.status === 'running') {
        this.copilotMessages.set(id, { ...msg, status: 'aborted' })
      }
    }
    // Existing pre-v4 libraries skip onboarding after schema v4 upgrade.
    const rawSettings = this.kv.get('mobile_settings')?.value ?? null
    const hasLegacyData =
      this.sources.size > 0 ||
      this.topics.size > 0 ||
      this.bookmarks.size > 0 ||
      this.feeds.size > 0 ||
      this.articleCache.size > 0 ||
      this.highlights.size > 0 ||
      this.readItems.size > 0
    if ((rawSettings !== null || hasLegacyData) && legacyMobileSettingsNeedsOnboarding(rawSettings)) {
      await this.setKv('mobile_settings', markLegacyOnboardingCompleted(rawSettings))
    }
    this.schemaVersion = MOBILE_SCHEMA_VERSION
  }

  async getSchemaVersion(): Promise<number> {
    return this.schemaVersion
  }

  async upsertSources(rows: MobileSourceRow[]): Promise<void> {
    for (const row of rows) {
      this.sources.set(row.id, {
        ...row,
        external_item_id: row.external_item_id ?? null,
        comment_rss_url: row.comment_rss_url ?? null,
        audio_url: row.audio_url ?? null,
        audio_mime: row.audio_mime ?? null,
        audio_duration_sec: row.audio_duration_sec ?? null,
      })
    }
  }

  async listSources(filter?: { platform?: string; limit?: number }): Promise<MobileSourceRow[]> {
    let items = Array.from(this.sources.values())
    if (filter?.platform) {
      items = items.filter((s) => s.platform === filter.platform)
    }
    items.sort((a, b) => b.captured_at.localeCompare(a.captured_at))
    if (filter?.limit && filter.limit > 0) {
      items = items.slice(0, filter.limit)
    }
    return items.map((s) => ({ ...s }))
  }

  async deleteSourcesByIds(ids: string[]): Promise<void> {
    const idSet = new Set(ids)
    for (const id of ids) {
      this.sources.delete(id)
    }
    this.topicSources = this.topicSources.filter((l) => !idSet.has(l.source_id))
  }

  async replaceTopicsAndLinks(topics: MobileTopicRow[], links: MobileTopicSourceRow[]): Promise<void> {
    this.topics.clear()
    for (const t of topics) {
      this.topics.set(t.id, { ...t })
    }
    this.topicSources = links.map((l) => ({ ...l }))
  }

  async listTopics(): Promise<MobileTopicRow[]> {
    return Array.from(this.topics.values())
      .sort((a, b) => b.heat_index - a.heat_index)
      .map((t) => ({ ...t }))
  }

  async listTopicSources(topicId?: string): Promise<MobileTopicSourceRow[]> {
    const list = topicId
      ? this.topicSources.filter((l) => l.topic_id === topicId)
      : this.topicSources
    return list.map((l) => ({ ...l }))
  }

  async deleteTopicsByIds(ids: string[]): Promise<void> {
    const idSet = new Set(ids)
    for (const id of ids) {
      this.topics.delete(id)
    }
    this.topicSources = this.topicSources.filter((l) => !idSet.has(l.topic_id))
  }

  async upsertAdapterState(row: MobileAdapterStateRow): Promise<void> {
    this.adapterStates.set(row.adapter_id, { ...row })
  }

  async listAdapterStates(): Promise<MobileAdapterStateRow[]> {
    return Array.from(this.adapterStates.values()).map((r) => ({ ...r }))
  }

  async upsertFeed(row: MobileFeedRow): Promise<void> {
    this.feeds.set(row.id, { ...row })
  }

  async listFeeds(): Promise<MobileFeedRow[]> {
    return Array.from(this.feeds.values()).map((r) => ({ ...r }))
  }

  async deleteFeed(id: string): Promise<void> {
    this.feeds.delete(id)
  }

  async upsertArticleCache(row: MobileArticleCacheRow): Promise<void> {
    this.articleCache.set(row.url_hash, { ...row })
  }

  async getArticleCache(urlHash: string): Promise<MobileArticleCacheRow | null> {
    const row = this.articleCache.get(urlHash)
    return row ? { ...row } : null
  }

  async listArticleCache(): Promise<MobileArticleCacheRow[]> {
    return Array.from(this.articleCache.values()).map((r) => ({ ...r }))
  }

  async setArticlePinnedOffline(urlHash: string, pinned: boolean): Promise<void> {
    const row = this.articleCache.get(urlHash)
    if (row) {
      row.pinned_offline = pinned ? 1 : 0
    }
  }

  async deleteArticleCacheByHashes(urlHashes: string[]): Promise<void> {
    for (const h of urlHashes) {
      this.articleCache.delete(h)
    }
  }

  async markRead(itemKey: string, readAt = new Date().toISOString()): Promise<void> {
    this.readItems.set(itemKey, { item_key: itemKey, read_at: readAt })
  }

  async markReadBatch(items: MobileReadItemRow[]): Promise<void> {
    for (const item of items) {
      if (!item.item_key) continue
      this.readItems.set(item.item_key, { item_key: item.item_key, read_at: item.read_at })
    }
  }

  async unmarkRead(itemKey: string): Promise<void> {
    this.readItems.delete(itemKey)
  }

  async listReadItems(): Promise<MobileReadItemRow[]> {
    return Array.from(this.readItems.values()).map((r) => ({ ...r }))
  }

  async upsertBookmark(row: MobileBookmarkRow): Promise<void> {
    this.bookmarks.set(row.item_key, { ...row })
  }

  async deleteBookmark(itemKey: string): Promise<void> {
    this.bookmarks.delete(itemKey)
  }

  async listBookmarks(): Promise<MobileBookmarkRow[]> {
    return Array.from(this.bookmarks.values())
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((r) => ({ ...r }))
  }

  async upsertTopicTracking(row: MobileTopicTrackingRow): Promise<void> {
    this.topicTrackings.set(row.topic_id, { ...row })
  }

  async deleteTopicTracking(topicId: string): Promise<void> {
    this.topicTrackings.delete(topicId)
  }

  async listTopicTrackings(): Promise<MobileTopicTrackingRow[]> {
    return Array.from(this.topicTrackings.values())
      .sort((a, b) => b.pinned - a.pinned || b.updated_at.localeCompare(a.updated_at))
      .map((r) => ({ ...r }))
  }

  async recordTombstone(row: MobileTombstoneRow): Promise<void> {
    const kind = normalizeMobileTombstoneKind(row.entity_kind)
    this.tombstones.set(`${kind}:${row.entity_id}`, { ...row, entity_kind: kind })
  }

  async clearTombstone(entityKind: MobileTombstoneKind, entityId: string): Promise<void> {
    const kind = normalizeMobileTombstoneKind(entityKind)
    this.tombstones.delete(`${kind}:${entityId}`)
    if (kind === 'read_state') {
      this.tombstones.delete(`read_item:${entityId}`)
    }
  }

  async listTombstones(): Promise<MobileTombstoneRow[]> {
    return Array.from(this.tombstones.values()).map((r) => ({ ...r }))
  }

  async getTranslationCache(cacheKey: string): Promise<MobileTranslationCacheRow | null> {
    const row = this.translationCache.get(cacheKey)
    return row ? { ...row } : null
  }

  async upsertTranslationCache(row: MobileTranslationCacheRow): Promise<void> {
    this.translationCache.set(row.cache_key, { ...row })
  }

  async listTranslationCache(): Promise<MobileTranslationCacheRow[]> {
    return Array.from(this.translationCache.values()).map((r) => ({ ...r }))
  }

  async deleteTranslationCacheByKeys(keys: string[]): Promise<void> {
    for (const k of keys) {
      this.translationCache.delete(k)
    }
  }

  async upsertHighlight(row: MobileHighlightRow): Promise<void> {
    this.highlights.set(row.id, { ...row })
  }

  async deleteHighlight(id: string): Promise<void> {
    this.highlights.delete(id)
  }

  async listHighlights(normalizedUrl?: string): Promise<MobileHighlightRow[]> {
    let items = Array.from(this.highlights.values())
    if (normalizedUrl) {
      items = items.filter((h) => h.normalized_url === normalizedUrl)
    }
    return items
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((h) => ({ ...h }))
  }

  async upsertReadingProgress(row: MobileReadingProgressRow): Promise<void> {
    this.readingProgress.set(row.url_hash, { ...row })
  }

  async getReadingProgress(urlHash: string): Promise<MobileReadingProgressRow | null> {
    const row = this.readingProgress.get(urlHash)
    return row ? { ...row } : null
  }

  async listReadingProgress(): Promise<MobileReadingProgressRow[]> {
    return Array.from(this.readingProgress.values())
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((r) => ({ ...r }))
  }

  async upsertAudioState(row: MobileAudioStateRow): Promise<void> {
    this.audioStates.set(row.audio_url, { ...row })
  }

  async getAudioState(audioUrl: string): Promise<MobileAudioStateRow | null> {
    const row = this.audioStates.get(audioUrl)
    return row ? { ...row } : null
  }

  async listAudioStates(): Promise<MobileAudioStateRow[]> {
    return Array.from(this.audioStates.values())
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((r) => ({ ...r }))
  }

  async deleteAudioState(audioUrl: string): Promise<void> {
    this.audioStates.delete(audioUrl)
  }

  async upsertFeedGroup(row: MobileFeedGroupRow): Promise<void> {
    this.feedGroups.set(row.id, { ...row })
  }

  async deleteFeedGroup(id: string): Promise<void> {
    this.feedGroups.delete(id)
    for (const [key, m] of Array.from(this.feedGroupMembers.entries())) {
      if (m.group_id === id) this.feedGroupMembers.delete(key)
    }
  }

  async listFeedGroups(): Promise<MobileFeedGroupRow[]> {
    return Array.from(this.feedGroups.values())
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
      .map((r) => ({ ...r }))
  }

  async upsertFeedGroupMember(row: MobileFeedGroupMemberRow): Promise<void> {
    this.feedGroupMembers.set(`${row.group_id}\u0000${row.feed_url}`, { ...row })
  }

  async deleteFeedGroupMember(groupId: string, feedUrl: string): Promise<void> {
    this.feedGroupMembers.delete(`${groupId}\u0000${feedUrl}`)
  }

  async listFeedGroupMembers(groupId?: string): Promise<MobileFeedGroupMemberRow[]> {
    let items = Array.from(this.feedGroupMembers.values())
    if (groupId) {
      items = items.filter((m) => m.group_id === groupId)
    }
    return items.map((r) => ({ ...r }))
  }

  async getExternalCommentCache(cacheKey: string): Promise<MobileCommentCacheRow | null> {
    const row = this.commentCache.get(cacheKey)
    return row ? { ...row } : null
  }

  async upsertExternalCommentCache(row: MobileCommentCacheRow): Promise<void> {
    this.commentCache.set(row.cache_key, { ...row })
  }

  async listExternalCommentCache(): Promise<MobileCommentCacheRow[]> {
    return Array.from(this.commentCache.values())
      .sort((a, b) => b.fetched_at.localeCompare(a.fetched_at))
      .map((r) => ({ ...r }))
  }

  async deleteExternalCommentCacheByKeys(keys: string[]): Promise<void> {
    for (const k of keys) {
      this.commentCache.delete(k)
    }
  }

  async upsertSyncPassthroughEntity(row: MobileSyncPassthroughRow): Promise<void> {
    this.passthroughEntities.set(`${row.entity_kind}\u0000${row.entity_id}`, { ...row })
  }

  async deleteSyncPassthroughEntity(entityKind: LocalSyncEntityKind, entityId: string): Promise<void> {
    this.passthroughEntities.delete(`${entityKind}\u0000${entityId}`)
  }

  async listSyncPassthroughEntities(): Promise<MobileSyncPassthroughRow[]> {
    return Array.from(this.passthroughEntities.values()).map((r) => ({ ...r }))
  }

  async upsertLocalSyncRun(row: MobileLocalSyncRunRow): Promise<void> {
    this.syncRuns.set(row.id, { ...row })
  }

  async listLocalSyncRuns(limit = 30): Promise<MobileLocalSyncRunRow[]> {
    return Array.from(this.syncRuns.values())
      .sort((a, b) => b.started_at.localeCompare(a.started_at))
      .slice(0, Math.max(1, limit))
      .map((r) => ({ ...r }))
  }

  async getKv(key: string): Promise<string | null> {
    return this.kv.get(key)?.value ?? null
  }

  async setKv(key: string, value: string): Promise<void> {
    this.kv.set(key, { value, updated_at: new Date().toISOString() })
  }

  async getSettings(): Promise<MobileSettings> {
    return mergeMobileSettings(await this.getKv('mobile_settings'))
  }

  async saveSettings(patch: Partial<MobileSettings>, acceptedRevision?: SettingsSyncRevision): Promise<MobileSettings> {
    const current = await this.getSettings()
    const next = settingsForWrite(current, patch)
    for (const {key,value,updated_at} of settingsKvWrites(current,next,acceptedRevision)) this.kv.set(key,{value,updated_at})
    return next
  }

  async getOrCreateDeviceId(): Promise<string> {
    const existing = await this.getKv('device_id')
    if (existing) return existing
    const id = generateDeviceId()
    await this.setKv('device_id', id)
    return id
  }

  /* ---------------------------------------------------------------- */
  /* Stage A3 Schema v3                                               */
  /* ---------------------------------------------------------------- */

  async insertReportRevision(row: Omit<MobileReportRevisionRow, 'id'>): Promise<number> {
    this.reportRevisionSeq += 1
    const id = this.reportRevisionSeq
    this.reportRevisions.push({ ...row, id })
    return id
  }

  async listReportRevisions(topicId?: string): Promise<MobileReportRevisionRow[]> {
    const items = topicId ? this.reportRevisions.filter((r) => r.topic_id === topicId) : this.reportRevisions
    return items.slice().sort((a, b) => a.id - b.id).map((r) => ({ ...r }))
  }

  async upsertSourceRankHistory(row: Omit<MobileSourceRankHistoryRow, 'id'>): Promise<void> {
    this.sourceRankSeq += 1
    this.sourceRankHistory.push({ ...row, id: this.sourceRankSeq, _seq: this.sourceRankSeq })
  }

  async listSourceRankHistory(topicId?: string): Promise<MobileSourceRankHistoryRow[]> {
    const items = topicId ? this.sourceRankHistory.filter((r) => r.topic_id === topicId) : this.sourceRankHistory
    return items.slice().sort((a, b) => a.id - b.id).map(({ _seq, ...rest }) => rest)
  }

  async upsertTopicRumorState(row: MobileTopicRumorStateRow): Promise<void> {
    this.rumorStates.set(row.topic_id, { ...row })
  }

  async getTopicRumorState(topicId: string): Promise<MobileTopicRumorStateRow | null> {
    const row = this.rumorStates.get(topicId)
    return row ? { ...row } : null
  }

  async listTopicRumorStates(): Promise<MobileTopicRumorStateRow[]> {
    return Array.from(this.rumorStates.values()).map((r) => ({ ...r }))
  }

  async upsertTopicDossier(row: MobileDossierRow): Promise<void> {
    this.dossiers.set(row.id, { ...row })
  }

  async getTopicDossier(id: string): Promise<MobileDossierRow | null> {
    const row = this.dossiers.get(id)
    return row ? { ...row } : null
  }

  async listTopicDossiers(): Promise<MobileDossierRow[]> {
    return Array.from(this.dossiers.values())
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((r) => ({ ...r }))
  }

  async deleteTopicDossier(id: string): Promise<void> {
    this.dossiers.delete(id)
    for (const [iid, item] of Array.from(this.dossierItems.entries())) {
      if (item.dossier_id === id) this.dossierItems.delete(iid)
    }
  }

  async upsertDossierItem(row: MobileDossierItemRow): Promise<void> {
    this.dossierItems.set(row.id, { ...row })
  }

  async deleteDossierItem(id: string): Promise<void> {
    this.dossierItems.delete(id)
  }

  async listDossierItems(dossierId?: string): Promise<MobileDossierItemRow[]> {
    let items = Array.from(this.dossierItems.values())
    if (dossierId) items = items.filter((i) => i.dossier_id === dossierId)
    return items.sort((a, b) => a.sort_order - b.sort_order || a.added_at.localeCompare(b.added_at)).map((r) => ({ ...r }))
  }

  async upsertFeedSyncAccount(row: MobileFeedSyncAccountRow): Promise<void> {
    this.feedSyncAccounts.set(row.id, { ...row })
  }

  async listFeedSyncAccounts(): Promise<MobileFeedSyncAccountRow[]> {
    return Array.from(this.feedSyncAccounts.values())
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((r) => ({ ...r }))
  }

  async deleteFeedSyncAccount(id: string): Promise<void> {
    this.feedSyncAccounts.delete(id)
    for (const [k, m] of Array.from(this.feedSyncItemMap.entries())) {
      if (m.account_id === id) this.feedSyncItemMap.delete(k)
    }
    for (const [k, o] of Array.from(this.feedSyncOutbox.entries())) {
      if (o.account_id === id) this.feedSyncOutbox.delete(k)
    }
  }

  async upsertFeedSyncItemMap(row: MobileFeedSyncItemMapRow): Promise<void> {
    this.feedSyncItemMap.set(`${row.account_id}\u0000${row.remote_item_id}`, { ...row })
  }

  async getFeedSyncItemMap(accountId: string, remoteItemId: string): Promise<MobileFeedSyncItemMapRow | null> {
    const row = this.feedSyncItemMap.get(`${accountId}\u0000${remoteItemId}`)
    return row ? { ...row } : null
  }

  async listFeedSyncItemMaps(accountId?: string): Promise<MobileFeedSyncItemMapRow[]> {
    let items = Array.from(this.feedSyncItemMap.values())
    if (accountId) items = items.filter((m) => m.account_id === accountId)
    return items.map((r) => ({ ...r }))
  }

  async upsertFeedSyncOutbox(row: MobileFeedSyncOutboxRow): Promise<void> {
    this.feedSyncOutbox.set(row.id, { ...row })
  }

  async listFeedSyncOutbox(accountId?: string): Promise<MobileFeedSyncOutboxRow[]> {
    let items = Array.from(this.feedSyncOutbox.values())
    if (accountId) items = items.filter((o) => o.account_id === accountId)
    return items.sort((a, b) => a.created_at.localeCompare(b.created_at)).map((r) => ({ ...r }))
  }

  async deleteFeedSyncOutbox(ids: string[]): Promise<void> {
    for (const id of ids) this.feedSyncOutbox.delete(id)
  }

  async upsertWebWatchSource(row: MobileWebWatchSourceRow): Promise<void> {
    this.webWatchSources.set(row.id, { ...row })
  }

  async listWebWatchSources(): Promise<MobileWebWatchSourceRow[]> {
    return Array.from(this.webWatchSources.values())
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((r) => ({ ...r }))
  }

  async deleteWebWatchSource(id: string): Promise<void> {
    this.webWatchSources.delete(id)
  }

  async upsertSearchWatchFeed(row: MobileSearchWatchFeedRow): Promise<void> {
    this.searchWatchFeeds.set(row.id, { ...row })
  }

  async listSearchWatchFeeds(): Promise<MobileSearchWatchFeedRow[]> {
    return Array.from(this.searchWatchFeeds.values())
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((r) => ({ ...r }))
  }

  async deleteSearchWatchFeed(id: string): Promise<void> {
    this.searchWatchFeeds.delete(id)
  }

  async upsertCopilotSession(row: MobileCopilotSessionRow): Promise<void> {
    this.copilotSessions.set(row.id, { ...row })
  }

  async listCopilotSessions(): Promise<MobileCopilotSessionRow[]> {
    return Array.from(this.copilotSessions.values())
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((r) => ({ ...r }))
  }

  async deleteCopilotSession(id: string): Promise<void> {
    this.copilotSessions.delete(id)
    for (const [mid, msg] of Array.from(this.copilotMessages.entries())) {
      if (msg.session_id === id) this.copilotMessages.delete(mid)
    }
  }

  async upsertCopilotMessage(row: MobileCopilotMessageRow): Promise<void> {
    this.copilotMessages.set(row.id, { ...row })
  }

  async listCopilotMessages(sessionId: string): Promise<MobileCopilotMessageRow[]> {
    return Array.from(this.copilotMessages.values())
      .filter((m) => m.session_id === sessionId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((r) => ({ ...r }))
  }

  async abortRunningCopilotMessages(): Promise<number> {
    let count = 0
    for (const [id, msg] of Array.from(this.copilotMessages.entries())) {
      if (msg.status === 'running') {
        this.copilotMessages.set(id, { ...msg, status: 'aborted' })
        count += 1
      }
    }
    return count
  }

  async upsertWeeklyReview(row: MobileWeeklyReviewRow): Promise<void> {
    this.weeklyReviews.set(row.week_key, { ...row })
  }

  async getWeeklyReview(weekKey: string): Promise<MobileWeeklyReviewRow | null> {
    const row = this.weeklyReviews.get(weekKey)
    return row ? { ...row } : null
  }

  async listWeeklyReviews(): Promise<MobileWeeklyReviewRow[]> {
    return Array.from(this.weeklyReviews.values())
      .sort((a, b) => b.generated_at.localeCompare(a.generated_at))
      .map((r) => ({ ...r }))
  }

  /* ---------------------------------------------------------------- */
  /* Stage A4 Schema v4                                               */
  /* ---------------------------------------------------------------- */

  async upsertSmartChannel(row: MobileSmartChannelRow): Promise<void> {
    this.smartChannels.set(row.id, { ...row })
  }

  async getSmartChannel(id: string): Promise<MobileSmartChannelRow | null> {
    const row = this.smartChannels.get(id)
    return row ? { ...row } : null
  }

  async listSmartChannels(): Promise<MobileSmartChannelRow[]> {
    return Array.from(this.smartChannels.values())
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
      .map((r) => ({ ...r }))
  }

  async deleteSmartChannel(id: string): Promise<void> {
    this.smartChannels.delete(id)
  }

  async upsertLocalAutomationRule(row: MobileLocalAutomationRuleRow): Promise<void> {
    this.localAutomationRules.set(row.id, { ...row })
  }

  async getLocalAutomationRule(id: string): Promise<MobileLocalAutomationRuleRow | null> {
    const row = this.localAutomationRules.get(id)
    return row ? { ...row } : null
  }

  async listLocalAutomationRules(): Promise<MobileLocalAutomationRuleRow[]> {
    return Array.from(this.localAutomationRules.values())
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((r) => ({ ...r }))
  }

  async deleteLocalAutomationRule(id: string): Promise<void> {
    this.localAutomationRules.delete(id)
  }

  async insertRuleMatchLog(row: Omit<MobileRuleMatchLogRow, 'id'>): Promise<boolean> {
    const exists = this.ruleMatchLogs.some(
      (entry) => entry.rule_id === row.rule_id && entry.entity_key === row.entity_key,
    )
    if (exists) return false
    this.ruleMatchLogSeq += 1
    this.ruleMatchLogs.push({
      ...row,
      entity_id: row.entity_id ?? '',
      actions_json: row.actions_json ?? '[]',
      id: this.ruleMatchLogSeq,
    })
    return true
  }

  async listRuleMatchLogs(ruleId?: string): Promise<MobileRuleMatchLogRow[]> {
    let items = this.ruleMatchLogs
    if (ruleId) items = items.filter((entry) => entry.rule_id === ruleId)
    return items
      .slice()
      .sort((a, b) => b.matched_at.localeCompare(a.matched_at) || b.id - a.id)
      .map((r) => ({ ...r }))
  }

  async deleteRuleMatchLogsByRule(ruleId: string): Promise<void> {
    this.ruleMatchLogs = this.ruleMatchLogs.filter((entry) => entry.rule_id !== ruleId)
  }

  async deleteRuleMatchLogsBefore(cutoffIso: string): Promise<number> {
    const before = this.ruleMatchLogs.length
    this.ruleMatchLogs = this.ruleMatchLogs.filter((entry) => entry.matched_at >= cutoffIso)
    return before - this.ruleMatchLogs.length
  }

  async upsertAudioQueueItem(row: MobileAudioQueueRow): Promise<void> {
    this.audioQueue.set(row.id, { ...row })
  }

  async listAudioPlayQueue(): Promise<MobileAudioQueueRow[]> {
    return Array.from(this.audioQueue.values())
      .sort((a, b) => a.sort_order - b.sort_order || a.updated_at.localeCompare(b.updated_at))
      .map((r) => ({ ...r }))
  }

  async deleteAudioQueueItem(id: string): Promise<void> {
    this.audioQueue.delete(id)
  }

  async replaceAudioPlayQueue(rows: MobileAudioQueueRow[]): Promise<void> {
    this.audioQueue.clear()
    for (const row of rows) this.audioQueue.set(row.id, { ...row })
  }

  async clearAudioPlayQueue(): Promise<void> {
    this.audioQueue.clear()
  }

  async upsertOfflineImageCache(row: MobileOfflineImageCacheRow): Promise<void> {
    this.offlineImages.set(row.cache_key, { ...row })
  }

  async getOfflineImageCache(cacheKey: string): Promise<MobileOfflineImageCacheRow | null> {
    const row = this.offlineImages.get(cacheKey)
    return row ? { ...row } : null
  }

  async listOfflineImageCache(): Promise<MobileOfflineImageCacheRow[]> {
    return Array.from(this.offlineImages.values())
      .sort((a, b) => b.pinned - a.pinned || a.last_accessed_at.localeCompare(b.last_accessed_at))
      .map((r) => ({ ...r }))
  }

  async touchOfflineImageCache(cacheKey: string, lastAccessedAt: string): Promise<void> {
    const row = this.offlineImages.get(cacheKey)
    if (row) row.last_accessed_at = lastAccessedAt
  }

  async setOfflineImagePinned(cacheKey: string, pinned: boolean): Promise<void> {
    const row = this.offlineImages.get(cacheKey)
    if (row) row.pinned = pinned ? 1 : 0
  }

  async deleteOfflineImageCacheByKeys(keys: string[]): Promise<void> {
    for (const key of keys) this.offlineImages.delete(key)
  }

  async insertLanTransferRun(row: MobileLanTransferRunRow): Promise<void> {
    this.lanTransferRuns.set(row.id, { ...row })
  }

  async listLanTransferRuns(limit = 30): Promise<MobileLanTransferRunRow[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 30)))
    return Array.from(this.lanTransferRuns.values())
      .sort((a, b) => b.started_at.localeCompare(a.started_at))
      .slice(0, safeLimit)
      .map((r) => ({ ...r }))
  }

  async getStorageStats(): Promise<MobileStorageStats> {
    const tables: MobileStorageTableStat[] = [
      { name: 'sources', rows: this.sources.size },
      { name: 'topics', rows: this.topics.size },
      { name: 'article_cache', rows: this.articleCache.size },
      { name: 'bookmarks', rows: this.bookmarks.size },
      { name: 'article_highlights', rows: this.highlights.size },
      { name: 'translation_cache', rows: this.translationCache.size },
      { name: 'external_comment_cache', rows: this.commentCache.size },
      { name: 'report_revisions', rows: this.reportRevisions.length },
      { name: 'source_rank_history', rows: this.sourceRankHistory.length },
      { name: 'topic_dossiers', rows: this.dossiers.size },
      { name: 'dossier_items', rows: this.dossierItems.size },
      { name: 'feed_sync_accounts', rows: this.feedSyncAccounts.size },
      { name: 'web_watch_sources', rows: this.webWatchSources.size },
      { name: 'search_watch_feeds', rows: this.searchWatchFeeds.size },
      { name: 'copilot_messages', rows: this.copilotMessages.size },
      { name: 'weekly_reviews', rows: this.weeklyReviews.size },
      { name: 'smart_channels', rows: this.smartChannels.size },
      { name: 'local_automation_rules', rows: this.localAutomationRules.size },
      { name: 'rule_match_logs', rows: this.ruleMatchLogs.length },
      { name: 'audio_play_queue', rows: this.audioQueue.size },
      { name: 'offline_image_cache', rows: this.offlineImages.size },
      { name: 'lan_transfer_runs', rows: this.lanTransferRuns.size },
    ]
    const totalRows = tables.reduce((sum, t) => sum + t.rows, 0)
    return { driver: 'memory', generatedAt: new Date().toISOString(), tables, totalRows }
  }

  async cleanupStorageByCategory(category: MobileStorageCleanupCategory): Promise<MobileStorageCleanupReport> {
    let deleted = 0
    if (category === 'offline-articles') {
      for (const [hash, art] of Array.from(this.articleCache.entries())) {
        if (art.pinned_offline !== 1) {
          this.articleCache.delete(hash)
          deleted += 1
        }
      }
    } else if (category === 'comment-cache') {
      deleted = this.commentCache.size
      this.commentCache.clear()
    } else if (category === 'translation-cache') {
      deleted = this.translationCache.size
      this.translationCache.clear()
    } else if (category === 'sync-runs') {
      deleted = this.syncRuns.size
      this.syncRuns.clear()
    } else if (category === 'copilot-messages') {
      deleted = this.copilotMessages.size
      this.copilotMessages.clear()
    } else if (category === 'offline-images') {
      for (const [key, image] of Array.from(this.offlineImages.entries())) {
        if (image.pinned !== 1) {
          this.offlineImages.delete(key)
          deleted += 1
        }
      }
    } else if (category === 'rule-logs') {
      deleted = this.ruleMatchLogs.length
      this.ruleMatchLogs = []
    }
    return { category, deleted }
  }

  async runIntegrityCheck(): Promise<MobileIntegrityReport> {
    return {
      ok: true,
      driver: 'memory',
      honestStatus: 'unsupported',
      integrity: 'ok (in-memory)',
      generatedAt: new Date().toISOString(),
      vacuumed: false,
    }
  }

  async vacuum(): Promise<MobileIntegrityReport> {
    return {
      ok: true,
      driver: 'memory',
      honestStatus: 'unsupported',
      integrity: 'ok (in-memory)',
      generatedAt: new Date().toISOString(),
      vacuumed: false,
    }
  }
}
