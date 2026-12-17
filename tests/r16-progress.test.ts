import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SourceItem } from '../src/contracts/glassnews'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import { recordObservationRun, recordTopicObservations } from '../electron/backend/observation-history'
import { acknowledgeProgress, getProgressEvidence, getTrendSeries, listCatchUp, listExcludedTopics, progressScope } from '../electron/backend/progress'
import { getObservedRadar } from '../electron/backend/observed-radar'

const morning = '2026-12-16T00:00:00.000Z'
const afternoon = '2026-12-16T06:00:00.000Z'
const after = '2026-12-16T06:20:00.000Z'
const global = { sources: { networkMode: 'global' } }
let db: DatabaseSync
function source(id: string, title: string, rank: number): SourceItem {
  return {
    id, title, url: `https://example.com/${id}`, excerpt: title,
    platform: id === 'a' ? 'weibo' : 'hn', region: id === 'a' ? 'cn' : 'en',
    detectedLang: 'en', publishedAt: '2026-12-10T00:00:00.000Z',
    engagementScore: 0, sentiment: 'neutral', sourceRank: rank,
  }
}
function insert(item: SourceItem, topicId = 'event') {
  db.prepare(`INSERT INTO sources
    (id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, first_seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 'neutral', ?)`).run(
    item.id, item.url, item.platform, item.region, item.title, item.excerpt, item.publishedAt, morning, item.id,
    item.id === 'a' ? morning : afternoon,
  )
  db.prepare('INSERT INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run(topicId, item.id)
}
function observe(item: SourceItem, at: string, previous = new Map<string, { rank?: number }>(), priorTitle?: string) {
  recordTopicObservations(db, item.platform, at, item.id === 'a' ? 'cn-direct' : 'global',
    [{ topicId: 'event', sourceId: item.id, source: item, priorTitle }], previous)
}

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  db.prepare(`INSERT INTO topics
    (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
    VALUES ('event', 'Public report', '', '[]', 50, 0, '', '[]', '2026-12-10T00:00:00.000Z')`).run()
})
afterEach(() => db.close())

describe('R16 observation history', () => {
  it('migrates a v14-shaped database idempotently without replacing existing topics', () => {
    db.exec(`DROP TRIGGER trend_invalidate_headline; DROP TABLE progress_receipts; DROP TABLE evidence_exclusions; DROP TABLE topic_observations;
      DROP TABLE observation_runs; DROP TABLE trend_daily_cache; UPDATE schema_meta SET value = '14' WHERE key = 'version'`)
    migrateDatabase(db)
    migrateDatabase(db)
    expect(Number(db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get()?.value ?? 0)).toBeGreaterThanOrEqual(16)
    expect(db.prepare('SELECT headline FROM topics').get()?.headline).toBe('Public report')
  })

  it('bins discovery, a later jump and first cross-platform appearance by observed time', () => {
    const first = source('a', 'First headline', 10)
    insert(first)
    observe(first, morning)
    const next = source('b', 'Second platform', 1)
    insert(next)
    observe(next, afternoon)
    observe(source('a', 'First headline revised', 2), afternoon, new Map([['a', { rank: 10 }]]), first.title)
    const radar = getObservedRadar(db, global, { windowHours: 24 }, Date.parse(after))
    expect(radar.hourlyMatrix.find((row) => row.hourIso === morning)).toMatchObject({ newCount: 1, surgingCount: 0, crossPlatformCount: 0 })
    expect(radar.hourlyMatrix.find((row) => row.hourIso === afternoon)).toMatchObject({ newCount: 0, surgingCount: 1, crossPlatformCount: 1 })
    expect(radar.surgingTopics[0]).toMatchObject({ topicId: 'event', maxRankDelta: 8 })
    expect(getObservedRadar(db, {}, { windowHours: 24 }, Date.parse(after)).crossPlatformTopics).toEqual([])
  })

  it('keeps a resync idempotent and preserves progress arriving after a displayed acknowledgment', () => {
    const first = source('a', 'Original', 10)
    insert(first)
    observe(first, morning)
    const scope = progressScope(global)
    expect(listCatchUp(db, scope)).toEqual([])
    const changed = source('a', 'Revised', 10)
    observe(changed, afternoon, undefined, 'Original')
    observe(changed, afternoon, undefined, 'Original')
    const batch = listCatchUp(db, scope)
    expect(batch).toHaveLength(1)
    expect(getProgressEvidence(db, 'event', scope).filter((row) => row.kind === 'title')).toHaveLength(1)
    observe(source('a', 'Revised!', 10), '2026-12-16T06:02:00.000Z', undefined, 'Revised')
    observe(source('a', 'Updated with new details', 10), '2026-12-16T06:05:00.000Z', undefined, 'Revised!')
    acknowledgeProgress(db, batch)
    acknowledgeProgress(db, batch)
    expect(listCatchUp(db, scope)[0]?.version).toBeGreaterThan(batch[0].version)
    acknowledgeProgress(db, listCatchUp(db, scope))
    expect(listCatchUp(db, scope)).toEqual([])
  })

  it('distinguishes missing coverage from observed days and excludes evidence reversibly', () => {
    const first = source('a', 'Original', 10)
    insert(first)
    observe(first, morning)
    recordObservationRun(db, 'weibo', '2026-12-15T00:00:00.000Z', 'cn-direct', 'failed')
    const now = new Date(after)
    const scope = progressScope(global)
    expect(getTrendSeries(db, scope, 7, true, now).buckets.at(-1)).toMatchObject({ observed: true, active: 1, sources: 1 })
    expect(getTrendSeries(db, scope, 7, true, now).buckets.every((bucket) => bucket.observed || bucket.active === 0)).toBe(true)
    db.exec("INSERT INTO evidence_exclusions VALUES ('event', 'a')")
    expect(getTrendSeries(db, scope, 7, true, now).buckets.at(-1)).toMatchObject({ observed: true, active: 0 })
    const exclusionScope = progressScope(global, {}, true)
    expect(listExcludedTopics(db, exclusionScope)).toMatchObject([{ topicId: 'event' }])
    expect(getProgressEvidence(db, 'event', exclusionScope).every((row) => row.excluded)).toBe(true)
    db.exec('DELETE FROM evidence_exclusions')
    expect(getTrendSeries(db, scope, 7, true, now).buckets.at(-1)).toMatchObject({ observed: true, active: 1 })
    expect(getProgressEvidence(db, 'event', scope).some((row) => row.sourceId === 'a')).toBe(true)
  })
})

