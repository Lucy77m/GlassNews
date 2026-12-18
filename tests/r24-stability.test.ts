import { afterEach,beforeEach,expect,test,vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync,rmSync,existsSync,readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { snapshotBeforeUpgrade, listSnapshots,restoreSnapshot,checkDatabase } from '../electron/db-snapshot'
import { migrateDatabase } from '../electron/backend/database'
import { crashCounter,startSentinel } from '../electron/stability/crash-guard'
import { stale } from '../electron/stability/power-network'
import { previewRetention } from '../electron/backend/retention-preview'
import { pruneExpiredData } from '../electron/backend/storage-maintenance'
import { stripSecretsDeep } from '../electron/backup-sanitize'
import { createDomainLimiter,retryDelay } from '../electron/stability/domain-limit'
import { assetWrite,classifyFault,storage } from '../electron/stability/storage-fault'
import { sanitizeSettings } from '../src/settings/defaults'
import { recordEvent } from '../electron/backend/health-snapshot'
vi.mock('electron',()=>({app:{getPath:()=>'.'},session:{},powerMonitor:{},net:{}}))

let dir:string
beforeEach(()=>{ dir=mkdtempSync(join(tmpdir(),'gn-r24-')) })
afterEach(()=>{rmSync(dir,{recursive:true,force:true});storage.fault='';vi.useRealTimers()})

test('pre-v23 snapshots rotate, restore only by local name, and retain the replaced DB',()=>{
  const file=join(dir,'glassnews.db')
  const db=new DatabaseSync(file)
  try {
    migrateDatabase(db)
    expect(snapshotBeforeUpgrade(db,file)).toBe(false)
    db.exec("UPDATE schema_meta SET value='22' WHERE key='version'; DROP TABLE stability_events; DROP TABLE health_snapshots")
    for(let i=0;i<3;i++) expect(snapshotBeforeUpgrade(db,file)).toBe(true)
    expect(listSnapshots(file)).toHaveLength(2)
    migrateDatabase(db)
    migrateDatabase(db)
    expect(checkDatabase(db)).toBe(true)
    expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('23')
    recordEvent(db,'renderer-gone')
    expect(db.prepare('SELECT detail_json FROM stability_events').get()?.detail_json).toBe('{}')
  } finally { db.close() }
  expect(()=>restoreSnapshot(file,'../outside')).toThrow()
  restoreSnapshot(file,listSnapshots(file)[0]!)
  const copy=readdirSync(join(dir,'db-snapshots')).find(n=>n.startsWith('before-restore-'))!
  expect(existsSync(join(dir,'db-snapshots',copy,'glassnews.db'))).toBe(true)
  const restored=new DatabaseSync(file,{readOnly:true})
  try {expect(restored.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('22')}
  finally {restored.close()}
})

test('preview is reversible and protects saved sources and offline articles',()=>{
  const db=new DatabaseSync(':memory:')
  try {
    migrateDatabase(db)
    db.exec(`INSERT INTO workspace_state VALUES (1,'{"savedArticles":[{"url":"https://example.org/a"}]}','2001');
      INSERT INTO article_cache(url_hash,url,title,blocks_json,plain_text,excerpt,status,fetched_at,offline_pinned)
      VALUES ('a','https://example.org/a','','[]','','','ok','2001',0),
      ('b','https://example.org/b','','[]','','','ok','2001',1),
      ('c','https://example.org/c','','[]','','','ok','2001',0)`)
    const opts={db,userDataDir:dir}
    expect(previewRetention(90,opts).rows.deletedArticleCache).toBe(1)
    expect(db.prepare('SELECT * FROM article_cache').all()).toHaveLength(3)
    expect(pruneExpiredData(90,opts).deletedArticleCache).toBe(1)
    expect(db.prepare('SELECT url_hash FROM article_cache ORDER BY url_hash').all().map(r=>r.url_hash)).toEqual(['a','b'])
  } finally {db.close()}
})

test.each([0,-1,0.5,3651,Infinity,NaN])('reject unsafe retention %s',days=>{
  expect(()=>previewRetention(days)).toThrow()
})
test('default retention is opt in and crash recovery defaults on',()=>{
  const settings=sanitizeSettings({version:1})
  expect(settings.maintenance?.autoRetention).toEqual({enabled:false,keepDays:90})
  expect(settings.stability?.crashRecovery).toBe(true)
  expect(stripSecretsDeep({data:{stability_events:[1],health_snapshots:[2]}})).toEqual({data:{}})
})
test('detect previous unclean session and clear sentinel on exit',()=>{
  expect(startSentinel(dir).unclean).toBe(false)
  const next=startSentinel(dir)
  expect(next.unclean).toBe(true)
  next.close()
  expect(startSentinel(dir).unclean).toBe(false)
})
test('sliding crash window and strict resume threshold',()=>{
  const hit=crashCounter()
  expect([0,1,300001,300001].map(hit)).toEqual([false,false,false,true])
  expect(stale(0,900000)).toBe(false)
  expect(stale(0,900001)).toBe(true)
})
test.each(['ENOSPC','EACCES','EROFS','SQLITE_BUSY','SQLITE_FULL','SQLITE_READONLY'])('recognizes %s',code=>{
  expect(classifyFault({code})).toBe(code)
})
test('retry transient writes, propagate persistent errors',async()=>{
  const call=vi.fn().mockRejectedValueOnce({errcode:5}).mockResolvedValueOnce(1)
  expect(await assetWrite(call)).toBe(1)
  expect(call).toHaveBeenCalledTimes(2)
  await expect(assetWrite(()=>{throw Error('EROFS')})).rejects.toThrow('EROFS')
  expect(storage.fault).toBe('EROFS')
})
test('per-host queue respects Retry-After without blocking other hosts',async()=>{
  vi.useFakeTimers({toFake:['Date']})
  const request=vi.fn(async()=>new Response(null,{status:429,headers:{'retry-after':'60'}}))
  const fetch=createDomainLimiter()(request)
  await Promise.all(['https://a.org/1','https://a.org/2','https://b.org/3'].map(url=>fetch(url)))
  expect(request).toHaveBeenCalledTimes(2)
  vi.setSystemTime(Date.now()+60001)
  await fetch('https://a.org/4')
  expect(request).toHaveBeenCalledTimes(3)
  expect(retryDelay(new Date(120000).toUTCString(),1,0)).toBe(120000)
  expect(retryDelay(null,3,0)).toBeGreaterThanOrEqual(8000)
})
