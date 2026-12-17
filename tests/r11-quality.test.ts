import {writeFileSync,existsSync} from 'node:fs'
import {recoverPendingRestore} from '../electron/backup-service'
import {readBackendWorkspace} from '../electron/backend/topic-store'
import {createSerializedSave} from '../src/lib/serialized-save'
import {runBackendDebate,listBackendDebateRuns} from '../electron/backend/debate-runner'
import {syncBackendAll} from '../electron/backend/sync-engine'
import {createHash} from 'node:crypto'
import {createWorkspaceFromSeeds} from '../src/lib/workspace-store'
import {saveManualTopicSnapshot} from '../src/lib/workspace-actions'
import {pruneExpiredData} from '../electron/backend/storage-maintenance'
import {reclusterRecentTopics} from '../electron/backend/recluster'
import {migrateGitHub} from '../electron/backend/github-storage'
import {DatabaseSync} from 'node:sqlite'
import {migrateDatabase} from '../electron/backend/database'
import {migrateLegacyTopics,resolveLegacyTopics} from '../electron/backend/topic-identity'
import {listBackendChannelItems,listBackendChannelPreviews} from '../electron/backend/channel-queries'
import { afterEach, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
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
  for(const response of [new Response('Forbidden',{status:403}), new Response('<html></html>'),new Response('bad gateway',{status:502})]){
    const fallback=await readAndCacheArticle({url,forceRefresh:true},{fetchImpl:async()=>response,retries:0})
    expect(fallback.plainText).toBe(good.plainText)
    expect(fallback.error).toContain('刷新失败')
  }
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

function fixture(version:number):DatabaseSync{
  if(version===8){
    const database=fixture(7)
    migrateGitHub(database)
    return database
  }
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
it('exports a synthetic v12 profile for the isolated packaged upgrade',()=>{
  const db=fixture(12)
  try{
    db.exec("DELETE FROM workspace_state")
    const url='https://example.org/r11-fixture'
    db.prepare("INSERT INTO article_cache(url_hash,url,title,blocks_json,plain_text,status,content_source,fetched_at,offline_pinned) VALUES(?,?,'验收样文',?,?,'ok','readability',?,1)")
      .run(createHash('sha256').update(url).digest('hex').slice(0,24),url,JSON.stringify([{type:'paragraph',text:'R11 离线正文'}]),'R11 离线正文',new Date().toISOString())
    mkdirSync('artifacts/e2e',{recursive:true})
    const path='artifacts/e2e/fixture-v12.sqlite'
    rmSync(path,{force:true})
    db.prepare('VACUUM INTO ?').run(path)
  }finally{db.close()}
})
it.each([7,8,9,10,11,12])('upgrades a v%i checkpoint twice without losing workspace data',version=>{
  const db=fixture(version)
  try{
    migrateDatabase(db)
    migrateDatabase(db)
    expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('16')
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

it.each([7,30,90])('retains actual manual snapshots after regroup and %i day pruning',async days=>{
  const result=await captureBackendSource({rawInput:'海洋浮标气象数据'})
  const db=getDatabase()
  db.exec("UPDATE sources SET platform='rss'")
  const {workspace}=saveManualTopicSnapshot(createWorkspaceFromSeeds([],[]),result.cluster!)
  expect(workspace.trackings[result.topicId!].status).toBe('untracked')
  writeBackendWorkspace(workspace)
  expect(reclusterRecentTopics().protectedTopics).toBe(1)
  pruneExpiredData(days,{nowMs:Date.now()+(days+1)*86400000})
  expect(db.prepare('SELECT source_id FROM topic_sources WHERE topic_id=?').get(result.topicId!)?.source_id).toBe(result.sourceId)
})
it('unpins briefing-only articles after the last reference while keeping legacy and manual pins',()=>{
  const db=getDatabase()
  const day=86400000
  const iso=(days:number)=>new Date(Date.now()-days*day).toISOString()
  for(const owner of ['briefing','legacy','user']){
    db.prepare("INSERT INTO article_cache(url_hash,url,title,blocks_json,plain_text,status,content_source,fetched_at,offline_pinned,pin_owner) VALUES(?,?,?,'[]','正文','ok','readability',?,1,?)")
      .run(owner,'https://example.org/'+owner,owner,iso(100),owner)
  }
  for(const age of [95,85]){
    db.prepare("INSERT INTO daily_briefings(id,date_key,generated_at,payload_json) VALUES(?,?,?,'{}')").run(String(age),String(age),iso(age))
    db.prepare("INSERT INTO briefing_article_refs VALUES(?,'briefing')").run(String(age))
  }
  pruneExpiredData(7)
  expect(db.prepare('SELECT COUNT(*) n FROM briefing_article_refs').get()?.n).toBe(1)
  expect(db.prepare('SELECT COUNT(*) n FROM article_cache').get()?.n).toBe(3)
  pruneExpiredData(7,{nowMs:Date.now()+10*day})
  expect(db.prepare('SELECT url_hash FROM article_cache ORDER BY url_hash').all().map(r=>r.url_hash)).toEqual(['legacy','user'])
})
it('rejects a failed required query instead of exporting empty subscriptions',()=>{
  getDatabase().exec('DROP TABLE feeds')
  expect(()=>buildFullWorkspaceBackup()).toThrow()
})
it('retains the newer conflicting target evidence when restoring the older copy',async()=>{
  const sample=await captureBackendSource({rawInput:'原本新闻'})
  const b=buildFullWorkspaceBackup()
  const db=getDatabase()
  db.prepare("UPDATE sources SET title='后续报道' WHERE id=?").run(sample.sourceId!)
  expect(restoreFullWorkspaceBackupPayload(b).ok).toBe(true)
  expect(db.prepare("SELECT title FROM sources").all().map(s=>s.title).sort()).toEqual(['原本新闻','后续报道'])
  expect(db.prepare("SELECT COUNT(*) n FROM topic_sources").get()?.n).toBe(2)
})

it('coalesces duplicate debate requests per topic while letting another topic run',async()=>{
  const a=await captureBackendSource({targetMode:'new',rawInput:'甲专题'})
  const b=await captureBackendSource({targetMode:'new',rawInput:'乙专题'})
  const fetcher=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>new Response('unavailable',{status:503}))
  try{
    const run=(clusterId:string)=>runBackendDebate({clusterId,providerId:'local',kind:'ollama',model:'demo',maxRounds:2,baseUrl:'http://127.0.0.1:11434'})
    const first=run(a.topicId!)
    const other=run(b.topicId!)
    const again=run(a.topicId!)
    expect(first).toBe(again)
    expect(listBackendDebateRuns().filter(r=>r.status==='running')).toHaveLength(2)
    await Promise.all([first,other,again])
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(listBackendDebateRuns().filter(r=>r.status==='failed')).toHaveLength(2)
  }finally{fetcher.mockRestore()}
})
it('treats zero sources, total failure and partial success separately',async()=>{
  const sync=(customRssUrls:string[])=>syncBackendAll({customRssUrls,enabledAdapterIds:[],retries:0,
    fetchImpl:async url=>String(url).endsWith('/ok')
      ?new Response('<rss><channel><item><title>news</title><link>https://example.org/news</link></item></channel></rss>')
      :new Response('unavailable',{status:503})})
  expect(await sync([])).toMatchObject({ok:false,feedResults:[],adapterResults:[]})
  expect((await sync(['https://example.org/fail'])).ok).toBe(false)
  const mixed=await sync(['https://example.org/error','https://example.org/ok'])
  expect(mixed.ok).toBe(true)
  expect(mixed.feedResults.map(f=>f.ok).sort()).toEqual([false,true])
})

it.each(['database','index','files'])('rolls back an injected failure during %s restore',async phase=>{
  writeBackendWorkspace({marker:'incoming'})
  const incoming=buildFullWorkspaceBackup()
  writeBackendWorkspace({marker:'original'})
  const db=getDatabase()
  const exec=db.exec.bind(db)
  let injected=false
  vi.spyOn(db,'exec').mockImplementation(sql=>{
    if((phase==='database'&&sql==='DELETE FROM feeds')||(phase==='index'&&sql.includes('SAVEPOINT gn_rebuild_search_index')&&!injected)){
      injected=true
      throw Error('simulated '+phase)
    }
    return exec(sql)
  })
  const result=restoreFullWorkspaceBackupPayload(incoming,{failBeforeFileWrite:phase==='files'})
  expect(injected||phase==='files').toBe(true)
  expect(result).toMatchObject({ok:false,rolledBack:true})
  expect(readBackendWorkspace()).toEqual({marker:'original'})
  expect(existsSync(join(dir,'restore-pending.json'))).toBe(false)
})
it('replays the restore journal on startup, then removes it exactly once',()=>{
  writeBackendWorkspace({marker:'incoming'})
  const incoming=buildFullWorkspaceBackup()
  writeBackendWorkspace({marker:'original'})
  const result=restoreFullWorkspaceBackupPayload(incoming)
  expect(result.ok,result.error).toBe(true)
  expect(readBackendWorkspace()).toEqual({marker:'incoming'})
  closeDatabase()
  writeFileSync(join(dir,'restore-pending.json'),JSON.stringify({backupDir:result.backupDir,hadWorkspace:false,hadSettings:false,hadDb:true}))
  recoverPendingRestore()
  recoverPendingRestore()
  expect(readBackendWorkspace()).toEqual({marker:'original'})
  expect(existsSync(join(dir,'restore-pending.json'))).toBe(false)
})
it('flush waits for newer writes during exit and reports retryable failures',async()=>{
  const saved:number[]=[]
  let fail=true
  const queue=createSerializedSave<number>(async n=>{
    await Promise.resolve()
    if(n===3&&fail) throw Error('disk full')
    saved.push(n)
  },()=>{})
  queue.schedule(1)
  const exit=queue.flush()
  queue.schedule(2)
  await exit
  expect(saved).toEqual([1,2])
  queue.schedule(3)
  await expect(queue.flush()).rejects.toThrow('disk full')
  fail=false
  queue.retry()
  await queue.flush()
  expect(saved).toEqual([1,2,3])
  await queue.discardPending()
})

it('uses only the active board, same rank ordering and boost/mute filters for preview and reader',async()=>{
  const db=getDatabase()
  for(const rank of [27,7,1,26,3,2,6,4,5]){
    const r=await captureBackendSource({rawInput:'榜单第'+rank+'位'})
    db.prepare("UPDATE sources SET platform='zhihu',source_rank=? WHERE id=?").run(rank,r.sourceId!)
    if(rank!==2)db.prepare("INSERT INTO current_board VALUES('zhihu',?,'active')").run(r.sourceId!)
  }
  const options={limit:5,mutedKeywords:['第4位'],boostKeywords:['第26位']}
  const preview=listBackendChannelPreviews({...options,channels:[{platform:'zhihu'}]}).previews[0]
  const page=listBackendChannelItems({...options,platform:'zhihu'})
  expect(page.map(i=>i.sourceRank)).toEqual([26,1,3,5,6])
  expect(preview.items.map(i=>i.id)).toEqual(page.map(i=>i.id))
  const more=listBackendChannelItems({...options,platform:'zhihu',offset:5})
  expect(more.map(i=>i.sourceRank)).toEqual([7,27])
})
