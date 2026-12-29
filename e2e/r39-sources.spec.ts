import { expect, test } from '@playwright/test'
import { openR30View, resizeR30 } from './helpers/r30-windows-fixture'
import { R39_EMPTY, R39_FAILED, R39_SPARSE } from './helpers/r39-dense-data'
import { applyR39Settings, withR39Window } from './helpers/r39-dense-fixture'

test('R39 newsstand aligns every rank and keeps refresh accessible', async () => {
  await withR39Window({}, async fixture => {
    const { page } = fixture
    for (const scale of [1, 1.18]) {
      if (scale !== 1) {
        await openR30View(fixture, 'realtime')
        await applyR39Settings(fixture, { appearance: { fontScale: scale } })
      }
      await resizeR30(fixture, 1180, 760)
      await openR30View(fixture, 'channels')
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-scale'))).toBe(String(scale))
      await page.locator('article ol li').first().waitFor()
      await page.mouse.move(2, 2)
      const cards = page.locator('article:has(footer)')
      const source = (label: string) => cards.filter({ has: page.locator('header', { hasText: label }) }).first()
      await expect(source(R39_SPARSE.label).locator('li')).toHaveCount(3)
      await expect(source(R39_EMPTY.label).locator('li')).toHaveCount(0)
      await expect(source(R39_FAILED.label).locator('header button').last()).toHaveCSS('opacity', '1')
      const refresh = cards.first().locator('header button').last()
      await expect(refresh).toHaveCSS('opacity', '0')
      await cards.first().hover()
      await expect(refresh).toHaveCSS('opacity', '1')
      await page.mouse.move(2, 2)
      await cards.first().locator('[aria-pressed]').focus()
      await page.keyboard.press('Tab')
      await expect(refresh).toBeFocused()
      await expect(refresh).toHaveCSS('opacity', '1')
      await expect(cards.locator('p [data-source-capability]').first()).toBeVisible()
      // The hovered card rises by 1px. Compare rows after it settles.
      await page.waitForFunction(() => [...document.querySelectorAll('.gn-newsstand-card')]
        .every(card => !card.getAnimations().some(animation => animation.playState === 'running')))
      const rows = await cards.evaluateAll(nodes => nodes.map(card => ({
        y: card.getBoundingClientRect().top,
        lines: [...card.querySelectorAll('li,footer')].map(el => el.getBoundingClientRect().top),
        overflow: card.scrollWidth - card.clientWidth,
      })))
      expect(rows[0].y).toBe(rows[1].y)
      for (const row of rows) {
        expect(row.overflow).toBeLessThanOrEqual(1)
        const siblings = rows.filter(other => other.y === row.y)
        const longest = siblings.sort((a, b) => b.lines.length - a.lines.length)[0]
        expect(row.lines.at(-1)).toBe(longest.lines.at(-1))
        expect(row.lines.slice(0, -1)).toEqual(longest.lines.slice(0, row.lines.length - 1))
      }
    }
  })
})

test('R39 GitHub boards and period fit within three control rows', async () => {
  await withR39Window({}, async fixture => {
    const { page } = fixture
    await openR30View(fixture, 'github')
    const repo = page.locator('[data-github-repo]').first()
    await repo.waitFor()
    const header = page.locator('div:has(> .gn-github-search)')
    const boards = header.locator('button[aria-pressed]')
    await expect(boards).toHaveCount(5)
    const topics = page.getByRole('group', { name: '热门领域' })
    const picker = topics.getByRole('combobox')
    const buttons = topics.getByRole('button')
    const labels = await buttons.allTextContents()
    expect(labels).toHaveLength(7)
    for (const width of [1180, 1440, 1920]) {
      await resizeR30(fixture, width, 900)
      if (width === 1180) {
        await expect(picker).toBeVisible()
        await expect(buttons).toHaveCount(0)
        expect(await picker.locator('option').allTextContents()).toEqual(labels)
      } else {
        await expect(picker).toHaveCount(0)
        await expect(buttons).toHaveCount(7)
      }
      const layout = await header.evaluate(node => {
        const controls = [...node.querySelectorAll('button,input,select')]
        const rects = controls.map(el => el.getBoundingClientRect())
        const bounds = node.getBoundingClientRect()
        return {
          fits: rects.every(r => r.left >= bounds.left - 1 && r.right <= bounds.right + 1),
          rows: new Set(rects.map(r => Math.round((r.top + r.height / 2) / 5))).size,
          separate: node.querySelector('select')!.getBoundingClientRect().top >= node.querySelector('[aria-pressed]')!.getBoundingClientRect().bottom,
        }
      })
      expect(layout).toEqual({ fits: true, rows: 3, separate: true })
      expect(await repo.evaluate(el => el.getBoundingClientRect().right - el.querySelector('strong:last-child:not([title])')!.getBoundingClientRect().right)).toBeLessThan(24)
    }
    await resizeR30(fixture, 1180, 760)
    await picker.selectOption('llm')
    await expect(picker).toHaveValue('llm')
    await resizeR30(fixture, 1440, 900)
    await expect(buttons.nth(1)).toHaveAttribute('aria-pressed', 'true')
  })
})
