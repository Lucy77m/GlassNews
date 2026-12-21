import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { DailyBriefing, DailyBriefingQuery } from '../../src/contracts/r8'

/** Only these literal predicates enter SQL; category/ids always use bound values. */
export function briefingScope(query: Pick<DailyBriefingQuery, 'category' | 'includeBroadAi' | 'topicIds'>) {
  const category = query.category ?? 'all'
  if (category === 'all') return null
  let predicate: string
  let params: string[] = []
  if (category === 'ai') {
    predicate = query.includeBroadAi === true ? "ai_circle_tier IN ('core','broad')" : "ai_circle_tier = 'core'"
  } else if (typeof category === 'string' && category.startsWith('custom:') && category.length <= 180) {
    const ids = query.topicIds ?? []
    if (!Array.isArray(ids) || ids.length > 10000 || ids.some(id => typeof id !== 'string' || id.length > 256)) throw new Error('简报分类不完整')
    predicate = 'id IN (SELECT value FROM json_each(?))'
    params = [JSON.stringify([...new Set(ids)])]
  } else if (['hot','tech','finance','society','culture','sports'].includes(category)) {
    predicate = 'category = ?'
    params = [category]
  } else {
    throw new Error('无效的简报分类')
  }
  return {
    key: category === 'ai' && query.includeBroadAi === true ? 'ai+broad' : category,
    cte: `WITH scope_topics AS (SELECT id FROM topics WHERE ${predicate})`,
    params,
  }
}

// Category editions are previews, not durable daily editions. Export the displayed bytes'
// source snapshot rather than re-reading the unfiltered date or rerunning against newer feeds.
const previews = new WeakMap<DatabaseSync, Map<string, DailyBriefing>>()

export function registerBriefingPreview(db: DatabaseSync, briefing: DailyBriefing): DailyBriefing {
  let cache = previews.get(db)
  if (!cache) { cache = new Map(); previews.set(db, cache) }
  const result = { ...briefing, previewRef: randomUUID() }
  cache.set(result.previewRef, result)
  if (cache.size > 12) cache.delete(cache.keys().next().value!)
  return result
}

export function readBriefingPreview(db: DatabaseSync, dateKey: string | undefined, ref: string): DailyBriefing | null {
  const item = previews.get(db)?.get(ref)
  return item && item.dateKey === dateKey ? item : null
}
