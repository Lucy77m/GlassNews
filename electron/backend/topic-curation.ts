import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  MergeTopicsInput,
  SplitTopicSourceInput,
  TopicCurationOverride,
  TopicCurationResult,
} from '../../src/contracts/r23'
import { getDatabase, type DbRow } from './database'
import { isMergedAway } from './merged-topics'
import { parseCurationPayload, type CurationPayload, type CurationTopicFields } from './topic-curation-payload'
import { listTopicReferences, topicDependents, type TopicReference } from './topic-dependents'

/** Rolls the transaction back and tells the caller why nothing was changed. */
class CurationRefused extends Error {
  constructor(readonly code: string, readonly blockedBy?: string[]) { super(code) }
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

/** Runs one curation as a unit. Any refusal or failure leaves the workbench as it was. */
function curate(db: DatabaseSync, run: () => TopicCurationResult): TopicCurationResult {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = run()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    if (error instanceof CurationRefused) {
      return { ok: false, error: error.code, ...(error.blockedBy ? { blockedBy: error.blockedBy } : {}) }
    }
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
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
    payload: CurationPayload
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

/** A topic that was merged away counts as gone, even when its history kept the row. */
function topicAvailable(db: DatabaseSync, topicId: string): boolean {
  return topicExists(db, topicId) && !isMergedAway(db, topicId)
}

function sourceExists(db: DatabaseSync, sourceId: string): boolean {
  return Boolean(db.prepare('SELECT id FROM sources WHERE id = ?').get(sourceId))
}

function sourceLinkedTo(db: DatabaseSync, topicId: string, sourceId: string): boolean {
  return Boolean(
    db.prepare('SELECT 1 FROM topic_sources WHERE topic_id = ? AND source_id = ?').get(topicId, sourceId),
  )
}

function hasSources(db: DatabaseSync, topicId: string): boolean {
  return Boolean(db.prepare('SELECT 1 FROM topic_sources WHERE topic_id = ? LIMIT 1').get(topicId))
}

/**
 * Removes a topic that lost its last source. Deleting the row would cascade into analyses, observations and
 * revisions, so a topic that still owns any of them is kept and its record names are returned.
 */
function deleteEmptyTopic(db: DatabaseSync, topicId: string, references?: TopicReference[]): string[] {
  if (hasSources(db, topicId)) return []
  const dependents = topicDependents(db, topicId, references)
  if (dependents.length === 0) db.prepare('DELETE FROM topics WHERE id = ?').run(topicId)
  return dependents
}

function readTopicFields(db: DatabaseSync, topicId: string): CurationTopicFields {
  const row = db.prepare('SELECT headline, neutral_summary, domain_theme, category, tags_json FROM topics WHERE id = ?').get(topicId) as DbRow
  return {
    headline: String(row.headline ?? ''),
    neutralSummary: String(row.neutral_summary ?? ''),
    tagsJson: String(row.tags_json ?? '[]'),
    ...(row.domain_theme == null ? {} : { domainTheme: String(row.domain_theme) }),
    ...(row.category == null ? {} : { category: String(row.category) }),
  }
}

function insertTopic(db: DatabaseSync, topicId: string, fields: CurationTopicFields, nowIso: string): void {
  db.prepare(
    `INSERT INTO topics (id, headline, neutral_summary, domain_theme, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
     VALUES (?, ?, ?, ?, ?, 0, 0, '', '[]', 0, EXISTS (SELECT 1 FROM swarm_runs WHERE topic_id = ? AND status IN ('completed', 'aborted')), ?, ?)`,
  ).run(topicId, fields.headline, fields.neutralSummary ?? '', fields.domainTheme ?? null, fields.tagsJson ?? '[]', topicId, nowIso, fields.category ?? null)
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
 * - merge：from 恒并入 to；to 之后又被并走时继续往下找。
 */
export function resolveCurationTopicId(
  db: DatabaseSync,
  topicId: string,
  sourceId: string,
): string | null {
  let current = topicId
  try {
    const split = db.prepare(
      `SELECT to_topic_id FROM topic_curation_overrides
       WHERE kind = 'split' AND active = 1 AND source_id = ? AND from_topic_id = ? LIMIT 1`,
    )
    const merge = db.prepare(
      `SELECT to_topic_id FROM topic_curation_overrides
       WHERE kind = 'merge' AND active = 1 AND from_topic_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    const seen = new Set([topicId])
    for (;;) {
      const next = split.get(sourceId, current) ?? merge.get(current)
      const target = next ? String(next.to_topic_id) : ''
      if (!target || seen.has(target)) break
      seen.add(target)
      current = target
    }
  } catch {
    return null
  }
  return current === topicId ? null : current
}

/** 人工把 `sourceTopicId` 整体并入 `targetTopicId`（事务性，可撤销）。原专题有历史时保留它和它的全部记录。 */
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
  if (!topicAvailable(db, sourceTopicId) || !topicAvailable(db, targetTopicId)) {
    return { ok: false, error: 'topic_not_found' }
  }
  // The target already leads back to this topic, so the two merges would undo each other on every recluster.
  if (resolveCurationTopicId(db, targetTopicId, '') === sourceTopicId) return { ok: false, error: 'curation_conflict' }
  return curate(db, () => {
    const linked = (db.prepare('SELECT source_id FROM topic_sources WHERE topic_id = ?').all(sourceTopicId) as DbRow[])
      .map((row) => String(row.source_id ?? ''))
      .filter(Boolean)
    // Sources the target already had stay there when the merge is undone.
    const shared = new Set(linked.filter((sourceId) => sourceLinkedTo(db, targetTopicId, sourceId)))
    const moved = linked.filter((sourceId) => !shared.has(sourceId))
    const topic = readTopicFields(db, sourceTopicId)
    for (const sourceId of linked) moveSource(db, sourceTopicId, targetTopicId, sourceId)
    const history = deleteEmptyTopic(db, sourceTopicId)
    const id = insertOverride(db, {
      kind: 'merge',
      sourceId: null,
      fromTopicId: sourceTopicId,
      toTopicId: targetTopicId,
      reason: clampText(input?.reason, 300),
      nowIso,
      payload: { movedSourceIds: moved, sharedSourceIds: [...shared], topic },
    })
    const override = listTopicCurationOverrides(db).find((item) => item.id === id)
    return { ok: true, override, topicId: targetTopicId, ...(history.length ? { keptTopicId: sourceTopicId } : {}) }
  })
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
  return curate(db, () => {
    if (!sourceLinkedTo(db, topicId, sourceId)) throw new CurationRefused('source_not_in_topic')
    const sourceRow = db.prepare('SELECT title FROM sources WHERE id = ?').get(sourceId) as DbRow | undefined
    const topicRow = db.prepare('SELECT category FROM topics WHERE id = ?').get(topicId) as DbRow | undefined
    const newTopicId = `topic-split-${randomUUID()}`
    const headline = clampText(input?.newHeadline, 300) || clampText(sourceRow?.title, 300) || '拆分议题'
    insertTopic(db, newTopicId, { headline, ...(topicRow?.category == null ? {} : { category: String(topicRow.category) }) }, nowIso)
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
    const override = listTopicCurationOverrides(db).find((item) => item.id === id)
    return { ok: true, override, topicId: newTopicId, createdTopicId: newTopicId }
  })
}

function revertSplit(db: DatabaseSync, override: TopicCurationOverride): void {
  const sourceId = override.sourceId ?? ''
  if (sourceId && sourceExists(db, sourceId) && !sourceLinkedTo(db, override.fromTopicId, sourceId)) {
    if (!topicExists(db, override.fromTopicId) || !sourceLinkedTo(db, override.toTopicId, sourceId)) {
      throw new CurationRefused('curation_conflict')
    }
    moveSource(db, override.toTopicId, override.fromTopicId, sourceId)
  }
  const blockedBy = deleteEmptyTopic(db, override.toTopicId)
  if (blockedBy.length) throw new CurationRefused('topic_has_history', blockedBy)
}

function revertMerge(db: DatabaseSync, override: TopicCurationOverride, row: DbRow, nowIso: string): void {
  const payload = parseCurationPayload(row.payload_json)
  if (!payload?.movedSourceIds) throw new CurationRefused('curation_evidence_missing')
  const { fromTopicId, toTopicId } = override
  const surviving = (ids: string[] = []) => ids.filter((sourceId) => sourceExists(db, sourceId))
  const moved = surviving(payload.movedSourceIds)
  const shared = surviving(payload.sharedSourceIds)
  // A later merge or split took a source further. That one has to be undone first.
  const misplaced = moved.some((sourceId) => !sourceLinkedTo(db, toTopicId, sourceId) && !sourceLinkedTo(db, fromTopicId, sourceId))
  if (misplaced) throw new CurationRefused('curation_conflict')

  if (!topicExists(db, fromTopicId) && (payload.topic || moved.length || shared.length)) {
    const firstSource = moved[0] ?? shared[0]
    const title = firstSource && db.prepare('SELECT title FROM sources WHERE id = ?').get(firstSource)?.title
    const category = db.prepare('SELECT category FROM topics WHERE id = ?').get(toTopicId)?.category
    insertTopic(db, fromTopicId, payload.topic ?? {
      headline: clampText(title, 300) || '恢复议题',
      ...(category == null ? {} : { category: String(category) }),
    }, nowIso)
  }
  for (const sourceId of moved) moveSource(db, toTopicId, fromTopicId, sourceId)
  const attach = db.prepare('INSERT OR IGNORE INTO topic_sources (topic_id, source_id) VALUES (?, ?)')
  for (const sourceId of shared) attach.run(fromTopicId, sourceId)
}

/**
 * 撤销一条人工纠偏：split 把来源归还原 topic 并清理新建 topic；merge 只把当时移走的来源搬回原 topic。
 * 依据缺失、归属已被后续纠偏改变或会删掉历史记录时返回原因，纠偏保持生效且不写入任何数据。
 */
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
  return curate(db, () => {
    if (override.kind === 'split') revertSplit(db, override)
    else revertMerge(db, override, row, nowIso)
    db.prepare('UPDATE topic_curation_overrides SET active = 0, reverted_at = ? WHERE id = ?').run(nowIso, id)
    const updated = db.prepare('SELECT * FROM topic_curation_overrides WHERE id = ?').get(id) as DbRow
    return { ok: true, override: rowToOverride(updated) }
  })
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
    rows = db.prepare('SELECT * FROM topic_curation_overrides WHERE active = 1 ORDER BY created_at, rowid').all() as DbRow[]
  } catch {
    return 0
  }
  const references = rows.length ? listTopicReferences(db) : []
  for (const row of rows) {
    const override = rowToOverride(row)
    try {
      if (override.kind === 'merge') {
        if (!topicExists(db, override.toTopicId)) continue
        const payload = parseCurationPayload(row.payload_json)
        for (const sourceId of [...payload?.movedSourceIds ?? [], ...payload?.sharedSourceIds ?? []]) {
          if (sourceLinkedTo(db, override.fromTopicId, sourceId)) {
            moveSource(db, override.fromTopicId, override.toTopicId, sourceId)
            applied += 1
          }
        }
        deleteEmptyTopic(db, override.fromTopicId, references)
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
