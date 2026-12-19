import { resolve } from 'node:path'
import { test, expect, type Page } from '@playwright/test'

const fixture = '/@fs/' + resolve('e2e/mobile-a5-seed.ts').replaceAll('\\', '/')
const origin = 'http://127.0.0.1:' + process.env.GN_MOBILE_E2E_PORT
const article = 'https://read.a5.example.test/dispatch'
const doc = '<html><head><title>A5 synthetic long-form report</title></head><body><article><h1>A5 synthetic long-form report</h1>'
  + Array.from({ length: 100 }, (_, i) => '<p>Paragraph ' + i + '. A detailed local-first news report follows the work on this specific day, explaining what readers observed and why the findings have practical significance.</p>').join('')
  + '</article></body></html>'

async function start(page: Page) {
  const unexpected: string[] = []
  await page.route('**/*', async route => {
    const u = new URL(route.request().url())
    if (u.origin !== origin) { unexpected.push(u.origin); return route.abort() }
    if (u.pathname === '/__gn_test_fetch') return route.fulfill({
      status: 200, contentType: u.searchParams.get('url') === article ? 'text/html' : 'application/rss+xml',
      body: u.searchParams.get('url') === article ? doc : '<rss version="2.0"><channel><title>Empty offline fixture</title></channel></rss>',
    })
    return route.continue()
  })
  await page.addInitScript((url: string) => { window.__GN_MOBILE_TEST_FETCH_BASE__ = url }, origin)
  await page.goto('/')
  await page.getByTestId('onboarding-skip').click()
  await expect(page.getByTestId('mobile-onboarding-modal')).toHaveCount(0)
  await page.evaluate(async (url) => { const mod = await import(url); await mod.seedA5Ui() }, fixture)
  await page.reload()
  await expect(page.getByTestId('mobile-tab-hot')).toBeVisible()
  return unexpected
}

async function openFixtureReader(page: Page) {
  await page.getByTestId('mobile-tab-hot').click()
  await page.locator('main').getByText('A5 synthetic long-form report', { exact: true }).first().click()
  if (!(await page.getByTestId('mobile-reader').isVisible())) {
    await page.getByTestId('topic-source-item').first().click()
  }
  await expect(page.getByTestId('reader-blocks')).toContainText('Paragraph 99.')
}

test('N08 a real article without any enclosure does not offer a podcast', async ({ page }) => {
  const unexpected = await start(page)
  await openFixtureReader(page)
  await expect(page.getByTestId('reader-podcast-btn')).toHaveCount(0)
  await expect(page.getByTestId('mobile-audio-mini-bar')).toHaveCount(0)
  expect(unexpected).toEqual([])
})

