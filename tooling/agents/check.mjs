import { strict as assert } from 'node:assert'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, cpSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

const here = dirname(fileURLToPath(import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'gn-check-'))
const dest = join(dir,'.agents/skills')
const run = (...args) => spawnSync(process.execPath,[join(here,'restore.mjs'),'--root',dir,...args],{encoding:'utf8'})
const plan=run('--plan')
assert.equal(plan.status,0,plan.stderr)
assert(!existsSync(dest))
const manifestData=JSON.parse(readFileSync(join(here,'manifest.json'),'utf8'))
const expectedProject=manifestData.filter(e=>e.source==='project').length
const expectedGlassnews=manifestData.filter(e=>e.source==='project' && e.name.startsWith('glassnews-')).length
const first=run('--apply')
assert.equal(first.status,0,first.stderr)
assert.equal(first.stdout.match(/CREATED glassnews-/g)?.length,expectedGlassnews)
assert.equal(first.stdout.match(/CREATED /g)?.length,expectedProject)
const again=run('--apply')
assert.equal(again.status,0,again.stderr)
assert(!again.stdout.includes('CREATED'))
const claudePlan=run('--plan','--claude')
assert.equal(claudePlan.status,0,claudePlan.stderr)
assert.equal(claudePlan.stdout.match(/LINK_ADD /g)?.length,expectedProject)
const claudeApply=run('--apply','--claude')
assert.equal(claudeApply.status,0,claudeApply.stderr)
assert.equal(claudeApply.stdout.match(/LINKED /g)?.length,expectedProject)
const claudeAgain=run('--apply','--claude')
assert.equal(claudeAgain.status,0,claudeAgain.stderr)
assert(!claudeAgain.stdout.includes('LINKED '))
const bad=join(dest,'glassnews-desktop-qa','SKILL.md')
writeFileSync(bad,'local edit')
assert.match(run('--apply').stderr,/Conflict/)
assert.equal(readFileSync(bad,'utf8'),'local edit')
const isolated=join(dir,'copy')
cpSync(join(here,'../agent-skills'),join(isolated,'agent-skills'),{recursive:true})
cpSync(here,join(isolated,'agents'),{recursive:true})
const manifest=join(isolated,'agents/manifest.json')
const data=JSON.parse(readFileSync(manifest,'utf8'))
for(const [key,value,pattern] of [['sha256','0',/Invalid source/],['name','../escape',/Invalid or duplicate/]]){
  writeFileSync(manifest,JSON.stringify([{...data[0],[key]:value}]))
  const result=spawnSync(process.execPath,[join(isolated,'agents/restore.mjs'),'--root',dir,'--apply'],{encoding:'utf8'})
  assert.match(result.stderr,pattern)
}
console.log('Restore checks passed: preview, apply, repeat, conflict, digest, traversal')
if(process.argv.includes('--mcp')){
  const root=resolve(here,'../..')
  const db=join(dir,'blank')
  const req=['initialize','tools/list','resources/list','prompts/list','tools/call'].map((method,i)=>JSON.stringify({
    jsonrpc:'2.0',id:i+1,method,params:i===4?{name:'curate_topic_cluster',arguments:{action:'merge'}}:
      i===0?{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'contract',version:'1'}}:{}
  })).join('\n')
  const output=execFileSync(process.execPath,[join(root,'out/cli/glassnews.mjs'),'mcp','--data-dir',db],{input:req+'\n',encoding:'utf8'})
  const replies=output.trim().split('\n').map(line=>JSON.parse(line))
  assert.equal(replies.length,5)
  assert(replies[0].result.protocolVersion)
  for(const [i,key] of ['tools','resources','prompts'].entries()){
    const list=replies[i+1].result[key]
    assert.equal(list.length,[51,9,7][i])
    if(process.argv.includes('--inspector')){
      const proof=JSON.parse(readFileSync(join(process.argv[process.argv.indexOf('--inspector')+1] ?? join(root,'artifacts/agent-tooling'),key+'.json'),'utf8'))
      const ids=items=>items.map(item=>item.uri??item.name).sort()
      assert.deepEqual(ids(list),ids(proof[key]))
    }
  }
  assert.match(JSON.stringify(replies[4]),/WRITE_DISABLED/)
  assert(!existsSync(join(db,'glassnews.db')))
  console.log('MCP 51/9/7 and disabled write passed')
}
