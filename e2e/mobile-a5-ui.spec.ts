import { readFileSync } from 'node:fs'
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

const w4PermissionOrder = [
  'INTERNET', 'ACCESS_NETWORK_STATE', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  'POST_NOTIFICATIONS', 'RECEIVE_BOOT_COMPLETED', 'ACCESS_LOCAL_NETWORK',
]
const w4Locales = [
  ['zh-CN', '隐私说明', 'Android 声明的 7 项权限', '访问局域网', /前台主动发起的局域网配对或私有 WebDAV/],
  ['en-US', 'Privacy notice', '7 permissions declared on Android', 'Local network access', /LAN pairing or private WebDAV.*foreground/],
  ['ja-JP', 'プライバシーについて', 'Android で宣言する権限：7 件', 'ローカルネットワークへの接続', /前面に開いて自分で開始した LAN ペアリング.*WebDAV/],
  ['ko-KR', '개인정보 안내', 'Android에서 선언하는 권한 7개', '로컬 네트워크 접근', /직접 시작한 LAN 페어링 또는 사설 WebDAV/],
] as const
const w4Lines = (s: string) => s.replace(/\r\n?/g, '\n')
const w4WebVersion: string = JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version

async function w4Settings(page: Page) {
  await page.getByTestId('mobile-tab-settings').click()
  await expect(page.getByTestId('mobile-settings-app-info')).toBeVisible()
}

async function w4AssertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const hosts = [document.documentElement, ...document.querySelectorAll<HTMLElement>('.gn-adaptive-list, .gn-adaptive-detail, main')]
    return hosts.map(node => node.scrollWidth - node.clientWidth).filter(value => value > 1)
  })
  expect(overflow).toEqual([])
}

for (const width of [390, 820]) {
  test('W4 offline about and privacy navigate from Settings at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const unexpected = await start(page)
    const served: string[] = []
    page.on('request', r => served.push(new URL(r.url()).pathname))
    await page.getByTestId('mobile-tab-settings').click()
    await expect(page.getByRole('heading', { name: 'About & Privacy' })).toBeVisible()
    expect(served.some(f => /Mobile(?:About|Privacy)View/.test(f))).toBe(false)
    const tabs = page.locator('nav [data-testid^="mobile-tab-"]')
    await expect(tabs).toHaveCount(4)
    const aboutButton = page.getByRole('button', { name: 'About GlassNews', exact: true })
    const privacyButton = page.getByTestId('mobile-settings-open-privacy')
    for (const button of [aboutButton, privacyButton]) {
      await expect(button).toBeVisible()
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
    await aboutButton.click()
    const about = page.getByTestId('mobile-about-view')
    await expect(about).toBeVisible()
    await expect(page.getByTestId('mobile-about-version')).toHaveText(w4WebVersion)
    await expect(page.getByTestId('mobile-about-build-kind')).toHaveText('Web development preview')
    await expect(page.getByTestId('mobile-about-version-code')).toHaveText('No Android build number in the browser')
    expect(served.some(f => /MobileAboutView/.test(f))).toBe(true)
    expect(served.some(f => /MobilePrivacyView/.test(f))).toBe(false)
    const licenseText = page.getByTestId('mobile-about-license-text')
    await expect(page.getByTestId('mobile-about-licenses')).toBeVisible()
    await page.getByTestId('mobile-about-license-mit').click()
    await expect(licenseText).toBeVisible()
    expect(w4Lines(await licenseText.textContent() ?? '')).toBe(w4Lines(readFileSync(resolve('LICENSE'), 'utf8')))
    await page.getByTestId('mobile-about-license-notices').click()
    await expect(licenseText).toContainText('## Android application (offline notices)')
    expect(w4Lines(await licenseText.textContent() ?? '')).toBe(w4Lines(readFileSync(resolve('THIRD_PARTY_NOTICES.md'), 'utf8')))
    await expect(licenseText.locator('a,script,iframe')).toHaveCount(0)
    await w4AssertNoHorizontalOverflow(page)
    await page.locator('header button').first().click()
    await expect(about).toHaveCount(0)
    for (const [locale, heading, permHeading, lanTitle, lanScope] of w4Locales) {
      await page.getByTestId('locale-btn-' + locale).click()
      await expect(page.locator('html')).toHaveAttribute('lang', locale)
      await privacyButton.click()
      const view = page.getByTestId('mobile-privacy-view')
      await expect(view).toBeVisible()
      await expect(page.locator('header h1')).toHaveText(heading)
      await expect(view.getByRole('heading', { name: permHeading })).toBeVisible()
      const permissionList = page.getByTestId('mobile-privacy-permissions')
      const permissions = permissionList.locator('[data-permission]')
      await expect(permissions).toHaveCount(7)
      expect(await permissions.evaluateAll(items => items.map(node => node.getAttribute('data-permission')))).toEqual(w4PermissionOrder)
      const identifiers = await permissions.locator('code').evaluateAll(codes => codes.map(code => Number.parseFloat(getComputedStyle(code).fontSize)))
      expect(identifiers).toHaveLength(7)
      for (const size of identifiers) expect(size).toBeGreaterThanOrEqual(12)
      const lan = permissionList.locator('[data-permission="ACCESS_LOCAL_NETWORK"]')
      await expect(lan.getByRole('heading')).toHaveText(lanTitle)
      await expect(lan).toContainText(lanScope)
      for (const name of ['public', 'byok', 'webdav', 'support']) await expect(view.getByTestId('mobile-privacy-network-' + name)).toBeVisible()
      expect(await view.textContent()).not.toContain('mobile.a5.')
      await w4AssertNoHorizontalOverflow(page)
      await page.locator('header button').first().click()
      await expect(view).toHaveCount(0)
      await expect(privacyButton).toBeVisible()
    }
    expect(served.some(f => /MobilePrivacyView/.test(f))).toBe(true)
    expect(unexpected).toEqual([])
  })
}

