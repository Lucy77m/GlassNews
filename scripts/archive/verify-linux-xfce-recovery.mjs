/**
 * Two native XFCE parity gates. ONLY run inside a throwaway X11/XFCE session:
 * the test intentionally stops that session's panel. Requires the default
 * StatusNotifier panel and an installed .deb, with Chromium sandbox enabled.
 * GLASSNEWS_DISPOSABLE_DESKTOP=1 node scripts/archive/verify-linux-xfce-recovery.mjs
 */
import { _electron as electron, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const timeout = process.argv.includes('--slow-host') ? 90_000 : 30_000
const dir = mkdtempSync(join(tmpdir(), 'gn-xfce-parity-'))
const out = 'artifacts/reports'
mkdirSync(out, { recursive: true })
const report = { session: 'X11/XFCE', capture: [], mainErrors: [], pageErrors: [] }
let app
let page

function hasPanelHost() {
  try {
    return execFileSync('gdbus', ['call', '--session', '--dest', 'org.kde.StatusNotifierWatcher',
      '--object-path', '/StatusNotifierWatcher', '--method', 'org.freedesktop.DBus.Properties.Get',
      'org.kde.StatusNotifierWatcher', 'IsStatusNotifierHostRegistered'], { encoding: 'utf8', timeout: 4000,
      stdio: ['ignore','pipe','ignore'] }).includes('true')
  } catch { return false }
}
async function geometry(button) {
  return button.evaluate(el => {
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return { viewport: [innerWidth,innerHeight], button: [r.left,r.top,r.right,r.bottom], y: scrollY,
      inView: r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      hit: hit === el || el.contains(hit) }
  })
}
async function windowState(kind) {
  return app.evaluate(({BrowserWindow},kind) => {
    const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('#capture') === (kind === 'capture'))
    return win ? { visible: win.isVisible(), focused: win.isFocused(), id: win.id } : null
  },kind)
}
try {
  expect(process.env.GLASSNEWS_DISPOSABLE_DESKTOP).toBe('1')
  expect(process.env.XDG_SESSION_TYPE).toBe('x11')
  expect(process.env.XDG_CURRENT_DESKTOP?.toLowerCase()).toContain('xfce')
  expect(hasPanelHost()).toBe(true)
  app = await electron.launch({
    executablePath: process.env.GLASSNEWS_TEST_EXE || '/opt/GlassNews/glassnews',
    chromiumSandbox: true, timeout,
    args:['--user-data-dir='+dir, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
    env:{ ...process.env, GLASSNEWS_DISABLE_UPDATE_CHANNEL:'1' },
  })
  const child = app.process()
  child.stderr.on('data', data => report.mainErrors.push(...String(data).split('\n').filter(line =>
    /Error occurred in handler|A JavaScript error occurred|UnhandledPromiseRejection/i.test(line))))
  page = await app.firstWindow({timeout})
  page.on('pageerror', e => report.pageErrors.push(String(e)))
  await expect(page.getByRole('navigation',{name:'核心视图'})).toBeVisible({timeout})
  const caps = await page.evaluate(() => window.glassNewsDesktop.getRuntimeCapabilities())
  expect(caps).toMatchObject({platform:'linux',isPackaged:true,trayEnabled:true})
  expect(await app.evaluate(({app}) => app.commandLine.hasSwitch('no-sandbox'))).toBe(false)

  let capture
  for (const [width,height] of [[660,460],[540,380]]) {
    const opened = capture ? undefined : app.waitForEvent('window',{timeout})
    await page.evaluate(() => window.glassNewsDesktop.openCapture())
    if (!capture) capture = await opened
    await app.evaluate(({BrowserWindow},s) => {
      const windows = BrowserWindow.getAllWindows()
      windows.find(w=>w.webContents.getURL().includes('#capture'))?.setContentSize(...s)
    },[width,height])
    await capture.waitForFunction(([w,h])=>innerWidth===w && innerHeight===h,[width,height],{timeout})
    await capture.getByRole('radio',{name:'新建本地热点'}).click()
    await capture.getByLabel('新议题标题').fill('QuartzCapture'+width)
    await capture.getByLabel('输入或粘贴链接与讨论摘录').fill(
      'A longer English article excerpt verifies that the translated-source notice does not cover the action. https://example.org/capture-'+width)
    await expect(capture.getByText(/已识别为.*素材/)).toBeAttached({timeout})
    await capture.evaluate(()=>document.fonts.ready.then(()=>true))
    const save = capture.getByRole('button',{name:'仅保存到本地并更新变化'})
    await expect.poll(()=>geometry(save),{timeout}).toMatchObject({inView:true,hit:true,y:0})
    const before = await geometry(save)
    await capture.screenshot({path:out+'/linux-capture-'+width+'.png', timeout})
    await save.click({noWaitAfter:true})
    await expect.poll(()=>windowState('capture'),{timeout}).toMatchObject({visible:false})
    await expect.poll(()=>windowState('main'),{timeout}).toMatchObject({visible:true,focused:true})
    await expect.poll(()=>page.evaluate(async q=>
      (await window.glassNewsDesktop.searchQuery({query:q,scope:'topics'})).hits.length,'QuartzCapture'+width),{timeout}).toBe(1)
    report.capture.push({before,indexed:true,returnedToMain:true})
    console.log('CAPTURE_PARITY_PASS', JSON.stringify(before))
  }

  const close = page.getByRole('button',{name:'关闭窗口',exact:true})
  const before = await windowState('main')
  await close.click()
  await expect.poll(()=>windowState('main'),{timeout}).toMatchObject({visible:false,id:before.id})
  expect(child.exitCode).toBe(null)
  execFileSync('xfce4-panel',['--quit'],{timeout:15000})
  await expect.poll(hasPanelHost,{timeout}).toBe(false)
  const panelGoneAt = Date.now()
  await expect.poll(()=>windowState('main'),{timeout}).toMatchObject({visible:true,id:before.id})
  expect(child.exitCode).toBe(null)
  report.tray = {sameInstance:true,recoveredAfterMs:Date.now()-panelGoneAt}
  await close.click({noWaitAfter:true})
  await expect.poll(()=>child.exitCode,{timeout}).toBe(0)
  const db = new DatabaseSync(join(caps.userDataDir,'glassnews.db'),{readOnly:true})
  try {
    report.tray.integrity = db.prepare('PRAGMA integrity_check').get().integrity_check
    expect(report.tray.integrity).toBe('ok')
  } finally { db.close() }
  expect(report.mainErrors).toEqual([])
  expect(report.pageErrors).toEqual([])
  console.log('PANEL_RECOVERY_PASS',JSON.stringify(report.tray))
} catch(e) {
  report.error = String(e.stack ?? e)
  console.error(report.error)
  await page?.screenshot({path:out+'/linux-xfce-recovery-failure.png',timeout:7000}).catch(()=>{})
  process.exitCode = 1
} finally {
  await app?.close().catch(()=>{})
  writeFileSync(out+'/linux-xfce-recovery.json',JSON.stringify(report,null,2)+'\n')
  // A throwaway guest can separately check that package removal leaves its
  // isolated profile intact. Normal runs still clean up the profile here.
  if (!report.error && process.env.GLASSNEWS_DISPOSABLE_DESKTOP === '1' &&
      process.env.GLASSNEWS_QA_RETAIN_PROFILE === '1') {
    writeFileSync(join(tmpdir(),'gn-stock.dbpath'),join(dir,'glassnews.db')+'\n', {mode:0o600})
  } else {
    rmSync(dir,{recursive:true,force:true,maxRetries:5})
  }
}
