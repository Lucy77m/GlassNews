import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, normalize } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { GlassNewsDesktopApi } from '../src/env'

type FixtureWindow = Window & { glassNewsDesktop?: GlassNewsDesktopApi }

const ARTICLE_A_URL = 'https://www.cls.cn/detail/r22-a'
const ARTICLE_A_TITLE = 'R22 E2E 评论精读文章'
const ARTICLE_B_URL = 'https://weibo.com/glassnews/r22-b'
const ARTICLE_B_TITLE = 'R22 E2E 登录墙文章'
const SOLIDOT_URL = 'https://www.solidot.org/index.rss'
const FOLDER_NAME = 'R22 实测夹'
const PROFILE_PREFIX = 'gn-r22-e2e-'
const ORIGINAL_WEB_HTML = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>R22 原貌滚动夹具</title><body>' +
  '<h1>R22 原貌滚动夹具</h1>' + Array.from({ length: 100 }, (_, i) => `<p>仅供离线滚动实测的第 ${i + 1} 段。</p>`).join('') + '</body></html>'

const ADAPTER_IDS = [
  'cls', 'thepaper', 'zhihu', 'weibo', 'baidu', 'toutiao', 'bilibili', 'douyin', 'ithome', 'sspai',
  'juejin', 'qbitai', 'aibase', 'wallstreetcn', 'qqnews', 'netease', 'kr36', 'jin10', 'gelonghui',
  'eastmoney', 'ifeng', 'chinanews', 'v2ex', 'geekpark', 'tieba', 'dongqiudi', 'hupu', 'smzdm',
  'googletrends', 'hn', 'github', 'producthunt', 'anthropic',
]

const articleCacheHash = (url: string) => createHash('sha256').update(url).digest('hex').slice(0, 24)

function writeOfflineSettings(dir: string): void {
  const enabledAdapters = Object.fromEntries(ADAPTER_IDS.map((id) => [id, false]))
  writeFileSync(
    join(dir, 'settings.json'),
    JSON.stringify({
      appearance: { language: 'zh-CN' },
      translation: { autoTranslateOnOpen: false, autoTranslateListTitles: false },
      sources: {
        // v4 would re-add the default public feeds when the current app migrates it.
        rssCatalogVersion: 5,
        networkMode: 'cn-direct',
        enabledAdapters,
        enabledPlatforms: { weibo: false, zhihu: false, bilibili: false, cls: false, x: false, reddit: false, hn: false, rss: false },
        cnRssPresets: [],
        globalRssPresets: [],
        customRssUrls: [],
        enabledSourcePacks: {},
      },
      updates: { autoCheckOnStartup: false },
    }),
    'utf8',
  )
}