test('N01 confirmation owns focus and back cancels the sheet, not its route', async ({ page }) => {
  const unexpected = await start(page)
  await page.getByTestId('mobile-tab-channels').click()
  await page.getByTestId('mobile-open-smart-channels').click()
  await page.getByTestId('smart-channel-new').click()
  await page.getByTestId('smart-channel-name').fill('Do not delete')
  await page.getByTestId('smart-channel-include').fill('local')
  await page.getByTestId('smart-channel-save').click()
  const opener = page.getByTestId('smart-channel-card-delete')
  await opener.click()
  const modal = page.getByTestId('mobile-confirm-sheet')
  await expect(modal).toBeVisible()
  expect(await modal.evaluate(el => el.matches(':modal'))).toBe(true)
  for (const key of ['Tab', 'Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(key)
    expect(await modal.evaluate(el => el.contains(document.activeElement))).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await expect(opener).toBeFocused()
  await opener.click()
  // The app uses the same back handler for the header and Android's native subscription.
  // Dispatch through that live handler; Android hardware delivery itself is not a Chromium assertion.
  await page.locator('header button').first().dispatchEvent('click')
  await expect(modal).toHaveCount(0)
  await expect(page.getByTestId('mobile-smart-channels-view')).toBeVisible()
  await expect(opener).toBeFocused()
  expect(unexpected).toEqual([])
})

for (const width of [390, 820]) {
  test('N10 restores a real article after leaving before debounce on ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    const unexpected = await start(page)
    await openFixtureReader(page)
    const scrolled = await page.evaluate(async () => {
      const pane = document.querySelector<HTMLElement>('.gn-adaptive-detail')
      const max = pane ? pane.scrollHeight - pane.clientHeight : document.documentElement.scrollHeight - innerHeight
      if (max < 120) throw Error('Fixture must be a genuinely scrollable article')
      const at = performance.now()
      ;(pane ?? window).scrollTo({ top: Math.round(max * 0.58), behavior: 'instant' })
      // Let the actual browser deliver scroll, but leave far inside the 650-ms persistence debounce.
      // Native header back uses the same handler; dispatching avoids test automation first scrolling to the header.
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      const pct = Number(document.querySelector('[data-testid="reader-progress-bar"]')?.getAttribute('aria-valuenow'))
      document.querySelector<HTMLButtonElement>('header button')!.click()
      return { pct, elapsed: performance.now() - at }
    })
    console.info('[N10] synthetic viewport / percent / time from visual scroll to leaving (ms):', width, scrolled.pct, scrolled.elapsed)
    expect(scrolled.elapsed).toBeLessThan(650)
    await expect(page.getByTestId('mobile-reader')).toHaveCount(0)
    await page.reload()
    await openFixtureReader(page)
    await expect.poll(() => page.evaluate(() => {
      const host = document.querySelector<HTMLElement>('.gn-adaptive-detail')
      return host ? host.scrollTop / (host.scrollHeight - host.clientHeight) : window.scrollY / (document.documentElement.scrollHeight - innerHeight)
    })).toBeCloseTo(0.58, 1)
    expect(scrolled.pct).toBeGreaterThan(50)
    if (width === 820) {
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(page.getByTestId('mobile-route-detail')).toBeVisible()
      await expect.poll(() => page.evaluate(() => window.scrollY / (document.documentElement.scrollHeight - innerHeight))).toBeCloseTo(0.58, 1)
    }
    expect(unexpected).toEqual([])
  })
}

test('N03 two front-page actions have at least a 44 by 44 pixel touch area', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const unexpected = await start(page)
  for (const id of ['mobile-open-rumor-desk', 'mobile-toggle-hide-rumors']) {
    const target = page.getByTestId(id)
    await expect(target).toBeVisible()
    const box = await target.boundingBox()
    console.info('[N03]', id, box!.width, box!.height)
    expect(box!.width, id).toBeGreaterThanOrEqual(44)
    expect(box!.height, id).toBeGreaterThanOrEqual(44)
  }
  expect(unexpected).toEqual([])
})

test('N04 actual error text matches WCAG 4.5:1 against its card on each of the five papers', async ({ page }) => {
  const unexpected = await start(page)
  for (const theme of ['studio-white', 'ivory-carbon', 'newsprint-burgundy', 'stone-pine', 'charcoal-ink']) {
    await page.getByTestId('mobile-tab-settings').click()
    await page.getByTestId('paper-theme-' + theme).click()
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.paper)).toBe(theme)
    await page.getByRole('button', { name: 'View Source Diagnostics', exact: false }).click()
    const error = page.getByText('A5 synthetic source failed', { exact: true })
    await expect(error).toBeVisible()
    const ratio = await error.evaluate(el => {
      // Canvas normalizes both RGB and modern CSS color spaces (including OKLCH) to sRGB.
      const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      function luminance(color: string) {
        probe.fillStyle = color; probe.fillRect(0, 0, 1, 1)
        const [r, g, b, alpha] = probe.getImageData(0, 0, 1, 1).data
        if (alpha !== 255) throw new Error('Expected opaque diagnostic colors')
        const lin = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
        return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!)
      }
      const a = luminance(getComputedStyle(el).color)
      const b = luminance(getComputedStyle(el.closest('.gn-mobile-card')!).backgroundColor)
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    })
    console.info('[N04]', theme, ratio)
    expect(ratio, theme).toBeGreaterThanOrEqual(4.5)
    await page.locator('header button').first().click()
  }
  expect(unexpected).toEqual([])
})
