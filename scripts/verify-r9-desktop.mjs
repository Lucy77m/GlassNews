import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { verificationArtifacts } from './qa/verification-artifacts.mjs'
import { DatabaseSync } from 'node:sqlite'
import { _electron as electron, expect } from '@playwright/test'
import { DESKTOP_SCHEMA_VERSION } from '../e2e/helpers/schema-version.ts'

const packaged = process.argv.includes('--packaged')
const temp = realpathSync(tmpdir())
const userDataDir = mkdtempSync(join(temp, 'gn-r9-userdata-'))
const out = resolve(verificationArtifacts(), 'screenshots')
mkdirSync(out, { recursive: true })
const report = { packaged, checks: [], optics: [], consoleErrors: [], pageErrors: [] }
const views = ['实时热点', '平台与频道', 'GitHub 开源', '关注与收藏', 'AI 研判台']
let app
let page

function passed(name, details) {
  report.checks.push({ name, details, ok: true })
  console.log('PASS · ' + name)
}

async function frames(count = 24) {
  await page.evaluate(async (count) => {
    for (let step = 0; step < count; step++) await new Promise(requestAnimationFrame)
  }, count)
}

async function measureOptics(width, height) {
  await page.mouse.move(width * 0.59, height * 0.61)
  await frames()
  await page.evaluate(() => {
    const proto = WebGL2RenderingContext.prototype
    const methods = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']
    const restore = methods.map((key) => {
      const original = proto[key]
      proto[key] = function (...args) {
        window.r9FrameProbe.draws += 1
        if(window.r9FrameProbe.events.length<30)window.r9FrameProbe.events.push({
          ms:performance.now(), method:key, host:this.canvas?.closest?.('[data-glass-host]')?.getAttribute('aria-label'),
          resources:performance.getEntriesByType('resource').length, fonts:document.fonts.status,
          sync:document.querySelector('[aria-label^="信源健康状态"]')?.getAttribute('aria-label')
        })
        return original.apply(this, args)
      }
      return () => { proto[key] = original }
    })
    window.r9FrameProbe = { events:[],draws: 0, restore: () => restore.forEach((undo) => undo()) }
  })
  try {
    const settled = await page.evaluate(async () => {
      const deadline = performance.now() + 3500
      let last = window.r9FrameProbe.draws
      let quietFrames = 0
      while (quietFrames < 24 && performance.now() < deadline) {
        await new Promise(requestAnimationFrame)
        const current = window.r9FrameProbe.draws
        quietFrames = last === current ? quietFrames + 1 : 0
        last = current
      }
      window.r9FrameProbe.events=[]
      window.r9FrameProbe.draws = 0
      return quietFrames === 24
    })
    expect(settled, 'WebGL should reach the idle state after the view loads').toBe(true)
    await frames()
    const idle = await page.evaluate(() => window.r9FrameProbe.draws)
    for (let step = 0; step < 12; step++) await page.mouse.move(width * 0.59 + step * 3, height * 0.61)
    await frames()
    const optics = await page.evaluate((idle) => ({
      events:window.r9FrameProbe.events,idle, move: window.r9FrameProbe.draws - idle,
      hosts: document.querySelectorAll('[data-glass-host]').length,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }), idle)
    report.optics.push({...report.measuring,...optics})
    expect(optics.hosts).toBeLessThanOrEqual(8)
    expect(optics.overflow).toBe(false)
    expect(optics.idle).toBe(0)
    expect(optics.move).toBe(0)
    return optics
  } finally {
    await page.evaluate(() => window.r9FrameProbe.restore())
  }
}

