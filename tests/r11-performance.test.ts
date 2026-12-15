import {it,expect,vi} from 'vitest'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {getDatabase,closeDatabase} from '../electron/backend/database'
import {captureBackendSource,listBackendClusters,saveSource} from '../electron/backend/topic-store'
import {listBackendChannelItems} from '../electron/backend/channel-queries'
import {writeSnapshot} from '../electron/backend/snapshots'
import {querySearchIndex,rebuildSearchIndex,refreshPendingIndex} from '../electron/backend/search-index'
const dir=mkdtempSync(join(tmpdir(),'gn-perf-'))
vi.mock('electron',()=>({app:{getPath:()=>dir}}))
it('measures fixed 1k and 5k datasets after warm-up',async()=>{
const db=getDatabase()
const report=[]
try{
const x=await captureBackendSource({rawInput:'测试标题'})
const source=x.source!,cluster=x.cluster!
const add=db.prepare('INSERT INTO topics (id,headline,neutral_summary,domain_theme,tags_json,heat_index,temperature_gap_score,temperature_gap_label,sparkline_json,updated_at) SELECT ?,headline,neutral_summary,domain_theme,tags_json,heat_index,temperature_gap_score,temperature_gap_label,sparkline_json,updated_at FROM topics WHERE id=?')
let n=1
for(const goal of [1000,5000]){
db.exec('BEGIN')
for(;n<goal;n++){const id='t'+n;add.run(id,cluster.id);saveSource({...source,id:'s'+n,url:'https://example.org/'+n,title:'测试标题新主题'+n},{},id);writeSnapshot(id,'feed_sync')}
db.exec('COMMIT')

rebuildSearchIndex(db)
function measure(fn:()=>unknown){
  fn()
  const times=Array.from({length:20},()=>{const start=performance.now();fn();return performance.now()-start}).sort((a,b)=>a-b)
  return {p50:times[9],p95:times[18]}
}
const page=()=>listBackendClusters({offset:0,limit:200})
const metrics={goal,bytes:Buffer.byteLength(JSON.stringify(page())),list:measure(page),
  channel:measure(()=>listBackendChannelItems({platform:'manual',limit:80})),
  search:measure(()=>querySearchIndex({query:'新主题123'})),
  incremental:measure(()=>{db.exec("UPDATE sources SET title=title||'x' WHERE id IN (SELECT id FROM sources LIMIT 100)");refreshPendingIndex(db)})}
report.push(metrics)
}
mkdirSync('artifacts/reports',{recursive:true})
writeFileSync('artifacts/reports/performance-report.json',JSON.stringify(report,null,2))
for(const m of report){
  expect(m.bytes).toBeLessThanOrEqual(2000000)
  expect(m.list.p95).toBeLessThanOrEqual(100)
  expect(m.channel.p95).toBeLessThanOrEqual(50)
  expect(m.search.p95).toBeLessThanOrEqual(100)
  expect(m.incremental.p95).toBeLessThanOrEqual(100)
}
expect(db.prepare('EXPLAIN QUERY PLAN SELECT topic_id FROM topic_sources WHERE source_id=?').get('s1')?.detail).toContain('idx_source_topics')
}finally{closeDatabase();rmSync(dir,{recursive:true,force:true})}
},30000)
