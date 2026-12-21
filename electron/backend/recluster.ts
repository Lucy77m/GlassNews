import type { DatabaseSync } from 'node:sqlite'
import type { ReclusterRecentOptions, ReclusterRecentResult } from '../../src/contracts/r9'
import { db, resolveSensitivityThreshold, savePublisherBatch, sourceFromRow } from './source-utils'
import { clusterMatchSource, loadMatchCandidates, prepareTopicAssignment, reconcileEmbeddingReranks, topicIdBatches, TOPIC_WRITE_BATCH_SIZE, updateTopicMetricsBatch, type EmbeddingReconcileOptions } from './topic-store'
import { collectProtectedEntities } from './storage-maintenance'
import { refreshSearchAfterRecluster } from './search-rebuild'
import { applyActiveCurationOverrides } from './topic-curation'
import { tryAcquireSyncLease } from '../sync-coordinator'

function protectedTopics(database: DatabaseSync) {
  const { topicIds } = collectProtectedEntities(database)
  for (const row of database.prepare(`
    SELECT topic_id FROM progress_receipts
    UNION SELECT topic_id FROM evidence_exclusions
    UNION SELECT topic_id FROM topic_rumor_state WHERE user_override_state IS NOT NULL
    UNION SELECT entity_id AS topic_id FROM dossier_items WHERE item_kind = 'topic'
  `).all()) {
    topicIds.add(String(row.topic_id))
  }
  return topicIds
}

export function reclusterRecentTopics(options: ReclusterRecentOptions = {}): ReclusterRecentResult {
  const started = Date.now()
  const requestedHours = options.windowHours ?? 72
  const windowHours = Number.isFinite(requestedHours) ? Math.max(1, Math.min(72, Math.floor(requestedHours))) : 72
  const sensitivity = resolveSensitivityThreshold(options.clusterSensitivity)
  const empty = {
    ok: false, windowHours, scannedSources: 0, topicsBefore: 0,
    topicsAfter: 0, mergedTopics: 0, protectedTopics: 0,
  }
  try {
    const database = db()
    const since = new Date(started - windowHours * 3_600_000).toISOString()
    const countTopics = database.prepare('SELECT COUNT(*) AS total FROM topics')
    const count = () => Number(countTopics.get()?.total ?? 0)
    return savePublisherBatch(() => {
      const protectedIds = protectedTopics(database)
      const topicsBefore = count()
      const rows = database.prepare(`
        SELECT s.*, ts.topic_id FROM sources AS s
        INNER JOIN topic_sources AS ts ON ts.source_id = s.id
        WHERE s.published_at >= ?
        ORDER BY s.published_at, s.id, ts.topic_id
      `).all(since)
      const protectedSources = new Set(rows.filter((row) => protectedIds.has(String(row.topic_id))).map((row) => String(row.id)))
      const moving = new Map<string, ReturnType<typeof sourceFromRow>>()
      const affectedTopics = new Set<string>()
      for (const row of rows) {
        const sourceId = String(row.id)
        if (protectedSources.has(sourceId)) continue
        affectedTopics.add(String(row.topic_id))
        if (!moving.has(sourceId)) moving.set(sourceId, sourceFromRow(row))
      }

      const unlink = database.prepare('DELETE FROM topic_sources WHERE source_id IN (SELECT value FROM json_each(?))')
      for (const batch of topicIdBatches(moving.keys())) unlink.run(JSON.stringify(batch))
      const deleteEmptyTopics = database.prepare(`DELETE FROM topics WHERE id IN (SELECT value FROM json_each(?))
        AND NOT EXISTS (SELECT 1 FROM topic_sources WHERE topic_id = topics.id)`)
      for (const batch of topicIdBatches(affectedTopics)) deleteEmptyTopics.run(JSON.stringify(batch))

      const candidates = loadMatchCandidates(windowHours, started, protectedIds)
      // 确定性入库排序：按发布时间升序、来源 ID 字典序重放，消除数据库连接顺序/并发批次差异。
      const ordered = [...moving.values()].sort((a, b) => {
        const delta = Date.parse(a.publishedAt) - Date.parse(b.publishedAt)
        return (Number.isFinite(delta) ? delta : 0) || a.id.localeCompare(b.id)
      })
      const attach = database.prepare(`INSERT OR IGNORE INTO topic_sources (topic_id, source_id)
        SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?) ORDER BY key`)
      const assign = prepareTopicAssignment(database)
      const links: Array<[string, string]> = []
      for (const source of ordered) {
        const id = assign(source, sensitivity, candidates)
        links.push([id, source.id])
        candidates.appendSource(id, clusterMatchSource(source))
        affectedTopics.add(id)
        // Scoring remains serial and immediately updates the in-memory index.
        // Only write the resolved memberships in batches inside the same transaction.
        if (links.length === TOPIC_WRITE_BATCH_SIZE) attach.run(JSON.stringify(links.splice(0)))
      }
      if (links.length) attach.run(JSON.stringify(links))
      updateTopicMetricsBatch(database, [...affectedTopics].filter((id) => !protectedIds.has(id)))
      // 重算后强制保真人工合并/拆分纠偏，避免被自动聚类覆盖。
      applyActiveCurationOverrides(database)
      const topicsAfter = count()
      const rebuiltSearchDocs = refreshSearchAfterRecluster(database).totalDocs
      return {
        ok: true, windowHours, scannedSources: moving.size, topicsBefore, topicsAfter,
        mergedTopics: Math.max(0, topicsBefore - topicsAfter), protectedTopics: protectedIds.size,
        durationMs: Date.now() - started, rebuiltSearchDocs,
      }
    })
  } catch (error) {
    console.warn('Local topic reclustering failed', error)
    return { ...empty, durationMs: Date.now() - started, error: '本地热点重算失败，已有数据已保留。' }
  }
}

