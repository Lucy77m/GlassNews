/**
 * R39 高密度基线采集：真实桌面窗口 + 200 个合成专题，断网、一次性资料目录。
 *
 *   node scripts/archive/measure-r39-density.mjs [--out=r39-baseline] [--part=pages|widths|legacy|states] [--paper=studio-white]
 *
 * pages  八个页面 × 三个尺寸的截图与数值，一次一种纸面
 * widths 1180–2560 宽的横向溢出与窗口按钮
 * legacy R31 夹具的首屏话题数（B3 沿用 R31 口径）
 * states 首次启动（全部新上榜、尚无关注）与双语专题
 * 实窗必须串行，所以按 part 与 paper 拆开逐个跑，每次约一分钟。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { measureR39 } from './qa/r39-metrics.mjs'

const hook = registerHooks({
  resolve(specifier, context, next) {
    const bare = /^\.\.?\//.test(specifier) && !/\.[a-z]+$/.test(specifier) && context.parentURL?.endsWith('.ts')
    return next(bare ? specifier + '.ts' : specifier, context)
  },
})
const { withR39Window, applyR39Settings } = await import('../../e2e/helpers/r39-dense-fixture.ts')
const { r39TopicOf } = await import('../../e2e/helpers/r39-dense-data.ts')
const { openR30View, resizeR30 } = await import('../../e2e/helpers/r30-windows-fixture.ts')
const { withR29Window } = await import('../../e2e/helpers/r29-electron-fixture.ts')
hook.deregister()

const option = (name, fallback) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.split('=')[1] ?? fallback
const output = join('artifacts', option('out', 'r39-baseline'))
const part = option('part', 'pages')
const paper = option('paper', 'studio-white')
mkdirSync(output, { recursive: true })
const started = Date.now()
const samples = []
const file = join(output, `metrics-${part}${part === 'pages' ? '-' + paper : ''}.json`)

async function sample(page, label, screenshot = true) {
  await page.mouse.move(2, 2)
  await page.evaluate(() => document.fonts.ready.then(() => true))
  await page.waitForTimeout(400)
  const metrics = await page.evaluate(measureR39)
  const png = screenshot ? `${metrics.paper}-${metrics.width}-${label}.png` : null
  if (png) await page.screenshot({ path: join(output, png) })
  samples.push({ label, ...metrics, file: png })
  writeFileSync(file, JSON.stringify(samples, null, 2))
  return metrics
}

const views = page => page.locator('[data-pulse-views]')
async function openTopic(page, id) {
  await page.locator(`[data-pulse-key-row="${id}"]`).click()
  await page.locator('[data-report-source-id]').first().waitFor()
  // 传播轨迹异步到达，等它落位再量首条报道。
  await page.locator('#topic-spread-timeline').waitFor()
}

const pages = {
  front: async ({ page }) => { await page.locator('[data-front-page-lead]').waitFor() },
  topic: async ({ page }) => { await openTopic(page, r39TopicOf('measured')) },
  heat: async ({ page }) => { await views(page).getByRole('radio', { name: '热力与趋势', exact: true }).click(); await page.waitForTimeout(300) },
  newsstand: async fixture => { await openR30View(fixture, 'channels'); await fixture.page.locator('article ol li').first().waitFor() },
  github: async fixture => { await openR30View(fixture, 'github'); await fixture.page.locator('[data-github-repo]').first().waitFor() },
  saved: async fixture => {
    await openR30View(fixture, 'watchlist')
    await fixture.page.getByRole('tab', { name: /^收藏文章/ }).first().click()
    await fixture.page.locator('[data-workspace-rail] .gn-feed-row').first().waitFor()
  },
  desk: async fixture => { await openR30View(fixture, 'ai_desk') },
  settings: async ({ page }) => { await page.keyboard.press('Control+,'); await page.locator('[data-r29-settings-tab-label="appearance"]').waitFor() },
}

if (part === 'pages') {
  await withR39Window({ paperTheme: paper, size: { width: 1180, height: 760 } }, async fixture => {
    const { page } = fixture
    for (const [width, height] of [[1180, 760], [1440, 900], [1920, 1080]]) {
      await resizeR30(fixture, width, height)
      for (const [label, open] of Object.entries(pages)) {
        await open(fixture)
        await sample(page, label)
        if (label === 'heat') await views(page).getByRole('radio', { name: '头版精读', exact: true }).click()
        if (label === 'settings') {
          await page.keyboard.press('Escape')
          await openR30View(fixture, 'realtime')
          const back = page.getByRole('button', { name: '返回头版概览', exact: true })
          if (await back.isVisible()) await back.click()
        }
      }
    }
  })
} else if (part === 'widths') {
  await withR39Window({}, async fixture => {
    for (const [width, height] of [[1180, 760], [1440, 900], [1600, 900], [1920, 1080], [1960, 1080], [2560, 1440]]) {
      await openR30View(fixture, 'realtime')
      await resizeR30(fixture, width, height)
      await openTopic(fixture.page, r39TopicOf('sevenPlatforms'))
      await sample(fixture.page, `topic-${width}`, width >= 1600)
      for (const label of ['newsstand', 'github']) {
        await pages[label](fixture)
        await sample(fixture.page, `${label}-${width}`, false)
      }
    }
  })
} else if (part === 'legacy') {
  // R29 夹具跟随系统缩放，150% 下 760 会被取整成 761，resizeR29 的严格相等等不到，所以这里容许 1px。
  await withR29Window({ topics: 40 }, async (app, page) => {
    await page.locator('[data-quick-setup-strip]').getByRole('button').last().click()
    for (const [width, height] of [[1180, 760], [1440, 900]]) {
      await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height])
      await page.waitForFunction(([w, h]) => Math.abs(innerWidth - w) <= 1 && Math.abs(innerHeight - h) <= 1, [width, height], { timeout: 15_000 })
      await sample(page, `r31-list-${width}`, false)
    }
  })
} else if (part === 'states') {
  await withR39Window({ listing: 'all-new' }, async fixture => {
    await sample(fixture.page, 'first-run')
    // 首次启动还没有关注任何议题：空列表是否仍给出“加载更多专题”。
    await openR30View(fixture, 'watchlist')
    await sample(fixture.page, 'empty-watchlist')
    await openR30View(fixture, 'realtime')
    await applyR39Settings(fixture, { sources: { networkMode: 'global' } })
    await openTopic(fixture.page, r39TopicOf('bilingual'))
    await sample(fixture.page, 'bilingual')
  })
} else throw new Error('Unknown --part: ' + part)

for (const item of samples) {
  console.log([item.paper, `${item.width}x${item.height}`, item.label, 'report=' + item.firstReportTitleTop,
    'rows=' + (item.list ? `${item.list.complete}(${item.list.twoLine} two-line, new ${item.list.newBadges}, h ${JSON.stringify(item.list.rowHeight)})` : '-'),
    'controls=' + JSON.stringify(item.controls), 'fonts=' + JSON.stringify({ main: item.fonts.main, rail: item.fonts.rail }), 'share12=' + item.fonts.share12,
    'overflow=' + JSON.stringify(item.overflow), 'win=' + JSON.stringify(item.windowControls), 'glass=' + item.glassHosts].join(' | '))
}
console.log(`${samples.length} samples in ${Math.round((Date.now() - started) / 1000)}s → ${file}`)
