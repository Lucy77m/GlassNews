import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import { recordReportRevision } from '../electron/backend/report-history'
import { buildFrontPageOverview, getReportDifferenceById } from '../electron/backend/front-page'

const now = new Date('2026-12-17T12:00:00.000Z')
const inWindow = '2026-12-17T09:00:00.000Z'
const earlier = '2026-12-16T02:00:00.000Z'
const historyRun = '2026-12-15T10:00:00.000Z'
const cnSettings = { sources: { networkMode: 'cn-direct' } }
const globalSettings = { sources: { networkMode: 'global' } }
let db: DatabaseSync

function seedTopic(id: string, headline: string, category = 'hot') {
  db.prepare(`INSERT INTO topics
    (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at, category, is_ai_related)
    VALUES (?, ?, '', '[]', 50, 0, '', '[]', ?, ?, 0)`).run(id, headline, inWindow, category)
}

function seedSource(id: string, platform = 'cls', label = '财联社') {
  db.prepare(`INSERT INTO sources
    (id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES (?, ?, ?, 'cn', ?, ?, ?, ?, ?, '{}', 'neutral', 'source-published', ?)`)
    .run(id, `https://example.com/${id}`, platform, id, id, '2026-12-17T08:00:00.000Z', inWindow, `hash-${id}`, label)
}

function linkSource(topicId: string, sourceId: string) {
  db.prepare('INSERT OR IGNORE INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run(topicId, sourceId)
}

function seedRun(board = 'cls', at = inWindow, status = 'success', tier = 'cn-direct') {
  db.prepare('INSERT OR IGNORE INTO observation_runs VALUES (?, ?, ?, ?)').run(board, at, status, tier)
}

type ObserveInput = {
  topicId: string
  sourceId: string
  title: string
  excerpt?: string
  at?: string
  platform?: string
  board?: string
  tier?: 'cn-direct' | 'global'
  kind?: string
  rank?: number
  rankDelta?: number
  eligible?: boolean
  timeBasis?: 'source-published' | 'unknown'
  publishedAt?: string
}
function observe(input: ObserveInput) {
  const board = input.board ?? input.platform ?? 'cls'
  const excerpt = input.excerpt ?? input.title
  const timeBasis = input.timeBasis ?? 'source-published'
  db.prepare(`INSERT INTO topic_observations
    (topic_id, source_id, board, tier, observed_at, kind, title, prior_title, url, published_at, rank, rank_delta, eligible, excerpt, time_basis)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(input.topicId, input.sourceId, board, input.tier ?? 'cn-direct', input.at ?? inWindow, input.kind ?? 'sample',
      input.title, null, `https://example.com/${input.sourceId}`, input.publishedAt ?? null,
      input.rank ?? null, input.rankDelta ?? null, input.eligible === false ? 0 : 1, excerpt, timeBasis)
  recordReportRevision(db, {
    topicId: input.topicId, sourceId: input.sourceId, board, observedAt: input.at ?? inWindow,
    title: input.title, excerpt, url: `https://example.com/${input.sourceId}`,
    publishedAt: input.publishedAt, timeBasis,
  })
}

function addHeadlineTopic(id: string, rank: number, category = 'hot', platforms = ['cls']) {
  seedTopic(id, `${id} 头条`, category)
  for (const [index, platform] of platforms.entries()) {
    const sourceId = `${id}-s${index}`
    seedSource(sourceId, platform, `来源${index}`)
    linkSource(id, sourceId)
    observe({ topicId: id, sourceId, platform, title: `${id} 头条`, rank: rank + index, kind: index === 0 ? 'discovered' : 'platform' })
  }
}

function addChangeTopic(id: string, beforeTitle: string, afterTitle: string, beforeExcerpt = '季度数据', afterExcerpt = '季度数据', rank = 20) {
  seedTopic(id, `${id} 事件`)
  const sourceId = `${id}-s`
  seedSource(sourceId, 'cls')
  linkSource(id, sourceId)
  observe({ topicId: id, sourceId, title: beforeTitle, excerpt: beforeExcerpt, at: earlier, rank })
  observe({ topicId: id, sourceId, title: afterTitle, excerpt: afterExcerpt, rank, kind: 'title' })
}

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  seedRun('cls', historyRun)
  seedRun('cls', inWindow)
  seedRun('weibo', inWindow, 'failed')
  db.prepare('INSERT INTO workspace_state (id, payload, updated_at) VALUES (1, ?, ?)')
    .run(JSON.stringify({ trackings: { c1: { status: 'watching' }, c2: { status: 'watching' }, c3: { status: 'watching' } } }), inWindow)
})
afterEach(() => db.close())

