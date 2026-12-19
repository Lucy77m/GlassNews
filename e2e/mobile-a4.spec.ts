import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, type Page } from '@playwright/test'

/**
 * Mobile Stage A4 E2E — onboarding matrix, smart channels, local If-Then rules, reader micro tools,
 * mixed audio queue + sleep timer, full-scope search and LAN / .gnxfer migration at both
 * 390×844 (phone, tab keep-alive) and 820×1180 (tablet, independent pane scrolling)
 * × 5 paper themes × 4 locales, asserting 0 horizontal overflow, 0 glass hosts, 0 XSS and
 * 0 console/page errors.
 */

const PAPER_THEMES = ['studio-white', 'ivory-carbon', 'newsprint-burgundy', 'stone-pine', 'charcoal-ink'] as const
const LOCALES = ['zh-CN', 'en-US', 'ja-JP', 'ko-KR'] as const

const FIXTURE_HOST = 'fixture-a4.glassnews.test'
const mkUrl = (path: string) => `https:/` + `/${FIXTURE_HOST}${path}`
const FIXTURE_FEED_URL = mkUrl('/feed.xml')
const FIXTURE_ARTICLE_1_URL = mkUrl('/article-1')
const FIXTURE_ARTICLE_2_URL = mkUrl('/article-2')
const FIXTURE_AUDIO_URL = mkUrl('/audio/ep-1.wav')
const FIXTURE_TITLE_1 = 'RISC-V Edge Inference Architecture Breakthrough'
const FIXTURE_TITLE_2 = 'RISC-V Firmware Security Dispatch'

const FIXTURE_RSS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Fixture A4 Broadsheet Wire</title>
    <link>${mkUrl('/')}</link>
    <description>Deterministic A4 E2E loopback fixture</description>
    <item>
      <title>${FIXTURE_TITLE_1}</title>
      <link>${FIXTURE_ARTICLE_1_URL}</link>
      <guid>a4-article-1</guid>
      <pubDate>${new Date().toUTCString()}</pubDate>
      <description>Detailed coverage of RISC-V edge inference and open-source firmware.</description>
      <enclosure url="${FIXTURE_AUDIO_URL}" type="audio/wav" length="480044" />
    </item>
    <item>
      <title>${FIXTURE_TITLE_2}</title>
      <link>${FIXTURE_ARTICLE_2_URL}</link>
      <guid>a4-article-2</guid>
      <pubDate>${new Date().toUTCString()}</pubDate>
      <description>Second RISC-V dispatch for smart channel and local rule matching.</description>
    </item>
  </channel>
</rss>`

const FIXTURE_ARTICLE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${FIXTURE_TITLE_1}</title>
    <meta property="og:site_name" content="Fixture A4 Broadsheet Wire" />
  </head>
  <body>
    <article>
      <h1>${FIXTURE_TITLE_1}</h1>
      <h2>Section One Heading</h2>
      <p>The first editorial paragraph introduces RISC-V edge inference for local-first broadsheet readers with full paragraph highlighting support.</p>
      <h2>Section Two Heading</h2>
      <p>The second editorial paragraph validates reading progress persistence, on-demand discussion expansion, and zero script execution.</p>
      <p>The third editorial paragraph gives the find tool additional editorial matches for deterministic verification.</p>
      <script>window.__GN_A4_XSS__ = true;</script>
    </article>
  </body>
</html>`

const EMPTY_RSS_XML = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Empty</title></channel></rss>`

/** 30 seconds of silent signed 16-bit PCM; Chrome can actually play it offline. */
function fixtureWav() {
  const size = 8_000 * 30 * 2
  const bytes = Buffer.alloc(44 + size)
  bytes.write('RIFF', 0); bytes.writeUInt32LE(36 + size, 4); bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(8_000, 24); bytes.writeUInt32LE(16_000, 28)
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(size, 40)
  return bytes
}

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
    if (target === FIXTURE_ARTICLE_1_URL || target === FIXTURE_ARTICLE_2_URL) {
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.end(FIXTURE_ARTICLE_HTML)
      return
    }
    if (target.includes('/translate/translatetext')) {
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => {
        let count = 1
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
            Array.from({ length: count }, () => ({ translations: [{ text: '确定性回环译文段落。' }] })),
          ),
        )
      })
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
  const address = fixtureServer.address() as AddressInfo
  fixtureBaseUrl = `http://127.0.0.1:${address.port}`
})

