import { expect, test, type Page } from '@playwright/test'
import { resizeR29, withR29Window } from './helpers/r29-electron-fixture'
import { openR30FixtureArticle, openR30View, R30_ARTICLES, restartR30, withR30Window } from './helpers/r30-windows-fixture'

const [orbital] = R30_ARTICLES
const rail = (page: Page) => page.locator('[data-workspace-rail]')
const filterButton = (page: Page) => page.getByRole('button', { name: /^筛选/ })
const panel = (page: Page) => page.locator('[data-pulse-filter-panel]')
const goTo = (page: Page, view: string) => page.locator('button').filter({ has: page.locator(`[data-r29-nav-label="${view}"]`) }).click()

async function measureList(page: Page) {
  return rail(page).evaluate((root) => {
    const rows = [...root.querySelectorAll<HTMLElement>('[data-pulse-key-row]')]
    const list = root.querySelector('[data-pulse-key-rail]')!.parentElement!
    const view = list.getBoundingClientRect()
    const first = rows[0].getBoundingClientRect()
    const tops: number[] = []
    for (const control of root.querySelectorAll('button, [role="radio"]')) {
      const box = control.getBoundingClientRect()
      const middle = (box.top + box.bottom) / 2
      if (box.height && box.bottom <= first.top + 1 && !tops.some((top) => Math.abs(top - middle) < 9)) tops.push(middle)
    }
    const title = rows[0].querySelector('[data-list-title]')!.getBoundingClientRect()
    return {
      controlRows: tops.length,
      visible: rows.filter((row) => { const box = row.getBoundingClientRect(); return box.top >= view.top - 0.5 && box.bottom <= view.bottom + 0.5 }).length,
      titleRight: first.right - title.right,
      hiddenActionsHit: rows.slice(0, 5).filter((row) => {
        const actions = row.parentElement!.querySelector('[data-row-actions]')!.getBoundingClientRect()
        const hit = document.elementFromPoint(actions.left + actions.width / 2, actions.top + actions.height / 2)
        return hit !== row && !row.contains(hit)
      }).length,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      glass: document.querySelectorAll('[data-glass-host]').length,
    }
  })
}

test('R31 W3.1 and W3.2 two control rows, full-width titles and row actions that need the row', async ({}, info) => {
  await withR29Window({ topics: 40 }, async (app, page) => {
    await page.locator('[data-quick-setup-strip]').getByRole('button').last().click()
    await expect(page.locator('[data-quick-setup-strip]')).toHaveCount(0)
    for (const [width, height, least] of [[1180, 760, 7], [1440, 900, 9]] as const) {
      await resizeR29(app, page, width, height)
      await page.mouse.move(2, 2)
      const measured = await measureList(page)
      await info.attach(`${width}x${height}`, { body: JSON.stringify(measured), contentType: 'application/json' })
      expect(measured.controlRows).toBeLessThanOrEqual(2)
      expect(measured.visible).toBeGreaterThanOrEqual(least)
      expect(measured.titleRight).toBeLessThanOrEqual(16)
      expect(measured.hiddenActionsHit).toBe(0)
      expect(measured.overflowX).toBe(0)
      expect(measured.glass).toBeLessThanOrEqual(8)
    }

    const row = page.locator('[data-pulse-key-row]').nth(1)
    const article = page.locator('[data-virtual-row] article').nth(1)
    await expect(article.locator('[data-row-actions]')).toHaveCSS('opacity', '0')
    await expect(article.locator('[data-row-actions]')).toHaveCSS('pointer-events', 'none')
    await row.focus()
    await page.keyboard.press('Tab')
    const toggle = article.getByRole('button', { name: /^标为已读/ })
    await expect(toggle).toBeFocused()
    await expect(article.locator('[data-row-actions]')).toHaveCSS('opacity', '1')
    await page.keyboard.press('Enter')
    await expect(article).toHaveAttribute('data-read', 'true')
    await expect(row).toContainText('已读')
    await page.keyboard.press('Tab')
    const more = article.getByRole('button', { name: /^更多操作/ })
    await expect(more).toBeFocused()
    await page.keyboard.press('Enter')
    const menu = page.locator('[data-editorial-context-menu]')
    await expect(menu).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(more).toBeFocused()

    const id = await row.getAttribute('data-pulse-key-row')
    await page.keyboard.press('Enter')
    await menu.locator('[data-editorial-action="hide-topic"]').click()
    await expect(page.locator(`[data-pulse-key-row="${id}"]`)).toHaveCount(0)
    await page.getByRole('status').filter({ hasText: '已隐藏这个话题' }).getByRole('button', { name: '撤销', exact: true }).click({ timeout: 4_000 })
    await expect(page.locator(`[data-pulse-key-row="${id}"]`)).toBeVisible()

    await filterButton(page).click()
    await expect(panel(page)).toContainText('解锁「飙升」')
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await expect(filterButton(page)).toBeFocused()
  })
})

