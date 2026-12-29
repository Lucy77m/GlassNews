import { expect, test, type Page } from '@playwright/test'
import { measureContrast } from '../scripts/qa/r39-contrast.mjs'
import { openR30View } from './helpers/r30-windows-fixture'
import { applyR39Settings, withR39Window } from './helpers/r39-dense-fixture'

const PAPERS = ['studio-white', 'ivory-carbon', 'newsprint-burgundy', 'stone-pine', 'charcoal-ink'] as const

/** Pages fade in; colors read halfway are not the real ones. Endless spinners do not count. */
async function still(page: Page) {
  await page.waitForTimeout(100)
  await page.waitForFunction(() => document.getAnimations().every(item => item.playState !== 'running' || item.effect?.getComputedTiming().iterations === Infinity))
}

/** The off switch is drawn on a canvas, so its track is read back as a pixel. */
async function offTrack(page: Page) {
  const box = (await page.getByRole('switch', { checked: false }).first().boundingBox())!
  const clip = { x: Math.round(box.x + box.width - 8), y: Math.round(box.y + box.height / 2), width: 1, height: 1 }
  const png = (await page.screenshot({ clip })).toString('base64')
  return page.evaluate(async data => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob())
    const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!
    context.drawImage(image, 0, 0)
    return Math.max(...context.getImageData(0, 0, 1, 1).data.slice(0, 3))
  }, png)
}

for (const paper of PAPERS) test(`R39 ${paper} keeps text, dots and chosen states readable on every page`, async () => {
  await withR39Window({ paperTheme: paper }, async fixture => {
    const { page } = fixture
    const dark = paper === 'charcoal-ink'
    const check = async (label: string) => {
      await page.mouse.move(2, 2)
      await still(page)
      const { text, dots, selected } = await page.evaluate(measureContrast)
      expect(text.length, label).toBeGreaterThan(5)
      expect(text.filter(item => item.r < 4.5 && !item.disabled && !item.image), label).toEqual([])
      expect(dots.filter(item => item.near && /澎湃|AIbase|网易|虎扑|微博|个平台/.test(item.near) && item.r < 4.5), label).toEqual([])
      for (const item of selected.filter(item => /gn-segment-btn/.test(item.where))) {
        expect(item.r, label + item.label).toBeGreaterThan(1.1)
        expect(item.darker, label + item.label).toBe(false)
      }
    }
    const views = page.locator('[data-pulse-views]')
    await page.locator('[data-front-page-lead]').waitFor()
    await check('front')
    await page.locator('[data-pulse-key-row="r39-topic-000"]').click()
    await page.locator('#topic-spread-timeline').waitFor()
    await check('topic')
    await page.getByRole('button', { name: '返回头版概览', exact: true }).click()
    await views.getByRole('radio', { name: '热力与趋势', exact: true }).click()
    await page.locator('section[aria-label="24 小时分时段热力条带"]').waitFor()
    await check('heat')
    await views.getByRole('radio', { name: '头版精读', exact: true }).click()

    await openR30View(fixture, 'channels')
    await page.locator('article ol li').first().waitFor()
    await check('newsstand')
    const categories = page.locator('[role=tab].gn-chip')
    await expect(categories.first()).toBeVisible()
    await expect(page.locator('[role=tab].gn-chip[aria-selected=true]')).toHaveCount(1)
    const colors = await page.locator('[role=tab].gn-chip[data-cat]').evaluateAll(nodes =>
      nodes.map(el => getComputedStyle(el).backgroundColor))
    expect(new Set(colors).size).toBe(7)

    await openR30View(fixture, 'github')
    await page.locator('[data-github-repo]').first().waitFor()
    await check('github')
    await openR30View(fixture, 'watchlist')
    await page.getByRole('tab', { name: /^收藏与历史/ }).first().click()
    await page.locator('[data-virtual-row]').nth(3).waitFor()
    await check('saved')
    await openR30View(fixture, 'ai_desk')
    await page.getByText('多方研判', { exact: true }).first().click()
    await page.locator('#unavailable-topic-panel').waitFor()
    await check('desk')
    await page.keyboard.press('Control+,')
    for (const id of ['appearance', 'byok', 'sources', 'diagnostics']) {
      await page.locator(`[data-r29-settings-tab-label="${id}"]`).click()
      await page.locator(`[data-settings-anchor="section-${id}"]`).waitFor()
      await check('settings-' + id)
    }
    const track = await offTrack(page)
    if (dark) expect(track).toBeLessThan(110)
    else expect(track).toBeGreaterThan(150)
  })
})

