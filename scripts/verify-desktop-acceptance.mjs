/**
 * Stage R6 · 真实 Electron 实窗验收（Playwright `_electron`）
 *
 * 前置：`pnpm build`（本脚本直接启动 `out/main/index.js`）。
 * 运行：`pnpm verify:desktop`
 *
 * Wave 4 默认验证 R6；可用 --r5 执行旧阶段的扩展回归。
 * R5 覆盖：
 *   - Zero-AI 冷启动真实国内热点入库（等「源正常」后统计健康源数 >= 10）；
 *   - 8 档分类含独立「AI 圈」+ 公司/主题子筛选栏 + `[data-glass-host] <= 8`；
 *   - 三层应用内阅读（L1 接口直出快通道 + L2 B站富媒体卡片 + L3 `WebContentsView` 原貌网页模式与浮层自动暂隐）；
 *   - 设置默认选中「免费直译（免密钥）」；「模型配置」半截非法 baseUrl 报 `role="alert"` 且不误删服务商；
 *   - 本地 Loopback 仿真端点跑通一次真实 UI 研判 → 结论 + 可点击引用 → 重载后从历史恢复；
 *   - 四个主视图 `[data-glass-host] <= 8`、无水平溢出、Console/Page errors 为 0。
 *
 * 隔离：启动时挂 `--user-data-dir=<临时目录>`，全程零污染真实用户数据。
 */
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect } from '@playwright/test'
import { verifyR6Desktop } from './verify-r6-desktop.mjs'

const legacy = process.argv.includes('--r5')
const stage = legacy ? 'r5' : 'r6'
const userDataDir = mkdtempSync(join(tmpdir(), 'gn-' + stage + '-userdata-'))
const screenshots = []
const outDir = join(process.cwd(), 'artifacts', 'screenshots')
mkdirSync(outDir, { recursive: true })

const report = { checks: [], consoleErrors: [], pageErrors: [], screenshots }
const pass = (name, detail = '') => {
  report.checks.push({ name, ok: true, detail })
  console.log(`PASS · ${name}${detail ? ` — ${detail}` : ''}`)
}
const fail = (name, detail = '') => {
  report.checks.push({ name, ok: false, detail })
  console.log(`FAIL · ${name}${detail ? ` — ${detail}` : ''}`)
}

// ---------------- loopback provider simulation ----------------
let sourceId = 'pending'
const debatePayload = (rounds, ids) =>
  JSON.stringify({
    messages: Array.from({ length: rounds }, (_, i) => ({
      observerRole: i === 0 ? 'insider' : i === 1 ? 'skeptic' : 'historian',
      observerName: `回环视角 ${i + 1}`,
      stanceTag: i === 1 ? '质疑' : '建设性',
      content: `第 ${i + 1} 轮：回环验收确认该议题的真实引用链路可用。`,
      citedSourceIds: ids.slice(0, 1),
      round: i + 1,
    })),
    consensus: ['回环验收：公开信源支持该议题仍在发酵'],
    coreDivergences: ['不同平台信号权重存在差异'],
    branches72h: [
      {
        title: '继续升温',
        probabilityRange: '40%-55%',
        triggerSignal: '24 小时内出现新的独立信源',
        outcomeSummary: '议题热度继续上升',
      },
    ],
  })

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  const pathname = url.pathname.replace(/^\/ollama(?=\/)/, '')
  let body = ''
  req.on('data', (c) => {
    body += String(c)
  })
  req.on('end', () => {
    const send = (payload) => {
      const text = JSON.stringify(payload)
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) })
      res.end(text)
    }
    if (req.method === 'GET' && pathname === '/api/tags') return send({ models: [{ name: 'qwen-loopback:7b' }] })
    if (req.method === 'POST' && pathname === '/api/chat') {
      const request = JSON.parse(body)
      if (request.messages?.[0]?.content?.includes('以中文整理以下公开仓库 README')) {
        return send({ message: { content: JSON.stringify({
          overview: '回环验收 · 仓库速览',
          uses: ['编辑代码'],
          caveats: ['验收使用本机测试模型'],
        }) } })
      }
      const ids = Array.from(body.matchAll(/\[(src_[A-Za-z0-9]+)\]/g)).map((m) => m[1])
      sourceId = ids[0] ?? 'missing'
      return send({ message: { content: debatePayload(2, ids.length ? ids : ['missing']) } })
    }
    if (req.method === 'GET' && pathname === '/v1/models') return send({ data: [{ id: 'loopback-chat' }] })
    if (req.method === 'POST' && pathname === '/v1/chat/completions') {
      const ids = Array.from(body.matchAll(/\[(src_[A-Za-z0-9]+)\]/g)).map((m) => m[1])
      return send({ choices: [{ message: { content: debatePayload(3, ids.length ? ids : ['missing']) } }] })
    }
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: `unhandled ${req.method} ${pathname}` } }))
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
const loopbackBase = `http://127.0.0.1:${port}/ollama/v1`
const openAiBase = `http://127.0.0.1:${port}/v1`
console.log(`loopback ready · ${loopbackBase}`)

const app = await electron.launch({
  args: ['.', `--user-data-dir=${userDataDir}`],
  env: { ...process.env, ELECTRON_ENABLE_LOGGING: '0' },
})

const page = await app.firstWindow()
page.on('console', (msg) => {
  if (msg.type() === 'error') report.consoleErrors.push(msg.text())
})
page.on('pageerror', (err) => report.pageErrors.push(String(err)))

const glassCount = () =>
  page.evaluate(() => document.querySelectorAll('[data-glass-host]').length)
const hOverflow = () =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
const getNativeChildViewVisible = () =>
  app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    if (!win) return { count: 0, anyVisible: false, bounds: null }
    const children = win.contentView.children ?? []
    const last = children[children.length - 1]
    return {
      count: children.length,
      anyVisible: children.some((child) => (typeof child.getVisible === 'function' ? child.getVisible() : false)),
      bounds: last && typeof last.getBounds === 'function' ? last.getBounds() : null,
    }
  })

const capture = async (name) => {
  await page.screenshot({ path: join(outDir, name) })
  screenshots.push('artifacts/screenshots/' + name)
}

const measureWorkspace = (workspace) => workspace.evaluate((node) => {
  const main = node.querySelector('[data-workspace-main]').getBoundingClientRect()
  const rail = node.querySelector('[data-workspace-rail]').getBoundingClientRect()
  const toolbar = node.querySelector('[aria-label="正文阅读工具"]')
  return {
    side: node.dataset.railPosition,
    mainX: main.x,
    railX: rail.x,
    mainWidth: main.width,
    railWidth: rail.width,
    readerHeight: toolbar?.getBoundingClientRect().height ?? null,
    readerHOverflow: toolbar ? toolbar.scrollWidth > toolbar.clientWidth + 1 : false,
  }
})

