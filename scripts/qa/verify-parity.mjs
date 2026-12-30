/**
 * Compare the same scenario through real Electron windows; no paid model or public network.
 * See docs/archive/windows-parity-harness.md. Synthetic HTTP/AI fixtures are confined to the temporary app.
 */
import { _electron as electron, expect as playwrightExpect } from '@playwright/test'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { createReadStream, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: {
  exe: { type: 'string' }, label: { type: 'string' }, 'source-app': { type: 'string' },
  'slow-host': { type: 'boolean' }, 'font-smoke': { type: 'boolean' }, out: { type: 'string' }, size: { type: 'string' },
} })
if (!values.exe || !/^[a-zA-Z0-9._-]+$/.test(values.label ?? '')) throw Error('Requires --exe and safe --label')
const viewSize = (values.size ?? '1440x900').split('x').map(Number)
if (viewSize.length !== 2 || !viewSize.every(n => Number.isInteger(n) && n >= 640 && n <= 4000)) throw Error('Invalid --size')
const exe = resolve(values.exe)
const out = resolve(values.out ?? join('artifacts', 'reports', 'parity-' + values.label + '-' + viewSize.join('x')))
const profile = mkdtempSync(join(realpathSync(tmpdir()), 'gn-parity-'))
const scale = values['slow-host'] ? 4 : 1
const fontOnly = Boolean(values['font-smoke'])
const expect = playwrightExpect.configure({ timeout: 7_500 * scale })
const digest = content => createHash('sha256').update(content).digest('hex')
async function digestFile(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}
const title = '排版验收：苏州开源阅读器 GlassNews 发布，街区编辑部共读'
const body = '江南编辑部的编辑们在平江路举办了一场独立阅读器的体验活动。他们现场演示本地搜索、三色批注、离线收藏、RSS 和 SQLite 导出。测试参与者在主屏上观察了段首、段距、引用、短词换行以及列表和阅读区的关系。'
const articleUrl = 'https://www.ithome.com/qa-parity/article-0.htm'
const rss = `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>固定对照报摊</title><link>https://www.ithome.com/</link><description>透明标注的测试素材</description>${[title,'财经观察：社区书店推出独立杂志合作计划','体育快报：周末街区骑行开放报名','文娱报道：老剧院开幕之后的首场放映'].map((t, i) => `<item><title>${t}</title><link>https://www.ithome.com/qa-parity/article-${i}.htm</link><guid>https://www.ithome.com/qa-parity/article-${i}.htm</guid><description><![CDATA[<p>${body}</p><p>${body}</p><p>${body}</p>]]></description></item>`).join('')}</channel></rss>`
const html = '<html lang="zh-CN"><body><article class="Box-row"><h2><a href="/paper-fixtures/newsprint">paper-fixtures / newsprint</a></h2><p>Local QA fixture; no network.</p><span itemprop="programmingLanguage">TypeScript</span><a href="/paper-fixtures/newsprint/stargazers">876</a><a href="/paper-fixtures/newsprint/forks">17</a>12 stars today</article></body></html>'
const readme = '# 固定 README 样本\n\n版面、表格与文字对照。\n\n|名称|内容|\n|---|---|\n|报摊|固定数据|\n'
const hosts = {
  articleUrl, rss, html, readme,
}
const report = { schema: 1, label: values.label, viewport: viewSize, fixtureSha256: digest(JSON.stringify(hosts)),
  harnessSha256: digest(readFileSync(new URL(import.meta.url))), compareScope: 'isolated HTTP and model fixtures, not a live network test',
  screens: {}, checks: [], errors: [], fixtureRequests: {}, exitCode: null }
let app, page, cdp, fontProbeError
mkdirSync(out, { recursive: true })

