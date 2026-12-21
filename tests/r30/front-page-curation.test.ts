import { DatabaseSync } from 'node:sqlite'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import type { FrontPageOverview, FrontPageQuery } from '@/contracts/front-page'
import { filterPersonalCuratedClusters, prepareCurationKeywordMatch, rankPersonalCuratedClusters } from '@/core/personal-curation-pure'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import { migrateDatabase } from '../../electron/backend/database'
import { buildFrontPageOverview, getReportDifferenceById } from '../../electron/backend/front-page'
import { recordReportRevision } from '../../electron/backend/report-history'

const now = new Date('2026-12-22T12:00:00Z')
const at = '2026-12-22T08:00:00.000Z'
const after = '2026-12-22T11:45:00.000Z'
const beforeWindow = '2026-12-20T02:00:00.000Z'
let db: DatabaseSync

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, value => String(value).toLowerCase())
  migrateDatabase(db)
  for (const id of ['feed-a','feed-b']) {
    db.prepare('INSERT INTO feeds (id,url,title,enabled) VALUES(?,?,?,1)').run(id, 'https://example.test/' + id, 'Same publisher label')
  }
})
afterEach(() => db.close())

function topic(id: string, headline: string, category = 'tech') {
  db.prepare(`INSERT INTO topics (id,headline,neutral_summary,tags_json,heat_index,temperature_gap_score,temperature_gap_label,sparkline_json,updated_at,category)
    VALUES(?,?,?,'[]',50,0,'','[]',?,?)`).run(id, headline, headline, at, category)
}

function observation(topicId: string, sourceId: string, board: string, title: string, options: {
  rank?: number; at?: string; kind?: string; rankDelta?: number; tier?: 'cn-direct' | 'global'
} = {}) {
  const isRss = board.startsWith('feed:')
  const url = 'https://example.test/story/' + sourceId
  const observed = options.at ?? at
  const tier = options.tier ?? 'cn-direct'
  const excerpt = '独立观测原文'
  db.prepare(`INSERT OR IGNORE INTO sources
    (id,url,platform,region,title,excerpt,published_at,captured_at,content_hash,raw_payload,sentiment,source_label,network_tier)
    VALUES (?,?,?,'cn',?,?,?, ?,?,'{}','neutral','Same publisher label',?)`)
    .run(sourceId, url, isRss ? 'rss' : board, title, excerpt, at, observed, 'hash:' + sourceId, tier)
  db.prepare('INSERT OR IGNORE INTO topic_sources (topic_id,source_id) VALUES(?,?)').run(topicId, sourceId)
  if (isRss) db.prepare('INSERT OR IGNORE INTO feed_sources (feed_id,source_id) VALUES(?,?)').run(board.slice(5), sourceId)
  db.prepare("INSERT OR IGNORE INTO observation_runs VALUES (?,?,'success',?)").run(board, observed, tier)
  db.prepare(`INSERT INTO topic_observations
    (topic_id,source_id,board,tier,observed_at,kind,title,url,published_at,rank,rank_delta,eligible,excerpt,time_basis)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,'source-published')`)
    .run(topicId, sourceId, board, tier, observed, options.kind ?? 'sample', title, url, at, options.rank ?? 20, options.rankDelta ?? 0, excerpt)
  recordReportRevision(db, { topicId, sourceId, board, title, excerpt, url,
    observedAt: observed, publishedAt: at, timeBasis:'source-published' })
}

function overview(sources: Record<string, unknown> = {}, reading: Record<string, unknown> = {}, query: FrontPageQuery = {}, enabled = true) {
  return buildFrontPageOverview(db, { sources: { networkMode:'global', ...sources }, reading }, query, now, enabled)
}
const ids = (result: FrontPageOverview) => [...result.headlines, ...result.changes].map(entry => entry.topicId)

it('mutes exact persisted feed IDs before grouping and never uses a sibling feed with the same display label', () => {
  topic('only-a','Muted-only lead')
  observation('only-a','only-a-source','feed:feed-a','Muted-only lead',{rank:1})
  topic('mixed','Muted-origin headline')
  observation('mixed','mixed-a','feed:feed-a','Muted-origin headline',{rank:1,rankDelta:30,kind:'surge',at:after})
  observation('mixed','mixed-b','feed:feed-b','Surviving independent headline')
  topic('shared','Blocked board later text')
  observation('shared','shared-source','feed:feed-b','Same story on surviving feed')
  observation('shared','shared-source','feed:feed-a','Blocked board later text',{rank:1,at:after})

  const curated = overview({ mutedSources:['feed:feed-a'] })
  expect(new Set(ids(curated))).toEqual(new Set(['mixed','shared']))
  const title = Object.fromEntries(curated.headlines.map(item => [item.topicId,item.headline]))
  expect(title).toEqual({ mixed:'Surviving independent headline', shared:'Same story on surviving feed' })
  expect(curated.headlines.every(item => !item.reasons.some(reason => reason.kind === 'rankRise' || reason.kind === 'topRank'))).toBe(true)
  expect(curated.coverage.successfulBoards).toBe(1)
  expect(ids(overview({ mutedSources:['feed:feed-a','feed:feed-b'] }))).toEqual([])
  expect(ids(overview({ mutedSources:['Same publisher label','feed:unknown'] }))).toContain('only-a')
})