test('W4 web feedback keeps diagnostics local and manual update preview does not start a network request', async ({ page }) => {
  let clipboardAllowed = false
  const written: string[] = []
  const fakeBrowser: Array<{ method: string; url: string; body: string | null; referer?: string; referrer?: string }> = []
  await page.exposeFunction('__w4TestClipboardWrite', async (text: string) => {
    if (!clipboardAllowed) throw Error('Synthetic clipboard refusal')
    written.push(text)
  })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: (text: string) => (window as unknown as { __w4TestClipboardWrite: (text: string) => Promise<void> }).__w4TestClipboardWrite(text) },
      configurable: true,
    })
  })
  const unexpected = await start(page)
  await w4Settings(page)
  const update = page.getByRole('button', { name: 'Check for updates', exact: true })
  await expect(update).toBeVisible()
  const dialog = page.getByTestId('mobile-manual-updates')
  await expect(dialog).toHaveCount(0)
  await update.click()
  await expect(dialog.getByRole('status')).toContainText('The browser preview does not check for updates directly')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  const feedback = page.getByTestId('mobile-a5-feedback')
  const issues = 'https://github.com/Lucy77m/GlassNews/issues'
  // Intercept the exact in-browser handoff without reaching GitHub or using the host clipboard.
  await page.route(issues, route => {
    const r = route.request()
    fakeBrowser.push({ method: r.method(), url: r.url(), body: r.postData(), referer: r.headers().referer, referrer: r.headers().referrer })
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Simulated issue tracker only</h1>' })
  })
  expect(written).toEqual([])
  await feedback.click()
  await expect(feedback.locator('..').getByRole('status')).toContainText('could not be copied')
  expect(fakeBrowser).toEqual([])
  expect(written).toEqual([])
  clipboardAllowed = true
  await feedback.click()
  await expect(page.getByRole('heading', { name: 'Simulated issue tracker only' })).toBeVisible()
  expect(written).toEqual(['GlassNews Mobile diagnostics\nPlatform: Web\nApp version: ' + w4WebVersion])
  expect(fakeBrowser).toEqual([{ method: 'GET', url: issues, body: null, referer: undefined, referrer: undefined }])
  expect(unexpected).toEqual([])
})

type W4NativeProbe = {
  releases: Array<{ method: string; url: string; requestId: string; allowLan: boolean; scope: string }>
  feedback: Array<string[]>
  cancelled: string[]
  feedbackResult: 'opened' | 'open_failed' | 'copy_failed'
  releaseStatus: number | 'pending'
  tag: string
  completeLate?: () => void
}
type W4NativeWindow = Window & { __w4NativeProbe: W4NativeProbe }