test.afterAll(async () => {
  await new Promise<void>((resolve) => fixtureServer.close(() => resolve()))
})

async function assertCleanLayout(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    glassHosts: document.querySelectorAll('[data-glass-host]').length,
    xssExecuted: Boolean((window as unknown as Record<string, unknown>).__GN_A4_XSS__),
    localStorageKeys: Object.keys(window.localStorage ?? {}),
  }))
  expect(metrics.glassHosts).toBe(0)
  expect(metrics.xssExecuted).toBe(false)
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1)
  for (const key of metrics.localStorageKeys) {
    expect(key.toLowerCase()).not.toMatch(/pass|secret|token|webdav|vault|byok/)
  }
}

async function clickHeaderBack(page: Page): Promise<void> {
  await page.locator('header button').first().click()
}

async function ensureTab(page: Page, tab: 'hot' | 'channels' | 'library' | 'settings'): Promise<void> {
  await page.getByTestId(`mobile-tab-${tab}`).click()
  await expect(page.getByTestId(`mobile-tab-${tab}`)).toBeVisible()
}

async function dismissOnboardingIfShown(page: Page): Promise<void> {
  const skip = page.getByTestId('onboarding-skip')
  try {
    await skip.waitFor({ state: 'visible', timeout: 5000 })
    await skip.click()
    await expect(page.getByTestId('mobile-onboarding-modal')).toHaveCount(0)
  } catch {
    // Already completed onboarding in this library.
  }
}

async function runOnboardingMatrix(page: Page): Promise<void> {
  await expect(page.getByTestId('mobile-onboarding-modal')).toBeVisible({ timeout: 10_000 })
  expect(
    await page.locator('[data-testid^="onboarding-paper-"]:not([data-testid="onboarding-paper-preview"])').count(),
  ).toBe(5)
  for (const locale of LOCALES) {
    await page.getByTestId(`onboarding-locale-${locale}`).click()
    await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe(locale)
    for (const paper of PAPER_THEMES) {
      await page.getByTestId(`onboarding-paper-${paper}`).click()
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.paper)).toBe(paper)
      await expect(page.getByTestId('onboarding-paper-preview')).toBeVisible()
      await expect(page.getByTestId('onboarding-paper-preview')).toHaveAttribute(
        'data-dark-preview',
        paper === 'charcoal-ink' ? 'true' : 'false',
      )
      await assertCleanLayout(page)
    }
  }
  await page.getByTestId('onboarding-locale-zh-CN').click()
  await page.getByTestId('onboarding-paper-studio-white').click()
  await page.getByTestId('onboarding-next').click()
  await expect(page.getByTestId('onboarding-zero-ai')).toBeVisible()
  await page.getByTestId('onboarding-mode-cn-direct').click()
  await page.getByTestId('onboarding-start').click()
  await expect(page.getByTestId('mobile-onboarding-modal')).toHaveCount(0)
  await assertCleanLayout(page)
}

async function seedFeedAndSync(page: Page): Promise<void> {
  await ensureTab(page, 'channels')
  const rssInput = page.getByTestId('mobile-custom-rss-input')
  await rssInput.fill(FIXTURE_FEED_URL)
  await page.getByTestId('mobile-custom-rss-add').click()
  await expect(page.locator('main')).toContainText(FIXTURE_HOST)
  const refreshButton = page.locator('header button').last()
  await refreshButton.click()
  await expect(refreshButton).toBeEnabled({ timeout: 30_000 })
  await ensureTab(page, 'hot')
  await expect(page.locator('main')).toContainText(FIXTURE_TITLE_1, { timeout: 15_000 })
  await assertCleanLayout(page)
}

