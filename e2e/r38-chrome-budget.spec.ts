import { expect, test, type Page, type Locator } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { measure } from '../scripts/qa/r38-metrics.mjs'
import { importText, setLibraryAppearance } from './helpers/r36-library'
import { openR30FixtureArticle, openR30View, R30_ARTICLES, r30FixtureRow, resizeR30, withR30Window } from './helpers/r30-windows-fixture'

const views = ['realtime', 'channels', 'github', 'watchlist', 'ai_desk'] as const
const main = '[data-workspace-main]'
const nav = '[data-r29-settings-tab-label]'

async function settled(page: Page) {
  await page.mouse.move(2, 2)
  await page.evaluate(() => document.fonts.ready.then(() => true))
  await page.waitForTimeout(450)
}

async function audit(page: Page) {
  await settled(page)
  const metrics = await page.evaluate(measure)
  expect(metrics.horizontalOverflowPx).toBe(0)
  expect(metrics.glassHosts).toBeLessThanOrEqual(5)
  const groups = await page.locator('[data-glass-host]:visible:not([data-toast-tone])').evaluateAll(hosts =>
    hosts.map(host => [...host.querySelectorAll('button,a[href],input,[role=radio],[role=tab]')]
      .filter(el => el.checkVisibility({ checkOpacity: true, visibilityProperty: true }) && el.getBoundingClientRect().width).length))
  for (const count of groups) expect(count).toBeGreaterThanOrEqual(2)
  await expect(page.locator('[data-reader-body] [data-glass-host]')).toHaveCount(0)
  for (const root of await page.locator('[data-reader-body]:visible,[data-workspace-main]:visible,[data-workspace-rail]:visible').all()) {
    expect(await root.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  }
  return metrics
}

async function contrast(element: Locator) {
  return element.evaluate((el) => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    function luminance(css: string) {
      ctx.fillStyle = css
      ctx.fillRect(0, 0, 1, 1)
      return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)].reduce((sum, value, i) => {
        const x = value / 255
        return sum + [0.2126, 0.7152, 0.0722][i] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
      }, 0.05)
    }
    const style = getComputedStyle(el)
    const bg = luminance(style.backgroundColor)
    const fg = luminance(style.color)
    return Math.max(bg, fg) / Math.min(bg, fg)
  })
}

async function settings(page: Page) {
  await page.keyboard.press('Control+,')
  const labels = page.locator(nav)
  await expect(labels).toHaveCount(5)
  for (const expanded of [true, false]) {
    await expect(page.locator('[data-settings-sidebar] ' + nav)).toHaveCount(expanded ? 5 : 0)
    await settled(page)
    const rows = await labels.evaluateAll(nodes => nodes.map(node => {
      const box = node.getBoundingClientRect()
      return { y: Math.round(box.top), lines: Math.round(box.height / parseFloat(getComputedStyle(node).lineHeight)) }
    }))
    expect(rows.every(row => row.lines === 1)).toBe(true)
    expect(new Set(rows.map(row => row.y)).size).toBe(expanded ? 5 : 1)
    await audit(page)
    await page.getByRole('button', { name: expanded ? '折叠导航边栏' : '展开导航边栏', exact: true }).click()
  }
  await page.keyboard.press('Escape')
  await expect(labels).toHaveCount(0)
  await page.keyboard.press('Control+Shift+A')
  const drawer = page.locator('[data-copilot-drawer]')
  await expect(drawer).toBeVisible()
  await settled(page)
  const bar = await page.locator('header.app-drag-region').boundingBox()
  expect((await drawer.boundingBox())!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height)
  await page.mouse.click(280, 150)
  await expect(drawer).toHaveCount(0)
}