test('R39 every page fits in four languages and at 90 and 130 percent', async () => {
  test.setTimeout(240_000)
  await withR39Window({ size: { width: 1180, height: 760 } }, async fixture => {
    const { page } = fixture
    for (const [language, uiScale] of [['zh-CN', 90], ['zh-CN', 130], ['ja-JP', 100], ['ko-KR', 100], ['en-US', 100], ['ja-JP', 130], ['en-US', 130]] as const) {
      await applyR39Settings(fixture, { appearance: { language, uiScale } })
      await expect(page.locator('html')).toHaveAttribute('lang', language)
      const fits = async (label: string) => {
        await still(page)
        const wide = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.gn-sheet,[data-workspace-main],[data-workspace-main] .overflow-y-auto,[data-workspace-rail],[data-settings-scroll],[data-sidebar-footer],.gn-settings-bar')]
          .filter(el => el.checkVisibility() && el.getBoundingClientRect().left < innerWidth && el.scrollWidth > el.clientWidth + 1)
          // A switch canvas carries a clear margin around its glass; only real content counts.
          .filter(el => [...el.querySelectorAll(':not(canvas)')].some(item => item.checkVisibility() && item.getBoundingClientRect().right > el.getBoundingClientRect().left + el.clientLeft + el.clientWidth + 1 && getComputedStyle(item).position !== 'fixed' && !item.closest('.sr-only')))
          .map(el => `${el.className} ${el.scrollWidth}>${el.clientWidth}`))
        expect.soft(wide, `${language} ${uiScale} ${label}`).toEqual([])
      }
      const nav = page.getByRole('navigation').first().getByRole('button')
      await fits('front')
      await page.locator('[data-pulse-key-row="r39-topic-000"]').click()
      await page.locator('#topic-spread-timeline').waitFor()
      await fits('topic')
      await page.locator('[data-pulse-views] [role=radio]').nth(1).click()
      await fits('heat')
      await page.locator('[data-pulse-views] [role=radiogroup]').nth(1).getByRole('radio').nth(1).click()
      await fits('trend')
      for (const [index, label, ready] of [[1, 'newsstand', 'article ol li'], [2, 'github', '[data-github-repo]'], [3, 'watchlist', '[data-workspace-rail] .gn-feed-row'], [4, 'desk', '.gn-desk-column']] as const) {
        await nav.nth(index).click()
        await page.locator(ready).first().waitFor()
        await fits(label)
        // A chip keeps its words on one line; a full row of chips wraps instead.
        const squeezed = await page.locator('.gn-chip').evaluateAll(nodes => nodes.filter(el => el.checkVisibility() && el.getBoundingClientRect().height > 2 * parseFloat(getComputedStyle(el).fontSize) * 1.6).map(el => el.textContent))
        expect.soft(squeezed, `${language} ${uiScale} ${label}`).toEqual([])
      }
      await page.keyboard.press('Control+,')
      for (const id of ['appearance', 'sources', 'byok', 'automation', 'diagnostics']) {
        await page.locator(`[data-r29-settings-tab-label="${id}"]`).click()
        await page.locator(`[data-settings-anchor="section-${id}"]`).waitFor()
        for (const group of await page.locator('[data-settings-group] > button[aria-expanded="false"]').all()) await group.click()
        await fits('settings-' + id)
      }
      await page.keyboard.press('Escape')
      await page.locator('[data-r29-settings-tab-label]').first().waitFor({ state: 'detached' })
      await nav.nth(0).click()
      await page.locator('[data-pulse-views] [role=radio]').first().click()
    }
  })
})

