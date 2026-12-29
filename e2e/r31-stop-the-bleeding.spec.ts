import { expect, test } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  openR30FixtureArticle, R30_ARTICLES, r30FixtureRow, restartR30, withR30Window, type R30Fixture,
} from './helpers/r30-windows-fixture'

const shots = process.env.GLASSNEWS_R31_SHOTS ?? 'artifacts/r31/w1/shots'
const shot = async ({ page }: R30Fixture, name: string) => {
  mkdirSync(shots, { recursive: true })
  await page.screenshot({ path: join(shots, name + '.png') })
}
const drawer = ({ page }: R30Fixture) => page.locator('[data-copilot-drawer]')
const readKeymap = ({ profile }: R30Fixture) =>
  JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8')).shortcuts?.keymap?.openCopilot as string | undefined

test.beforeEach(() => {
  test.skip(process.platform !== 'win32', 'R31 desktop acceptance runs on Windows only')
})

test('R31 W1.1 a recorded shortcut survives view changes and a real restart', async () => {
  await withR30Window({}, async (fixture) => {
    await fixture.page.keyboard.press('Control+,')
    const dialog = fixture.page.getByRole('region', { name: '设置', exact: true })
    await fixture.page.getByRole('tab', { name: /效率与连接/ }).click()
    const anchor = dialog.locator('[data-settings-anchor="shortcuts-keymap"]')
    const row = anchor.locator('div.py-2\\.5').filter({ hasText: '打开本地情报副驾驶' })
    await row.getByRole('button', { name: '录制' }).click()
    await fixture.page.keyboard.press('Control+Shift+Y')
    await expect.poll(() => readKeymap(fixture)).toBe('CommandOrControl+Shift+Y')
    await shot(fixture, 'shortcuts-recorded')
    await fixture.page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await fixture.page.locator('button').filter({ has: fixture.page.locator('[data-r29-nav-label="watchlist"]') }).click()

    for (let start = 0; start < 2; start++) {
      await restartR30(fixture)
      // Loading and saving on startup used to drop every recorded key.
      await fixture.page.locator('button').filter({ has: fixture.page.locator('[data-r29-nav-label="channels"]') }).click()
      await fixture.page.waitForTimeout(800)
      expect(readKeymap(fixture)).toBe('CommandOrControl+Shift+Y')
    }
    await fixture.page.keyboard.press('Control+Shift+Y')
    await expect(drawer(fixture)).toBeVisible()
  })
})

test('R31 W1.2 the overview stays put until a story is opened', async () => {
  await withR30Window({ frontPageDefault: 'overview' }, async (fixture) => {
    const { page } = fixture
    const overview = page.locator('[data-front-page-scroll]')
    await expect(overview).toBeVisible()
    // Give the disposable profile two categories, so switching really replaces the selected story.
    const database = new DatabaseSync(join(fixture.profile, 'glassnews.db'))
    try {
      database.exec('PRAGMA busy_timeout = 5000')
      database.prepare("UPDATE topics SET category = 'sports' WHERE id = ?").run(R30_ARTICLES[1].topicId)
    } finally { database.close() }
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(overview).toBeVisible()
    const category = (id: string) => page.locator(`[data-category-id="${id}"]`)
    for (const id of ['tech', 'sports', 'all', 'sports', 'tech']) {
      await category(id).click()
      await expect(category(id)).toHaveAttribute('aria-pressed', 'true')
      await expect(r30FixtureRow(fixture, R30_ARTICLES[id === 'sports' ? 1 : 0])).toBeVisible()
      await page.waitForTimeout(250)
      await expect(overview).toBeVisible()
    }
    await expect(r30FixtureRow(fixture)).toBeVisible()
    await page.waitForTimeout(500)
    await expect(overview).toBeVisible()
    await shot(fixture, 'overview-after-category')
    await openR30FixtureArticle(fixture)
    await expect(overview).toBeHidden()
  })
})

test('R31 W1.4 the drawer covers the original page and Escape closes one layer', async () => {
  await withR30Window({}, async (fixture) => {
    const { app, page } = fixture
    await app.evaluate(({ session }) => {
      session.fromPartition('persist:reader-web').protocol.handle('https', () =>
        new Response('<!doctype html><title>fixture</title><body style="background:#cde"><h1>Original page fixture</h1>', {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }))
    })
    const nativeVisible = () => app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.contentView.children
        .filter((child) => 'webContents' in child && (child.webContents as Electron.WebContents).getURL().includes('glassnews-r30-qa.test'))
        .map((child) => child.getVisible()))
    await openR30FixtureArticle(fixture)
    await page.getByRole('radio', { name: '原貌' }).or(page.getByRole('tab', { name: '原貌' })).first().click()
    await expect.poll(nativeVisible, { timeout: 15_000 }).toEqual([true])

    const opener = page.locator('[role="toolbar"] button').first()
    await opener.focus()
    await page.keyboard.press('Control+Shift+A')
    await expect(drawer(fixture)).toBeVisible()
    await expect.poll(nativeVisible).toEqual([false])
    await expect.poll(() => drawer(fixture).evaluate((element) => element.contains(document.activeElement))).toBe(true)
    const uncovered = await drawer(fixture).evaluate((element) => {
      const { left, right, top, height } = element.getBoundingClientRect()
      return [0.2, 0.5, 0.8].every((part) => element.contains(document.elementFromPoint((left + right) / 2, top + height * part)))
    })
    expect(uncovered).toBe(true)
    await shot(fixture, 'drawer-over-original-page')

    await page.keyboard.press('Control+K')
    const palette = page.getByRole('dialog').filter({ visible: true })
    await expect(palette).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(palette).toHaveCount(0)
    await expect(drawer(fixture)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(drawer(fixture)).toHaveCount(0)
    await expect.poll(nativeVisible).toEqual([true])
    await expect(opener).toBeFocused()
  })
})

test('R31 W1 a keyboard-focused search field draws its ring on the frame', async () => {
  await withR30Window({}, async (fixture) => {
    const { page } = fixture
    await page.keyboard.press('Control+K')
    const input = page.getByRole('combobox').filter({ visible: true }).first()
    await expect(input).toBeFocused()
    const outline = () => page.locator('.gn-focus-frame').filter({ visible: true }).first().evaluate((element) => {
      const { outlineStyle, outlineWidth } = getComputedStyle(element)
      return `${outlineStyle} ${outlineWidth}`
    })
    await expect.poll(outline).toBe('solid 2px')
    await shot(fixture, 'palette-focus-frame')
  })
})
