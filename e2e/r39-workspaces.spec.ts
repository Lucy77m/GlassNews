import { expect, test, type Locator } from '@playwright/test'
import { openR30View, resizeR30 } from './helpers/r30-windows-fixture'
import { withR39Window } from './helpers/r39-dense-fixture'

const edges = (item: Locator) => item.evaluate(el => {
  const { left, right } = el.getBoundingClientRect()
  return { left: Math.round(left), right: Math.round(right) }
})

test('R39 heat page keeps both ranges on one toolbar and explains empty hours', async () => {
  await withR39Window({}, async ({ page }) => {
    const toolbar = page.locator('[data-pulse-views]')
    await toolbar.getByRole('radio', { name: '热力与趋势', exact: true }).click()
    const strip = page.locator('section[aria-label="24 小时分时段热力条带"]')
    await strip.waitFor()
    await expect(page.getByRole('button', { name: '热力与趋势', exact: true })).toHaveCount(0)
    const day = toolbar.getByRole('radio', { name: '24 小时', exact: true })
    const trend = toolbar.getByRole('radio', { name: '7 / 30 天趋势', exact: true })
    await expect(day).toHaveAttribute('aria-checked', 'true')

    const bars = await strip.locator('li > div').evaluateAll(nodes => nodes.map(el => ({
      bottom: Math.round(el.getBoundingClientRect().bottom), drawn: Math.round(el.getBoundingClientRect().height), wanted: parseFloat((el as HTMLElement).style.height),
    })))
    expect(bars).toHaveLength(24)
    expect(new Set(bars.map(bar => bar.bottom)).size).toBe(1)
    for (const bar of bars) expect(bar.drawn).toBe(bar.wanted)
    await expect(strip).toContainText('灰色短条表示该小时没有新记录')

    await day.focus()
    await page.keyboard.press('ArrowRight')
    await expect(trend).toHaveAttribute('aria-checked', 'true')
    const week = page.getByRole('button', { name: '7 天', exact: true })
    const month = page.getByRole('button', { name: '30 天', exact: true })
    const colour = (item: Locator) => item.evaluate(el => getComputedStyle(el).backgroundColor)
    await expect(page.locator('meter').first()).toHaveCSS('appearance', 'none')
    await expect(week).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => await colour(week) !== await colour(month)).toBe(true)
    const picked = await colour(week)
    await month.click()
    await page.mouse.move(2, 2)
    await expect(month).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => colour(month)).toBe(picked)
    await day.click()
    await expect(strip).toBeVisible()
  })
})

test('R39 saved and tracked lists share the hotspot title without growing their rows', async () => {
  await withR39Window({ size: { width: 1180, height: 760 } }, async fixture => {
    const { page } = fixture
    await openR30View(fixture, 'watchlist')
    for (const tab of [/^关注议题/, /^收藏文章/]) {
      await page.getByRole('tab', { name: tab }).first().click()
      const rows = page.locator('[data-workspace-rail] [data-virtual-row]')
      await rows.nth(1).waitFor()
      await expect(rows.nth(1).locator('[data-list-title]')).toHaveCSS('font-size', '15px')
      await expect(rows.nth(1).locator('[data-list-title]')).toHaveCSS('font-weight', '600')
      const fit = await rows.evaluateAll(nodes => nodes.map(row => {
        const button = row.querySelector('button.gn-feed-row')!
        return { height: row.getBoundingClientRect().height, clipped: button.scrollHeight > button.clientHeight + 1 }
      }))
      for (const row of fit) expect(row).toEqual({ height: 76, clipped: false })
    }
    const saved = page.locator('[data-workspace-rail] [data-virtual-row]')
    await expect(saved.first().locator('[data-source-dot]')).toBeVisible()
    // The article just read turns quiet once another one is current.
    await saved.nth(1).locator('button.gn-feed-row').click()
    await expect(saved.first().locator('.gn-feed-row')).toHaveClass(/gn-feed-row-read/)
    await expect(saved.first().locator('[data-list-title]')).toHaveCSS('font-weight', '400')
    await expect(saved.first().locator('[data-list-title]')).toHaveCSS('opacity', '1')
    await expect(saved.nth(1).locator('[data-list-title]')).toHaveCSS('font-weight', '600')
  })
})

test('R39 analysis desk shares one centred column across its three tabs', async () => {
  await withR39Window({}, async fixture => {
    const { page } = fixture
    await openR30View(fixture, 'ai_desk')
    for (const [width, height] of [[1180, 760], [1440, 900], [1920, 1080]] as const) {
      await resizeR30(fixture, width, height)
      await page.getByText('多方研判', { exact: true }).first().click()
      const panel = page.locator('#unavailable-topic-panel')
      const column = await edges(panel)
      expect(column.right - column.left).toBe(760)
      const sheet = await edges(page.locator('.gn-sheet').filter({ has: panel }))
      expect(Math.abs(column.left - sheet.left - (sheet.right - column.right))).toBeLessThanOrEqual(12)
      for (const part of ['.gn-state-line > section', '.gn-state-list h2', '.gn-state-list label', '.gn-row-py p']) {
        expect((await edges(panel.locator(part).first())).left).toBe(column.left)
      }
      expect((await edges(panel.locator('.gn-state-list label'))).right).toBe(column.right)
      for (const tab of ['趋势推演', '预测复盘']) {
        await page.getByText(tab, { exact: true }).first().click()
        expect((await edges(page.locator('.gn-state-fill h2'))).left).toBe(column.left)
      }
    }
  })
})

test('R39 settings align search, content and footer in every category', async () => {
  await withR39Window({}, async fixture => {
    const { page } = fixture
    await page.keyboard.press('Control+,')
    const region = page.getByRole('region', { name: '设置', exact: true })
    for (const [width, height] of [[1180, 760], [1440, 900], [1920, 1080]] as const) {
      await resizeR30(fixture, width, height)
      const rights = new Set<number>()
      for (const id of ['agent', 'automation', 'appearance']) {
        await page.locator(`[data-r29-settings-tab-label="${id}"]`).click()
        const body = await edges(region.locator(`[data-settings-anchor="section-${id}"]`))
        expect((await edges(region.locator('.gn-focus-frame').first())).left).toBe(body.left)
        expect((await edges(region.getByRole('button', { name: '仅看已修改项' }))).right).toBe(body.right)
        expect((await edges(region.locator('[role=status]').last())).left).toBe(body.left)
        expect((await edges(region.getByRole('button', { name: '完成 (Esc)' }))).right).toBe(body.right)
        rights.add(body.right)
      }
      expect(rights.size).toBe(1)
    }
    const heading = region.getByRole('heading', { name: '版面实时预览' })
    const toggle = region.getByRole('button', { name: '切至示例短文' })
    const middle = async (item: Locator) => { const box = (await item.boundingBox())!; return box.y + box.height / 2 }
    expect(Math.abs(await middle(heading) - await middle(toggle))).toBeLessThanOrEqual(2)
    await toggle.click()
    await expect(region.getByRole('button', { name: '切至示例短文' })).toHaveCount(0)
    // Other categories keep their own overview tabs; the sample switch stays with the preview.
    await page.locator('[data-r29-settings-tab-label="byok"]').click()
    await region.getByRole('radio', { name: '版面预览' }).or(region.getByRole('tab', { name: '版面预览' })).first().click()
    await expect(region.getByRole('button', { name: '切至示例短文' })).toBeVisible()
  })
})
