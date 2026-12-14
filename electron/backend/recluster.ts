import type { DatabaseSync } from 'node:sqlite'
import type { ReclusterRecentOptions, ReclusterRecentResult } from '../../src/contracts/r9'
import { db, resolveSensitivityThreshold, savePublisherBatch, sourceFromRow } from './source-utils'
import { clusterMatchSource, ensureTopicForSource, loadMatchCandidates, updateMetrics } from './topic-store'
import { collectProtectedEntities } from './storage-maintenance'
import { rebuildSearchIndex } from './search-index'

function protectedTopics(database: DatabaseSync) {
  const { topicIds } = collectProtectedEntities(database)
  for (const { topic_id } of database.prepare("SELECT DISTINCT topic_id FROM topic_snapshots WHERE trigger = 'manual'").iterate()) {
    if (typeof topic_id === 'string') topicIds.add(topic_id)
  }
  for (const { value } of database.prepare(`
    SELECT DISTINCT entry.value FROM daily_briefings AS briefing, json_tree(briefing.payload_json) AS entry
    WHERE entry.key = 'topicId' AND entry.type = 'text'
  `).iterate()) {
    if (typeof value === 'string') topicIds.add(value)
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

      const unlink = database.prepare('DELETE FROM topic_sources WHERE source_id = ?')
      for (const id of moving.keys()) unlink.run(id)
      const deleteEmptyTopic = database.prepare('DELETE FROM topics WHERE id = ? AND NOT EXISTS (SELECT 1 FROM topic_sources WHERE topic_id = ?)')
      for (const id of affectedTopics) deleteEmptyTopic.run(id, id)

      const candidates = loadMatchCandidates(windowHours, started, protectedIds)
      const attach = database.prepare('INSERT OR IGNORE INTO topic_sources (topic_id, source_id) VALUES (?, ?)')
      for (const source of moving.values()) {
        const id = ensureTopicForSource(source, sensitivity, candidates)
        attach.run(id, source.id)
        candidates.appendSource(id, clusterMatchSource(source))
        affectedTopics.add(id)
      }
      for (const id of affectedTopics) {
        if (!protectedIds.has(id)) updateMetrics(id)
      }
      const topicsAfter = count()
      const rebuiltSearchDocs = rebuildSearchIndex(database).totalDocs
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
