import { trimDiagnostics } from './r24-schema'
import { app } from 'electron'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { normalizeReadUrl } from '../../src/lib/read-state-keys'
import { getDatabase, getDatabasePath, type DbRow } from './database'

export interface StorageTableCounts {
  sources: number
  topics: number
  articleCache: number
  debateRuns: number
  githubTrackedRepos: number
  readItems: number
  swarmRuns?: number
  swarmInterviews?: number
}

export interface StorageStats {
  dbBytes: number
  walBytes: number
  shmBytes: number
  translationCacheBytes: number
  totalBytes: number
  schemaVersion: number
  counts: StorageTableCounts
  lastPrunedAt?: string
}

export interface StoragePruneResult {
  retentionDays: number
  skipped: boolean
  compacted: boolean
  deletedSources: number
  deletedTopics: number
  deletedArticleCache: number
  deletedGithubCache: number
  deletedReadItems: number
  deletedDailyBriefings?: number
  deletedReadingProgress?: number
  deletedRankHistory?: number
  deletedRuleMatches?: number
  deletedWebhookDeliveries?: number
  deletedTextEmbeddings?: number
  deletedLocalSyncRuns?: number
  deletedLocalSyncTombstones?: number
  deletedExternalCommentCache?: number
  deletedReadingHistory?: number
  freedBytes: number
  executedAt: string
}

interface ProtectedEntities {
  topicIds: Set<string>
  sourceIds: Set<string>
  urls: Set<string>
  githubRepoKeys: Set<string>
}

let lastPrunedAtMemo: string | undefined

function safeFileSize(filePath: string): number {
  try {
    if (!existsSync(filePath)) return 0
    return statSync(filePath).size
  } catch {
    return 0
  }
}

function safeTableCount(db: DatabaseSync, table: string): number {
  try {
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as DbRow | undefined
    return Number(row?.cnt ?? 0)
  } catch {
    return 0
  }
}

function addProtectedUrl(set: Set<string>, rawUrl: unknown): void {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return
  set.add(rawUrl)
  const normalized = normalizeReadUrl(rawUrl)
  if (normalized) set.add(normalized)
}

function hasProtectedUrl(set: ReadonlySet<string>, rawUrl: string): boolean {
  if (!rawUrl) return false
  if (set.has(rawUrl)) return true
  const normalized = normalizeReadUrl(rawUrl)
  return Boolean(normalized && set.has(normalized))
}