/**
 * R26：在确定性同步重算之后，可选地对灰区来源执行 Embedding 重排。
 * 默认关闭时与 `reclusterRecentTopics` 完全一致（零网络、零结果变化）。
 */
export async function reclusterRecentTopicsWithEmbedding(
  options: ReclusterRecentOptions & { embeddingRerank?: EmbeddingReconcileOptions } = {},
): Promise<ReclusterRecentResult> {
  const requestedHours = options.windowHours ?? 72
  const windowHours = Number.isFinite(requestedHours) ? Math.max(1, Math.min(72, Math.floor(requestedHours))) : 72
  const release = tryAcquireSyncLease('recluster')
  if (!release) {
    return {
      ok: false, windowHours, scannedSources: 0, topicsBefore: 0,
      topicsAfter: 0, mergedTopics: 0, protectedTopics: 0, durationMs: 0,
      error: '已有重算任务进行中，请稍后重试。',
    }
  }
  try {
    const result = reclusterRecentTopics(options)
    if (!result.ok) return result
    try {
      const database = db()
      const since = new Date(Date.now() - result.windowHours * 3_600_000).toISOString()
      const protectedIds = protectedTopics(database)
      const sourceIds = (database.prepare(`
        SELECT s.id, ts.topic_id FROM sources AS s
        INNER JOIN topic_sources AS ts ON ts.source_id = s.id
        WHERE s.published_at >= ?
        ORDER BY s.published_at, s.id, ts.topic_id
      `).all(since) as Array<{ id: string; topic_id: string }>)
        .filter((row) => !protectedIds.has(String(row.topic_id)))
        .map((row) => String(row.id))
      await reconcileEmbeddingReranks([...new Set(sourceIds)], {
        ...options.embeddingRerank,
        candidates: options.embeddingRerank?.candidates,
      })
    } catch (error) {
      // 可选增强失败静默回退：同步重算结果保持不变。
      void error
    }
    return result
  } finally {
    release()
  }
}
