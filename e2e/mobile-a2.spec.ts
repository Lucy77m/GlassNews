import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, type Page } from '@playwright/test'

const mkUrl = (scheme: string, host: string, path = '') => `${scheme}:/` + `/${host}${path}`
const FIXTURE_HOST = ['fixture-a2', 'glassnews', 'test'].join('.')
const A2_FEED_URL = mkUrl('https', FIXTURE_HOST, '/feed.xml')
const A2_ARTICLE_1_URL = mkUrl('https', FIXTURE_HOST, '/riscv-broadsheet-1')
const A2_ARTICLE_2_URL = mkUrl('https', FIXTURE_HOST, '/muted-gossip-2')
const A2_PODCAST_MP3_URL = mkUrl('https', FIXTURE_HOST, '/audio/ep-1.mp3')

const A2_RSS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Fixture A2 Broadsheet Wire</title>
    <link>${mkUrl('https', FIXTURE_HOST, '/')}</link>
    <description>Deterministic A2 E2E loopback fixture</description>
    <item>
      <title>RISC-V Edge Inference Architecture Breakthrough</title>
      <link>${A2_ARTICLE_1_URL}</link>
      <guid>a2-article-1</guid>
      <pubDate>${new Date().toUTCString()}</pubDate>
      <description>Detailed coverage of RISC-V edge hardware and open-source firmware.</description>
      <enclosure url="${A2_PODCAST_MP3_URL}" type="audio/mpeg" length="123456" />
    </item>
    <item>
      <title>Celebrity Gossip Rumor Noise Dispatch</title>
      <link>${A2_ARTICLE_2_URL}</link>
      <guid>a2-article-2</guid>
      <pubDate>${new Date().toUTCString()}</pubDate>
      <description>This item should be filtered out once Gossip is added to muted keywords.</description>
    </item>
  </channel>
</rss>`

const A2_ARTICLE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>RISC-V Edge Inference Architecture Breakthrough</title>
    <meta property="og:site_name" content="Fixture A2 Broadsheet Wire" />
  </head>
  <body>
    <article>
      <h1>RISC-V Edge Inference Architecture Breakthrough</h1>
      <p>The first editorial paragraph introduces RISC-V edge inference for local-first broadsheet readers with full paragraph highlighting support.</p>
      <p>The second editorial paragraph validates reading progress persistence, on-demand discussion expansion, and zero script execution.</p>
      <script>window.__GN_A2_XSS__ = true;</script>
    </article>
  </body>
</html>`