function ingestWorkspacePayload(payload: unknown, target: ProtectedEntities): void {
  if (!payload || typeof payload !== 'object') return
  const ws = payload as Record<string, unknown>

  if (Array.isArray(ws.snapshots)) {
    for (const snapshot of ws.snapshots) {
      if (['manual','manual_save'].includes(snapshot?.trigger) && typeof snapshot.topicId === 'string') {
        target.topicIds.add(snapshot.topicId)
      }
    }
  }
  // 1. trackings where status !== 'untracked' or pinned === true
  const trackings = ws.trackings
  if (trackings && typeof trackings === 'object') {
    for (const [key, value] of Object.entries(trackings as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue
      const item = value as Record<string, unknown>
      const status = typeof item.status === 'string' ? item.status : 'untracked'
      const pinned = item.pinned === true
      if (status !== 'untracked' || pinned) {
        if (typeof item.topicId === 'string' && item.topicId) {
          target.topicIds.add(item.topicId)
        }
        if (key) target.topicIds.add(key)
      }
    }
  }

  // 2. customClusters
  if (Array.isArray(ws.customClusters)) {
    for (const cluster of ws.customClusters) {
      if (!cluster || typeof cluster !== 'object') continue
      const c = cluster as Record<string, unknown>
      if (typeof c.id === 'string' && c.id) target.topicIds.add(c.id)
      if (Array.isArray(c.sources)) {
        for (const src of c.sources) {
          if (!src || typeof src !== 'object') continue
          const s = src as Record<string, unknown>
          if (typeof s.id === 'string' && s.id) target.sourceIds.add(s.id)
          addProtectedUrl(target.urls, s.url)
        }
      }
    }
  }

  // 3. savedArticles
  if (Array.isArray(ws.savedArticles)) {
    for (const article of ws.savedArticles) {
      if (!article || typeof article !== 'object') continue
      const a = article as Record<string, unknown>
      if (typeof a.id === 'string' && a.id) target.sourceIds.add(a.id)
      addProtectedUrl(target.urls, a.url)
      if (typeof a.clusterId === 'string' && a.clusterId) target.topicIds.add(a.clusterId)
    }
  }

  // 4. capsules (prediction capsules)
  if (Array.isArray(ws.capsules)) {
    for (const capsule of ws.capsules) {
      if (!capsule || typeof capsule !== 'object') continue
      const cap = capsule as Record<string, unknown>
      if (typeof cap.topicId === 'string' && cap.topicId) target.topicIds.add(cap.topicId)
      if (typeof cap.clusterId === 'string' && cap.clusterId) target.topicIds.add(cap.clusterId)
    }
  }

  // 5. appendedSourcesByCluster
  const appended = ws.appendedSourcesByCluster
  if (appended && typeof appended === 'object') {
    for (const [clusterId, sources] of Object.entries(appended as Record<string, unknown>)) {
      if (!Array.isArray(sources) || sources.length === 0) continue
      target.topicIds.add(clusterId)
      for (const src of sources) {
        if (!src || typeof src !== 'object') continue
        const s = src as Record<string, unknown>
        if (typeof s.id === 'string' && s.id) target.sourceIds.add(s.id)
        addProtectedUrl(target.urls, s.url)
      }
    }
  }
}

export function collectProtectedEntities(
  db: DatabaseSync,
  userDataDir?: string,
): ProtectedEntities {
  const result: ProtectedEntities = {
    topicIds: new Set<string>(),
    sourceIds: new Set<string>(),
    urls: new Set<string>(),
    githubRepoKeys: new Set<string>(),
  }

  // SQLite workspace_state table
  try {
    const wsRow = db
      .prepare('SELECT payload FROM workspace_state WHERE id = 1')
      .get() as DbRow | undefined
    if (typeof wsRow?.payload === 'string' && wsRow.payload) {
      ingestWorkspacePayload(JSON.parse(wsRow.payload), result)
    }
  } catch (error) {
    throw error
  }

  // File-backed workspace.json (if present in userData)
  try {
    const resolvedDir = userDataDir ?? app.getPath('userData')
    const wsFile = join(resolvedDir, 'workspace.json')
    if (existsSync(wsFile)) {
      const raw = readFileSync(wsFile, 'utf8')
      ingestWorkspacePayload(JSON.parse(raw), result)
    }
  } catch (error) {
    throw error
  }

  // debate_runs linked topics
  try {
    const debateRows = db.prepare('SELECT DISTINCT topic_id FROM debate_runs').all() as DbRow[]
    for (const row of debateRows) {
      if (typeof row.topic_id === 'string' && row.topic_id) {
        result.topicIds.add(row.topic_id)
      }
    }
  } catch (error) {
    throw error
  }

  // R10: swarm_runs / swarm_interviews 关联议题不参与留存清理与重算合并
  try {
    const swarmRows = db.prepare('SELECT DISTINCT topic_id FROM swarm_runs').all() as DbRow[]
    for (const row of swarmRows) {
      if (typeof row.topic_id === 'string' && row.topic_id) {
        result.topicIds.add(row.topic_id)
      }
    }
    const interviewRows = db
      .prepare('SELECT DISTINCT cluster_id FROM swarm_interviews')
      .all() as DbRow[]
    for (const row of interviewRows) {
      if (typeof row.cluster_id === 'string' && row.cluster_id) {
        result.topicIds.add(row.cluster_id)
      }
    }
  } catch (error) {
    throw error
  }

  // github_tracked_repos
  try {
    const ghRows = db.prepare('SELECT key FROM github_tracked_repos').all() as DbRow[]
    for (const row of ghRows) {
      if (typeof row.key === 'string' && row.key) {
        result.githubRepoKeys.add(row.key.toLowerCase())
      }
    }
  } catch (error) {
    throw error
  }

  // R8: article_highlights (articles with highlights are protected from retention pruning)
  try {
    const hlRows = db
      .prepare('SELECT DISTINCT article_url, normalized_url FROM article_highlights')
      .all() as DbRow[]
    for (const row of hlRows) {
      addProtectedUrl(result.urls, row.article_url)
      addProtectedUrl(result.urls, row.normalized_url)
    }
  } catch (error) {
    throw error
  }

  // R8: offline_pinned articles in article_cache
  try {
    const pinnedRows = db
      .prepare('SELECT url FROM article_cache WHERE COALESCE(offline_pinned, 0) = 1')
      .all() as DbRow[]
    for (const row of pinnedRows) {
      addProtectedUrl(result.urls, row.url)
    }
  } catch (error) {
    throw error
  }

  for (const row of db.prepare(`
    SELECT topic_id AS id FROM topic_snapshots WHERE trigger IN ('manual','manual_save')
    UNION SELECT topic_id FROM topic_sources JOIN sources ON sources.id=source_id WHERE platform='manual'
    UNION SELECT value FROM daily_briefings,json_tree(payload_json) WHERE key='topicId' AND type='text'
  `).iterate()) result.topicIds.add(String(row.id))

  // R18: 用户手动覆写过传闻状态的事件受留存保护
  try {
    const rumorOverrideRows = db
      .prepare('SELECT topic_id FROM topic_rumor_state WHERE user_override_state IS NOT NULL')
      .all() as DbRow[]
    for (const row of rumorOverrideRows) {
      if (typeof row.topic_id === 'string' && row.topic_id) {
        result.topicIds.add(row.topic_id)
      }
    }
  } catch {
    // 兼容未迁移到 v17 的最小测试库
  }

  // R19: 选题单内引用的议题、收藏文章与关联 URL 受留存保护
  try {
    const dossierRows = db
      .prepare('SELECT item_kind, entity_id, url FROM dossier_items')
      .all() as DbRow[]
    for (const row of dossierRows) {
      const kind = typeof row.item_kind === 'string' ? row.item_kind : ''
      const entityId = typeof row.entity_id === 'string' ? row.entity_id : ''
      if (kind === 'topic' && entityId) {
        result.topicIds.add(entityId)
      } else if (kind === 'saved' && entityId) {
        result.sourceIds.add(entityId)
      }
      addProtectedUrl(result.urls, row.url)
    }
  } catch {
    // 兼容未迁移到 v18 的最小测试库
  }
  // R20: 副驾驶会话引用的议题与文章受留存保护
  try {
    const sessionRows = db
      .prepare('SELECT scope_kind, scope_entity_id, scope_url FROM copilot_sessions')
      .all() as DbRow[]
    for (const row of sessionRows) {
      const scopeKind = typeof row.scope_kind === 'string' ? row.scope_kind : ''
      if (scopeKind === 'topic' && typeof row.scope_entity_id === 'string' && row.scope_entity_id) {
        result.topicIds.add(row.scope_entity_id)
      }
      if (typeof row.scope_url === 'string' && row.scope_url) {
        addProtectedUrl(result.urls, row.scope_url)
      }
    }
  } catch {
    // 兼容未迁移到 v19 的最小测试库
  }
  // R21: 本地周报关联议题受留存保护
  try {
    const reviewRows = db.prepare('SELECT topic_ids_json FROM weekly_reviews').all() as DbRow[]
    for (const row of reviewRows) {
      const raw = typeof row.topic_ids_json === 'string' ? row.topic_ids_json : '[]'
      try {
        const parsed = JSON.parse(raw) as unknown
        if (Array.isArray(parsed)) {
          for (const id of parsed) {
            if (typeof id === 'string' && id) result.topicIds.add(id)
          }
        }
      } catch {
        // 忽略损坏的 topic_ids_json
      }
    }
  } catch {
    // 兼容未迁移到 v20 的最小测试库
  }
  // R23: 人工合并/拆分纠偏（活动记录）与本地导入文档受留存保护
  try {
    const overrideRows = db
      .prepare('SELECT source_id, from_topic_id, to_topic_id FROM topic_curation_overrides WHERE active = 1')
      .all() as DbRow[]
    for (const row of overrideRows) {
      if (typeof row.from_topic_id === 'string' && row.from_topic_id) {
        result.topicIds.add(row.from_topic_id)
      }
      if (typeof row.to_topic_id === 'string' && row.to_topic_id) {
        result.topicIds.add(row.to_topic_id)
      }
      if (typeof row.source_id === 'string' && row.source_id) {
        result.sourceIds.add(row.source_id)
      }
    }
  } catch {
    // 兼容未迁移到 v22 的最小测试库
  }
  try {
    const localDocRows = db.prepare('SELECT doc_url FROM local_imported_docs').all() as DbRow[]
    for (const row of localDocRows) {
      addProtectedUrl(result.urls, row.doc_url)
    }
  } catch {
    // 兼容未迁移到 v22 的最小测试库
  }

  // Expand protected topics -> their linked sources and source URLs
  if (result.topicIds.size > 0) {
    try {
      const stmt = db.prepare(
        'SELECT ts.source_id, s.url FROM topic_sources ts LEFT JOIN sources s ON s.id = ts.source_id WHERE ts.topic_id = ?',
      )
      for (const topicId of result.topicIds) {
        const rows = stmt.all(topicId) as DbRow[]
        for (const row of rows) {
          if (typeof row.source_id === 'string' && row.source_id) {
            result.sourceIds.add(row.source_id)
          }
          addProtectedUrl(result.urls, row.url)
        }
      }
    } catch (error) {
    throw error
    }
  }

  return result
}

function getDbFileBytes(dbPath: string): number {
  return (
    safeFileSize(dbPath) +
    safeFileSize(`${dbPath}-wal`) +
    safeFileSize(`${dbPath}-shm`)
  )
}

export function getStorageStats(options?: {
  db?: DatabaseSync
  userDataDir?: string
  dbPath?: string
}): StorageStats {
  const db = options?.db ?? getDatabase()
  const resolvedUserData = options?.userDataDir ?? app.getPath('userData')
  const dbPath = options?.dbPath ?? (options?.userDataDir ? join(options.userDataDir, 'glassnews.db') : getDatabasePath())

  const dbBytes = safeFileSize(dbPath)
  const walBytes = safeFileSize(`${dbPath}-wal`)
  const shmBytes = safeFileSize(`${dbPath}-shm`)
  const translationCacheBytes = safeFileSize(join(resolvedUserData, 'translations.json'))

  let schemaVersion = 0
  try {
    const row = db
      .prepare("SELECT value FROM schema_meta WHERE key = 'version'")
      .get() as DbRow | undefined
    schemaVersion = Number(row?.value ?? 0)
  } catch {
    schemaVersion = 0
  }

  return {
    dbBytes,
    walBytes,
    shmBytes,
    translationCacheBytes,
    totalBytes: dbBytes + walBytes + shmBytes + translationCacheBytes,
    schemaVersion,
    counts: {
      sources: safeTableCount(db, 'sources'),
      topics: safeTableCount(db, 'topics'),
      articleCache: safeTableCount(db, 'article_cache'),
      debateRuns: safeTableCount(db, 'debate_runs'),
      githubTrackedRepos: safeTableCount(db, 'github_tracked_repos'),
      readItems: safeTableCount(db, 'read_items'),
      swarmRuns: safeTableCount(db, 'swarm_runs'),
      swarmInterviews: safeTableCount(db, 'swarm_interviews'),
    },
    lastPrunedAt: lastPrunedAtMemo,
  }
}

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
    lastPrunedAtMemo = executedAt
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
            `SELECT doc_id FROM search_index_docs
             WHERE (kind = 'source' AND entity_id NOT IN (SELECT id FROM sources))
                OR (kind = 'topic' AND entity_id NOT IN (SELECT id FROM topics))
                OR (kind = 'article' AND entity_id NOT IN (SELECT url_hash FROM article_cache))`,
          )
          .all() as DbRow[]
        const delDoc = db.prepare('DELETE FROM search_index_docs WHERE doc_id = ?')
        const delFts = db.prepare('DELETE FROM search_index_fts WHERE doc_id = ?')
        for (const row of orphanDocs) {
          const docId = String(row.doc_id ?? '')
          if (!docId) continue
          delDoc.run(docId)
          delFts.run(docId)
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
  if (!options?.preview) lastPrunedAtMemo = executedAt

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

/**
 * R21 容量护栏：向量缓存 LRU ≤ 20,000、同步运行记录 ≤ 100、删除墓碑保留 90 天、评论缓存 TTL 与 LRU ≤ 1,500。
 * 表不存在（旧测试库）时静默跳过。
 */
function enforceR21Caps(
  db: DatabaseSync,
  nowMs: number,
): {
  deletedTextEmbeddings?: number
  deletedLocalSyncRuns?: number
  deletedLocalSyncTombstones?: number
  deletedExternalCommentCache?: number
  deletedReadingHistory?: number
} {
  let deletedTextEmbeddings = 0
  let deletedLocalSyncRuns = 0
  let deletedLocalSyncTombstones = 0
  let deletedExternalCommentCache = 0
  let deletedReadingHistory = 0
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='stability_events'").get()) trimDiagnostics(db)
  try {
    const total = Number(
      (db.prepare('SELECT COUNT(*) AS cnt FROM text_embeddings_cache').get() as DbRow | undefined)?.cnt ?? 0,
    )
    if (total > 20_000) {
      deletedTextEmbeddings = Number(
        db
          .prepare(
            `DELETE FROM text_embeddings_cache WHERE text_hash NOT IN (
               SELECT text_hash FROM text_embeddings_cache ORDER BY last_used_at DESC, text_hash DESC LIMIT 20000
             )`,
          )
          .run().changes,
      )
    }
  } catch {
    // 旧测试库可能尚未创建该表
  }
  try {
    const total = Number(
      (db.prepare('SELECT COUNT(*) AS cnt FROM local_sync_runs').get() as DbRow | undefined)?.cnt ?? 0,
    )
    if (total > 100) {
      deletedLocalSyncRuns = Number(
        db
          .prepare(
            `DELETE FROM local_sync_runs WHERE id NOT IN (
               SELECT id FROM local_sync_runs ORDER BY started_at DESC, id DESC LIMIT 100
             )`,
          )
          .run().changes,
      )
    }
  } catch {
    // ignore
  }
  try {
    const cutoffIso = new Date(nowMs - 90 * 86_400_000).toISOString()
    deletedLocalSyncTombstones = Number(
      db.prepare('DELETE FROM local_sync_tombstones WHERE deleted_at < ?').run(cutoffIso).changes,
    )
  } catch {
    // ignore
  }
  try {
    const nowIso = new Date(nowMs).toISOString()
    deletedExternalCommentCache = Number(
      db.prepare('DELETE FROM external_comment_cache WHERE expires_at <= ?').run(nowIso).changes,
    )
    const total = Number(
      (db.prepare('SELECT COUNT(*) AS cnt FROM external_comment_cache').get() as DbRow | undefined)?.cnt ?? 0,
    )
    if (total > 1500) {
      deletedExternalCommentCache += Number(
        db
          .prepare(
            `DELETE FROM external_comment_cache WHERE cache_key NOT IN (
               SELECT cache_key FROM external_comment_cache ORDER BY fetched_at DESC, cache_key DESC LIMIT 1500
             )`,
          )
          .run().changes,
      )
    }
  } catch {
    // 旧测试库可能尚未创建该表
  }
  // R23：最近阅读历史滚动上限 2,000 条（保留最近阅读的记录）
  try {
    const total = Number(
      (db.prepare('SELECT COUNT(*) AS cnt FROM reading_history').get() as DbRow | undefined)?.cnt ?? 0,
    )
    if (total > 2000) {
      deletedReadingHistory = Number(
        db
          .prepare(
            `DELETE FROM reading_history WHERE normalized_url NOT IN (
               SELECT normalized_url FROM reading_history ORDER BY last_read_at DESC, normalized_url DESC LIMIT 2000
             )`,
          )
          .run().changes,
      )
    }
  } catch {
    // 旧测试库可能尚未创建该表
  }
  return {
    deletedTextEmbeddings,
    deletedLocalSyncRuns,
    deletedLocalSyncTombstones,
    deletedExternalCommentCache,
    deletedReadingHistory,
  }
}
