import { expect, test, type TestInfo } from '@playwright/test'
import { R30_JA_SIZES, r30DropDatabaseCounts, r30FixtureRow, withR30Window, type R30Fixture } from './helpers/r30-windows-fixture'

function requireWindows() {
  test.skip(process.platform !== 'win32', 'R30 native desktop acceptance runs on Windows only')
}

async function observePrefillEgress(fixture: R30Fixture, url: string) {
  const rendererRequests: string[] = []
  fixture.page.on('request', (request) => { if (request.url() === url) rendererRequests.push(request.url()) })
  await fixture.app.evaluate(({ session }, target) => {
    const counts: Record<string, number> = Object.create(null)
    Reflect.set(globalThis, '__r30IsolatedPrefillEgress', counts)
    // Local, disposable Electron sessions. Any request of this one benign fixture URL is canceled.
    const sessions = { default: session.defaultSession, direct: session.fromPartition('glassnews-direct'),
      proxy: session.fromPartition('glassnews-net'), reader: session.fromPartition('persist:reader-web') }
    for (const [name, scope] of Object.entries(sessions)) {
      counts[name] = 0
      scope.webRequest.onBeforeRequest({ urls: [target] }, (_details, callback) => {
        counts[name]++
        callback({ cancel: true })
      })
    }
  }, url)
  return async () => ({ rendererRequests, mainRequests: await fixture.app.evaluate(() =>
    Reflect.get(globalThis, '__r30IsolatedPrefillEgress') as Record<string, number>) })
}

async function attachWindowsJson(info: TestInfo, title: string, value: unknown) {
  await info.attach(title, { body: JSON.stringify(value, null, 2), contentType: 'application/json' })
}

test('R30 W1 Windows edge right-click: no new glass, real Escape/focus and stored read action', async ({}, info) => {
  requireWindows()
  await withR30Window({ frontPageDefault: 'overview' }, async (fixture) => {
    const { page } = fixture
    const row = r30FixtureRow(fixture)
    const menu = page.locator('[data-editorial-context-menu]').filter({ visible: true })
    const glassBefore = await page.locator('[data-glass-host]').count()
    await row.scrollIntoViewIfNeeded()
    const box = await row.boundingBox()
    if (!box) throw Error('Fresh synthetic hotspot row has no real window bounds')
    await row.click({ button: 'right', position: { x: Math.max(1, box.width - 4), y: Math.max(1, box.height - 4) } })
    await expect(menu).toHaveCount(1)
    const rect = await menu.evaluate((element) => {
      const bounds = element.getBoundingClientRect()
      return { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom, width: innerWidth, height: innerHeight }
    })
    expect(rect.left).toBeGreaterThanOrEqual(-1)
    expect(rect.top).toBeGreaterThanOrEqual(-1)
    expect(rect.right).toBeLessThanOrEqual(rect.width + 1)
    expect(rect.bottom).toBeLessThanOrEqual(rect.height + 1)
    await expect(menu.locator('[data-glass-host]')).toHaveCount(0)
    const glassDuring = await page.locator('[data-glass-host]').count()
    expect(glassDuring).toBeLessThanOrEqual(glassBefore)
    await expect(menu.getByRole('menuitem').first()).toBeFocused()
    await page.keyboard.press('End')
    await expect(menu.getByRole('menuitem').last()).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(row).toBeFocused()

    const article = row.locator('..')
    await expect(article).not.toHaveAttribute('data-read', 'true')
    const getRead = () => page.evaluate(() =>
      (window as unknown as { glassNewsDesktop: { readStateList: () => Promise<string[]> } }).glassNewsDesktop.readStateList())
    const before = await getRead()
    expect(before).toEqual([])
    await row.click({ button: 'right' })
    await menu.locator('[data-editorial-action="read"]').click()
    await expect(menu).toHaveCount(0)
    await expect(article).toHaveAttribute('data-read', 'true')
    await expect.poll(() => getRead().then((keys) => keys?.length)).toBeGreaterThan(before.length)
    await attachWindowsJson(info, 'r30-editorial-menu-evidence', {
      input: 'trusted Playwright right-click, End and Escape in Windows Electron',
      viewport: fixture.size, rect, glassBefore, glassDuring, focusRestored: true, writeReadAction: true,
    })
  })
})