describe('R17 front page overview', () => {
  it('returns at most five entries with three headlines and two changes and no duplicate topic', () => {
    addChangeTopic('c1', '订单量 120 万台', '订单量 150 万台')
    addChangeTopic('c2', '发布会定于 2026年12月20日 举行', '发布会改期至 2026年12月25日 举行')
    addHeadlineTopic('h1', 1)
    addHeadlineTopic('h2', 2)
    addHeadlineTopic('h3', 3)
    addHeadlineTopic('h4', 4)
    const overview = buildFrontPageOverview(db, cnSettings, {}, now)
    expect(overview.hasHistory).toBe(true)
    expect(overview.changes.map((entry) => entry.topicId)).toEqual(['c1', 'c2'])
    expect(overview.headlines).toHaveLength(3)
    expect(overview.headlines.length + overview.changes.length).toBe(5)
    const allIds = [...overview.headlines, ...overview.changes].map((entry) => entry.topicId)
    expect(new Set(allIds).size).toBe(allIds.length)
    expect(allIds.some((id) => id.startsWith('h'))).toBe(true)
    expect(overview.changes.every((entry) => entry.kind === 'change' && entry.difference)).toBe(true)
    expect(overview.headlines[0]?.reasons.length).toBeGreaterThan(0)
    expect(overview.coverage).toMatchObject({ successfulBoards: 1, failedBoards: 1, partial: true, stale: false })
  })

  it('is deterministic for identical data and clock', () => {
    addChangeTopic('c1', '订单量 120 万台', '订单量 150 万台')
    addHeadlineTopic('h1', 1)
    addHeadlineTopic('h2', 2)
    const a = buildFrontPageOverview(db, cnSettings, {}, now)
    const b = buildFrontPageOverview(db, cnSettings, {}, now)
    expect(a).toEqual(b)
  })

  it('uses the complete candidate set beyond the first 200 rendered events', () => {
    addChangeTopic('c1', '订单量 120 万台', '订单量 150 万台', '季度数据', '季度数据', 48)
    for (let i = 0; i < 210; i += 1) addHeadlineTopic(`h${String(i).padStart(3, '0')}`, 1 + (i % 5))
    const overview = buildFrontPageOverview(db, cnSettings, {}, now)
    expect(overview.changes.map((entry) => entry.topicId)).toContain('c1')
    expect(overview.changes.length).toBeLessThanOrEqual(2)
    expect(overview.headlines.length + overview.changes.length).toBeLessThanOrEqual(5)
  })

  it('applies network mode and category filters before selection', () => {
    seedTopic('g1', 'Global event', 'tech')
    seedSource('g1-s', 'hn', 'Hacker News')
    linkSource('g1', 'g1-s')
    observe({ topicId: 'g1', sourceId: 'g1-s', platform: 'hn', tier: 'global', title: 'Global event ships 5 models', excerpt: 'Global event ships 6 models' })
    addHeadlineTopic('cn1', 1)

    const cn = buildFrontPageOverview(db, cnSettings, {}, now)
    expect([...cn.headlines, ...cn.changes].every((entry) => entry.topicId !== 'g1')).toBe(true)

    const all = buildFrontPageOverview(db, globalSettings, {}, now)
    expect(all.headlines.some((entry) => entry.topicId === 'g1')).toBe(true)

    const tech = buildFrontPageOverview(db, globalSettings, { category: 'tech' }, now)
    expect(tech.headlines.every((entry) => entry.category === 'tech')).toBe(true)
  })

  it('hides all changes on first launch without local history and shows up to five headlines', () => {
    db.prepare("DELETE FROM observation_runs WHERE observed_at = ?").run(historyRun)
    addChangeTopic('c1', '订单量 120 万台', '订单量 150 万台')
    for (let i = 0; i < 6; i += 1) addHeadlineTopic(`h${i}`, i + 1)
    const overview = buildFrontPageOverview(db, cnSettings, {}, now)
    expect(overview.hasHistory).toBe(false)
    expect(overview.changes).toEqual([])
    expect(overview.headlines).toHaveLength(5)
  })

  it('keeps headlines per category capped when enough alternatives exist', () => {
    addHeadlineTopic('h1', 1, 'hot')
    addHeadlineTopic('h2', 2, 'hot')
    addHeadlineTopic('h3', 3, 'hot')
    addHeadlineTopic('h4', 4, 'hot')
    addHeadlineTopic('t1', 20, 'tech')
    addHeadlineTopic('t2', 21, 'tech')
    addHeadlineTopic('f1', 22, 'finance')
    addHeadlineTopic('f2', 23, 'finance')
    const overview = buildFrontPageOverview(db, cnSettings, { category: 'all' }, now)
    const hotCount = overview.headlines.filter((entry) => entry.category === 'hot').length
    expect(overview.headlines).toHaveLength(5)
    expect(hotCount).toBeLessThanOrEqual(2)
    expect(overview.headlines.some((entry) => entry.category === 'tech')).toBe(true)
    expect(overview.headlines.some((entry) => entry.category === 'finance')).toBe(true)
  })

  it('invalidates a change when either evidence side is excluded and restores it on undo', () => {
    addChangeTopic('c1', '订单量 120 万台', '订单量 150 万台')
    addHeadlineTopic('h1', 1)
    const before = buildFrontPageOverview(db, cnSettings, {}, now)
    const change = before.changes.find((entry) => entry.topicId === 'c1')
    expect(change?.difference).toBeDefined()
    const difference = change!.difference!
    expect(getReportDifferenceById(db, 'c1', difference.id)?.id).toBe(difference.id)

    db.prepare('INSERT INTO evidence_exclusions (topic_id, source_id) VALUES (?, ?)').run('c1', 'c1-s')
    const excluded = buildFrontPageOverview(db, cnSettings, {}, now)
    expect(excluded.changes.some((entry) => entry.topicId === 'c1')).toBe(false)
    expect(getReportDifferenceById(db, 'c1', difference.id)).toBeNull()

    db.prepare('DELETE FROM evidence_exclusions WHERE topic_id = ?').run('c1')
    const restored = buildFrontPageOverview(db, cnSettings, {}, now)
    const restoredChange = restored.changes.find((entry) => entry.topicId === 'c1')
    expect(restoredChange?.difference?.id).toBe(difference.id)
    expect(getReportDifferenceById(db, 'c1', difference.id)?.id).toBe(difference.id)
  })

  it('drops changes observed more than 24 hours ago and rejects missing evidence references', () => {
    seedTopic('old', '旧变化事件')
    seedSource('old-s')
    linkSource('old', 'old-s')
    observe({ topicId: 'old', sourceId: 'old-s', title: '订单量 120 万台', at: '2026-12-15T09:00:00.000Z' })
    observe({ topicId: 'old', sourceId: 'old-s', title: '订单量 150 万台', at: '2026-12-15T10:00:00.000Z' })
    observe({ topicId: 'old', sourceId: 'old-s', title: '订单量 150 万台', at: inWindow, kind: 'sample', eligible: false })
    const overview = buildFrontPageOverview(db, cnSettings, {}, now)
    expect(overview.changes.some((entry) => entry.topicId === 'old')).toBe(false)
    expect(getReportDifferenceById(db, 'old', 'old|number|qty:units|1|2')).toBeNull()
    expect(getReportDifferenceById(db, 'old', 'missing|number|qty:units|1|2')).toBeNull()
  })

  it('reports stale banner when no successful collection exists in the window', () => {
    db.prepare('DELETE FROM observation_runs').run()
    addHeadlineTopic('h1', 1)
    const overview = buildFrontPageOverview(db, cnSettings, {}, now)
    expect(overview.coverage).toMatchObject({ successfulBoards: 0, stale: true, partial: false })
    expect(overview.hasHistory).toBe(false)
  })

  it('marks change entries with session version that can be acknowledged', () => {
    addChangeTopic('c1', '订单量 120 万台', '订单量 150 万台')
    const overview = buildFrontPageOverview(db, cnSettings, {}, now)
    const change = overview.changes.find((entry) => entry.topicId === 'c1')
    expect(change?.version).toBeGreaterThan(0)
    const row = db.prepare('SELECT seq, eligible FROM topic_observations WHERE topic_id = ? AND seq = ?').get('c1', change!.version) as { eligible?: number } | undefined
    expect(row?.eligible).toBe(1)
  })
})