for (const paperTheme of ['studio-white', 'charcoal-ink']) {
  test('R38 reading and navigation ' + paperTheme, async ({}, info) => {
    await withR30Window({}, async fixture => {
      const { page } = fixture
      await importText(page, 'r38.md', '# R38 本地阅读验收\n\n从中栏选择文档后，右侧展示这一段正文。')
      const db = new DatabaseSync(join(fixture.profile, 'glassnews.db'))
      try {
        db.prepare('INSERT INTO topic_sources(topic_id,source_id) VALUES (?,?)').run(R30_ARTICLES[1].topicId, R30_ARTICLES[2].id)
      } finally { db.close() }
      await setLibraryAppearance(page, { paperTheme })
      await expect(page.locator('html')).toHaveAttribute('data-paper', paperTheme)
      for (const [width, height] of [[1180, 760], [1440, 900]]) {
        await resizeR30(fixture, width, height)
        await openR30View(fixture, 'realtime')
        const article = await openR30FixtureArticle(fixture)
        const metric = await audit(page)
        await info.attach(String(width), { body: JSON.stringify(metric), contentType: 'application/json' })
        expect(metric.chromeRows.main).toBeGreaterThan(0)
        expect(metric.chromeRows.main).toBeLessThanOrEqual(2)
        expect(metric.chromeRows.rail).toBeLessThanOrEqual(3)
        expect(metric.bodyFirstParagraphTop).toBeGreaterThan(0)
        expect(metric.bodyFirstParagraphTop).toBeLessThanOrEqual(width === 1180 ? 300 : 260)
        await expect(page.locator(main + ' h1:visible')).toHaveCount(1)
        const titles = await page.locator(main).getByText(R30_ARTICLES[0].title, { exact: true }).evaluateAll(nodes =>
          nodes.map(node => ({ top: node.getBoundingClientRect().top, bottom: node.getBoundingClientRect().bottom,
            tag: node.tagName, parent: node.parentElement?.className, visible: node.checkVisibility({ checkOpacity: true, visibilityProperty: true }) })))
        await info.attach('titles-' + width, { body: JSON.stringify(titles), contentType: 'application/json' })
        expect(titles.filter(item => item.visible && item.bottom > 0 && item.top < height)).toHaveLength(1)
        await expect(page.locator('[data-reader-tab-deck] [role=tablist]')).toHaveCount(0)
        if (width === 1180) await article.locator('button:has(.lucide-bookmark)').click()
        await r30FixtureRow(fixture, R30_ARTICLES[1]).click()
        const badges = page.locator('[data-report-source-id] .gn-source-mark')
        await expect(badges.first()).toBeVisible()
        if (paperTheme === 'charcoal-ink') {
          const ratios = await Promise.all((await badges.all()).map(badge => contrast(badge)))
          console.log('R38 platform contrast', width, ratios)
          for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5)
        }
        for (const view of views.slice(1)) {
          await openR30View(fixture, view)
          await audit(page)
          if (view !== 'watchlist') continue
          const tabs = page.getByRole('tablist', { name: '关注与收藏切换' })
          await expect(tabs).toHaveCount(1)
          await expect(tabs.getByRole('tab')).toHaveCount(4)
          await tabs.getByRole('tab', { name: /^收藏与历史/ }).click()
          await expect(page.locator('[data-workspace-rail] .gn-feed-row').first()).toBeVisible()
          const saved = await audit(page)
          expect(saved.chromeRows.rail).toBeLessThanOrEqual(3)
          expect(saved.railFirstItemTop).toBeLessThanOrEqual(240)
          await tabs.getByRole('tab', { name: /^本地文档/ }).click()
          await expect(page.locator('[data-local-docs-rail-list]')).toHaveCount(1)
          await expect(page.locator(main + ' [data-reader-body]')).toContainText('从中栏选择文档')
          await expect(page.locator(main + ' [data-local-doc-list], ' + main + ' [data-local-doc-id]')).toHaveCount(0)
          await tabs.getByRole('tab', { name: /^高亮与选题单/ }).click()
          await page.locator('[data-watch-segments]').getByRole('radio', { name: '选题单', exact: true }).click()
          await page.getByRole('button', { name: '新建选题单', exact: true }).first().click()
          const blocked = page.locator('form [data-editorial-variant=primary]:disabled').first()
          await expect(blocked).toBeVisible()
          const ratio = await contrast(blocked)
          console.log('R38 disabled contrast', paperTheme, width, ratio)
          expect(ratio).toBeGreaterThanOrEqual(3)
          await page.keyboard.press('Escape')
        }
        await settings(page)
      }
    })
  })
}

test('R38 actual desktop zoom includes dossier and CSS controls', async () => {
  await withR30Window({ size: { width: 1600, height: 900 } }, async fixture => {
    const { page } = fixture
    for (const uiScale of [90, 100, 130]) {
      await setLibraryAppearance(page, { uiScale })
      await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBeCloseTo(uiScale / 100, 2)
      for (const view of views) {
        await openR30View(fixture, view)
        if (view === 'realtime') await openR30FixtureArticle(fixture)
        await audit(page)
        if (view === 'watchlist') {
          await page.getByRole('tab', { name: /^高亮与选题单/ }).click()
          await page.locator('[data-watch-segments]').getByRole('radio', { name: '选题单', exact: true }).click()
          const create = page.getByRole('button', { name: '新建选题单', exact: true }).first()
          await expect(create).toBeVisible()
          const sizes = await create.evaluate(el => [parseFloat(getComputedStyle(el).fontSize), el.getBoundingClientRect().height, devicePixelRatio])
          expect(sizes[0] * sizes[2]).toBeCloseTo(12 * uiScale / 100, 1)
          expect(sizes[1] * sizes[2]).toBeCloseTo(28 * uiScale / 100, 1)
          await audit(page)
        }
      }
    }
  })
})

test('R38 fractional device pixel rule audit', async ({}, info) => {
  await withR30Window({ scale: 1.5 }, async fixture => {
    await openR30FixtureArticle(fixture)
    await audit(fixture.page)
    const sample = await fixture.page.evaluate(() => {
      const widths = [...document.querySelectorAll('[data-pulse-views], [data-pulse-key-main] [role=toolbar], .gn-sheet')]
        .filter(node => node.getBoundingClientRect().height > 0)
        .map(node => ({ css: getComputedStyle(node).borderBottomWidth, physical: parseFloat(getComputedStyle(node).borderBottomWidth) * devicePixelRatio }))
      return { dpr: devicePixelRatio, widths }
    })
    console.log('R38 DPI', JSON.stringify(sample))
    await info.attach('dpi', { body: JSON.stringify(sample), contentType: 'application/json' })
    expect(sample.dpr).toBe(1.5)
    expect(sample.widths.length).toBeGreaterThanOrEqual(2)
    for (const width of sample.widths) expect(width.physical).toBeCloseTo(1, 2)
  })
})