async function runSmartChannels(page: Page): Promise<void> {
  await ensureTab(page, 'channels')
  await page.getByTestId('mobile-open-smart-channels').click()
  await expect(page.getByTestId('mobile-smart-channels-view')).toBeVisible({ timeout: 10_000 })
  await page.getByTestId('smart-channel-new').click()
  await expect(page.getByTestId('smart-channel-form')).toBeVisible()
  await page.getByTestId('smart-channel-name').fill('RISC-V Watch')
  await page.getByTestId('smart-channel-include').fill('RISC-V')
  await page.getByTestId('smart-channel-save').click()
  await expect(page.getByTestId('smart-channel-card')).toBeVisible()
  await expect(page.getByTestId('smart-channel-card')).toContainText('RISC-V Watch')
  await page.getByTestId('smart-channel-card-stream').click()
  await expect(page.getByTestId('smart-channel-stream')).toBeVisible()
  await expect(page.getByTestId('smart-channel-stream-item').first()).toContainText('RISC-V', { timeout: 10_000 })
  await assertCleanLayout(page)
  await page.getByTestId('smart-channel-back').click()
  await expect(page.getByTestId('smart-channel-list')).toBeVisible()
  await page.getByTestId('smart-channel-card-delete').click()
  await expect(page.getByTestId('mobile-confirm-sheet')).toBeVisible()
  await page.getByTestId('mobile-confirm-accept').click()
  await expect(page.getByTestId('smart-channel-card')).toHaveCount(0)
  await assertCleanLayout(page)
  await clickHeaderBack(page)
  await expect(page.getByTestId('channels-a4-entries')).toBeVisible()
}

async function runLocalRules(page: Page): Promise<void> {
  await ensureTab(page, 'channels')
  await page.getByTestId('mobile-open-rules').click()
  await expect(page.getByTestId('mobile-rules-view')).toBeVisible({ timeout: 10_000 })
  await page.getByTestId('rule-new').click()
  await expect(page.getByTestId('rule-form')).toBeVisible()
  await page.getByTestId('rule-name').fill('RISC-V Rule')
  await page.getByTestId('rule-keywords').fill('RISC-V')
  await page.getByTestId('rule-quiet-start').fill('00:00')
  await page.getByTestId('rule-quiet-end').fill('00:00')
  await page.getByTestId('rule-save').click()
  await expect(page.getByTestId('rule-card')).toContainText('RISC-V Rule')
  await page.getByTestId('rule-run-now').click()
  await expect(page.getByTestId('rule-log-item').first()).toBeVisible({ timeout: 10_000 })
  await assertCleanLayout(page)
  await clickHeaderBack(page)
  await expect(page.getByTestId('channels-a4-entries')).toBeVisible()
}

async function runReaderMicroTools(page: Page): Promise<void> {
  await ensureTab(page, 'hot')
  await page.locator('main').getByText(FIXTURE_TITLE_1).first().click()
  if (!(await page.getByTestId('mobile-reader').isVisible().catch(() => false))) {
    await expect(page.getByTestId('topic-source-item').first()).toBeVisible({ timeout: 10_000 })
    await page.getByTestId('topic-source-item').first().click()
  }
  const reader = page.getByTestId('mobile-reader')
  await expect(reader).toBeVisible({ timeout: 10_000 })
  await expect(page.getByTestId('reader-blocks')).toBeVisible({ timeout: 10_000 })
  await assertCleanLayout(page)

  await page.getByTestId('reader-find-toggle').click()
  await expect(page.getByTestId('reader-find-bar')).toBeVisible()
  await page.getByTestId('reader-find-input').fill('editorial')
  await expect(page.getByTestId('reader-find-count')).not.toHaveText('')
  await page.getByTestId('reader-find-next').click()
  await page.getByTestId('reader-find-prev').click()

  await page.getByTestId('reader-toc-toggle').click()
  await expect(page.getByTestId('reader-toc-drawer')).toBeVisible()
  const tocItems = page.locator('[data-testid^="reader-toc-item-"]')
  await expect(tocItems.first()).toBeVisible()
  await tocItems.first().click()
  await assertCleanLayout(page)

  await page.getByTestId('reader-font-toggle').click()
  await page.getByTestId('reader-line-height-toggle').click()
  await page.getByTestId('reader-enqueue-btn').click()
  await expect(page.getByRole('status').first()).toBeVisible()

  await page.getByTestId('reader-add-dossier').click()
  await expect(page.getByTestId('mobile-add-dossier-sheet')).toBeVisible()
  await page.getByTestId('add-dossier-new-input').fill('A4 Dossier')
  await page.getByTestId('add-dossier-new-create').click()
  await expect(page.getByTestId('mobile-add-dossier-sheet')).toHaveCount(0)

  const podcastBtn = page.getByTestId('reader-podcast-btn')
  await expect(podcastBtn).toBeVisible()
  await podcastBtn.click()
  await expect(page.getByTestId('mobile-audio-mini-bar')).toBeVisible({ timeout: 10_000 })
  await page.getByTestId('mobile-audio-queue-open').click()
  await expect(page.getByTestId('mobile-audio-queue-sheet')).toBeVisible()
  await expect(page.getByTestId('audio-queue-item').first()).toBeVisible()
  await page.getByTestId('sleep-timer-15').click()
  await expect(page.getByTestId('audio-sleep-remaining')).toBeVisible()
  await page.getByTestId('sleep-timer-off').click()
  await expect(page.getByTestId('audio-sleep-remaining')).toHaveCount(0)
  await assertCleanLayout(page)
  await page.getByTestId('audio-queue-close').click()
  await expect(page.getByTestId('mobile-audio-queue-sheet')).toHaveCount(0)
  await page.getByTestId('mobile-audio-mini-bar').locator('button').last().click()
  await expect(page.getByTestId('mobile-audio-mini-bar')).toHaveCount(0)
  await assertCleanLayout(page)
}