test('R31 W3.4 order, filters, unread switch and list position survive leaving the page', async () => {
  await withR29Window({ topics: 60 }, async (app, page) => {
    await resizeR29(app, page, 1180, 760)
    const latest = page.getByRole('radio', { name: '按最新', exact: true })
    await latest.click()
    await expect(latest).toHaveAttribute('aria-checked', 'true')
    await page.getByRole('button', { name: /^仅看未读/ }).click()
    await filterButton(page).click()
    await panel(page).getByRole('button', { name: '隐藏未证传闻', exact: true }).click()
    await page.keyboard.press('Escape')
    const scrollTop = () => page.locator('[data-pulse-key-rail]').evaluate((el) => el.parentElement!.scrollTop)
    await page.locator('[data-pulse-key-row]').nth(3).hover()
    await page.mouse.wheel(0, 1200)
    await expect.poll(scrollTop).toBeGreaterThan(1000)
    await page.waitForTimeout(300)
    const before = await scrollTop()
    for (const view of ['watchlist', 'channels']) {
      await goTo(page, view)
      await expect(page.locator('[data-pulse-key-rail]')).toHaveCount(0)
      await expect(page.getByRole('button', { name: '刷新热点', exact: true })).toHaveCount(0)
      await goTo(page, 'realtime')
      await expect(latest).toHaveAttribute('aria-checked', 'true')
      await expect(page.getByRole('button', { name: /^仅看未读/ })).toHaveAttribute('aria-pressed', 'true')
      await expect(filterButton(page)).toHaveText(/筛选\s*1/)
      await expect.poll(scrollTop).toBe(before)
      await page.waitForTimeout(400)
      expect(await scrollTop()).toBe(before)
    }
    await expect(page.getByRole('heading', { name: '今天要闻', exact: true })).toBeVisible()
  })
})

test('R31 W3.4 the open story returns at the same line, and a restart starts at the front page', async () => {
  test.skip(process.platform !== 'win32', 'Uses the Windows reading fixture')
  await withR30Window({ frontPageDefault: 'overview' }, async (fixture) => {
    await expect(fixture.page.locator('[data-front-page-lead] button').first()).toHaveCSS('font-size', '28px')
    await openR30FixtureArticle(fixture, orbital)
    const body = () => fixture.page.locator('[data-reader-body]')
    const scrollTop = () => body().evaluate((el) => el.scrollTop)
    await body().hover()
    await fixture.page.mouse.wheel(0, 900)
    await expect.poll(scrollTop).toBeGreaterThan(700)
    await fixture.page.waitForTimeout(300)
    const before = await scrollTop()
    await openR30View(fixture, 'watchlist')
    await openR30View(fixture, 'realtime')
    await expect(fixture.page.getByRole('heading', { level: 1, name: orbital.title })).toBeVisible()
    await expect.poll(scrollTop).toBe(before)
    await restartR30(fixture)
    await expect(fixture.page.getByRole('heading', { name: '今天要闻', exact: true })).toBeVisible()
    await expect(body()).toHaveCount(0)
  })
})
