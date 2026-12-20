import { _electron as electron, expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const ARTICLE_A_URL = 'https://www.cls.cn/detail/r22-a'
const ARTICLE_A_TITLE = 'R22 E2E 评论精读文章'
const ARTICLE_B_URL = 'https://weibo.com/glassnews/r22-b'
const ARTICLE_B_TITLE = 'R22 E2E 登录墙文章'
const SOLIDOT_URL = 'https://www.solidot.org/index.rss'
const FOLDER_NAME = 'R22 实测夹'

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
      sources: {
        rssCatalogVersion: 4,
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

test('R22 navigation, sources directory, comments and web scroll-top in real desktop window', async () => {
  test.setTimeout(180_000)
  const dir = mkdtempSync(join(tmpdir(), 'gn-r22-e2e-'))
  writeOfflineSettings(dir)
  const executablePath = process.env.GLASSNEWS_TEST_EXE
  try {
    const app = await electron.launch({
      locale: 'zh-CN',
      executablePath,
      chromiumSandbox: process.platform === 'linux',
      args: [...(executablePath ? [] : ['.']), '--user-data-dir=' + dir],
      env: { ...process.env, GLASSNEWS_DISABLE_TRAY: '1' },
    })
    try {
      const page = await app.firstWindow()
      const nav = page.getByRole('navigation', { name: '核心视图' })
      await expect(nav).toBeVisible({ timeout: 30000 })
      await page.waitForTimeout(1500)

      await page.evaluate(async () => {
        const api = (window as any).glassNewsDesktop
        await api.backendCapture({ targetMode: 'new', rawInput: 'R22 E2E 初始化占位' })
      })
      seedR22Corpus(dir)
      await page.reload()
      await expect(nav).toBeVisible({ timeout: 30000 })
      await page.waitForTimeout(1800)

      // 1) Long rail: scroll down -> scroll-to-top -> undo back to origin -> reset.
      const rail = page.locator('aside[aria-label="实时热点列表"]')
      const railBody = rail.locator('div.overflow-y-auto').first()
      await expect(rail.locator('[data-virtual-list]')).toBeVisible({ timeout: 15000 })
      await expect.poll(
        () => railBody.evaluate((el) => el.scrollHeight - el.clientHeight),
        { timeout: 10000 },
      ).toBeGreaterThan(500)
      await railBody.evaluate((el) => { el.scrollTop = 720 })
      const railTopButton = rail.getByRole('button', { name: '回到顶部', exact: true })
      await expect(railTopButton).toBeVisible({ timeout: 5000 })
      await railTopButton.click()
      await expect.poll(
        () => railBody.evaluate((el) => el.scrollTop),
        { timeout: 5000 },
      ).toBeLessThanOrEqual(2)
      const railUndoButton = rail.getByRole('button', { name: '回到原位', exact: true })
      await expect(railUndoButton).toBeVisible({ timeout: 3000 })
      await railUndoButton.click()
      await expect.poll(
        () => railBody.evaluate((el) => el.scrollTop),
        { timeout: 5000 },
      ).toBeGreaterThanOrEqual(660)
      await expect(rail.locator('.gn-scroll-undo')).toHaveCount(0)
      await railBody.evaluate((el) => { el.scrollTop = 0 })
      await expect.poll(
        () => railBody.evaluate((el) => el.scrollTop),
        { timeout: 5000 },
      ).toBeLessThanOrEqual(2)
      await page.waitForTimeout(300)

      // 2) Open article A and verify reader scroll-to-top with progress ring + undo.
      await rail.locator('button.gn-feed-row').filter({ hasText: ARTICLE_A_TITLE }).first().click()
      await expect(page.getByRole('heading', { name: ARTICLE_A_TITLE, exact: true, level: 1 })).toBeVisible({ timeout: 15000 })
      const article = page.getByRole('article', { name: '本地正文阅读器' })
      const readerBody = article.locator('[data-reader-body]')
      await expect(readerBody).toBeVisible({ timeout: 15000 })
      await expect.poll(
        () => readerBody.evaluate((el) => el.scrollHeight - el.clientHeight),
        { timeout: 10000 },
      ).toBeGreaterThan(500)
      await readerBody.evaluate((el) => { el.scrollTop = 900 })
      const readerTopButton = article.getByRole('button', { name: /回到顶部 · 阅读进度/ })
      await expect(readerTopButton).toBeVisible({ timeout: 5000 })
      await readerTopButton.click()
      await expect.poll(
        () => readerBody.evaluate((el) => el.scrollTop),
        { timeout: 5000 },
      ).toBeLessThanOrEqual(2)
      const readerUndoButton = article.getByRole('button', { name: '回到原位', exact: true })
      await expect(readerUndoButton).toBeVisible({ timeout: 3000 })
      await readerUndoButton.click()
      await expect.poll(
        () => readerBody.evaluate((el) => el.scrollTop),
        { timeout: 5000 },
      ).toBeGreaterThanOrEqual(840)

      // 3) Cached external comments: load on demand, sort, expand/collapse replies.
      const comments = page.locator('[data-comments-scope="article"]')
      await expect(comments.getByText('外部真实网友公开评论 · 均来自第三方原站公开接口，不代表本应用立场')).toBeVisible()
      await comments.getByRole('button', { name: '加载外部公开评论' }).click()
      await expect(comments.getByText('共 3 条公开评论')).toBeVisible({ timeout: 10000 })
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

      // 4) Original web mode: toolbar scroll-to-top button + bridge result.
      const modeSwitch = page.locator('[aria-label="阅读模式切换"]')
      await modeSwitch.getByRole('radio', { name: '原貌网页', exact: true }).click()
      const webTopButton = page.getByRole('button', { name: '原貌网页回到顶部', exact: true })
      await expect(webTopButton).toBeVisible({ timeout: 15000 })
      await webTopButton.click()
      const webScrollResult = await page.evaluate(async () =>
        (window as any).glassNewsDesktop.readerWebScrollToTop(true),
      )
      expect(typeof webScrollResult).toBe('boolean')
      await modeSwitch.getByRole('radio', { name: '纯净阅读', exact: true }).click()
      await expect(article.locator('[data-reader-body]')).toBeVisible({ timeout: 15000 })
      const articleGlassHosts = await page.locator('[data-glass-host]').count()
      expect(articleGlassHosts).toBeLessThanOrEqual(8)

      // 5) Open article B (Weibo URL): login wall honesty without network access.
      await rail.locator('button.gn-feed-row').filter({ hasText: ARTICLE_B_TITLE }).first().click()
      await expect(page.getByRole('heading', { name: ARTICLE_B_TITLE, exact: true, level: 1 })).toBeVisible({ timeout: 15000 })
      const bComments = page.locator('[data-comments-scope="article"]')
      await bComments.getByRole('button', { name: '加载外部公开评论' }).click()
      await expect(bComments.getByText('微博 · 该平台评论需登录后查看 · GlassNews 不绕过登录墙')).toBeVisible({ timeout: 10000 })
      await expect(bComments.getByText('GlassNews 只展示公开免登录接口内容，不会读取 Cookie 或绕过登录墙。')).toBeVisible()
      await expect(bComments.getByRole('button', { name: '原貌网页', exact: true })).toBeVisible()
      await expect(bComments.getByRole('button', { name: '外部浏览器打开', exact: true })).toBeVisible()
      await expect(bComments.locator('ul[aria-label="外部公开评论列表"]')).toHaveCount(0)

      // 6) Newsstand overview: directory search/filter/subscribe, then create folder and assign feed.
      await nav.getByRole('button', { name: /平台与频道/ }).click()
      const overviewSection = page.locator('section[aria-label="报摊总览"]')
      await expect(overviewSection).toBeVisible({ timeout: 15000 })
      await overviewSection.getByRole('button', { name: '精选目录', exact: true }).click()
      const directory = page.locator('[data-r22-directory]')
      await expect(directory).toBeVisible({ timeout: 10000 })
      await expect(directory.getByText(/共 \d+ 条实测可用源/)).toBeVisible()
      const searchInput = directory.getByRole('searchbox', { name: '搜索报刊、领域或域名…' })
      await searchInput.fill('Solidot')
      const solidotRow = directory.locator('[data-directory-entry="dir-cn-solidot"]')
      await expect(solidotRow).toBeVisible({ timeout: 10000 })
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
      await expect(page.getByText('已订阅「Solidot 奇客」').first()).toBeVisible({ timeout: 10000 })

      const folderSelect = solidotRow.locator('select[aria-label="加入文件夹"]')
      await folderSelect.selectOption('__new__')
      const folderNameInput = solidotRow.locator('input[aria-label="新文件夹名称"]')
      await expect(folderNameInput).toBeVisible()
      await folderNameInput.fill(FOLDER_NAME)
      await solidotRow.getByRole('button', { name: '确定', exact: true }).click()
      await expect(page.getByText(`已加入文件夹「${FOLDER_NAME}」`).first()).toBeVisible({ timeout: 10000 })
      await expect.poll(
        async () => solidotRow.locator('select[aria-label="加入文件夹"] option').allTextContents(),
        { timeout: 10000 },
      ).toContain(FOLDER_NAME)
      await expect.poll(() => settingsPresetSubscribed(dir), { timeout: 10000 }).toBe(true)
      await page.getByRole('button', { name: '收起', exact: true }).click()
      await expect(directory).toHaveCount(0)

      // 7) Reload and verify persisted folder filter on the newsstand overview.
      await page.reload()
      await expect(nav).toBeVisible({ timeout: 30000 })
      await page.waitForTimeout(1800)
      await nav.getByRole('button', { name: /平台与频道/ }).click()
      const overviewAfterReload = page.locator('section[aria-label="报摊总览"]')
      await expect(overviewAfterReload).toBeVisible({ timeout: 15000 })
      const folderButton = overviewAfterReload.locator(`button[data-feed-folder-path="${FOLDER_NAME}"]`)
      await expect(folderButton).toBeVisible({ timeout: 15000 })
      await folderButton.click()
      await expect(folderButton).toHaveAttribute('aria-pressed', 'true')
      await expect(overviewAfterReload.getByRole('button', { name: '同步本夹', exact: true })).toBeVisible()
      await expect(overviewAfterReload.getByRole('button', { name: '本夹标已读', exact: true })).toBeVisible()
      await expect(overviewAfterReload.getByRole('button', { name: '清除文件夹筛选', exact: true })).toBeVisible()
      await overviewAfterReload.getByRole('tab', { name: '全部', exact: true }).click()
      await expect(overviewAfterReload.getByRole('button', { name: 'Solidot 奇客', exact: true })).toBeVisible({ timeout: 15000 })
      await overviewAfterReload.getByRole('button', { name: '清除文件夹筛选', exact: true }).click()
      await expect(folderButton).toHaveAttribute('aria-pressed', 'false')
      await expect(overviewAfterReload.getByRole('button', { name: '清除文件夹筛选', exact: true })).toHaveCount(0)

      // 8) Glass host budget stays within 8 on the newsstand view too.
      const newsstandGlassHosts = await page.locator('[data-glass-host]').count()
      expect(newsstandGlassHosts).toBeLessThanOrEqual(8)
    } finally {
      await app.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
