import { expect, test, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { migrateDatabase } from '../electron/backend/database'
import { getHealthSummary, recordEvent } from '../electron/backend/health-snapshot'
import { pruneExpiredData } from '../electron/backend/storage-maintenance'

vi.mock('electron',()=>({app:{getPath:()=>'.'}}))

test('seven simulated days with 100k sources, daily pruning and bounded local telemetry',()=>{
  const dir=mkdtempSync(join(tmpdir(),'gn-soak-'))
  const dbPath=join(dir,'soak.db')
  const db=new DatabaseSync(dbPath)
  vi.useFakeTimers({toFake:['Date']})
  try {
    const start=Date.UTC(2026,0,1)
    vi.setSystemTime(start)
    db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL')
    migrateDatabase(db)
    db.prepare(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<100000)
      INSERT INTO sources(id,url,platform,region,title,excerpt,published_at,captured_at,sentiment,content_hash,raw_payload)
      SELECT x,'https://example.org/'||x,'rss','cn',x,'',?,?,'neutral',x,'{}' FROM n`).run(new Date().toISOString(),new Date().toISOString())
    const tick=db.prepare('UPDATE sources SET captured_at=? WHERE rowid BETWEEN ? AND ?')
    const sample=()=>getHealthSummary(db,dbPath)
    const prune=()=>pruneExpiredData(90,{db,dbPath,userDataDir:dir})
    prune()
    // Fill both rolling windows before measuring steady-state growth.
    for(let i=0;i<500;i++){
      recordEvent(db,'resume-catchup')
      if (i<400) sample()
    }
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    const bytes=statSync(dbPath).size
    const warm=process.memoryUsage().rss
    for(let hour=0;hour<168;hour++){
      vi.setSystemTime(start+hour*3600000)
      const row=1+(hour*50)%100000
      tick.run(new Date().toISOString(),row,row+49)
      for(let slot=0;slot<4;slot++){
        vi.setSystemTime(start+hour*3600000+slot*900000)
        recordEvent(db,'resume-catchup')
        sample()
      }
      if (hour%24===23) {
        expect(prune().deletedSources).toBe(0)

      }
    }
    const end=sample()
    expect(end.counts.sources).toBe(100000)
    expect(end.counts.health_snapshots).toBe(400)
    expect(end.counts.stability_events).toBe(500)
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    expect(statSync(dbPath).size).toBeLessThan(bytes*1.2)
    expect(process.memoryUsage().rss).toBeLessThanOrEqual(warm*1.2)
  } finally {vi.useRealTimers();db.close();rmSync(dir,{recursive:true,force:true})}
},120000)
