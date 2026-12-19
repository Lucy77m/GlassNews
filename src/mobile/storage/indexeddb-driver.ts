import { settingsKvWrites, type SettingsSyncRevision } from './settings-sync-revision'
import type { LocalSyncEntityKind } from '@/contracts/r21'
import type { MobileAtomicWriter } from './atomic-writes'
import {
  legacyMobileSettingsNeedsOnboarding,
  markLegacyOnboardingCompleted,
  mergeMobileSettings,
  settingsForWrite,
  type MobileRepository,
} from './driver'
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
  type MobileStorageCleanupCategory,
  type MobileStorageCleanupReport,
  type MobileIntegrityReport,
} from './schema'

const IDB_NAME = 'glassnews_mobile_v1'
const IDB_VERSION = 4

const STORE_CONFIGS: Array<{ name: string; keyPath: string | string[]; autoIncrement?: boolean }> = [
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
  // Stage A3 Schema v3 object stores
  { name: 'report_revisions', keyPath: 'id', autoIncrement: true },
  { name: 'source_rank_history', keyPath: 'id', autoIncrement: true },
  { name: 'topic_rumor_state', keyPath: 'topic_id' },
  { name: 'topic_dossiers', keyPath: 'id' },
  { name: 'dossier_items', keyPath: 'id' },
  { name: 'feed_sync_accounts', keyPath: 'id' },
  { name: 'feed_sync_item_map', keyPath: ['account_id', 'remote_item_id'] },
  { name: 'feed_sync_outbox', keyPath: 'id' },
  { name: 'web_watch_sources', keyPath: 'id' },
  { name: 'search_watch_feeds', keyPath: 'id' },
  { name: 'copilot_sessions', keyPath: 'id' },
  { name: 'copilot_messages', keyPath: 'id' },
  { name: 'weekly_reviews', keyPath: 'id' },
  // Stage A4 Schema v4 object stores
  { name: 'smart_channels', keyPath: 'id' },
  { name: 'local_automation_rules', keyPath: 'id' },
  { name: 'rule_match_logs', keyPath: 'id', autoIncrement: true },
  { name: 'audio_play_queue', keyPath: 'id' },
  { name: 'offline_image_cache', keyPath: 'cache_key' },
  { name: 'lan_transfer_runs', keyPath: 'id' },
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
          db.createObjectStore(cfg.name, cfg.autoIncrement ? { keyPath: cfg.keyPath, autoIncrement: true } : { keyPath: cfg.keyPath })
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
  async withAtomicWrite<T>(plan: (tx: MobileAtomicWriter) => Promise<T>): Promise<T> {
    const actions: Array<{ store: string; write: (s: IDBObjectStore) => unknown }> = []
    const staged = Object.create(this) as IndexedDbMobileRepository
    staged.putOne = async (store, value) => { actions.push({ store, write: s => s.put(value) }) }
    staged.putMany = async (store, values) => { for (const v of values) actions.push({ store, write: s => s.put(v) }) }
    staged.deleteKeys = async (store, keys) => { for (const k of keys) actions.push({ store, write: s => s.delete(k) }) }
    const result = await plan(staged)
    if (!actions.length) return result
    const tx = this.requireDb().transaction([...new Set(actions.map(a => a.store))], 'readwrite')
    const completed = idbTxComplete(tx)
    try {
      // Enqueue synchronously so IndexedDB cannot auto-commit between stores.
      for (const a of actions) a.write(tx.objectStore(a.store))
    } catch (e) { try { tx.abort() } catch { /* already aborted */ }; await completed.catch(() => {}); throw e }
    await completed
    return result
  }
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
    // Self-heal residual 'running' copilot messages after an unclean shutdown
    const copilotRows = await this.getAll<MobileCopilotMessageRow>('copilot_messages')
    const runningRows = copilotRows.filter((m) => m.status === 'running')
    if (runningRows.length > 0) {
      await this.putMany('copilot_messages', runningRows.map((m) => ({ ...m, status: 'aborted' as const })))
    }
    // Existing pre-v4 libraries skip onboarding after schema v4 upgrade.
    const rawSettings = await this.getKv('mobile_settings')
    let hasLegacyData = false
    for (const storeName of [
      'sources',
      'topics',
      'bookmarks',
      'feeds',
      'article_cache',
      'article_highlights',
      'read_items',
    ]) {
      if ((await this.getAll(storeName)).length > 0) {
        hasLegacyData = true
        break
      }
    }
    if ((rawSettings !== null || hasLegacyData) && legacyMobileSettingsNeedsOnboarding(rawSettings)) {
      await this.setKv('mobile_settings', markLegacyOnboardingCompleted(rawSettings))
    }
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

  async saveSettings(patch: Partial<MobileSettings>, acceptedRevision?: SettingsSyncRevision): Promise<MobileSettings> {
    const current = await this.getSettings()
    const next = settingsForWrite(current, patch)
    await this.putMany('mobile_kv',settingsKvWrites(current,next,acceptedRevision))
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

  private async addAuto(storeName: string, value: Record<string, unknown>): Promise<number> {
    const db = this.requireDb()
    const tx = db.transaction(storeName, 'readwrite')
    const req = tx.objectStore(storeName).add(value)
    const key = await idbRequest(req)
    await idbTxComplete(tx)
    return Number(key)
  }

  async insertReportRevision(row: Omit<MobileReportRevisionRow, 'id'>): Promise<number> {
    return this.addAuto('report_revisions', { ...row })
  }

  async listReportRevisions(topicId?: string): Promise<MobileReportRevisionRow[]> {
    let items = await this.getAll<MobileReportRevisionRow>('report_revisions')
    if (topicId) items = items.filter((r) => r.topic_id === topicId)
    return items.sort((a, b) => a.id - b.id)
  }

  async upsertSourceRankHistory(row: Omit<MobileSourceRankHistoryRow, 'id'>): Promise<void> {
    await this.addAuto('source_rank_history', { ...row })
  }

  async listSourceRankHistory(topicId?: string): Promise<MobileSourceRankHistoryRow[]> {
    let items = await this.getAll<MobileSourceRankHistoryRow>('source_rank_history')
    if (topicId) items = items.filter((r) => r.topic_id === topicId)
    return items.sort((a, b) => a.id - b.id)
  }

  async upsertTopicRumorState(row: MobileTopicRumorStateRow): Promise<void> {
    await this.putOne('topic_rumor_state', row)
  }

  async getTopicRumorState(topicId: string): Promise<MobileTopicRumorStateRow | null> {
    return this.getOne<MobileTopicRumorStateRow>('topic_rumor_state', topicId)
  }

  async listTopicRumorStates(): Promise<MobileTopicRumorStateRow[]> {
    return this.getAll<MobileTopicRumorStateRow>('topic_rumor_state')
  }

  async upsertTopicDossier(row: MobileDossierRow): Promise<void> {
    await this.putOne('topic_dossiers', row)
  }

  async getTopicDossier(id: string): Promise<MobileDossierRow | null> {
    return this.getOne<MobileDossierRow>('topic_dossiers', id)
  }

  async listTopicDossiers(): Promise<MobileDossierRow[]> {
    const items = await this.getAll<MobileDossierRow>('topic_dossiers')
    return items.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  }

  async deleteTopicDossier(id: string): Promise<void> {
    await this.deleteKeys('topic_dossiers', [id])
    const items = await this.getAll<MobileDossierItemRow>('dossier_items')
    await this.deleteKeys('dossier_items', items.filter((i) => i.dossier_id === id).map((i) => i.id))
  }

  async upsertDossierItem(row: MobileDossierItemRow): Promise<void> {
    await this.putOne('dossier_items', row)
  }

  async deleteDossierItem(id: string): Promise<void> {
    await this.deleteKeys('dossier_items', [id])
  }

  async listDossierItems(dossierId?: string): Promise<MobileDossierItemRow[]> {
    let items = await this.getAll<MobileDossierItemRow>('dossier_items')
    if (dossierId) items = items.filter((i) => i.dossier_id === dossierId)
    return items.sort((a, b) => a.sort_order - b.sort_order || a.added_at.localeCompare(b.added_at))
  }

  async upsertFeedSyncAccount(row: MobileFeedSyncAccountRow): Promise<void> {
    await this.putOne('feed_sync_accounts', row)
  }

  async listFeedSyncAccounts(): Promise<MobileFeedSyncAccountRow[]> {
    const items = await this.getAll<MobileFeedSyncAccountRow>('feed_sync_accounts')
    return items.sort((a, b) => a.created_at.localeCompare(b.created_at))
  }

  async deleteFeedSyncAccount(id: string): Promise<void> {
    await this.deleteKeys('feed_sync_accounts', [id])
    const maps = await this.getAll<MobileFeedSyncItemMapRow>('feed_sync_item_map')
    await this.deleteKeys('feed_sync_item_map', maps.filter((m) => m.account_id === id).map((m) => [m.account_id, m.remote_item_id] as IDBValidKey))
    const outbox = await this.getAll<MobileFeedSyncOutboxRow>('feed_sync_outbox')
    await this.deleteKeys('feed_sync_outbox', outbox.filter((o) => o.account_id === id).map((o) => o.id))
  }

  async upsertFeedSyncItemMap(row: MobileFeedSyncItemMapRow): Promise<void> {
    await this.putOne('feed_sync_item_map', row)
  }

  async getFeedSyncItemMap(accountId: string, remoteItemId: string): Promise<MobileFeedSyncItemMapRow | null> {
    return this.getOne<MobileFeedSyncItemMapRow>('feed_sync_item_map', [accountId, remoteItemId])
  }

  async listFeedSyncItemMaps(accountId?: string): Promise<MobileFeedSyncItemMapRow[]> {
    let items = await this.getAll<MobileFeedSyncItemMapRow>('feed_sync_item_map')
    if (accountId) items = items.filter((m) => m.account_id === accountId)
    return items
  }

  async upsertFeedSyncOutbox(row: MobileFeedSyncOutboxRow): Promise<void> {
    await this.putOne('feed_sync_outbox', row)
  }

  async listFeedSyncOutbox(accountId?: string): Promise<MobileFeedSyncOutboxRow[]> {
    let items = await this.getAll<MobileFeedSyncOutboxRow>('feed_sync_outbox')
    if (accountId) items = items.filter((o) => o.account_id === accountId)
    return items.sort((a, b) => a.created_at.localeCompare(b.created_at))
  }

  async deleteFeedSyncOutbox(ids: string[]): Promise<void> {
    await this.deleteKeys('feed_sync_outbox', ids)
  }

  async upsertWebWatchSource(row: MobileWebWatchSourceRow): Promise<void> {
    await this.putOne('web_watch_sources', row)
  }

  async listWebWatchSources(): Promise<MobileWebWatchSourceRow[]> {
    const items = await this.getAll<MobileWebWatchSourceRow>('web_watch_sources')
    return items.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  }

  async deleteWebWatchSource(id: string): Promise<void> {
    await this.deleteKeys('web_watch_sources', [id])
  }

  async upsertSearchWatchFeed(row: MobileSearchWatchFeedRow): Promise<void> {
    await this.putOne('search_watch_feeds', row)
  }

  async listSearchWatchFeeds(): Promise<MobileSearchWatchFeedRow[]> {
    const items = await this.getAll<MobileSearchWatchFeedRow>('search_watch_feeds')
    return items.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  }

  async deleteSearchWatchFeed(id: string): Promise<void> {
    await this.deleteKeys('search_watch_feeds', [id])
  }

  async upsertCopilotSession(row: MobileCopilotSessionRow): Promise<void> {
    await this.putOne('copilot_sessions', row)
  }

  async listCopilotSessions(): Promise<MobileCopilotSessionRow[]> {
    const items = await this.getAll<MobileCopilotSessionRow>('copilot_sessions')
    return items.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  }

  async deleteCopilotSession(id: string): Promise<void> {
    await this.deleteKeys('copilot_sessions', [id])
    const msgs = await this.getAll<MobileCopilotMessageRow>('copilot_messages')
    await this.deleteKeys('copilot_messages', msgs.filter((m) => m.session_id === id).map((m) => m.id))
  }

  async upsertCopilotMessage(row: MobileCopilotMessageRow): Promise<void> {
    await this.putOne('copilot_messages', row)
  }

  async listCopilotMessages(sessionId: string): Promise<MobileCopilotMessageRow[]> {
    const items = await this.getAll<MobileCopilotMessageRow>('copilot_messages')
    return items.filter((m) => m.session_id === sessionId).sort((a, b) => a.created_at.localeCompare(b.created_at))
  }

  async abortRunningCopilotMessages(): Promise<number> {
    const items = await this.getAll<MobileCopilotMessageRow>('copilot_messages')
    const running = items.filter((m) => m.status === 'running')
    if (running.length > 0) {
      await this.putMany('copilot_messages', running.map((m) => ({ ...m, status: 'aborted' as const })))
    }
    return running.length
  }

  async upsertWeeklyReview(row: MobileWeeklyReviewRow): Promise<void> {
    await this.putOne('weekly_reviews', row)
  }

  async getWeeklyReview(weekKey: string): Promise<MobileWeeklyReviewRow | null> {
    const items = await this.getAll<MobileWeeklyReviewRow>('weekly_reviews')
    const match = items.filter((r) => r.week_key === weekKey).sort((a, b) => b.generated_at.localeCompare(a.generated_at))
    return match[0] ?? null
  }

  async listWeeklyReviews(): Promise<MobileWeeklyReviewRow[]> {
    const items = await this.getAll<MobileWeeklyReviewRow>('weekly_reviews')
    return items.sort((a, b) => b.generated_at.localeCompare(a.generated_at))
  }

  /* ---------------------------------------------------------------- */
  /* Stage A4 Schema v4                                               */
  /* ---------------------------------------------------------------- */

  async upsertSmartChannel(row: MobileSmartChannelRow): Promise<void> {
    await this.putOne('smart_channels', row)
  }

  async getSmartChannel(id: string): Promise<MobileSmartChannelRow | null> {
    return this.getOne<MobileSmartChannelRow>('smart_channels', id)
  }

  async listSmartChannels(): Promise<MobileSmartChannelRow[]> {
    const items = await this.getAll<MobileSmartChannelRow>('smart_channels')
    return items.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
  }

  async deleteSmartChannel(id: string): Promise<void> {
    await this.deleteKeys('smart_channels', [id])
  }

  async upsertLocalAutomationRule(row: MobileLocalAutomationRuleRow): Promise<void> {
    await this.putOne('local_automation_rules', row)
  }

  async getLocalAutomationRule(id: string): Promise<MobileLocalAutomationRuleRow | null> {
    return this.getOne<MobileLocalAutomationRuleRow>('local_automation_rules', id)
  }

  async listLocalAutomationRules(): Promise<MobileLocalAutomationRuleRow[]> {
    const items = await this.getAll<MobileLocalAutomationRuleRow>('local_automation_rules')
    return items.sort((a, b) => a.created_at.localeCompare(b.created_at))
  }

  async deleteLocalAutomationRule(id: string): Promise<void> {
    await this.deleteKeys('local_automation_rules', [id])
  }

  async insertRuleMatchLog(row: Omit<MobileRuleMatchLogRow, 'id'>): Promise<boolean> {
    const existing = await this.getAll<MobileRuleMatchLogRow>('rule_match_logs')
    if (existing.some((entry) => entry.rule_id === row.rule_id && entry.entity_key === row.entity_key)) {
      return false
    }
    await this.addAuto('rule_match_logs', {
      ...row,
      entity_id: row.entity_id ?? '',
      actions_json: row.actions_json ?? '[]',
    })
    return true
  }

  async listRuleMatchLogs(ruleId?: string): Promise<MobileRuleMatchLogRow[]> {
    let items = await this.getAll<MobileRuleMatchLogRow>('rule_match_logs')
    if (ruleId) items = items.filter((entry) => entry.rule_id === ruleId)
    return items.sort((a, b) => b.matched_at.localeCompare(a.matched_at) || b.id - a.id)
  }

  async deleteRuleMatchLogsByRule(ruleId: string): Promise<void> {
    const items = await this.getAll<MobileRuleMatchLogRow>('rule_match_logs')
    const ids = items.filter((entry) => entry.rule_id === ruleId).map((entry) => entry.id)
    await this.deleteKeys('rule_match_logs', ids)
  }

  async deleteRuleMatchLogsBefore(cutoffIso: string): Promise<number> {
    const items = await this.getAll<MobileRuleMatchLogRow>('rule_match_logs')
    const ids = items.filter((entry) => entry.matched_at < cutoffIso).map((entry) => entry.id)
    await this.deleteKeys('rule_match_logs', ids)
    return ids.length
  }

  async upsertAudioQueueItem(row: MobileAudioQueueRow): Promise<void> {
    await this.putOne('audio_play_queue', row)
  }

  async listAudioPlayQueue(): Promise<MobileAudioQueueRow[]> {
    const items = await this.getAll<MobileAudioQueueRow>('audio_play_queue')
    return items.sort((a, b) => a.sort_order - b.sort_order || a.updated_at.localeCompare(b.updated_at))
  }

  async deleteAudioQueueItem(id: string): Promise<void> {
    await this.deleteKeys('audio_play_queue', [id])
  }

  async replaceAudioPlayQueue(rows: MobileAudioQueueRow[]): Promise<void> {
    const db = this.requireDb()
    const tx = db.transaction('audio_play_queue', 'readwrite')
    const store = tx.objectStore('audio_play_queue')
    store.clear()
    for (const row of rows) store.put(row)
    await idbTxComplete(tx)
  }

  async clearAudioPlayQueue(): Promise<void> {
    await this.clearStore('audio_play_queue')
  }

  async upsertOfflineImageCache(row: MobileOfflineImageCacheRow): Promise<void> {
    await this.putOne('offline_image_cache', row)
  }

  async getOfflineImageCache(cacheKey: string): Promise<MobileOfflineImageCacheRow | null> {
    return this.getOne<MobileOfflineImageCacheRow>('offline_image_cache', cacheKey)
  }

  async listOfflineImageCache(): Promise<MobileOfflineImageCacheRow[]> {
    const items = await this.getAll<MobileOfflineImageCacheRow>('offline_image_cache')
    return items.sort((a, b) => b.pinned - a.pinned || a.last_accessed_at.localeCompare(b.last_accessed_at))
  }

  async touchOfflineImageCache(cacheKey: string, lastAccessedAt: string): Promise<void> {
    const existing = await this.getOfflineImageCache(cacheKey)
    if (!existing) return
    await this.putOne('offline_image_cache', { ...existing, last_accessed_at: lastAccessedAt })
  }

  async setOfflineImagePinned(cacheKey: string, pinned: boolean): Promise<void> {
    const existing = await this.getOfflineImageCache(cacheKey)
    if (!existing) return
    await this.putOne('offline_image_cache', { ...existing, pinned: pinned ? 1 : 0 })
  }

  async deleteOfflineImageCacheByKeys(keys: string[]): Promise<void> {
    await this.deleteKeys('offline_image_cache', keys)
  }

  async insertLanTransferRun(row: MobileLanTransferRunRow): Promise<void> {
    await this.putOne('lan_transfer_runs', row)
  }

  async listLanTransferRuns(limit = 30): Promise<MobileLanTransferRunRow[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 30)))
    const items = await this.getAll<MobileLanTransferRunRow>('lan_transfer_runs')
    return items.sort((a, b) => b.started_at.localeCompare(a.started_at)).slice(0, safeLimit)
  }

  async getStorageStats(): Promise<MobileStorageStats> {
    const tableNames = ['sources', 'topics', 'article_cache', 'bookmarks', 'article_highlights', 'translation_cache', 'external_comment_cache', 'report_revisions', 'source_rank_history', 'topic_dossiers', 'dossier_items', 'feed_sync_accounts', 'web_watch_sources', 'search_watch_feeds', 'copilot_messages', 'weekly_reviews', 'smart_channels', 'local_automation_rules', 'rule_match_logs', 'audio_play_queue', 'offline_image_cache', 'lan_transfer_runs']
    const db = this.requireDb()
    const tx = db.transaction(tableNames, 'readonly')
    const tables = await Promise.all(tableNames.map(async (name) => ({
      name,
      rows: await idbRequest(tx.objectStore(name).count()),
    })))
    const totalRows = tables.reduce((sum, t) => sum + t.rows, 0)
    return { driver: 'indexeddb', generatedAt: new Date().toISOString(), tables, totalRows }
  }

  async cleanupStorageByCategory(category: MobileStorageCleanupCategory): Promise<MobileStorageCleanupReport> {
    let deleted = 0
    if (category === 'offline-articles') {
      const arts = await this.getAll<MobileArticleCacheRow>('article_cache')
      const removable = arts.filter((a) => a.pinned_offline !== 1).map((a) => a.url_hash)
      await this.deleteKeys('article_cache', removable)
      deleted = removable.length
    } else if (category === 'comment-cache') {
      const items = await this.getAll('external_comment_cache')
      await this.clearStore('external_comment_cache')
      deleted = items.length
    } else if (category === 'translation-cache') {
      const items = await this.getAll('translation_cache')
      await this.clearStore('translation_cache')
      deleted = items.length
    } else if (category === 'sync-runs') {
      const items = await this.getAll('local_sync_runs')
      await this.clearStore('local_sync_runs')
      deleted = items.length
    } else if (category === 'copilot-messages') {
      const items = await this.getAll('copilot_messages')
      await this.clearStore('copilot_messages')
      deleted = items.length
    } else if (category === 'offline-images') {
      const images = await this.getAll<MobileOfflineImageCacheRow>('offline_image_cache')
      const removable = images.filter((image) => image.pinned !== 1).map((image) => image.cache_key)
      await this.deleteKeys('offline_image_cache', removable)
      deleted = removable.length
    } else if (category === 'rule-logs') {
      const items = await this.getAll<MobileRuleMatchLogRow>('rule_match_logs')
      await this.clearStore('rule_match_logs')
      deleted = items.length
    }
    return { category, deleted }
  }

  private async clearStore(storeName: string): Promise<void> {
    const db = this.requireDb()
    const tx = db.transaction(storeName, 'readwrite')
    tx.objectStore(storeName).clear()
    await idbTxComplete(tx)
  }

  async runIntegrityCheck(): Promise<MobileIntegrityReport> {
    return {
      ok: true,
      driver: 'indexeddb',
      honestStatus: 'unsupported',
      integrity: 'ok (indexeddb, integrity_check unsupported)',
      generatedAt: new Date().toISOString(),
      vacuumed: false,
    }
  }

  async vacuum(): Promise<MobileIntegrityReport> {
    return {
      ok: true,
      driver: 'indexeddb',
      honestStatus: 'unsupported',
      integrity: 'ok (indexeddb, vacuum unsupported)',
      generatedAt: new Date().toISOString(),
      vacuumed: false,
    }
  }
}