async function measureFold(label, selector) {
  const button = page.getByRole('button', { name: label, exact: true })
  await button.evaluate((element, selector) => {
    window.gnFoldMeasurement = new Promise((resolve) => {
      element.addEventListener('click', () => {
        const start = performance.now()
        const widths = []
        requestAnimationFrame(() => {
          widths.push(document.querySelector(selector).getBoundingClientRect().width)
          requestAnimationFrame(() => {
            widths.push(document.querySelector(selector).getBoundingClientRect().width)
            resolve({ label: element.getAttribute('aria-label'), elapsed: performance.now() - start, widths })
          })
        })
      }, { capture: true, once: true })
    })
  }, selector)
  await button.click()
  return page.evaluate(() => window.gnFoldMeasurement)
}

async function checkRailPerformance() {
  const railSelector = 'main [data-workspace-rail]'
  const sidebarSelector = '[aria-label="主工作区导航"]'
  const expandedWidth = await page.locator(railSelector).evaluate((node) => node.getBoundingClientRect().width)
  const samples = []
  for (let index = 0; index < 3; index += 1) {
    samples.push(
      [0, await measureFold('收起列表栏', railSelector)],
      [expandedWidth, await measureFold('展开列表栏', railSelector)],
      [56, await measureFold('折叠导航边栏', sidebarSelector)],
      [220, await measureFold('展开导航边栏', sidebarSelector)],
    )
  }
  const maxMs = Math.max(...samples.map(([, sample]) => sample.elapsed))
  const stable = samples.every(([width, sample]) => sample.widths.every((actual) => Math.abs(width - actual) <= 1))
  report.foldSamples = samples.map(([expectedWidth, sample]) => ({ expectedWidth, ...sample }))
  const detail = samples.length + ' 次切换，双帧最大 ' + maxMs.toFixed(1) + ' ms，首帧布局' + (stable ? '已收敛' : '未收敛')
  if (stable && maxMs < 100 && !await hOverflow()) pass('R5.8 折叠性能与首帧布局', detail)
  else fail('R5.8 折叠性能与首帧布局', detail)
}

async function measureGlassIdle(settle = false) {
  await page.mouse.move(780, 460)
  await page.waitForTimeout(350)
  await page.evaluate(() => {
    const original = WebGL2RenderingContext.prototype.drawArrays
    window.gnGlassDraws = 0
    window.gnGlassStacks = new Set()
    window.gnDrawDetails = []
    window.gnRestoreGlassProbe = () => { WebGL2RenderingContext.prototype.drawArrays = original }
    WebGL2RenderingContext.prototype.drawArrays = function (...args) {
      window.gnGlassDraws += 1
      if(window.gnDrawDetails.length<24)window.gnDrawDetails.push({
        ms:performance.now(),resources:performance.getEntriesByType('resource').length,
        host:this.canvas?.closest?.('[data-glass-host]')?.getAttribute('aria-label'),
        articleBusy:!!document.querySelector('[aria-label="正在提取正文"]')
      })
      if (window.gnGlassStacks.size < 4) window.gnGlassStacks.add(new Error().stack?.split('\n').slice(2, 6).join('\n'))
      return original.apply(this, args)
    }
  })
  const sample = await (async () => {
    try {
      const waitFrames = () => page.evaluate(async () => {
        for (let frame = 0; frame < 24; frame += 1) await new Promise(requestAnimationFrame)
      })
      const settled = !settle || await page.evaluate(async () => {
        const deadline = performance.now() + 3500
        let count = window.gnGlassDraws
        // 12 frames can finish before AROUND_EVERY (400 ms) or POINTER_NEAR.after (600 ms).
        // Demand both frame and wall-clock quiescence. Keep the 3.5 s deadline and both zero-draw assertions.
        let quiet = 0
        let since = performance.now()
        while (performance.now() < deadline && (quiet < 24 || performance.now()-since < 700)) {
          await new Promise(requestAnimationFrame)
          const next = window.gnGlassDraws
          if(next!==count) since=performance.now()
          quiet = next === count ? quiet + 1 : 0
          count = next
        }
        window.gnSettleEvents=window.gnDrawDetails
        window.gnGlassDraws = 0
        window.gnGlassStacks.clear()
        window.gnDrawDetails=[]
        return quiet>=24 && performance.now()-since>=700
      })
      await waitFrames()
      const idleDraws = await page.evaluate(() => window.gnGlassDraws)
      for (let index = 0; index < 24; index += 1) {
        await page.mouse.move(780 + index * 4, 460)
      }
      await waitFrames()
      return await page.evaluate(({ idleDraws, settled }) => {
        const hosts = Array.from(document.querySelectorAll('header [data-glass-host]'))
        return { startupEvents:window.gnSettleEvents,idleDraws, mouseDraws: window.gnGlassDraws - idleDraws, settled,
          ...(window.gnGlassDraws ? { draws: Array.from(window.gnGlassStacks), events:window.gnDrawDetails } : {}),
          materials: hosts.map((host) => host.dataset.glassMaterial),
          ready: hosts.filter((host) => host.hasAttribute('data-glass-ready')).length }
      }, { idleDraws, settled })
    } finally {
      await page.evaluate(() => window.gnRestoreGlassProbe())
    }
  })()
  return sample
}

const glassIdleOK = (sample) => sample.idleDraws === 0 && sample.mouseDraws === 0 && sample.ready === 2 &&
  sample.materials.length === 2 && sample.materials.every((material) => material === 'tinted')

async function checkGlassIdle() {
  const sample = await measureGlassIdle()
  report.glassIdle = sample
  if (glassIdleOK(sample) && await glassCount() <= 8) pass('R5.9 鼠标移动下 WebGL2 零空转', JSON.stringify(sample))
  else fail('R5.9 鼠标移动下 WebGL2 零空转', JSON.stringify(sample))
}

async function checkFoldPlacement(title, left) {
  return page.locator('header').evaluate((header, { title, left }) => {
    const button = header.querySelector(left ? 'button[aria-label$="列表栏"]' : 'button[aria-label$="右侧栏"]')
    const heading = [...header.querySelectorAll('span')].find((node) => node.textContent === title)
    if (!button || !heading) return false
    const rect = button.getBoundingClientRect()
    const middle = (header.getBoundingClientRect().left + header.getBoundingClientRect().right) / 2
    const gap = rect.left - heading.getBoundingClientRect().right
    if (left) return rect.right < middle && gap >= 0 && gap <= 16
    const toolbar = header.querySelector('[aria-label="顶栏工具"]')
    return rect.left > middle && toolbar && toolbar.getBoundingClientRect().right < rect.left
  }, { title, left })
}