test('W4 settings actions read installed metadata and distinguish synthetic Android outcomes', async ({ page }) => {
  await page.addInitScript(() => {
    const probe: W4NativeProbe = {
      releases: [], feedback: [], cancelled: [], feedbackResult: 'opened', releaseStatus: 404, tag: 'v0.9.4',
    }
    const promiseMethods = (methods: string[]) => methods.map(name => ({ name, rtype: 'promise' }))
    const lifecycle = ['addListener', 'removeListener']
    Object.assign(window, {
      __w4NativeProbe: probe,
      androidBridge: {},
      Capacitor: {
        PluginHeaders: [
          { name: 'App', methods: promiseMethods([...lifecycle, 'getInfo']) },
          { name: 'GlassNewsAppShortcuts', methods: promiseMethods([...lifecycle, 'consumePendingAction', 'reportFeedback']) },
          { name: 'GlassNewsLanTransfer', methods: promiseMethods(['requestBound', 'cancelBound']) },
        ],
        async nativePromise(plugin: string, method: string, options: Record<string, unknown> | undefined) {
          if (method === 'addListener') return 'w4-fixture-listener'
          if (method === 'removeListener') return undefined
          if (plugin === 'App' && method === 'getInfo') return { name: 'GlassNews', id: 'com.glassnews.app.mobile', version: '0.9.3', build: '913' }
          if (plugin === 'GlassNewsAppShortcuts' && method === 'consumePendingAction') return { action: null }
          if (plugin === 'GlassNewsAppShortcuts' && method === 'reportFeedback') {
            probe.feedback.push(Object.keys(options ?? {}))
            return { status: probe.feedbackResult }
          }
          if (plugin === 'GlassNewsLanTransfer' && method === 'cancelBound') {
            probe.cancelled.push(String(options?.requestId))
            return undefined
          }
          const url = String(options?.url)
          if (plugin === 'GlassNewsLanTransfer' && method === 'requestBound' && url === 'https://api.github.com/repos/Lucy77m/GlassNews/releases/latest') {
            probe.releases.push({
              method: String(options?.method), url, requestId: String(options?.requestId),
              allowLan: options?.allowLan === true, scope: String(options?.scope),
            })
            const ready = (status: number) => ({
              status, url, headers: { 'content-type': 'application/json' },
              data: JSON.stringify({ tag_name: probe.tag, draft: false, prerelease: false }),
            })
            return probe.releaseStatus === 'pending'
              ? new Promise(resolve => { probe.completeLate = () => resolve(ready(200)) })
              : ready(probe.releaseStatus)
          }
          throw Error('Unimplemented synthetic native method')
        },
      },
    })
  })
  const unexpected = await start(page)
  await w4Settings(page)
  const calls = () => page.evaluate(() => (window as W4NativeWindow).__w4NativeProbe.releases)
  expect(await calls()).toEqual([])
  await page.getByTestId('mobile-settings-open-about').click()
  await expect(page.getByTestId('mobile-about-build-kind')).toHaveText('Android installation')
  await expect(page.getByTestId('mobile-about-version')).toHaveText('0.9.3')
  await expect(page.getByTestId('mobile-about-version-code')).toHaveText('913')
  await page.locator('header button').first().click()
  expect(await calls()).toEqual([])
  const feedback = page.getByTestId('mobile-a5-feedback')
  for (const [kind, expected] of [
    ['copy_failed', /could not be copied/],
    ['open_failed', /copied, but the browser could not be opened/],
    ['opened', /was handed off to the browser/],
  ] as const) {
    await page.evaluate(kind => { (window as W4NativeWindow).__w4NativeProbe.feedbackResult = kind }, kind)
    await feedback.click()
    await expect(feedback.locator('..').getByRole('status')).toContainText(expected)
  }
  expect(await page.evaluate(() => (window as W4NativeWindow).__w4NativeProbe.feedback)).toEqual([[], [], []])
  const button = page.getByRole('button', { name: 'Check for updates', exact: true })
  const dialog = page.getByTestId('mobile-manual-updates')
  let count = 0
  for (const [status, tag, expected] of [
    [404, 'v0.9.4', /returned no public stable release/],
    [429, 'v0.9.4', /is limiting requests/],
    [200, 'v0.9.2', /older than your installed 0.9.3/],
    [200, 'v0.9.3', /matches your installed version: 0.9.3/],
    [200, 'v0.9.4', /lists a newer GlassNews release, 0.9.4/],
  ] as const) {
    await page.evaluate(({ status, tag }) => {
      const probe = (window as W4NativeWindow).__w4NativeProbe
      probe.releaseStatus = status
      probe.tag = tag
    }, { status, tag })
    await button.click()
    await expect(dialog.getByRole('status')).toContainText(expected)
    expect(await calls()).toHaveLength(++count)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(await calls()).toHaveLength(count)
  }
  await page.evaluate(() => { (window as W4NativeWindow).__w4NativeProbe.releaseStatus = 'pending' })
  await button.click()
  await expect(dialog.getByRole('status')).toContainText('Checking GitHub Releases')
  await expect.poll(async () => (await calls()).length).toBe(++count)
  const request = (await calls()).at(-1)!
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => (window as W4NativeWindow).__w4NativeProbe.cancelled)).toContain(request.requestId)
  await page.evaluate(() => { (window as W4NativeWindow).__w4NativeProbe.completeLate?.() })
  await expect(dialog).toHaveCount(0)
  for (const observed of await calls()) {
    expect(observed).toMatchObject({ method: 'GET', scope: 'public', allowLan: false, url: 'https://api.github.com/repos/Lucy77m/GlassNews/releases/latest' })
  }
  expect(unexpected).toEqual([])
})
