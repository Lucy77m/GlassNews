import type { DatabaseSync } from 'node:sqlite'
import type { FrontPageQuery } from '../../src/contracts/front-page'
import { sanitizeCategoryExclusions, sanitizeCurationSourceKeys } from '../../src/core/personal-curation-key-pure'
import { getCurationSourceKeys, isCurationSourceItemMuted } from '../../src/core/personal-curation-pure'
import { asRecord } from '../desktop-settings'
import type { progressScope } from './progress'

/** Existing RSS observation boards already use feed:<id>; adapters use the bare id. */
function boardName(sourceKey: string): string {
  return sourceKey.startsWith('adapter:') ? sourceKey.slice('adapter:'.length) : sourceKey
}

export function frontPageCuration(settings: unknown, query: FrontPageQuery = {}, enabled = true) {
  const root = asRecord(settings)
  const sources = asRecord(root.sources)
  const reading = asRecord(root.reading)
  const category = query.customScope?.key ?? (query.track?.customTopicId ? 'custom:' + query.track.customTopicId
    : query.track?.category ?? query.category ?? 'all')
  const exclusions = enabled ? sanitizeCategoryExclusions(reading.categoryExclusions) : {}
  const hidden = Array.isArray(reading.hiddenTopicIds)
    ? reading.hiddenTopicIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim())).map(id => id.trim()).slice(0, 500) : []
  const muted = new Set(enabled ? sanitizeCurationSourceKeys(sources.mutedSources) : [])
  const demoted = new Set(enabled ? sanitizeCurationSourceKeys(sources.demotedSources) : [])
  return {
    muted,
    demoted,
    mutedBoards: new Set([...muted].map(boardName)),
    excludedTopics: new Set([...hidden, ...(category === 'all' ? [] : exclusions[category] ?? [])]),
    onlyTopics: enabled && query.customScope ? new Set(query.customScope.topicIds) : null,
  }
}
type Curation = ReturnType<typeof frontPageCuration>

export function curatedTopicScope(base: ReturnType<typeof progressScope>, curation: Curation) {
  const sql = [base.sql]
  const values = [...base.values]
  if (curation.excludedTopics.size) {
    sql.push('o.topic_id NOT IN (SELECT value FROM json_each(?))')
    values.push(JSON.stringify([...curation.excludedTopics]))
  }
  if (curation.onlyTopics) {
    sql.push('o.topic_id IN (SELECT value FROM json_each(?))')
    values.push(JSON.stringify([...curation.onlyTopics]))
  }
  return { sql: sql.map(part => '(' + part + ')').join(' AND '), values }
}

export function observationSourceKeys(platform: string, boards: readonly string[]) {
  const keys = new Set<string>()
  for (const board of boards) {
    if (board.startsWith('feed:')) {
      for (const key of sanitizeCurationSourceKeys([board])) keys.add(key)
    } else {
      for (const key of getCurationSourceKeys({ platform: board })) keys.add(key)
    }
  }
  return getCurationSourceKeys({ platform, ...(keys.size ? { curationSourceKeys: [...keys] } : {}) })
}

export function sourceIsMuted(db: DatabaseSync, sourceId: string, platform: string, curation: Curation) {
  if (!curation.muted.size) return false
  const rows = platform === 'rss'
    ? db.prepare('SELECT feed_id FROM feed_sources WHERE source_id=?').all(sourceId) : []
  const keys = rows.map(row => 'feed:' + String(row.feed_id))
  return isCurationSourceItemMuted({ platform, ...(keys.length ? { curationSourceKeys: keys } : {}) }, curation.muted)
}
