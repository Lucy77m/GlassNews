import { expect, test } from '@playwright/test'
import { openR30FixtureArticle, withR30Window, type R30Fixture } from './helpers/r30-windows-fixture'

test.beforeEach(() => {
  test.skip(process.platform !== 'win32', 'R31 desktop acceptance runs on Windows only')
})

const press = (fixture: R30Fixture, key: string) => fixture.page.keyboard.press(key)
/** Whether the window currently draws the original web page above the interface. */
const originalVisible = ({ app }: R30Fixture) => app.evaluate(({ BrowserWindow }) =>
  BrowserWindow.getAllWindows()[0]!.contentView.children
    .filter((child) => 'webContents' in child && (child.webContents as Electron.WebContents).getURL().includes('glassnews-r30-qa.test'))
    .map((child) => child.getVisible()))

test('R31 W5.1 Escape closes the top layer only and returns to what opened it', async () => {
  await withR30Window({}, async (fixture) => {
    const { page } = fixture
    await test.step('naming a saved search', async () => {
      await press(fixture, 'Control+K')
      const query = page.getByRole('combobox', { name: '搜索新闻或命令' })
      await query.fill('月球')
      await page.getByRole('button', { name: '保存当前检索' }).click()
      const naming = page.getByRole('textbox', { name: '检索名称' })
      await expect(naming).toBeFocused()
      await press(fixture, 'Escape')
      await expect(naming).toHaveCount(0)
      await expect(query).toBeFocused()
      await press(fixture, 'Escape')
      await expect(query).toHaveCount(0)
    })
    await test.step('the export menu of the briefing', async () => {
      await press(fixture, 'Control+Shift+B')
      const menu = page.locator('details').filter({ has: page.locator('summary', { hasText: '更多导出' }) })
      await menu.locator('summary').click()
      await expect(menu).toHaveAttribute('open', '')
      await press(fixture, 'Escape')
      await expect(menu).not.toHaveAttribute('open', '')
      await expect(menu.locator('summary')).toBeFocused()
      await press(fixture, 'Escape')
      await expect(menu).toHaveCount(0)
    })
    await test.step('a drawer above the settings page', async () => {
      await press(fixture, 'Control+,')
      const settings = page.getByRole('region', { name: '设置', exact: true })
      await expect(settings).toBeVisible()
      await press(fixture, 'Control+Shift+A')
      const drawer = page.locator('[data-copilot-drawer]')
      await expect(drawer).toBeVisible()
      // The key repeats while it is held down.
      await page.keyboard.down('Escape')
      for (let i = 0; i < 4; i++) await page.keyboard.down('Escape')
      await page.keyboard.up('Escape')
      await expect(drawer).toHaveCount(0)
      await expect(settings).toBeVisible()
      await press(fixture, 'Escape')
      await expect(settings).toHaveCount(0)
    })
  })
})

test('R31 W5.1 the original page gives way to every menu above it', async () => {
  await withR30Window({}, async (fixture) => {
    const { page } = fixture
    await fixture.app.evaluate(({ session }) => {
      session.fromPartition('persist:reader-web').protocol.handle('https', () =>
        new Response('<!doctype html><title>fixture</title><h1>Original page fixture</h1>', {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }))
    })
    const reader = await openR30FixtureArticle(fixture)
    const dossier = reader.locator('[data-r30-reader-dossier]')
    await page.getByRole('radio', { name: '原貌' }).click()
    await expect.poll(() => originalVisible(fixture)).toEqual([true])
    for (const trigger of [reader.locator('[data-r30-reader-more]'), dossier]) {
      await trigger.click()
      await expect(trigger).toHaveAttribute('aria-expanded', 'true')
      await expect.poll(() => originalVisible(fixture)).toEqual([false])
      await press(fixture, 'Escape')
      await expect(trigger).toHaveAttribute('aria-expanded', 'false')
      await expect(trigger).toBeFocused()
      await expect.poll(() => originalVisible(fixture)).toEqual([true])
    }
  })
})
