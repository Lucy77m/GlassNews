import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DESKTOP_SCHEMA_VERSION } from './helpers/schema-version'

const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8m4AAAAASUVORK5CYII=',
  'base64',
)

const ADAPTERS = [
  'cls', 'thepaper', 'zhihu', 'weibo', 'baidu', 'toutiao', 'bilibili', 'douyin', 'ithome', 'sspai',
  'juejin', 'qbitai', 'aibase', 'wallstreetcn', 'qqnews', 'netease', 'kr36', 'jin10', 'gelonghui',
  'eastmoney', 'ifeng', 'chinanews', 'v2ex', 'geekpark', 'tieba', 'dongqiudi', 'hupu', 'smzdm',
  'googletrends', 'hn', 'github', 'producthunt', 'anthropic',
]
const PLATFORMS = ['weibo', 'zhihu', 'bilibili', 'cls', 'x', 'reddit', 'hn', 'rss']

const RECIPE_ORIGIN = 'https://sspai.com'
const CUSTOM_ORIGIN = 'https://r33-custom.example.org'
const FAIL_ORIGIN = 'https://r33-fail.example.org'

const RECIPE_URL = `${RECIPE_ORIGIN}/post/r33-recipe-demo`
const RECIPE_IMG_URL = `${RECIPE_ORIGIN}/assets/demo.png`
const CUSTOM_URL = `${CUSTOM_ORIGIN}/custom-article`
const WEB_PAGE_URL = `${CUSTOM_ORIGIN}/web-page`
const FAIL_URL = `${FAIL_ORIGIN}/fail-article`

const RECIPE_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>少数派配方离线样本</title></head><body>
  <div class="cookie-banner"><p>Cookie 隐私提示：本弹窗噪声文本绝对不应作为正文抽取输出。</p></div>
  <main>
    <h1>少数派配方与懒加载图实测</h1>
    <div class="article-body">
      <p>第一段配方正文：GlassNews 通过内置声明式站点配方直接定位少数派文章主体，完整保留段落与内嵌图片内容，不被侧边推荐与底栏交互污染。</p>
      <figure><img alt="懒加载测试图" data-src="${RECIPE_IMG_URL}" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" /></figure>
      <p>第二段配方正文：懒加载图片属性 data-src 经过公网安全校验后已自动归一为 src，并经由桌面端图片代理安全展示在纯净阅读器中。</p>
    </div>
    <div class="article-actions"><p>点赞收藏投币噪声区块</p></div>
  </main>
</body></html>`

const CUSTOM_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>自定义选择器离线样本</title></head><body>
  <main>
    <h1>自定义单域名选择器实测页面</h1>
    <article class="post-article">
      <p>默认自动抽取第一段：这是页面默认正文容器中的常规新闻段落，包含完整背景与事实细节，用来让默认自动抽取算法优先选中本区域。</p>
      <p>默认自动抽取第二段：在未配置单域名规则时，阅读器会展示这一段默认正文，并在清除单域名规则后重新回到本段内容。</p>
      <p>默认自动抽取第三段：多段结构确保默认自动抽取稳定命中主文区域，不会误抽下方附加说明块。</p>
    </article>
    <div class="meta-box r33-custom-target">
      <p>自定义选择器命中第一段：这是单域名规则精准提取的专属正文段落，验证保存后立即刷新。</p>
      <p>自定义选择器命中第二段：规则可随时在阅读器更多菜单中一键清除并恢复默认抽取。</p>
    </div>
  </main>
</body></html>`

const WEB_PAGE_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>R33 原貌网页样本</title></head><body>
  <main><h1>R33 原貌网页实窗样本</h1><p>用于验证轻负载模式下原貌网页空闲 15 秒释放进程与重开恢复。</p></main>
