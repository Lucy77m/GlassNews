import type { DatabaseSync } from 'node:sqlite'
import type { SourceItem } from '../../src/contracts/glassnews'
import { isCurationSourceKey } from '../../src/core/personal-curation-key-pure'

type IdentifiableItem = { id: string; platform: string }
type Membership = { keys: string[]; globalOnlyKeys?: string[] }
type Memberships = ReadonlyMap<string, Membership>

/** Resolve only recorded feed/source ID pairs. Do not reuse the channel label or article hostname. */
export function loadRssCurationSourceKeys(database: DatabaseSync, items: readonly IdentifiableItem[]): Memberships {
  const ids = [...new Set(items.filter(({ platform }) => platform === 'rss').map(({ id }) => id))]
  const bySource = new Map<string, Membership>()
  if (!ids.length) return bySource
  const memberships = database.prepare(`
    SELECT fs.source_id, fs.feed_id FROM feed_sources fs
      JOIN feeds f ON f.id = fs.feed_id
      WHERE fs.source_id IN (SELECT value FROM json_each(?))
      ORDER BY fs.source_id, fs.feed_id
  `).all(JSON.stringify(ids))
  for (const { source_id, feed_id } of memberships) {
    const key = `feed:${String(feed_id)}`
    if (!isCurationSourceKey(key)) continue
    const id = String(source_id)
    const current = bySource.get(id)
    if (current) current.keys.push(key)
    else bySource.set(id, { keys: [key] })
  }
  recordGlobalOnlyMemberships(database, bySource)
  return bySource
}

function recordGlobalOnlyMemberships(database: DatabaseSync, bySource: ReadonlyMap<string, Membership>): void {
  const sharedIds = [...bySource].flatMap(([id, { keys }]) => keys.length > 1 ? [id] : [])
  if (!sharedIds.length) return
  // The observation table indexes board/source pairs. Unobserved historical
  // links retain their existing eligibility; they are not inferred to be global.
  const globalOnly = database.prepare(`
    SELECT fs.source_id, fs.feed_id FROM feed_sources fs
      WHERE fs.source_id IN (SELECT value FROM json_each(?))
        AND EXISTS (SELECT 1 FROM topic_observations o
          WHERE o.board = 'feed:' || fs.feed_id AND o.source_id = fs.source_id AND o.tier = 'global')
        AND NOT EXISTS (SELECT 1 FROM topic_observations o
          WHERE o.board = 'feed:' || fs.feed_id AND o.source_id = fs.source_id AND o.tier <> 'global')
      ORDER BY fs.source_id, fs.feed_id
  `).all(JSON.stringify(sharedIds))
  for (const { source_id, feed_id } of globalOnly) {
    const membership = bySource.get(String(source_id))
    const key = `feed:${String(feed_id)}`
    if (membership?.keys.includes(key)) (membership.globalOnlyKeys ??= []).push(key)
  }
}

export function withRssCurationSourceKeys<T extends SourceItem>(item: T, memberships: Memberships): T {
  const membership = memberships.get(item.id)
  if (item.platform !== 'rss' || !membership?.keys.length) return item
  return { ...item, curationSourceKeys: membership.keys,
    ...(membership.globalOnlyKeys?.length ? { curationGlobalOnlySourceKeys: membership.globalOnlyKeys } : {}) }
}
