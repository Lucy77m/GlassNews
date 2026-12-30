/**
 * Stage R7 · 桌面化、更新通道、跨视图已读/键盘刷流、存储/备份与单实例实窗验收
 *
 * 前置：`pnpm build`（本脚本直接启动 `out/main/index.js`）。
 * 运行：`pnpm verify:r7`
 */
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verificationArtifacts } from './qa/verification-artifacts.mjs'
import { _electron as electron, expect } from '@playwright/test'

const userDataDir = mkdtempSync(join(tmpdir(), 'gn-r7-userdata-'))
const linux = process.platform === 'linux'
const env = { ...process.env, GLASSNEWS_DISABLE_TRAY: '1', ELECTRON_ENABLE_LOGGING: '0' }
delete env.ELECTRON_RUN_AS_NODE
if (linux) env.XDG_CONFIG_HOME = join(userDataDir, 'config')
const outDir = join(process.cwd(), verificationArtifacts(), 'screenshots')
mkdirSync(outDir, { recursive: true })

const report = {
  stage: 'R7',
  userDataDir,
  checks: [],
  consoleErrors: [],
  pageErrors: [],
  screenshots: [],
}

const pass = (name, detail = '') => {
  report.checks.push({ name, ok: true, detail })
  console.log(`PASS · ${name}${detail ? ` — ${detail}` : ''}`)
}

const fail = (name, detail = '') => {
  report.checks.push({ name, ok: false, detail })
  console.log(`FAIL · ${name}${detail ? ` — ${detail}` : ''}`)
}

// electron-updater uses a platform-specific feed name, even with a generic URL.
const feedPath = linux ? '/latest-linux.yml' : '/latest.yml'
const releaseFile = linux ? 'GlassNews-9.9.9-x64.AppImage' : 'GlassNews-Setup-9.9.9-x64.exe'
const latestYml = [
  'version: 9.9.9',
  'files:',
  '  - url: ' + releaseFile,
  '    sha512: AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
  '    size: 1024',
  'path: ' + releaseFile,
  'sha512: AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
  "releaseDate: '2026-12-14T00:00:00.000Z'",
  "releaseNotes: 'R7 loopback update verification release'",
  '',
].join('\n')

const updateServer = createServer((req, res) => {
  const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
  if (pathname === feedPath) {
    res.writeHead(200, {
      'content-type': 'text/yaml; charset=utf-8',
      'content-length': Buffer.byteLength(latestYml),
    })
    res.end(latestYml)
    return
  }
  res.writeHead(404, { 'content-type': 'text/plain' })
  res.end('not found')
})

await new Promise((resolve) => updateServer.listen(0, '127.0.0.1', resolve))
const updatePort = updateServer.address().port
const updateFeedUrl = `http://127.0.0.1:${updatePort}/`
console.log(`loopback update feed ready · ${updateFeedUrl}`)

let app = null
let secondLaunchApp = null

async function measureGlassIdle(page) {
  await page.mouse.move(780, 460)
  await page.waitForTimeout(350)
  await page.evaluate(() => {
    const original = WebGL2RenderingContext.prototype.drawArrays
    window.gnGlassDraws = 0
    window.gnRestoreGlassProbe = () => {
      WebGL2RenderingContext.prototype.drawArrays = original
    }
    WebGL2RenderingContext.prototype.drawArrays = function (...args) {
      window.gnGlassDraws += 1
      return original.apply(this, args)
    }
  })
  try {
    const waitFrames = () =>
      page.evaluate(async () => {
        for (let frame = 0; frame < 24; frame += 1) {
          await new Promise(requestAnimationFrame)
        }
      })
    await waitFrames()
    const idleDraws = await page.evaluate(() => window.gnGlassDraws)
    for (let index = 0; index < 20; index += 1) {
      await page.mouse.move(780 + index * 4, 460)
    }
    await waitFrames()
    return await page.evaluate((idle) => {
      const hosts = Array.from(document.querySelectorAll('header [data-glass-host]'))
      return {
        idleDraws: idle,
        mouseDraws: window.gnGlassDraws - idle,
        ready: hosts.filter((host) => host.hasAttribute('data-glass-ready')).length,
        totalGlassHosts: document.querySelectorAll('[data-glass-host]').length,
      }
    }, idleDraws)
  } finally {
    await page.evaluate(() => window.gnRestoreGlassProbe?.())
  }
}

