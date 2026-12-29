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

  test(`R41 settings hold five columns and old entries still land at ${size.width}`, async () => {
    await withR39Window({ size }, async fixture => {
      const { page } = fixture
      const name = (key: string) => `settings-${key}-${size.width}`
      const region = page.getByRole('region', { name: '设置', exact: true })
      const tab = (id: string) => page.locator(`[data-r29-settings-tab-label="${id}"]`)
      const preview = region.getByRole('heading', { name: '版面实时预览' })

      await page.keyboard.press('Control+,')
      await expect(page.locator('[data-r29-settings-tab-label]')).toHaveCount(5)
      for (const [id, groups] of [['appearance', 1], ['sources', 3], ['byok', 1], ['automation', 1], ['diagnostics', 3]] as const) {
        await tab(id).click()
        const headers = region.locator('[data-settings-group] > button')
        await expect(headers).toHaveCount(groups)
        await expect(region.locator('[data-settings-group] > button[aria-expanded="true"]')).toHaveCount(0)
        await expect(preview).toHaveCount(id === 'appearance' ? 1 : 0)
        await guard(page)
        await shot(page, name(id))
        for (const header of await headers.all()) await header.click()
        await expect(region.locator('[data-settings-group] > button[aria-expanded="true"]')).toHaveCount(groups)
        await guard(page)
        if (SHOTS) {
          await region.locator('[data-settings-group]').first().scrollIntoViewIfNeeded()
          await shot(page, name(id + '-open'))
        }
      }

      // 信源栏首屏：网络与场景预设、质量总览、体检
      await tab('sources').click()
      await expect(region.locator('[data-scene-presets]')).toBeVisible()
      await expect(region.getByTestId('source-quality-panel')).toBeVisible()
      await expect(region.locator('[data-quality-grade]')).toHaveCount(3)
      await page.keyboard.press('Escape')
      await expect(region).toHaveCount(0)

      // 命令面板里的旧栏名落到新栏，并展开所在的折叠组
      for (const [query, id, anchor] of [['快捷键', 'shortcuts', 'shortcuts-capture'], ['agent mcp', 'agent', 'agent-mcp'], ['阅读历史', 'reading', 'reading-defaults']] as const) {
        await page.keyboard.press('Control+k')
        await page.getByRole('dialog').getByRole('textbox').or(page.getByRole('dialog').getByRole('combobox')).first().fill(query)
        await page.locator(`#command-action-setting-${id}`).click()
        await expect(region.locator(`[data-settings-anchor="${anchor}"]`)).toBeInViewport()
        await page.keyboard.press('Escape')
        await expect(region).toHaveCount(0)
      }
    })
  })
}

test('R41 dialogs loaded on demand open, take focus and close', async () => {
  await withR39Window({ size: { width: 1180, height: 760 } }, async fixture => {
    const { page } = fixture
    const region = page.getByRole('region', { name: '设置', exact: true })
    const check = async (open: () => Promise<void>) => {
      await open()
      const dialog = page.locator('dialog[open]')
      await expect(dialog).toHaveCount(1)
      await expect.poll(() => dialog.evaluate(node => node.contains(document.activeElement))).toBe(true)
      await guard(page)
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect(region).toBeVisible()
    }
    await page.keyboard.press('Control+,')
    await page.locator('[data-r29-settings-tab-label="sources"]').click()
    await region.locator('[data-settings-group="sources-discovery"] > button').click()
    await region.locator('[data-settings-group="sources-advanced"] > button').click()
    await check(() => region.getByRole('button', { name: '新建网页监测' }).click())
    await check(() => region.getByRole('button', { name: '连通性体检与单源路由' }).click())
    await page.locator('[data-r29-settings-tab-label="automation"]').click()
    await region.locator('[data-settings-group="automation-advanced"] > button').click()
    await check(() => region.getByRole('button', { name: '新建规则' }).first().click())
    await check(() => region.getByRole('button', { name: '添加推送渠道' }).click())
  })
})
