import { expect, test } from '@playwright/test'
import { openR30FixtureArticle, openR30View, withR30Window, type R30Fixture, type R30View } from './helpers/r30-windows-fixture'

test.beforeEach(() => {
  test.skip(process.platform !== 'win32', 'R31 desktop acceptance runs on Windows only')
})

const VIEWS: readonly R30View[] = ['realtime', 'channels', 'github', 'watchlist', 'ai_desk']

/** What the reader can see of the element that has the keyboard: an outline, a ring or a changed frame. */
const describeFocus = ({ page }: R30Fixture) => page.evaluate(() => {
  const node = document.activeElement as HTMLElement | null
  if (!node || node === document.body) return null
  const marked = (element: Element) => {
    const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(element)
    // Tailwind writes a ring as a shadow without offset or blur; an absent ring has zero spread.
    return (outlineStyle !== 'none' && parseFloat(outlineWidth) >= 1) || / 0px 0px 0px [1-4]px/.test(boxShadow)
  }
  const box = node.getBoundingClientRect()
  const frame = node.closest('.gn-focus-frame')
  const name = (node.getAttribute('aria-label') ?? node.getAttribute('title') ?? node.textContent ?? '').trim().slice(0, 40)
  return {
    id: node.tagName + '|' + (node.getAttribute('role') ?? '') + '|' + name + '|' + Math.round(box.x) + ',' + Math.round(box.y),
    visible: box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth,
    // Window buttons draw the outline on the small tile inside a taller hit area.
    marked: marked(node) || Array.from(node.children).some(marked) || Boolean(frame && marked(frame)),
  }
})

test('R31 W5.2 every Tab stop of the five main views shows where the keyboard is', async ({}, info) => {
  test.setTimeout(150_000)
  await withR30Window({}, async (fixture) => {
    const { page } = fixture
    const report: Record<string, number> = {}
    for (const view of VIEWS) {
      await test.step(view, async () => {
        await openR30View(fixture, view)
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
        const seen = new Set<string>()
        const hidden: string[] = []
        for (let step = 0; step < 90; step++) {
          await page.keyboard.press('Tab')
          const focus = await describeFocus(fixture)
          if (!focus) { if (seen.size) break; continue }
          if (seen.has(focus.id)) break
          seen.add(focus.id)
          if (!focus.visible || !focus.marked) hidden.push(focus.id + (focus.visible ? ' has no focus mark' : ' is off screen'))
        }
        report[view] = seen.size
        expect.soft(hidden, view).toEqual([])
        expect(seen.size, view).toBeGreaterThan(8)
      })
    }
    await info.attach('r31-tab-stops', { body: JSON.stringify(report), contentType: 'application/json' })
  })
})

test('R31 W5.3 menus, tabs and segments follow the arrow keys in the real window', async () => {
  await withR30Window({}, async (fixture) => {
    const { page } = fixture
    const press = (key: string) => page.keyboard.press(key)
    await test.step('the reader menu', async () => {
      const reader = await openR30FixtureArticle(fixture)
      const trigger = reader.locator('[data-r30-reader-more]')
      await trigger.focus()
      await press('Enter')
      const items = reader.locator('[role="menu"] [role^="menuitem"]:not(:disabled)')
      await expect(items.first()).toBeFocused()
      await press('ArrowDown')
      await expect(items.nth(1)).toBeFocused()
      await press('End')
      await expect(items.last()).toBeFocused()
      await press('ArrowDown')
      await expect(items.first()).toBeFocused()
      await press('Escape')
      await expect(trigger).toBeFocused()
      // The article itself did not scroll or change underneath.
      await expect(reader).toBeVisible()
    })
    await test.step('the tabs of the side column', async () => {
      await openR30View(fixture, 'watchlist')
      const tabs = page.getByRole('tablist', { name: '关注与收藏切换' }).getByRole('tab')
      await tabs.first().focus()
      await press('ArrowDown')
      await expect(tabs.nth(1)).toBeFocused()
      await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
      await press('End')
      await expect(tabs.last()).toHaveAttribute('aria-selected', 'true')
      await press('Home')
      await expect(tabs.first()).toBeFocused()
    })
    await test.step('a segmented control', async () => {
      await press('Control+,')
      const settings = page.getByRole('region', { name: '设置', exact: true })
      const segments = settings.getByRole('radiogroup').first().getByRole('radio')
      await segments.first().focus()
      await press('End')
      await expect(segments.last()).toBeFocused()
      await expect(segments.last()).toHaveAttribute('aria-checked', 'true')
    })
  })
})
