import { resolve } from 'node:path'
import { test, expect, type Page } from '@playwright/test'

/**
 * Mobile Stage A3 E2E — full-surface smoke across the R17 front page, R18 rumor desk,
 * R19 dossiers, R20 copilot, R21 briefing/stats and the tablet/foldable adaptive shell.
 * Runs the 5 paper themes × 4 locales matrix at both 390×844 (phone) and 820×1180 (tablet),
 * asserting: 0 WebGL glass hosts, 0 horizontal overflow, 0 XSS execution, 0 console/page errors.
 */

const PAPER_THEMES = ['studio-white', 'ivory-carbon', 'newsprint-burgundy', 'stone-pine', 'charcoal-ink'] as const
const LOCALES = ['zh-CN', 'en-US', 'ja-JP', 'ko-KR'] as const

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

async function assertCleanLayout(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    glassHosts: document.querySelectorAll('[data-glass-host]').length,
    xssExecuted: Boolean((window as unknown as Record<string, unknown>).__GN_A3_XSS__),
    localStorageKeys: Object.keys(window.localStorage ?? {}),
  }))
  expect(metrics.glassHosts).toBe(0)
  expect(metrics.xssExecuted).toBe(false)
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1)
  for (const key of metrics.localStorageKeys) {
    expect(key.toLowerCase()).not.toMatch(/pass|secret|token|webdav|vault|byok/)
  }
}

async function cycleThemeLocaleMatrix(page: Page): Promise<void> {
  await page.getByTestId('mobile-tab-settings').click()
  await expect(page.getByTestId('paper-theme-studio-white')).toBeVisible()
  for (const locale of LOCALES) {
    await page.getByTestId(`locale-btn-${locale}`).click()
    for (const paper of PAPER_THEMES) {
      await page.getByTestId(`paper-theme-${paper}`).click()
      await assertCleanLayout(page)
    }
  }
  // Reset to the default paper + zh-CN for subsequent assertions
  await page.getByTestId('locale-btn-zh-CN').click()
  await page.getByTestId('paper-theme-studio-white').click()
  await assertCleanLayout(page)
}

test('Stage A3 E2E: front page / rumor desk / dossiers / copilot / briefing × phone & tablet × 5 papers × 4 locales', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' })
  const page = await context.newPage()
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const runOrigin = 'http://127.0.0.1:' + process.env.GN_MOBILE_E2E_PORT
  const injected503 = new Set<string>()
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    const text = msg.text()
    const source = msg.location().url
    // Only this test's deliberate 503 is expected. Missing JS, fonts, images or other local assets must fail.
    if (injected503.has(source) && /^Failed to load resource: the server responded with a status of 503\b/i.test(text)) return
    consoleErrors.push(text)
  })
  page.on('pageerror', (err) => pageErrors.push(err.message))

  await page.addInitScript(() => { window.__GN_MOBILE_TEST_FETCH_BASE__ = location.origin })
  await page.route(url => url.origin === runOrigin && url.pathname === '/__gn_test_fetch', route => {
    injected503.add(route.request().url())
    return route.fulfill({ status: 503, body: 'A3 intentional offline fixture' })
  })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await dismissOnboardingIfShown(page)
  await expect(page.getByTestId('mobile-tab-hot')).toBeVisible()
  await assertCleanLayout(page)

  // 1. Start with the real empty state, then seed a synthetic topic: the toolbar is a populated-state action.
  await expect(page.getByTestId('mobile-empty-state')).toBeVisible()
  const seed = '/@fs/' + resolve('e2e/mobile-a5-seed.ts').replaceAll('\\', '/')
  await page.evaluate(async (url) => { const fixture = await import(url); await fixture.seedA5Ui() }, seed)
  await page.reload()
  const rumorBtn = page.getByTestId('mobile-open-rumor-desk')
  await expect(rumorBtn).toBeVisible()
  await rumorBtn.click()
  await expect(page.getByTestId('mobile-rumor-desk')).toBeVisible({ timeout: 10_000 })
  await assertCleanLayout(page)
  await page.getByTestId('mobile-tab-hot').click()

  // 2. R21 briefing + R20 copilot entries from the library A3 shortcuts
  await page.getByTestId('mobile-tab-library').click()
  await expect(page.getByTestId('library-a3-entries')).toBeVisible()
  const a3Entries = page.getByTestId('library-a3-entries').locator('button')

  await a3Entries.nth(0).click()
  await expect(page.getByTestId('mobile-briefing')).toBeVisible({ timeout: 10_000 })
  await assertCleanLayout(page)
  await page.getByTestId('mobile-tab-library').click()

  await page.getByTestId('library-a3-entries').locator('button').nth(1).click()
  await expect(page.getByTestId('mobile-copilot')).toBeVisible({ timeout: 10_000 })
  await assertCleanLayout(page)
  await page.getByTestId('mobile-tab-library').click()

  // 3. R19 dossiers segment (empty-state is honest; either list or empty card renders)
  await page.getByTestId('library-seg-dossiers').click()
  await expect(page.getByTestId('library-seg-dossiers')).toBeVisible()
  await assertCleanLayout(page)

  // 4. Phone viewport: 5 papers × 4 locales matrix
  await cycleThemeLocaleMatrix(page)

  // 5. Tablet / foldable viewport: adaptive 35% / 65% two-pane shell + matrix
  await page.setViewportSize({ width: 820, height: 1180 })
  await page.getByTestId('mobile-tab-hot').click()
  await expect(page.getByTestId('mobile-adaptive-wide')).toBeVisible()
  await assertCleanLayout(page)
  await cycleThemeLocaleMatrix(page)
  await page.getByTestId('mobile-tab-library').click()
  await expect(page.getByTestId('mobile-adaptive-wide')).toBeVisible()
  await assertCleanLayout(page)

  expect(consoleErrors).toEqual([])
  expect(pageErrors).toEqual([])
  await context.close()
})