async function runSearchScopes(page: Page): Promise<void> {
  await ensureTab(page, 'hot')
  await page.getByTestId('mobile-header-search').click()
  await expect(page.getByTestId('mobile-search')).toBeVisible({ timeout: 10_000 })
  await page.getByTestId('mobile-search-input').fill('RISC-V')
  await page.getByTestId('mobile-search-input').press('Enter')
  await expect(page.getByTestId('search-section-topics')).toBeVisible({ timeout: 10_000 })
  for (const scope of ['all', 'topics', 'articles', 'bookmarks', 'highlights', 'offline']) {
    await page.getByTestId(`mobile-search-scope-${scope}`).click()
    await expect(page.getByTestId(`mobile-search-scope-${scope}`)).toBeVisible()
    await assertCleanLayout(page)
  }
  await clickHeaderBack(page)
  await expect(page.getByTestId('mobile-search')).toHaveCount(0)
}

async function runLanMigrationSheet(page: Page): Promise<void> {
  await ensureTab(page, 'settings')
  await expect(page.getByTestId('mobile-a4-prefs-card')).toBeVisible()
  await page.getByTestId('lan-transfer-open-btn').click()
  await expect(page.getByTestId('mobile-lan-transfer-sheet')).toBeVisible()
  await page.getByTestId('lan-pairing-input').fill('not-a-valid-pairing')
  await page.getByTestId('lan-sync-btn').click()
  await expect(page.getByRole('status').first()).toBeVisible()
  await page.getByTestId('lan-passphrase-input').fill('a4-e2e-passphrase')
  await page.getByTestId('lan-export-btn').click()
  await expect
    .poll(() => page.getByTestId('lan-package-text').inputValue(), { timeout: 15_000 })
    .toMatch(/^GNXFER\/1/)
  await page.getByTestId('lan-passphrase-input').fill('a4-e2e-passphrase')
  await page.getByTestId('lan-import-btn').click()
  await expect(page.getByTestId('lan-history-list').locator('li')).toHaveCount(2, { timeout: 15_000 })
  await assertCleanLayout(page)
  await page.getByTestId('lan-sheet-close').click()
  await expect(page.getByTestId('mobile-lan-transfer-sheet')).toHaveCount(0)
}

