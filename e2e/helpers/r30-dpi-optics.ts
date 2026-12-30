import { expect, type Locator, type Page, type TestInfo } from '@playwright/test'
import { translate, type I18nKey } from '../../src/i18n'
import { openR30FixtureArticle, openR30View, r30OrbitalParagraph, R30_ARTICLES, type R30Fixture } from './r30-windows-fixture'

const VIEWS = ['realtime', 'channels', 'github', 'watchlist', 'ai_desk'] as const
type View = typeof VIEWS[number]
type Dpi = 1.25 | 1.5
type Point = { x: number; y: number }
type Measure = { locator: Locator; label: string; singleLine?: boolean }
const STABLE_FRAMES = 24

function localized(fixture: R30Fixture, key: I18nKey) {
  return translate(fixture.locale, key)
}

function visibleSurfaceSelector(fixture: R30Fixture, view: View) {
  // The offline Channels overview is a labelled newsstand region, not a SplitWorkspace.
  return view === 'channels'
    ? 'section[aria-label=' + JSON.stringify(localized(fixture, 'common.newsstandOverview')) + ']'
    : '[data-workspace-main]'
}

async function realWindowDpi(fixture: R30Fixture) {
  const { app, page, profile } = fixture
  const handle = await app.browserWindow(page)
  let windowId: number
  try {
    windowId = await handle.evaluate(win => win.id)
  } finally {
    await handle.dispose()
  }
  return app.evaluate(({ app: runtime, BrowserWindow, screen }, expected) => {
    const win = BrowserWindow.fromId(expected.windowId)
    if (!win) throw new Error('Playwright page is not backed by a real BrowserWindow')
    const display = screen.getDisplayMatching(win.getBounds())
    return {
      platform: process.platform,
      electron: process.versions.electron,
      launchScale: runtime.commandLine.getSwitchValue('force-device-scale-factor'),
      freshProfile: runtime.getPath('userData').toLowerCase() === expected.profile.toLowerCase(),
      windowCount: BrowserWindow.getAllWindows().length,
      realWindowsHandle: win.getNativeWindowHandle().some(byte => byte !== 0),
      visible: win.isVisible() && !win.isMinimized(),
      zoomFactor: win.webContents.getZoomFactor(),
      contentBounds: win.getContentBounds(),
      outerBounds: win.getBounds(),
      display: { scaleFactor: display.scaleFactor, bounds: display.bounds, workArea: display.workArea },
    }
  }, { windowId, profile })
}

