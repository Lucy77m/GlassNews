/**
 * Optional offline Linux viewport gate, separate from the live-source and backup tests.
 * After pnpm test + package:linux: xvfb-run -a -s '-screen 0 1600x1000x24' \
 *   node scripts/archive/verify-linux-visual.mjs [--slow-host] [--screenshots] [--compact]
 * For --compact use a separate Xvfb screen:
 *   xvfb-run -a -s '-screen 0 1024x640x24' node scripts/archive/verify-linux-visual.mjs --compact
 * GLASSNEWS_TEST_EXE selects the packaged launcher. Does not run AI or weaken the sandbox.
 */
import { _electron as electron, expect } from '@playwright/test'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

const executablePath = resolve(process.env.GLASSNEWS_TEST_EXE || 'release/linux-unpacked/glassnews')
const scale = process.argv.includes('--slow-host') ? 4 : 1
const timeout = 20_000 * scale
const compact = process.argv.includes('--compact')
const title = '排版验收 · 本地离线精读'
const views = [
  ['实时热点', '[aria-label="本地正文阅读器"]'],
  ['平台与频道', '[aria-label="报摊总览"], [aria-label="频道正文阅读区"]'],
  ['GitHub 开源', '[data-github-list-state]:not([data-github-list-state="pending"])'],
  ['关注与收藏', '[aria-label="关注与收藏内容区"]'],
  ['AI 研判台', '#unavailable-topic-panel'],
]
const out = resolve('artifacts/reports')
const result = { executable: basename(executablePath), offline: true, compact, checks: [], errors: [] }
const root = mkdtempSync(join(tmpdir(), 'gn-linux-visual-'))
const profile = join(root, 'profile')
let app, page

// As in R9/R10: wait 24 frames, settle for 24 consecutive quiet frames, then
// observe 24 idle frames and 12 pointer moves + another 24 frames.
async function frames() {
  await page.evaluate(async () => {
    for (let step = 0; step < 24; step++) await new Promise(requestAnimationFrame)
  })
}

async function measure(view, width, height) {
  await page.mouse.move(width * 0.59, height * 0.61)
  await page.evaluate(() => document.fonts.ready.then(() => true))
  await frames()
  const check = await page.evaluate(() => ({
    width: innerWidth, height: innerHeight,
    overflowPx: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    hosts: document.querySelectorAll('[data-glass-host]').length,
    ready: document.querySelectorAll('[data-glass-host][data-glass-ready]').length,
  }))
  const row = { view, ...check, webglMeasured: check.ready > 0, idle: null, move: null }
  result.checks.push(row)
  if (compact) {
    // X11 can report one fewer logical pixel for a frameless window exactly
    // against the screen edge. Record the actual viewport; no layout gate is relaxed.
    expect(row.width).toBeGreaterThanOrEqual(width - 1)
    expect(row.width).toBeLessThanOrEqual(width)
    expect(row.height).toBeGreaterThanOrEqual(height - 1)
    expect(row.height).toBeLessThanOrEqual(height)
  } else {
    expect([row.width, row.height]).toEqual([width, height])
  }
  expect(row.hosts).toBeLessThanOrEqual(8)
  expect(row.overflowPx).toBeLessThanOrEqual(1)
  if (!row.webglMeasured) return // Never count the visually static fallback as a measured WebGL result.
  try {
    const settled = await page.evaluate(async () => {
      const proto = WebGL2RenderingContext.prototype
      const keys = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']
      const saved = keys.map(key => [key, proto[key]])
      const probe = window.gnProbe = { draws: 0, restore() { for (const [key, fn] of saved) proto[key] = fn } }
      for (const [key, fn] of saved) proto[key] = function (...args) {
        probe.draws++
        return fn.apply(this, args)
      }
      const deadline = performance.now() + 3500
      let quiet = 0, last = 0
      while (quiet < 24 && performance.now() < deadline) {
        await new Promise(requestAnimationFrame)
        quiet = last === probe.draws ? quiet + 1 : 0
        last = probe.draws
      }
      probe.draws = 0
      return quiet === 24
    })
    expect(settled, 'WebGL should reach the idle state').toBe(true)
    await frames()
    row.idle = await page.evaluate(() => window.gnProbe.draws)
    for (let i = 0; i < 12; i++) await page.mouse.move(width * 0.59 + i * 3, height * 0.61)
    await frames()
    row.move = await page.evaluate(() => window.gnProbe.draws) - row.idle
    expect(row.idle).toBe(0)
    expect(row.move).toBe(0)
  } finally {
    await page.evaluate(() => { window.gnProbe?.restore(); delete window.gnProbe })
  }
}

