import { expect, test, type Page } from '@playwright/test'
import { openR30View } from './helpers/r30-windows-fixture'
import { withR39Window } from './helpers/r39-dense-fixture'

const SHOTS = process.env.R41_SHOTS
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

/** 每个停留点都守两条：同屏玻璃宿主不超过 5，页面没有横向溢出。 */
async function guard(page: Page) {
  const state = await page.evaluate(() => ({
    glass: document.querySelectorAll('[data-glass-host]').length,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }))
  expect(state.glass).toBeLessThanOrEqual(5)
  expect(state.overflow).toBeLessThanOrEqual(0)
}

for (const size of [{ width: 1440, height: 900 }, { width: 1180, height: 760 }]) {
  test(`R41 entries stay reachable at ${size.width}`, async () => {
    await withR39Window({ size }, async fixture => {
      const { page } = fixture
      const name = (key: string) => `${key}-${size.width}`

      // 头版直开每日快报
      await expect(page.locator('[data-front-briefing]')).toBeVisible()
      await guard(page)
      await shot(page, name('front'))
      await page.locator('[data-front-briefing]').click()
      const briefing = page.getByRole('dialog').first()
      await expect(briefing).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(briefing).toBeHidden()

      // 深度工具与统一返回条
      await page.getByRole('button', { name: '深度工具', exact: true }).click()
      await expect(page.getByRole('menuitemradio')).toHaveCount(3)
      await shot(page, name('tools-menu'))
      await page.getByTestId('open-entity-archive-btn').click()
      await expect(page.locator('[data-pulse-tool-bar]')).toContainText('实体档案')
      await guard(page)
      await shot(page, name('tools'))
      await page.getByRole('button', { name: '返回头版', exact: true }).click()
      await expect(page.locator('[data-pulse-tool-bar]')).toHaveCount(0)

      // 关注与收藏四组
      await openR30View(fixture, 'watchlist')
      const groups = page.locator('[role=tablist][aria-orientation=vertical]').getByRole('tab')
      await expect(groups).toHaveCount(4)
      const segments = page.locator('[data-watch-segments]')
      for (const [group, second] of [[/^关注与追踪/, '个人追踪轨'], [/^收藏与历史/, '最近阅读'], [/^高亮与选题单/, '选题单']] as const) {
        await groups.filter({ hasText: group }).click()
        await expect(segments.getByRole('radio')).toHaveCount(2)
        await shot(page, name(`watch-${second}-1`))
        await segments.getByRole('radio', { name: second, exact: true }).click()
        await expect(segments.getByRole('radio', { name: second, exact: true })).toHaveAttribute('aria-checked', 'true')
        await expect(groups.filter({ hasText: group })).toHaveAttribute('aria-selected', 'true')
        await guard(page)
        await shot(page, name(`watch-${second}-2`))
      }
      await groups.filter({ hasText: /^本地文档/ }).click()
      await expect(segments).toHaveCount(0)

      await openR30View(fixture, 'channels')
      await guard(page)
      await shot(page, name('channels'))
    })
  })
}