async function prepareView(fixture: R30Fixture, view: View): Promise<Measure[]> {
  const { page } = fixture
  const title = R30_ARTICLES[0].title
  await openR30View(fixture, view)
  switch (view) {
    case 'realtime': {
      const article = await openR30FixtureArticle(fixture)
      const heading = article.getByRole('heading', { level: 1 })
      // The true bilingual heading includes both the original and cached translation.
      await expect(heading).toContainText(title)
      const paragraph = article.locator('[data-reader-body] [data-block-index="0"]')
      await expect(paragraph).toContainText(r30OrbitalParagraph(0))
      return [
        { locator: heading, label: 'cached hotspot article headline' },
        { locator: paragraph, label: 'real cached article paragraph' },
      ]
    }
    case 'channels': {
      const name = localized(fixture, 'common.newsstandOverview')
      const newsstand = page.getByRole('region', { name, exact: true })
      return [
        { locator: newsstand.getByText(name, { exact: true }), label: 'newsstand headline' },
        { locator: newsstand.getByRole('button', { name: localized(fixture, 'channels.manageSources'), exact: true }), label: 'newsstand manage sources', singleLine: true },
        { locator: newsstand.getByRole('tablist').getByRole('tab', { selected: true }).first(), label: 'selected newsstand category', singleLine: true },
        { locator: newsstand.getByRole('heading', { name: localized(fixture, 'channels.thereAreCurrentlyNoActivated'), exact: true }), label: 'honest offline no-enabled-sources headline' },
      ]
    }
    case 'github': {
      const repo = page.locator('button[data-github-repo]').first()
      await expect(repo, 'GitHub must have a real fixture row, not a pending/empty stand-in').toBeVisible()
      await repo.click()
      const name = await repo.getAttribute('data-github-repo')
      expect(name, 'fixture repository full name').toMatch(/^[^/]+\/[^/]+$/)
      const article = page.getByRole('article', { name: localized(fixture, 'github.githubRepositoryIntensiveReading'), exact: true })
      return [
        { locator: repo.locator('strong').first(), label: 'fixture GitHub repository result', singleLine: true },
        { locator: article.getByRole('heading', { name: name!.split('/')[1], exact: true, level: 1 }), label: 'opened repository headline' },
      ]
    }
    case 'watchlist': {
      const savedTabs = page.getByRole('tablist', { name: localized(fixture, 'common.switchBetweenFollowingAndFavorites'), exact: true })
      const savedTab = savedTabs.getByRole('tab').filter({ hasText: localized(fixture, 'r41.watch.saved') })
      await savedTab.click()
      await expect(savedTab).toHaveAttribute('aria-selected', 'true')
      const rail = page.getByRole('complementary', { name: localized(fixture, 'watchlist.followAndFavoriteList'), exact: true })
      const exactOriginal = page.locator('[data-list-title][title=' + JSON.stringify(title) + ']')
        .or(page.locator('[data-list-title]').filter({ hasText: new RegExp('^' + title + '$') }))
      const savedRow = rail.getByRole('button').filter({ has: exactOriginal })
      await expect(savedRow, 'article must be present in the actual saved list').toBeVisible()
      await savedRow.click()
      const contents = page.getByRole('region', { name: localized(fixture, 'watchlist.followAndCollectContentArea'), exact: true })
      const heading = contents.getByRole('heading', { level: 1 })
      await expect(heading).toContainText(title)
      return [
        { locator: savedTab, label: 'saved articles tab', singleLine: true },
        { locator: heading, label: 'saved fixture article headline' },
      ]
    }
    case 'ai_desk': {
      const discussion = page.locator('[data-workspace-main]')
      const selector = discussion.getByRole('combobox', { name: localized(fixture, 'common.currentResearchAndJudgmentIssues'), exact: true })
      await expect(selector).toHaveValue(R30_ARTICLES[0].topicId)
      await expect(selector.locator('option:checked')).toHaveText(title)
      const unresolved = discussion.locator('#unavailable-topic-panel')
      const headline = unresolved.getByRole('status').locator('strong').filter({ hasText: title })
      await expect(headline).toHaveText(title)
      await expect(unresolved.getByRole('button', {
        name: localized(fixture, 'aiDesk.startRealResearchAndJudgment'), exact: true,
      })).toBeDisabled()
      return [
        { locator: unresolved.getByRole('heading', { name: localized(fixture, 'common.thereIsCurrentlyNoResearch'), exact: true }),
          label: 'actual AI Desk honest no-results headline (no model run)' },
        { locator: headline, label: 'selected fixture debate topic' },
        { locator: unresolved.getByRole('button').getByText(r30OrbitalParagraph(0), { exact: true }), label: 'real fixture source excerpt in AI Desk' },
      ]
    }
  }
}

async function saveRealFixtureArticle(fixture: R30Fixture) {
  const { page } = fixture
  const toolbar = page.getByRole('toolbar', { name: localized(fixture, 'common.textReadingTools'), exact: true })
  await toolbar.getByRole('button', { name: localized(fixture, 'modals.collect'), exact: true }).click()
  await expect(toolbar.getByRole('button', { name: localized(fixture, 'common.cancelFavorites'), exact: true })).toBeVisible()
}

