import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  MergeTopicsInput,
  SplitTopicSourceInput,
  TopicCurationOverride,
  TopicCurationResult,
} from '../../src/contracts/r23'
import { getDatabase, type DbRow } from './database'

interface OverridePayload {
  movedSourceIds?: string[]
}

function clampText(value: unknown, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen)
}

function rowToOverride(row: DbRow): TopicCurationOverride {
  const override: TopicCurationOverride = {
    id: String(row.id ?? ''),
    kind: row.kind === 'split' ? 'split' : 'merge',
    fromTopicId: String(row.from_topic_id ?? ''),
    toTopicId: String(row.to_topic_id ?? ''),
    reason: String(row.reason ?? ''),
    active: Number(row.active ?? 0) === 1,
    createdAt: String(row.created_at ?? ''),
  }
  if (row.source_id != null && String(row.source_id).trim()) {
    override.sourceId = String(row.source_id)
  }
  if (row.reverted_at != null && String(row.reverted_at).trim()) {
    override.revertedAt = String(row.reverted_at)
  }
  return override
}

function readPayload(row: DbRow): OverridePayload {
  try {
    const parsed = JSON.parse(String(row.payload_json ?? '{}'))
    if (parsed && typeof parsed === 'object') return parsed as OverridePayload
  } catch {
    // ignore malformed payload
  }
  return {}
}

function tableExistsColumnSupport(db: DatabaseSync): boolean {
  try {
    const cols = db.prepare('PRAGMA table_info(topic_curation_overrides)').all() as DbRow[]
    return cols.some((col) => String(col.name) === 'payload_json')
  } catch {
    return false
  }
}

function insertOverride(
  db: DatabaseSync,
  values: {
    kind: 'merge' | 'split'
    sourceId: string | null
    fromTopicId: string
    toTopicId: string
    reason: string
    nowIso: string
    payload: OverridePayload
  },
): string {
  const id = `cur-${randomUUID()}`
  const hasPayload = tableExistsColumnSupport(db)
  if (hasPayload) {
    db.prepare(
      `INSERT INTO topic_curation_overrides (id, kind, source_id, from_topic_id, to_topic_id, reason, active, created_at, reverted_at, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, NULL, ?)`,
    ).run(
      id,
      values.kind,
      values.sourceId,
      values.fromTopicId,
      values.toTopicId,
      values.reason,
      values.nowIso,
      JSON.stringify(values.payload),
    )
  } else {
    db.prepare(
      `INSERT INTO topic_curation_overrides (id, kind, source_id, from_topic_id, to_topic_id, reason, active, created_at, reverted_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, NULL)`,
    ).run(id, values.kind, values.sourceId, values.fromTopicId, values.toTopicId, values.reason, values.nowIso)
  }
  return id
}

function topicExists(db: DatabaseSync, topicId: string): boolean {
  return Boolean(db.prepare('SELECT id FROM topics WHERE id = ?').get(topicId))
}

function sourceExists(db: DatabaseSync, sourceId: string): boolean {
  return Boolean(db.prepare('SELECT id FROM sources WHERE id = ?').get(sourceId))
}

function sourceLinkedTo(db: DatabaseSync, topicId: string, sourceId: string): boolean {
  return Boolean(
    db.prepare('SELECT 1 FROM topic_sources WHERE topic_id = ? AND source_id = ?').get(topicId, sourceId),
  )
}

function deleteEmptyTopic(db: DatabaseSync, topicId: string): void {
  db.prepare(
    'DELETE FROM topics WHERE id = ? AND NOT EXISTS (SELECT 1 FROM topic_sources WHERE topic_id = ?)',
  ).run(topicId, topicId)
}

