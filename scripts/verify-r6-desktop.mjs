import { expect } from '@playwright/test'
import { join } from 'node:path'

const viewports = [{ width: 1440, height: 900 }, { width: 1180, height: 760 }]

function diagnosticWait(promise, milliseconds = 2000) {
  let timer
  return Promise.race([
    promise,
    new Promise((resolve) => { timer = setTimeout(() => resolve(null), milliseconds) }),
  ]).catch(() => null).finally(() => clearTimeout(timer))
}

async function setGithubProbe(app, action) {
  return diagnosticWait(app.evaluate(({ session }, action) => {
    if (action === 'read') return globalThis.r25R6GithubHttp ?? []
    const parts = ['glassnews-net', 'glassnews-direct'].map(id => session.fromPartition(id))
    if (action === 'stop') {
      for (const part of parts) {
        part.webRequest.onCompleted(null)
        part.webRequest.onErrorOccurred(null)
      }
      delete globalThis.r25R6GithubHttp
      return true
    }
    const rows = globalThis.r25R6GithubHttp = []
    const filter = { urls: ['https://api.github.com/*', 'https://github.com/*', 'https://raw.githubusercontent.com/*', 'https://avatars.githubusercontent.com/*'] }
    const collect = (details) => {
      rows.push({
        host: new URL(details.url).hostname, at: Date.now(), status: details.statusCode ?? null,
        error: /^net::ERR_[A-Z0-9_]+$/.test(details.error ?? '') ? details.error : null,
      })
      if (rows.length > 40) rows.shift()
    }
    for (const part of parts) {
      part.webRequest.onCompleted(filter, collect)
      part.webRequest.onErrorOccurred(filter, collect)
    }
    return true
  }, action))
}

export async function verifyR6Desktop(input) {
  let phase = 'startup and source readiness'
  let phaseAt = Date.now()
  const mark = (name) => { phase = name; phaseAt = Date.now() }
  // The acceptance process has its own Playwright userData; these callbacks are
  // observations, not request rewrites, and do not log headers, queries, or bodies.
  await setGithubProbe(input.app, 'start')
  try {
    return await verifyR6DesktopSteps({ ...input, mark })
  } catch (error) {
    const elapsedMs = Date.now() - phaseAt
    const requests = (await setGithubProbe(input.app, 'read') ?? [])
      .filter(row => row.at >= phaseAt).slice(-10)
      .map(({ at, ...row }) => ({ ...row, elapsedMs: at - phaseAt }))
    const listState = await diagnosticWait(input.page.locator('[data-github-list-state]').first()
      .getAttribute('data-github-list-state', { timeout: 500 }), 650)
    const diagnostic = { phase, elapsedMs, listState, http: requests, noHttpResponse: requests.length === 0 }
    input.report.githubFailureDiagnostic = diagnostic
    console.error('R6 acceptance diagnostic (original timeout/assertions unchanged): ' + JSON.stringify(diagnostic))
    throw error
  } finally {
    await setGithubProbe(input.app, 'stop')
  }
}