/** Range over visible text nodes exposes the unellipsized line geometry. SVG icons and SR-only notes are not text samples. */
async function sampleText({ locator, label, singleLine = false }: Measure) {
  await expect(locator, label).toBeVisible()
  await locator.scrollIntoViewIfNeeded()
  return locator.evaluate((root, sample) => {
    const tree = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const lines: { x: number; y: number; width: number; height: number }[] = []
    const parts: string[] = []
    let clipped = 0
    let vertical = false
    for (let child = tree.nextNode(); child; child = tree.nextNode()) {
      const text = child.textContent?.trim()
      const parent = child.parentElement
      if (!text || !parent || parent.closest('[aria-hidden="true"],.sr-only,svg')) continue
      const style = getComputedStyle(parent)
      if (style.visibility !== 'visible' || style.display === 'none') continue
      vertical ||= style.writingMode !== 'horizontal-tb'
      let left = 0, top = 0
      let right = document.documentElement.clientWidth, bottom = document.documentElement.clientHeight
      for (let clip: HTMLElement | null = parent; clip && clip !== document.documentElement; clip = clip.parentElement) {
        const css = getComputedStyle(clip)
        const r = clip.getBoundingClientRect()
        // A line may wrap naturally; only non-visible portions count as clipped.
        if (css.overflowX !== 'visible' && clip.clientWidth > 0) {
          left = Math.max(left, r.left + clip.clientLeft)
          right = Math.min(right, r.left + clip.clientLeft + clip.clientWidth)
        }
        if (css.overflowY !== 'visible' && clip.clientHeight > 0) {
          top = Math.max(top, r.top + clip.clientTop)
          bottom = Math.min(bottom, r.top + clip.clientTop + clip.clientHeight)
        }
      }
      const range = document.createRange()
      range.selectNodeContents(child)
      const rects = [...range.getClientRects()].filter(rect => rect.width > 0.5 && rect.height > 0.5)
      if (!rects.length) continue
      parts.push(text)
      for (const rect of rects) {
        lines.push({ x: rect.x, y: rect.y, width: rect.width, height: rect.height })
        clipped = Math.max(clipped, left - rect.left, rect.right - right, top - rect.top, rect.bottom - bottom)
      }
    }
    // Group same line by baseline surrogate; bold/normal text can have slightly different font boxes.
    const centres: number[] = []
    for (const rect of lines) {
      const middle = rect.y + rect.height / 2
      if (centres.every(row => Math.abs(middle - row) > 5)) centres.push(middle)
    }
    const text = parts.join(' ')
    const font = Number.parseFloat(getComputedStyle(root).fontSize)
    const narrowStack = text.length > 4 && centres.length > 1 && lines.every(fragment => fragment.width < 1.55 * font)
    return {
      label: sample.label,
      text,
      lines: centres.length,
      fragments: lines,
      vertical,
      narrowStack,
      clippedCssPx: clipped,
      ok: parts.length > 0 && lines.length > 0 && !vertical && !narrowStack && clipped <= 1 && (!sample.singleLine || centres.length === 1),
    }
  }, { label, singleLine })
}

async function readViewLayout(page: Page, mainSelector = '[data-workspace-main]') {
  return page.evaluate(async selector => {
    await document.fonts.ready
    const root = document.documentElement
    const hosts = [...document.querySelectorAll<HTMLElement>('[data-glass-host]')]
    const visible = hosts.filter(host => {
      const bounds = host.getBoundingClientRect()
      return bounds.right > 0 && bounds.left < innerWidth && bounds.bottom > 0 && bounds.top < innerHeight &&
        bounds.width > 0 && bounds.height > 0 && getComputedStyle(host).visibility === 'visible'
    })
    const paneOverflows = [...document.querySelectorAll<HTMLElement>(selector + ',[data-workspace-rail]')].flatMap(pane =>
      pane.clientWidth > 0 && pane.clientHeight > 0 ? [{
        role: pane.matches(selector) ? 'main' : 'rail',
        width: pane.clientWidth, scrollWidth: pane.scrollWidth, overflowX: Math.max(0, pane.scrollWidth - pane.clientWidth),
      }] : [],
    )
    return {
      viewport: { width: innerWidth, height: innerHeight },
      paneOverflows,
      dpr: devicePixelRatio,
      htmlLanguage: root.lang,
      overflowX: Math.max(0, root.scrollWidth - root.clientWidth),
      glassHosts: hosts.length,
      glassVisible: visible.length,
      glassReady: visible.filter(host => host.hasAttribute('data-glass-ready')).length,
    }
  }, mainSelector)
}