// Only the isolated desktop profile receives this fixture. Public-source health runs separately over the network.
function seedReaderFixture() {
  const title = '本地精读验收样文'
  const quote = '用于桌面验收的这一段文字可以划词高亮，打开目录后应能返回正文。'
  const url = 'https://example.org/glassnews-r9-acceptance'
  const now = new Date().toISOString()
  const database = new DatabaseSync(join(userDataDir, 'glassnews.db'))
  try {
    database.prepare(`
      INSERT INTO topics (id, headline, neutral_summary, tags_json, heat_index, temperature_gap_score,
                          temperature_gap_label, sparkline_json, updated_at, category)
      VALUES ('r9-reader-fixture', ?, '', '[]', 100, 0, '', '[]', ?, 'hot')
    `).run(title, now)
    database.prepare(`
      INSERT INTO sources (id, url, title, excerpt, platform, region, published_at, captured_at, sentiment,
                           content_hash, raw_payload, category, article_cached, source_label)
      VALUES ('r9-reader-source', ?, ?, '', 'rss', 'cn', ?, ?, 'neutral', 'r9-reader-content', '{}', 'hot', 1, '验收样文')
    `).run(url, title, now, now)
    database.exec("INSERT INTO topic_sources VALUES ('r9-reader-fixture','r9-reader-source')")
    database.prepare(`
      INSERT INTO article_cache (url_hash, url, title, blocks_json, plain_text, status, content_source, fetched_at)
      VALUES (?, ?, ?, ?, ?, 'ok', 'readability', ?)
    `).run(createHash('sha256').update(url).digest('hex').slice(0, 24), url, title,
      JSON.stringify([{ type: 'heading', level: 2, text: '验收段落' }, { type: 'paragraph', text: quote }]),
      quote, now)
  } finally {
    database.close()
  }
  return { title, quote, url }
}

