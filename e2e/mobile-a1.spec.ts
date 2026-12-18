import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, type Page } from '@playwright/test'

const FIXTURE_FEED_URL = 'https://fixture.glassnews.test/feed.xml'
const FIXTURE_ARTICLE_URL = 'https://fixture.glassnews.test/article-1'
const FIXTURE_ARTICLE_TITLE = 'Deterministic Broadsheet Signal Report'

const FIXTURE_RSS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Fixture Broadsheet Wire</title>
    <link>https://fixture.glassnews.test/</link>
    <description>Deterministic E2E loopback fixture</description>
    <item>
      <title>${FIXTURE_ARTICLE_TITLE}</title>
      <link>${FIXTURE_ARTICLE_URL}</link>
      <guid>fixture-article-1</guid>
      <pubDate>${new Date().toUTCString()}</pubDate>
      <description>Lead summary for deterministic broadsheet mobile reader verification.</description>
    </item>
    <item>
      <title>Undated Wire Dispatch Without Timestamp</title>
      <link>https://fixture.glassnews.test/article-2</link>
      <guid>fixture-article-2</guid>
      <description>Honest time verification item without pubDate.</description>
    </item>
  </channel>
</rss>`

const FIXTURE_ARTICLE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${FIXTURE_ARTICLE_TITLE}</title>
    <meta property="og:site_name" content="Fixture Broadsheet Wire" />
  </head>
  <body>
    <article>
      <h1>${FIXTURE_ARTICLE_TITLE}</h1>
      <p>The first clean editorial paragraph verifies local Readability extraction on mobile without any desktop Electron runtime or external AI call.</p>
      <p>The second editorial paragraph ensures multi-block rendering, free bilingual translation caching, bookmarking, and offline pinning survive full page reload.</p>
      <script>window.__GN_XSS_EXECUTED__ = true;</script>
    </article>
  </body>
</html>`

const EMPTY_RSS_XML = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Empty Fixture</title></channel></rss>`

let fixtureServer: http.Server
let fixtureBaseUrl = ''

test.beforeAll(async () => {
  fixtureServer = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', '*')

    if (req.method === 'OPTIONS') {
      res.statusCode = 204
      res.end()
      return
    }

    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1')
    const target = reqUrl.searchParams.get('url') ?? ''

    if (target === FIXTURE_FEED_URL) {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8')
      res.end(FIXTURE_RSS_XML)
      return
    }

    if (target.startsWith('https://fixture.glassnews.test/article-')) {
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.end(FIXTURE_ARTICLE_HTML)
      return
    }

    if (target.includes('/translate/translatetext')) {
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () => {
        let count = 2
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (Array.isArray(parsed) && parsed.length > 0) count = parsed.length
        } catch {
          // keep fallback count
        }
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(
          JSON.stringify(
            Array.from({ length: count }, () => ({
              translations: [{ text: '这是确定性回环测试生成的中文译文段落。' }],
            })),
          ),
        )
      })
      return
    }

    if (target.includes('/translate_a/single')) {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(
        JSON.stringify([
          [
            ['这是确定性回环测试生成的中文译文段落。', 'source', null, null, 1],
          ],
          null,
          'en',
        ]),
      )
      return
    }

    if (target.includes('mymemory.translated.net')) {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(
        JSON.stringify({
          responseData: {
            translatedText: '这是确定性回环测试生成的中文译文段落。',
          },
        }),
      )
      return
    }

    // All other built-in network sources return fast empty valid payloads so tests stay 100% offline/deterministic.
    res.statusCode = 200
    if (target.includes('api') || target.includes('json')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ data: [], items: [], list: [] }))
    } else {
      res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8')
      res.end(EMPTY_RSS_XML)
    }
  })

  await new Promise<void>((resolve) => {
    fixtureServer.listen(0, '127.0.0.1', () => resolve())
  })
  const addr = fixtureServer.address() as AddressInfo
  fixtureBaseUrl = `http://127.0.0.1:${addr.port}`
})

test.afterAll(async () => {
  await new Promise<void>((resolve) => fixtureServer.close(() => resolve()))
})

async function dismissOnboardingIfShown(page: Page): Promise<void> {
  const skip = page.getByTestId('onboarding-skip')
  try {
    await skip.waitFor({ state: 'visible', timeout: 4000 })
    await skip.click()
    await expect(page.getByTestId('mobile-onboarding-modal')).toHaveCount(0)
  } catch {
    // First-run onboarding is not shown when the library already completed it.
  }
}

async function assertCleanMobileLayout(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    glassHosts: document.querySelectorAll('[data-glass-host]').length,
    xssExecuted: Boolean((window as unknown as Record<string, unknown>).__GN_XSS_EXECUTED__),
  }))
  expect(metrics.glassHosts).toBe(0)
  expect(metrics.xssExecuted).toBe(false)
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1)
}

const PAPER_THEMES = [
  'studio-white',
  'ivory-carbon',
  'newsprint-burgundy',
  'stone-pine',
  'charcoal-ink',
] as const

const LOCALES = [
  { id: 'zh-CN', expectedAppTitle: 'GlassNews', settingsLabel: '设置' },
  { id: 'en-US', expectedAppTitle: 'GlassNews', settingsLabel: 'Settings' },
  { id: 'ja-JP', expectedAppTitle: 'GlassNews', settingsLabel: '設定' },
  { id: 'ko-KR', expectedAppTitle: 'GlassNews', settingsLabel: '설정' },
] as const

const VIEWPORTS = [
  { name: '390x844', width: 390, height: 844 },
  { name: '412x915', width: 412, height: 915 },
] as const

