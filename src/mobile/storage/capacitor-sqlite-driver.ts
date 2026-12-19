import { settingsKvWrites, type SettingsSyncRevision } from './settings-sync-revision'
import {
  CapacitorSQLite,
  SQLiteConnection,
  type SQLiteDBConnection,
  type capSQLiteSet,
} from '@capacitor-community/sqlite'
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
  MOBILE_SCHEMA_V1_STATEMENTS,
  MOBILE_SCHEMA_V2_STATEMENTS,
  MOBILE_SCHEMA_V3_STATEMENTS,
  MOBILE_SCHEMA_V4_STATEMENTS,
  MOBILE_SCHEMA_VERSION,
  MOBILE_SCHEMA_ALL_TABLES,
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

const DB_NAME = 'glassnews_mobile'
export const SQLITE_IN_CHUNK_SIZE = 200

function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `mob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export class CapacitorSqliteMobileRepository implements MobileRepository {
  async withAtomicWrite<T>(plan: (tx: MobileAtomicWriter) => Promise<T>): Promise<T> {
    const db = this.requireDb()
    const pending: capSQLiteSet[] = []
    // Reuse the ordinary row mappers without issuing independent bridge writes.
    const staged = Object.create(this) as CapacitorSqliteMobileRepository
    staged.db = new Proxy(db, { get(target, prop) {
      if (prop === 'query') return target.query.bind(target)
      if (prop === 'run') return async (statement: string, values?: unknown[]) => { pending.push({ statement, values }) }
      if (prop === 'executeSet') return async (set: capSQLiteSet[]) => { for (const s of set) pending.push(s) }
      throw Error('Unsupported operation in atomic mobile write')
    } })
    const result = await plan(staged)
    if (pending.length) await db.executeSet(pending, true)
    return result
  }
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

    // Journal mode cannot change inside a transaction; foreign_keys is a no-op there.
    // The journal-mode setter returns a row, which Android execSQL cannot consume.
    await this.db.query('PRAGMA journal_mode = WAL')
    await this.db.execute('PRAGMA foreign_keys = ON;', false)
    const journal = await this.db.query('PRAGMA journal_mode')
    const foreignKeys = await this.db.query('PRAGMA foreign_keys')
    if (String(journal.values?.[0]?.journal_mode ?? '').toLowerCase() !== 'wal'
        || Number(foreignKeys.values?.[0]?.foreign_keys ?? 0) !== 1) {
      throw new Error('Native database journaling could not be initialized safely.')
    }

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

    // Idempotent schema v2 -> v3: create 13 new tables
    for (const stmt of MOBILE_SCHEMA_V3_STATEMENTS) {
      await this.db.execute(stmt)
    }

    // Idempotent schema v3 -> v4: create 6 new tables
    for (const stmt of MOBILE_SCHEMA_V4_STATEMENTS) {
      await this.db.execute(stmt)
    }

    // Existing pre-v4 libraries keep users past onboarding after the schema upgrade.
    try {
      const rawRes = await this.db.query(`SELECT value FROM mobile_kv WHERE key = 'mobile_settings'`)
      const rawValue = rawRes.values?.[0]?.value
      const rawSettings = typeof rawValue === 'string' ? rawValue : null
      let hasExistingData = false
      for (const tableName of [
        'sources',
        'topics',
        'bookmarks',
        'feeds',
        'article_cache',
        'article_highlights',
        'read_items',
      ]) {
        const countRes = await this.db.query(`SELECT COUNT(*) AS c FROM ${tableName}`)
        if (Number(countRes.values?.[0]?.c ?? 0) > 0) {
          hasExistingData = true
          break
        }
      }
      if ((rawSettings !== null || hasExistingData) && legacyMobileSettingsNeedsOnboarding(rawSettings)) {
        await this.db.run(
          `INSERT OR REPLACE INTO mobile_kv (key, value, updated_at) VALUES (?, ?, ?)`,
          ['mobile_settings', markLegacyOnboardingCompleted(rawSettings), new Date().toISOString()],
        )
      }
    } catch {
      // Best-effort migration guard: never block startup if the probe fails.
    }

    // Self-heal residual 'running' copilot messages after an unclean shutdown
    await this.db.run(`UPDATE copilot_messages SET status = 'aborted' WHERE status = 'running'`)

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

  async saveSettings(patch: Partial<MobileSettings>, acceptedRevision?: SettingsSyncRevision): Promise<MobileSettings> {
    const current = await this.getSettings()
    const next = settingsForWrite(current, patch)
    await this.requireDb().executeSet(settingsKvWrites(current,next,acceptedRevision).map(row => ({
      statement: 'INSERT OR REPLACE INTO mobile_kv (key, value, updated_at) VALUES (?, ?, ?)',
      values: [row.key, row.value, row.updated_at],
    })),true)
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
    const db = this.requireDb()
    await db.run(
      `INSERT INTO report_revisions (
        topic_id, source_id, label, url, title, excerpt, observed_at, published_at, time_basis, content_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.topic_id, row.source_id, row.label, row.url, row.title, row.excerpt, row.observed_at, row.published_at, row.time_basis, row.content_hash, row.created_at],
    )
    const res = await db.query(`SELECT last_insert_rowid() AS id`)
    return Number(res.values?.[0]?.id ?? 0)
  }

  async listReportRevisions(topicId?: string): Promise<MobileReportRevisionRow[]> {
    const db = this.requireDb()
    const res = topicId
      ? await db.query(`SELECT * FROM report_revisions WHERE topic_id = ? ORDER BY id ASC`, [topicId])
      : await db.query(`SELECT * FROM report_revisions ORDER BY id ASC`)
    return (res.values ?? []) as MobileReportRevisionRow[]
  }

  async upsertSourceRankHistory(row: Omit<MobileSourceRankHistoryRow, 'id'>): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT INTO source_rank_history (topic_id, source_id, platform, rank, rank_delta, captured_at)
        VALUES (?, ?, ?, ?, ?, ?)`,
      [row.topic_id, row.source_id, row.platform, row.rank, row.rank_delta, row.captured_at],
    )
  }

  async listSourceRankHistory(topicId?: string): Promise<MobileSourceRankHistoryRow[]> {
    const db = this.requireDb()
    const res = topicId
      ? await db.query(`SELECT * FROM source_rank_history WHERE topic_id = ? ORDER BY id ASC`, [topicId])
      : await db.query(`SELECT * FROM source_rank_history ORDER BY id ASC`)
    return (res.values ?? []) as MobileSourceRankHistoryRow[]
  }

  async upsertTopicRumorState(row: MobileTopicRumorStateRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO topic_rumor_state (
        topic_id, auto_state, effective_state, user_override_state, user_override_note, user_override_at,
        rumor_domain, before_source_id, before_snippet, after_source_id, after_snippet, transitioned_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.topic_id, row.auto_state, row.effective_state, row.user_override_state, row.user_override_note, row.user_override_at, row.rumor_domain, row.before_source_id, row.before_snippet, row.after_source_id, row.after_snippet, row.transitioned_at, row.updated_at],
    )
  }

  async getTopicRumorState(topicId: string): Promise<MobileTopicRumorStateRow | null> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM topic_rumor_state WHERE topic_id = ?`, [topicId])
    return (res.values?.[0] as MobileTopicRumorStateRow | undefined) ?? null
  }

  async listTopicRumorStates(): Promise<MobileTopicRumorStateRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM topic_rumor_state`)
    return (res.values ?? []) as MobileTopicRumorStateRow[]
  }

  async upsertTopicDossier(row: MobileDossierRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO topic_dossiers (id, title, angle, status, target_platform, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.title, row.angle, row.status, row.target_platform, row.created_at, row.updated_at],
    )
  }

  async getTopicDossier(id: string): Promise<MobileDossierRow | null> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM topic_dossiers WHERE id = ?`, [id])
    return (res.values?.[0] as MobileDossierRow | undefined) ?? null
  }

  async listTopicDossiers(): Promise<MobileDossierRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM topic_dossiers ORDER BY updated_at DESC`)
    return (res.values ?? []) as MobileDossierRow[]
  }

  async deleteTopicDossier(id: string): Promise<void> {
    const db = this.requireDb()
    await db.executeSet(
      [
        { statement: `DELETE FROM dossier_items WHERE dossier_id = ?`, values: [id] },
        { statement: `DELETE FROM topic_dossiers WHERE id = ?`, values: [id] },
      ],
      true,
    )
  }

  async upsertDossierItem(row: MobileDossierItemRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO dossier_items (
        id, dossier_id, item_kind, entity_id, url, title, excerpt, user_note, sort_order, added_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.dossier_id, row.item_kind, row.entity_id, row.url, row.title, row.excerpt, row.user_note, row.sort_order, row.added_at],
    )
  }

  async deleteDossierItem(id: string): Promise<void> {
    const db = this.requireDb()
    await db.run(`DELETE FROM dossier_items WHERE id = ?`, [id])
  }

  async listDossierItems(dossierId?: string): Promise<MobileDossierItemRow[]> {
    const db = this.requireDb()
    const res = dossierId
      ? await db.query(`SELECT * FROM dossier_items WHERE dossier_id = ? ORDER BY sort_order ASC, added_at ASC`, [dossierId])
      : await db.query(`SELECT * FROM dossier_items ORDER BY sort_order ASC, added_at ASC`)
    return (res.values ?? []) as MobileDossierItemRow[]
  }

  async upsertFeedSyncAccount(row: MobileFeedSyncAccountRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO feed_sync_accounts (
        id, provider, name, base_url, username, enabled, allow_lan_self_hosted, has_secret_configured,
        last_synced_at, last_success_at, last_error, consecutive_failures, item_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.provider, row.name, row.base_url, row.username, row.enabled, row.allow_lan_self_hosted, row.has_secret_configured, row.last_synced_at, row.last_success_at, row.last_error, row.consecutive_failures, row.item_count, row.created_at, row.updated_at],
    )
  }

  async listFeedSyncAccounts(): Promise<MobileFeedSyncAccountRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM feed_sync_accounts ORDER BY created_at ASC`)
    return (res.values ?? []) as MobileFeedSyncAccountRow[]
  }

  async deleteFeedSyncAccount(id: string): Promise<void> {
    const db = this.requireDb()
    await db.executeSet(
      [
        { statement: `DELETE FROM feed_sync_item_map WHERE account_id = ?`, values: [id] },
        { statement: `DELETE FROM feed_sync_outbox WHERE account_id = ?`, values: [id] },
        { statement: `DELETE FROM feed_sync_accounts WHERE id = ?`, values: [id] },
      ],
      true,
    )
  }

  async upsertFeedSyncItemMap(row: MobileFeedSyncItemMapRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO feed_sync_item_map (
        account_id, remote_item_id, local_normalized_url, title, published_at, mapped_at
      ) VALUES (?, ?, ?, ?, ?, ?)`,
      [row.account_id, row.remote_item_id, row.local_normalized_url, row.title, row.published_at, row.mapped_at],
    )
  }

  async getFeedSyncItemMap(accountId: string, remoteItemId: string): Promise<MobileFeedSyncItemMapRow | null> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM feed_sync_item_map WHERE account_id = ? AND remote_item_id = ?`, [accountId, remoteItemId])
    return (res.values?.[0] as MobileFeedSyncItemMapRow | undefined) ?? null
  }

  async listFeedSyncItemMaps(accountId?: string): Promise<MobileFeedSyncItemMapRow[]> {
    const db = this.requireDb()
    const res = accountId
      ? await db.query(`SELECT * FROM feed_sync_item_map WHERE account_id = ?`, [accountId])
      : await db.query(`SELECT * FROM feed_sync_item_map`)
    return (res.values ?? []) as MobileFeedSyncItemMapRow[]
  }

  async upsertFeedSyncOutbox(row: MobileFeedSyncOutboxRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO feed_sync_outbox (id, account_id, remote_item_id, action, value, attempts, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.account_id, row.remote_item_id, row.action, row.value, row.attempts, row.created_at],
    )
  }

  async listFeedSyncOutbox(accountId?: string): Promise<MobileFeedSyncOutboxRow[]> {
    const db = this.requireDb()
    const res = accountId
      ? await db.query(`SELECT * FROM feed_sync_outbox WHERE account_id = ? ORDER BY created_at ASC`, [accountId])
      : await db.query(`SELECT * FROM feed_sync_outbox ORDER BY created_at ASC`)
    return (res.values ?? []) as MobileFeedSyncOutboxRow[]
  }

  async deleteFeedSyncOutbox(ids: string[]): Promise<void> {
    await this.deleteInChunks('feed_sync_outbox', 'id', ids)
  }

  async upsertWebWatchSource(row: MobileWebWatchSourceRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO web_watch_sources (
        id, name, page_url, item_selector, title_selector, link_selector, summary_selector, date_selector,
        category, region, enabled, last_synced_at, last_success_at, last_error, consecutive_failures, item_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.name, row.page_url, row.item_selector, row.title_selector, row.link_selector, row.summary_selector, row.date_selector, row.category, row.region, row.enabled, row.last_synced_at, row.last_success_at, row.last_error, row.consecutive_failures, row.item_count, row.created_at, row.updated_at],
    )
  }

  async listWebWatchSources(): Promise<MobileWebWatchSourceRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM web_watch_sources ORDER BY updated_at DESC`)
    return (res.values ?? []) as MobileWebWatchSourceRow[]
  }

  async deleteWebWatchSource(id: string): Promise<void> {
    const db = this.requireDb()
    await db.run(`DELETE FROM web_watch_sources WHERE id = ?`, [id])
  }

  async upsertSearchWatchFeed(row: MobileSearchWatchFeedRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO search_watch_feeds (
        id, name, query, exclude_terms_json, provider, custom_template_url, language, freshness_days,
        category, region, enabled, daily_quota_limit, daily_requests_used, quota_date,
        last_synced_at, last_success_at, last_error, consecutive_failures, item_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.name, row.query, row.exclude_terms_json, row.provider, row.custom_template_url, row.language, row.freshness_days, row.category, row.region, row.enabled, row.daily_quota_limit, row.daily_requests_used, row.quota_date, row.last_synced_at, row.last_success_at, row.last_error, row.consecutive_failures, row.item_count, row.created_at, row.updated_at],
    )
  }

  async listSearchWatchFeeds(): Promise<MobileSearchWatchFeedRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM search_watch_feeds ORDER BY updated_at DESC`)
    return (res.values ?? []) as MobileSearchWatchFeedRow[]
  }

  async deleteSearchWatchFeed(id: string): Promise<void> {
    const db = this.requireDb()
    await db.run(`DELETE FROM search_watch_feeds WHERE id = ?`, [id])
  }

  async upsertCopilotSession(row: MobileCopilotSessionRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO copilot_sessions (id, title, scope_kind, scope_entity_id, scope_url, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.title, row.scope_kind, row.scope_entity_id, row.scope_url, row.created_at, row.updated_at],
    )
  }

  async listCopilotSessions(): Promise<MobileCopilotSessionRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM copilot_sessions ORDER BY updated_at DESC`)
    return (res.values ?? []) as MobileCopilotSessionRow[]
  }

  async deleteCopilotSession(id: string): Promise<void> {
    const db = this.requireDb()
    await db.executeSet(
      [
        { statement: `DELETE FROM copilot_messages WHERE session_id = ?`, values: [id] },
        { statement: `DELETE FROM copilot_sessions WHERE id = ?`, values: [id] },
      ],
      true,
    )
  }

  async upsertCopilotMessage(row: MobileCopilotMessageRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO copilot_messages (
        id, session_id, role, mode, content, citations_json, provider_id, model, status,
        token_budget, tokens_used, usage_estimated, error_code, error_message, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.session_id, row.role, row.mode, row.content, row.citations_json, row.provider_id, row.model, row.status, row.token_budget, row.tokens_used, row.usage_estimated, row.error_code, row.error_message, row.created_at],
    )
  }

  async listCopilotMessages(sessionId: string): Promise<MobileCopilotMessageRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM copilot_messages WHERE session_id = ? ORDER BY created_at ASC`, [sessionId])
    return (res.values ?? []) as MobileCopilotMessageRow[]
  }

  async abortRunningCopilotMessages(): Promise<number> {
    const db = this.requireDb()
    const res = await db.run(`UPDATE copilot_messages SET status = 'aborted' WHERE status = 'running'`)
    return Number(res.changes?.changes ?? 0)
  }

  async upsertWeeklyReview(row: MobileWeeklyReviewRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO weekly_reviews (id, week_key, range_start, range_end, generated_at, topic_ids_json, payload_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.week_key, row.range_start, row.range_end, row.generated_at, row.topic_ids_json, row.payload_json],
    )
  }

  async getWeeklyReview(weekKey: string): Promise<MobileWeeklyReviewRow | null> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM weekly_reviews WHERE week_key = ? ORDER BY generated_at DESC LIMIT 1`, [weekKey])
    return (res.values?.[0] as MobileWeeklyReviewRow | undefined) ?? null
  }

  async listWeeklyReviews(): Promise<MobileWeeklyReviewRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM weekly_reviews ORDER BY generated_at DESC`)
    return (res.values ?? []) as MobileWeeklyReviewRow[]
  }

  /* ---------------------------------------------------------------- */
  /* Stage A4 Schema v4                                               */
  /* ---------------------------------------------------------------- */

  async upsertSmartChannel(row: MobileSmartChannelRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO smart_channels (
        id, name, include_keywords_json, exclude_keywords_json, categories_json, platforms_json,
        min_heat_index, rumor_filter, sort_order, enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id, row.name, row.include_keywords_json, row.exclude_keywords_json, row.categories_json,
        row.platforms_json, row.min_heat_index, row.rumor_filter, row.sort_order, row.enabled,
        row.created_at, row.updated_at,
      ],
    )
  }

  async getSmartChannel(id: string): Promise<MobileSmartChannelRow | null> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM smart_channels WHERE id = ?`, [id])
    return (res.values?.[0] as MobileSmartChannelRow | undefined) ?? null
  }

  async listSmartChannels(): Promise<MobileSmartChannelRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM smart_channels ORDER BY sort_order ASC, name ASC`)
    return (res.values ?? []) as MobileSmartChannelRow[]
  }

  async deleteSmartChannel(id: string): Promise<void> {
    const db = this.requireDb()
    await db.run(`DELETE FROM smart_channels WHERE id = ?`, [id])
  }

  async upsertLocalAutomationRule(row: MobileLocalAutomationRuleRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO local_automation_rules (
        id, name, enabled, template_id, conditions_json, actions_json,
        quiet_hours_start, quiet_hours_end, cooldown_minutes, daily_limit, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id, row.name, row.enabled, row.template_id, row.conditions_json, row.actions_json,
        row.quiet_hours_start, row.quiet_hours_end, row.cooldown_minutes, row.daily_limit,
        row.created_at, row.updated_at,
      ],
    )
  }

  async getLocalAutomationRule(id: string): Promise<MobileLocalAutomationRuleRow | null> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM local_automation_rules WHERE id = ?`, [id])
    return (res.values?.[0] as MobileLocalAutomationRuleRow | undefined) ?? null
  }

  async listLocalAutomationRules(): Promise<MobileLocalAutomationRuleRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM local_automation_rules ORDER BY created_at ASC`)
    return (res.values ?? []) as MobileLocalAutomationRuleRow[]
  }

  async deleteLocalAutomationRule(id: string): Promise<void> {
    const db = this.requireDb()
    await db.run(`DELETE FROM local_automation_rules WHERE id = ?`, [id])
  }

  async insertRuleMatchLog(row: Omit<MobileRuleMatchLogRow, 'id'>): Promise<boolean> {
    const db = this.requireDb()
    const res = await db.run(
      `INSERT OR IGNORE INTO rule_match_logs (rule_id, entity_key, entity_id, matched_at, actions_json)
        VALUES (?, ?, ?, ?, ?)`,
      [row.rule_id, row.entity_key, row.entity_id ?? '', row.matched_at, row.actions_json ?? '[]'],
    )
    return Number(res.changes?.changes ?? 0) > 0
  }

  async listRuleMatchLogs(ruleId?: string): Promise<MobileRuleMatchLogRow[]> {
    const db = this.requireDb()
    const res = ruleId
      ? await db.query(
          `SELECT * FROM rule_match_logs WHERE rule_id = ? ORDER BY matched_at DESC, id DESC`,
          [ruleId],
        )
      : await db.query(`SELECT * FROM rule_match_logs ORDER BY matched_at DESC, id DESC`)
    return (res.values ?? []) as MobileRuleMatchLogRow[]
  }

  async deleteRuleMatchLogsByRule(ruleId: string): Promise<void> {
    const db = this.requireDb()
    await db.run(`DELETE FROM rule_match_logs WHERE rule_id = ?`, [ruleId])
  }

  async deleteRuleMatchLogsBefore(cutoffIso: string): Promise<number> {
    const db = this.requireDb()
    const res = await db.run(`DELETE FROM rule_match_logs WHERE matched_at < ?`, [cutoffIso])
    return Number(res.changes?.changes ?? 0)
  }

  async upsertAudioQueueItem(row: MobileAudioQueueRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO audio_play_queue (
        id, audio_url, kind, title, source_url, duration_sec, position_sec, sort_order, is_current, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id, row.audio_url, row.kind, row.title, row.source_url, row.duration_sec,
        row.position_sec, row.sort_order, row.is_current, row.updated_at,
      ],
    )
  }

  async listAudioPlayQueue(): Promise<MobileAudioQueueRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM audio_play_queue ORDER BY sort_order ASC, updated_at ASC`)
    return (res.values ?? []) as MobileAudioQueueRow[]
  }

  async deleteAudioQueueItem(id: string): Promise<void> {
    const db = this.requireDb()
    await db.run(`DELETE FROM audio_play_queue WHERE id = ?`, [id])
  }

  async replaceAudioPlayQueue(rows: MobileAudioQueueRow[]): Promise<void> {
    const db = this.requireDb()
    const insertSql = `INSERT OR REPLACE INTO audio_play_queue (
      id, audio_url, kind, title, source_url, duration_sec, position_sec, sort_order, is_current, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    const statements: capSQLiteSet[] = [{ statement: `DELETE FROM audio_play_queue`, values: [] }]
    for (const row of rows) {
      statements.push({
        statement: insertSql,
        values: [
          row.id, row.audio_url, row.kind, row.title, row.source_url, row.duration_sec,
          row.position_sec, row.sort_order, row.is_current, row.updated_at,
        ],
      })
    }
    await db.executeSet(statements, true)
  }

  async clearAudioPlayQueue(): Promise<void> {
    const db = this.requireDb()
    await db.run(`DELETE FROM audio_play_queue`)
  }

  async upsertOfflineImageCache(row: MobileOfflineImageCacheRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO offline_image_cache (
        cache_key, article_url, image_url, local_path, byte_size, mime, pinned, last_accessed_at, cached_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.cache_key, row.article_url, row.image_url, row.local_path, row.byte_size,
        row.mime, row.pinned, row.last_accessed_at, row.cached_at,
      ],
    )
  }

  async getOfflineImageCache(cacheKey: string): Promise<MobileOfflineImageCacheRow | null> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM offline_image_cache WHERE cache_key = ?`, [cacheKey])
    return (res.values?.[0] as MobileOfflineImageCacheRow | undefined) ?? null
  }

  async listOfflineImageCache(): Promise<MobileOfflineImageCacheRow[]> {
    const db = this.requireDb()
    const res = await db.query(`SELECT * FROM offline_image_cache ORDER BY pinned DESC, last_accessed_at ASC`)
    return (res.values ?? []) as MobileOfflineImageCacheRow[]
  }

  async touchOfflineImageCache(cacheKey: string, lastAccessedAt: string): Promise<void> {
    const db = this.requireDb()
    await db.run(`UPDATE offline_image_cache SET last_accessed_at = ? WHERE cache_key = ?`, [
      lastAccessedAt,
      cacheKey,
    ])
  }

  async setOfflineImagePinned(cacheKey: string, pinned: boolean): Promise<void> {
    const db = this.requireDb()
    await db.run(`UPDATE offline_image_cache SET pinned = ? WHERE cache_key = ?`, [
      pinned ? 1 : 0,
      cacheKey,
    ])
  }

  async deleteOfflineImageCacheByKeys(keys: string[]): Promise<void> {
    await this.deleteInChunks('offline_image_cache', 'cache_key', keys)
  }

  async insertLanTransferRun(row: MobileLanTransferRunRow): Promise<void> {
    const db = this.requireDb()
    await db.run(
      `INSERT OR REPLACE INTO lan_transfer_runs (
        id, direction, mode, status, peer_label, item_count, byte_size, duration_ms,
        error_code, started_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id, row.direction, row.mode, row.status, row.peer_label, row.item_count,
        row.byte_size, row.duration_ms, row.error_code, row.started_at, row.completed_at,
      ],
    )
  }

  async listLanTransferRuns(limit = 30): Promise<MobileLanTransferRunRow[]> {
    const db = this.requireDb()
    const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 30)))
    const res = await db.query(
      `SELECT * FROM lan_transfer_runs ORDER BY started_at DESC LIMIT ?`,
      [safeLimit],
    )
    return (res.values ?? []) as MobileLanTransferRunRow[]
  }

  async getStorageStats(): Promise<MobileStorageStats> {
    const db = this.requireDb()
    const tables: Array<{ name: string; rows: number }> = []
    for (const name of MOBILE_SCHEMA_ALL_TABLES) {
      try {
        const res = await db.query(`SELECT COUNT(*) AS c FROM ${name}`)
        tables.push({ name, rows: Number(res.values?.[0]?.c ?? 0) })
      } catch {
        tables.push({ name, rows: 0 })
      }
    }
    const totalRows = tables.reduce((sum, t) => sum + t.rows, 0)
    return { driver: 'capacitor-sqlite', generatedAt: new Date().toISOString(), tables, totalRows }
  }

  async cleanupStorageByCategory(category: MobileStorageCleanupCategory): Promise<MobileStorageCleanupReport> {
    const db = this.requireDb()
    let deleted = 0
    if (category === 'offline-articles') {
      const res = await db.run(`DELETE FROM article_cache WHERE pinned_offline != 1`)
      deleted = Number(res.changes?.changes ?? 0)
    } else if (category === 'comment-cache') {
      const res = await db.run(`DELETE FROM external_comment_cache`)
      deleted = Number(res.changes?.changes ?? 0)
    } else if (category === 'translation-cache') {
      const res = await db.run(`DELETE FROM translation_cache`)
      deleted = Number(res.changes?.changes ?? 0)
    } else if (category === 'sync-runs') {
      const res = await db.run(`DELETE FROM local_sync_runs`)
      deleted = Number(res.changes?.changes ?? 0)
    } else if (category === 'copilot-messages') {
      const res = await db.run(`DELETE FROM copilot_messages`)
      deleted = Number(res.changes?.changes ?? 0)
    } else if (category === 'offline-images') {
      const res = await db.run(`DELETE FROM offline_image_cache WHERE pinned != 1`)
      deleted = Number(res.changes?.changes ?? 0)
    } else if (category === 'rule-logs') {
      const res = await db.run(`DELETE FROM rule_match_logs`)
      deleted = Number(res.changes?.changes ?? 0)
    }
    return { category, deleted }
  }

  async runIntegrityCheck(): Promise<MobileIntegrityReport> {
    const db = this.requireDb()
    let integrity = 'unknown'
    try {
      const res = await db.query(`PRAGMA integrity_check`)
      integrity = String(res.values?.[0]?.integrity_check ?? 'unknown')
    } catch (error) {
      integrity = error instanceof Error ? error.message : 'integrity_check failed'
    }
    return {
      ok: integrity === 'ok',
      driver: 'capacitor-sqlite',
      honestStatus: 'checked',
      integrity,
      generatedAt: new Date().toISOString(),
      vacuumed: false,
    }
  }

  async vacuum(): Promise<MobileIntegrityReport> {
    const db = this.requireDb()
    await db.execute('VACUUM;')
    const report = await this.runIntegrityCheck()
    return { ...report, vacuumed: true }
  }
}