async function verifyR6DesktopSteps({
  app, page, report, pass, fail, capture, glassCount, hOverflow, measureGlassIdle, measureWorkspace,
  getNativeChildViewVisible, loopbackBase, userDataDir, mark,
}) {
  const nav = page.getByRole('navigation', { name: '核心视图' })
  const open = (view) => nav.getByRole('button', { name: new RegExp(view) }).click()
  const categories = page.getByRole('group', { name: '内容分类过滤' })
  const reader = page.getByRole('article', { name: 'GitHub 仓库精读' })
  const results = page.getByRole('complementary', { name: 'GitHub 仓库列表' })
  const rows = results.locator('[data-github-repo]')
  const board = (name) => results.getByRole('button', { name, exact: true })
  const latest = results.locator('[data-github-list-state]')
  const listReady = async () => {
    await expect(latest).not.toHaveAttribute('data-github-list-state', 'pending', { timeout: 25000 })
    await expect(latest).not.toHaveAttribute('data-github-list-state', 'error')
  }
  const workspace = page.locator('main [data-rail-position]')
  const webVisible = () => expect.poll(async () => (await getNativeChildViewVisible()).anyVisible, { timeout: 12000 })
  await page.waitForLoadState('domcontentloaded')
  await nav.getByRole('button', { name: /GitHub 开源/ }).waitFor()
  expect(await app.evaluate(({ app }) => app.getPath('userData'))).toBe(userDataDir)
  pass('临时 userData 隔离运行')
  await expect.poll(async () => {
    const feeds = await page.evaluate(() => window.glassNewsDesktop.backendListFeeds())
    return feeds.filter((feed) => feed.lastSyncedAt && !feed.lastError).length
  }, { timeout: 90000 }).toBeGreaterThan(0)

  let trackedName
  report.viewportOptics = []
  for (const viewport of viewports) {
    const size = viewport.width + '×' + viewport.height
    mark('headline layout ' + size)
    await app.evaluate(({ BrowserWindow }, { width, height }) => {
      BrowserWindow.getAllWindows()[0].setContentSize(width, height)
    }, viewport)
    await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([viewport.width, viewport.height])

    await open('实时热点')
    await categories.locator('[data-category-id="ai"]').click()
    const group = page.getByRole('group', { name: 'AI 圈公司与主题筛选' })
    const scroll = group.locator('.gn-subfilters')
    const rail = group.getByRole('scrollbar')
    const expanded = group.getByRole('button', { name: '展开全部标签' })
    await expect(rail).toBeVisible()
    const track = await rail.boundingBox()
    const thumb = await group.locator('[data-subfilter-thumb]').boundingBox()
    const paintHeight = await rail.evaluate((node) => parseFloat(getComputedStyle(node, '::before').height))
    expect(paintHeight).toBeGreaterThanOrEqual(3)
    expect(paintHeight).toBeLessThanOrEqual(5)
    expect(thumb.width).toBeGreaterThanOrEqual(28)
    const x = thumb.x + thumb.width / 2
    const y = thumb.y + thumb.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + (track.width - thumb.width) / 2, y, { steps: 8 })
    await page.mouse.up()
    await expect.poll(() => scroll.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0)
    await rail.focus()
    await page.keyboard.press('Home')
    await expect.poll(() => scroll.evaluate((node) => node.scrollLeft)).toBe(0)
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => scroll.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0)
    await page.keyboard.press('Home')
    await scroll.hover()
    await page.mouse.wheel(0, 170)
    await expect.poll(() => scroll.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0)
    const beforeDrag = await scroll.evaluate((node) => node.scrollLeft)
    const labels = await scroll.boundingBox()
    const selected = await scroll.locator('[aria-pressed=true]').innerText()
    await page.mouse.move(labels.x + labels.width / 2, labels.y + labels.height / 2)
    await page.mouse.down()
    await page.mouse.move(labels.x + labels.width / 2 + 32, labels.y + labels.height / 2, { steps: 6 })
    await page.mouse.up()
    await expect.poll(() => scroll.evaluate((node) => node.scrollLeft)).toBeLessThan(beforeDrag)
    await expect(scroll.locator('[aria-pressed=true]')).toHaveText(selected)
    await capture('r6-subfilter-' + viewport.width + '.png')
    await expanded.click()
    await expect(rail).toHaveCount(0)
    await expect(scroll).toHaveAttribute('data-expanded', 'true')
    expect(await scroll.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    await capture('r6-subfilter-expanded-' + viewport.width + '.png')
    await categories.locator('[data-category-id="culture"]').click()
    await categories.locator('[data-category-id="ai"]').click()
    await expect(rail).toBeVisible()
    pass('滑轨拖拽、滚轮、键盘、展开和分类复位 · ' + size)

    await open('平台与频道')
    const directory = page.getByRole('region', { name: '媒体目录' })
    const pinned = page.getByRole('group', { name: '常用置顶频道' })
    const overview = page.getByRole('region', { name: '报摊总览' })
    if (!await overview.isVisible()) await directory.getByRole('button', { name: /^报摊总览/ }).click()
    const cards = overview.getByRole('article')
    await expect.poll(() => pinned.locator('[data-channel-pin]').count(), { timeout: 12000 }).toBe(6)
    await expect(cards.first()).toBeVisible()
    const columns = await cards.first().evaluate((card) => getComputedStyle(card.parentElement).gridTemplateColumns.split(' ').length)
    expect(columns).toBeGreaterThanOrEqual(2)
    expect(columns).toBeLessThanOrEqual(3)
    await expect(page.getByRole('button', { name: '收起列表栏' })).toHaveCount(0)
    await capture('r6-newsstand-' + viewport.width + '.png')
    await overview.getByRole('tab', { name: '常用置顶' }).click()
    const preview = overview.locator('article ol button').first()
    const headline = await preview.innerText()
    await preview.click()
    const channelReader = page.getByRole('region', { name: '频道正文阅读区' })
    const channelList = page.getByRole('complementary', { name: '频道文章列表' })
    const quickFilter = channelList.getByRole('searchbox', { name: '频道内关键词快筛' })
    await expect(quickFilter).toBeVisible()
    await expect(directory.locator('button[aria-expanded=true]')).toHaveCount(1)
    const currentArticle = channelList.locator('button[aria-current=true]')
    await expect(currentArticle).toBeVisible()
    const selectedHeadline = await currentArticle.innerText()
    expect(selectedHeadline.replace(/\s/g, '')).toContain(headline.split('\n').slice(1).join('').replace(/\s/g, ''))
    await capture('r6-channel-reader-' + viewport.width + '.png')
    await open('实时热点')
    await open('平台与频道')
    await expect(quickFilter).toBeVisible()
    await channelList.getByRole('button', { name: '返回报摊总览', exact: true }).click()
    await expect(overview).toBeVisible()
    if (await channelReader.count()) throw new Error('返回报摊后仍有正文阅读区')
    pass('报摊网格、六源预置顶、标题钻入、会话记忆与返回 · ' + size)

    mark('GitHub boards ' + size)
    await open('GitHub 开源')
    await expect(rows.first()).toBeVisible({ timeout: 25000 })
    await listReady()
    await expect(results.getByText(/^\+[\d,]+ stars$/).first()).toBeVisible()
    const choosePeriod = async (label) => {
      const select = results.getByRole('combobox', { name: 'GitHub 榜单筛选' })
      await select.selectOption({ label })
      await listReady()
      await expect(select.locator('option:checked')).toHaveText(label)
    }
    for (const period of ['本周', '本月', '今日']) {
      await choosePeriod(period)
      await expect(results.getByText(/^\+[\d,]+ stars$/).first()).toBeVisible()
    }
    await capture('r6-github-trending-' + viewport.width + '.png')

    await board('新星爆款').click()
    for (const period of ['1天', '1周', '1月', '半年', '1年']) {
      await choosePeriod(period)
      await expect(rows.first()).toBeVisible()
    }
    await board('历史总榜').click()
    await listReady()
    await expect(rows.first()).toBeVisible()
    const guidesInCurrentList = await rows.evaluateAll((nodes) => nodes
      .map((node) => node.dataset.githubRepo)
      .filter((name) => /\/(?:awesome(?:-|$)|freecodecamp$|build-your-own-x$|public-apis$)|-roadmap$/i.test(name)))
    const guides = results.getByRole('checkbox', { name: '过滤教程/合集库' })
    await guides.check()
    await listReady()
    expect(await rows.evaluateAll((nodes) => nodes.map((node) => node.dataset.githubRepo))
      .then((filtered) => filtered.filter((name) => guidesInCurrentList.includes(name)))).toEqual([])
    await expect(rows.first()).toBeVisible()
    await capture('r6-github-all-' + viewport.width + '.png')
    await board('近期活跃').click()
    await listReady()
    await expect(rows.first()).toBeVisible()

    mark('GitHub filters and search ' + size)
    const gitFilters = page.getByRole('navigation', { name: 'GitHub 筛选' })
    await gitFilters.getByRole('combobox', { name: 'GitHub 语言' }).selectOption('TypeScript')
    await gitFilters.getByRole('button', { name: '前端 UI', exact: true }).click()
    await listReady()
    await expect(rows.first()).toBeVisible()
    await gitFilters.getByRole('button', { name: '全部领域', exact: true }).click()
    await gitFilters.getByRole('combobox', { name: 'GitHub 语言' }).selectOption('')
    await results.getByRole('textbox', { name: '搜索 GitHub 仓库' }).fill('vscode')
    await results.getByRole('spinbutton', { name: '最低 Star' }).fill('10000')
    await results.getByRole('button', { name: '提交 GitHub 搜索' }).click()
    const vscode = rows.filter({ hasText: 'microsoft/vscode' }).first()
    await expect(vscode).toBeVisible({ timeout: 25000 })
    mark('GitHub README and releases ' + size)
    await vscode.click()
    await expect(reader.getByRole('heading', { name: 'vscode', exact: true })).toBeVisible()
    const readme = reader.getByRole('region', { name: 'README 正文' })
    await expect(readme.getByRole('heading').first()).toBeVisible({ timeout: 25000 })
    await expect(reader.locator('img[src^="http"]')).toHaveCount(0)
    if (viewport.width === 1440) {
      await reader.getByRole('button', { name: '免费双语', exact: true }).click()
      await expect(readme.locator('[data-github-translation]').first()).toBeVisible({ timeout: 65000 })
      pass('README 免密钥免费双语直译')
    }
    await capture('r6-github-readme-' + viewport.width + '.png')
    const releases = reader.getByRole('button', { name: /^Releases/ })
    await releases.click()
    await expect(reader.getByRole('region', { name: 'Releases 列表' }).locator('ol li').first()).toBeVisible({ timeout: 25000 })
    await capture('r6-github-releases-' + viewport.width + '.png')
    await reader.getByRole('button', { name: '原貌网页', exact: true }).click()
    await webVisible().toBe(true)
    await reader.getByRole('button', { name: '仓库更多', exact: true }).click()
    await webVisible().toBe(false)
    await page.keyboard.press('Escape')
    await webVisible().toBe(true)
    await page.getByRole('button', { name: '顶栏更多', exact: true }).click()
    await webVisible().toBe(false)
    await page.keyboard.press('Escape')
    await webVisible().toBe(true)
    await releases.click()
    await webVisible().toBe(false)
    pass('GitHub 四榜、全部时间窗、领域、搜索、README、Releases 与网页避让 · ' + size)

    if (!trackedName) {
      mark('GitHub local tracking ' + size)
      await reader.getByRole('button', { name: '本地追踪', exact: true }).click()
      await expect(reader.getByRole('button', { name: '取消追踪', exact: true })).toBeVisible()
      await reader.getByText('追踪详情', { exact: true }).click()
      await reader.getByLabel('自定义标签').fill('桌面验收')
      await reader.getByLabel('本地备注').fill('R6 隔离配置重载验证')
      await reader.getByRole('button', { name: '保存追踪信息' }).click()
      await expect(reader.getByText('已保存追踪信息。')).toBeVisible()
      await reader.getByRole('button', { name: '刷新追踪', exact: true }).click()
      await expect(reader.getByText('已更新 Star 快照与 Releases。')).toBeVisible({ timeout: 25000 })
      trackedName = 'microsoft/vscode'
      await page.reload()
      await open('GitHub 开源')
      await board('本地追踪').click()
      await expect(rows.filter({ hasText: trackedName })).toBeVisible()
      await reader.getByText('追踪详情', { exact: true }).click()
      await expect(reader.getByLabel('本地备注')).toHaveValue('R6 隔离配置重载验证')
      await expect(reader.getByLabel('自定义标签')).toHaveValue('桌面验收')
      await capture('r6-github-tracked-' + viewport.width + '.png')
      pass('本地追踪、Star 刷新、标签与备注重载保留')
    }

    const views = [['实时热点', 'realtime'], ['平台与频道', 'channels'], ['GitHub 开源', 'github'], ['关注与收藏', 'watchlist'], ['AI 研判台', 'ai-desk']]
    let divider
    for (const [title, name] of views) {
      mark('visual matrix ' + name + ' ' + size)
      await open(title)
      if (name === 'channels') {
        // isVisible() is a snapshot. Wait for either actual channels layout before deciding whether to drill in.
        const deadline = performance.now() + 30000
        const remaining = () => {
          const ms = Math.floor(deadline - performance.now())
          if (ms <= 0) throw new Error('Channels layout did not become ready within the original 30 second budget')
          return ms
        }
        const channelReader = page.getByRole('region', { name: '频道正文阅读区' })
        await overview.or(channelReader).first().waitFor({ timeout: remaining() })
        if (await overview.isVisible()) await overview.locator('article ol button').first().click({ timeout: remaining() })
        await workspace.waitFor({ timeout: remaining() })
      } else {
        await workspace.waitFor()
      }
      if (name === 'github') await expect(rows.first()).toBeVisible()
      if (name === 'channels') {
        await expect(page.getByRole('article',{name:'本地正文阅读器'})).toBeVisible()
        await expect(page.locator('[aria-label="正在提取正文"]')).toHaveCount(0,{timeout:25000})
      }
      await page.evaluate(()=>document.fonts.ready.then(()=>true))
      const hostCount = await glassCount()
      const overflow = await hOverflow()
      const geometry = await measureWorkspace(workspace)
      const optics = await measureGlassIdle(true)
      const toolbar = name === 'github' ? await reader.getByRole('toolbar').evaluate((node) => ({
        height: node.getBoundingClientRect().height, overflow: node.scrollWidth > node.clientWidth + 1,
      })) : null
      const left = name !== 'ai-desk'
      if (left && divider === undefined) divider = geometry.mainX
      const shift = left ? Math.abs(divider - geometry.mainX) : 0
      const ratio = geometry.railWidth / (geometry.railWidth + geometry.mainWidth)
      const aligned = Math.abs(ratio - .35) < .003 && shift <= 1
      const ok = hostCount <= 8 && !overflow && aligned && optics.settled && optics.idleDraws === 0 && optics.mouseDraws === 0 &&
        optics.ready === 2 && optics.materials.every((material) => material === 'tinted') &&
        (!toolbar || (!toolbar.overflow && toolbar.height === 48))
      report.viewportOptics.push({ view: name, ...viewport, activeHosts: hostCount, overflow, toolbar, ...geometry, ...optics })
      const nameWithSize = '视图护栏 · ' + title + ' · ' + size
      const detail = JSON.stringify({ hostCount, overflow, shift, ratio, optics, toolbar })
      if (ok) pass(nameWithSize, detail)
      else fail(nameWithSize, detail)
      await capture('r6-view-' + name + '-' + viewport.width + '.png')
    }
  }

  // R15 · 暖炭黑墨纸面抽检：切至 charcoal-ink 后双尺寸宿主 ≤ 8、无溢出、静止/移鼠 0 绘制，再恢复 studio-white
  {
    await open('实时热点')
    await page.evaluate(async () => {
      const current = await window.glassNewsDesktop.getSettings()
      await window.glassNewsDesktop.saveSettings({
        ...current,
        appearance: { ...(current.appearance ?? {}), paperTheme: 'charcoal-ink', followSystemDark: false },
      })
    })
    await page.reload()
    await page.waitForLoadState('domcontentloaded')
    await nav.getByRole('button', { name: /GitHub 开源/ }).waitFor()
    await page.waitForFunction(() => document.documentElement.dataset.paper === 'charcoal-ink' &&
      document.documentElement.classList.contains('dark'))
    report.charcoalInk = []
    for (const viewport of viewports) {
      await app.evaluate(({ BrowserWindow }, { width, height }) => {
        BrowserWindow.getAllWindows()[0].setContentSize(width, height)
      }, viewport)
      await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([viewport.width, viewport.height])
      await open('实时热点')
      await page.waitForTimeout(450)
      const hostCount = await glassCount()
      const overflow = await hOverflow()
      const optics = await measureGlassIdle(true)
      report.charcoalInk.push({ ...viewport, activeHosts: hostCount, overflow, ...optics })
      const detail = JSON.stringify({ hostCount, overflow, idleDraws: optics.idleDraws, mouseDraws: optics.mouseDraws, ready: optics.ready })
      const ok = hostCount <= 8 && !overflow && optics.settled && optics.idleDraws === 0 && optics.mouseDraws === 0 &&
        optics.ready === 2 && optics.materials.length === 2 && optics.materials.every((material) => material === 'tinted')
      if (ok) pass('R15 暖炭黑墨纸面护栏 · ' + viewport.width + '×' + viewport.height, detail)
      else fail('R15 暖炭黑墨纸面护栏 · ' + viewport.width + '×' + viewport.height, detail + ' · ' + JSON.stringify(optics))
    }
    await capture('r15-theme-charcoal-ink.png')
    await page.evaluate(async () => {
      const current = await window.glassNewsDesktop.getSettings()
      await window.glassNewsDesktop.saveSettings({
        ...current,
        appearance: { ...(current.appearance ?? {}), paperTheme: 'studio-white' },
      })
    })
    await page.reload()
    await page.waitForLoadState('domcontentloaded')
    await nav.getByRole('button', { name: /GitHub 开源/ }).waitFor()
    await page.waitForFunction(() => document.documentElement.dataset.paper === 'studio-white')
    pass('R15 纸面恢复 studio-white')
  }
  await page.evaluate(async (baseUrl) => {
    const bridge = window.glassNewsDesktop
    const settings = await bridge.getSettings()
    settings.byok.providers.push({ id: 'ollama-r6-loopback', name: 'R6 验收模型', kind: 'ollama', baseUrl,
      enabled: true, models: ['qwen-loopback:7b'] })
    settings.byok.slots.reportModel = { providerId: 'ollama-r6-loopback', model: 'qwen-loopback:7b' }
    await bridge.saveSettings(settings)
  }, loopbackBase)
  await page.reload()
  await open('GitHub 开源')
  await board('本地追踪').click()
  mark('GitHub tracked README and local AI brief')
  const readmeRegion = reader.getByRole('region', { name: 'README 正文' })
  await expect(readmeRegion.getByRole('heading').first()).toBeVisible({ timeout: 16000 })
  await expect(readmeRegion.getByRole('region', { name: 'AI 仓库速览' })).toHaveCount(0)
  await reader.getByRole('button', { name: '仓库更多', exact: true }).click()
  await reader.getByRole('menuitem', { name: 'AI 仓库速览', exact: true }).click()
  await expect(readmeRegion.getByText('回环验收 · 仓库速览', { exact: true })).toBeVisible({ timeout: 15000 })
  await page.reload()
  await open('GitHub 开源')
  await board('本地追踪').click()
  await expect(readmeRegion.getByText('回环验收 · 仓库速览', { exact: true })).toBeVisible({ timeout: 15000 })
  pass('手动 AI 速览使用本机回环模型，重载后读取缓存')

  mark('synthetic PAT Settings disclosure')
  await page.getByRole('button', { name: /信源健康状态/ }).click()
  // The R23 Sources settings keep folded panels mounted but hidden.
  const patDeadline = performance.now() + 30000
  const remainingPatBudget = () => {
    const milliseconds = Math.ceil(patDeadline - performance.now())
    if (milliseconds <= 0) throw new Error('GitHub quota disclosure did not open within the original 30 s budget')
    return milliseconds
  }
  const patGroup = page.getByRole('region', { name: '第三方同步与监测源', exact: true })
  const patGroupToggle = patGroup.getByRole('button', { name: /^第三方同步与监测源/ })
  if (await patGroupToggle.getAttribute('aria-expanded', { timeout: remainingPatBudget() }) !== 'true') {
    await patGroupToggle.click({ timeout: remainingPatBudget() })
  }
  await patGroup.getByText('GitHub 搜索配额（可选）', { exact: true }).click({ timeout: remainingPatBudget() })
  const pat = page.getByLabel('GitHub PAT', { exact: true })
  await pat.fill('github_pat_local_acceptance_placeholder')
  await page.getByRole('button', { name: '保存 PAT', exact: true }).click()
  await expect(page.getByText('已加密保存。', { exact: true })).toBeVisible()
  await expect(pat).toHaveValue('')
  await expect(pat).not.toHaveAttribute('placeholder', 'github_pat_local_acceptance_placeholder')
  await page.getByRole('button', { name: '清除 PAT', exact: true }).click()
  await expect(page.getByText('已清除。', { exact: true })).toBeVisible()
  pass('可选 PAT 合成值加密、掩码与清除')

  await open('平台与频道')
  const newsstand = page.getByRole('region', { name: '报摊总览' })
  if (!await newsstand.isVisible()) {
    await page.getByRole('region', { name: '媒体目录' }).getByRole('button', { name: /^报摊总览/ }).click()
  }
  await newsstand.getByRole('tab', { name: '全部', exact: true }).click()
  const feed = await page.evaluate(async () => (await window.glassNewsDesktop.backendListFeeds())
    .find((item) => item.title && item.lastSyncedAt && !item.lastError))
  expect(feed).toBeDefined()
  const card = newsstand.getByRole('article').filter({ has: page.getByRole('button', { name: feed.title, exact: true }) })
  await card.getByRole('button', { name: '刷新 ' + feed.title, exact: true }).click()
  await expect.poll(() => page.evaluate(async (url) => {
    const item = (await window.glassNewsDesktop.backendListFeeds()).find((candidate) => candidate.url === url)
    return item?.lastError ? null : item?.lastSyncedAt
  }, feed.url), { timeout: 25000 }).not.toBe(feed.lastSyncedAt)
  await expect(card.locator('ol button').first()).toBeVisible()
  pass('预设 RSS 单源刷新后保留报摊频道标识')

  if (report.consoleErrors.length === 0 && report.pageErrors.length === 0) pass('Console / Page errors 为 0')
  else fail('Console / Page errors 为 0', JSON.stringify([...report.consoleErrors, ...report.pageErrors]))
}