for (const vp of VIEWPORTS) {
  test(`dual-viewport matrix (${vp.name}): 5 paper themes x 4 locales, 0 overflow, 0 glass-host`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      locale: 'zh-CN',
    })
    const page = await context.newPage()
    const consoleErrors: string[] = []
    const pageErrors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })
    page.on('pageerror', (err) => pageErrors.push(err.message))

    await page.addInitScript((base: string) => {
      window.__GN_MOBILE_TEST_FETCH_BASE__ = base
    }, fixtureBaseUrl)

    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await dismissOnboardingIfShown(page)
    await expect(page.getByTestId('mobile-tab-hot')).toBeVisible()
    await assertCleanMobileLayout(page)

    // Go to Settings tab
    await page.getByTestId('mobile-tab-settings').click()
    await assertCleanMobileLayout(page)

    // Verify all 5 paper themes
    for (const themeId of PAPER_THEMES) {
      await page.getByTestId(`paper-theme-${themeId}`).click()
      await expect
        .poll(() => page.evaluate(() => document.documentElement.dataset.paper))
        .toBe(themeId)
      await assertCleanMobileLayout(page)
    }

    // Verify all 4 locales
    for (const loc of LOCALES) {
      await page.getByTestId(`locale-btn-${loc.id}`).click()
      await expect(page.getByTestId('mobile-tab-settings')).toContainText(loc.settingsLabel)
      await assertCleanMobileLayout(page)
    }

    expect(consoleErrors).toEqual([])
    expect(pageErrors).toEqual([])
    await context.close()
  })
}

test('full mobile A1 reading loop: empty state -> directory -> custom RSS -> sync -> reader -> translate -> bookmark & offline reload persistence -> diagnostics', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: 'zh-CN',
  })
  const page = await context.newPage()
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => pageErrors.push(err.message))

  await page.addInitScript((base: string) => {
    window.__GN_MOBILE_TEST_FETCH_BASE__ = base
  }, fixtureBaseUrl)

  // 1. Fresh honest empty state (zero mock news)
  await page.goto('/', { waitUntil: 'domcontentloaded' })
    await dismissOnboardingIfShown(page)
  await expect(page.getByTestId('mobile-tab-hot')).toBeVisible()
  await assertCleanMobileLayout(page)
  await expect(page.locator('main')).not.toContainText(FIXTURE_ARTICLE_TITLE)

  // 2. Channels tab: open 99-source directory & return
  await page.getByTestId('mobile-tab-channels').click()
  await page.getByTestId('mobile-open-directory').click()
  await expect(page.locator('main')).toContainText('99')
  await assertCleanMobileLayout(page)
  await page.getByRole('button', { name: '返回' }).click()

  // 3. Reject insecure HTTP custom RSS, then add HTTPS custom RSS fixture & trigger real sync
  const rssInput = page.getByTestId('mobile-custom-rss-input')
  await rssInput.fill('http://fixture.glassnews.test/insecure.xml')
  await page.getByTestId('mobile-custom-rss-add').click()
  await expect(page.locator('main')).not.toContainText('insecure.xml')

  await rssInput.fill(FIXTURE_FEED_URL)
  await page.getByTestId('mobile-custom-rss-add').click()
  await expect(page.locator('main')).toContainText('fixture.glassnews.test')

  // Trigger sync from header refresh button
  await page.getByRole('button', { name: '刷新' }).click()
  await expect(page.getByRole('button', { name: '刷新' })).toBeEnabled({ timeout: 30_000 })

  // 4. Switch to Hot tab & verify real synced front-page topic renders
  await page.getByTestId('mobile-tab-hot').click()
  await expect(page.locator('main')).toContainText(FIXTURE_ARTICLE_TITLE, { timeout: 15_000 })
  await assertCleanMobileLayout(page)

  // 5. Open topic detail -> open full-screen clean Reader
  await page.locator('main').getByText(FIXTURE_ARTICLE_TITLE).first().click()
  await expect(page.locator('header h1')).toContainText('议题详情')
  await page.locator('main button:visible', { hasText: FIXTURE_ARTICLE_TITLE }).first().click()

  const reader = page.getByTestId('mobile-reader')
  await expect(reader).toBeVisible()
  await expect(reader).toContainText('The first clean editorial paragraph', { timeout: 15_000 })
  await assertCleanMobileLayout(page)

  // 6. Trigger free translation -> verify bilingual paragraph renders
  await reader.getByRole('button', { name: '翻译' }).click()
  await expect(reader).toContainText('这是确定性回环测试生成的中文译文段落', { timeout: 15_000 })

  // 7. Bookmark & Pin Offline
  await reader.getByRole('button', { name: '收藏' }).click()
  await expect(reader.getByRole('button', { name: '已收藏' })).toBeVisible()
  await reader.getByRole('button', { name: '固定离线' }).click()
  await expect(reader.getByRole('button', { name: '已固定离线' })).toBeVisible()

  // 8. Full page reload -> verify Library persistence (Bookmarks + Offline)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByTestId('mobile-tab-library').click()
  await expect(page.locator('main')).toContainText(FIXTURE_ARTICLE_TITLE)
  await assertCleanMobileLayout(page)

  // 9. Settings -> Diagnostics sheet
  await page.getByTestId('mobile-tab-settings').click()
  await page.getByRole('button', { name: /信源健康诊断/ }).click()
  await assertCleanMobileLayout(page)

  expect(consoleErrors).toEqual([])
  expect(pageErrors).toEqual([])
  await context.close()
})