test('R30 W1 Windows drop: native modal Markdown, public URL prefill only; no navigation or outgoing request', async ({}, info) => {
  requireWindows()
  await withR30Window({ frontPageDefault: 'overview' }, async (fixture) => {
    const { page } = fixture
    const original = page.url()
    const initial = r30DropDatabaseCounts(fixture)
    const focusBefore = r30FixtureRow(fixture)
    await focusBefore.focus()
    await expect(focusBefore).toBeFocused()

    const fileTransfer = await page.evaluateHandle(() => {
      const dt = new DataTransfer()
      dt.items.add(new File(['# R30 隔离纸面\n\n此次验收的本地 Markdown 正文。'], 'r30-paper.md', { type: 'text/markdown' }))
      return dt
    })
    const cue = page.locator('[data-r30-drop-overlay]')
    try {
      expect(await page.evaluate((dt) => !document.body.dispatchEvent(new DragEvent('dragover', {
        dataTransfer: dt, bubbles: true, cancelable: true,
      })), fileTransfer)).toBe(true)
      await expect(cue).toBeVisible()
      await expect(cue.locator('[data-glass-host]')).toHaveCount(0)
      expect(await page.evaluate((dt) => !document.body.dispatchEvent(new DragEvent('drop', {
        dataTransfer: dt, bubbles: true, cancelable: true,
      })), fileTransfer)).toBe(true)
    } finally { await fileTransfer.dispose() }
    await expect(cue).toHaveCount(0)
    const dialog = page.locator('dialog[data-r30-drop-document]:modal')
    await expect(dialog).toBeVisible({ timeout: 12_000 })
    await expect(dialog.getByRole('heading', { level: 2, name: 'R30 隔离纸面', exact: true })).toBeVisible()
    await expect(dialog.getByText('此次验收的本地 Markdown 正文。', { exact: true })).toBeVisible()
    await expect(dialog.locator('[data-glass-host], img, iframe')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: '关闭', exact: true })).toBeFocused()
    const backgroundInert = () => page.locator('main').evaluate((node) => node instanceof HTMLElement ? node.inert : null)
    await expect.poll(backgroundInert).toBe(true)
    expect(page.url()).toBe(original)
    expect(r30DropDatabaseCounts(fixture)).toEqual({ ...initial, documents: initial.documents + 1 })
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect.poll(backgroundInert).toBe(false)
    await expect(focusBefore).toBeFocused()

    const dropped = 'https://example.org/glassnews-r30-window-only-prefill'
    const observe = await observePrefillEgress(fixture, dropped)
    const beforeUrl = r30DropDatabaseCounts(fixture)
    expect(await page.evaluate((url) => {
      const dt = new DataTransfer()
      dt.setData('text/uri-list', url)
      return !document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
    }, dropped)).toBe(true)
    const draft = page.locator('textarea').filter({ visible: true })
    await expect(draft).toHaveCount(1)
    await expect(draft).toHaveValue(dropped)
    expect(page.url()).toBe(original)
    // Do not submit. Observe one short, explicit quiet interval for accidental delayed export/fetch.
    await page.waitForTimeout(500)
    const afterUrl = r30DropDatabaseCounts(fixture)
    expect(afterUrl).toEqual(beforeUrl)
    const egress = await observe()
    expect(egress).toEqual({ rendererRequests: [], mainRequests: { default: 0, direct: 0, proxy: 0, reader: 0 } })
    await attachWindowsJson(info, 'r30-drag-and-drop-evidence', {
      input: 'synthetic Chromium DataTransfer sent through the real Windows Electron renderer',
      physicalExplorerDrag: 'NOT_RUN', nativeModal: true, visibleDocument: true, escapedAndFocusRestored: true,
      navigationUnchanged: true, beforeUrl, afterUrl, egress,
    })
  })
})

test('R30 W2 Windows actual three curation actions, five-second Undo, Settings restoration', async ({}, info) => {
  requireWindows()
  const { exerciseR30Curation } = await import('./helpers/r30-curation-reading')
  await withR30Window({ frontPageDefault: 'overview' }, (fixture) => exerciseR30Curation(fixture, info))
})

for (const size of R30_JA_SIZES) {
  test(`R30 W3 Windows Japanese deep-view states and four-view geometry ${size.width}×${size.height}`, async ({}, info) => {
    requireWindows()
    const { verifyR30JaDeepViews } = await import('./helpers/r30-ja-deepviews')
    await withR30Window({ locale: 'ja-JP', size }, (fixture) => verifyR30JaDeepViews(fixture, info))
  })
}

test('R30 W3 Windows keyboard journey with local bilingual content and actual prior-day reading resume', async ({}, info) => {
  requireWindows()
  const { exerciseR30Reading } = await import('./helpers/r30-curation-reading')
  await withR30Window({ priorReading: true }, (fixture) => exerciseR30Reading(fixture, info))
})

for (const scale of [1.25, 1.5] as const) {
  test(`R30 Windows DPR ${scale} five real views: no clipping, ≤8 hosts, zero idle/away-mouse draws`, async ({}, info) => {
    requireWindows()
    test.setTimeout(150_000)
    const [{ verifyR30DpiOptics }, { installR30GitHubFixture }] = await Promise.all([
      import('./helpers/r30-dpi-optics'), import('./helpers/r30-ja-deepviews'),
    ])
    await withR30Window({ locale: 'ja-JP', scale }, async (fixture) => {
      await installR30GitHubFixture(fixture)
      await verifyR30DpiOptics(fixture, info)
    })
  })
}
