import { strict as assert } from 'node:assert'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
const read=p=>readFileSync(p,'utf8')
const files=(p,field)=>{
  const list=read(p).match(new RegExp(field+': *\\[([^\\]]+)\\]'))?.[1]
  assert(list,p)
  return [...list.matchAll(/['"]([^'"]+\.spec\.ts)['"]/g)].map(m=>m[1]).sort()
}
const mobile=files('playwright.mobile.config.ts','testMatch')
assert.deepEqual(files('playwright.config.ts','testIgnore'),mobile)
assert.deepEqual(readdirSync('e2e').filter(n=>/^mobile-.*\.spec\.ts$/.test(n)).sort(),mobile)
const permissions=read('android/app/src/main/AndroidManifest.xml').match(/<uses-permission\b[^>]+>/g)
assert.equal(permissions.filter(p=>!p.includes('tools:node="remove"')).length,7)
for(const file of ['electron-builder.yml','capacitor.config.ts','vite.mobile.config.ts','scripts/pack-skill.mjs']){
  assert.doesNotMatch(read(file),/tooling[\\/]|\.agents[\\/]/)
}
console.log('Playwright routing, manifest declarations and build configuration passed')
if(process.argv.includes('--history')){
  const base='release/r25/'
  const digest=b=>createHash('sha256').update(b).digest('hex')
  const list=read(base+'SHA256SUMS.txt')
  assert.equal(digest(list),'094b3f0539cfb1df91ac4ebecd54be189764bc96a4ff676f4a409cca10d5bd28')
  const rows=[...list.matchAll(/^([0-9a-f]{64})\s+\*?([\w.-]+)\r?$/gm)]
  assert.equal(rows.length,5)
  for(const [,hash,name] of rows){
    const bytes=readFileSync(base+name)
    assert.equal(digest(bytes),hash)
    bytes[0]^=1
    assert.notEqual(digest(bytes),hash)
  }
  console.log('Historical R25 integrity and in-memory corruption checks passed')
}
