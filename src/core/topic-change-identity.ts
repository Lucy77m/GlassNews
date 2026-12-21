import type { TopicChange } from '../contracts/workspace'

type Transition = Omit<TopicChange, 'id' | 'fromSnapshotId' | 'toSnapshotId'>

function metric(kind: TopicChange['kind'], value?: string): string | undefined {
  if (typeof value !== 'string' || (kind !== 'new_sources' && kind !== 'source_removed')) return value
  // The renderer localizes source counts; SQLite stores them as e.g. "2 条".
  return value.trim().match(/^(\d+)\s*(?:items?|条|個のアイテム|개\s*항목)?$/i)?.[1] ?? value
}

/** Identifies an occurrence, not a topic or a translated sentence. Producer/snapshot IDs are not evidence. */
export function topicChangeFingerprint(c: Transition): string {
  const ids = [...new Set(c.sourceIds)].sort()
  const before = metric(c.kind, c.beforeValue)
  const after = metric(c.kind, c.afterValue)
  const narrativeOnly = before == null && after == null && !ids.length
  const time = Date.parse(c.createdAt)
  return JSON.stringify([c.topicId, Number.isFinite(time) ? time : c.createdAt, c.kind, before, after,
    c.magnitude, c.direction, ids, narrativeOnly ? c.summary : null])
}

/** Keep the first producer's ID for actions, but never turn a read alias back into an unread item. */
export function mergeTopicChanges(rows: readonly TopicChange[], receipts?: Readonly<Record<string, string>>): TopicChange[] {
  const unique = new Map<string, TopicChange>()
  for (const row of rows) {
    const key = topicChangeFingerprint(row)
    const prior = unique.get(key)
    const receipt = receipts && Object.hasOwn(receipts, row.id) ? receipts[row.id] : undefined
    const readAt = row.readAt || receipt
    if (!prior) unique.set(key, readAt && !row.readAt ? { ...row, readAt } : row)
    else if (readAt && !prior.readAt) unique.set(key, { ...prior, readAt })
  }
  return [...unique.values()]
}
