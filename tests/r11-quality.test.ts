import {DatabaseSync} from 'node:sqlite'
import {migrateDatabase} from '../electron/backend/database'
import {migrateLegacyTopics,resolveLegacyTopics} from '../electron/backend/topic-identity'
import {listBackendChannelItems} from '../electron/backend/channel-queries'
import { afterEach, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeDatabase, getDatabase } from '../electron/backend/database'
import { captureBackendSource, writeBackendWorkspace } from '../electron/backend/topic-store'
import { collectProtectedEntities } from '../electron/backend/storage-maintenance'
import { generateDailyBriefing } from '../electron/backend/briefing'
import { readAndCacheArticle } from '../electron/backend/article-reader'
import { restoreFullWorkspaceBackupPayload, buildFullWorkspaceBackup, validateBackupPayload } from '../electron/backup-service'
import { querySearchIndex, rebuildSearchIndex } from '../electron/backend/search-index'
import { syncBackendFeed, listBackendFeeds } from '../electron/backend/sync-engine'

let dir = ''
vi.mock('electron', () => ({
  app: { getPath: () => dir ||= mkdtempSync(join(tmpdir(), 'gn-r11-')), getVersion: () => '0.1.0' },
  dialog: {}, safeStorage: { isEncryptionAvailable: () => false },
}))
afterEach(() => {
  closeDatabase()
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})
it('protects manual_save without tracking', () => {
  writeBackendWorkspace({ snapshots: [{ topicId: 'abc', trigger: 'manual_save' }] })
  expect(collectProtectedEntities(getDatabase()).topicIds.has('abc')).toBe(true)
})
it('rejects historical regeneration', () => {
  expect(() => generateDailyBriefing({ dateKey: '2001-01-01' })).toThrow()
})
it('preserves a readable pinned document after offline refresh', async () => {
  const url = 'https://example.org/story'
  const good = await readAndCacheArticle({ url }, { fetchImpl: async () => new Response('<html><body><article><p>' + '这是一个测试用的离线阅读段落。'.repeat(90) + '</p></article></body></html>', { headers: { 'Content-Type': 'text/html' } }) })
  expect(good.status).toBe('ok')
  getDatabase().exec('UPDATE article_cache SET offline_pinned=1')
  const next = await readAndCacheArticle({ url, forceRefresh: true }, { fetchImpl: async () => { throw Error('offline') }, retries: 0 })
  expect(next.plainText).toBe(good.plainText)
  expect(getDatabase().prepare('SELECT status FROM article_cache').get()?.status).toBe('ok')
})
it('restores user evidence into an empty library and passes integrity checks', async () => {
  const item = await captureBackendSource({ rawInput:'海上观测台' })
  const id = item.cluster!.id
  writeBackendWorkspace({ trackings: { [id]: {status:'watching'} } })
  const backup = buildFullWorkspaceBackup()
  expect(backup.data.evidence?.sources).toHaveLength(1)
  const db = getDatabase()
  db.exec('DELETE FROM topics; DELETE FROM sources')
  const result = restoreFullWorkspaceBackupPayload(backup)
  expect(result.ok, result.error).toBe(true)
  expect(db.prepare('SELECT topic_id FROM topic_sources').get()?.topic_id).toBe(id)
  expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  expect(db.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
})
it('rejects truncated current backup', () => {
  const b = buildFullWorkspaceBackup()
  expect(validateBackupPayload({ ...b, data: { ...b.data, swarmRuns: undefined } }).ok).toBe(false)
})
it('indexes a new capture in an already populated index', async () => {
  await captureBackendSource({ rawInput: '先导测试' })
  rebuildSearchIndex()
  await captureBackendSource({ rawInput: 'qzmelody 音乐节' })
  expect(querySearchIndex({ query: 'qzmelody' }).hits.length).toBeGreaterThan(0)
})
it('counts distinct same-host subscriptions', async () => {
  for (const key of ['music','space']) {
    await syncBackendFeed('https://example.org/rss/' + key, undefined, {
      fetchImpl: async () => new Response('<rss><channel><item><title>' + key + '</title><link>https://example.org/' + key + '</link></item></channel></rss>'),
    })
  }
  expect(listBackendFeeds().map(x => x.itemCount)).toEqual([1,1])
})

function fixture(version:number){
  // Run the production DDL through exactly one version checkpoint.
  const db=new DatabaseSync(':memory:')
  const checkpoint=Error('fixture checkpoint')
  const prepare=db.prepare.bind(db)
  const spy=vi.spyOn(db,'prepare').mockImplementation(sql=>{
    const stmt=prepare(sql)
    if(sql.startsWith('INSERT OR REPLACE INTO schema_meta') && sql.replaceAll(' ','').includes("('version','"+version+"')")){
      const run=stmt.run.bind(stmt)
      vi.spyOn(stmt,'run').mockImplementation(()=>{run();throw checkpoint})
    }
    return stmt
  })
  const exec=db.exec.bind(db)
  const control=vi.spyOn(db,'exec').mockImplementation(sql=>exec(sql==='ROLLBACK'?'COMMIT':sql))
  expect(()=>migrateDatabase(db)).toThrow(checkpoint)
  control.mockRestore()
  spy.mockRestore()
  expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe(String(version))
  db.exec("INSERT INTO workspace_state VALUES(1,'{}','old')")
  return db
}
it.each([7,9,10,11,12])('upgrades a v%i checkpoint twice without losing workspace data',version=>{
  const db=fixture(version)
  try{
    migrateDatabase(db)
    migrateDatabase(db)
    expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('13')
    expect(db.prepare("SELECT updated_at FROM workspace_state").get()?.updated_at).toBe('old')
    expect(db.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  }finally{db.close()}
})
it('rolls back v13 if DDL fails halfway',()=>{
  const db=fixture(12)
  try{
    db.exec('CREATE TABLE current_board(dummy TEXT);CREATE INDEX idx_source_topics_failure ON current_board(dummy);CREATE TABLE feed_sources(dummy TEXT)')
    expect(()=>migrateDatabase(db)).toThrow()
    expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('12')
    expect(db.prepare("SELECT name FROM pragma_table_info('article_cache') WHERE name='pin_owner'").get()).toBeUndefined()
  }finally{db.close()}
})
it.each([1,2,3])('imports an actual v%i shaped backup',schemaVersion=>{
  const backup=buildFullWorkspaceBackup()
  const data={...backup.data} as Record<string,unknown>
  delete data.evidence
  if(schemaVersion<3){delete data.swarmInterviews;delete data.swarmRuns}
  if(schemaVersion<2){delete data.articleHighlights;delete data.readingProgress;delete data.dailyBriefings}
  const result=restoreFullWorkspaceBackupPayload({...backup,schemaVersion,data,manifest:undefined})
  expect(result.ok,result.error).toBe(true)
})
it('maps only a unique legacy source and preserves competing records',async()=>{
  const result=await captureBackendSource({targetMode:'new',rawInput:'旧专题迁移'})
  const id=result.topicId!
  const old='custom-topic-1'
  const ws={snapshots:[{topicId:old,sourceIds:['S1']}],changes:[],trackings:{[old]:{topicId:old}},
    customClusters:[{id:old,headline:'研究笔记',sources:[{...result.source,id:'S1',url:''}]}]}
  const mapped=migrateLegacyTopics(ws)
  expect(mapped).toMatchObject({trackings:{[id]:{topicId:id}},snapshots:[{topicId:id,sourceIds:[result.sourceId]}],customClusters:[]})
  expect(migrateLegacyTopics(mapped)).toEqual(mapped)
  await captureBackendSource({targetMode:'new',rawInput:'旧专题迁移'})
  expect(resolveLegacyTopics(ws).conflicts).toHaveLength(1)
  expect(resolveLegacyTopics(ws).workspace).toEqual(ws)
  expect(migrateLegacyTopics(ws,{legacy:old,topic:id})).toEqual(mapped)
})
it('keeps one shared story in both subscriptions',async()=>{
  for(const key of ['a','b']) await syncBackendFeed('https://example.org/'+key,undefined,{fetchImpl:async()=>new Response('<rss><channel><item><title>shared</title><link>https://example.org/news</link></item></channel></rss>')})
  const groups=listBackendFeeds().map(feed=>listBackendChannelItems({feedId:feed.id}))
  expect(groups.map(g=>g.length)).toEqual([1,1])
  expect(groups[0][0].id).toBe(groups[1][0].id)
})
