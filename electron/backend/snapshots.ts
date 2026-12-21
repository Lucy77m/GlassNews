import type { BackendChangeRecord, BackendSnapshotRecord } from '../../src/contracts/backend'
import { mergeTopicChanges, topicChangeFingerprint } from '../../src/core/topic-change-identity'
import type { SourceItem } from '../../src/contracts/glassnews'
import { type DbRow } from './database'
import { hash, db } from './source-utils'
import { sourcesForTopic } from './topic-store'

export function avg(items: SourceItem[]): number {
  return items.length
    ? items.reduce(
        (sum, item) => sum + (item.sentiment === 'positive' ? 1 : item.sentiment === 'negative' ? -1 : 0),
        0,
      ) / items.length
    : 0
}

function snapshotFromRow(row: DbRow): BackendSnapshotRecord {
  return {
    id: String(row.id),
    topicId: String(row.topic_id),
    trigger: String(row.trigger) as BackendSnapshotRecord['trigger'],
    createdAt: String(row.created_at),
    heatIndex: Number(row.heat_index),
    temperatureGapScore: Number(row.temperature_gap_score),
    cnSentimentAvg: Number(row.cn_sentiment_avg),
    enSentimentAvg: Number(row.en_sentiment_avg),
    sourceIds: JSON.parse(String(row.source_ids_json)) as string[],
    dominantNarrative: String(row.dominant_narrative),
  }
}