for (const paper of ['charcoal-ink', 'studio-white'] as const) test(`R39 ${paper} keyboard reaches visible controls with a clear focus mark on every page`, async () => {
  await withR39Window({ paperTheme: paper }, async fixture => {
    const { page } = fixture
    for (const view of ['realtime', 'channels', 'github', 'watchlist', 'ai_desk'] as const) {
      await openR30View(fixture, view)
      await page.waitForTimeout(200)
      await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); getSelection()?.removeAllRanges() })
      const seen: { name: string; ok: boolean; why: string }[] = []
      for (let step = 0; step < 45; step++) {
        await page.keyboard.press('Tab')
        seen.push(await page.evaluate(() => {
          const el = document.activeElement as HTMLElement
          const name = `${el.tagName}.${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 24)}`
          if (el === document.body) return { name, ok: true, why: 'page end' }
          const box = el.getBoundingClientRect()
          const inside = box.width > 0 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth
          // Hidden inputs draw their mark on the label around them, window buttons on the pill inside.
          const nodes = [el, el.parentElement!, el.nextElementSibling ?? el, el.firstElementChild ?? el]
          const outlined = nodes.some(node => getComputedStyle(node).outlineStyle !== 'none' && parseFloat(getComputedStyle(node).outlineWidth) >= 1)
          // A plain card shadow is no focus mark: it has to change with focus.
          const shadows = () => nodes.map(node => getComputedStyle(node).boxShadow).join()
          const focused = shadows()
          el.blur()
          const marked = outlined || shadows() !== focused
          el.focus()
          return { name, ok: inside && marked, why: `inside ${inside} marked ${marked}` }
        }))
      }
      expect(seen.filter(item => !item.ok), `${paper} ${view}`).toEqual([])
      expect(new Set(seen.map(item => item.name)).size, `${paper} ${view}`).toBeGreaterThan(12)
    }
  })
})

test('R39 calm reading hides ranks and heat, and reduced motion leaves nothing moving', async () => {
  await withR39Window({ paperTheme: 'charcoal-ink' }, async fixture => {
    const { page } = fixture
    await expect(page.locator('[data-pulse-key-row]').first()).toContainText('01')
    await applyR39Settings(fixture, { reading: { calmMode: true }, appearance: { motion: 'reduce' } })
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'off')
    await expect(page.locator('[data-pulse-key-row]').first()).not.toContainText('01')
    await page.locator('[data-pulse-key-row="r39-topic-000"]').click()
    await expect(page.locator('[data-workspace-main]')).not.toContainText('/100')
    for (const view of ['realtime', 'channels', 'github', 'watchlist', 'ai_desk'] as const) {
      await openR30View(fixture, view)
      await page.waitForTimeout(150)
      // Short color and opacity fades are kept on purpose; anything that moves is not.
      const moving = await page.evaluate(() => document.getAnimations()
        .filter(item => item.playState === 'running' && Number(item.effect?.getComputedTiming().duration) > 20 && !/color|opacity/.test((item as CSSTransition).transitionProperty ?? ''))
        .map(item => {
          const target = (item.effect as KeyframeEffect).target
          return [item.constructor.name, (item as CSSTransition).transitionProperty ?? (item as CSSAnimation).animationName, item.effect?.getComputedTiming().duration,
            target?.tagName, target?.getAttribute('class'), target?.closest('button')?.textContent].join(' ')
        }))
      expect(moving, view).toEqual([])
    }
  })
})

test('R39 forced colors keep chosen states and focus on every page', async () => {
  await withR39Window({}, async fixture => {
    const { page } = fixture
    await page.emulateMedia({ forcedColors: 'active' })
    expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
    for (const view of ['realtime', 'channels', 'github', 'watchlist', 'ai_desk'] as const) {
      await openR30View(fixture, view)
      await page.waitForTimeout(150)
      // Chosen chips and segments must differ from their neighbours by something other than a fill the system replaces.
      const lost = await page.evaluate(() => {
        const read = (el: Element) => { const s = getComputedStyle(el), mark = el.querySelector('span[aria-hidden]'); return [s.borderColor, s.outlineStyle, s.fontWeight, s.color, s.backgroundColor, mark ? getComputedStyle(mark).borderStyle + getComputedStyle(mark).outlineStyle : ''].join() }
        return [...document.querySelectorAll('.gn-chip:is([aria-pressed=true],[aria-selected=true]), .gn-segment-btn[aria-checked=true]')].filter(el => el.checkVisibility()).flatMap(el => {
          const other = [...el.parentElement!.children].find(item => item !== el && item.className && item.tagName === el.tagName && item.checkVisibility())
          return other && read(other) === read(el) ? [el.textContent] : []
        })
      })
      expect(lost, view).toEqual([])
      await page.keyboard.press('Tab')
      expect(await page.evaluate(() => [document.activeElement!, document.activeElement!.firstElementChild ?? document.activeElement!].some(el => getComputedStyle(el).outlineStyle !== 'none')), view).toBe(true)
    }
  })
})
