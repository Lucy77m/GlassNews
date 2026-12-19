import { _electron as electron } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { resolve,join } from 'node:path'
import assert from 'node:assert/strict'

const dir=mkdtempSync(resolve('artifacts/agent-tooling/uia-'))
const tool=resolve('artifacts/agent-tooling/tools/node_modules/@microsoft/winappcli/bin/win-x64/winapp.exe')
const env={...process.env,GLASSNEWS_DISABLE_TRAY:'1',WINAPP_CLI_TELEMETRY_OPTOUT:'1',DOTNET_CLI_TELEMETRY_OPTOUT:'1'}
delete env.ELECTRON_RUN_AS_NODE
// Reuse the offline fixture's adapter IDs, never read user settings.
const fixture=readFileSync('scripts/verify-r21-visual-matrix.mjs','utf8')
const ids=fixture.match(/const ADAPTER_IDS = \[([^\]]+)\]/)?.[1].match(/'[\w-]+'/g)
assert(ids?.length)
const enabledAdapters=Object.fromEntries(ids.map(id=>[id.slice(1,-1),false]))
writeFileSync(join(dir,'settings.json'),JSON.stringify({
  sources:{rssCatalogVersion:4,enabledAdapters,enabledPlatforms:{weibo:false,zhihu:false,bilibili:false,cls:false,x:false,reddit:false,hn:false,rss:false},cnRssPresets:[],globalRssPresets:[],customRssUrls:[],enabledSourcePacks:{}},
  updates:{autoCheckOnStartup:false}
}))
const app=await electron.launch({args:['.','--user-data-dir='+dir,'--force-renderer-accessibility'],env})
try{
  const page=await app.firstWindow()
  await page.getByRole('navigation',{name:'核心视图'}).waitFor({timeout:30000})
  const id=app.process().pid
  const hwnd=await app.evaluate(({BrowserWindow})=>{
    const wins=BrowserWindow.getAllWindows().filter(w=>w.isVisible())
    if(wins.length!==1) throw Error('Ambiguous window')
    return wins[0].getNativeWindowHandle().readUInt32LE()
  })
  const tree=execFileSync(tool,['ui','inspect','-a',String(id),'-w',String(hwnd),'--depth','32'],{env,encoding:'utf8',timeout:20000,windowsHide:true})
  writeFileSync(join(dir,'tree.txt'),tree)
  assert.match(tree,/核心视图|实时热点|平台与频道/)
  const window=await app.browserWindow(page)
  await window.evaluate(w=>w.minimize())
  await page.waitForTimeout(500)
  assert(await window.evaluate(w=>w.isMinimized()))
  await window.evaluate(w=>w.restore())
  await page.waitForTimeout(500)
  assert(!(await window.evaluate(w=>w.isMinimized())))
  console.log('UIA tree, minimize and restore passed',dir)
} finally {await app.close()}