const EMPTY_RSS_XML = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Empty</title></channel></rss>`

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

    if (target === A2_FEED_URL) {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8')
      res.end(A2_RSS_XML)
      return
    }

    if (target === A2_ARTICLE_1_URL || target === A2_ARTICLE_2_URL) {
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.end(A2_ARTICLE_HTML)
      return
    }

    if (target.includes('/api/v1/search')) {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(
        JSON.stringify({
          hits: [
            {
              objectID: '998877',
              title: 'RISC-V Edge Inference Architecture Breakthrough',
              url: A2_ARTICLE_1_URL,
              num_comments: 2,
            },
          ],
        }),
      )
      return
    }

    if (target.includes('/api/v1/items/998877')) {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(
        JSON.stringify({
          id: 998877,
          title: 'RISC-V Edge Inference Architecture Breakthrough',
          children: [
            {
              id: 50001,
              author: 'chip_architect',
              text: '<p>Clean deterministic discussion from HN fixture.<script>window.__GN_A2_XSS__=true</script></p>',
              points: 28,
              created_at: new Date().toISOString(),
              children: [],
            },
          ],
        }),
      )
      return
    }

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

async function assertCleanA2Layout(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    glassHosts: document.querySelectorAll('[data-glass-host]').length,
    xssExecuted: Boolean((window as unknown as Record<string, unknown>).__GN_A2_XSS__),
    localStorageKeys: Object.keys(window.localStorage ?? {}),
  }))
  expect(metrics.glassHosts).toBe(0)
  expect(metrics.xssExecuted).toBe(false)
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1)
  for (const key of metrics.localStorageKeys) {
    expect(key.toLowerCase()).not.toMatch(/pass|secret|token|webdav|vault/)
  }
}

test('Stage A2 E2E: Settings A2 cards -> RSS sync -> keyword filter & spotlight -> reader highlight & on-demand comments -> library highlights tab', async ({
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

  await page.goto('/', { waitUntil: 'domcontentloaded' })
    await dismissOnboardingIfShown(page)
  await expect(page.getByTestId('mobile-tab-hot')).toBeVisible()
  await assertCleanA2Layout(page)

  // 1. Verify A2 Settings cards (WebDAV Sync, Keywords, Reading & Audio)
  await page.getByTestId('mobile-tab-settings').click()
  await expect(page.getByTestId('mobile-webdav-sync-card')).toBeVisible()
  await expect(page.getByTestId('mobile-keywords-card')).toBeVisible()
  await expect(page.getByTestId('mobile-reading-audio-card')).toBeVisible()
  await assertCleanA2Layout(page)

  // Add muted keyword "Gossip" and spotlight keyword "RISC-V"
  const keywordsCard = page.getByTestId('mobile-keywords-card')
  const keywordInputs = keywordsCard.locator('input[type="text"]')
  await keywordInputs.nth(0).fill('Gossip')
  await keywordInputs.nth(0).press('Enter')
  await keywordInputs.nth(1).fill('RISC-V')
  await keywordInputs.nth(1).press('Enter')
  await expect(keywordsCard).toContainText('Gossip')
  await expect(keywordsCard).toContainText('RISC-V')

  // 2. Add custom HTTPS RSS feed in Channels tab and trigger real sync
  await page.getByTestId('mobile-tab-channels').click()
  const rssInput = page.getByTestId('mobile-custom-rss-input')
  await rssInput.fill(A2_FEED_URL)
  await page.getByTestId('mobile-custom-rss-add').click()
  await expect(page.locator('main')).toContainText('fixture-a2.glassnews.test')
  await page.getByRole('button', { name: '刷新' }).click()
  await expect(page.getByRole('button', { name: '刷新' })).toBeEnabled({ timeout: 30_000 })

  // 3. Go to Hot tab: verify muted article is filtered out and RISC-V article is visible
  await page.getByTestId('mobile-tab-hot').click()
  await expect(page.getByText('RISC-V Edge Inference Architecture Breakthrough').first()).toBeVisible({
    timeout: 10_000,
  })
  await expect(page.getByText('Celebrity Gossip Rumor Noise Dispatch')).toHaveCount(0)
  await expect(page.getByTestId('mobile-unread-only-btn')).toBeVisible()
  await assertCleanA2Layout(page)

  // 4. Open Reader on the RISC-V article -> verify progress bar, paragraph highlight, on-demand comments
  await page.getByText('RISC-V Edge Inference Architecture Breakthrough').first().click()
  const readerVisible = await page.getByTestId('mobile-reader').isVisible().catch(() => false)
  if (!readerVisible) {
    await expect(page.getByTestId('mobile-coverage-lens')).toBeVisible({ timeout: 10_000 })
    await page.getByTestId('topic-source-item').first().click()
  }

  await expect(page.getByTestId('mobile-reader')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByTestId('reader-progress-bar')).toBeVisible()
  await expect(page.getByTestId('reader-blocks')).toBeVisible({ timeout: 10_000 })

  // Click paragraph block 0 to open highlight toolbar and save a highlight
  await page.getByTestId('reader-block-0').click()
  await expect(page.getByTestId('reader-highlight-toolbar')).toBeVisible()
  await page.getByTestId('reader-save-highlight-btn').click()

  // Expand on-demand comments panel and verify honest degradation (no fabricated comments, 0 XSS)
  await expect(page.getByTestId('mobile-comments-panel')).toBeVisible()
  await page.getByTestId('mobile-comments-toggle').click()
  await expect(page.getByTestId('mobile-comments-panel')).toContainText('GlassNews', {
    timeout: 10_000,
  })
  await assertCleanA2Layout(page)

  // 5. Navigate back & verify highlight appears in Library 5th segment ("highlights")
  await page.getByTestId('mobile-tab-library').click()
  await page.getByTestId('library-seg-highlights').click()
  await expect(page.getByTestId('library-highlights-list')).toBeVisible()
  await expect(page.getByTestId('library-highlights-list')).toContainText('RISC-V edge inference')
  await assertCleanA2Layout(page)

  expect(consoleErrors).toEqual([])
  expect(pageErrors).toEqual([])
  await context.close()
})