try {
  mkdirSync(out, { recursive: true })
  mkdirSync(profile)
  copyFileSync('artifacts/e2e/fixture-v12.sqlite', join(profile, 'glassnews.db'))
  const env = { ...process.env, GLASSNEWS_DISABLE_TRAY: '1', GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1',
    XDG_CONFIG_HOME: join(root, 'config'), XDG_CACHE_HOME: join(root, 'cache'), XDG_DATA_HOME: join(root, 'data') }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.GLASSNEWS_UPDATE_FEED_URL
  app = await electron.launch({ executablePath, chromiumSandbox: true, env, timeout: 45_000 * scale,
    args: ['--user-data-dir=' + profile, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] })
  page = await app.firstWindow({ timeout })
  page.setDefaultTimeout(timeout)
  page.on('pageerror', e => result.errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') result.errors.push(m.text()) })
  expect(await app.evaluate(({ app }) => [process.platform, app.isPackaged, app.getPath('userData'),
    app.commandLine.hasSwitch('no-sandbox')])).toEqual(['linux', true, profile, false])
  if (compact) {
    const min = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getMinimumSize())
    expect(min, 'Run --compact on a separate 1024×640 display').toEqual([1024, 640])
  }
  const nav = page.getByRole('navigation', { name: '核心视图' })
  await expect(nav).toBeVisible({ timeout })
  await expect(page.getByText('当前离线且暂无本地热点缓存')).toBeVisible({ timeout: 90_000 * scale })
  expect(await page.evaluate(async title => (await window.glassNewsDesktop.backendCapture({
    targetMode: 'new', title, rawInput: '本地测试素材 https://example.org/r11-fixture',
  })).ok, title)).toBe(true)
  await page.reload()
  await expect(page.getByText('R11 离线正文', { exact: true })).toBeVisible({ timeout })
  result.webgl2 = await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2',
    { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false })))
  console.log('WebGL2:', result.webgl2 ? 'available' : 'unavailable; fallback only, no idle score')
  for (const [width, height] of compact ? [[1024, 640]] : [[1440, 900], [1180, 760]]) {
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size), [width, height])
    if (compact) {
      await expect.poll(() => page.evaluate(([w, h]) =>
        innerWidth >= w - 1 && innerWidth <= w && innerHeight >= h - 1 && innerHeight <= h,
      [width, height]), { timeout }).toBe(true)
    } else {
      await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight]), { timeout }).toEqual([width, height])
    }
    for (const [view, selector] of views) {
      const button = nav.getByRole('button', { name: new RegExp(view) })
      await button.click()
      await expect(button).toHaveAttribute('aria-current', 'page', { timeout })
      await page.locator(selector).first().waitFor({ state: view === 'GitHub 开源' ? 'attached' : 'visible' })
      if (view === 'AI 研判台') {
        // Fresh profile: our topic exists but no debate has been run or configured.
        await expect(page.getByRole('tab', { name: '多方研判', exact: true })).toHaveAttribute('aria-selected', 'true', { timeout })
        await expect(page.locator(selector)).toContainText('该议题暂无研判内容', { timeout })
        await expect(page.locator(selector)).toContainText(title, { timeout })
      }
      await measure(view, width, height)
      console.log('PASS ·', JSON.stringify(result.checks.at(-1)))
      if (process.argv.includes('--screenshots')) await page.screenshot({
        path: join(out, 'linux-visual-' + width + '-' + result.checks.length + '.png'), timeout,
      })
    }
    if (compact) {
      await page.keyboard.press('Control+,')
      const settings = page.getByRole('region', { name: '设置', exact: true })
      await expect(settings).toBeVisible()
      const tab = settings.getByRole('tab', { name: '高级与诊断' })
      await tab.click()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      await expect(settings.getByRole('button', { name: '从全量备份恢复' })).toBeVisible()
      await measure('设置：高级与诊断', width, height)
      console.log('PASS ·', JSON.stringify(result.checks.at(-1)))
      if (process.argv.includes('--screenshots')) await page.screenshot({
        path: join(out, 'linux-visual-1024-settings.png'), timeout,
      })
      await page.keyboard.press('Escape')
      await expect(settings).toBeHidden()
    }
  }
  expect(result.errors).toEqual([])
} catch (error) {
  result.failure = String(error.stack ?? error)
  console.error(result.failure)
  process.exitCode = 1
} finally {
  await app?.close().catch(() => {})
  writeFileSync(join(out, compact ? 'linux-visual-compact.json' : 'linux-visual.json'), JSON.stringify(result, null, 2) + '\n')
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
}