async function safeMousePath(page: Page, mainSelector: string): Promise<Point[]> {
  return page.evaluate(selector => {
    const main = document.querySelector(selector)
    if (!main) throw new Error('No real visible view surface under the DPI probe: ' + selector)
    const bounds = main.getBoundingClientRect()
    const clips = [...document.querySelectorAll('[data-glass-host]')].map(el => el.getBoundingClientRect())
    const left = Math.ceil(Math.max(2, bounds.left + 22))
    const top = Math.ceil(Math.max(2, bounds.top + 22))
    const right = Math.floor(Math.min(innerWidth - 2, bounds.right - 22))
    const bottom = Math.floor(Math.min(innerHeight - 2, bounds.bottom - 22))
    for (const part of [0.72, 0.62, 0.8, 0.52, 0.9, 0.42, 0.32]) {
      const y = Math.round(top + (bottom - top) * part)
      for (let x = left; x + 84 <= right; x += 25) {
        const sweep = Array.from({ length: 13 }, (_, index) => ({ x: x + index * 7, y }))
        if (sweep.every(point => {
          const target = document.elementFromPoint(point.x, point.y)
          return target && main.contains(target) &&
            !target.closest('[data-glass-host],button,a,input,textarea,select,summary,[role="button"],[role="menuitem"]') &&
            clips.every(rect => point.x < rect.left || point.x >= rect.right || point.y < rect.top || point.y >= rect.bottom)
        })) return sweep
      }
    }
    throw new Error('No safe real pointer path in main content outside every glass host and actionable item')
  }, mainSelector)
}

type OpticsProbe = {
  draws: number
  mouse: { x: number; y: number; trusted: boolean; onGlass: boolean }[]
  recordingInput: boolean
  restore: () => void
}
type OpticsWindow = Window & { __r30DpiOptics?: OpticsProbe }

async function installDrawProbe(page: Page) {
  return page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    if (!gl) throw new Error('Real WebGL2 context is not available')
    // Only the scratch availability context is released; the app's real contexts stay untouched.
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    const browser = window as OpticsWindow
    if (browser.__r30DpiOptics) throw new Error('Unexpected overlapping DPI fixture probes')
    const prototype = WebGL2RenderingContext.prototype
    const names = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'] as const
    const originals = names.map(name => ({ name, method: prototype[name], descriptor: Object.getOwnPropertyDescriptor(prototype, name) }))
    if (originals.some(({ method }) => typeof method !== 'function')) {
      throw new Error('Missing WebGL2 draw method; cannot observe rendering')
    }
    const onMouse = (event: MouseEvent) => {
      if (!probe.recordingInput || probe.mouse.length >= 70) return
      probe.mouse.push({
        x: event.clientX, y: event.clientY, trusted: event.isTrusted,
        onGlass: event.target instanceof Element && Boolean(event.target.closest('[data-glass-host]')),
      })
    }
    const probe: OpticsProbe = {
      draws: 0, mouse: [], recordingInput: false,
      restore: () => {
        for (const { name, descriptor } of originals) {
          if (descriptor) Object.defineProperty(prototype, name, descriptor)
          else Reflect.deleteProperty(prototype, name)
        }
        window.removeEventListener('mousemove', onMouse, true)
        delete browser.__r30DpiOptics
      },
    }
    browser.__r30DpiOptics = probe
    window.addEventListener('mousemove', onMouse, true)
    for (const { name, method, descriptor } of originals) {
      Object.defineProperty(prototype, name, {
        ...descriptor, configurable: true, value(this: WebGL2RenderingContext, ...args: unknown[]) {
          probe.draws += 1
          return Reflect.apply(method, this, args)
        },
      })
    }
    return names.length
  })
}

