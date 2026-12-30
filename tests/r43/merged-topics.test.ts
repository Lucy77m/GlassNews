import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const root = mkdtempSync(join(tmpdir(), 'gn-r43-merged-'))
vi.mock('electron', () => ({ app: { getPath: () => root, getVersion: () => '0.1.2' }, safeStorage: {} }))

import type { SourceItem } from '../../src/contracts/glassnews'
import type { PersonalTrack } from '../../src/contracts/progress'
import { closeDatabase, getDatabase } from '../../electron/backend/database'
import { buildEntityProfile } from '../../electron/backend/entity-profile'
import { buildFrontPageOverview } from '../../electron/backend/front-page'
import { listRelatedTopicsForRepo } from '../../electron/backend/github-topic-links'
import { getObservedRadar } from '../../electron/backend/observed-radar'
import { listCatchUp, progressScope, trackOverview } from '../../electron/backend/progress'
import { reclusterRecentTopics } from '../../electron/backend/recluster'
import { listRumorTopics } from '../../electron/backend/rumor-engine'
import { pruneExpiredData } from '../../electron/backend/storage-maintenance'
import { mergeTopics, revertTopicCuration } from '../../electron/backend/topic-curation'
import { getBackendTopicDetail, listBackendClusters, saveSource } from '../../electron/backend/topic-store'
import { generateWeeklyReview } from '../../electron/backend/weekly-review'
import { getTrendingTopics } from '../../electron/mcp/handlers/topics'
import type { HandlerHost } from '../../electron/mcp/handlers/shared'
import { addSource, addTopic, countRows, expectSound, sourcesOf } from './fixtures'

const HEADLINE = '英伟达发布新一代 Blackwell 芯片'
const now = Date.now()
const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString()
let db: DatabaseSync

beforeEach(() => {
  db = getDatabase()
  db.exec(`DELETE FROM topic_curation_overrides; DELETE FROM topics; DELETE FROM sources; DELETE FROM observation_runs;
    DELETE FROM search_index_docs; DELETE FROM search_index_fts;`)
  addTopic(db, 'A', HEADLINE)
  addTopic(db, 'B', '某地举行马拉松比赛')
  addSource(db, 'a', ['A'], { title: HEADLINE, publishedAt: at(90) })
  addSource(db, 'b', ['B'], { title: '某地举行马拉松比赛', publishedAt: at(80) })
  db.prepare('UPDATE topics SET updated_at = ?').run(at(60))
  db.prepare("INSERT INTO observation_runs VALUES ('rss', ?, 'success', 'cn-direct')").run(at(60))
  const observe = db.prepare(`INSERT INTO topic_observations (topic_id, source_id, board, tier, observed_at, kind, title, eligible, excerpt, time_basis)
    VALUES (?, ?, 'rss', 'cn-direct', ?, 'discovered', ?, 1, '', 'source-published')`)
  observe.run('A', 'a', at(60), HEADLINE)
  observe.run('B', 'b', at(60), '某地举行马拉松比赛')
  db.prepare("INSERT INTO topic_rumor_state (topic_id, updated_at, user_override_state) VALUES ('A', ?, 'confirmed')").run(at(60))
})
afterAll(() => { closeDatabase(); rmSync(root, { recursive: true, force: true }) })

function mergeA(): string {
  const result = mergeTopics(db, { sourceTopicId: 'A', targetTopicId: 'B' })
  expect(result).toMatchObject({ ok: true, keptTopicId: 'A' })
  return result.override!.id
}

const track = { id: 'chip', keyword: 'Blackwell' } as unknown as PersonalTrack
const settings = { sources: { networkMode: 'cn-direct' } }
const host = {
  nowMs: () => now,
  withDb: (run: (database: DatabaseSync) => unknown) => ({ ok: true, value: run(db) }),
  rows: (database: DatabaseSync, sql: string, params: Array<string | number>) => database.prepare(sql).all(...params),
} as unknown as HandlerHost

/** Topic ids per list of current topics. */
const LISTS: Record<string, () => string[]> = {
  'the live wire': () => listBackendClusters(undefined, db).map((topic) => topic.id),
  'the front page': () => buildFrontPageOverview(db, settings, {}, new Date(now)).headlines.map((entry) => entry.topicId),
  'catch up': () => listCatchUp(db, progressScope(settings, {}, false, db)).map((topic) => topic.topicId),
  'the radar': () => getObservedRadar(db, settings, {}, now).newlyAppearedTopics.map((topic) => topic.topicId),
  'the weekly review': () => generateWeeklyReview(db, { now: new Date(now) }).payload.topTopics.map((topic) => topic.topicId),
  'the rumor room': () => listRumorTopics(db, {}, new Date(now)).items.map((topic) => topic.topicId),
  'an entity profile': () => buildEntityProfile({ entity: 'Blackwell', days: 7 }, db, new Date(now).toISOString()).topics.map((topic) => topic.topicId),
  'repository links': () => listRelatedTopicsForRepo('nvidia/Blackwell', db).map((topic) => topic.topicId),
  'agent trending': () => (getTrendingTopics(host, {}).topics as Array<{ id: string }>).map((topic) => topic.id),
}

describe('R43-01 a merged topic kept for its history', () => {
  it.each(Object.keys(LISTS))('leaves %s while merged and comes back when undone', (name) => {
    expect(LISTS[name]()).toContain('A')
    const id = mergeA()
    expect(LISTS[name]()).not.toContain('A')
    expect(revertTopicCuration(db, id).ok).toBe(true)
    expect(LISTS[name]()).toContain('A')
  })

  it('is not counted by personal tracks', () => {
    expect(trackOverview(db, settings, [track])).toEqual({ chip: 1 })
    mergeA()
    expect(trackOverview(db, settings, [track])).toEqual({ chip: 0 })
  })

  it('can still be opened with its own headline', () => {
    mergeA()
    expect(getBackendTopicDetail('A')?.cluster.headline).toBe(HEADLINE)
  })

  it('does not collect new reports', () => {
    mergeA()
    const report = {
      id: 'late', platform: 'rss', region: 'cn', detectedLang: 'zh', title: HEADLINE, excerpt: '', url: 'https://example.org/late',
      publishedAt: at(5), capturedAt: at(5), engagementScore: 0, sentiment: 'neutral',
    } as unknown as SourceItem
    expect(saveSource(report, {}).topicId).not.toBe('A')
    expect(sourcesOf(db, 'A')).toEqual([])
  })

  it('survives reclustering and expiry with its records', () => {
    mergeA()
    expect(reclusterRecentTopics().ok).toBe(true)
    expect(sourcesOf(db, 'A')).toEqual([])
    expect(sourcesOf(db, 'B')).toEqual(['a', 'b'])
    pruneExpiredData(7, { db, nowMs: now + 400 * 86_400_000, dbPath: join(root, 'glassnews.db') })
    expect(db.prepare("SELECT headline FROM topics WHERE id = 'A'").get()).toEqual({ headline: HEADLINE })
    expect(db.prepare("SELECT user_override_state FROM topic_rumor_state WHERE topic_id = 'A'").get()).toEqual({ user_override_state: 'confirmed' })
    expect(countRows(db, 'topic_curation_overrides')).toBe(1)
    expectSound(db)
  })
})
