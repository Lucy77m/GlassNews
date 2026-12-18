import {
  CapacitorSQLite,
  SQLiteConnection,
  type SQLiteDBConnection,
  type capSQLiteSet,
} from '@capacitor-community/sqlite'
import type { LocalSyncEntityKind } from '@/contracts/r21'
import { mergeMobileSettings, type MobileRepository } from './driver'
import {
  MOBILE_SCHEMA_V1_STATEMENTS,
  MOBILE_SCHEMA_V2_STATEMENTS,
  MOBILE_SCHEMA_VERSION,
  MOBILE_SOURCE_V2_COLUMNS,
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
  private initialized = false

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
    if (this.initialized && this.db) return
    if (!this.db) {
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
    }

    await this.db.execute('PRAGMA journal_mode = WAL;')
    await this.db.execute('PRAGMA foreign_keys = ON;')

    for (const stmt of MOBILE_SCHEMA_V1_STATEMENTS) {
      await this.db.execute(stmt)
    }

    // Idempotent schema v1 -> v2: add 5 incremental columns to `sources`
    const colInfo = await this.db.query('PRAGMA table_info(sources)')
    const existingCols = new Set(
      (colInfo.values ?? []).map((row) => String((row as { name?: unknown }).name ?? '')),
    )
    for (const col of MOBILE_SOURCE_V2_COLUMNS) {
      if (!existingCols.has(col.name)) {
        await this.db.execute(col.ddl)
      }
    }

    for (const stmt of MOBILE_SCHEMA_V2_STATEMENTS) {
      await this.db.execute(stmt)
    }

    // Migrate legacy A1 'read_item' tombstones to canonical R21 'read_state'
    const legacyRes = await this.db.query(
      `SELECT entity_id, deleted_at, device_id FROM mobile_sync_tombstones WHERE entity_kind = 'read_item'`,
    )
    const legacyRows = (legacyRes.values ?? []) as Array<{
      entity_id: string
      deleted_at: string
      device_id: string
    }>
    if (legacyRows.length > 0) {
      const migrateStatements: capSQLiteSet[] = []
      for (const row of legacyRows) {
        migrateStatements.push({
          statement: `INSERT INTO mobile_sync_tombstones (entity_kind, entity_id, deleted_at, device_id)
            VALUES ('read_state', ?, ?, ?)
            ON CONFLICT(entity_kind, entity_id) DO UPDATE SET
              deleted_at = CASE WHEN excluded.deleted_at > mobile_sync_tombstones.deleted_at THEN excluded.deleted_at ELSE mobile_sync_tombstones.deleted_at END,
              device_id = excluded.device_id`,
          values: [row.entity_id, row.deleted_at, row.device_id],
        })
      }
      migrateStatements.push({
        statement: `DELETE FROM mobile_sync_tombstones WHERE entity_kind = 'read_item'`,
        values: [],
      })
      await this.db.executeSet(migrateStatements, true)
    }

    await this.db.run(
      `INSERT OR REPLACE INTO mobile_schema_meta (key, value) VALUES (?, ?)`,
      ['schema_version', String(MOBILE_SCHEMA_VERSION)],
    )
    this.initialized = true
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
      is_ai_related, ai_tags_json, culture_tags_json, source_label, content_hash, raw_payload,
      external_item_id, comment_rss_url, audio_url, audio_mime, audio_duration_sec
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    const statements: capSQLiteSet[] = rows.map((r) => ({
      statement: sql,
      values: [
        r.id, r.url, r.normalized_url, r.platform, r.region, r.detected_lang, r.title, r.excerpt,
        r.author_handle, r.published_at, r.source_updated_at, r.captured_at, r.time_basis,
        r.category, r.source_rank, r.heat_raw, r.network_tier, r.engagement_score,
        r.is_ai_related, r.ai_tags_json, r.culture_tags_json, r.source_label, r.content_hash, r.raw_payload,
        r.external_item_id ?? null,
        r.comment_rss_url ?? null,
        r.audio_url ?? null,
        r.audio_mime ?? null,
        r.audio_duration_sec ?? null,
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

  async markReadBatch(items: MobileReadItemRow[]): Promise<void> {
    if (items.length === 0) return
    const db = this.requireDb()
    const statements: capSQLiteSet[] = items
      .filter((i) => Boolean(i.item_key))
      .map((i) => ({
        statement: `INSERT OR REPLACE INTO read_items (item_key, read_at) VALUES (?, ?)`,
        values: [i.item_key, i.read_at],
      }))
    if (statements.length > 0) {
      await db.executeSet(statements, true)
    }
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
    const kind = normalizeMobileTombstoneKind(row.entity_kind)
    await db.run(
      `INSERT OR REPLACE INTO mobile_sync_tombstones (
        entity_kind, entity_id, deleted_at, device_id
      ) VALUES (?, ?, ?, ?)`,
      [kind, row.entity_id, row.deleted_at, row.device_id],
    )
  }

  async clearTombstone(entityKind: MobileTombstoneKind, entityId: string): Promise<void> {
    const db = this.requireDb()
    const kind = normalizeMobileTombstoneKind(entityKind)
    if (kind === 'read_state') {
      await db.run(
        `DELETE FROM mobile_sync_tombstones WHERE entity_kind IN ('read_state', 'read_item') AND entity_id = ?`,
        [entityId],
      )
      return
    }
    await db.run(
      `DELETE FROM mobile_sync_tombstones WHERE entity_kind = ? AND entity_id = ?`,
      [kind, entityId],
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

  /* ---------------------------------------------------------------- */
  /* Stage A2 Schema v2 Tables                                         */
  /* ---------------------------------------------------------------- */

  async upsertHighlight(row: MobileHighlightRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO article_highlights (
        id, article_url, normalized_url, article_title, platform, source_label,
        block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
        color, note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id, row.article_url, row.normalized_url, row.article_title, row.platform, row.source_label,
        row.block_index, row.start_offset, row.end_offset, row.quote_text, row.prefix_text, row.suffix_text,
        row.color, row.note, row.created_at, row.updated_at,
      ],
    )
  }

  async deleteHighlight(id: string): Promise<void> {
    const db = this.requireDb()
    await db.run(`DELETE FROM article_highlights WHERE id = ?`, [id])
  }

  async listHighlights(normalizedUrl?: string): Promise<MobileHighlightRow[]> {
    const db = this.requireDb()
    const res = normalizedUrl
      ? await db.query(
          `SELECT * FROM article_highlights WHERE normalized_url = ? ORDER BY updated_at DESC`,
          [normalizedUrl],
        )
      : await db.query(`SELECT * FROM article_highlights ORDER BY updated_at DESC`)
    return (res.values ?? []) as MobileHighlightRow[]
  }

  async upsertReadingProgress(row: MobileReadingProgressRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO reading_progress (
        url_hash, normalized_url, scroll_ratio, block_index, updated_at
      ) VALUES (?, ?, ?, ?, ?)`,
      [row.url_hash, row.normalized_url, row.scroll_ratio, row.block_index, row.updated_at],
    )
  }

  async getReadingProgress(urlHash: string): Promise<MobileReadingProgressRow | null> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM reading_progress WHERE url_hash = ?`, [urlHash])
    return (res.values?.[0] as MobileReadingProgressRow | undefined) ?? null
  }

  async listReadingProgress(): Promise<MobileReadingProgressRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM reading_progress ORDER BY updated_at DESC`)
    return (res.values ?? []) as MobileReadingProgressRow[]
  }

  async upsertAudioState(row: MobileAudioStateRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO audio_playback_state (
        audio_url, kind, title, position_sec, duration_sec, rate, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [row.audio_url, row.kind, row.title, row.position_sec, row.duration_sec, row.rate, row.updated_at],
    )
  }

  async getAudioState(audioUrl: string): Promise<MobileAudioStateRow | null> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM audio_playback_state WHERE audio_url = ?`, [audioUrl])
    return (res.values?.[0] as MobileAudioStateRow | undefined) ?? null
  }

  async listAudioStates(): Promise<MobileAudioStateRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM audio_playback_state ORDER BY updated_at DESC`)
    return (res.values ?? []) as MobileAudioStateRow[]
  }

  async deleteAudioState(audioUrl: string): Promise<void> {
    const db = this.requireDb()
    await db.run(`DELETE FROM audio_playback_state WHERE audio_url = ?`, [audioUrl])
  }

  async upsertFeedGroup(row: MobileFeedGroupRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO feed_groups (
        id, name, parent_id, sort_order, source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.name, row.parent_id, row.sort_order, row.source, row.created_at, row.updated_at],
    )
  }

  async deleteFeedGroup(id: string): Promise<void> {
    const db = this.requireDb()
    await db.executeSet(
      [
        { statement: `DELETE FROM feed_group_members WHERE group_id = ?`, values: [id] },
        { statement: `DELETE FROM feed_groups WHERE id = ?`, values: [id] },
      ],
      true,
    )
  }

  async listFeedGroups(): Promise<MobileFeedGroupRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM feed_groups ORDER BY sort_order ASC, name ASC`)
    return (res.values ?? []) as MobileFeedGroupRow[]
  }

  async upsertFeedGroupMember(row: MobileFeedGroupMemberRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO feed_group_members (
        group_id, feed_url, feed_title, created_at
      ) VALUES (?, ?, ?, ?)`,
      [row.group_id, row.feed_url, row.feed_title, row.created_at],
    )
  }

  async deleteFeedGroupMember(groupId: string, feedUrl: string): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `DELETE FROM feed_group_members WHERE group_id = ? AND feed_url = ?`,
      [groupId, feedUrl],
    )
  }

  async listFeedGroupMembers(groupId?: string): Promise<MobileFeedGroupMemberRow[]> {
    const db = this.requireDb()
    const res = groupId
      ? await db.query(`SELECT * FROM feed_group_members WHERE group_id = ?`, [groupId])
      : await db.query(`SELECT * FROM feed_group_members`)
    return (res.values ?? []) as MobileFeedGroupMemberRow[]
  }

  async getExternalCommentCache(cacheKey: string): Promise<MobileCommentCacheRow | null> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM external_comment_cache WHERE cache_key = ?`, [cacheKey])
    return (res.values?.[0] as MobileCommentCacheRow | undefined) ?? null
  }

  async upsertExternalCommentCache(row: MobileCommentCacheRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO external_comment_cache (
        cache_key, scope_kind, target_id, payload_json, comment_count, fetched_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        row.cache_key, row.scope_kind, row.target_id, row.payload_json,
        row.comment_count, row.fetched_at, row.expires_at,
      ],
    )
  }

  async listExternalCommentCache(): Promise<MobileCommentCacheRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM external_comment_cache ORDER BY fetched_at DESC`)
    return (res.values ?? []) as MobileCommentCacheRow[]
  }

  async deleteExternalCommentCacheByKeys(keys: string[]): Promise<void> {
    await this.deleteInChunks('external_comment_cache', 'cache_key', keys)
  }

  async upsertSyncPassthroughEntity(row: MobileSyncPassthroughRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO sync_passthrough_entities (
        entity_kind, entity_id, updated_at, device_id, payload_json
      ) VALUES (?, ?, ?, ?, ?)`,
      [row.entity_kind, row.entity_id, row.updated_at, row.device_id, row.payload_json],
    )
  }

  async deleteSyncPassthroughEntity(entityKind: LocalSyncEntityKind, entityId: string): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `DELETE FROM sync_passthrough_entities WHERE entity_kind = ? AND entity_id = ?`,
      [entityKind, entityId],
    )
  }

  async listSyncPassthroughEntities(): Promise<MobileSyncPassthroughRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM sync_passthrough_entities`)
    return (res.values ?? []) as MobileSyncPassthroughRow[]
  }

  async upsertLocalSyncRun(row: MobileLocalSyncRunRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO local_sync_runs (
        id, mode, status, started_at, completed_at, stats_json, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.mode, row.status, row.started_at, row.completed_at, row.stats_json, row.error_message],
    )
  }

  async listLocalSyncRuns(limit = 30): Promise<MobileLocalSyncRunRow[]> {
    const db = this.requireDb()
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)))
    const res = await db.query(
      `SELECT * FROM local_sync_runs ORDER BY started_at DESC LIMIT ?`,
      [safeLimit],
    )
    return (res.values ?? []) as MobileLocalSyncRunRow[]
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