const groups = ['编辑核验组', '读者体验组', '社区分享组', '观望组']
const modelFixture = createServer(async (request, response) => {
  if (request.method !== 'POST') { response.writeHead(404); response.end(); return }
  let raw = ''
  for await (const chunk of request) raw += chunk
  try {
    const prompt = JSON.parse(raw)?.messages?.[0]?.content ?? ''
    const hour = Number(prompt.match(/\+(\d+)h）的群体状态/)?.[1] ?? 12)
    const seed = { cohorts: groups.map((name, i) => ({ name, regionFocus: 'cn', sharePercent: 25, avgSentiment: i / 10,
      dominantNarrative: '先看本地可核验证据' })), polarization: 46, anchorSummary: '四群体固定对照',
      variables: [1, 2, 3].map(i => ({ label: '影响因素 ' + i, impactSummary: '对照变化' })), posts: [] }
    const step = { cohorts: groups.map((_, i) => ({ id: 'c' + (i + 1), sharePercent: 25,
      avgSentiment: i / 10 + hour / 300, dominantNarrative: '持续核验' })), polarization: 44 + hour / 12,
      maxDivergence: '本地离线体验差异', summary: '固定对照时间步 +'+hour+'h', posts: [] }
    const brief = { executiveSummary: '固定模拟：讨论集中在真实阅读体验。', predictions: [
      { claim: '短期内新增一项独立验收记录', checkCriteria: '检查验收报告', confidence: '中' } ] }
    const body = JSON.stringify(prompt.includes('Stage 3') ? brief : prompt.includes('Stage 2') ? step : seed)
    report.mockCalls = (report.mockCalls ?? 0) + 1
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ message: { content: body }, prompt_eval_count: 120, eval_count: 80 }))
  } catch { response.writeHead(400); response.end() }
})
await new Promise(resolve => modelFixture.listen(0, '127.0.0.1', resolve))

function view(name) { return page.getByRole('navigation', { name: '核心视图' }).getByRole('button', { name: new RegExp(name) }) }
async function open(name) {
  await view(name).click()
  await expect(view(name)).toHaveAttribute('aria-current', 'page')
}
async function capture(name, win = page) {
  await win.mouse.move(2, 2)
  const metrics = await win.evaluate(async () => {
    await document.fonts.ready
    for (let i = 0; i < 12; i++) await new Promise(requestAnimationFrame)
    const box = element => {
      if (!element) return null
      const r = element.getBoundingClientRect()
      return [r.x, r.y, r.width, r.height].map(n => Math.round(n * 100) / 100)
    }
    const q = s => document.querySelector(s), css = el => el ? getComputedStyle(el) : undefined
    const root = document.documentElement, h = q('h1'), body = q('[data-reader-body]')
    return {
      viewport: [innerWidth, innerHeight], dpr: devicePixelRatio, language: navigator.language,
      languageHtml: root.lang, paper: root.dataset.paper, density: root.dataset.density,
      bodyFont: css(body ?? document.body)?.fontFamily, headlineFont: css(h)?.fontFamily,
      fontScale: css(root).getPropertyValue('--font-scale').trim(), shell: box(q('#root')),
      rail: box(q('[data-workspace-rail]')), main: box(q('[data-workspace-main]')),
      heading: box(h), reader: box(body), dialog: box(q('[role=dialog]')),
      overflow: root.scrollWidth - root.clientWidth, verticalOverflow: root.scrollHeight - root.clientHeight,
      glassHosts: document.querySelectorAll('[data-glass-host]').length,
      glassReady: document.querySelectorAll('[data-glass-ready]').length,
      glassTinted: [...document.querySelectorAll('.gn-tinted-capsule,[data-glass-material="tinted"]')]
        .filter(n => n.getBoundingClientRect().width > 0)
        .map(n => ({ rect: box(n), ready: n.hasAttribute('data-glass-ready'),
          fallback: n.hasAttribute('data-glass-fallback'), background: css(n).backgroundImage, shadow: css(n).boxShadow })),
      headline: h?.innerText ?? null,
      fontAssets: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family).filter((name, i, all) => all.indexOf(name) === i).sort(),
    }
  })
  expect(metrics.overflow).toBeLessThanOrEqual(1)
  expect(metrics.verticalOverflow).toBeLessThanOrEqual(1)
  expect(metrics.glassHosts).toBeLessThanOrEqual(8)
  if (win === page) expect(metrics.viewport).toEqual(viewSize)
  if (win === page && !fontProbeError) {
    try {
      if (!cdp) {
        cdp = await win.context().newCDPSession(win)
        await cdp.send('DOM.enable')
        await cdp.send('CSS.enable')
      }
      const { root } = await cdp.send('DOM.getDocument')
      metrics.platformFonts = {}
      for (const selector of ['h1', '[data-reader-body] p', '[role=navigation] button']) {
        const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector })
        if (nodeId) metrics.platformFonts[selector] = (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts
      }
    } catch (error) {
      report.fontProbeError = fontProbeError = String(error.message)
    }
  }
  const file = name + '.png'
  await win.screenshot({ path: join(out, file), animations: 'disabled', timeout: 12_000 * scale })
  report.screens[name] = { file, sha256: digest(readFileSync(join(out, file))), ...metrics }
}
async function check(id, fn) {
  try {
    await fn()
    report.checks.push({ id, status: 'pass' })
    console.log('PASS', id)
  } catch (error) {
    report.checks.push({ id, status: 'fail', error: String(error.message).slice(0, 1400) })
    console.log('FAIL', id, String(error.message).slice(0, 170))
    if (page) {
      await page.screenshot({ path: join(out, 'FAILED-' + id + '.png'), animations: 'disabled', timeout: 8_000 * scale }).catch(() => {})
      await page.keyboard.press('Escape').catch(() => {})
      await page.keyboard.press('Escape').catch(() => {})
    }
  }
}

