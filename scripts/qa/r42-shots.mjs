// node scripts/qa/r42-shots.mjs --batch=after --variants=studio-white:zh-CN:1440 --page=front,topic
// 断网，串行，一次性资料目录。每个变体复用同一个窗口，截图存到 artifacts/r42/<batch>/
import { mkdirSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
const hook = registerHooks({
  resolve(name, context, next) {
    const bare = /^\.\.?\//.test(name) && !/\.[a-z]+$/.test(name) && context.parentURL?.endsWith('.ts')
    return next(bare ? name + '.ts' : name, context)
  },
})
const { isDeskPaper, DESK_PAPER_FALLBACK } = await import('../../src/settings/desk-paper.ts')
const { withR39Window, applyR39Settings } = await import('../../e2e/helpers/r39-dense-fixture.ts')
const { openR30View, resizeR30 } = await import('../../e2e/helpers/r30-windows-fixture.ts')
hook.deregister()

const HEIGHTS = { 1180: 760, 1440: 900, 1920: 1080, 2560: 1440 }
const PAGES = ['front', 'topic', 'saved', 'newsstand', 'github', 'tracked', 'dossier', 'desk', 'set-appearance', 'set-sources',
  'set-byok', 'set-automation', 'set-diagnostics', 'heat', 'trend', 'capture', 'palette']
const option = (name, fallback) => process.argv.find(arg => arg.startsWith('--' + name + '='))?.split('=')[1] ?? fallback
const batch = option('batch', 'latest')
const pages = option('page', PAGES.join(',')).split(',')
const variants = option('variants', 'studio-white:zh-CN:1440').split(',').map(entry => {
  const [paper, language = 'zh-CN', width = '1440'] = entry.split(':')
  return { paper, language, width: Number(width) }
})
if (![batch, ...pages, ...variants.flatMap(v => [v.paper, v.language])].every(key => /^[a-z0-9-]+$/i.test(key))) throw Error('Invalid shot name')
mkdirSync('artifacts/r42/' + batch, { recursive: true })

await withR39Window({}, async fixture => {
  const { page } = fixture
  page.setDefaultTimeout(4000)
  const views = page.locator('[data-pulse-views] [role=radiogroup]')
  const settings = id => async () => {
    await page.keyboard.press('Control+,')
    await page.locator(`[data-r29-settings-tab-label="${id}"]`).click()
  }
  /** 关注与收藏四组按固定顺序：关注、收藏、本地文档、高亮与选题单。 */
  async function library(index) {
    await openR30View(fixture, 'watchlist')
    await page.locator('[role=tablist][aria-orientation=vertical]').getByRole('tab').nth(index).click()
  }
  const actions = {
    front: () => page.locator('[data-front-page-lead]').waitFor(),
    async topic() {
      await page.locator('[data-pulse-key-row="r39-topic-000"]').click()
      await page.locator('#topic-spread-timeline').waitFor()
    },
    async single() { await page.locator('[data-pulse-key-row="r39-topic-005"]').click() },
    async saved() {
      await library(1)
      await page.locator('[data-workspace-rail] [data-virtual-row] button.gn-feed-row').first().click()
    },
    async note() {
      await actions.saved()
      await page.locator('.gn-saved-meta-bar button[aria-expanded]').click()
    },
    /** 备注超出一个字：提示超出多少，不能保存。 */
    async 'note-over'() {
      await actions.note()
      await page.locator('.gn-watchlist-note-textarea').fill('字'.repeat(2001))
    },
    /** 断网时粘贴一个不存在的网址，进入“无法提取正文”状态。 */
    async unavailable() {
      await actions.capture()
      await page.locator('dialog[open] textarea').fill('https://example.com/r42-offline')
      await page.locator('[data-capture-action="read-now"]').click()
      await page.locator('dialog[open]').waitFor({ state: 'detached' })
      await page.locator('button[data-report-source-id]', { hasText: 'r42-offline' }).first().click()
      await page.locator('[data-reader-body] [aria-busy]').waitFor({ state: 'detached' })
    },
    async newsstand() {
      await openR30View(fixture, 'channels')
      await page.locator('article ol li').first().waitFor()
    },
    async github() {
      await openR30View(fixture, 'github')
      await page.locator('.gn-github-repo').first().click()
    },
    /** 两个追踪仓库各有新版本。 */
    async releases() {
      const db = new DatabaseSync(join(fixture.profile, 'glassnews.db'))
      const add = db.prepare("INSERT OR REPLACE INTO github_tracked_repos VALUES (?, ?, '[]', '', '[]', ?)")
      for (const name of ['edition/alpha', 'edition/beta']) {
        const unread = [2, 1].map(id => ({ id: String(id), title: 'v1.' + id, url: 'https://example.com/' + id, date: '2026-12-29T00:00:00Z', notes: '' }))
        add.run(name, JSON.stringify({ name, stars: 1200, forks: 9, gain: 30, description: 'Synthetic repository', license: 'MIT', language: 'Go' }), JSON.stringify(unread))
      }
      db.close()
      await actions.github()
    },
    async tracked() {
      await library(0)
      await page.locator('[data-workspace-rail] [data-virtual-row] button.gn-feed-row').first().click()
    },
    async dossier() {
      await library(3)
      await page.locator('[data-watch-segments]').getByRole('radio').nth(1).click()
    },
    desk: () => openR30View(fixture, 'ai_desk'),
    async swarm() {
      await actions.desk()
      await page.locator('[role=tablist][aria-orientation=vertical]').getByRole('tab').nth(1).click()
    },
    'set-appearance': settings('appearance'),
    'set-sources': settings('sources'),
    'set-byok': settings('byok'),
    'set-automation': settings('automation'),
    'set-diagnostics': settings('diagnostics'),
    async 'set-behavior'() {
      await settings('automation')()
      for (const header of await page.locator('[data-settings-group] > button').all()) await header.click()
    },
    /** 自托管同步：存一个不带凭据的账号，再点同步，看跳过原因。 */
    async 'set-sync'() {
      await actions['set-sources']()
      const panel = page.locator('[data-r21-feed-sync]')
      if (!await panel.isVisible()) await page.locator('[data-settings-group="sources-advanced"] button').first().click()
      if (!await panel.locator('li').count()) {
        await panel.getByPlaceholder('https://rss.example.com').fill('https://rss.example.com')
        await panel.locator('button:has(svg.lucide-save)').click()
      }
      await panel.locator('li button').first().click()
      await panel.locator('[data-feed-sync-status]').waitFor()
      await panel.evaluate(node => node.scrollIntoView({ block: 'center' }))
    },
    /** 读不出信源质量时的说明与重试。 */
    async 'quality-failed'() {
      await fixture.app.evaluate(({ ipcMain }) => {
        ipcMain.removeHandler('backend:get-source-quality')
        ipcMain.handle('backend:get-source-quality', () => { throw Error('Synthetic failure') })
      })
      await actions['set-sources']()
      await page.getByTestId('source-quality-panel').evaluate(node => node.scrollIntoView({ block: 'center' }))
    },
    async 'set-health'() {
      await actions['set-sources']()
      await page.locator('.gn-source-health-panel').scrollIntoViewIfNeeded()
    },
    async 'set-keys'() {
      await actions['set-behavior']()
      await page.locator('[data-settings-anchor="shortcuts-keymap"]').evaluate(node => node.scrollIntoView())
    },
    async 'set-desktop'() {
      await actions['set-diagnostics']()
      for (const header of await page.locator('[data-settings-group] > button[aria-expanded=false]').all()) await header.click()
      await page.locator('[data-settings-anchor="diagnostics-protocol"]').evaluate(node => node.scrollIntoView({ block: 'center' }))
    },
    heat: () => views.first().getByRole('radio').nth(1).click(),
    async trend() {
      await actions.heat()
      await views.nth(1).getByRole('radio').nth(1).click()
    },
    async capture() {
      await page.keyboard.press('Control+Shift+g')
      await page.locator('dialog[open]').waitFor()
    },
    async export() {
      await actions.topic()
      await page.locator('[data-glass-host] [aria-haspopup=menu]').last().click()
      await page.getByRole('menuitem').last().click()
      await page.locator('dialog[open] img').waitFor()
    },
    async palette() {
      await page.keyboard.press('Control+k')
      await page.locator('#command-results [role=option]').first().waitFor()
    },
  }
  for (const { paper, language, width } of variants) {
    // The last page of the previous set may have left a dialog open.
    await page.reload({ waitUntil: 'domcontentloaded' })
    await openR30View(fixture, 'realtime')
    await resizeR30(fixture, width, HEIGHTS[width] ?? 900)
    await applyR39Settings(fixture, {
      appearance: { language, paperTheme: DESK_PAPER_FALLBACK[paper] ?? paper, deskPaper: isDeskPaper(paper) ? paper : null },
    })
    for (const key of pages) {
      const path = `artifacts/r42/${batch}/${[key, paper, language, width].join('-')}.png`
      try {
        await page.reload({ waitUntil: 'domcontentloaded' })
        await openR30View(fixture, 'realtime')
        await actions.front()
        await actions[key]()
        await page.mouse.move(2, 2)
        await page.waitForTimeout(400)
        await page.screenshot({ path })
        const state = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth - innerWidth,
          glass: document.querySelectorAll('[data-glass-host]').length,
          bareButtons: [...document.querySelectorAll('button')].filter(node => !node.className && node.getClientRects().length).length,
        }))
        console.log(path, JSON.stringify(state))
        if (state.overflow > 0 || state.glass > 5) process.exitCode = 1
      } catch (error) {
        console.log('FAILED', path, String(error).split('\n')[0])
        process.exitCode = 1
      }
    }
  }
})
