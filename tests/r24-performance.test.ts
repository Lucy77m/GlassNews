import { test,expect,vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync,rmSync,mkdirSync,writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrateDatabase } from '../electron/backend/database'
import { snapshotBeforeUpgrade } from '../electron/db-snapshot'
import { getHealthSummary } from '../electron/backend/health-snapshot'
import { previewRetention } from '../electron/backend/retention-preview'
vi.mock('electron',()=>({app:{getPath:()=>'.'}}))

test.runIf(process.env.GLASSNEWS_R24_BENCHMARK==='1')('R24 million-row database P95',()=>{
  const dir=mkdtempSync(join(tmpdir(),'gn-bench-'))
  const dbPath=join(dir,'sample.db')
  const db=new DatabaseSync(dbPath)
  const samples:number[][]=[]
  try {
    migrateDatabase(db)
    db.exec("CREATE TABLE bench AS WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<1000000) SELECT x,printf('%064d',x) payload FROM n")
    for(let i=0;i<5;i++){
      db.exec("DROP TABLE stability_events; DROP TABLE health_snapshots; UPDATE schema_meta SET value='22' WHERE key='version'")
      const t=performance.now()
      expect(snapshotBeforeUpgrade(db,dbPath)).toBe(true)
      migrateDatabase(db)
      const m=performance.now()
      getHealthSummary(db,dbPath)
      const h=performance.now()
      previewRetention(90,{db,dbPath,userDataDir:dir})
      samples.push([m-t,h-m,performance.now()-h])
    }
    const budgets=[197.1249,137.3736,5.4711].map(n=>n*1.1)
    const p95=budgets.map((_,i)=>Math.max(...samples.map(row=>row[i]!)))
    mkdirSync('artifacts/r24',{recursive:true})
    writeFileSync('artifacts/r24/performance.json',JSON.stringify({p95,budgets,samples}))
    p95.forEach((n,i)=>expect(n).toBeLessThanOrEqual(budgets[i]!))
  } finally {db.close();rmSync(dir,{recursive:true,force:true})}
},60000)