async function dragCategory(from, to, edge) {
  const start = await from.boundingBox()
  const end = await to.boundingBox()
  if (!start || !end) throw new Error('找不到拖动分类')
  await page.mouse.move(start.x + 30, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(end.x + 40, end.y + (edge === 'before' ? 4 : end.height - 4), { steps: 12 })
  await page.mouse.up()
}

async function checkVirtualRail(list) {
  const metrics = () => list.locator('[data-virtual-list]').evaluate((node) => {
    const rows = Array.from(node.querySelectorAll('[data-virtual-row]'))
    return { total: Number(node.dataset.itemCount), mounted: rows.length, first: Number(rows[0]?.dataset.rowIndex) }
  })
  const top = await metrics()
  const scroll = list.locator('[data-virtual-list]').locator('..')
  await scroll.evaluate((node) => { node.scrollTop = Math.floor(node.scrollHeight / 2) })
  await page.waitForFunction(() => Number(document.querySelector('main [data-virtual-row]')?.dataset.rowIndex) > 0)
  const middle = await metrics()
  await scroll.evaluate((node) => { node.scrollTop = 0 })
  await page.waitForFunction(() => document.querySelector('main [data-virtual-row]')?.dataset.rowIndex === '0')
  report.virtualRail = { top, middle }
  const detail = top.total + ' 条实网热点，首页 ' + top.mounted + ' 行，中段 ' + middle.mounted + ' 行'
  if (top.total > 100 && top.mounted <= 40 && middle.mounted <= 40 && middle.first > 0) {
    pass('R5.8 大列表虚拟滚动', detail)
  } else fail('R5.8 大列表虚拟滚动', detail)
}

async function scrollUntilMounted(list, locator) {
  const scroll = list.locator('[data-virtual-list]').locator('..')
  for (let attempt = 0; attempt < 15; attempt += 1) {
    if (await locator.count()) return
    await scroll.evaluate((node) => { node.scrollTop += node.clientHeight })
    await page.evaluate(async () => { await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame) })
  }
}