function seedR22Corpus(dir: string): void {
  const db = new DatabaseSync(join(dir, 'glassnews.db'))
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()

    const insertTopic = db.prepare(`
      INSERT OR REPLACE INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      VALUES (?, ?, ?, '[]', ?, ?, 0, '', ?, ?)
    `)
    insertTopic.run('r22-e2e-topic-a', ARTICLE_A_TITLE, '用于验证长正文滚动回顶与外部公开评论缓存的本地精读文章', 'tech', 99, JSON.stringify([88, 94, 99]), nowIso)
    insertTopic.run('r22-e2e-topic-b', ARTICLE_B_TITLE, '用于验证登录墙诚实降级的本地精读文章', 'society', 98, JSON.stringify([90, 95, 98]), nowIso)
    for (let i = 0; i < 28; i += 1) {
      const suffix = String(i + 1).padStart(2, '0')
      const updatedIso = new Date(nowMs - (i + 1) * 60_000).toISOString()
      insertTopic.run(
        `r22-e2e-topic-roll-${suffix}`,
        `R22 E2E 滚动占位热点 ${suffix}`,
        `用于撑高实时热点列表滚动高度的本地占位热点 ${suffix}`,
        'tech',
        90 - i,
        JSON.stringify([60, 70, 80]),
        updatedIso,
      )
    }

    const insertSource = db.prepare(`
      INSERT OR REPLACE INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label, category, article_cached, audio_url, audio_mime, audio_duration_sec)
      VALUES (?, ?, ?, 'cn', ?, ?, ?, ?, ?, '{}', 'neutral', 'source-published', ?, ?, ?, NULL, NULL, 0)
    `)
    insertSource.run('r22-e2e-src-a', ARTICLE_A_URL, 'cls', ARTICLE_A_TITLE, '本地精读文章摘要，用于验证滚动回顶与外部评论交互。', nowIso, nowIso, 'h-r22-a', '财联社', 'tech', 1)
    insertSource.run('r22-e2e-src-b', ARTICLE_B_URL, 'weibo', ARTICLE_B_TITLE, '本地精读文章摘要，用于验证微博登录墙诚实降级。', nowIso, nowIso, 'h-r22-b', '微博', 'society', 1)
    db.prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('r22-e2e-topic-a', 'r22-e2e-src-a')
    db.prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('r22-e2e-topic-b', 'r22-e2e-src-b')
    for (let i = 0; i < 28; i += 1) {
      const suffix = String(i + 1).padStart(2, '0')
      const updatedIso = new Date(nowMs - (i + 1) * 60_000).toISOString()
      insertSource.run(
        `r22-e2e-src-roll-${suffix}`,
        `https://news.example.com/r22-roll-${suffix}`,
        'rss',
        `R22 E2E 滚动占位热点 ${suffix}`,
        `占位摘要 ${suffix}`,
        updatedIso,
        updatedIso,
        `h-r22-roll-${suffix}`,
        '占位源',
        'tech',
        0,
      )
      db.prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run(
        `r22-e2e-topic-roll-${suffix}`,
        `r22-e2e-src-roll-${suffix}`,
      )
    }

    const insertArticle = db.prepare(`
      INSERT OR REPLACE INTO article_cache(url_hash, url, title, byline, site_name, published_at, blocks_json, plain_text, excerpt, status, content_source, error_message, fetched_at)
      VALUES (?, ?, ?, 'E2E 记者', ?, ?, ?, ?, ?, 'ok', 'readability', NULL, ?)
    `)
    const blocksA = [
      { type: 'heading', level: 2, text: 'R22 E2E 长文滚动验证' },
      ...Array.from({ length: 64 }, (_, index) => ({
        type: 'paragraph',
        text: `第 ${String(index + 1).padStart(2, '0')} 段：用于验证本地正文阅读器长列表滚动回顶、阅读进度环与回到原位交互的测试正文内容。`,
      })),
    ]
    insertArticle.run(
      articleCacheHash(ARTICLE_A_URL),
      ARTICLE_A_URL,
      ARTICLE_A_TITLE,
      '财联社',
      nowIso,
      JSON.stringify(blocksA),
      blocksA.map((block) => block.text).join('\n'),
      '本地精读文章摘要',
      nowIso,
    )
    const blocksB = [
      { type: 'paragraph', text: '微博文章正文第一段：该平台评论需要登录后才能查看。' },
      { type: 'paragraph', text: '微博文章正文第二段：GlassNews 不读取 Cookie，也不绕过任何登录墙。' },
    ]
    insertArticle.run(
      articleCacheHash(ARTICLE_B_URL),
      ARTICLE_B_URL,
      ARTICLE_B_TITLE,
      '微博',
      nowIso,
      JSON.stringify(blocksB),
      blocksB.map((block) => block.text).join('\n'),
      '本地精读文章摘要',
      nowIso,
    )

    const comments = [
      {
        id: 'hackernews:102',
        platform: 'hackernews',
        platformLabel: 'Hacker News',
        externalId: '102',
        author: 'alice',
        authorUrl: 'https://news.ycombinator.com/user?id=alice',
        body: '本地缓存热门评论：良率数据仍需交叉核对。',
        publishedAt: new Date(nowMs - 2 * 3_600_000).toISOString(),
        likeCount: 20,
        replyCount: 0,
        depth: 0,
        url: 'https://news.ycombinator.com/item?id=102',
      },
      {
        id: 'hackernews:101',
        platform: 'hackernews',
        platformLabel: 'Hacker News',
        externalId: '101',
        author: 'bob',
        authorUrl: 'https://news.ycombinator.com/user?id=bob',
        body: '最新评论：参考供应链公告。',
        publishedAt: new Date(nowMs - 5 * 60_000).toISOString(),
        likeCount: 5,
        replyCount: 1,
        depth: 0,
        url: 'https://news.ycombinator.com/item?id=101',
      },
      {
        id: 'hackernews:103',
        platform: 'hackernews',
        platformLabel: 'Hacker News',
        externalId: '103',
        parentId: 'hackernews:101',
        author: 'carol',
        authorUrl: 'https://news.ycombinator.com/user?id=carol',
        body: '楼中楼回复：同意，公告链接已附上。',
        publishedAt: new Date(nowMs - 4 * 60_000).toISOString(),
        likeCount: 1,
        replyCount: 0,
        depth: 1,
        url: 'https://news.ycombinator.com/item?id=103',
      },
    ]
    const payload = {
      ok: true,
      scope: 'article',
      targetId: ARTICLE_A_URL,
      url: ARTICLE_A_URL,
      title: ARTICLE_A_TITLE,
      sources: [
        {
          platform: 'hackernews',
          platformLabel: 'Hacker News',
          status: 'ok',
          sourceUrl: 'https://news.ycombinator.com/item?id=102',
          sourceLabel: 'Hacker News',
          role: 'primary',
          comments,
          totalCount: comments.length,
          truncated: false,
          fromCache: false,
          fetchedAt: nowIso,
        },
      ],
      comments,
      totalCount: comments.length,
      fromCache: false,
      fetchedAt: nowIso,
    }
    const commentCacheKey = `article:${createHash('sha1').update(ARTICLE_A_URL).digest('hex')}`
    db.prepare(`
      INSERT OR REPLACE INTO external_comment_cache(cache_key, scope_kind, target_id, payload_json, comment_count, fetched_at, expires_at)
      VALUES (?, 'article', ?, ?, ?, ?, ?)
    `).run(
      commentCacheKey,
      ARTICLE_A_URL,
      JSON.stringify(payload),
      comments.length,
      nowIso,
      new Date(nowMs + 20 * 60_000).toISOString(),
    )
  } finally {
    db.close()
  }
}

