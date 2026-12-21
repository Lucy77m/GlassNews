import { assertCacheTable } from './github-storage'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { getDatabase, getDatabasePath, type DbRow } from './database'
import { type StoragePruneResult, getDbFileBytes, recordPrune } from './storage-stats'
import { addProtectedUrl, hasProtectedUrl, collectProtectedEntities } from './storage-protection'
import { enforceR21Caps } from './storage-caps'

export function pruneExpiredData(
  retentionDays: number,
  options?: {
    compact?: boolean
    preview?: boolean
    nowMs?: number
    db?: DatabaseSync
    userDataDir?: string
    dbPath?: string
  },
): StoragePruneResult {
  const db = options?.db ?? getDatabase()
  const compact = Boolean(options?.compact)
  const nowMs = options?.nowMs ?? Date.now()
  const executedAt = new Date(nowMs).toISOString()
  const dbPath =
    options?.dbPath ??
    (options?.userDataDir ? join(options.userDataDir, 'glassnews.db') : getDatabasePath())

  const beforeBytes = getDbFileBytes(dbPath)

  // Retention = 0 means "永久" (never delete expired rows)
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
    if (options?.preview) throw new RangeError('Invalid retention')
    const capStats = enforceR21Caps(db, nowMs)
    if (compact) {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);')
      db.exec('VACUUM;')
    }
    const afterBytes = getDbFileBytes(dbPath)
    recordPrune(executedAt)
    return {
      retentionDays: 0,
      skipped: !compact,
      compacted: compact,
      deletedSources: 0,
      deletedTopics: 0,
      deletedArticleCache: 0,
      deletedGithubCache: 0,
      deletedReadItems: 0,
      deletedDailyBriefings: 0,
      deletedReadingProgress: 0,
      deletedRankHistory: 0,
      deletedRuleMatches: 0,
      deletedWebhookDeliveries: 0,
      ...capStats,
      freedBytes: Math.max(0, beforeBytes - afterBytes),
      executedAt,
    }
  }


  const cutoffMs = nowMs - retentionDays * 86_400_000
  const cutoffIso = new Date(cutoffMs).toISOString()
  const readRetentionDays = Math.max(retentionDays, 90)
  const readCutoffIso = new Date(nowMs - readRetentionDays * 86_400_000).toISOString()

  let deletedSources = 0
  let deletedTopics = 0
  let deletedArticleCache = 0
  let deletedGithubCache = 0
  let deletedReadItems = 0
  let deletedDailyBriefings = 0
  let deletedReadingProgress = 0
  let deletedRankHistory = 0
  let deletedRuleMatches = 0
  let deletedWebhookDeliveries = 0
  let deletedTextEmbeddings = 0
  let deletedLocalSyncRuns = 0
  let deletedLocalSyncTombstones = 0
  let deletedExternalCommentCache = 0
  let deletedReadingHistory = 0

  const freeBytes = () => Number(db.prepare('PRAGMA freelist_count').get()?.freelist_count) *
    Number(db.prepare('PRAGMA page_size').get()?.page_size)
  const freeBefore = freeBytes()
  let estimate = 0
  db.exec('BEGIN')
  try {
    deletedDailyBriefings = Number(db.prepare('DELETE FROM daily_briefings WHERE generated_at < ?').run(readCutoffIso).changes)
    db.exec("UPDATE article_cache SET offline_pinned=0,pin_owner=NULL WHERE pin_owner='briefing' AND NOT EXISTS (SELECT 1 FROM briefing_article_refs r WHERE r.url_hash=article_cache.url_hash)")
    const protectedEntities = collectProtectedEntities(db, options?.userDataDir)
    // 1. Delete expired unprotected sources (cascades topic_sources)
    const expiredSources = db
      .prepare('SELECT id, url FROM sources WHERE COALESCE(captured_at, published_at) < ?')
      .all(cutoffIso) as DbRow[]
    const deleteSourceStmt = db.prepare('DELETE FROM sources WHERE id = ?')
    for (const row of expiredSources) {
      const id = String(row.id ?? '')
      const url = String(row.url ?? '')
      if (!id) continue
      if (protectedEntities.sourceIds.has(id) || hasProtectedUrl(protectedEntities.urls, url)) {
        continue
      }
      const res = deleteSourceStmt.run(id)
      deletedSources += Number(res.changes ?? 0)
    }

    // 2. Delete orphan unprotected topics
    const orphanTopics = db
      .prepare(
        `SELECT id FROM topics
         WHERE updated_at < ?
           AND id NOT IN (SELECT DISTINCT topic_id FROM topic_sources)`,
      )
      .all(cutoffIso) as DbRow[]
    const deleteTopicStmt = db.prepare('DELETE FROM topics WHERE id = ?')
    for (const row of orphanTopics) {
      const id = String(row.id ?? '')
      if (!id || protectedEntities.topicIds.has(id)) continue
      const res = deleteTopicStmt.run(id)
      deletedTopics += Number(res.changes ?? 0)
    }

    // 3. Delete expired unprotected article_cache not referenced by surviving sources
    const survivingSourceUrls = new Set<string>()
    const expiredCache = db
      .prepare(
        'SELECT url_hash, url FROM article_cache WHERE fetched_at < ? AND COALESCE(offline_pinned, 0) = 0',
      )
      .all(cutoffIso) as DbRow[]
    const candidates = new Set<string>()
    for (const row of expiredCache) addProtectedUrl(candidates,row.url)
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='reading_progress'").get()) {
      for (const row of db.prepare('SELECT normalized_url FROM reading_progress WHERE updated_at < ?').iterate(readCutoffIso)) {
        addProtectedUrl(candidates,row.normalized_url)
      }
    }
    if (candidates.size) {
      for (const row of db.prepare('SELECT url FROM sources').iterate()) {
        if (typeof row.url === 'string' && hasProtectedUrl(candidates,row.url)) {
          addProtectedUrl(survivingSourceUrls,row.url)
        }
      }
    }
    const deleteCacheStmt = db.prepare('DELETE FROM article_cache WHERE url_hash = ?')
    for (const row of expiredCache) {
      const urlHash = String(row.url_hash ?? '')
      const url = String(row.url ?? '')
      if (!urlHash) continue
      if (hasProtectedUrl(protectedEntities.urls, url) || hasProtectedUrl(survivingSourceUrls, url)) {
        continue
      }
      const res = deleteCacheStmt.run(urlHash)
      deletedArticleCache += Number(res.changes ?? 0)
    }

    // 4. Delete expired untracked GitHub caches
    try {
      const listRes = db
        .prepare('DELETE FROM github_list_cache WHERE fetched_at < ?')
        .run(cutoffMs)
      deletedGithubCache += Number(listRes.changes ?? 0)

      for (const table of ['github_readme_cache', 'github_releases_cache'] as const) {
        assertCacheTable(table)
        const rows = db
          .prepare(`SELECT key FROM ${table} WHERE fetched_at < ?`)
          .all(cutoffMs) as DbRow[]
        const delStmt = db.prepare(`DELETE FROM ${table} WHERE key = ?`)
        for (const row of rows) {
          const key = String(row.key ?? '')
          if (!key || protectedEntities.githubRepoKeys.has(key.toLowerCase())) continue
          const res = delStmt.run(key)
          deletedGithubCache += Number(res.changes ?? 0)
        }
      }
    } catch {
      // GitHub cache tables may not exist in older test schemas
    }

    // 5. Prune read_items older than max(retentionDays, 90) days
    try {
      const readRes = db
        .prepare('DELETE FROM read_items WHERE read_at < ?')
        .run(readCutoffIso)
      deletedReadItems += Number(readRes.changes ?? 0)
    } catch {
      // read_items table may not exist in older test schemas
    }

    // 7. R8: Prune unprotected reading_progress older than max(retentionDays, 90) days
    try {
      const expiredProgress = db
        .prepare('SELECT normalized_url, article_url FROM reading_progress WHERE updated_at < ?')
        .all(readCutoffIso) as DbRow[]
      const deleteProgressStmt = db.prepare('DELETE FROM reading_progress WHERE normalized_url = ?')
      for (const row of expiredProgress) {
        const normUrl = String(row.normalized_url ?? '')
        const rawUrl = String(row.article_url ?? '')
        if (!normUrl) continue
        if (
          hasProtectedUrl(protectedEntities.urls, normUrl) ||
          hasProtectedUrl(protectedEntities.urls, rawUrl) ||
          hasProtectedUrl(survivingSourceUrls, normUrl)
        ) {
          continue
        }
        const res = deleteProgressStmt.run(normUrl)
        deletedReadingProgress += Number(res.changes ?? 0)
      }
    } catch {
      // reading_progress table may not exist in older test schemas
    }

    // 8. R8: Remove orphaned search_index rows for pruned sources/topics/articles
    if (deletedSources > 0 || deletedTopics > 0 || deletedArticleCache > 0) {
      try {
        const orphanDocs = db
          .prepare(
            `SELECT doc_id, fts_rowid FROM search_index_docs
             WHERE (kind = 'source' AND entity_id NOT IN (SELECT id FROM sources))
                OR (kind = 'topic' AND entity_id NOT IN (SELECT id FROM topics))
                OR (kind = 'article' AND entity_id NOT IN (SELECT url_hash FROM article_cache))`,
          )
          .all() as DbRow[]
        const delDoc = db.prepare('DELETE FROM search_index_docs WHERE doc_id = ?')
        const delFts = db.prepare('DELETE FROM search_index_fts WHERE rowid = ?')
        for (const row of orphanDocs) {
          const docId = String(row.doc_id ?? '')
          if (!docId) continue
          if (row.fts_rowid != null) delFts.run(Number(row.fts_rowid))
          delDoc.run(docId)
        }
      } catch {
        // search_index tables may not exist in older test schemas
      }
    }

    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'observation_runs'").get()) {
      db.prepare('DELETE FROM topic_observations WHERE observed_at < ?').run(cutoffIso)
      db.prepare('DELETE FROM observation_runs WHERE observed_at < ?').run(cutoffIso)
      db.prepare('DELETE FROM trend_daily_cache WHERE day_end <= ?').run(cutoffIso)
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'report_revisions'").get()) {
        db.prepare('DELETE FROM report_revisions WHERE observed_at < ?').run(cutoffIso)
      }
    }

    // 9. R15: 清理/裁剪生命周期与自动化表（遵循 retentionDays）
    try {
      deletedRankHistory += Number(
        db.prepare('DELETE FROM source_rank_history WHERE observed_at < ?').run(cutoffIso).changes,
      )
      const overflowSources = db
        .prepare(
          `SELECT source_id FROM source_rank_history GROUP BY source_id HAVING COUNT(*) > 96`,
        )
        .all() as DbRow[]
      const trimHistory = db.prepare(
        `DELETE FROM source_rank_history WHERE source_id = ? AND id NOT IN (
           SELECT id FROM source_rank_history WHERE source_id = ?
           ORDER BY observed_at DESC, id DESC LIMIT 96
         )`,
      )
      for (const row of overflowSources) {
        const sourceId = String(row.source_id ?? '')
        if (!sourceId) continue
        deletedRankHistory += Number(trimHistory.run(sourceId, sourceId).changes)
      }
    } catch {
      // source_rank_history may not exist in older test schemas
    }
    try {
      const expiredMatches = db
        .prepare('SELECT rule_id, entity_kind, entity_id FROM rule_matches WHERE matched_at < ?')
        .all(cutoffIso) as DbRow[]
      const deleteMatch = db.prepare(
        'DELETE FROM rule_matches WHERE rule_id = ? AND entity_kind = ? AND entity_id = ?',
      )
      for (const row of expiredMatches) {
        const entityKind = String(row.entity_kind ?? '')
        const entityId = String(row.entity_id ?? '')
        if (entityKind === 'topic' && protectedEntities.topicIds.has(entityId)) continue
        deletedRuleMatches += Number(
          deleteMatch.run(String(row.rule_id ?? ''), entityKind, entityId).changes,
        )
      }
    } catch {
      // rule_matches may not exist in older test schemas
    }
    try {
      deletedWebhookDeliveries += Number(
        db.prepare(
          `DELETE FROM webhook_deliveries WHERE delivered_at < ? AND id NOT IN (
             SELECT id FROM webhook_deliveries ORDER BY delivered_at DESC LIMIT 500
           )`,
        ).run(cutoffIso).changes,
      )
    } catch {
      // webhook_deliveries may not exist in older test schemas
    }
    const capStats = enforceR21Caps(db, nowMs)
    deletedTextEmbeddings = capStats.deletedTextEmbeddings ?? 0
    deletedLocalSyncRuns = capStats.deletedLocalSyncRuns ?? 0
    deletedLocalSyncTombstones = capStats.deletedLocalSyncTombstones ?? 0
    deletedExternalCommentCache = capStats.deletedExternalCommentCache ?? 0
    deletedReadingHistory = capStats.deletedReadingHistory ?? 0

    estimate = Math.max(0,freeBytes()-freeBefore)
    db.exec(options?.preview ? 'ROLLBACK' : 'COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  if (!options?.preview && compact) {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);')
    db.exec('VACUUM;')
  } else if (!options?.preview) {
    db.exec('PRAGMA optimize;')
  }

  const afterBytes = getDbFileBytes(dbPath)
  if (!options?.preview) recordPrune(executedAt)

  return {
    retentionDays,
    skipped: false,
    compacted: compact,
    deletedSources,
    deletedTopics,
    deletedArticleCache,
    deletedGithubCache,
    deletedReadItems,
    deletedDailyBriefings,
    deletedReadingProgress,
    deletedRankHistory,
    deletedRuleMatches,
    deletedWebhookDeliveries,
    deletedTextEmbeddings,
    deletedLocalSyncRuns,
    deletedLocalSyncTombstones,
    deletedExternalCommentCache,
    deletedReadingHistory,
    freedBytes: options?.preview ? estimate : Math.max(0, beforeBytes - afterBytes),
    executedAt,
  }
}

export type { StorageTableCounts, StorageStats, StoragePruneResult } from './storage-stats'
export { collectProtectedEntities } from './storage-protection'
export { getStorageStats } from './storage-stats'