try {
  const env = { ...process.env, GLASSNEWS_DISABLE_TRAY: '1', GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1',
    LANG: 'zh_CN.UTF-8', TZ: 'UTC' }
  for (const name of ['ELECTRON_RUN_AS_NODE', 'GLASSNEWS_UPDATE_FEED_URL', 'ELECTRON_USER_DATA_DIR']) delete env[name]
  app = await electron.launch({ executablePath: exe, chromiumSandbox: true, env, timeout: 35_000 * scale,
    args: [...(values['source-app'] ? [resolve(values['source-app'])] : []), '--user-data-dir=' + profile,
      '--force-device-scale-factor=1', '--lang=zh-CN', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] })
  createInterface({ input: app.process().stderr, crlfDelay: Infinity }).on('line', line => {
    if (/Error occurred in handler for |A JavaScript error occurred in the main process|Uncaught Exception:|UnhandledPromiseRejection|Error: database is not open/i.test(line)) report.errors.push(line.replaceAll(profile, '<profile>'))
  })
  report.runtime = await app.evaluate(async ({ app, session }, f) => {
    await app.whenReady()
    const hits = globalThis.glassNewsQaRequests = {}
    for (const partition of [session.defaultSession, session.fromPartition('glassnews-net'), session.fromPartition('persist:reader-web')]) {
      for (const scheme of ['http', 'https']) partition.protocol.handle(scheme, async request => {
        const u = new URL(request.url)
        if (u.hostname === '127.0.0.1' && u.port === String(f.port)) {
          return fetch(request.url, { method: request.method, headers: request.headers,
            ...(request.method === 'POST' ? { body: await request.text() } : {}), redirect: 'error' });
        }
        const reply = (key, body, type) => {
          hits[key] = (hits[key] ?? 0) + 1
          return new Response(body, { headers: { 'Content-Type': type } })
        }
        if (request.method !== 'GET') return new Response('', { status: 404 })
        if (request.url === 'https://www.ithome.com/rss/') return reply('RSS', f.rss, 'text/xml; charset=utf-8')
        if (request.url === f.articleUrl) return reply('article', '<html><body><article><h1>原貌网页测试页</h1><p>同一回放输入。</p></article></body></html>', 'text/html; charset=utf-8')
        if (u.hostname === 'github.com' && u.pathname.startsWith('/trending')) return reply('trending', f.html, 'text/html; charset=utf-8')
        if (u.hostname === 'raw.githubusercontent.com' && u.pathname.startsWith('/paper-fixtures/newsprint/') && /README\.md$/i.test(u.pathname)) return reply('README', f.readme, 'text/plain; charset=utf-8')
        return new Response('', { status: 404 })
      })
    }
    return { platform: process.platform, arch: process.arch, electron: process.versions.electron,
      chrome: process.versions.chrome, packaged: app.isPackaged, locale: app.getLocale(),
      userDataVerified: app.getPath('userData') === f.profile, sandbox: !app.commandLine.hasSwitch('no-sandbox'),
      appPath: app.getAppPath() }
  }, { ...hosts, viewSize, profile, port: modelFixture.address().port })
  expect(report.runtime.userDataVerified).toBe(true)
  expect(report.runtime.sandbox).toBe(true)
  expect(report.runtime.packaged).toBe(!values['source-app'])
  if (report.runtime.appPath.endsWith('.asar')) report.asarSha256 = await digestFile(report.runtime.appPath)
  delete report.runtime.appPath
  page = await app.firstWindow({ timeout: 25_000 * scale })
  page.setDefaultTimeout(7_500 * scale)
  page.on('pageerror', e => report.errors.push(String(e)))
  report.zoom = await app.evaluate(({ BrowserWindow }, size) => {
    const window = BrowserWindow.getAllWindows()[0]
    window.webContents.setZoomFactor(1)
    window.setContentSize(...size)
    return window.webContents.getZoomFactor()
  }, viewSize)
  expect(report.zoom).toBe(1)
  await expect(view('实时热点')).toBeVisible()
  const blocked = await page.evaluate(() => typeof process === 'undefined' && typeof require === 'undefined')
  expect(blocked).toBe(true)
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio])).toEqual([...viewSize, 1])
  const article = () => page.getByRole('article', { name: '本地正文阅读器' })
  const search = () => page.getByRole('dialog', { name: '全站搜索与快速跳转面板' })

  await check('hot-home', async () => {
    const rail = page.getByRole('complementary', { name: '实时热点列表' })
    const refresh = page.getByRole('button', { name: '立即刷新全网实时热点' })
    await expect(refresh).toBeEnabled({ timeout: 23_000 * scale })
    await refresh.click()
    await expect(rail.locator('[data-list-title]').first()).toBeVisible({ timeout: 25_000 * scale })
    await expect(refresh).toBeEnabled({ timeout: 23_000 * scale })
    await expect(page.getByRole('group', { name: '内容分类过滤' }).locator('[data-category-id]')).toHaveCount(8)
    await expect(rail.getByText(title, { exact: true })).toBeVisible()
    await capture('realtime')
  })
  await check('newsstand', async () => {
    await open('平台与频道')
    await expect(page.getByRole('region', { name: '报摊总览' }).getByText(title, { exact: true }).first()).toBeVisible()
    await capture('channels')
  })
  await check('source-article', async () => {
    const newsstand = page.getByRole('region', { name: '报摊总览' })
    await newsstand.getByText(title, { exact: true }).first().click()
    await expect(page.getByRole('complementary', { name: '频道文章列表' })).toBeVisible()
    await expect(article().locator('h1')).toHaveText(title)
    await expect(article().locator('[data-reader-body]')).toContainText(body)
    await capture('reader')
  })
  if (fontOnly) {
    await check('bundled-cjk', async () => {
      const reader = report.screens.reader
      expect(reader, 'Mixed Han/Latin article did not render').toBeTruthy()
      expect(reader.platformFonts, report.fontProbeError ?? 'CDP font data unavailable').toBeTruthy()
      const bodyFonts = reader.platformFonts['[data-reader-body] p'] ?? []
      expect(bodyFonts.some(font => font.isCustomFont && /Noto Sans SC/i.test(font.familyName)),
        'No bundled Chinese glyphs in the mixed-script paragraph').toBe(true)
      expect(bodyFonts.some(font => font.isCustomFont && /Inter/i.test(font.familyName)),
        'No bundled Inter glyphs in the mixed-script paragraph').toBe(true)
    })
  } else {
    await check('reader-find-and-save', async () => {
      await page.keyboard.press('Control+f')
      const findBar = article().getByRole('search', { name: '文内查找' })
      const find = findBar.getByLabel('在当前正文内查找')
      await find.fill('平江路')
      await expect(findBar.getByText(/1 \/ [1-9]/)).toBeVisible()
      await capture('reader-find')
      await page.keyboard.press('Escape')
      await expect(findBar).toBeHidden()
      await article().getByRole('button', { name: '收藏', exact: true }).click()
      await expect(article().getByRole('button', { name: '取消收藏', exact: true })).toBeVisible()
    })
    await check('global-search', async () => {
      await page.keyboard.press('Control+k')
      await expect(search()).toBeVisible()
      const input = search().getByRole('combobox')
      await expect(input).toBeFocused()
      await search().getByRole('button', { name: '正文', exact: true }).click()
      await input.fill('平江路')
      await expect(search().getByRole('option', { name: new RegExp(title) }).first()).toBeVisible()
      await capture('search')
      await page.keyboard.press('Escape')
      await expect(search()).toBeHidden()
    })
    await check('favorites', async () => {
      await open('关注与收藏')
      await expect(page.getByLabel('关注与收藏内容区')).toBeVisible()
      await page.getByRole('tablist', { name: '关注与收藏切换' }).getByRole('tab', { name: /^收藏文章/ }).click()
      await expect(page.getByText(title, { exact: true }).first()).toBeVisible()
      await capture('favorites')
    })
    await check('github', async () => {
      await open('GitHub 开源')
      const item = page.locator('[data-github-repo="paper-fixtures/newsprint"]')
      await expect(item).toBeVisible()
      await item.click()
      await expect(page.getByText('固定 README 样本', { exact: true })).toBeVisible()
      await capture('github')
    })
    await check('capture-overlay', async () => {
      await page.getByRole('button', { name: '顶栏更多' }).click()
      await capture('top-menu')
      await page.getByRole('menuitem', { name: '导入素材' }).click()
      const capturePanel = page.getByRole('dialog', { name: '导入素材' })
      await expect(capturePanel).toBeVisible()
      await capture('capture')
      await capturePanel.getByLabel('输入或粘贴链接与讨论摘录').fill('使用同一份固定素材对照两个版本的编辑阅读体验。')
      await capturePanel.getByRole('radio', { name: '新建本地热点' }).click()
      await capturePanel.getByLabel('新议题标题').fill('固定对照研判议题')
      await capturePanel.getByRole('button', { name: '仅保存到本地并更新变化' }).click()
      await expect(capturePanel).toBeHidden()
    })
    await check('settings', async () => {
      await page.keyboard.press('Control+,')
      const settings = page.getByRole('region', { name: '设置', exact: true })
      await expect(settings).toBeVisible()
      await settings.getByRole('tab', { name: '版面与排版' }).click()
      await expect(settings.getByRole('radiogroup', { name: '纸面与墨色' }).getByRole('radio')).toHaveCount(4)
      await capture('settings')
      const paper = settings.getByRole('radiogroup', { name: '纸面与墨色' }).getByRole('radio')
      report.themes = []
      for (let i = 0; i < 4; i++) {
        await paper.nth(i).click()
        await expect(paper.nth(i)).toHaveAttribute('aria-checked', 'true')
        const theme = await page.evaluate(() => document.documentElement.dataset.paper)
        report.themes.push(theme)
      }
      expect(new Set(report.themes).size).toBe(4)
      await paper.first().click()
      for (const [tabName, id] of [['阅读与导出', 'reading'], ['模型配置', 'model'], ['信源管理', 'sources'],
        ['快捷键', 'shortcuts'], ['高级与诊断', 'diagnostics']]) {
        const tab = settings.getByRole('tab', { name: tabName })
        await tab.click()
        await expect(tab).toHaveAttribute('aria-selected', 'true')
        await capture('settings-' + id)
      }
      await page.keyboard.press('Escape')
      await expect(settings).toBeHidden()
    })
    await check('ai-shell', async () => {
      await open('AI 研判台')
      await expect(page.getByRole('tab', { name: '多方研判' })).toHaveAttribute('aria-selected', 'true')
      await capture('ai-debate')
      await page.getByRole('tab', { name: '预测复盘' }).click()
      await expect(page.getByRole('tab', { name: '预测复盘' })).toHaveAttribute('aria-selected', 'true')
      await capture('ai-predictions')
    })
    await check('swarm-baseline', async () => {
      const baseUrl = 'http://127.0.0.1:' + modelFixture.address().port + '/v1'
      const topic = await page.evaluate(async () => (await window.glassNewsDesktop.backendListClusters({ offset: 0, limit: 1000 }))
        .find(row => row.headline === '固定对照研判议题')?.id)
      expect(topic).toBeTruthy()
      expect(await page.evaluate(async baseUrl => {
        const api = window.glassNewsDesktop, current = await api.getSettings()
        if (!current) return false
        return api.saveSettings({ ...current, byok: { ...current.byok,
          providers: current.byok.providers.map(p => p.id === 'ollama-local' ? { ...p, enabled: true, baseUrl } : p),
          slots: { ...current.byok.slots, swarmAgentModel: { providerId: 'ollama-local', model: 'qwen4' } },
          swarmTokenBudget: 30_000 } })
      }, baseUrl)).toBe(true)
      await page.reload()
      await open('AI 研判台')
      await page.getByRole('tab', { name: '趋势推演' }).click()
      await page.getByLabel('当前研判议题').selectOption(topic)
      await expect(page.getByText('还没有这条议题的推演记录')).toBeVisible()
      await capture('swarm-empty')
      await page.getByRole('button', { name: /开始基准推演/ }).first().click()
      await expect.poll(() => page.evaluate(async id => (await window.glassNewsDesktop.swarmRuns(id))
        .some(run => run.status === 'completed'), topic), { timeout: 30_000 * scale }).toBe(true)
      await expect(page.getByText('各群体讨论占比与态度')).toBeVisible()
      await expect(page.getByText('模拟推演 · 非真实发言').first()).toBeVisible()
      await capture('swarm')
      expect(report.mockCalls).toBeGreaterThan(0)
    })
  }
  report.fixtureRequests = await app.evaluate(() => globalThis.glassNewsQaRequests)
  const child = app.process()
  await page.getByRole('button', { name: '关闭窗口', exact: true }).click()
  await expect.poll(() => child.exitCode).toBe(0)
  report.exitCode = child.exitCode
} catch (error) {
  report.fatal = String(error.stack ?? error).replaceAll(profile, '<profile>')
  console.error(report.fatal)
} finally {
  await app?.close().catch(() => {})
  modelFixture.close()
  report.passed = !report.fatal && report.errors.length === 0 && report.exitCode === 0 &&
    report.checks.length === (fontOnly ? 4 : 11) && report.checks.every(row => row.status === 'pass')
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
  if (!report.passed) process.exitCode = 1
}