try {
  app = await electron.launch({
    ...(packaged ? { executablePath: resolve(process.env.GLASSNEWS_TEST_EXE || 'release/win-unpacked/GlassNews.exe') } : {}),
    args: [...(packaged ? [] : ['.']), `--user-data-dir=${userDataDir}`],
    env: { ...process.env, GLASSNEWS_DISABLE_TRAY: '1', ELECTRON_ENABLE_LOGGING: '0' },
    timeout: 25_000,
  })
  page = await app.firstWindow()
  page.on('console', (message) => {
    if (message.type() === 'error') report.consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => report.pageErrors.push(String(error)))
  await page.waitForLoadState('domcontentloaded')
  const nav = page.getByRole('navigation', { name: '核心视图' })
  await expect(nav.getByRole('button', { name: /实时热点/ })).toBeVisible({ timeout: 20_000 })
  expect(await app.evaluate(({ app }) => app.getPath('userData'))).toBe(userDataDir)
  passed('隔离桌面启动')

  if (packaged) {
    expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(true)
    const stats = await page.evaluate(() => window.glassNewsDesktop.storageGetStats())
    expect(stats.schemaVersion).toBe(DESKTOP_SCHEMA_VERSION)
    passed('打包应用加载渲染器与 SQLite v24')
  } else {
    await expect.poll(() => page.evaluate(async () =>
      (await window.glassNewsDesktop.backendListClusters()).length), { timeout: 60_000 }).toBeGreaterThan(0)
    // A SQLite row can arrive before health data. R29 moves counts from the label
    // to the tooltip; require BOTH a settled UI and a real, coherent nonzero count.
    const sourceHealth = page.getByRole('button', { name: /信源健康状态/ })
    await expect.poll(async () => {
      const [label, detail] = await Promise.all([sourceHealth.getAttribute('aria-label'), sourceHealth.getAttribute('title')])
      const counts = /已验证正常\s*(\d+)\/(\d+)\s*个启用源/.exec(detail ?? '')
      if (!counts) return false
      const [, good, total] = counts.map(Number)
      return good > 0 && total >= good &&
        (good === total ? label?.includes('全部正常') : label?.includes('部分可用')) === true
    }, { timeout: 60_000, message: 'Wait for a settled source-health summary and matching verified tooltip counts' }).toBe(true)
    for (const { width, height } of [{ width: 1440, height: 900 }, { width: 1180, height: 760 }]) {
      // Measure a visible native window, not a hidden/minimized HWND or an auxiliary window.
      // A renderer may keep its old CSS viewport while a hidden HWND reports 0 × 0.
      const targetWindow = await app.browserWindow(page)
      try {
        const actualWindows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((win) => ({
          id: win.id, contentSize: win.getContentSize(), maximized: win.isMaximized(), minimized: win.isMinimized(), visible: win.isVisible(),
        })))
        await targetWindow.evaluate((win) => {
          if (win.isMinimized()) win.restore()
          if (!win.isVisible()) win.show()
          win.focus()
        })
        await expect.poll(() => targetWindow.evaluate((win) => win.isVisible() && !win.isMinimized())).toBe(true)
        const resize = await targetWindow.evaluate((win, size) => {
          const before = win.getContentSize()
          if (win.isMaximized()) win.unmaximize()
          win.setContentSize(size.width, size.height)
          return { id: win.id, before, after: win.getContentSize(), requested: size }
        }, { width, height })
        ;(report.nativeSizes ??= []).push({ ...resize, windowsBefore: actualWindows })
      } finally { await targetWindow.dispose() }
      await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height])
      for (const view of views) {
        const target = nav.getByRole('button', { name: new RegExp(view) })
        await target.click()
        await expect(target).toHaveAttribute('aria-current', 'page')
        if (view === 'GitHub 开源') {
          await expect(page.locator('[data-github-list-state]')).not.toHaveAttribute('data-github-list-state', 'pending')
        }
        report.measuring={view,width,height}
        await page.evaluate(()=>document.fonts.ready.then(()=>true))
        await measureOptics(width,height)
      }
    }
    passed('五视图双分辨率光学预算', report.optics)

    await page.keyboard.press('Control+,')
    await page.getByRole('tab', { name: '信源管理' }).click()
    const checkup = page.getByRole('region', { name: '信源体检中心' })
    // R23 起信源设置按四组手风琴折叠，测试先展开对应分组（断言不变）。
    if (!(await checkup.isVisible())) {
      await page.getByRole('button', { name: /信源体检与排障/ }).click()
    }
    await expect(checkup).toBeVisible()
    expect(await checkup.locator('[data-glass-host]').count()).toBe(0)
    await checkup.getByRole('button', { name: '一键体检已启用源' }).click()
    await expect(checkup).toHaveAttribute('aria-busy', 'false', { timeout: 55_000 })
    await expect(checkup.getByText('平均耗时')).toBeVisible()
    passed('信源体检通过桌面 IPC 返回实际耗时')

    const fixture = seedReaderFixture()
    const platformsGroup = page.getByRole('button', { name: /平台热榜与官方订阅/ })
    if (await platformsGroup.getAttribute('aria-expanded') !== 'true') await platformsGroup.click()
    await page.getByRole('button', { name: '重算近 72 小时热点归类' }).click()
    await expect(page.getByText(/已重算 \d+ 条信源，合并 \d+ 个热点/)).toBeVisible({ timeout: 25_000 })
    passed('重算近 72 小时热点并刷新界面')

    await page.keyboard.press('Escape')
    await nav.getByRole('button', { name: /实时热点/ }).click()
    await page.keyboard.press('Control+k')
    const palette = page.getByRole('dialog', { name: '全站搜索与快速跳转面板' })
    await expect(palette).toBeVisible()
    await palette.getByRole('button', { name: '热点', exact: true }).click()
    await palette.getByLabel('搜索新闻或命令').fill(fixture.title)
    await palette.getByRole('option', { name: new RegExp(fixture.title) }).first().click({ timeout: 15_000 })
    passed('Ctrl+K 检索重算后的本地索引')

    const reader = page.getByRole('article', { name: '本地正文阅读器' })
    const paragraph = reader.getByText(fixture.quote, { exact: true })
    await expect(paragraph).toBeVisible({ timeout: 15_000 })
    await reader.getByRole('button', { name: '文章目录' }).click()
    await page.getByRole('button', { name: '验收段落' }).click()
    await paragraph.evaluate((node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    })
    await page.getByRole('button', { name: /使用.+高亮/ }).first().click()
    await expect(reader.locator('mark[data-highlight-id]')).toContainText(fixture.quote)
    passed('正文目录与划词高亮')

    await page.keyboard.press('Control+Shift+b')
    const briefing = page.getByRole('dialog', { name: '今日速览' })
    await expect(briefing).toBeVisible()
    await expect(briefing.getByRole('heading', { name: /今日速览/ })).toBeVisible()
    await briefing.getByRole('button', { name: '关闭今日速览' }).click()
    passed('晨报快捷键与弹窗')
  }
  expect(report.consoleErrors).toEqual([])
  expect(report.pageErrors).toEqual([])
  const processExit = once(app.process(), 'exit')
  await app.close()
  const [code] = await processExit
  app = undefined
  expect(code).toBe(0)
  passed('控制台与页面零错误，进程退出码 0')
} catch (error) {
  report.checks.push({ ok: false, name: '实窗验收', details: String(error.stack ?? error) })
  console.error(error)
  process.exitCode = 1
  if (page && !page.isClosed()) await page.screenshot({ path: join(out, 'r9-desktop-failure.png') }).catch(() => {})
} finally {
  await app?.close().catch(() => {})
  writeFileSync(join(out, packaged ? 'r9-packaged-report.json' : 'r9-desktop-report.json'), JSON.stringify(report, null, 2) + '\n')
  const target = realpathSync(userDataDir)
  if (dirname(target) === temp && basename(target).startsWith('gn-r9-userdata-')) {
    rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
