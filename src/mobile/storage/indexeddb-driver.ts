import type { LocalSyncEntityKind } from '@/contracts/r21'
import { mergeMobileSettings, type MobileRepository } from './driver'
import {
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

const IDB_NAME = 'glassnews_mobile_v1'
const IDB_VERSION = 2

const STORE_CONFIGS: Array<{ name: string; keyPath: string | string[] }> = [
  { name: 'mobile_schema_meta', keyPath: 'key' },
  { name: 'sources', keyPath: 'id' },
  { name: 'topics', keyPath: 'id' },
  { name: 'topic_sources', keyPath: ['topic_id', 'source_id'] },
  { name: 'source_adapters_state', keyPath: 'adapter_id' },
  { name: 'feeds', keyPath: 'id' },
  { name: 'article_cache', keyPath: 'url_hash' },
  { name: 'read_items', keyPath: 'item_key' },
  { name: 'bookmarks', keyPath: 'item_key' },
  { name: 'topic_trackings', keyPath: 'topic_id' },
  { name: 'mobile_sync_tombstones', keyPath: ['entity_kind', 'entity_id'] },
  { name: 'translation_cache', keyPath: 'cache_key' },
  { name: 'mobile_kv', keyPath: 'key' },
  // Stage A2 Schema v2 object stores
  { name: 'article_highlights', keyPath: 'id' },
  { name: 'reading_progress', keyPath: 'url_hash' },
  { name: 'audio_playback_state', keyPath: 'audio_url' },
  { name: 'feed_groups', keyPath: 'id' },
  { name: 'feed_group_members', keyPath: ['group_id', 'feed_url'] },
  { name: 'external_comment_cache', keyPath: 'cache_key' },
  { name: 'sync_passthrough_entities', keyPath: ['entity_kind', 'entity_id'] },
  { name: 'local_sync_runs', keyPath: 'id' },
]

function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `mob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function openIdb(name: string, version: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version)
    req.onupgradeneeded = () => {
      const db = req.result
      for (const cfg of STORE_CONFIGS) {
        if (!db.objectStoreNames.contains(cfg.name)) {
          db.createObjectStore(cfg.name, { keyPath: cfg.keyPath })
        }
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'))
  })
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'))
  })
}

function idbTxComplete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
  })
}

export class IndexedDbMobileRepository implements MobileRepository {
  readonly driverName = 'indexeddb' as const
  private db: IDBDatabase | null = null
  private readonly dbName: string

  constructor(dbName: string = IDB_NAME) {
    this.dbName = dbName
  }

  private requireDb(): IDBDatabase {
    if (!this.db) {
      throw new Error('IndexedDbMobileRepository not initialized. Call init() first.')
    }
    return this.db
  }

  async init(): Promise<void> {
    if (this.db) return
    this.db = await openIdb(this.dbName, IDB_VERSION)
    // Idempotently migrate legacy 'read_item' tombstones to 'read_state'
    const allTombstones = await this.getAll<MobileTombstoneRow>('mobile_sync_tombstones')
    const legacy = allTombstones.filter((t) => t.entity_kind === 'read_item')
    if (legacy.length > 0) {
      const existingById = new Map<string, MobileTombstoneRow>()
      for (const t of allTombstones) {
        if (t.entity_kind === 'read_state') existingById.set(t.entity_id, t)
      }
      const nextRows: MobileTombstoneRow[] = []
      const deleteKeys: IDBValidKey[] = []
      for (const row of legacy) {
        deleteKeys.push(['read_item', row.entity_id])
        const existing = existingById.get(row.entity_id)
        if (!existing || row.deleted_at > existing.deleted_at) {
          nextRows.push({ ...row, entity_kind: 'read_state' })
        }
      }
      if (nextRows.length > 0) await this.putMany('mobile_sync_tombstones', nextRows)
      await this.deleteKeys('mobile_sync_tombstones', deleteKeys)
    }
    await this.putOne('mobile_schema_meta', { key: 'schema_version', value: String(MOBILE_SCHEMA_VERSION) })
  }

  private async getAll<T>(storeName: string): Promise<T[]> {
    const db = this.requireDb()
    const tx = db.transaction(storeName, 'readonly')
    const store = tx.objectStore(storeName)
    return (await idbRequest(store.getAll())) as T[]
  }

  private async getOne<T>(storeName: string, key: IDBValidKey): Promise<T | null> {
    const db = this.requireDb()
    const tx = db.transaction(storeName, 'readonly')
    const store = tx.objectStore(storeName)
    const result = await idbRequest(store.get(key))
    return (result as T | undefined) ?? null
  }

  private async putOne<T>(storeName: string, value: T): Promise<void> {
    const db = this.requireDb()
    const tx = db.transaction(storeName, 'readwrite')
    tx.objectStore(storeName).put(value)
    await idbTxComplete(tx)
  }

  private async putMany<T>(storeName: string, values: T[]): Promise<void> {
    if (values.length === 0) return
    const db = this.requireDb()
    const tx = db.transaction(storeName, 'readwrite')
    const store = tx.objectStore(storeName)
    for (const v of values) {
      store.put(v)
    }
    await idbTxComplete(tx)
  }

  private async deleteKeys(storeName: string, keys: IDBValidKey[]): Promise<void> {
    if (keys.length === 0) return
    const db = this.requireDb()
    const tx = db.transaction(storeName, 'readwrite')
    const store = tx.objectStore(storeName)
    for (const k of keys) {
      store.delete(k)
    }
    await idbTxComplete(tx)
  }

  async getSchemaVersion(): Promise<number> {
    const row = await this.getOne<{ key: string; value: string }>('mobile_schema_meta', 'schema_version')
    const parsed = Number(row?.value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
  }

  async upsertSources(rows: MobileSourceRow[]): Promise<void> {
    await this.putMany(
      'sources',
      rows.map((row) => ({
        ...row,
        external_item_id: row.external_item_id ?? null,
        comment_rss_url: row.comment_rss_url ?? null,
        audio_url: row.audio_url ?? null,
        audio_mime: row.audio_mime ?? null,
        audio_duration_sec: row.audio_duration_sec ?? null,
      })),
    )
  }

  async listSources(filter?: { platform?: string; limit?: number }): Promise<MobileSourceRow[]> {
    let items = await this.getAll<MobileSourceRow>('sources')
    if (filter?.platform) {
      items = items.filter((s) => s.platform === filter.platform)
    }
    items.sort((a, b) => b.captured_at.localeCompare(a.captured_at))
    if (filter?.limit && filter.limit > 0) {
      items = items.slice(0, filter.limit)
    }
    return items
  }

  async deleteSourcesByIds(ids: string[]): Promise<void> {
    if (ids.length === 0) return
    const idSet = new Set(ids)
    await this.deleteKeys('sources', ids)
    const links = await this.getAll<MobileTopicSourceRow>('topic_sources')
    const orphanLinks = links
      .filter((l) => idSet.has(l.source_id))
      .map((l) => [l.topic_id, l.source_id] as IDBValidKey)
    await this.deleteKeys('topic_sources', orphanLinks)
  }

  async replaceTopicsAndLinks(topics: MobileTopicRow[], links: MobileTopicSourceRow[]): Promise<void> {
    const db = this.requireDb()
    const tx = db.transaction(['topics', 'topic_sources'], 'readwrite')
    const topicStore = tx.objectStore('topics')
    const linkStore = tx.objectStore('topic_sources')
    topicStore.clear()
    linkStore.clear()
    for (const t of topics) topicStore.put(t)
    for (const l of links) linkStore.put(l)
    await idbTxComplete(tx)
  }

  async listTopics(): Promise<MobileTopicRow[]> {
    const items = await this.getAll<MobileTopicRow>('topics')
    return items.sort((a, b) => b.heat_index - a.heat_index)
  }

  async listTopicSources(topicId?: string): Promise<MobileTopicSourceRow[]> {
    const items = await this.getAll<MobileTopicSourceRow>('topic_sources')
    return topicId ? items.filter((l) => l.topic_id === topicId) : items
  }

  async deleteTopicsByIds(ids: string[]): Promise<void> {
    if (ids.length === 0) return
    const idSet = new Set(ids)
    await this.deleteKeys('topics', ids)
    const links = await this.getAll<MobileTopicSourceRow>('topic_sources')
    const orphanLinks = links
      .filter((l) => idSet.has(l.topic_id))
      .map((l) => [l.topic_id, l.source_id] as IDBValidKey)
    await this.deleteKeys('topic_sources', orphanLinks)
  }

  async upsertAdapterState(row: MobileAdapterStateRow): Promise<void> {
    await this.putOne('source_adapters_state', row)
  }

  async listAdapterStates(): Promise<MobileAdapterStateRow[]> {
    return this.getAll<MobileAdapterStateRow>('source_adapters_state')
  }

  async upsertFeed(row: MobileFeedRow): Promise<void> {
    await this.putOne('feeds', row)
  }

  async listFeeds(): Promise<MobileFeedRow[]> {
    const items = await this.getAll<MobileFeedRow>('feeds')
    return items.sort((a, b) => b.created_at.localeCompare(a.created_at))
  }

  async deleteFeed(id: string): Promise<void> {
    await this.deleteKeys('feeds', [id])
  }

  async upsertArticleCache(row: MobileArticleCacheRow): Promise<void> {
    await this.putOne('article_cache', row)
  }

  async getArticleCache(urlHash: string): Promise<MobileArticleCacheRow | null> {
    return this.getOne<MobileArticleCacheRow>('article_cache', urlHash)
  }

  async listArticleCache(): Promise<MobileArticleCacheRow[]> {
    const items = await this.getAll<MobileArticleCacheRow>('article_cache')
    return items.sort((a, b) => b.fetched_at.localeCompare(a.fetched_at))
  }

  async setArticlePinnedOffline(urlHash: string, pinned: boolean): Promise<void> {
    const existing = await this.getArticleCache(urlHash)
    if (!existing) return
    await this.putOne('article_cache', { ...existing, pinned_offline: pinned ? 1 : 0 })
  }

  async deleteArticleCacheByHashes(urlHashes: string[]): Promise<void> {
    await this.deleteKeys('article_cache', urlHashes)
  }

  async markRead(itemKey: string, readAt = new Date().toISOString()): Promise<void> {
    await this.putOne('read_items', { item_key: itemKey, read_at: readAt })
  }

  async markReadBatch(items: MobileReadItemRow[]): Promise<void> {
    await this.putMany(
      'read_items',
      items.filter((i) => Boolean(i.item_key)),
    )
  }

  async unmarkRead(itemKey: string): Promise<void> {
    await this.deleteKeys('read_items', [itemKey])
  }

  async listReadItems(): Promise<MobileReadItemRow[]> {
    const items = await this.getAll<MobileReadItemRow>('read_items')
    return items.sort((a, b) => b.read_at.localeCompare(a.read_at))
  }

  async upsertBookmark(row: MobileBookmarkRow): Promise<void> {
    await this.putOne('bookmarks', row)
  }

  async deleteBookmark(itemKey: string): Promise<void> {
    await this.deleteKeys('bookmarks', [itemKey])
  }

  async listBookmarks(): Promise<MobileBookmarkRow[]> {
    const items = await this.getAll<MobileBookmarkRow>('bookmarks')
    return items.sort((a, b) => b.created_at.localeCompare(a.created_at))
  }

  async upsertTopicTracking(row: MobileTopicTrackingRow): Promise<void> {
    await this.putOne('topic_trackings', row)
  }

  async deleteTopicTracking(topicId: string): Promise<void> {
    await this.deleteKeys('topic_trackings', [topicId])
  }

  async listTopicTrackings(): Promise<MobileTopicTrackingRow[]> {
    const items = await this.getAll<MobileTopicTrackingRow>('topic_trackings')
    return items.sort((a, b) => b.pinned - a.pinned || b.updated_at.localeCompare(a.updated_at))
  }

  async recordTombstone(row: MobileTombstoneRow): Promise<void> {
    const kind = normalizeMobileTombstoneKind(row.entity_kind)
    await this.putOne('mobile_sync_tombstones', { ...row, entity_kind: kind })
  }

  async clearTombstone(entityKind: MobileTombstoneKind, entityId: string): Promise<void> {
    const kind = normalizeMobileTombstoneKind(entityKind)
    const keys: IDBValidKey[] = [[kind, entityId]]
    if (kind === 'read_state') keys.push(['read_item', entityId])
    await this.deleteKeys('mobile_sync_tombstones', keys)
  }

  async listTombstones(): Promise<MobileTombstoneRow[]> {
    const items = await this.getAll<MobileTombstoneRow>('mobile_sync_tombstones')
    return items.sort((a, b) => b.deleted_at.localeCompare(a.deleted_at))
  }

  async getTranslationCache(cacheKey: string): Promise<MobileTranslationCacheRow | null> {
    return this.getOne<MobileTranslationCacheRow>('translation_cache', cacheKey)
  }

  async upsertTranslationCache(row: MobileTranslationCacheRow): Promise<void> {
    await this.putOne('translation_cache', row)
  }

  async listTranslationCache(): Promise<MobileTranslationCacheRow[]> {
    const items = await this.getAll<MobileTranslationCacheRow>('translation_cache')
    return items.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  }

  async deleteTranslationCacheByKeys(keys: string[]): Promise<void> {
    await this.deleteKeys('translation_cache', keys)
  }

  /* ---------------------------------------------------------------- */
  /* Stage A2 Schema v2 Object Stores                                  */
  /* ---------------------------------------------------------------- */

  async upsertHighlight(row: MobileHighlightRow): Promise<void> {
    await this.putOne('article_highlights', row)
  }

  async deleteHighlight(id: string): Promise<void> {
    await this.deleteKeys('article_highlights', [id])
  }

  async listHighlights(normalizedUrl?: string): Promise<MobileHighlightRow[]> {
    let items = await this.getAll<MobileHighlightRow>('article_highlights')
    if (normalizedUrl) {
      items = items.filter((h) => h.normalized_url === normalizedUrl)
    }
    return items.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  }

  async upsertReadingProgress(row: MobileReadingProgressRow): Promise<void> {
    await this.putOne('reading_progress', row)
  }

  async getReadingProgress(urlHash: string): Promise<MobileReadingProgressRow | null> {
    return this.getOne<MobileReadingProgressRow>('reading_progress', urlHash)
  }

  async listReadingProgress(): Promise<MobileReadingProgressRow[]> {
    const items = await this.getAll<MobileReadingProgressRow>('reading_progress')
    return items.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  }

  async upsertAudioState(row: MobileAudioStateRow): Promise<void> {
    await this.putOne('audio_playback_state', row)
  }

  async getAudioState(audioUrl: string): Promise<MobileAudioStateRow | null> {
    return this.getOne<MobileAudioStateRow>('audio_playback_state', audioUrl)
  }

  async listAudioStates(): Promise<MobileAudioStateRow[]> {
    const items = await this.getAll<MobileAudioStateRow>('audio_playback_state')
    return items.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  }

  async deleteAudioState(audioUrl: string): Promise<void> {
    await this.deleteKeys('audio_playback_state', [audioUrl])
  }

  async upsertFeedGroup(row: MobileFeedGroupRow): Promise<void> {
    await this.putOne('feed_groups', row)
  }

  async deleteFeedGroup(id: string): Promise<void> {
    await this.deleteKeys('feed_groups', [id])
    const members = await this.getAll<MobileFeedGroupMemberRow>('feed_group_members')
    const orphanKeys = members
      .filter((m) => m.group_id === id)
      .map((m) => [m.group_id, m.feed_url] as IDBValidKey)
    await this.deleteKeys('feed_group_members', orphanKeys)
  }

  async listFeedGroups(): Promise<MobileFeedGroupRow[]> {
    const items = await this.getAll<MobileFeedGroupRow>('feed_groups')
    return items.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
  }

  async upsertFeedGroupMember(row: MobileFeedGroupMemberRow): Promise<void> {
    await this.putOne('feed_group_members', row)
  }

  async deleteFeedGroupMember(groupId: string, feedUrl: string): Promise<void> {
    await this.deleteKeys('feed_group_members', [[groupId, feedUrl]])
  }

  async listFeedGroupMembers(groupId?: string): Promise<MobileFeedGroupMemberRow[]> {
    let items = await this.getAll<MobileFeedGroupMemberRow>('feed_group_members')
    if (groupId) {
      items = items.filter((m) => m.group_id === groupId)
    }
    return items
  }

  async getExternalCommentCache(cacheKey: string): Promise<MobileCommentCacheRow | null> {
    return this.getOne<MobileCommentCacheRow>('external_comment_cache', cacheKey)
  }

  async upsertExternalCommentCache(row: MobileCommentCacheRow): Promise<void> {
    await this.putOne('external_comment_cache', row)
  }

  async listExternalCommentCache(): Promise<MobileCommentCacheRow[]> {
    const items = await this.getAll<MobileCommentCacheRow>('external_comment_cache')
    return items.sort((a, b) => b.fetched_at.localeCompare(a.fetched_at))
  }

  async deleteExternalCommentCacheByKeys(keys: string[]): Promise<void> {
    await this.deleteKeys('external_comment_cache', keys)
  }

  async upsertSyncPassthroughEntity(row: MobileSyncPassthroughRow): Promise<void> {
    await this.putOne('sync_passthrough_entities', row)
  }

  async deleteSyncPassthroughEntity(entityKind: LocalSyncEntityKind, entityId: string): Promise<void> {
    await this.deleteKeys('sync_passthrough_entities', [[entityKind, entityId]])
  }

  async listSyncPassthroughEntities(): Promise<MobileSyncPassthroughRow[]> {
    return this.getAll<MobileSyncPassthroughRow>('sync_passthrough_entities')
  }

  async upsertLocalSyncRun(row: MobileLocalSyncRunRow): Promise<void> {
    await this.putOne('local_sync_runs', row)
  }

  async listLocalSyncRuns(limit = 30): Promise<MobileLocalSyncRunRow[]> {
    const items = await this.getAll<MobileLocalSyncRunRow>('local_sync_runs')
    return items
      .sort((a, b) => b.started_at.localeCompare(a.started_at))
      .slice(0, Math.max(1, limit))
  }

  async getKv(key: string): Promise<string | null> {
    const row = await this.getOne<{ key: string; value: string }>('mobile_kv', key)
    return row?.value ?? null
  }

  async setKv(key: string, value: string): Promise<void> {
    await this.putOne('mobile_kv', { key, value, updated_at: new Date().toISOString() })
  }

  async getSettings(): Promise<MobileSettings> {
    return mergeMobileSettings(await this.getKv('mobile_settings'))
  }

  async saveSettings(patch: Partial<MobileSettings>): Promise<MobileSettings> {
    const current = await this.getSettings()
    const next: MobileSettings = { ...current, ...patch }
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