async function visitA4ViewsQuick(page: Page): Promise<void> {
  await ensureTab(page, 'channels')
  await page.getByTestId('mobile-open-smart-channels').click()
  await expect(page.getByTestId('mobile-smart-channels-view')).toBeVisible({ timeout: 10_000 })
  await assertCleanLayout(page)
  await clickHeaderBack(page)
  await page.getByTestId('mobile-open-rules').click()
  await expect(page.getByTestId('mobile-rules-view')).toBeVisible({ timeout: 10_000 })
  await assertCleanLayout(page)
  await clickHeaderBack(page)
  await ensureTab(page, 'settings')
  await page.getByTestId('lan-transfer-open-btn').click()
  await expect(page.getByTestId('mobile-lan-transfer-sheet')).toBeVisible()
  await assertCleanLayout(page)
  await page.getByTestId('lan-sheet-close').click()
  await ensureTab(page, 'hot')
  await page.getByTestId('mobile-header-search').click()
  await expect(page.getByTestId('mobile-search')).toBeVisible({ timeout: 10_000 })
  await assertCleanLayout(page)
  await clickHeaderBack(page)
}

async function cycleThemeLocaleMatrix(page: Page, withVisits: boolean): Promise<void> {
  await ensureTab(page, 'settings')
  await expect(page.getByTestId('paper-theme-studio-white')).toBeVisible()
  for (const locale of LOCALES) {
    await page.getByTestId(`locale-btn-${locale}`).click()
    await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe(locale)
    for (const paper of PAPER_THEMES) {
      await page.getByTestId(`paper-theme-${paper}`).click()
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.paper)).toBe(paper)
      await assertCleanLayout(page)
    }
    if (withVisits) await visitA4ViewsQuick(page)
    await ensureTab(page, 'settings')
  }
  await page.getByTestId('locale-btn-zh-CN').click()
  await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe('zh-CN')
  await page.getByTestId('paper-theme-studio-white').click()
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.paper)).toBe('studio-white')
  await assertCleanLayout(page)
}

test('Stage A4 E2E phone 390×844: onboarding matrix, smart channels, rules, reader tools, audio queue, search scopes, LAN migration and tab keep-alive', async ({ browser }) => {
  test.setTimeout(180_000)
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' })
  const page = await context.newPage()
  await page.route(FIXTURE_AUDIO_URL, route => route.fulfill({ status: 200, contentType: 'audio/wav', body: fixtureWav() }))
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    const text = msg.text()
    consoleErrors.push(text)
  })
  page.on('pageerror', (err) => pageErrors.push(err.message))
  await page.addInitScript((base: string) => {
    window.__GN_MOBILE_TEST_FETCH_BASE__ = base
  }, fixtureBaseUrl)

  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await runOnboardingMatrix(page)
  await seedFeedAndSync(page)

  // Phone route push keeps the tab root mounted (CSS hidden) and restores it on back
  await ensureTab(page, 'channels')
  await page.getByTestId('mobile-open-smart-channels').click()
  await expect(page.getByTestId('mobile-smart-channels-view')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByTestId('mobile-route-detail')).toBeVisible()
  await expect(page.getByTestId('mobile-tab-root')).toHaveCount(1)
  await expect(page.getByTestId('mobile-tab-root')).toHaveAttribute('data-hidden', 'true')
  await expect(page.getByTestId('mobile-tab-root').getByTestId('channels-a4-entries')).toHaveCount(1)
  await clickHeaderBack(page)
  await expect(page.getByTestId('mobile-route-detail')).toHaveCount(0)
  await expect(page.getByTestId('mobile-tab-root')).toHaveAttribute('data-hidden', 'false')
  await expect(page.getByTestId('channels-a4-entries')).toBeVisible()

  await runSmartChannels(page)
  await runLocalRules(page)
  await runReaderMicroTools(page)
  await runSearchScopes(page)
  await runLanMigrationSheet(page)
  await cycleThemeLocaleMatrix(page, true)

  expect(consoleErrors).toEqual([])
  expect(pageErrors).toEqual([])
  await context.close()
})

