import { _electron } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdtempSync,mkdirSync,writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

mkdirSync('artifacts/r24',{recursive:true})
const samples=[]
for(let i=0;i<5;i++){
  const dir=mkdtempSync(join(tmpdir(),'gn-cold-'))
  const start=performance.now()
  const app=await _electron.launch({args:['.','--user-data-dir='+dir]})
  try {
    const page=await app.firstWindow()
    await page.locator('[data-workspace-rail]').first().waitFor()
    samples.push({ms:Math.round(performance.now()-start),rssMb:await app.evaluate(()=>Math.round(process.memoryUsage().rss/1048576))})
  } finally {await app.close()}
}
const p95=Math.max(...samples.map(s=>s.ms))
const budget=3662*1.1
console.log({p95,budget,samples})
writeFileSync('artifacts/r24/cold.json',JSON.stringify({p95,budget,samples}))
if(p95>budget) process.exitCode=1
const runner=fileURLToPath(new URL('../../node_modules/vitest/vitest.mjs',import.meta.url))
for(const args of [[runner,'run','tests/r24-performance.test.ts'],['scripts/archive/benchmark-r23.mjs']]){
  const result=spawnSync(process.execPath,args,{stdio:'inherit',env:{...process.env,GLASSNEWS_R24_BENCHMARK:'1'}})
  if(result.status!==0) process.exitCode=1
}
