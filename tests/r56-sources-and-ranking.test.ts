import { afterAll, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import { DEFAULT_SETTINGS, sanitizeSettings } from '@/settings/defaults'
import { ALL_ADAPTER_CATALOG } from '@/settings/schema'
import { detectCultureSubtags, filterCultureClustersBySubtag } from '@/lib/culture-subtags'
import { collectClusterTranslatableUnits, shouldAutoTranslate } from '@/lib/translation-store'
import { computeClusterHeat, inferTopicCategory } from '../electron/backend/clustering'

const root = mkdtempSync(join(tmpdir(), 'glassnews-v7-'))
vi.mock('electron', () => ({ app: { getPath: () => root } }))
const { listRegisteredAdapters } = await import('../electron/backend/sources/desktop-registry')
const { closeDatabase, getDatabase } = await import('../electron/backend/database')
const backend = await import('../electron/backend-service')
afterAll(() => {
  closeDatabase()
  rmSync(root, { recursive: true, force: true })
})

it('matches every adapter and checks exact tested default sources per region and category', () => {
  const adapters = listRegisteredAdapters()
  const defaultAdapters = adapters.filter((adapter) => !(adapter as { packId?: string }).packId)
  expect(defaultAdapters).toHaveLength(ALL_ADAPTER_CATALOG.length)
  expect(adapters.length).toBe(ALL_ADAPTER_CATALOG.length + 3)
  for (const {id, networkTier, defaultEnabled, defaultCategory, hasFullText} of ALL_ADAPTER_CATALOG) {
    expect(adapters.find(a => a.id === id), id).toMatchObject({id, networkTier, defaultEnabled, defaultCategory, hasFullText})
  }
  const report = JSON.parse(readFileSync('tests/fixtures/sources-probe.json','utf8')) as {pass:boolean; url:string}[]
  const accepted = new Set(report.filter(r => r.pass).map(r => r.url))
  for (const adapter of adapters) expect(accepted.has(adapter.id), adapter.id).toBe(true)
  const {cnRssPresets, globalRssPresets} = DEFAULT_SETTINGS.sources
  for (const preset of [...cnRssPresets,...globalRssPresets]) expect(accepted.has(preset.url), preset.label).toBe(true)
  for (const tier of ['cn-direct','global']) {
    const categories = [
      ...adapters.filter(a => a.networkTier === tier && a.defaultEnabled).map(a => a.defaultCategory),
      ...(tier === 'global' ? globalRssPresets : cnRssPresets).filter(p => p.enabled).map(p => p.category),
    ]
    for (const cat of ['hot','tech','finance','society','culture','sports','ai']) {
      const counts = tier === 'global'
        ? { hot: 3, tech: 6, finance: 2, society: 5, culture: 2, sports: 3, ai: 8 }
        : { hot: 5, tech: 7, finance: 3, society: 5, culture: 3, sports: 3, ai: 4 }
      expect(categories.filter(c => c === cat), tier + cat).toHaveLength(counts[cat as keyof typeof counts])
    }
  }
})

it('parses Google Trends traffic and rank without using an AI model', async () => {
  const adapter = listRegisteredAdapters().find(a => a.id === 'googletrends')!
  const items = await adapter.fetchItems({fetchImpl: async () => new Response(
    '<rss><item><title>World news</title><link>https://example.org/news</link><ht:approx_traffic>20,000+</ht:approx_traffic></item></rss>',
  )})
  expect(items[0]).toMatchObject({sourceRank:1,heatRaw:'20,000+',engagementScore:20000})
})

it('merges both v2 catalogs once, preserving custom rows and opt-outs', () => {
  const custom = {id:'custom', label:'Local', url:'https://example.org/feed', category:'culture', enabled:false}
  const result = sanitizeSettings({version:1, sources:{rssCatalogVersion:2,cnRssPresets:[custom],globalRssPresets:[custom]}})
  for (const presets of [result.sources.cnRssPresets,result.sources.globalRssPresets]) {
    expect(presets[0]).toEqual(custom)
    expect(presets.some(p => p.category === 'sports')).toBe(true)
    expect(presets.some(p => p.enabled && p.category === 'culture')).toBe(true)
  }
  result.sources.cnRssPresets = []
  expect(sanitizeSettings(result).sources.cnRssPresets).toEqual([])
})

it('migrates once, respects later opt-outs and never auto-runs paid engines', () => {
  for (const engine of ['byok-llm','deepl'] as const) {
    const migrated = sanitizeSettings({version:1, translation:{engine,autoTranslateOnOpen:false}})
    expect(migrated.translation).toMatchObject({engineMigrationVersion:1,engine:'free-direct',autoTranslateOnOpen:true})
    expect(shouldAutoTranslate(migrated)).toBe(true)
    migrated.translation.engine = engine
    expect(sanitizeSettings(migrated).translation.engine).toBe(engine)
    expect(shouldAutoTranslate(migrated)).toBe(false)
    migrated.translation.engine = 'free-direct'
    migrated.translation.autoTranslateOnOpen = false
    expect(shouldAutoTranslate(sanitizeSettings(migrated))).toBe(false)
  }
})

it('collects English-only headlines and leads once and handles media tags', () => {
  const headline = 'Kanye releases a new album'
  const neutralSummary = 'The artist announced a summer tour'
  const cluster = {id:'a', headline, neutralSummary, cnStances:[], enStances:[],
    sources:[{id:'b', title:headline, excerpt:neutralSummary,sourceLabel:'Pitchfork'}]} as unknown as TopicCluster
  expect(collectClusterTranslatableUnits(cluster, 'zh-CN').map(u => u.text)).toEqual([headline, neutralSummary])
  expect(filterCultureClustersBySubtag([cluster], 'music-rap')).toHaveLength(1)
  for (const text of ['NBA','孙颖莎','王楚钦夺冠']) expect(inferTopicCategory(text)).toBe('sports')
  expect(inferTopicCategory('G20 外交会晤')).toBe('hot')
  expect(inferTopicCategory('冠军')).not.toBe('culture')
  for (const text of ['Kanye','Pitchfork','TMZ','嘻哈']) expect(inferTopicCategory(text)).toBe('culture')
  expect(detectCultureSubtags('Ye', 'TMZ')).toEqual(['music-rap','film-ent'])
  expect(detectCultureSubtags('潮玩','游研社')).toEqual(['gaming-acg','pop-community'])
  expect(detectCultureSubtags('Yesterday')).toEqual([])
})

it('scores multi-platform hits above fresh feed leads, ordinary ranks and stale news', () => {
  const now = Date.now()
  const rss = {platform:'rss', sourceRank:1, publishedAt:new Date(now).toISOString()} as SourceItem
  const ordinary = {...rss,platform:'baidu' as const,sourceRank:12,engagementScore:500}
  const lead = computeClusterHeat([rss], now)
  expect(lead).toBeGreaterThanOrEqual(46)
  expect(lead).toBeLessThanOrEqual(72)
  expect(computeClusterHeat([ordinary,{...ordinary,platform:'weibo',sourceRank:1,engagementScore:1000000}],now)).toBeGreaterThan(lead)
  expect(lead).toBeGreaterThan(computeClusterHeat([ordinary],now))
  expect(computeClusterHeat([ordinary],now)).toBeGreaterThan(computeClusterHeat([{...rss,sourceRank:25}],now+72*3600000))
})

it('reclassifies a v6 file once without replacing history or workspace records', async () => {
  const db = getDatabase()
  const a = await backend.captureBackendSource({rawInput:'G20 外交会晤'})
  await backend.captureBackendSource({rawInput:'Kanye releases an album',url:'https://pitchfork.com/news/1'})
  db.exec(`
    UPDATE sources SET platform='douyin',category='culture' WHERE title LIKE 'G20%';
    UPDATE sources SET platform='rss',category='culture' WHERE title LIKE 'Kanye%';
    UPDATE topics SET category='culture',heat_index=20;
    INSERT INTO feeds(id,url,title) VALUES ('f','https://pitchfork.com/feed','Pitchfork');
    INSERT INTO workspace_state VALUES(1,'{"saved":["a"],"following":["b"]}','now');
    INSERT INTO topic_changes(id,topic_id,from_snapshot_id,to_snapshot_id,kind,summary,source_ids_json,evidence_quality,created_at)
      SELECT 'c',id,'x','y','test','保留','[]','high','now' FROM topics LIMIT 1;
    INSERT INTO article_cache(url_hash,url,title,blocks_json,plain_text,status,fetched_at)
      VALUES('h','https://pitchfork.com/news/1','title','[]','text','ok','now');
    ALTER TABLE sources DROP COLUMN culture_tags_json;
    ALTER TABLE sources DROP COLUMN source_label;
    ALTER TABLE topics DROP COLUMN culture_tags_json;
    UPDATE schema_meta SET value='6' WHERE key='version';
    DELETE FROM schema_meta WHERE key='v7_reclassified';
  `)
  const history = () => ['workspace_state','topic_snapshots','topic_changes','article_cache','topic_sources']
    .map(table => getDatabase().prepare('SELECT * FROM ' + table).all())
  const original = history()
  closeDatabase()
  const clusters = backend.listBackendClusters()
  expect(clusters.find(c => c.id === a.cluster?.id)?.category).toBe('hot')
  const music = clusters.find(c => c.headline.includes('Kanye'))!
  expect(music.heatIndex).toBeGreaterThan(45)
  expect(music.cultureTags).toContain('music-rap')
  expect(backend.listBackendChannelItems({sourceLabel:'Pitchfork'})).toHaveLength(1)
  expect(history()).toEqual(original)
  getDatabase().exec("UPDATE topics SET heat_index=77")
  closeDatabase()
  expect(backend.listBackendClusters()[0].heatIndex).toBe(77)
})
