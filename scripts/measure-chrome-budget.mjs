import { mkdirSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'

// Node 24 runs the existing TS fixture directly. Resolve its extensionless import only.
const hook = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === './schema-version' ? specifier + '.ts' : specifier, context)
  },
})
const { withR30Window, openR30View, openR30FixtureArticle, resizeR30 } =
  await import('../e2e/helpers/r30-windows-fixture.ts')
hook.deregister()
const output = process.argv.includes('--preview') ? 'artifacts/r38-preview'
  : process.argv.includes('--after') ? 'artifacts/r38-after' : 'artifacts/r38-baseline'
mkdirSync(output, { recursive: true })
const samples = []

function measure() {
  const visible = el => {
    const r = el.getBoundingClientRect()
    return r.width && r.height && r.bottom > 0 && r.top < innerHeight && r.left < innerWidth &&
      r.right > 0 && el.checkVisibility({ checkOpacity: true, visibilityProperty: true })
  }
  const controls = 'button,a[href],input,select,[role=tab],[role=radio]'
  const top = el => el && visible(el) ? el.getBoundingClientRect().top : null
  function column(name, content) {
    const root = document.querySelector('[data-workspace-' + name + ']')
    const start = top(root?.querySelector(content))
    if (start === null) return { rows: null, start }
    const centers = []
    for (const item of root.querySelectorAll(controls)) {
      const rect = item.getBoundingClientRect()
      if (!visible(item) || rect.bottom > start + 1) continue
      const y = rect.top + rect.height / 2
      if (!centers.some(c => Math.abs(c - y) < 9)) centers.push(y)
    }
    return { rows: centers.length, start }
  }
  const main = column('main', '[data-reader-body]')
  const rail = column('rail', '[data-pulse-key-row],.gn-feed-row')
  const hosts = [...document.querySelectorAll('[data-glass-host]')].filter(visible)
  return {
    width: innerWidth, height: innerHeight, paper: document.documentElement.dataset.paper,
    chromeRows: { main: main.rows, rail: rail.rows }, railFirstItemTop: rail.start,
    bodyFirstParagraphTop: top(document.querySelector('[data-reader-body] [data-block-index="0"]')),
    glassHosts: hosts.length,
    singleItemGlassCapsules: hosts.filter(h => [h, ...h.querySelectorAll(controls)]
      .filter(el => el.matches(controls) && visible(el)).length === 1).length,
    horizontalOverflowPx: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }
}

await withR30Window({}, async fixture => {
  const { page } = fixture
  async function capture(view) {
    await page.mouse.move(2, 2)
    await page.evaluate(() => document.fonts.ready.then(() => true))
    await page.waitForTimeout(550)
    const sample = { view, ...await page.evaluate(measure) }
    const file = sample.paper + '-' + sample.width + '-' + view + '.png'
    await page.screenshot({ path: join(output, file) })
    samples.push({ ...sample, file })
    writeFileSync(join(output, 'metrics.json'), JSON.stringify(samples, null, 2))
    console.log(JSON.stringify(sample))
  }
  for (const paperTheme of ['studio-white', 'charcoal-ink']) {
    await page.evaluate(async paperTheme => {
      const api = window.glassNewsDesktop
      const current = await api.getSettings()
      await api.saveSettings({ ...current, appearance: { ...current.appearance, paperTheme } })
    }, paperTheme)
    await page.reload()
    await page.waitForFunction(theme => document.documentElement.dataset.paper === theme, paperTheme)
    for (const [width, height] of [[1180, 760], [1440, 900]]) {
      await resizeR30(fixture, width, height)
      await openR30View(fixture, 'realtime')
      const reader = await openR30FixtureArticle(fixture)
      await capture('realtime')
      if (samples.length === 1) {
        await reader.locator('button[aria-pressed=false]:has(.lucide-bookmark)').click()
        await reader.locator('.lucide-bookmark-check').waitFor()
        await page.waitForTimeout(4000)
      }
      for (const view of ['channels', 'github', 'watchlist', 'ai_desk']) {
        await openR30View(fixture, view)
        if (view === 'watchlist') {
          await page.getByRole('tab', { name: /^收藏文章/ }).first().click()
          await page.locator('[data-workspace-rail] .gn-feed-row').first().waitFor()
        }
        await capture(view)
      }
      await openR30View(fixture, 'realtime')
      for (const [view, key, selector] of [
        ['settings', 'Control+,', '[data-r29-settings-tab-label="appearance"]'],
        ['copilot', 'Control+Shift+A', '[data-copilot-drawer]'],
      ]) {
        await page.keyboard.press(key)
        await page.locator(selector).waitFor()
        await capture(view)
        await page.keyboard.press('Escape')
        await page.locator(selector).waitFor({ state: 'hidden' })
      }
    }
  }
})