function moveSource(db: DatabaseSync, fromTopicId: string, toTopicId: string, sourceId: string): void {
  db.prepare('DELETE FROM topic_sources WHERE topic_id = ? AND source_id = ?').run(fromTopicId, sourceId)
  db.prepare('INSERT OR IGNORE INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run(toTopicId, sourceId)
}

/** 列出全部人工合并/拆分纠偏记录（含已撤销）。 */
export function listTopicCurationOverrides(dbInstance?: DatabaseSync): TopicCurationOverride[] {
  const db = dbInstance ?? getDatabase()
  try {
    const rows = db
      .prepare('SELECT * FROM topic_curation_overrides ORDER BY created_at DESC')
      .all() as DbRow[]
    return rows.map(rowToOverride)
  } catch {
    return []
  }
}

/**
 * 给出某 topic/source 在人工纠偏下应归属的 topic。
 * - split：source 从 from 拆出后恒归 to；
 * - merge：from 恒并入 to。
 */
export function resolveCurationTopicId(
  db: DatabaseSync,
  topicId: string,
  sourceId: string,
): string | null {
  try {
    const split = db
      .prepare(
        `SELECT to_topic_id FROM topic_curation_overrides
         WHERE kind = 'split' AND active = 1 AND source_id = ? AND from_topic_id = ? LIMIT 1`,
      )
      .get(sourceId, topicId) as DbRow | undefined
    if (split) return String(split.to_topic_id)
    const merge = db
      .prepare(
        `SELECT to_topic_id FROM topic_curation_overrides
         WHERE kind = 'merge' AND active = 1 AND from_topic_id = ? LIMIT 1`,
      )
      .get(topicId) as DbRow | undefined
    if (merge) return String(merge.to_topic_id)
  } catch {
    return null
  }
  return null
}

/** 人工把 `sourceTopicId` 整体并入 `targetTopicId`（事务性，可撤销）。 */
export function mergeTopics(
  dbInstance: DatabaseSync | undefined,
  input: MergeTopicsInput,
  nowIso: string = new Date().toISOString(),
): TopicCurationResult {
  const db = dbInstance ?? getDatabase()
  const sourceTopicId = clampText(input?.sourceTopicId, 120)
  const targetTopicId = clampText(input?.targetTopicId, 120)
  if (!sourceTopicId || !targetTopicId || sourceTopicId === targetTopicId) {
    return { ok: false, error: 'invalid_topic_merge' }
  }
  if (!topicExists(db, sourceTopicId) || !topicExists(db, targetTopicId)) {
    return { ok: false, error: 'topic_not_found' }
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    const moved = (db.prepare('SELECT source_id FROM topic_sources WHERE topic_id = ?').all(sourceTopicId) as DbRow[])
      .map((row) => String(row.source_id ?? ''))
      .filter(Boolean)
    const attach = db.prepare('INSERT OR IGNORE INTO topic_sources (topic_id, source_id) VALUES (?, ?)')
    for (const sourceId of moved) attach.run(targetTopicId, sourceId)
    db.prepare('DELETE FROM topic_sources WHERE topic_id = ?').run(sourceTopicId)
    deleteEmptyTopic(db, sourceTopicId)
    const id = insertOverride(db, {
      kind: 'merge',
      sourceId: null,
      fromTopicId: sourceTopicId,
      toTopicId: targetTopicId,
      reason: clampText(input?.reason, 300),
      nowIso,
      payload: { movedSourceIds: moved },
    })
    db.exec('COMMIT')
    const override = listTopicCurationOverrides(db).find((item) => item.id === id)
    return { ok: true, override, topicId: targetTopicId }
  } catch (error) {
    db.exec('ROLLBACK')
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** 人工把某来源从 topic 拆出到新 topic（事务性，可撤销）。 */
export function splitTopicSource(
  dbInstance: DatabaseSync | undefined,
  input: SplitTopicSourceInput,
  nowIso: string = new Date().toISOString(),
): TopicCurationResult {
  const db = dbInstance ?? getDatabase()
  const topicId = clampText(input?.topicId, 120)
  const sourceId = clampText(input?.sourceId, 120)
  if (!topicId || !sourceId) return { ok: false, error: 'invalid_topic_split' }
  if (!topicExists(db, topicId)) return { ok: false, error: 'topic_not_found' }
  if (!sourceExists(db, sourceId)) return { ok: false, error: 'source_not_found' }
  db.exec('BEGIN IMMEDIATE')
  try {
    const sourceRow = db.prepare('SELECT title FROM sources WHERE id = ?').get(sourceId) as DbRow | undefined
    const topicRow = db.prepare('SELECT category FROM topics WHERE id = ?').get(topicId) as DbRow | undefined
    const newTopicId = `topic-split-${randomUUID()}`
    const headline = clampText(input?.newHeadline, 300) || clampText(sourceRow?.title, 300) || '拆分议题'
    db.prepare(
      `INSERT INTO topics (id, headline, neutral_summary, domain_theme, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
       VALUES (?, ?, '', NULL, '[]', 0, 0, '', '[]', 0, 0, ?, ?)`,
    ).run(newTopicId, headline, nowIso, topicRow?.category == null ? null : String(topicRow.category))
    moveSource(db, topicId, newTopicId, sourceId)
    const id = insertOverride(db, {
      kind: 'split',
      sourceId,
      fromTopicId: topicId,
      toTopicId: newTopicId,
      reason: '',
      nowIso,
      payload: {},
    })
    db.exec('COMMIT')
    const override = listTopicCurationOverrides(db).find((item) => item.id === id)
    return { ok: true, override, topicId: newTopicId, createdTopicId: newTopicId }
  } catch (error) {
    db.exec('ROLLBACK')
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** 撤销一条人工纠偏：split 把来源归还原 topic 并清理新建 topic；merge 尽力把来源搬回原 topic。 */
export function revertTopicCuration(
  dbInstance: DatabaseSync | undefined,
  overrideId: string,
  nowIso: string = new Date().toISOString(),
): TopicCurationResult {
  const db = dbInstance ?? getDatabase()
  const id = clampText(overrideId, 120)
  if (!id) return { ok: false, error: 'invalid_override_id' }
  const row = db.prepare('SELECT * FROM topic_curation_overrides WHERE id = ?').get(id) as DbRow | undefined
  if (!row) return { ok: false, error: 'override_not_found' }
  const override = rowToOverride(row)
  if (!override.active) return { ok: false, error: 'override_not_active' }
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare('UPDATE topic_curation_overrides SET active = 0, reverted_at = ? WHERE id = ?').run(nowIso, id)
    if (override.kind === 'split') {
      const sourceId = override.sourceId ?? ''
      if (sourceId && topicExists(db, override.fromTopicId)) {
        moveSource(db, override.toTopicId, override.fromTopicId, sourceId)
      }
      deleteEmptyTopic(db, override.toTopicId)
    } else {
      const movedSourceIds = readPayload(row).movedSourceIds ?? []
      if (topicExists(db, override.toTopicId)) {
        if (!topicExists(db, override.fromTopicId)) {
          const toRow = db.prepare('SELECT category FROM topics WHERE id = ?').get(override.toTopicId) as DbRow | undefined
          db.prepare(
            `INSERT INTO topics (id, headline, neutral_summary, domain_theme, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
             VALUES (?, ?, '', NULL, '[]', 0, 0, '', '[]', 0, 0, ?, ?)`,
          ).run(override.fromTopicId, '恢复议题', nowIso, toRow?.category == null ? null : String(toRow.category))
        }
        for (const sourceId of movedSourceIds) {
          if (sourceLinkedTo(db, override.toTopicId, sourceId)) {
            moveSource(db, override.toTopicId, override.fromTopicId, sourceId)
          }
        }
      }
    }
    db.exec('COMMIT')
    const updated = db.prepare('SELECT * FROM topic_curation_overrides WHERE id = ?').get(id) as DbRow
    return { ok: true, override: rowToOverride(updated) }
  } catch (error) {
    db.exec('ROLLBACK')
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * 在聚类重算后强制保真所有活动纠偏（不开启新事务，供 recluster 内部调用）。
 * 返回重新应用的动作数。
 */
export function applyActiveCurationOverrides(dbInstance?: DatabaseSync): number {
  const db = dbInstance ?? getDatabase()
  let applied = 0
  let rows: DbRow[]
  try {
    rows = db.prepare('SELECT * FROM topic_curation_overrides WHERE active = 1').all() as DbRow[]
  } catch {
    return 0
  }
  for (const row of rows) {
    const override = rowToOverride(row)
    try {
      if (override.kind === 'merge') {
        if (!topicExists(db, override.toTopicId)) continue
        const movedSourceIds = readPayload(row).movedSourceIds ?? []
        for (const sourceId of movedSourceIds) {
          if (sourceLinkedTo(db, override.fromTopicId, sourceId)) {
            moveSource(db, override.fromTopicId, override.toTopicId, sourceId)
            applied += 1
          }
        }
        deleteEmptyTopic(db, override.fromTopicId)
      } else if (override.kind === 'split') {
        const sourceId = override.sourceId ?? ''
        if (!sourceId || !sourceExists(db, sourceId) || !topicExists(db, override.toTopicId)) continue
        if (sourceLinkedTo(db, override.fromTopicId, sourceId)) {
          moveSource(db, override.fromTopicId, override.toTopicId, sourceId)
          applied += 1
        }
      }
    } catch {
      // 保真单条失败不阻断其余纠偏
    }
  }
  return applied
}
