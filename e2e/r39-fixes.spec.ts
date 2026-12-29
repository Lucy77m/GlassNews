import { expect, test } from '@playwright/test'
import { withR39Window } from './helpers/r39-dense-fixture'
import { r39TopicOf } from './helpers/r39-dense-data'
import { openR30View } from './helpers/r30-windows-fixture'

test('R39 empty tracking, promotional lead and unique channel selection', async () => {
  await withR39Window({ listing: 'all-new' }, async fixture => {
    const { page } = fixture
    await page.locator(`[data-pulse-key-row="${r39TopicOf('promo')}"]`).click()
    await expect(page.locator('[data-report-source-id]').first()).toBeVisible()
    await expect(page.locator('[data-workspace-main] h1 + p.gn-lead')).toHaveCount(0)
    await openR30View(fixture, 'watchlist')
    await expect(page.getByRole('button', { name: '加载更多专题' })).toHaveCount(0)
    await openR30View(fixture, 'channels')
    const pinned = page.locator('[data-reorder-row="adapter:zhihu"]')
    await expect(pinned.locator('[data-channel-pin] svg')).toHaveAttribute('fill', 'currentColor')
    const pinRow = pinned.getByRole('button').first()
    await pinRow.click()
    const selected = page.locator('.gn-channel-dir-row [aria-current="true"]')
    await expect(pinRow).toHaveAttribute('aria-current', 'true')
    const category = page.locator('.gn-channel-dir-row:not([data-reorder-row]) button').filter({ hasText: '知乎' }).first()
    await category.click()
    await expect(category).toHaveAttribute('aria-current', 'true')
    await expect(selected).toHaveCount(1)
    await pinRow.click()
    await expect(pinRow).toHaveAttribute('aria-current', 'true')
    await expect(selected).toHaveCount(1)
  })
})