</body></html>`

type OpticsProbe = {
  draws: number
  mouse: { x: number; y: number; trusted: boolean; onGlass: boolean }[]
  recordingInput: boolean
  restore: () => void
}
type OpticsWindow = Window & { __r33Optics?: OpticsProbe }

function writeOfflineSettings(profile: string) {
  writeFileSync(join(profile, 'settings.json'), JSON.stringify({
    appearance: {
      language: 'zh-CN',
      followSystemDark: false,
      paperTheme: 'studio-white',
      motion: 'full',
      sidebarDefault: 'expanded',
      rightRailDefault: 'expanded',
      startupView: 'realtime',
      uiScale: 100,
    },
    desktop: { closeBehavior: 'quit', lowLoadMode: false },
    reading: {
      frontPageDefault: 'article',
      onboardingDismissed: true,
      autoWebViewOnFallback: false,
      calmMode: false,
      customSiteSelectors: {},
    },
    translation: {
      engineMigrationVersion: 1,
      engine: 'free-direct',
      targetLang: 'zh-CN',
      displayMode: 'original',
      style: 'editorial',
      autoTranslateOnOpen: false,
      autoTranslateListTitles: false,
    },
    sources: {
      rssCatalogVersion: 5,
      networkMode: 'cn-direct',
      enabledAdapters: Object.fromEntries(ADAPTERS.map((id) => [id, false])),
      enabledPlatforms: Object.fromEntries(PLATFORMS.map((id) => [id, false])),
      cnRssPresets: [],
      globalRssPresets: [],
      customRssUrls: [],
      enabledSourcePacks: {},
    },
    updates: { autoCheckOnStartup: false },
  }), 'utf8')
}

function seedFixtureDb(profile: string) {
  const db = new DatabaseSync(join(profile, 'glassnews.db'))
  try {
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; BEGIN IMMEDIATE')
    const now = Date.now()
    const topicStmt = db.prepare(
      "INSERT INTO topics (id,headline,neutral_summary,tags_json,category,heat_index,temperature_gap_score,temperature_gap_label,sparkline_json,updated_at) VALUES (?,?,?,'[]','tech',?,0,'','[8,14,22]',?)",
    )
    const sourceStmt = db.prepare(`INSERT INTO sources
      (id,url,platform,region,title,excerpt,published_at,captured_at,content_hash,raw_payload,sentiment,time_basis,source_label,article_cached,network_tier,source_rank,consecutive_runs,rank_delta)
      VALUES (?,?,?,'cn',?,?,?,?,?,'{}','neutral','source-published',?,0,'cn-direct',?,?,?)`)
    const linkStmt = db.prepare('INSERT INTO topic_sources (topic_id,source_id) VALUES (?,?)')
    const provStmt = db.prepare(
      "INSERT INTO source_provenance (source_id,shingle_sig,reprint_group_key,is_reprint,provenance_kind,rumor_signal,computed_at) VALUES (?,?,'',0,'earliest_observed','none',?)",
    )

    const items = [
      { id: 'r33-topic-recipe', srcId: 'r33-src-recipe', title: 'R33 样本一：少数派配方与懒加载图', url: RECIPE_URL, heat: 88, rank: 1, runs: 5, delta: 7 },
      { id: 'r33-topic-custom', srcId: 'r33-src-custom', title: 'R33 样本二：单域名自定义选择器', url: CUSTOM_URL, heat: 81, rank: 2, runs: 3, delta: 4 },
      { id: 'r33-topic-fail', srcId: 'r33-src-fail', title: 'R33 样本三：抽取失败卡片直达按钮', url: FAIL_URL, heat: 74, rank: 3, runs: 2, delta: 2 },
    ]
    for (const [idx, item] of items.entries()) {
      const ts = new Date(now - (idx + 1) * 60_000).toISOString()
      topicStmt.run(item.id, item.title, `${item.title}摘要`, item.heat, ts)
      sourceStmt.run(
        item.srcId, item.url, 'sspai', item.title, `${item.title}摘要`,
        ts, ts, `hash-${item.srcId}`, 'R33 离线夹具', item.rank, item.runs, item.delta,
      )
      linkStmt.run(item.id, item.srcId)
      provStmt.run(item.srcId, (idx + 1).toString(16).padStart(16, '0'), ts)
    }
    db.exec('COMMIT')
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);')
  } finally {
    db.close()
  }
}

async function launchIsolated(profile: string, loopback: string): Promise<{ app: ElectronApplication; page: Page; consoleErrors: string[]; pageErrors: string[] }> {
  const cwd = process.cwd()
  if (/^[a-z]:/.test(cwd)) {
    process.chdir(cwd[0].toUpperCase() + cwd.slice(1))
  }
  const env: Record<string, string> = {
    ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string')),
    GLASSNEWS_DISABLE_TRAY: '1',
    GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1',
    GLASSNEWS_DISABLE_SHELL_SHORTCUT: '1',
    PLAYWRIGHT_TEST: '1',
  }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_RENDERER_URL
  delete env.ELECTRON_USER_DATA_DIR

  const app = await electron.launch({
    locale: 'zh-CN',
    chromiumSandbox: process.platform === 'linux',
    env,
    timeout: 45_000,
    args: [
      '.',
      `--user-data-dir=${profile}`,
      '--disable-background-networking',
      '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
    ],
  })

  await app.evaluate(async ({ app: electronApp, session }, args) => {
    await electronApp.whenReady()
    const allowed = new Map<string, string>([
      [`${args.recipeOrigin}/post/r33-recipe-demo`, '/post/r33-recipe-demo'],
      [`${args.recipeOrigin}/assets/demo.png`, '/assets/demo.png'],
      [`${args.customOrigin}/custom-article`, '/custom-article'],
      [`${args.customOrigin}/web-page`, '/web-page'],
      [`${args.failOrigin}/fail-article`, '/fail-article'],
    ])
    for (const ses of [
      session.defaultSession,
      session.fromPartition('glassnews-net'),
      session.fromPartition('glassnews-direct'),
      session.fromPartition('persist:reader-web'),
    ]) {
      for (const scheme of ['http', 'https']) {
        ses.protocol.handle(scheme, (request) => {
          const url = new URL(request.url)
          const key = `${url.origin}${url.pathname}`
          const mapped = allowed.get(key)
          if (!mapped || request.method !== 'GET') {
            return new Response('', { status: 404 })
          }
          return fetch(`${args.loopback}${mapped}`, { redirect: 'error' })
        })
      }
    }
  }, { recipeOrigin: RECIPE_ORIGIN, customOrigin: CUSTOM_ORIGIN, failOrigin: FAIL_ORIGIN, loopback })

  const page = await app.firstWindow({ timeout: 45_000 })
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => {
    pageErrors.push(String(err))
  })
  await expect(page.getByRole('navigation', { name: '核心视图' })).toBeVisible({ timeout: 25_000 })
  return { app, page, consoleErrors, pageErrors }
}

async function verifyOpticsGuard(page: Page) {
  const glassCount = await page.locator('[data-glass-host]').count()
  expect(glassCount).toBeLessThanOrEqual(8)

  const path = await page.evaluate(() => {
    const main = document.querySelector('[data-workspace-main]')
    if (!main) throw new Error('Missing [data-workspace-main]')
    const bounds = main.getBoundingClientRect()
    const clips = [...document.querySelectorAll('[data-glass-host]')].map((el) => el.getBoundingClientRect())
    const left = Math.ceil(Math.max(2, bounds.left + 20))
    const top = Math.ceil(Math.max(2, bounds.top + 20))
    const right = Math.floor(Math.min(innerWidth - 2, bounds.right - 20))
    const bottom = Math.floor(Math.min(innerHeight - 2, bounds.bottom - 20))
    for (const part of [0.75, 0.65, 0.55, 0.85, 0.45]) {
      const y = Math.round(top + (bottom - top) * part)
      for (let x = left; x + 70 <= right; x += 24) {
        const sweep = Array.from({ length: 10 }, (_, idx) => ({ x: x + idx * 7, y }))
        if (sweep.every((pt) => {
          const hit = document.elementFromPoint(pt.x, pt.y)
          return hit && main.contains(hit) &&
            !hit.closest('[data-glass-host],button,a,input,textarea,select,[role="button"],[role="menuitem"]') &&
            clips.every((r) => pt.x < r.left || pt.x >= r.right || pt.y < r.top || pt.y >= r.bottom)
        })) return sweep
      }
    }
    throw new Error('Could not find non-glass pointer path')
  })

  await page.mouse.move(path[0].x, path[0].y)
  await page.evaluate(() => {
    const browser = window as OpticsWindow
    const proto = WebGL2RenderingContext.prototype
    const names = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'] as const
    const originals = names.map((name) => ({ name, method: proto[name], descriptor: Object.getOwnPropertyDescriptor(proto, name) }))
    const onMouse = (event: MouseEvent) => {
      if (!probe.recordingInput) return
      probe.mouse.push({
        x: event.clientX,
        y: event.clientY,
        trusted: event.isTrusted,
        onGlass: event.target instanceof Element && Boolean(event.target.closest('[data-glass-host]')),
      })
    }
    const probe: OpticsProbe = {
      draws: 0,
      mouse: [],
      recordingInput: false,
      restore: () => {
        for (const { name, descriptor } of originals) {
          if (descriptor) Object.defineProperty(proto, name, descriptor)
        }
        window.removeEventListener('mousemove', onMouse, true)
        delete browser.__r33Optics
      },
    }
    browser.__r33Optics = probe
    window.addEventListener('mousemove', onMouse, true)
    for (const { name, method, descriptor } of originals) {
      Object.defineProperty(proto, name, {
        ...descriptor,
        configurable: true,
        value(this: WebGL2RenderingContext, ...args: unknown[]) {
          probe.draws += 1
          return Reflect.apply(method, this, args)
        },
      })
    }
  })

  try {
    const settleInfo = await page.evaluate(async () => {
      const probe = (window as OpticsWindow).__r33Optics!
      const deadline = performance.now() + 6_000
      let quiet = 24
      let last = probe.draws
      let rafCount = 0
      while (quiet > 0 && performance.now() < deadline) {
        await new Promise(requestAnimationFrame)
        rafCount += 1
        quiet = last === probe.draws ? quiet - 1 : 24
        last = probe.draws
      }
      const totalDraws = probe.draws
      probe.draws = 0
      return { settled: quiet === 0, quiet, totalDraws, rafCount }
    })
    expect(settleInfo.settled, `WebGL2 failed to settle: ${JSON.stringify(settleInfo)}`).toBe(true)

    const idleDraws = await page.evaluate(async () => {
      const probe = (window as OpticsWindow).__r33Optics!
      for (let i = 0; i < 24; i += 1) await new Promise(requestAnimationFrame)
      const count = probe.draws
      probe.draws = 0
      probe.recordingInput = true
      return count
    })
    expect(idleDraws).toBe(0)

    for (const pt of path.slice(1)) {
      await page.mouse.move(pt.x, pt.y)
      await page.evaluate(() => new Promise(requestAnimationFrame))
    }
    const moveResult = await page.evaluate(async () => {
      const probe = (window as OpticsWindow).__r33Optics!
      for (let i = 0; i < 24; i += 1) await new Promise(requestAnimationFrame)
      return { draws: probe.draws, mouseCount: probe.mouse.length, allSafe: probe.mouse.every((m) => m.trusted && !m.onGlass) }
    })
    expect(moveResult.mouseCount).toBeGreaterThanOrEqual(path.length - 1)
    expect(moveResult.allSafe).toBe(true)
    expect(moveResult.draws).toBe(0)
  } finally {
    await page.evaluate(() => (window as OpticsWindow).__r33Optics?.restore())
  }
}

test('R33 W4 · extraction recipes, custom selector, webview reclaim, low-load and calm mode', async () => {
  test.setTimeout(120_000)

  const server = createServer((req, res) => {
    if (req.url === '/post/r33-recipe-demo') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(RECIPE_HTML)
      return
    }
    if (req.url === '/assets/demo.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(ONE_PIXEL_PNG)
      return
    }
    if (req.url === '/custom-article') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(CUSTOM_HTML)
      return
    }
    if (req.url === '/web-page') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(WEB_PAGE_HTML)
      return
    }
    if (req.url === '/fail-article') {
      res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end('<html><body><p>Service unavailable</p></body></html>')
      return
    }
    res.writeHead(404)
    res.end()
  })

  const profile = mkdtempSync(join(tmpdir(), 'gn-r33-e2e-'))
  writeOfflineSettings(profile)

  await new Promise<void>((done, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', done)
  })
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind local fixture server')
  const loopback = `http://127.0.0.1:${addr.port}`

  let app: ElectronApplication | undefined
  try {
    // Step 0: Boot once to migrate DB to v24, then seed synthetic offline topics cleanly.
    {
      const boot = await launchIsolated(profile, loopback)
      app = boot.app
      const schemaVersion = await boot.page.evaluate(async () => (await window.glassNewsDesktop.storageGetStats()).schemaVersion)
      expect(schemaVersion).toBe(DESKTOP_SCHEMA_VERSION)
      await app.close()
      app = undefined
    }
    seedFixtureDb(profile)

    // Session 1: verify extraction recipes, failure card, custom selector, webview reclaim, low-load & calm mode
    const first = await launchIsolated(profile, loopback)
    app = first.app
    const { page } = first

    // Add a valid watched topic + unread change so sidebar watching badge (1) is visible before calm mode.
    await page.evaluate(async () => {
      const now = new Date().toISOString()
      const current = await window.glassNewsDesktop.getWorkspace()
      await window.glassNewsDesktop.saveWorkspace({
        version: 1,
        updatedAt: now,
        trackings: {
          ...(current?.trackings ?? {}),
          'r33-topic-recipe': {
            topicId: 'r33-topic-recipe',
            status: 'watching',
            pinned: false,
            createdAt: now,
            lastChangedAt: now,
          },
        },
        snapshots: current?.snapshots ?? [],
        changes: [
          ...(current?.changes ?? []),
          {
            id: 'r33-chg-1',
            topicId: 'r33-topic-recipe',
            fromSnapshotId: 'r33-snap-1',
            toSnapshotId: 'r33-snap-2',
            kind: 'volume_shift',
            summary: '测试未读变化',
            sourceIds: ['r33-src-recipe'],
            evidenceQuality: 'anchored',
            createdAt: now,
          },
        ],
        capsules: current?.capsules ?? [],
        customClusters: current?.customClusters ?? [],
        appendedSourcesByCluster: current?.appendedSourcesByCluster ?? {},
        clusterOverrides: current?.clusterOverrides ?? {},
        demoRefreshStepByCluster: current?.demoRefreshStepByCluster ?? {},
        savedArticles: current?.savedArticles ?? [],
      })
    })
    await page.reload()
    await expect(page.getByRole('navigation', { name: '核心视图' })).toBeVisible({ timeout: 25_000 })

    // 1. Site recipe + lazy-loaded image restoration
    const recipeRow = page.locator('[data-pulse-key-row="r33-topic-recipe"]')
    await expect(recipeRow).toBeVisible({ timeout: 15_000 })
    await recipeRow.click()
    const reader = page.locator('article[aria-label="本地正文阅读器"]')
    await expect(reader).toContainText('第一段配方正文', { timeout: 20_000 })
    await expect(reader).toContainText('第二段配方正文')
    await expect(reader).not.toContainText('Cookie 隐私提示')
    await expect(reader).not.toContainText('点赞收藏投币噪声区块')
    await expect(reader.locator('img[alt="懒加载测试图"]')).toBeVisible({ timeout: 10_000 })

    // 2. Failure card direct action buttons
    await page.locator('[data-pulse-key-row="r33-topic-fail"]').click()
    await expect(reader.getByRole('button', { name: '切换原貌网页', exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(reader.getByRole('button', { name: '重试抽取', exact: true })).toBeVisible()
    await expect(reader.getByRole('button', { name: '在浏览器打开原文', exact: true })).toBeVisible()
    await expect(reader.getByRole('button', { name: '配置本站正文选择器', exact: true })).toBeVisible()

    // Verify modal opens from failure card and closes on Esc
    await reader.getByRole('button', { name: '配置本站正文选择器', exact: true }).click()
    const selectorDialog = page.getByRole('dialog', { name: '配置本站正文选择器' })
    await expect(selectorDialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(selectorDialog).toHaveCount(0)

    // 3. Custom selector save -> immediate refresh -> clear -> restore default
    await page.locator('[data-pulse-key-row="r33-topic-custom"]').click()
    await expect(reader).toContainText('默认自动抽取第一段', { timeout: 15_000 })

    const moreBtn = reader.getByRole('button', { name: '阅读更多', exact: true })
    await moreBtn.click()
    await page.getByRole('menuitemradio', { name: '配置本站正文选择器' }).click()
    await expect(selectorDialog).toBeVisible()
    const input = selectorDialog.locator('input')
    await input.fill('invalid$$$selector')
    await expect(selectorDialog.getByRole('status')).toContainText('CSS 选择器')
    await expect(selectorDialog.getByRole('button', { name: '保存', exact: true })).toBeDisabled()
    await input.fill('.r33-custom-target')
    await expect(selectorDialog.getByRole('button', { name: '保存', exact: true })).toBeEnabled()
    await selectorDialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(selectorDialog).toHaveCount(0)

    await expect(reader).toContainText('自定义选择器命中第一段', { timeout: 15_000 })
    await expect(reader).not.toContainText('默认自动抽取第一段')

    await moreBtn.click()
    await page.getByRole('menuitem', { name: '清除本站规则' }).click()
    await expect(reader).toContainText('默认自动抽取第一段', { timeout: 15_000 })

    // 4. Verify normal (non-calm) noise indicators exist before enabling calm mode
    await page.locator('[data-pulse-key-row="r33-topic-recipe"]').click()
    await expect(reader).toContainText('88/100', { timeout: 10_000 })
    const nav = page.getByRole('navigation', { name: '核心视图' })
    const watchlistNavBtn = nav.getByRole('button', { name: /关注与收藏/ })
    await expect(watchlistNavBtn).toContainText('1')
    const categoryGroup = page.getByRole('group', { name: '内容分类过滤' })
    await expect(categoryGroup.getByRole('button', { name: /科技与数码/ }).first()).toContainText('3')
    const wireMetaBefore = await page.locator('[data-pulse-key-row="r33-topic-recipe"] span[title]').first().getAttribute('title')
    expect(wireMetaBefore ?? '').toMatch(/^01/)

    // 5. Enable Low Load Mode & Calm Reading Mode via Settings UI
    await page.getByRole('button', { name: /^设置/ }).click()
    const settingsRegion = page.getByRole('region', { name: '设置', exact: true })
    await expect(settingsRegion).toBeVisible({ timeout: 10_000 })

    // Reading section -> calm mode toggle
    await settingsRegion.getByRole('tab', { name: /阅读/ }).or(settingsRegion.getByRole('button', { name: /阅读/ })).first().click()
    const calmToggle = settingsRegion.getByRole('switch', { name: '冷静阅读模式' })
    await expect(calmToggle).toBeVisible({ timeout: 10_000 })
    await calmToggle.click()
    await expect(calmToggle).toHaveAttribute('aria-checked', 'true')

    // Diagnostics section -> low load mode toggle
    await settingsRegion.getByRole('tab', { name: /诊断/ }).or(settingsRegion.getByRole('button', { name: /诊断/ })).first().click()
    const lowLoadToggle = settingsRegion.getByRole('switch', { name: '轻负载模式' })
    await expect(lowLoadToggle).toBeVisible({ timeout: 10_000 })
    await lowLoadToggle.click()
    await expect(lowLoadToggle).toHaveAttribute('aria-checked', 'true')

    await page.keyboard.press('Escape')
    await expect(settingsRegion).toHaveCount(0, { timeout: 10_000 })
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'off')

    // Calm mode hides all 4 count/heat elements while preserving unread filter
    await expect(watchlistNavBtn).not.toContainText('1')
    await expect(categoryGroup.getByRole('button', { name: /科技与数码/ }).first()).not.toContainText('3')
    await expect(reader).not.toContainText('88/100')
    await expect(page.getByRole('button', { name: /^仅看未读/ })).toBeVisible()
    const wireMetaCalm = await page.locator('[data-pulse-key-row="r33-topic-recipe"] span[title]').first().getAttribute('title')
    expect(wireMetaCalm ?? '').not.toMatch(/^01/)
    expect(wireMetaCalm ?? '').not.toContain('↑7')

    // 6. WebContentsView idle reclamation (15s under lowLoadMode) + clean recovery on reopen
    const countGuestViews = () => app!.evaluate(({ webContents }) =>
      webContents.getAllWebContents().filter((wc) => wc.getURL() === 'about:blank' || wc.getURL().startsWith('https://r33-custom.example.org')).length,
    )
    const openRes = await page.evaluate(async (url) =>
      window.glassNewsDesktop.readerWebOpen!(url, { x: 300, y: 140, width: 640, height: 420 }), WEB_PAGE_URL)
    expect(openRes.visible).toBe(true)
    expect(openRes.error).toBeUndefined()
    await expect.poll(countGuestViews, { timeout: 8_000 }).toBeGreaterThanOrEqual(1)

    await page.evaluate(() => window.glassNewsDesktop.readerWebClose!())
    // Low-load mode idle timeout is 15_000 ms; poll up to 22s to verify actual process reclamation
    await expect.poll(countGuestViews, { timeout: 22_000, intervals: [500] }).toBe(0)

    const reopenRes = await page.evaluate(async (url) =>
      window.glassNewsDesktop.readerWebOpen!(url, { x: 300, y: 140, width: 640, height: 420 }), WEB_PAGE_URL)
    expect(reopenRes.visible).toBe(true)
    expect(reopenRes.url).toBe(WEB_PAGE_URL)
    expect(reopenRes.error).toBeUndefined()
    await expect.poll(countGuestViews, { timeout: 8_000 }).toBeGreaterThanOrEqual(1)
    await page.evaluate(() => window.glassNewsDesktop.readerWebClose!())

    // 7. Optics & WebGL2 zero-draw check (idle & non-glass mousemove)
    await verifyOpticsGuard(page)
    expect(first.consoleErrors).toEqual([])
    expect(first.pageErrors).toEqual([])

    await app.close()
    app = undefined

    // Session 2: Restart persistence for low-load mode and calm reading mode + Ctrl+K restore
    const second = await launchIsolated(profile, loopback)
    app = second.app
    const page2 = second.page

    await expect(page2.locator('html')).toHaveAttribute('data-motion', 'off', { timeout: 10_000 })
    const persisted = await page2.evaluate(async () => window.glassNewsDesktop.getSettings())
    expect((persisted as { desktop?: { lowLoadMode?: boolean } })?.desktop?.lowLoadMode).toBe(true)
    expect((persisted as { reading?: { calmMode?: boolean } })?.reading?.calmMode).toBe(true)

    await page2.locator('[data-pulse-key-row="r33-topic-recipe"]').click()
    const reader2 = page2.locator('article[aria-label="本地正文阅读器"]')
    await expect(reader2).toContainText('第一段配方正文', { timeout: 15_000 })
    await expect(reader2).not.toContainText('88/100')

    // Toggle calm mode OFF via Ctrl+K palette and verify counts/heat restore
    await page2.keyboard.press('Control+k')
    const palette = page2.getByRole('dialog').first()
    await expect(palette).toBeVisible({ timeout: 10_000 })
    await palette.locator('input').first().fill('冷静阅读')
    await palette.getByText('关闭冷静阅读模式', { exact: false }).first().click()

    await expect(reader2).toContainText('88/100', { timeout: 10_000 })
    const restoredMeta = await page2.locator('[data-pulse-key-row="r33-topic-recipe"] span[title]').first().getAttribute('title')
    expect(restoredMeta ?? '').toMatch(/^01/)

    await verifyOpticsGuard(page2)
    expect(second.consoleErrors).toEqual([])
    expect(second.pageErrors).toEqual([])
  } finally {
    if (app) await app.close().catch(() => {})
    await new Promise<void>((done) => server.close(() => done()))
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
