import { expect, type Locator, type Page } from '@playwright/test'

export const R29_JA_WINDOWS_SIZES = [
  { width: 1440, height: 900 },
  { width: 1180, height: 760 },
] as const

async function waitForJapaneseFont(page: Page) {
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja-JP')
  await page.evaluate(async () => { await document.fonts.ready })
}

/** Ranges measure actual rendered text, not the width of an ellipsis/clipping element. */
async function assertSingleLineLabels(labels: Locator, area: string) {
  const failures = await labels.evaluateAll((elements) => elements.flatMap((label) => {
    const button = label.closest('button')
    const rail = label.closest('[role="tablist"]') ?? label.closest('aside')
    const range = document.createRange()
    range.selectNodeContents(label)
    const text = Array.from(range.getClientRects()).filter(rect => rect.width > 0 && rect.height > 0)
    const boxes = [label, button, rail].filter(el => el !== null).map(el => el.getBoundingClientRect())
    const reasons: string[] = []
    if (!button?.title.trim()) reasons.push('missing full title')
    if (getComputedStyle(label).writingMode !== 'horizontal-tb') reasons.push('vertical writing mode')
    if (!text.length) reasons.push('no measurable text')
    else {
      const line = text[0].top + text[0].height / 2
      if (text.some(rect => Math.abs(rect.top + rect.height / 2 - line) > 5)) reasons.push('wrapped text')
      if (text.some(rect => boxes.some(box => rect.left < box.left - 1 || rect.right > box.right + 1))) {
        reasons.push('clipped or overlapped text')
      }
      const categoryPin = button?.closest('.gn-category-row')?.querySelector('[data-category-pin]')?.getBoundingClientRect()
      if (categoryPin?.width && text.some(rect => rect.right > categoryPin.left + 1)) reasons.push('overlaps pin')
    }
    return reasons.length ? [(label.textContent?.trim() ?? '') + ': ' + reasons.join(', ')] : []
  }))
  expect(failures, area).toEqual([])
}

export async function assertR29JaSidebarGeometry(page: Page) {
  await waitForJapaneseFont(page)
  const navigation = page.locator('[data-r29-nav-label]')
  const categories = page.locator('[data-r29-category-label]')
  await expect(navigation).toHaveCount(5)
  await expect(categories).toHaveCount(8)
  await assertSingleLineLabels(navigation, 'all five sidebar views')
  await assertSingleLineLabels(categories, 'all eight built-in categories')
}

export async function assertR29JaSettingsGeometry(page: Page) {
  await waitForJapaneseFont(page)
  const tabs = page.locator('[data-r29-settings-tab-label]')
  const rows = page.locator('[data-ja-compact-setting]')
  await expect(tabs).toHaveCount(8)
  // Scroll only the tab strip when needed. Every tab must be fully readable once brought into view.
  for (let i = 0; i < 8; i += 1) {
    const tab = tabs.nth(i)
    await tab.scrollIntoViewIfNeeded()
    await assertSingleLineLabels(tab, 'settings tab ' + (i + 1))
  }
  await expect(rows.first()).toBeVisible()
  const broken = await rows.evaluateAll(elements => elements.flatMap(row => {
    const name = row.querySelector('[data-r29-setting-label]')
    const copy = row.querySelector('.gn-settings-row-copy')
    const controls = row.children.item(1)
    if (!name || !copy || !controls || !name.getClientRects().length) return []
    const labelRect = copy.getBoundingClientRect(), controlRect = controls.getBoundingClientRect()
    const lineWidth = row.getBoundingClientRect().width
    const em = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
    const tooNarrow = labelRect.width < Math.min(lineWidth, 15 * em) - 1
    const xOverlap = Math.min(labelRect.right, controlRect.right) - Math.max(labelRect.left, controlRect.left)
    const yOverlap = Math.min(labelRect.bottom, controlRect.bottom) - Math.max(labelRect.top, controlRect.top)
    return tooNarrow || (xOverlap > 1 && yOverlap > 1) ? [name.textContent] : []
  }))
  expect(broken, 'settings body names must not be squeezed or overlap controls').toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
}