async function sampleWebgl(page: Page, path: Point[]) {
  // Leave prior hover state before counting. The subsequent 12 moves are real Playwright pointer input.
  await page.mouse.move(path[0].x, path[0].y)
  try {
    const methods = await installDrawProbe(page)
    const settled = await page.evaluate(async frames => {
      const probe = (window as OpticsWindow).__r30DpiOptics!
      const cutoff = performance.now() + 5200
      let remaining = frames
      let last = probe.draws
      while (remaining > 0 && performance.now() < cutoff) {
        await new Promise(requestAnimationFrame)
        remaining = last === probe.draws ? remaining - 1 : frames
        last = probe.draws
      }
      probe.draws = 0
      return remaining === 0
    }, STABLE_FRAMES)
    const idle = await page.evaluate(async frames => {
      const probe = (window as OpticsWindow).__r30DpiOptics!
      for (let n = 0; n < frames; n += 1) await new Promise(requestAnimationFrame)
      const draws = probe.draws
      probe.draws = 0
      probe.recordingInput = true
      return draws
    }, STABLE_FRAMES)
    for (const point of path.slice(1)) {
      await page.mouse.move(point.x, point.y)
      // Separate genuine moves across frames so Chromium does not coalesce the evidence.
      await page.evaluate(() => new Promise(requestAnimationFrame))
    }
    const motion = await page.evaluate(async frames => {
      const probe = (window as OpticsWindow).__r30DpiOptics!
      for (let n = 0; n < frames; n += 1) await new Promise(requestAnimationFrame)
      return { draws: probe.draws, observed: probe.mouse }
    }, STABLE_FRAMES)
    const expected = path.slice(1)
    // Fractional device pixels may be rounded to the nearest CSS pixel at the native boundary.
    const samePoint = (a: Point, b: Point) => Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1
    const safeTrusted = motion.observed.every(observed => observed.trusted && !observed.onGlass)
    const matchingTrustedSequence = safeTrusted && motion.observed.length === expected.length &&
      expected.every((point, index) => samePoint(motion.observed[index], point))
    const offPathEventCount = motion.observed.filter(observed => !expected.some(point => samePoint(observed, point))).length
    return {
      methods, settled, idleDraws: idle, mouseDraws: motion.draws,
      idleFrames: STABLE_FRAMES, postMotionFrames: STABLE_FRAMES,
      requestedPath: path, observed: motion.observed, matchingTrustedSequence, offPathEventCount, safeTrusted,
    }
  } finally {
    await page.evaluate(() => (window as OpticsWindow).__r30DpiOptics?.restore()).catch(() => {})
  }
}

async function recordCleanOpticsAttempt(page: Page, mainSelector: string) {
  const first = await sampleWebgl(page, await safeMousePath(page, mainSelector))
  const attempts = [first]
  // Only repeat a contaminated stimulus, never actual draws, unsettled output, untrusted/over-glass events,
  // or a genuine clean-path mismatch. Keep all raw attempts in the receipt.
  if (first.settled && first.idleDraws === 0 && first.mouseDraws === 0 &&
      !first.matchingTrustedSequence && first.safeTrusted && first.offPathEventCount > 0) {
    attempts.push(await sampleWebgl(page, await safeMousePath(page, mainSelector)))
  }
  return { ...attempts[attempts.length - 1], attempts }
}