try {
  app = await electron.launch({
    chromiumSandbox: linux,
    args: ['.', `--user-data-dir=${userDataDir}`],
    env: { ...env, GLASSNEWS_UPDATE_FEED_URL: updateFeedUrl },
  })

  const page = await app.firstWindow()
  page.on('console', (msg) => {
    if (msg.type() === 'error') report.consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => report.pageErrors.push(String(err)))

  await page.waitForLoadState('domcontentloaded')
  const nav = page.getByRole('navigation', { name: '核心视图' })
  await nav.getByRole('button', { name: /实时热点/ }).waitFor({ timeout: 20000 })

  const actualUserData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
  expect(actualUserData).toBe(userDataDir)
  pass('R7.1 临时 userData 隔离与冷启动就绪', actualUserData)

  // Wait for initial feed sync to populate at least 1 cluster
  await expect
    .poll(
      async () => {
        const clusters = await page.evaluate(() => window.glassNewsDesktop.backendListClusters())
        return Array.isArray(clusters) ? clusters.length : 0
      },
      { timeout: 90000 },
    )
    .toBeGreaterThan(0)

  // 1. Loopback update check + sidebar red dot
  const updateState = await page.evaluate(() => window.glassNewsDesktop.updaterCheck())
  expect(updateState.status).toBe('available')
  expect(updateState.latestVersion).toBe('9.9.9')
  const updateBadge = page.locator('[data-update-badge="true"]')
  await expect(updateBadge).toBeVisible({ timeout: 5000 })
  pass('R7.2 Loopback 更新通道发现 v9.9.9 与边栏提示点', `status=${updateState.status}, version=${updateState.latestVersion}`)

  // 2. Storage stats & IPC surface check
  const storageStats = await page.evaluate(() => window.glassNewsDesktop.storageGetStats())
  expect(typeof storageStats.dbBytes).toBe('number')
  expect(storageStats.dbBytes).toBeGreaterThan(0)
  const caps = await page.evaluate(() => window.glassNewsDesktop.getRuntimeCapabilities())
  expect(caps.platform).toBe(linux ? 'linux' : 'win32')
  const hasBackupApis = await page.evaluate(
    () =>
      typeof window.glassNewsDesktop.backupExportFile === 'function' &&
      typeof window.glassNewsDesktop.backupImportFile === 'function',
  )
  expect(hasBackupApis).toBe(true)
  pass('R7.3 SQLite v9 存储统计、运行能力与备份 IPC 就绪', `dbBytes=${storageStats.dbBytes}`)

  // 3. Cross-view read state & J/K keyboard nav + unread anti-teleportation
  await nav.getByRole('button', { name: /实时热点/ }).click()
  const wireList = page.getByRole('complementary', { name: '实时热点列表' })
  await expect(wireList.locator('[data-virtual-row]').first()).toBeVisible({ timeout: 15000 })

  const initialReadKeys = await page.evaluate(() => window.glassNewsDesktop.readStateList())
  expect(initialReadKeys.length).toBe(0)

  const selectedRow = wireList.locator('button[aria-current="true"]').first()
  const firstRow = wireList.locator('[data-pulse-key-row]').first()
  // The overview starts with no active article. Focus the first unread row without opening it.
  const initialSelectedText = await firstRow.innerText()
  const unreadText = (text) => text.replace(/\s*已读\s*$/, '')
  const currentText = async () => unreadText(
    (await wireList.locator('button[aria-current="true"]').evaluateAll((rows) => rows[0]?.innerText ?? '')) ?? '',
  )
  const getReadKeys = () => page.evaluate(() => window.glassNewsDesktop.readStateList())
  const pendingCursor = wireList.locator('[data-pulse-key-cursor="true"]')
  const readingFlow = page.locator('[data-r30-reading-flow]').filter({ visible: true }).first()
  async function moveCursorWithoutEntering(key) {
    const beforeRead = await getReadKeys()
    const beforeOpen = await currentText()
    await page.keyboard.press(key)
    await expect(pendingCursor).toBeFocused()
    const pending = await pendingCursor.innerText()
    const topicId = await pendingCursor.getAttribute('data-pulse-key-row')
    expect(topicId).toBeTruthy()
    await expect(pendingCursor.locator('..')).not.toHaveAttribute('data-read', 'true')
    expect(await currentText()).toBe(beforeOpen)
    expect(await getReadKeys()).toEqual(beforeRead)
    return { pending, topicId }
  }

  let jCursor
  if (linux) {
    // Linux keeps the prior keyboard behavior; Stage R30 is Windows only.
    await page.keyboard.press('j')
    await page.waitForTimeout(200)
  } else {
    await firstRow.focus()
    jCursor = await moveCursorWithoutEntering('j')
    expect(jCursor.pending).not.toBe(initialSelectedText)
    await page.keyboard.press('Enter')
    await expect(readingFlow).toBeVisible()
    await expect.poll(currentText).toBe(jCursor.pending)
  }
  const afterJSelectedText = unreadText(await selectedRow.innerText())
  expect(afterJSelectedText).not.toBe(initialSelectedText)

  await expect
    .poll(async () => (await page.evaluate(() => window.glassNewsDesktop.readStateList())).length, {
      timeout: 5000,
    })
    .toBeGreaterThan(0)

  // Toggle "仅看未读" and verify active selected read item stays visible (anti-teleportation)
  const unreadToggle = wireList.getByRole('button', { name: /仅看未读/ })
  await expect(unreadToggle).toBeVisible()
  await unreadToggle.click()
  await expect(unreadToggle).toHaveAttribute('aria-pressed', 'true')
  const activeSelectedStillVisible = await wireList.locator('[aria-current="true"]').count()
  expect(activeSelectedStillVisible).toBeGreaterThanOrEqual(1)
  const afterUnreadSelectedText = unreadText(await wireList.locator('button[aria-current="true"]').first().innerText())
  expect(afterUnreadSelectedText).toBe(afterJSelectedText)
  await unreadToggle.click()
  await expect(unreadToggle).toHaveAttribute('aria-pressed', 'false')

  // Return to the originating row, navigate back, then toggle save inside the explicitly opened reader.
  if (linux) {
    await page.keyboard.press('k')
    await page.waitForTimeout(180)
  } else {
    // The unread-toggle assertions temporarily moved focus to the rail controls.
    await readingFlow.focus()
    await page.keyboard.press('Escape')
    const origin = wireList.locator('[data-pulse-key-row=' + JSON.stringify(jCursor.topicId) + ']')
    await expect(origin).toBeFocused()
    expect((await moveCursorWithoutEntering('k')).pending).toBe(initialSelectedText)
    await page.keyboard.press('Enter')
    await expect(readingFlow).toBeVisible()
    await expect.poll(currentText).toBe(initialSelectedText)
  }
  const afterKSelectedText = unreadText(await selectedRow.innerText())
  expect(afterKSelectedText).toBe(initialSelectedText)

  const getSavedCount = () =>
    page.evaluate(async () => {
      const ws = await window.glassNewsDesktop.getWorkspace()
      return Array.isArray(ws?.savedArticles) ? ws.savedArticles.length : 0
    })
  const beforeSaveCount = await getSavedCount()
  await page.keyboard.press('s')
  await expect.poll(getSavedCount, { timeout: 5000 }).toBe(beforeSaveCount + 1)
  await page.keyboard.press('s')
  await expect.poll(getSavedCount, { timeout: 5000 }).toBe(beforeSaveCount)

  pass('R7.4 冷启动首条未读、J/K/S 键盘刷流与仅看未读防瞬移', `activeKept=${activeSelectedStillVisible}, sameItem=true, kBack=true, sToggle=true, enterToOpen=${!linux}`)

  // 4. Multi-viewport optics & layout check across all 5 views
  const views = ['实时热点', '平台与频道', 'GitHub 开源', '关注与收藏', 'AI 研判台']
  const viewports = [
    { width: 1440, height: 900 },
    { width: 1180, height: 760 },
  ]
  const opticsSummary = []
  for (const vp of viewports) {
    await app.evaluate(({ BrowserWindow }, { width, height }) => {
      BrowserWindow.getAllWindows()[0].setContentSize(width, height)
    }, vp)
    await expect.poll(() => page.evaluate(() => [window.innerWidth, window.innerHeight])).toEqual([vp.width, vp.height])

    for (const viewName of views) {
      await nav.getByRole('button', { name: new RegExp(viewName) }).click()
      await page.waitForTimeout(180)
      const count = await page.evaluate(() => document.querySelectorAll('[data-glass-host]').length)
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      )
      expect(count).toBeLessThanOrEqual(5)
      expect(overflow).toBe(false)
      opticsSummary.push(`${vp.width}x${vp.height}:${viewName}(glass=${count})`)
    }

    await nav.getByRole('button', { name: /实时热点/ }).click()
    await page.waitForTimeout(200)
    const shotName = `r7-pulse-${vp.width}.png`
    await page.screenshot({ path: join(outDir, shotName) })
    report.screenshots.push(`${verificationArtifacts()}/screenshots/${shotName}`)
  }

  // Measure WebGL2 idle & non-glass mousemove draws = 0 at 1440x900
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900)
  })
  await page.waitForTimeout(250)
  const glassSample = await measureGlassIdle(page)
  expect(glassSample.idleDraws).toBe(0)
  expect(glassSample.mouseDraws).toBe(0)
  expect(glassSample.totalGlassHosts).toBeLessThanOrEqual(5)
  pass('R7.5 全五视图双尺寸光学预算与零空转', `idle=${glassSample.idleDraws}, mouse=${glassSample.mouseDraws}, hosts=${glassSample.totalGlassHosts}`)

  // Open Settings -> 数据与维护 to capture R7 updater + storage + backup UI
  await page.keyboard.press('Control+,')
  await page.getByRole('tab', { name: /数据与维护/ }).click()
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(outDir, 'r7-settings-diagnostics-1440.png') })
  report.screenshots.push(`${verificationArtifacts()}/screenshots/r7-settings-diagnostics-1440.png`)

  // Verify rotating main log exists
  const logFile = join(userDataDir, 'logs', 'main.log')
  expect(existsSync(logFile)).toBe(true)
  const logText = readFileSync(logFile, 'utf8')
  expect(logText.length).toBeGreaterThan(0)
  pass('R7.6 诊断日志落盘验证', `bytes=${Buffer.byteLength(logText)}`)

  // 5. Window geometry persistence across restart + single-instance lock
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setBounds({ x: 80, y: 60, width: 1320, height: 840 })
  })
  await page.waitForTimeout(600)
  await app.close()
  app = null

  const winStatePath = join(userDataDir, 'window-state.json')
  expect(existsSync(winStatePath)).toBe(true)
  const savedWinState = JSON.parse(readFileSync(winStatePath, 'utf8'))
  expect(savedWinState.width).toBeGreaterThanOrEqual(1180)
  expect(savedWinState.height).toBeGreaterThanOrEqual(760)

  // Relaunch with same userDataDir and test single-instance lock
  secondLaunchApp = await electron.launch({
    chromiumSandbox: linux,
    args: ['.', `--user-data-dir=${userDataDir}`],
    env,
  })
  const page2 = await secondLaunchApp.firstWindow()
  await page2.waitForLoadState('domcontentloaded')
  const restoredBounds = await secondLaunchApp.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getBounds(),
  )
  expect(Math.abs(restoredBounds.width - savedWinState.width)).toBeLessThanOrEqual(24)
  expect(Math.abs(restoredBounds.height - savedWinState.height)).toBeLessThanOrEqual(24)

  // Spawn duplicate Electron process with the same userDataDir — must exit quickly due to single-instance lock
  const electronBinary = await secondLaunchApp.evaluate(() => process.execPath)
  const dupExit = await new Promise((resolve, reject) => {
    const startedAt = Date.now()
    const child = spawn(electronBinary, ['.', `--user-data-dir=${userDataDir}`], {
      cwd: process.cwd(),
      env,
      stdio: 'ignore',
    })
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('duplicate instance did not exit within 10s'))
    }, 10000)
    child.on('exit', (code) => {
      clearTimeout(timer)
      resolve({ code, elapsedMs: Date.now() - startedAt })
    })
  })
  expect(dupExit.code).toBe(0)
  pass(
    'R7.7 窗口几何记忆重启恢复与单实例锁拦截',
    `restored=${restoredBounds.width}x${restoredBounds.height}, dupExitCode=${dupExit.code} (${dupExit.elapsedMs}ms)`,
  )

  await secondLaunchApp.close()
  secondLaunchApp = null

  if (report.consoleErrors.length === 0 && report.pageErrors.length === 0) {
    pass('R7.8 Console/Page Errors 为 0')
  } else {
    fail(
      'R7.8 Console/Page Errors 为 0',
      `console=${report.consoleErrors.length}, page=${report.pageErrors.length}`,
    )
  }
} catch (err) {
  fail('R7 实窗验收异常', String(err?.stack ?? err))
} finally {
  if (app) {
    try {
      await app.close()
    } catch {}
  }
  if (secondLaunchApp) {
    try {
      await secondLaunchApp.close()
    } catch {}
  }
  updateServer.close()
  writeFileSync(join(outDir, 'r7-desktop-report.json'), JSON.stringify(report, null, 2), 'utf8')
  const failed = report.checks.filter((c) => !c.ok)
  console.log(`\nR7 Summary: ${report.checks.length - failed.length}/${report.checks.length} passed`)
  if (failed.length > 0) {
    process.exitCode = 1
  }
}