function settingsPresetSubscribed(dir: string): boolean {
  try {
    const raw = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')) as {
      sources?: { cnRssPresets?: Array<{ url?: string; enabled?: boolean }> }
    }
    return (raw.sources?.cnRssPresets ?? []).some(
      (preset) => preset.url === SOLIDOT_URL && preset.enabled === true,
    )
  } catch {
    return false
  }
}

function step<T>(name: string, run: () => Promise<T>, timeout = 30_000): Promise<T> {
  return test.step(name, async () => {
    console.info(`[R22] start ${name}`)
    const result = await run()
    console.info(`[R22] pass ${name}`)
    return result
  }, { timeout })
}

function readNativeScroll(app: ElectronApplication, prepare = false): Promise<number | null> {
  return app.evaluate(async ({ webContents }, args) => {
    const view = webContents.getAllWebContents().find(contents => contents.getURL() === args.url)
    if (!view || view.isLoadingMainFrame()) return null
    return await view.executeJavaScript(args.prepare ? 'window.scrollTo(0, 900); window.scrollY' : 'window.scrollY') as number
  }, { url: ARTICLE_A_URL, prepare })
}

test('R22 navigation, sources directory, comments and web scroll-top in real desktop window', async () => {
  test.setTimeout(180_000)
  const temporary = realpathSync(tmpdir())
  const dir = mkdtempSync(join(temporary, PROFILE_PREFIX))
  const executablePath = process.env.GLASSNEWS_TEST_EXE
  try {
    writeOfflineSettings(dir)
    const env = Object.fromEntries(Object.entries(process.env).filter((pair): pair is [string, string] => pair[1] !== undefined))
    Object.assign(env, {
      GLASSNEWS_DISABLE_TRAY: '1', GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1',
      GLASSNEWS_DISABLE_SHELL_SHORTCUT: '1', PLAYWRIGHT_TEST: '1',
    })
    delete env.ELECTRON_RENDERER_URL
    delete env.ELECTRON_RUN_AS_NODE
    delete env.ELECTRON_USER_DATA_DIR
    const app = await step('00a launch isolated built app', () => electron.launch({
      locale: 'zh-CN', executablePath, chromiumSandbox: process.platform === 'linux', timeout: 30_000,
      args: [...(executablePath ? [] : ['.']), '--user-data-dir=' + dir, '--disable-background-networking',
        '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
      env,
    }), 35_000)
    try {
      await step('00b bind only the synthetic original-page response', async () => {
        const actual = await app.evaluate(({ app: runtime }) => runtime.getPath('userData'))
        expect(normalize(actual), 'fixture may not attach to a real profile').toBe(normalize(dir))
        await app.evaluate(async ({ session }, fixture) => {
          session.fromPartition('persist:reader-web').protocol.handle('https', (request) => {
            if (request.method !== 'GET' || request.url !== fixture.url) return new Response('', { status: 404 })
            return new Response(fixture.html, {
              headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'" },
            })
          })
        }, { url: ARTICLE_A_URL, html: ORIGINAL_WEB_HTML })
      }, 8_000)
      const page = await step('00c first renderer', () => app.firstWindow({ timeout: 30_000 }), 35_000)
      page.setDefaultTimeout(8_000)
      const nav = page.getByRole('navigation', { name: '核心视图' })
      await step('00d initialize and seed migrated SQLite', async () => {
        await expect(nav).toBeVisible({ timeout: 30_000 })
        await page.evaluate(async () => {
          const api = (window as FixtureWindow).glassNewsDesktop
          if (!api?.backendCapture) throw new Error('R22 captured-text initialization bridge is unavailable')
          await api.backendCapture({ targetMode: 'new', rawInput: 'R22 E2E 初始化占位' })
        })
        seedR22Corpus(dir)
      }, 40_000)
      await step('00e hydration of seeded topics', async () => {
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 15_000 })
        await expect(nav).toBeVisible({ timeout: 30_000 })
      }, 35_000)

      const rail = page.locator('aside[aria-label="实时热点列表"]')
      await step('01 virtual live rail scroll, top and undo', async () => {
        const railBody = rail.locator('div.overflow-y-auto').first()
        await expect(rail.locator('[data-virtual-list]')).toBeVisible({ timeout: 15_000 })
        await expect.poll(() => railBody.evaluate(el => el.scrollHeight - el.clientHeight), { timeout: 10_000 }).toBeGreaterThan(500)
        await railBody.evaluate(el => { el.scrollTop = 720 })
        const railTopButton = rail.getByRole('button', { name: '回到顶部', exact: true })
        await expect(railTopButton).toBeVisible({ timeout: 5_000 })
        await railTopButton.click()
        await expect.poll(() => railBody.evaluate(el => el.scrollTop), { timeout: 5_000 }).toBeLessThanOrEqual(2)
        const railUndoButton = rail.getByRole('button', { name: '回到原位', exact: true })
        await expect(railUndoButton).toBeVisible({ timeout: 3_000 })
        await railUndoButton.click()
        await expect.poll(() => railBody.evaluate(el => el.scrollTop), { timeout: 5_000 }).toBeGreaterThanOrEqual(660)
        await expect(rail.locator('[data-gn-scroll-undo]')).toHaveCount(0)
        await railBody.evaluate(el => { el.scrollTop = 0 })
        await expect.poll(() => railBody.evaluate(el => el.scrollTop), { timeout: 5_000 }).toBeLessThanOrEqual(2)
      })

      const article = page.getByRole('article', { name: '本地正文阅读器' })
      const readerBody = article.locator('[data-reader-body]')
      await step('02 local reader scroll, progress ring and undo', async () => {
        await rail.locator('button.gn-feed-row').filter({ hasText: ARTICLE_A_TITLE }).first().click()
        await expect(page.getByRole('heading', { name: ARTICLE_A_TITLE, exact: true, level: 1 })).toBeVisible({ timeout: 15_000 })
        await expect(readerBody).toBeVisible({ timeout: 15_000 })
        await expect.poll(() => readerBody.evaluate(el => el.scrollHeight - el.clientHeight), { timeout: 10_000 }).toBeGreaterThan(500)
        await readerBody.evaluate(el => { el.scrollTop = 900 })
        const readerTopButton = article.getByRole('button', { name: /回到顶部 · 阅读进度/ })
        await expect(readerTopButton).toBeVisible({ timeout: 5_000 })
        await readerTopButton.click()
        await expect.poll(() => readerBody.evaluate(el => el.scrollTop), { timeout: 5_000 }).toBeLessThanOrEqual(2)
        const readerUndoButton = article.getByRole('button', { name: '回到原位', exact: true })
        await expect(readerUndoButton).toBeVisible({ timeout: 3_000 })
        await readerUndoButton.click()
        await expect.poll(() => readerBody.evaluate(el => el.scrollTop), { timeout: 5_000 }).toBeGreaterThanOrEqual(840)
      })

      await step('03 cached public comments, sort and reply thread', async () => {
        const comments = page.locator('[data-comments-scope="article"]')
        await expect(comments.getByText('外部真实网友公开评论 · 均来自第三方原站公开接口，不代表本应用立场')).toBeVisible()
        await comments.getByRole('button', { name: '加载外部公开评论' }).click()
        await expect(comments.getByText('共 3 条公开评论')).toBeVisible({ timeout: 10_000 })
        await expect(comments.getByText(/本地缓存 · 更新于/)).toBeVisible()
        const threadItems = comments.locator('ul[aria-label="外部公开评论列表"] > li')
        await expect(threadItems).toHaveCount(2)
        await expect(threadItems.first()).toHaveAttribute('data-comment-id', 'hackernews:102')
        await expect(comments.locator('li[data-comment-id="hackernews:103"]')).toHaveCount(0)

        await comments.getByRole('group', { name: '评论排序方式' }).getByRole('button', { name: '最新', exact: true }).click()
        await expect(threadItems.first()).toHaveAttribute('data-comment-id', 'hackernews:101')
        const parentItem = threadItems.first()
        const expandReplies = parentItem.getByRole('button', { name: '展开 1 条回复' })
        await expect(expandReplies).toHaveAttribute('aria-expanded', 'false')
        await expandReplies.click()
        const replyItem = comments.locator('li[data-comment-id="hackernews:103"]')
        await expect(replyItem).toBeVisible()
        await expect(replyItem.getByText('楼中楼回复：同意，公告链接已附上。')).toBeVisible()
        await expect(parentItem.getByRole('button', { name: '收起回复' })).toHaveAttribute('aria-expanded', 'true')
        await parentItem.getByRole('button', { name: '收起回复' }).click()
        await expect(replyItem).toHaveCount(0)
      })

      await step('04 native original page moves to top without contacting a publisher', async () => {
        const modeSwitch = page.locator('[aria-label="阅读模式切换"]')
        await modeSwitch.getByRole('radio', { name: '原貌网页', exact: true }).click()
        const webTopButton = page.getByRole('button', { name: '原貌网页回到顶部', exact: true })
        await expect(webTopButton).toBeVisible({ timeout: 15_000 })
        // The smallest window is where the page buttons once slid under the mode switch.
        await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.setContentSize(1180, 760) })
        await expect.poll(() => page.evaluate(() => window.innerWidth), { timeout: 5_000 }).toBeLessThanOrEqual(1181)
        await page.getByRole('button', { name: '刷新网页', exact: true }).click({ trial: true })
        await expect.poll(() => readNativeScroll(app, true), { timeout: 8_000 }).toBeGreaterThanOrEqual(840)
        await webTopButton.click()
        const nativePosition = async () => (await readNativeScroll(app)) ?? Number.POSITIVE_INFINITY
        await expect.poll(nativePosition, { timeout: 5_000 }).toBeLessThanOrEqual(2)
        await expect.poll(() => readNativeScroll(app, true), { timeout: 5_000 }).toBeGreaterThanOrEqual(840)
        expect(await page.evaluate(() => (window as FixtureWindow).glassNewsDesktop?.readerWebScrollToTop?.(true))).toBe(true)
        await expect.poll(nativePosition, { timeout: 5_000 }).toBeLessThanOrEqual(2)
        await modeSwitch.getByRole('radio', { name: '纯净阅读', exact: true }).click()
        await expect(readerBody).toBeVisible({ timeout: 15_000 })
        expect(await page.locator('[data-glass-host]').count()).toBeLessThanOrEqual(8)
      })

      await step('05 Weibo login-wall honesty without network access', async () => {
        await rail.locator('button.gn-feed-row').filter({ hasText: ARTICLE_B_TITLE }).first().click()
        await expect(page.getByRole('heading', { name: ARTICLE_B_TITLE, exact: true, level: 1 })).toBeVisible({ timeout: 15_000 })
        const bComments = page.locator('[data-comments-scope="article"]')
        await bComments.getByRole('button', { name: '加载外部公开评论' }).click()
        await expect(bComments.getByText('微博 · 该平台评论需登录后查看 · GlassNews 不绕过登录墙')).toBeVisible({ timeout: 10_000 })
        await expect(bComments.getByText('GlassNews 只展示公开免登录接口内容，不会读取 Cookie 或绕过登录墙。')).toBeVisible()
        await expect(bComments.getByRole('button', { name: '原貌网页', exact: true })).toBeVisible()
        await expect(bComments.getByRole('button', { name: '外部浏览器打开', exact: true })).toBeVisible()
        await expect(bComments.locator('ul[aria-label="外部公开评论列表"]')).toHaveCount(0)
      })

      await step('06 directory search/filter/subscribe, create and assign folder', async () => {
        await nav.getByRole('button', { name: /平台与频道/ }).click()
        const overviewSection = page.locator('section[aria-label="报摊总览"]')
        await expect(overviewSection).toBeVisible({ timeout: 15_000 })
        await overviewSection.getByRole('button', { name: '精选目录', exact: true }).click()
        const directory = page.locator('[data-r22-directory]')
        await expect(directory).toBeVisible({ timeout: 10_000 })
        await expect(directory.getByText(/共 \d+ 条实测可用源/)).toBeVisible()
        const searchInput = directory.getByRole('searchbox', { name: '搜索报刊、领域或域名…' })
        await searchInput.fill('Solidot')
        const solidotRow = directory.locator('[data-directory-entry="dir-cn-solidot"]')
        await expect(solidotRow).toBeVisible({ timeout: 10_000 })
        await expect(directory.locator('[data-directory-entry]')).toHaveCount(1)
        await expect(directory.getByText('共 1 条实测可用源')).toBeVisible()

        const capabilitySelect = directory.locator('select[aria-label="能力"]')
        await capabilitySelect.selectOption('comments')
        await expect(directory.getByText('没有匹配的报刊源，请调整关键词或筛选条件。')).toBeVisible()
        await expect(directory.locator('[data-directory-entry]')).toHaveCount(0)
        await capabilitySelect.selectOption('fulltext')
        await expect(solidotRow).toBeVisible()
        await expect(directory.locator('[data-directory-entry]')).toHaveCount(1)

        const subscribeButton = solidotRow.locator('[data-directory-subscribe="dir-cn-solidot"]')
        await expect(subscribeButton).toHaveAttribute('aria-pressed', 'false')
        await subscribeButton.click()
        await expect(subscribeButton).toHaveAttribute('aria-pressed', 'true')
        await expect(subscribeButton).toContainText('已订阅')
        await expect(page.getByText('已订阅「Solidot 奇客」').first()).toBeVisible({ timeout: 10_000 })

        const folderSelect = solidotRow.locator('select[aria-label="加入文件夹"]')
        await folderSelect.selectOption('__new__')
        const folderNameInput = solidotRow.locator('input[aria-label="新文件夹名称"]')
        await expect(folderNameInput).toBeVisible()
        await folderNameInput.fill(FOLDER_NAME)
        await solidotRow.getByRole('button', { name: '确定', exact: true }).click()
        await expect(page.getByText(`已加入文件夹「${FOLDER_NAME}」`).first()).toBeVisible({ timeout: 10_000 })
        await expect.poll(() => solidotRow.locator('select[aria-label="加入文件夹"] option').allTextContents(), { timeout: 10_000 }).toContain(FOLDER_NAME)
        await expect.poll(() => settingsPresetSubscribed(dir), { timeout: 10_000 }).toBe(true)
        await directory.locator('..').getByRole('button', { name: '收起', exact: true }).click()
        await expect(directory).toHaveCount(0)
      })

      await step('07 newsstand folder survives reload and clears without removing it', async () => {
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 15_000 })
        await expect(nav).toBeVisible({ timeout: 30_000 })
        await nav.getByRole('button', { name: /平台与频道/ }).click()
        const overviewAfterReload = page.locator('section[aria-label="报摊总览"]')
        await expect(overviewAfterReload).toBeVisible({ timeout: 15_000 })
        const folderButton = overviewAfterReload.locator(`button[data-feed-folder-path="${FOLDER_NAME}"]`)
        await expect(folderButton).toBeVisible({ timeout: 15_000 })
        await folderButton.click()
        await expect(folderButton).toHaveAttribute('aria-pressed', 'true')
        await expect(overviewAfterReload.getByRole('button', { name: '同步本夹', exact: true })).toBeVisible()
        await expect(overviewAfterReload.getByRole('button', { name: '本夹标已读', exact: true })).toBeVisible()
        await expect(overviewAfterReload.getByRole('button', { name: '清除文件夹筛选', exact: true })).toBeVisible()
        await overviewAfterReload.getByRole('tab', { name: '全部', exact: true }).click()
        await expect(overviewAfterReload.getByRole('button', { name: 'Solidot 奇客', exact: true })).toBeVisible({ timeout: 15_000 })
        await overviewAfterReload.getByRole('button', { name: '清除文件夹筛选', exact: true }).click()
        await expect(folderButton).toHaveAttribute('aria-pressed', 'false')
        await expect(overviewAfterReload.getByRole('button', { name: '清除文件夹筛选', exact: true })).toHaveCount(0)
      })

      await step('08 newsstand glass host budget', async () => {
        expect(await page.locator('[data-glass-host]').count()).toBeLessThanOrEqual(8)
      })
    } finally {
      await app.close()
    }
  } finally {
    const target = realpathSync(dir)
    if (dirname(target) !== temporary || !basename(target).startsWith(PROFILE_PREFIX)) {
      throw new Error('Unexpected R22 fixture location; refusing recursive cleanup')
    }
    rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