/** One actual Windows Electron instance for one DPI, supplied by the serial calling spec. */
export async function verifyR30DpiOptics(fixture: R30Fixture, info: TestInfo) {
  const { page, scale } = fixture
  if (scale !== 1.25 && scale !== 1.5) throw new Error('W6 requires an app-local device scale of 1.25 or 1.5')
  const dpi: Dpi = scale
  const receipt: {
    scenario: string
    targetDpr: Dpi
    requestedCssViewport: R30Fixture['requestedSize']
    realizedCssViewport: R30Fixture['size']
    calibration?: R30Fixture['dpiCalibration']
    runtime?: Awaited<ReturnType<typeof realWindowDpi>>
    startup?: Awaited<ReturnType<typeof readViewLayout>>
    topLevelError?: string
    views: Record<string, unknown>[]
    failures: string[]
    pageErrors: string[]
  } = {
    scenario: 'Actual Windows BrowserWindow / Chromium app-local compositor scale; no OS scale change, no web zoom, no device metrics emulation, local test inputs only',
    targetDpr: dpi, requestedCssViewport: fixture.requestedSize, realizedCssViewport: fixture.size,
    calibration: fixture.dpiCalibration, views: [], failures: [], pageErrors: [],
  }
  const pageError = (err: Error) => receipt.pageErrors.push(err.message)
  page.on('pageerror', pageError)
  try {
    const runtime = receipt.runtime = await realWindowDpi(fixture)
    receipt.startup = await readViewLayout(page)
    await expect.poll(() => page.evaluate(() => window.devicePixelRatio)).toBe(dpi)
    expect(runtime.platform).toBe('win32')
    expect(runtime.launchScale).toBe(String(dpi))
    expect(runtime.zoomFactor).toBe(1)
    expect(runtime.freshProfile && runtime.visible && runtime.realWindowsHandle).toBe(true)
    expect(runtime.windowCount).toBe(1)
    const calibration = fixture.dpiCalibration
    if (!calibration) throw new Error('Missing actual Windows native/CSS DPI calibration')
    expect(calibration.effectiveDpr).toBe(dpi)
    expect(calibration.zoomFactor).toBe(1)
    expect(runtime.contentBounds).toEqual(calibration.nativeContentBounds)
    expect(receipt.startup.viewport).toEqual(calibration.rendererViewport)
    expect(receipt.startup.viewport).toEqual(fixture.size)

    for (const view of VIEWS) {
      const entry: Record<string, unknown> = { view }
      receipt.views.push(entry)
      try {
        const specimens = await prepareView(fixture, view)
        const surface = visibleSurfaceSelector(fixture, view)
        entry.surface = surface
        await expect(page.locator(surface), 'visible real view surface: ' + view).toBeVisible()
        const button = page.locator('button:has([data-r29-nav-label="' + view + '"])')
        await expect(button, 'active native nav ' + view).toHaveAttribute('aria-current', 'page')
        await page.evaluate(async () => { await document.fonts.ready })
        const text = []
        for (const id of VIEWS) {
          text.push(await sampleText({ locator: page.locator('[data-r29-nav-label="' + id + '"]'),
            label: 'sidebar ' + id, singleLine: true }))
        }
        for (const specimen of specimens) text.push(await sampleText(specimen))
        entry.text = text
        await expect.poll(async () => (await readViewLayout(page, surface)).glassReady, { message: 'visible real WebGL glass host ' + view })
          .toBeGreaterThan(0)
        const layout = entry.layout = await readViewLayout(page, surface)
        const optics = entry.optics = await recordCleanOpticsAttempt(page, surface)
        const png = await page.screenshot({ path: info.outputPath('dpi-' + dpi + '-' + view + '.png'), scale: 'device' })
        const pngDimensions = entry.devicePng = { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
        await info.attach('dpi-' + dpi + '-' + view, { body: png, contentType: 'image/png' })

        const reasons = [
          ...text.filter(sample => !sample.ok).map(sample => 'text geometry ' + sample.label),
          ...(layout.dpr !== dpi ? ['incorrect renderer DPR'] : []),
          ...(layout.htmlLanguage !== fixture.locale ? ['incorrect visible locale'] : []),
          ...(layout.viewport.width !== fixture.size.width || layout.viewport.height !== fixture.size.height ? ['renderer viewport changed after native DPI calibration'] : []),
          ...(layout.overflowX !== 0 ? ['root horizontal overflow'] : []),
          ...(!layout.paneOverflows.some(pane => pane.role === 'main') ? ['real main pane absent'] : []),
          ...layout.paneOverflows.filter(pane => pane.overflowX !== 0).map(pane => pane.role + ' horizontal overflow'),
          ...(layout.glassHosts > 5 || layout.glassReady === 0 ? ['glass host budget or real readiness'] : []),
          ...(!optics.settled || optics.idleDraws !== 0 || optics.mouseDraws !== 0 || !optics.matchingTrustedSequence ? ['WebGL did not settle to zero during idle and real non-glass pointer movement'] : []),
          ...(pngDimensions.width <= layout.viewport.width || pngDimensions.height <= layout.viewport.height ||
              Math.abs(pngDimensions.width - layout.viewport.width * dpi) > 1 ||
              Math.abs(pngDimensions.height - layout.viewport.height * dpi) > 1 ? ['device screenshot physical dimensions do not match DPR'] : []),
        ]
        entry.failures = reasons
        receipt.failures.push(...reasons.map(reason => view + ': ' + reason))
        if (view === 'realtime') await saveRealFixtureArticle(fixture)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        entry.error = message
        receipt.failures.push(view + ': ' + message)
        const screenshot = await page.screenshot({ path: info.outputPath('dpi-' + dpi + '-' + view + '-failed.png'), scale: 'device' }).catch(() => undefined)
        if (screenshot) await info.attach('dpi-' + dpi + '-' + view + '-failed', { body: screenshot, contentType: 'image/png' })
      }
    }
    expect(receipt.views.map(view => view.view)).toEqual([...VIEWS])
    expect(receipt.pageErrors, 'real renderer page errors during the DPI sweep').toEqual([])
    expect(receipt.failures, 'five-view native DPI and optics receipts').toEqual([])
  } catch (error) {
    receipt.topLevelError = error instanceof Error ? error.message : String(error)
    throw error
  } finally {
    page.off('pageerror', pageError)
    await info.attach('DPI ' + dpi + ' native compositor evidence', {
      body: JSON.stringify(receipt, null, 2), contentType: 'application/json',
    })
  }
}