it('does not let a global-only observation keep a muted domestic source visible in direct mode', () => {
  topic('cross-tier','Direct lead')
  observation('cross-tier','shared-cross-tier','feed:feed-a','Direct lead',{rank:1})
  observation('cross-tier','shared-cross-tier','feed:feed-b','Global alternative',{tier:'global',at:after})
  const rules = { mutedSources:['feed:feed-a'] }
  expect(ids(overview({ ...rules, networkMode:'cn-direct' }))).toEqual([])
  expect(overview(rules).headlines[0]?.headline).toBe('Global alternative')
})

it('does not show a muted revision from the same source through an unmuted RSS membership', () => {
  topic('revision','季度订单统计')
  observation('revision','shared-revision','feed:feed-b','本季订单量 120 万台',{at:beforeWindow})
  observation('revision','shared-revision','feed:feed-b','本季订单量 140 万台',{at})
  observation('revision','shared-revision','feed:feed-a','本季订单量 190 万台',{at:after,kind:'title',rank:1})
  const unfiltered = overview()
  const old = unfiltered.changes.find(item => item.topicId === 'revision')?.difference
  expect(old?.after.title).toContain('190')
  const muted = overview({ mutedSources:['feed:feed-a'] })
  const kept = muted.changes.find(item => item.topicId === 'revision')?.difference
  expect(kept?.after.title).toContain('140')
  expect(kept?.before.title).toContain('120')
  expect(getReportDifferenceById(db,'revision',old!.id,{sources:{mutedSources:['feed:feed-a']}})).toBeNull()
  expect(getReportDifferenceById(db,'revision',kept!.id,{sources:{mutedSources:['feed:feed-a']}})?.id).toBe(kept?.id)
})

it('demotes only fully demoted visible sources, without a reserved change slot crowding healthier candidates', () => {
  topic('down','Very high-ranked but demoted change')
  observation('down','down-1','feed:feed-a','本季订单量 100 万台',{rank:1,at:beforeWindow})
  observation('down','down-1','feed:feed-a','本季订单量 180 万台',{rank:1,at:after,kind:'title'})
  for (let i = 1; i <= 5; i++) {
    topic('kept-' + i, 'Healthy title ' + i)
    observation('kept-' + i,'healthy-' + i,'feed:feed-b','Healthy title ' + i,{rank:40 + i})
  }
  expect(overview().changes[0]?.topicId).toBe('down')
  expect(ids(overview({ demotedSources:['feed:feed-a'] })).sort()).toEqual(['kept-1','kept-2','kept-3','kept-4','kept-5'])
  observation('down','alternate-healthy','feed:feed-b','Other healthy reporting', { rank:5 })
  expect(ids(overview({ demotedSources:['feed:feed-a'] }))).toContain('down')
})

it('matches live keyword, hidden-topic and non-global category rules; empty custom membership never widens', () => {
  for (const [id,title] of [['a','Ordinary update'],['b','KEEP Neon watch'],['c','mute hazard'],['d','hidden topic']]) {
    topic(id,title)
    observation(id,id,'hn',title,{rank:id === 'a' ? 1 : 50})
  }
  const sources = { mutedKeywords:[' HAZARD '], boostKeywords:['neon'] }
  const reading = { categoryExclusions:{ tech:['a'], 'custom:reading':['b'] }, hiddenTopicIds:['d'] }
  expect(ids(overview(sources,reading,{category:'tech'}))).toEqual(['b'])
  expect(ids(overview(sources,reading,{category:'all'}))).toEqual(['b','a'])
  expect(ids(overview(sources,reading,{customScope:{key:'custom:reading',topicIds:['a','b']}}))).toEqual(['a'])
  expect(ids(overview(sources,reading,{customScope:{key:'custom:reading',topicIds:[]}}))).toEqual([])
  expect(ids(overview({mutedSources:['adapter:hn']}, {categoryExclusions:{tech:['a']}}, {category:'tech'}, false))).toContain('a')
})

it('keeps the same demoted/muted membership decisions as the pure live-wire projection', () => {
  const boards: Record<string,string[]> = { a:['feed:feed-a'], b:['feed:feed-b','feed:feed-a'], c:['feed:feed-b'] }
  const cluster = (id: string): TopicCluster => {
    const source: SourceItem = {
      id,platform:'rss',region:'cn',url:'https://example.test/' + id,title:'Title ' + id,excerpt:'',
      publishedAt:at,engagementScore:0,sentiment:'neutral',curationSourceKeys:boards[id],
    }
    return {
      id,headline:source.title,neutralSummary:'',tags:[],heatIndex:100,
      temperatureGapScore:0,temperatureGapLabel:'',sparkline24h:[],cnStances:[],enStances:[],
      sources:[source],hasDebate:false,hasSwarm:false,updatedAt:at,
    }
  }
  const clusters = ['a','b','c'].map(cluster)
  for (const item of clusters) {
    topic(item.id,item.headline)
    for (const board of boards[item.id]) observation(item.id,item.id,board,item.headline)
  }
  const mutedSources = ['feed:feed-a']
  const boostKeywords = ['title c']
  const keywords = prepareCurationKeywordMatch([], boostKeywords)
  const live = filterPersonalCuratedClusters(clusters, mutedSources, [], '').visible.sort((a,b) =>
    Number(keywords(b).boosted) - Number(keywords(a).boosted))
  const ranked = rankPersonalCuratedClusters(live, ['feed:feed-b'], mutedSources)
  expect(ids(overview({ mutedSources, demotedSources:['feed:feed-b'], boostKeywords }))).toEqual(ranked.map(item => item.id))
})