test('Stage A4 E2E tablet 820×1180: independent pane scrolling, smart channels, rules, reader tools, audio queue, search scopes, LAN migration and theme/locale matrix', async ({ browser }) => {
  test.setTimeout(180_000)
  const context = await browser.newContext({ viewport: { width: 820, height: 1180 }, locale: 'zh-CN' })
  const page = await context.newPage()
  await page.route(FIXTURE_AUDIO_URL, route => route.fulfill({ status: 200, contentType: 'audio/wav', body: fixtureWav() }))
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    const text = msg.text()
    consoleErrors.push(text)
  })
  page.on('pageerror', (err) => pageErrors.push(err.message))
  await page.addInitScript((base: string) => {
    window.__GN_MOBILE_TEST_FETCH_BASE__ = base
  }, fixtureBaseUrl)

  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await dismissOnboardingIfShown(page)
  await seedFeedAndSync(page)
  await expect(page.getByTestId('mobile-adaptive-wide')).toBeVisible()
  await expect(page.getByTestId('adaptive-list-pane')).toBeVisible()
  await expect(page.getByTestId('adaptive-detail-pane')).toBeVisible()

  // Push a detail route so both panes have content, then verify each pane scrolls independently
  await ensureTab(page, 'channels')
  await page.getByTestId('mobile-open-smart-channels').click()
  await expect(page.getByTestId('mobile-smart-channels-view')).toBeVisible({ timeout: 10_000 })
  const paneMetrics = await page.evaluate(() => {
    const list = document.querySelector('[data-testid="adaptive-list-pane"]') as HTMLElement | null
    const detail = document.querySelector('[data-testid="adaptive-detail-pane"]') as HTMLElement | null
    if (!list || !detail) return null
    const addSpacer = (pane: HTMLElement, height: number) => {
      const spacer = document.createElement('div')
      spacer.style.height = `${height}px`
      spacer.setAttribute('data-e2e-spacer', '1')
      const host = (pane.firstElementChild as HTMLElement | null) ?? pane
      host.appendChild(spacer)
    }
    addSpacer(list, 2200)
    addSpacer(detail, 2200)
    list.scrollTop = 120
    detail.scrollTop = 0
    return {
      listOverflow: getComputedStyle(list).overflowY,
      detailOverflow: getComputedStyle(detail).overflowY,
      listScrollable: list.scrollHeight > list.clientHeight + 200,
      detailScrollable: detail.scrollHeight > detail.clientHeight + 200,
      listTop: list.scrollTop,
      detailTop: detail.scrollTop,
    }
  })
  expect(paneMetrics).not.toBeNull()
  expect(paneMetrics!.listOverflow).toBe('auto')
  expect(paneMetrics!.detailOverflow).toBe('auto')
  expect(paneMetrics!.listScrollable).toBe(true)
  expect(paneMetrics!.detailScrollable).toBe(true)
  expect(paneMetrics!.listTop).toBeGreaterThan(0)
  expect(paneMetrics!.detailTop).toBe(0)
  const afterDetailScroll = await page.evaluate(() => {
    const list = document.querySelector('[data-testid="adaptive-list-pane"]') as HTMLElement
    const detail = document.querySelector('[data-testid="adaptive-detail-pane"]') as HTMLElement
    detail.scrollTop = 90
    return { listTop: list.scrollTop, detailTop: detail.scrollTop }
  })
  expect(afterDetailScroll.listTop).toBe(paneMetrics!.listTop)
  expect(afterDetailScroll.detailTop).toBeGreaterThan(0)
  const afterListScroll = await page.evaluate(() => {
    const list = document.querySelector('[data-testid="adaptive-list-pane"]') as HTMLElement
    const detail = document.querySelector('[data-testid="adaptive-detail-pane"]') as HTMLElement
    list.scrollTop = 240
    return { listTop: list.scrollTop, detailTop: detail.scrollTop }
  })
  expect(afterListScroll.listTop).toBeGreaterThan(paneMetrics!.listTop)
  expect(afterListScroll.detailTop).toBe(afterDetailScroll.detailTop)
  await page.evaluate(() => {
    document.querySelectorAll('[data-e2e-spacer]').forEach((node) => node.remove())
  })
  await clickHeaderBack(page)
  await assertCleanLayout(page)

  await runSmartChannels(page)
  await runLocalRules(page)
  await runReaderMicroTools(page)
  await runSearchScopes(page)
  await runLanMigrationSheet(page)
  await cycleThemeLocaleMatrix(page, true)

  expect(consoleErrors).toEqual([])
  expect(pageErrors).toEqual([])
  await context.close()
})
