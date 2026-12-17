import {
  CapacitorSQLite,
  SQLiteConnection,
  type SQLiteDBConnection,
  type capSQLiteSet,
} from '@capacitor-community/sqlite'
import { mergeMobileSettings, type MobileRepository } from './driver'
import {
  MOBILE_SCHEMA_V1_STATEMENTS,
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

const DB_NAME = 'glassnews_mobile'
export const SQLITE_IN_CHUNK_SIZE = 200

function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `mob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export class CapacitorSqliteMobileRepository implements MobileRepository {
  readonly driverName = 'capacitor-sqlite' as const
  private sqlite = new SQLiteConnection(CapacitorSQLite)
  private db: SQLiteDBConnection | null = null

  constructor(injectedDb?: SQLiteDBConnection) {
    if (injectedDb) {
      this.db = injectedDb
    }
  }

  private requireDb(): SQLiteDBConnection {
    if (!this.db) {
      throw new Error('CapacitorSqliteMobileRepository not initialized. Call init() first.')
    }
    return this.db
  }

  private async deleteInChunks(table: string, column: string, keys: string[]): Promise<void> {
    if (keys.length === 0) return
    const db = this.requireDb()
    const statements: capSQLiteSet[] = []
    for (let i = 0; i < keys.length; i += SQLITE_IN_CHUNK_SIZE) {
      const chunk = keys.slice(i, i + SQLITE_IN_CHUNK_SIZE)
      const placeholders = chunk.map(() => '?').join(', ')
      statements.push({
        statement: `DELETE FROM ${table} WHERE ${column} IN (${placeholders})`,
        values: chunk,
      })
    }
    await db.executeSet(statements, true)
  }

  async init(): Promise<void> {
    if (this.db) return
    const isConsistent = (await this.sqlite.checkConnectionsConsistency()).result
    const isConn = (await this.sqlite.isConnection(DB_NAME, false)).result
    if (isConsistent && isConn) {
      this.db = await this.sqlite.retrieveConnection(DB_NAME, false)
    } else {
      this.db = await this.sqlite.createConnection(
        DB_NAME,
        false,
        'no-encryption',
        MOBILE_SCHEMA_VERSION,
        false,
      )
    }
    await this.db.open()
    await this.db.execute('PRAGMA journal_mode = WAL;')
    await this.db.execute('PRAGMA foreign_keys = ON;')
    for (const stmt of MOBILE_SCHEMA_V1_STATEMENTS) {
      await this.db.execute(stmt)
    }
    await this.db.run(
      `INSERT OR REPLACE INTO mobile_schema_meta (key, value) VALUES (?, ?)`,
      ['schema_version', String(MOBILE_SCHEMA_VERSION)],
    )
  }

  async getSchemaVersion(): Promise<number> {
    const db = this.requireDb()
    const res = await db.query(`SELECT value FROM mobile_schema_meta WHERE key = 'schema_version'`)
    const val = res.values?.[0]?.value
    const parsed = Number(val)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
  }

  async upsertSources(rows: MobileSourceRow[]): Promise<void> {
    if (rows.length === 0) return
    const db = this.requireDb()
    const sql = `INSERT OR REPLACE INTO sources (
      id, url, normalized_url, platform, region, detected_lang, title, excerpt,
      author_handle, published_at, source_updated_at, captured_at, time_basis,
      category, source_rank, heat_raw, network_tier, engagement_score,
      is_ai_related, ai_tags_json, culture_tags_json, source_label, content_hash, raw_payload
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    const statements: capSQLiteSet[] = rows.map((r) => ({
      statement: sql,
      values: [
        r.id, r.url, r.normalized_url, r.platform, r.region, r.detected_lang, r.title, r.excerpt,
        r.author_handle, r.published_at, r.source_updated_at, r.captured_at, r.time_basis,
        r.category, r.source_rank, r.heat_raw, r.network_tier, r.engagement_score,
        r.is_ai_related, r.ai_tags_json, r.culture_tags_json, r.source_label, r.content_hash, r.raw_payload,
      ],
    }))
    await db.executeSet(statements, true)
  }

  async listSources(filter?: { platform?: string; limit?: number }): Promise<MobileSourceRow[]> {
    const db = this.requireDb()
    const clauses: string[] = []
    const params: unknown[] = []
    if (filter?.platform) {
      clauses.push('platform = ?')
      params.push(filter.platform)
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const limitSql = filter?.limit && filter.limit > 0 ? ` LIMIT ${Math.floor(filter.limit)}` : ''
    const res = await db.query(
      `SELECT * FROM sources ${where} ORDER BY captured_at DESC${limitSql}`,
      params,
    )
    return (res.values ?? []) as MobileSourceRow[]
  }

  async deleteSourcesByIds(ids: string[]): Promise<void> {
    await this.deleteInChunks('sources', 'id', ids)
  }

  async replaceTopicsAndLinks(topics: MobileTopicRow[], links: MobileTopicSourceRow[]): Promise<void> {
    const db = this.requireDb()
    const topicSql = `INSERT OR REPLACE INTO topics (
      id, headline, neutral_summary, category, tags_json, heat_index,
      temperature_gap_score, temperature_gap_label, is_ai_related,
      ai_tags_json, culture_tags_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    const linkSql = `INSERT OR IGNORE INTO topic_sources (topic_id, source_id) VALUES (?, ?)`
    const statements: capSQLiteSet[] = [
      { statement: 'DELETE FROM topic_sources', values: [] },
      { statement: 'DELETE FROM topics', values: [] },
      ...topics.map((t) => ({
        statement: topicSql,
        values: [
          t.id, t.headline, t.neutral_summary, t.category, t.tags_json, t.heat_index,
          t.temperature_gap_score, t.temperature_gap_label, t.is_ai_related,
          t.ai_tags_json, t.culture_tags_json, t.updated_at,
        ],
      })),
      ...links.map((l) => ({
        statement: linkSql,
        values: [l.topic_id, l.source_id],
      })),
    ]
    await db.executeSet(statements, true)
  }

  async listTopics(): Promise<MobileTopicRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM topics ORDER BY heat_index DESC`)
    return (res.values ?? []) as MobileTopicRow[]
  }

  async listTopicSources(topicId?: string): Promise<MobileTopicSourceRow[]> {
    const db = this.requireDb()
    const res = topicId
      ? await db.query(`SELECT * FROM topic_sources WHERE topic_id = ?`, [topicId])
      : await db.query(`SELECT * FROM topic_sources`)
    return (res.values ?? []) as MobileTopicSourceRow[]
  }

  async deleteTopicsByIds(ids: string[]): Promise<void> {
    await this.deleteInChunks('topics', 'id', ids)
  }

  async upsertAdapterState(row: MobileAdapterStateRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO source_adapters_state (
        adapter_id, enabled, network_tier, last_synced_at, last_success_at,
        last_error, consecutive_failures, item_count, error_kind
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.adapter_id, row.enabled, row.network_tier, row.last_synced_at, row.last_success_at,
        row.last_error, row.consecutive_failures, row.item_count, row.error_kind,
      ],
    )
  }

  async listAdapterStates(): Promise<MobileAdapterStateRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM source_adapters_state`)
    return (res.values ?? []) as MobileAdapterStateRow[]
  }

  async upsertFeed(row: MobileFeedRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO feeds (
        id, url, title, category, enabled, last_synced_at, last_error, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.url, row.title, row.category, row.enabled, row.last_synced_at, row.last_error, row.created_at],
    )
  }

  async listFeeds(): Promise<MobileFeedRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM feeds ORDER BY created_at DESC`)
    return (res.values ?? []) as MobileFeedRow[]
  }

  async deleteFeed(id: string): Promise<void> {
    const db = this.requireDb()
    await db.run(`DELETE FROM feeds WHERE id = ?`, [id])
  }

  async upsertArticleCache(row: MobileArticleCacheRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO article_cache (
        url_hash, url, normalized_url, title, byline, site_name, published_at,
        blocks_json, plain_text, excerpt, content_source, status, error_message,
        fetched_at, pinned_offline
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.url_hash, row.url, row.normalized_url, row.title, row.byline, row.site_name,
        row.published_at, row.blocks_json, row.plain_text, row.excerpt, row.content_source,
        row.status, row.error_message, row.fetched_at, row.pinned_offline,
      ],
    )
  }

  async getArticleCache(urlHash: string): Promise<MobileArticleCacheRow | null> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM article_cache WHERE url_hash = ?`, [urlHash])
    return (res.values?.[0] as MobileArticleCacheRow | undefined) ?? null
  }

  async listArticleCache(): Promise<MobileArticleCacheRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM article_cache ORDER BY fetched_at DESC`)
    return (res.values ?? []) as MobileArticleCacheRow[]
  }

  async setArticlePinnedOffline(urlHash: string, pinned: boolean): Promise<void> {
    const db = this.requireDb()
    await db.run(`UPDATE article_cache SET pinned_offline = ? WHERE url_hash = ?`, [pinned ? 1 : 0, urlHash])
  }

  async deleteArticleCacheByHashes(urlHashes: string[]): Promise<void> {
    await this.deleteInChunks('article_cache', 'url_hash', urlHashes)
  }

  async markRead(itemKey: string, readAt = new Date().toISOString()): Promise<void> {
    const db = this.requireDb()
    await db.run(`INSERT OR REPLACE INTO read_items (item_key, read_at) VALUES (?, ?)`, [itemKey, readAt])
  }

  async unmarkRead(itemKey: string): Promise<void> {
    const db = this.requireDb()
    await db.run(`DELETE FROM read_items WHERE item_key = ?`, [itemKey])
  }

  async listReadItems(): Promise<MobileReadItemRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM read_items ORDER BY read_at DESC`)
    return (res.values ?? []) as MobileReadItemRow[]
  }

  async upsertBookmark(row: MobileBookmarkRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO bookmarks (
        item_key, url, normalized_url, title, platform, topic_id, excerpt, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.item_key, row.url, row.normalized_url, row.title, row.platform,
        row.topic_id, row.excerpt, row.created_at, row.updated_at,
      ],
    )
  }

  async deleteBookmark(itemKey: string): Promise<void> {
    const db = this.requireDb()
    await db.run(`DELETE FROM bookmarks WHERE item_key = ?`, [itemKey])
  }

  async listBookmarks(): Promise<MobileBookmarkRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM bookmarks ORDER BY created_at DESC`)
    return (res.values ?? []) as MobileBookmarkRow[]
  }

  async upsertTopicTracking(row: MobileTopicTrackingRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO topic_trackings (
        topic_id, headline, status, pinned, updated_at
      ) VALUES (?, ?, ?, ?, ?)`,
      [row.topic_id, row.headline, row.status, row.pinned, row.updated_at],
    )
  }

  async deleteTopicTracking(topicId: string): Promise<void> {
    const db = this.requireDb()
    await db.run(`DELETE FROM topic_trackings WHERE topic_id = ?`, [topicId])
  }

  async listTopicTrackings(): Promise<MobileTopicTrackingRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM topic_trackings ORDER BY pinned DESC, updated_at DESC`)
    return (res.values ?? []) as MobileTopicTrackingRow[]
  }

  async recordTombstone(row: MobileTombstoneRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO mobile_sync_tombstones (
        entity_kind, entity_id, deleted_at, device_id
      ) VALUES (?, ?, ?, ?)`,
      [row.entity_kind, row.entity_id, row.deleted_at, row.device_id],
    )
  }

  async clearTombstone(entityKind: MobileTombstoneKind, entityId: string): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `DELETE FROM mobile_sync_tombstones WHERE entity_kind = ? AND entity_id = ?`,
      [entityKind, entityId],
    )
  }

  async listTombstones(): Promise<MobileTombstoneRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM mobile_sync_tombstones ORDER BY deleted_at DESC`)
    return (res.values ?? []) as MobileTombstoneRow[]
  }

  async getTranslationCache(cacheKey: string): Promise<MobileTranslationCacheRow | null> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM translation_cache WHERE cache_key = ?`, [cacheKey])
    return (res.values?.[0] as MobileTranslationCacheRow | undefined) ?? null
  }

  async upsertTranslationCache(row: MobileTranslationCacheRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO translation_cache (
        cache_key, target_lang, engine, translated_text, updated_at
      ) VALUES (?, ?, ?, ?, ?)`,
      [row.cache_key, row.target_lang, row.engine, row.translated_text, row.updated_at],
    )
  }

  async listTranslationCache(): Promise<MobileTranslationCacheRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM translation_cache ORDER BY updated_at DESC`)
    return (res.values ?? []) as MobileTranslationCacheRow[]
  }

  async deleteTranslationCacheByKeys(keys: string[]): Promise<void> {
    await this.deleteInChunks('translation_cache', 'cache_key', keys)
  }

  async getKv(key: string): Promise<string | null> {
    const db = this.requireDb()
    const res = await db.query(`SELECT value FROM mobile_kv WHERE key = ?`, [key])
    const val = res.values?.[0]?.value
    return typeof val === 'string' ? val : null
  }

  async setKv(key: string, value: string): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO mobile_kv (key, value, updated_at) VALUES (?, ?, ?)`,
      [key, value, new Date().toISOString()],
    )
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