function latestSnapshot(topicId: string): BackendSnapshotRecord | null {
  const row = db()
    .prepare('SELECT * FROM topic_snapshots WHERE topic_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
    .get(topicId) as DbRow | undefined
  return row ? snapshotFromRow(row) : null
}

export function writeSnapshot(topicId: string, trigger: BackendSnapshotRecord['trigger']): void {
  const database = db()
  const topic = database.prepare('SELECT * FROM topics WHERE id = ?').get(topicId) as DbRow | undefined
  if (!topic) return
  const sources = sourcesForTopic(topicId)
  const now = new Date().toISOString()
  const ids = sources.map((source) => source.id).sort()
  const cn = sources.filter((item) => item.region === 'cn')
  const en = sources.filter((item) => item.region === 'en')
  const previous = latestSnapshot(topicId)
  const snapshot: BackendSnapshotRecord = {
    id: `snapshot_${hash(JSON.stringify([topicId, trigger, now, ids, previous?.id]))}`,
    topicId,
    trigger,
    createdAt: now,
    heatIndex: Number(topic.heat_index),
    temperatureGapScore: Number(topic.temperature_gap_score),
    cnSentimentAvg: avg(cn),
    enSentimentAvg: avg(en),
    sourceIds: ids,
    dominantNarrative: String(topic.neutral_summary),
  }
  if (
    previous &&
    previous.heatIndex === snapshot.heatIndex &&
    previous.temperatureGapScore === snapshot.temperatureGapScore &&
    previous.cnSentimentAvg === snapshot.cnSentimentAvg &&
    previous.enSentimentAvg === snapshot.enSentimentAvg &&
    previous.dominantNarrative === snapshot.dominantNarrative &&
    previous.sourceIds.length === ids.length && previous.sourceIds.every((id, index) => id === ids[index])
  ) {
    return
  }

  database
    .prepare(
      'INSERT OR IGNORE INTO topic_snapshots (id, topic_id, trigger, created_at, heat_index, temperature_gap_score, cn_sentiment_avg, en_sentiment_avg, source_ids_json, dominant_narrative) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      snapshot.id,
      topicId,
      trigger,
      now,
      snapshot.heatIndex,
      snapshot.temperatureGapScore,
      snapshot.cnSentimentAvg,
      snapshot.enSentimentAvg,
      JSON.stringify(ids),
      snapshot.dominantNarrative,
    )

  if (!previous || previous.id === snapshot.id) return

  const previousSourceIds = new Set(previous.sourceIds)
  const added = ids.filter((id) => !previousSourceIds.has(id))
  const heatDelta = snapshot.heatIndex - previous.heatIndex
  const gapDelta = snapshot.temperatureGapScore - previous.temperatureGapScore
  const changes: Array<Omit<BackendChangeRecord, 'id'>> = []
  if (added.length) {
    changes.push({
      topicId,
      fromSnapshotId: previous.id,
      toSnapshotId: snapshot.id,
      kind: 'new_sources',
      summary: `新增 ${added.length} 条信源`,
      beforeValue: `${previous.sourceIds.length} 条`,
      afterValue: `${ids.length} 条`,
      magnitude: added.length,
      direction: 'up',
      sourceIds: added,
      evidenceQuality: 'anchored',
      createdAt: now,
    })
  }
  if (heatDelta) {
    changes.push({
      topicId,
      fromSnapshotId: previous.id,
      toSnapshotId: snapshot.id,
      kind: 'volume_shift',
      summary: `热度${heatDelta > 0 ? '上升' : '下降'} ${Math.abs(heatDelta)} 分`,
      beforeValue: String(previous.heatIndex),
      afterValue: String(snapshot.heatIndex),
      magnitude: Math.abs(heatDelta),
      direction: heatDelta > 0 ? 'up' : 'down',
      sourceIds: added,
      evidenceQuality: added.length ? 'anchored' : 'insufficient',
      createdAt: now,
    })
  }
  if (gapDelta) {
    changes.push({
      topicId,
      fromSnapshotId: previous.id,
      toSnapshotId: snapshot.id,
      kind: 'temperature_shift',
      summary: `中英文情绪差${gapDelta > 0 ? '扩大' : '收窄'} ${Math.abs(gapDelta)} 分`,
      beforeValue: String(previous.temperatureGapScore),
      afterValue: String(snapshot.temperatureGapScore),
      magnitude: Math.abs(gapDelta),
      direction: gapDelta > 0 ? 'up' : 'down',
      sourceIds: added,
      evidenceQuality: added.length ? 'anchored' : 'insufficient',
      createdAt: now,
    })
  }
  for (const change of changes) {
    const id = `change_${hash(topicChangeFingerprint(change))}`
    database
      .prepare(
        'INSERT OR IGNORE INTO topic_changes (id, topic_id, from_snapshot_id, to_snapshot_id, kind, summary, before_value, after_value, magnitude, direction, source_ids_json, evidence_quality, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        change.topicId,
        change.fromSnapshotId,
        change.toSnapshotId,
        change.kind,
        change.summary,
        change.beforeValue ?? null,
        change.afterValue ?? null,
        change.magnitude ?? null,
        change.direction ?? null,
        JSON.stringify(change.sourceIds),
        change.evidenceQuality,
        change.createdAt,
      )
  }
}

export function listBackendSnapshots(topicId?: string): BackendSnapshotRecord[] {
  const rows = topicId
    ? db().prepare('SELECT * FROM topic_snapshots WHERE topic_id = ? ORDER BY created_at DESC').all(topicId)
    : db().prepare('SELECT * FROM topic_snapshots ORDER BY created_at DESC').all()
  return (rows as DbRow[]).map(snapshotFromRow)
}

export function listBackendChanges(topicId?: string | string[]): BackendChangeRecord[] {
  let rows: DbRow[]
  if (Array.isArray(topicId)) {
    const ids = topicId.filter((id): id is string => typeof id === 'string' && id.length > 0)
    rows = ids.length
      ? (db().prepare(
          'SELECT * FROM topic_changes WHERE topic_id IN (SELECT value FROM json_each(?)) ORDER BY created_at DESC, id DESC',
        ).all(JSON.stringify(ids)) as DbRow[])
      : []
  } else if (typeof topicId === 'string') {
    rows = db().prepare('SELECT * FROM topic_changes WHERE topic_id = ? ORDER BY created_at DESC, id DESC').all(topicId) as DbRow[]
  } else {
    rows = db().prepare('SELECT * FROM topic_changes ORDER BY created_at DESC, id DESC').all() as DbRow[]
  }
  return mergeTopicChanges(rows.map((row) => ({
    id: String(row.id),
    topicId: String(row.topic_id),
    fromSnapshotId: String(row.from_snapshot_id),
    toSnapshotId: String(row.to_snapshot_id),
    kind: String(row.kind) as BackendChangeRecord['kind'],
    summary: String(row.summary),
    beforeValue: row.before_value ? String(row.before_value) : undefined,
    afterValue: row.after_value ? String(row.after_value) : undefined,
    magnitude: row.magnitude == null ? undefined : Number(row.magnitude),
    direction: row.direction ? (String(row.direction) as BackendChangeRecord['direction']) : undefined,
    sourceIds: JSON.parse(String(row.source_ids_json)) as string[],
    evidenceQuality: String(row.evidence_quality) as BackendChangeRecord['evidenceQuality'],
    createdAt: String(row.created_at),
    readAt: row.read_at ? String(row.read_at) : undefined,
  })))
}
