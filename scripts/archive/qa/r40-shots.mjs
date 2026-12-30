// node scripts/archive/qa/r40-shots.mjs --page=front,topic,heat,trend,newsstand --width=1440
// 断网，串行，一次性资料目录。可附加 --locale=ja-JP --paper=studio-white
import { registerHooks } from 'node:module'
const hook = registerHooks({
  resolve(name, context, next) {
    const bare = /^\.\.?\//.test(name) && !/\.[a-z]+$/.test(name) && context.parentURL?.endsWith('.ts')
    return next(bare ? name + '.ts' : name, context)
  },
})
const { isDeskPaper, DESK_PAPER_FALLBACK } = await import('../../../src/settings/desk-paper.ts')
const { withR39Window, applyR39Settings } = await import('../../../e2e/helpers/r39-dense-fixture.ts')
const { openR30View } = await import('../../../e2e/helpers/r30-windows-fixture.ts')
hook.deregister()

const option = (name, fallback) => process.argv.find(arg => arg.startsWith('--' + name + '='))?.split('=')[1] ?? fallback
const width = Number(option('width', 1440))
const paper = option('paper', 'studio-white')
const language = option('locale', 'zh-CN')
const batch = option('batch', 'latest')
const pages = option('page', 'front').split(',')
if (![paper, language, batch, ...pages].every(key => /^[a-z0-9-]+$/i.test(key))) throw Error('Invalid shot name')
const size = { width, height: width < 1440 ? 760 : 900 }
await withR39Window({ size, paperTheme: paper }, async fixture => {
  const { page } = fixture
  page.setDefaultTimeout(6500)
  const views = page.locator('[data-pulse-views] [role=radiogroup]')
  async function library(name) {
    await openR30View(fixture, 'watchlist')
    await page.getByRole('tab', { name }).first().click()
  }
  const actions = {
    front: () => page.locator('[data-front-page-lead]').waitFor(),
    async topic() {
      await page.locator('[data-pulse-key-row="r39-topic-000"]').click()
      await page.locator('#topic-spread-timeline').waitFor()
    },
    heat: () => views.first().getByRole('radio').nth(1).click(),
    async month() {
      await actions.heat()
      await views.nth(1).getByRole('radio').nth(2).click()
    },
    async trend() {
      await actions.heat()
      await views.nth(1).getByRole('radio').nth(1).click()
    },
    async newsstand() {
      await openR30View(fixture, 'channels')
      await page.locator('article ol li').first().waitFor()
    },
    async settings() {
      await page.keyboard.press('Control+,')
      await page.locator('[data-r29-settings-tab-label="appearance"]').click()
    },
    async help() {
      await page.keyboard.press('?')
      await page.locator('dialog .gn-modal-frame').waitFor()
    },
    async search() {
      await page.keyboard.press('Control+k')
      await page.locator('input[role=combobox]').fill('机器人')
      await page.locator('#command-results [role=option]').first().waitFor()
    },
    async history() { await library(/^最近阅读/) },
    async highlights() { await library(/^高亮摘录/) },
    async dossier() { await library(/^选题单/) },
    async empty() {
      await openR30View(fixture, 'watchlist')
      await page.getByRole('tab', { name: /^本地文档/ }).first().click()
    },
  }
  if (language !== 'zh-CN' || isDeskPaper(paper)) await applyR39Settings(fixture, {
    appearance: { language, deskPaper: paper, paperTheme: DESK_PAPER_FALLBACK[paper] ?? paper },
  })
  for (const [i, key] of pages.entries()) {
    if (i) {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await openR30View(fixture, 'realtime')
    }
    await actions.front()
    await actions[key]()
    await page.mouse.move(2, 2)
    await page.waitForTimeout(500)
    const path = 'artifacts/r40/' + batch + '/' + [paper, language, width, key].join('-') + '.png'
    await page.screenshot({ path })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    console.log(path, { overflow })
    if (overflow > 0) process.exitCode = 1
  }
})