try {
  if (!legacy) {
    await verifyR6Desktop({
      app, page, report, pass, fail, capture, glassCount, hOverflow,
      measureGlassIdle, measureWorkspace, getNativeChildViewVisible, loopbackBase, userDataDir,
    })
  } else {
  await page.waitForLoadState('domcontentloaded')
  await page.setViewportSize({ width: 1440, height: 900 })

  // ---------- 1. Zero-AI 冷启动真实热点 ----------
  const cnStart = Date.now()
  const health = page.locator('[aria-label^="信源与网络状态"], [aria-label^="信源健康状态"]').first()
  await health.waitFor({ timeout: 90_000 })
  const isolated = existsSync(join(userDataDir, 'glassnews.db'))
  if (isolated) pass('使用隔离临时 userData', userDataDir)
  else fail('使用隔离临时 userData', '临时目录未生成 glassnews.db')

  let healthLabel = ''
  const deadline = Date.now() + 180_000
  while (Date.now() < deadline) {
    healthLabel = (await health.getAttribute('aria-label').catch(() => '')) ?? ''
    if (/\d+\s*\/\s*\d+ (?:源)?正常/.test(healthLabel)) break
    await page.waitForTimeout(200)
  }
  const healthMatch = healthLabel.match(/(\d+)\s*\/\s*(\d+)/)
  if (healthMatch && Number(healthMatch[1]) >= 10) {
    pass('Zero-AI 冷启动入库真实国内热点', healthLabel.slice(0, 60) + ' · ' + (Date.now()-cnStart) + 'ms')
  } else {
    fail('Zero-AI 冷启动入库真实国内热点', healthLabel || '未读到足够健康源')
  }

  await page.waitForFunction(
    () => ((document.querySelector('main')?.innerText ?? '').length > 600),
    null,
    { timeout: 90_000 },
  )
  const checkFeeds = async (name, expected) => {
    const feeds = await page.evaluate(() => window.glassNewsDesktop.backendListFeeds())
    const failures = feeds.filter(feed => feed.lastError || !feed.lastSyncedAt || !feed.itemCount)
    const summary = (feeds.length - failures.length) + '/' + feeds.length + ' RSS 正常'
    if (feeds.length === expected && !failures.length) pass(name, summary)
    else fail(name, summary + ' ' + failures.map(f => f.title + ' ' + (f.lastError || '无条目')).join(', '))
  }
  await checkFeeds('国内 RSS 实网验活', 5)
  const mainText = await page.locator('main').innerText()
  if (!/example\.com/i.test(mainText)) pass('主栏无 Mock 假新闻', `${mainText.length} 字符真实内容`)
  else fail('主栏无 Mock 假新闻', '主栏仍出现 example.com')

  // ---------- 2. 8 档分类 + 独立「AI 圈」板块 ----------
  const categories = page.getByRole('group', { name: '内容分类过滤' })
  const categoryButtons = categories.locator('button[data-category-id]')
  await categories.locator('button[data-category-id="sports"]').click()
  await categories.locator('[data-category-id="culture"]').click()
  const culture = page.getByRole('group', { name: '文娱细分筛选' })
  await culture.waitFor()
  if (await categoryButtons.count() === 8 && await culture.locator('[data-subfilter-id]').count() === 4) pass('8 档分类与文娱细分')
  else fail('8 档分类与文娱细分')
  await page.getByText('按最新', { exact: true }).first().click()
  const dates = await page.locator('article[data-updated-at]').evaluateAll(nodes => nodes.map(n => Date.parse(n.dataset.updatedAt)))
  if (dates.length > 1 && dates.every((t,i) => !i || t <= dates[i-1])) pass('按最新降序', String(dates.length))
  else fail('按最新降序')
  await page.getByText('按热度', { exact: true }).first().click()
  const aiSidebarBtn = categories.locator('button[data-category-id="ai"]')
  await aiSidebarBtn.click()
  const aiFilterGroup = page.locator('[role="group"][aria-label="AI 圈公司与主题筛选"]')
  await aiFilterGroup.waitFor({ timeout: 20_000 })
  const hasOpenAiChip = await aiFilterGroup.getByRole('button', { name: /OpenAI/ }).first().isVisible()
  const hasDeepSeekChip = await aiFilterGroup.getByRole('button', { name: /DeepSeek/ }).first().isVisible()
  const aiGlass = await glassCount()
  if (hasOpenAiChip && hasDeepSeekChip && aiGlass <= 8) {
    pass('独立「AI 圈」板块与公司筛选条正常', `glass=${aiGlass}`)
  } else {
    fail('独立「AI 圈」板块与公司筛选条正常', `OpenAI=${hasOpenAiChip}, DeepSeek=${hasDeepSeekChip}, glass=${aiGlass}`)
  }
  await capture('r5-ai-circle.png')
  await categories.getByRole('button', { name: /^全部/ }).click()

  const reloadPreferences = async (predicate, value) => {
    await expect.poll(() => page.evaluate(predicate, value)).toBe(true)
    await page.reload()
    await health.waitFor({ timeout: 90_000 })
  }
  const navOrder = () => categoryButtons.evaluateAll((nodes) => nodes.map((node) => node.dataset.categoryId))
  for (const [categoryId, label, expected] of [
    ['sports', '体育', 8], ['tech', '科技与数码', 7], ['finance', '财经快讯', 7],
  ]) {
    await categories.locator('[data-category-id="' + categoryId + '"]').click()
    const group = page.getByRole('group', { name: label + '细分筛选' })
    const enabled = await group.locator('[data-subfilter-id]').evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('aria-disabled') !== 'true'))
    const firstDisabled = enabled.indexOf(false)
    const ordered = firstDisabled < 0 || !enabled.slice(firstDisabled).includes(true)
    if (enabled.length === expected && enabled.some(Boolean) && ordered) pass('R5.9 二级分类 · ' + label, enabled.filter(Boolean).length + ' 项有数据')
    else fail('R5.9 二级分类 · ' + label, JSON.stringify(enabled))
    if (categoryId === 'sports') await capture('r59-sports-subfilters.png')
  }

  const sport = categories.locator('[data-category-id="sports"]')
  const tech = categories.locator('[data-category-id="tech"]')
  await dragCategory(sport, tech, 'before')
  if ((await navOrder()).indexOf('sports') === (await navOrder()).indexOf('tech') - 1) pass('R5.9 拖拽调整分类顺序')
  else fail('R5.9 拖拽调整分类顺序', (await navOrder()).join(', '))
  const pinnedZone = categories.locator('[data-category-zone="pinned"]')
  await dragCategory(sport, pinnedZone, 'before')
  if ((await navOrder()).slice(0, 2).join(',') === 'all,sports') pass('R5.9 跨区拖入自动置顶')
  else fail('R5.9 跨区拖入自动置顶', (await navOrder()).join(', '))
  await dragCategory(sport, tech, 'before')
  if (!await pinnedZone.locator('[data-category-id="sports"]').count()) pass('R5.9 跨区拖出取消置顶')
  else fail('R5.9 跨区拖出取消置顶')
  await sport.hover()
  await categories.getByRole('button', { name: '置顶体育', exact: true }).click()
  if ((await navOrder()).slice(0, 2).join(',') === 'all,sports') pass('R5.9 体育置顶后紧随全部')
  else fail('R5.9 体育置顶后紧随全部')
  await reloadPreferences(async () => (await window.glassNewsDesktop.getSettings())?.navigation?.pinnedCategories?.[0] === 'sports')
  await categoryButtons.first().waitFor()
  if ((await navOrder()).slice(0, 2).join(',') === 'all,sports') pass('R5.9 分类顺序重载保留')
  else fail('R5.9 分类顺序重载保留')

  await page.getByRole('navigation', { name: '核心视图' }).getByRole('button', { name: /平台与频道/ }).click()
  const firstMediaGroup = page.getByRole('region', { name: '媒体目录' }).locator('button[aria-expanded]').first()
  if ((await firstMediaGroup.innerText()).trim() === '体育') pass('R5.9 体育置顶联动频道目录')
  else fail('R5.9 体育置顶联动频道目录', await firstMediaGroup.innerText())
  await page.getByRole('navigation', { name: '核心视图' }).getByRole('button', { name: /实时热点/ }).click()
  await sport.click()
  const sportFilters = page.getByRole('group', { name: '体育细分筛选' })
  const nba = sportFilters.locator('[data-subfilter-id="nba"]')
  await nba.click({ button: 'right', force: true })
  await page.getByRole('button', { name: '隐藏「NBA」', exact: true }).click()
  await nba.waitFor({ state: 'detached' })
  await sportFilters.getByRole('button', { name: '恢复隐藏分类', exact: true }).click()
  await sportFilters.getByRole('menuitem', { name: '恢复「NBA」', exact: true }).click()
  await nba.waitFor()
  pass('R5.9 二级标签可隐藏并恢复')
  const firstSportTitle = page.getByRole('complementary', { name: '实时热点列表' }).locator('[data-list-title]').first()
  const topicKeyword = (await firstSportTitle.getAttribute('title') ?? await firstSportTitle.innerText()).trim().slice(0, 10)
  const topicName = '体育追踪验收'
  await page.getByRole('button', { name: '添加自定义专题' }).click()
  const editor = page.getByRole('dialog', { name: '新建自定义专题' })
  await editor.getByRole('textbox', { name: '专题名称' }).fill(topicName)
  await editor.getByRole('textbox', { name: '包含关键词' }).fill(topicKeyword)
  await editor.getByRole('checkbox', { name: /同时显示在左侧/ }).check()
  const preview = editor.getByText(/当前本地缓存命中/)
  const previewCount = Number((await preview.innerText()).match(/\d+/)?.[0] ?? 0)
  await editor.getByRole('button', { name: '保存专题' }).click()
  const savedTopic = categories.getByRole('button', { name: new RegExp('^' + topicName + '，') })
  const matchingCount = Number((await savedTopic.getAttribute('aria-label'))?.match(/共 (\d+)/)?.[1] ?? 0)
  await savedTopic.click()
  const topicRule = page.getByLabel('专题规则')
  await topicRule.waitFor()
  const filteredCount = Number((await page.getByRole('complementary', { name: '实时热点列表' }).getByText(/^热点 \d+$/).innerText()).match(/\d+/)?.[0])
  if (matchingCount === previewCount && matchingCount === filteredCount && matchingCount > 0) {
    pass('R5.9 自定义专题实窗预览、侧栏计数与列表过滤一致', String(matchingCount))
  } else fail('R5.9 自定义专题实窗预览、侧栏计数与列表过滤一致', JSON.stringify({ previewCount, matchingCount, filteredCount }))
  await capture('r59-custom-topic.png')
  await reloadPreferences(async (label) => (await window.glassNewsDesktop.getSettings())?.navigation?.customTopics?.some((rule) => rule.label === label), topicName)
  await savedTopic.waitFor()
  if (await savedTopic.count() === 1) pass('R5.9 自定义专题重载保留')
  else fail('R5.9 自定义专题重载保留')
  await savedTopic.click()
  await savedTopic.click({ button: 'right' })
  await page.getByRole('button', { name: '删除专题', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: '删除专题', exact: true }).click()
  await savedTopic.waitFor({ state: 'detached' })
  const allCategory = categories.locator('[data-category-id="all"]')
  if (await allCategory.getAttribute('aria-pressed') === 'true' && !(await topicRule.count())) pass('R5.9 删除当前专题后回退全部')
  else fail('R5.9 删除当前专题后回退全部')

  const topicList = page.getByRole('complementary', { name: '实时热点列表' })
  await page.mouse.move(820, 460)
  await page.waitForTimeout(500)
  await checkGlassIdle()
  await checkRailPerformance()
  await checkVirtualRail(topicList)
  await capture('r5-performance-rail.png')
  const single = topicList.locator('article[data-source-count="1"] > button').first()
  await scrollUntilMounted(topicList, single)
  await single.click({ timeout: 20_000 })
  const hotReader = page.getByRole('article', { name: '本地正文阅读器' })
  await hotReader.locator('h1.gn-headline').waitFor()
  if (await hotReader.getByRole('radio', { name: '纯净阅读' }).getAttribute('aria-checked') === 'true') {
    pass('单源热点单击直达纯净正文')
  } else fail('单源热点单击直达纯净正文')
  await capture('r5-hot-single.png')
  report.pureReaderSizes = []
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1180, height: 760 }]) {
    await page.setViewportSize(viewport)
    const geometry = await measureWorkspace(page.locator('main [data-rail-position]'))
    const hosts = await glassCount()
    const bodyHosts = await hotReader.locator('[data-reader-body] [data-glass-host]').count()
    report.pureReaderSizes.push({ ...viewport, hosts, bodyHosts, ...geometry })
    const name = 'R5.9 实时热点阅读器工具栏 · ' + viewport.width + '×' + viewport.height
    if (geometry.readerHeight === 48 && !geometry.readerHOverflow && bodyHosts === 0 && hosts <= 8) pass(name)
    else fail(name, JSON.stringify({ geometry, bodyHosts, hosts }))
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await hotReader.getByRole('radio', { name: '原貌网页', exact: true }).click()
  const nativeHost = page.getByLabel('原貌网页宿主容器')
  await nativeHost.waitFor()
  const createTopic = page.getByRole('button', { name: '新建自定义专题', exact: true })
  await createTopic.click()
  await editor.waitFor()
  if (await expect.poll(async () => (await getNativeChildViewVisible()).anyVisible).toBe(false).then(() => true, () => false))
    pass('R5.9 专题浮层暂隐原貌网页')
  else fail('R5.9 专题浮层暂隐原貌网页')
  await page.keyboard.press('Escape')
  await editor.waitFor({ state: 'detached' })
  if (await expect.poll(async () => (await getNativeChildViewVisible()).anyVisible).toBe(true).then(() => true, () => false))
    pass('R5.9 Escape 关闭专题浮层后恢复原貌网页')
  else fail('R5.9 Escape 关闭专题浮层后恢复原貌网页')
  await hotReader.getByRole('radio', { name: '纯净阅读', exact: true }).click()

  const multi = topicList.locator('article[data-source-count]:not([data-source-count="1"]):not([data-source-count="0"]) > button').first()
  await scrollUntilMounted(topicList, multi)
  await multi.click({ timeout: 20_000 })
  const mainHot = page.getByRole('region', { name: '实时热点主栏' })
  await mainHot.getByRole('button', { name: '热点更多' }).waitFor()
  const reportRow = mainHot.locator('button[data-report-source-id]').first()
  await reportRow.waitFor()
  if (!(await hotReader.count()) && !(await mainHot.getByRole('button', { name: '站内阅读头条' }).count()) &&
      !(await topicList.getByRole('group', { name: '热点队列筛选' }).count())) {
    pass('多源聚题首屏只展示专题和报道流')
  } else fail('多源聚题首屏只展示专题和报道流')
  await capture('r5-hot-multi.png')
  await reportRow.click()
  await hotReader.locator('h1.gn-headline').waitFor()
  await hotReader.getByRole('button', { name: '返回热点专题' }).click()
  await reportRow.waitFor()
  pass('整行报道进入正文并可返回专题')

  // ---------- 3. 三层应用内阅读：L1 快通道 + L2 B站富媒体 + L3 原貌网页与浮层暂隐 ----------
  await page.getByRole('button', { name: /平台与频道/ }).first().click()
  await page.waitForTimeout(800)

  const directory = page.getByRole('region', { name: '媒体目录' })
  const list = page.getByRole('complementary', { name: '频道文章列表' })
  const scrollables = await list.evaluate((node) => [...node.querySelectorAll('*')].filter(
    (element) => /^(auto|scroll)$/.test(getComputedStyle(element).overflowY),
  ).length)
  if (scrollables === 1 && !(await list.getByRole('tablist').count())) {
    pass('频道中栏只有文章列表滚动区')
  } else fail('频道中栏只有文章列表滚动区', 'scrollables=' + scrollables)
  const filter = directory.getByRole('searchbox', { name: '筛选媒体' })
  await filter.fill('游研')
  const yys = directory.getByRole('tab', { name: /游研社/ })
  await yys.click()
  await page.getByRole('article', { name: '本地正文阅读器' }).locator('h1').waitFor()
  if (await yys.getAttribute('aria-selected') !== 'true') throw new Error('频道快筛选中状态未同步')
  await filter.clear()
  pass('精选 RSS 频道切换与真实媒体名')
  const kr36Tab = directory.getByRole('tab', { name: /36氪快讯/ }).first()
  await kr36Tab.waitFor({ timeout: 20_000 })
  await kr36Tab.click()
  const fastBadge = page.locator('article[aria-label="本地正文阅读器"][data-content-source="api-direct"]')
  const fastOk = await fastBadge.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
  if (fastOk) pass('L1 快通道直出正文（36氪快讯）')
  else fail('L1 快通道直出正文（36氪快讯）', '正文来源属性未标记 api-direct')
  await capture('r5-reader-l1.png')

  const biliTab = directory.getByRole('tab', { name: /B站热门/ }).first()
  await biliTab.click()
  const biliRich = page.locator('[aria-label="媒体元数据卡片"]').first()
  const biliCardOk = await biliRich.waitFor({ timeout: 25_000 }).then(() => true).catch(() => false)
  const webModeBtn = page.getByRole('radio', { name: '原貌网页', exact: true }).first()
  const hasWebToggle = await webModeBtn.isVisible().catch(() => false)
  if (biliCardOk && hasWebToggle) pass('L2 B站富媒体卡片 + 原貌网页切换按钮就绪')
  else fail('L2 B站富媒体卡片 + 原貌网页切换按钮就绪', `richCard=${biliCardOk}, toggle=${hasWebToggle}`)
  await capture('r5-reader-l2-bili.png')

  if (hasWebToggle) {
    await webModeBtn.click()
    await page.locator('[aria-label="原貌网页宿主容器"]').waitFor({ timeout: 15_000 })
    await page.waitForTimeout(1200)
    const viewShown = await getNativeChildViewVisible()
    if (viewShown.anyVisible && viewShown.bounds && viewShown.bounds.width > 200) {
      pass('L3 受控 WebContentsView 原貌网页开启', `${viewShown.bounds.width}x${viewShown.bounds.height}`)
    } else {
      fail('L3 受控 WebContentsView 原貌网页开启', JSON.stringify(viewShown))
    }
    await capture('r5-reader-l3-web.png')
    const nativeShot = 'r5-reader-l3-native.png'
    const nativeCaptured = await app.evaluate(async ({ BrowserWindow }) => {
      const native = BrowserWindow.getAllWindows()[0]?.contentView.children.at(-1)
      if (!native?.getVisible() || !native.webContents) return false
      const capture = await native.webContents.capturePage()
      if (capture.isEmpty()) return false
      return capture.toPNG().toString('base64')
    })
    if (nativeCaptured) {
      writeFileSync(join(outDir, nativeShot), Buffer.from(nativeCaptured, 'base64'))
      screenshots.push('artifacts/screenshots/' + nativeShot)
      pass('独立捕获原貌网页原生层截图')
    } else fail('独立捕获原貌网页原生层截图')
    const webHost = page.getByLabel('原貌网页宿主容器')
    const webBounds = await webHost.boundingBox()
    const delta = [webBounds.x - viewShown.bounds.x, webBounds.y - viewShown.bounds.y,
      webBounds.width - viewShown.bounds.width, webBounds.height - viewShown.bounds.height]
    if (delta.every((value) => Math.abs(value) <= 1)) pass('原貌网页嵌入边界与阅读器宿主对齐')
    else fail('原貌网页嵌入边界与阅读器宿主对齐', delta.join(', '))
    await page.getByRole('button', { name: '阅读更多' }).click()
    await page.getByRole('menuitem', { name: '清理登录会话' }).waitFor()
    await page.waitForFunction(() => document.querySelector('[aria-label="原貌网页宿主容器"]').textContent.includes('自动暂隐'))
    if (!(await getNativeChildViewVisible()).anyVisible) pass('原貌网页阅读更多菜单打开时暂隐')
    else fail('原貌网页阅读更多菜单打开时暂隐')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(350)
    if ((await getNativeChildViewVisible()).anyVisible) pass('关闭阅读更多后恢复原貌网页')
    else fail('关闭阅读更多后恢复原貌网页')

    await page.getByRole('button', { name: '顶栏更多' }).click()
    await page.getByRole('menuitem', { name: '导入素材', exact: true }).waitFor()
    await page.waitForFunction(() => document.querySelector('[aria-label="原貌网页宿主容器"]').textContent.includes('自动暂隐'))
    if (!(await getNativeChildViewVisible()).anyVisible) pass('顶栏更多菜单打开时暂隐原貌网页')
    else fail('顶栏更多菜单打开时暂隐原貌网页')
    await page.keyboard.press('Escape')

    if (await expect.poll(async () => (await getNativeChildViewVisible()).anyVisible).toBe(true).then(() => true, () => false))
      pass('关闭顶栏更多后恢复原貌网页')
    else fail('关闭顶栏更多后恢复原貌网页')

    // 打开设置浮层时自动隐藏原生 WebContentsView
    await page.keyboard.press('Control+Comma')
    const byokTabPre = page.getByRole('tab', { name: '模型配置' })
    await byokTabPre.waitFor({ timeout: 20_000 })
    await page.waitForTimeout(400)
    const viewSuppressedState = await getNativeChildViewVisible()
    if (!viewSuppressedState.anyVisible) pass('打开设置浮层时自动暂隐 WebContentsView')
    else fail('打开设置浮层时自动暂隐 WebContentsView', JSON.stringify(viewSuppressedState))

    // 验证默认翻译引擎选中「免费直译（免密钥）」
    await byokTabPre.click({ timeout: 10_000 })
    const freeEngineRadio = page.getByRole('radio', { name: '免费直译（免密钥）', exact: true }).first()
    const freeChecked = await freeEngineRadio.getAttribute('aria-checked', { timeout: 10_000 }).catch(() => null)
    if (freeChecked === 'true') pass('默认免密钥免费直译引擎已激活')
    else fail('默认免密钥免费直译引擎已激活', `aria-checked=${freeChecked}`)

    // 实窗零 Key 免费直译真请求验证
    const freeTranslateRes = await page.evaluate(async () => {
      if (!window.glassNewsDesktop?.translateBatch) return { ok: false, message: 'missing bridge' }
      return window.glassNewsDesktop.translateBatch({
        engine: 'free-direct',
        networkMode: 'cn-direct',
        targetLang: 'zh-CN',
        style: 'editorial',
        glossary: [],
        deeplTier: 'free',
        units: [
          {
            unitId: 'r5-smoke',
            text: 'OpenAI released a new reasoning model today.',
            fieldKind: 'title',
            sourceLangHint: 'en',
          },
        ],
      })
    })
    if (
      freeTranslateRes &&
      freeTranslateRes.ok === true &&
      Array.isArray(freeTranslateRes.items) &&
      typeof freeTranslateRes.items[0]?.translatedText === 'string' &&
      /[\u4e00-\u9fff]/.test(freeTranslateRes.items[0].translatedText)
    ) {
      pass(
        'Electron 实窗零密钥免费直译成功',
        `${freeTranslateRes.engineLabel} -> ${freeTranslateRes.items[0].translatedText.slice(0, 32)}`,
      )
    } else {
      fail('Electron 实窗零密钥免费直译成功', JSON.stringify(freeTranslateRes).slice(0, 180))
    }

    // 切回阅读并关闭 WebContentsView
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
    const pureBtn = page.getByRole('radio', { name: '纯净阅读', exact: true }).first()
    if (await pureBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await pureBtn.click({ timeout: 10_000 })
      await page.waitForTimeout(400)
    }
    const viewClosedState = await getNativeChildViewVisible()
    if (!viewClosedState.anyVisible) pass('切回纯净阅读后 WebContentsView 彻底隐藏/静音卸载')
    else fail('切回纯净阅读后 WebContentsView 彻底隐藏/静音卸载', JSON.stringify(viewClosedState))
  }

  // ---------- 4. 设置 → 模型配置：非法 baseUrl ----------
  const byokTab = page.getByRole('tab', { name: '模型配置' })
  if (!(await byokTab.isVisible())) {
    await page.getByText('设置', { exact: true }).first().click()
  }
  await byokTab.click()
  const baseUrlInput = page.locator('input[aria-label="本地 Ollama 接口地址"]')
  await baseUrlInput.waitFor({ timeout: 20_000 })
  const originalBaseUrl = await baseUrlInput.inputValue()

  await baseUrlInput.fill('ftp://half-typed')
  await baseUrlInput.blur()
  const alert = page.locator('[role="alert"]', { hasText: '接口地址须以' })
  if (await alert.first().isVisible()) pass('半截/非法 baseUrl 触发 role="alert"')
  else fail('半截/非法 baseUrl 触发 role="alert"')

  const providerStillThere = await page.getByText('本地 Ollama', { exact: true }).first().isVisible()
  if (providerStillThere) pass('非法 baseUrl 不会误删服务商')
  else fail('非法 baseUrl 不会误删服务商')

  await baseUrlInput.fill(loopbackBase)
  await baseUrlInput.blur()
  await page.waitForTimeout(400)
  const alertGone = await alert.first().isVisible().catch(() => false)
  if (!alertGone) pass('合法 baseUrl 保存后清除错误提示')
  else fail('合法 baseUrl 保存后清除错误提示')

  await page.locator('select[aria-label="多方研判分析 服务"]').selectOption('ollama-local')
  await page.waitForTimeout(1200)

  // ---------- 5. 重载后进入 AI 研判台，跑一次真实 HTTP 研判 ----------
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  await health.waitFor({ timeout: 90_000 })

  await page.getByRole('button', { name: /AI 研判台/ }).first().click()
  await page.waitForTimeout(1200)

  const runButton = page.getByRole('button', { name: /开始真实研判|重新运行研判/ }).first()
  await runButton.waitFor({ timeout: 30_000 })
  await runButton.click()

  await page.getByText('基本共识').first().waitFor({ timeout: 120_000 })
  const citation = page.locator('button[data-source-id^="src_"]').first()
  await citation.waitFor({ timeout: 30_000 })
  const citationLabel = (await citation.innerText()).trim()
  if (/^\[S\d+ · .+\]$/.test(citationLabel)) pass('真实研判结论渲染 + 可点击引用', citationLabel)
  else fail('真实研判结论渲染 + 可点击引用', citationLabel)

  await citation.click()
  const anchorLink = page.getByRole('button', { name: '原文' }).first()
  const railJumped = await anchorLink.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
  if (railJumped) pass('点击引用跳转右栏信源原文')
  else fail('点击引用跳转右栏信源原文', '未出现原文外链')

  await capture('r5-debate-result.png')

  // ---------- 6. 重载后从历史恢复 ----------
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  await health.waitFor({ timeout: 90_000 })
  await page.getByRole('button', { name: /AI 研判台/ }).first().click()
  const restored = page.getByText('基本共识').first()
  await restored.waitFor({ timeout: 60_000 })
  const restoredModel = await page.getByText('模型研判', { exact: false }).first().isVisible().catch(() => false)
  pass('重载后从 SQLite 历史恢复研判结果', restoredModel ? '显示「模型研判」标识' : '已恢复结论区块')

  // ---------- 7. 四个主视图护栏 ----------
  const views = [
    { label: '实时热点', name: 'realtime' },
    { label: '平台与频道', name: 'channels' },
    { label: '关注与收藏', name: 'watchlist' },
    { label: 'AI 研判台', name: 'ai_desk' },
  ]
  const workspace = page.locator('main [data-rail-position]')
  report.viewportOptics = []
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1180, height: 760 }]) {
    await page.setViewportSize(viewport)
    let listDivider
    for (const view of views) {
      await page.getByRole('navigation', { name: '核心视图' }).getByRole('button', { name: new RegExp(view.label) }).click()
      await workspace.waitFor()
      await page.waitForTimeout(450)
      const count = await glassCount()
      const overflow = await hOverflow()
      const geometry = await measureWorkspace(workspace)
      const left = view.name !== 'ai_desk'
      if (left) listDivider ??= geometry.mainX
      const ordered = left ? geometry.railX < geometry.mainX : geometry.mainX < geometry.railX
      const ratio = geometry.railWidth / (geometry.railWidth + geometry.mainWidth)
      const aligned = ordered && Math.abs(ratio - 0.35) < 0.003 && (!left || Math.abs(geometry.mainX - listDivider) <= 1)
      const readerFits = !geometry.readerHOverflow && (geometry.readerHeight === null || geometry.readerHeight === 48)
      const name = '视图护栏 · ' + view.label + ' · ' + viewport.width + '×' + viewport.height
      const detail = 'glass=' + count + ' · hOverflow=' + overflow + ' · rail=' + geometry.side + ' · railWidth=' + geometry.railWidth
      const optics = await measureGlassIdle()
      const foldPlacement = await checkFoldPlacement(view.label, left)
      report.viewportOptics.push({ view: view.name, ...viewport, activeHosts: count, ...optics, foldPlacement, ...geometry })
      if (count <= 8 && !overflow && aligned && readerFits && glassIdleOK(optics) && foldPlacement) pass(name, detail)
      else fail(name, detail + ' · ' + JSON.stringify({ geometry, optics, foldPlacement }))
      const suffix = viewport.width === 1440 ? '' : '-1180'
      await capture('r5-view-' + view.name + suffix + '.png')
    }
  }

  await page.getByRole('tab', { name: /预测复盘/ }).click()
  const ledger = await measureWorkspace(workspace)
  if (ledger.side === 'right' && ledger.mainX < ledger.railX && !await hOverflow()) pass('预测复盘保持右检视栏')
  else fail('预测复盘保持右检视栏', JSON.stringify(ledger))
  await page.keyboard.press('Control+Comma')
  const settingsOverlay = page.getByRole('region', { name: '设置', exact: true })
  await settingsOverlay.getByRole('tab', { name: '版面与排版' }).click()
  if (await checkFoldPlacement('设置', false)) pass('R5.9 设置折叠按钮位于顶栏最右')
  else fail('R5.9 设置折叠按钮位于顶栏最右')
  const themes = settingsOverlay.getByRole('radiogroup', { name: '纸面与墨色' })
  for (const [label, id] of [
    ['精装书页', 'ivory-carbon'], ['财经新闻纸', 'newsprint-burgundy'],
    ['建筑石纸', 'stone-pine'], ['素白画廊', 'studio-white'],
  ]) {
    const theme = themes.getByRole('radio', { name: new RegExp(label) })
    await theme.click()
    await page.waitForFunction((themeId) => document.documentElement.dataset.paper === themeId, id)
    const geometry = await measureWorkspace(settingsOverlay.locator('[data-rail-position]'))
    await page.evaluate(() => document.fonts.ready)
    const brandFits = await page.locator('.gn-wordmark').evaluate((wordmark) => {
      const lockup = wordmark.parentElement
      const mark = lockup.querySelector('[data-brand-mark]')
      const bounds = lockup.getBoundingClientRect()
      const text = wordmark.getBoundingClientRect()
      const icon = mark.getBoundingClientRect()
      return text.width > 0 && bounds.width <= 126 && text.right <= bounds.right + 1 && icon.x >= bounds.x - 1 &&
        icon.width === 20 && icon.height === 20 && getComputedStyle(wordmark).visibility === 'visible'
    })
    if (await theme.getAttribute('aria-checked') === 'true' && geometry.side === 'right' && !await hOverflow() && brandFits) {
      pass('纸墨主题 · ' + label)
    } else fail('纸墨主题 · ' + label)
    await capture('r5-theme-' + id + '.png')
  }
  // R15 · 暖炭黑墨纸面抽检：双尺寸宿主 ≤ 8、无水平溢出、静止与非玻璃区移鼠 WebGL2 绘制 0
  {
    await themes.getByRole('radio', { name: /暖炭黑墨/ }).click()
    await page.waitForFunction(() => document.documentElement.dataset.paper === 'charcoal-ink')
    await page.evaluate(() => document.fonts.ready)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: /实时热点/ }).first().click()
    report.charcoalInk = []
    for (const viewport of [{ width: 1440, height: 900 }, { width: 1180, height: 760 }]) {
      await page.setViewportSize(viewport)
      await page.waitForTimeout(450)
      const count = await glassCount()
      const overflow = await hOverflow()
      const optics = await measureGlassIdle(true)
      report.charcoalInk.push({ ...viewport, activeHosts: count, hOverflow: overflow, ...optics })
      const detail = 'glass=' + count + ' · hOverflow=' + overflow + ' · idleDraws=' + optics.idleDraws + ' · mouseDraws=' + optics.mouseDraws
      if (count <= 8 && !overflow && glassIdleOK(optics)) pass('R15 暖炭黑墨纸面护栏 · ' + viewport.width + '×' + viewport.height, detail)
      else fail('R15 暖炭黑墨纸面护栏 · ' + viewport.width + '×' + viewport.height, detail + ' · ' + JSON.stringify(optics))
    }
    await capture('r15-theme-charcoal-ink.png')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.keyboard.press('Control+Comma')
    const restoreOverlay = page.getByRole('region', { name: '设置', exact: true })
    await restoreOverlay.getByRole('tab', { name: '版面与排版' }).click()
    await restoreOverlay.getByRole('radiogroup', { name: '纸面与墨色' }).getByRole('radio', { name: /素白画廊/ }).click()
    await page.waitForFunction(() => document.documentElement.dataset.paper === 'studio-white')
  }
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /平台与频道/ }).first().click()
  await page.getByRole('button', { name: '收起列表栏' }).click()
  await page.waitForFunction(() => document.querySelector('main [data-workspace-rail]').getBoundingClientRect().width === 0)
  await page.getByRole('button', { name: '展开列表栏' }).click()
  await page.waitForFunction(() => document.querySelector('main [data-workspace-rail]').getBoundingClientRect().width === 336)
  await page.getByRole('button', { name: '折叠导航边栏' }).click()
  await page.waitForFunction(() => document.querySelector('[aria-label="主工作区导航"]').getBoundingClientRect().width === 56)
  const restoredRail = await measureWorkspace(workspace)
  if (restoredRail.mainX > restoredRail.railX && !await hOverflow()) pass('窄窗列表栏开合与 56px 导航对齐')
  else fail('窄窗列表栏开合与 56px 导航对齐', JSON.stringify(restoredRail))
  await page.getByRole('button', { name: '展开导航边栏' }).click()
  await page.setViewportSize({ width: 1440, height: 900 })

  await page.getByRole('button', { name: /实时热点/ }).first().click()
  const globalStart = Date.now()
  await page.locator('[aria-label^="切换网络模式"]').first().click()
  await categories.locator('[data-category-id="culture"]').click()
  const region = page.getByRole('group', { name: '地区筛选' })
  const openFilters = () => page.getByRole('button', { name: /^筛选/ }).click()
  await openFilters()
  await region.getByText('国内', {exact:true}).click()
  await region.getByText('海外', {exact:true}).click()
  const overseas = page.locator('article[data-region="en"]').filter({hasText:/Pitchfork|Billboard|Variety|Eurogamer/}).first()
  await overseas.waitFor({timeout: 120000})
  pass('海外文娱实网入库', (Date.now()-globalStart) + 'ms')
  await checkFeeds('全球 RSS 实网验活', 29)
  if (await page.locator('article[data-region="cn"]').count()) fail('海外筛选混入纯国内议题')
  await culture.getByRole('button', { name: /音乐与说唱/ }).click()
  await overseas.locator('button').first().click()
  await page.waitForFunction(() => {
    const h = document.querySelector('h1.gn-headline')
    return h?.querySelector('span') && /[一-龥]/.test(h.firstChild?.textContent ?? '')
  }, null, {timeout:45000})
  pass('全球模式地区筛选与纯外文头版自动免费直译', (await page.locator('h1.gn-headline').innerText()).slice(0,80))
  await openFilters()
  await region.getByText('全部', {exact:true}).click()
  if (await glassCount() > 8 || await hOverflow()) fail('全球模式布局')
  else pass('全球模式布局', 'glass=' + await glassCount())
  await page.getByRole('button', { name: /平台与频道/ }).first().click()
  const translatedMedia = directory.getByRole('tab', {name:/Variety/}).first()
  const pitchfork = directory.getByRole('tab', {name:/Pitchfork/})
  await page.evaluate(() => {
    const english = new Map()
    window.gnUncachedTitles = english
    window.gnTitleObserver = new MutationObserver(() => {
      const rows = document.querySelectorAll('[aria-label="频道文章列表"] [data-virtual-row]')
      for (const row of rows) {
        if (row.dataset.rowIndex === '0' || !row.textContent.includes(' · Variety · ')) continue
        const title = row.querySelector('[data-list-title]:not([title])')?.textContent
        if (title && /[a-z]/i.test(title) && !/[一-龥]/.test(title) && !english.has(title)) {
          english.set(title, performance.now())
        }
      }
    })
    window.gnTitleObserver.observe(document.querySelector('main'), {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title'],
    })
  })
  await translatedMedia.click()
  const reader = page.locator('[aria-label="本地正文阅读器"]')
  await reader.getByRole('toolbar').getByText(/^Variety/).waitFor()
  const handle = await page.waitForFunction(() => {
    const titles = document.querySelectorAll('[aria-label="频道文章列表"] [data-list-title][title]')
    for (const node of titles) {
      const original = node.getAttribute('title')
      const start = window.gnUncachedTitles.get(original)
      if (start === undefined || !/[一-龥]/.test(node.textContent)) continue
      return {
        index: node.closest('[data-row-index]').dataset.rowIndex,
        original,
        translated: node.textContent,
        lineClamp: getComputedStyle(node).webkitLineClamp,
        elapsed: Math.round(performance.now() - start),
      }
    }
    return null
  }, null, { timeout: 45_000 })
  const title = await handle.jsonValue()
  await handle.dispose()
  await page.evaluate(() => window.gnTitleObserver.disconnect())
  const { elapsed } = title
  if (!/[a-z]/i.test(title.original) || !/[一-龥]/.test(title.translated) ||
    title.translated.includes(title.original) || title.lineClamp !== '2') {
    fail('R5.8 全球频道中栏可见即译与悬停原题', JSON.stringify(title))
  } else pass('R5.8 全球频道中栏可见即译与悬停原题', elapsed + ' ms · ' + title.translated)
  report.listTranslation = title
  await capture('r5-visible-title-translation.png')
  await reader.getByRole('button', { name: '阅读更多' }).click()
  await reader.getByRole('group', { name: '翻译显示方式' }).getByRole('menuitemradio', { name: '原文', exact: true }).click()
  const toggleTranslation = reader.getByRole('button', { name: '翻译', exact: true })
  const originalRow = list.locator('[data-virtual-row][data-row-index="' + title.index + '"] [data-list-title]')
  const originalShown = await originalRow.innerText()
  if (originalShown === title.original && await originalRow.getAttribute('title') === null) {
    pass('R5.8 原文模式同步恢复中栏英文原题', originalShown)
  } else fail('R5.8 原文模式同步恢复中栏英文原题', originalShown)
  await toggleTranslation.click()
  await pitchfork.click()
  await reader.getByRole('toolbar').getByText(/^Pitchfork/).waitFor()
  await reader.locator('.my-3\\.5').getByText(/免费直译 ·/).first().waitFor({timeout:45000})
  pass('Pitchfork 正文自动展开免费直译')
  if (report.consoleErrors.length === 0 && report.pageErrors.length === 0) pass('Console / Page errors 为 0')
  else fail('Console / Page errors 为 0', JSON.stringify([...report.consoleErrors, ...report.pageErrors]).slice(0, 400))

  console.log(`originalBaseUrl=${originalBaseUrl} · openAiBase=${openAiBase} · sourceId=${sourceId}`)
  }
} catch (error) {
  fail('实窗流程异常', String(error).slice(0, 800))
  await capture(stage + '-failure.png').catch(() => {})
  throw error
} finally {
  writeFileSync(
    join(process.cwd(), 'artifacts', stage + '-desktop-verify.json'),
    JSON.stringify(report, null, 2),
    'utf8',
  )
  await app.close().catch(() => {})
  await new Promise((r) => server.close(r))
  const failed = report.checks.filter((c) => !c.ok)
  console.log(`\n合计 ${report.checks.length} 项 · 失败 ${failed.length} 项`)
  if (failed.length > 0) process.exitCode = 1
}
