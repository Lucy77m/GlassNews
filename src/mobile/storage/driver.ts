import type { LocalSyncEntityKind } from '@/contracts/r21'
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
} from './schema'

export interface MobileRepository {
  readonly driverName: 'capacitor-sqlite' | 'indexeddb' | 'memory'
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
  saveSettings(patch: Partial<MobileSettings>): Promise<MobileSettings>
  getOrCreateDeviceId(): Promise<string>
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
      webdavEnabled: Boolean(parsed.webdavEnabled),
      webdavUrl: typeof parsed.webdavUrl === 'string' ? parsed.webdavUrl : '',
      webdavUsername: typeof parsed.webdavUsername === 'string' ? parsed.webdavUsername : '',
      webdavRemotePath:
        typeof parsed.webdavRemotePath === 'string' && parsed.webdavRemotePath.trim()
          ? parsed.webdavRemotePath
          : DEFAULT_MOBILE_SETTINGS.webdavRemotePath,
      webdavAllowLanSelfHosted: Boolean(parsed.webdavAllowLanSelfHosted),
      webdavPassphraseProtected: Boolean(parsed.webdavPassphraseProtected),
    }
  } catch {
    return { ...DEFAULT_MOBILE_SETTINGS }
  }
}

export class InMemoryMobileRepository implements MobileRepository {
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

  async saveSettings(patch: Partial<MobileSettings>): Promise<MobileSettings> {
    const current = await this.getSettings()
    const next: MobileSettings = {
      ...current,
      ...patch,
    }
    await this.setKv('mobile_settings', JSON.stringify(next))
    return next
  }

  async getOrCreateDeviceId(): Promise<string> {
    const existing = await this.getKv('device_id')
    if (existing) return existing
    const id = generateDeviceId()
    await this.setKv('device_id', id)
    return id
  }
}
