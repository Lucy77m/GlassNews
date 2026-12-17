import {
  DEFAULT_MOBILE_SETTINGS,
  MOBILE_SCHEMA_VERSION,
  type MobileAdapterStateRow,
  type MobileArticleCacheRow,
  type MobileBookmarkRow,
  type MobileFeedRow,
  type MobileReadItemRow,
  type MobileSettings,
  type MobileSourceRow,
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

export function mergeMobileSettings(raw: string | null): MobileSettings {
  if (!raw) return { ...DEFAULT_MOBILE_SETTINGS }
  try {
    const parsed = JSON.parse(raw) as Partial<MobileSettings>
    return {
      ...DEFAULT_MOBILE_SETTINGS,
      ...parsed,
      enabledSourcePacks: Array.isArray(parsed.enabledSourcePacks)
        ? parsed.enabledSourcePacks.filter((v): v is string => typeof v === 'string')
        : [],
      disabledAdapters: Array.isArray(parsed.disabledAdapters)
        ? parsed.disabledAdapters.filter((v): v is string => typeof v === 'string')
        : [],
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
  private kv = new Map<string, { value: string; updated_at: string }>()

  async init(): Promise<void> {
    this.schemaVersion = MOBILE_SCHEMA_VERSION
  }

  async getSchemaVersion(): Promise<number> {
    return this.schemaVersion
  }

  async upsertSources(rows: MobileSourceRow[]): Promise<void> {
    for (const row of rows) {
      this.sources.set(row.id, { ...row })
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
    this.tombstones.set(`${row.entity_kind}:${row.entity_id}`, { ...row })
  }

  async clearTombstone(entityKind: MobileTombstoneKind, entityId: string): Promise<void> {
    this.tombstones.delete(`${entityKind}:${entityId}`)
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
