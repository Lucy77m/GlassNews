import { mkdirSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { measure } from '../qa/r38-metrics.mjs'
import { join } from 'node:path'

// Node 24 runs the existing TS fixture directly. Resolve its extensionless import only.
const hook = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === './schema-version' ? specifier + '.ts' : specifier, context)
  },
})
const { withR30Window, openR30View, openR30FixtureArticle, resizeR30 } =
  await import('../../e2e/helpers/r30-windows-fixture.ts')
hook.deregister()
const output = process.argv.includes('--preview') ? 'artifacts/r38-preview'
  : process.argv.includes('--after') ? 'artifacts/r38-after' : 'artifacts/r38-baseline'
mkdirSync(output, { recursive: true })
const samples = []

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
