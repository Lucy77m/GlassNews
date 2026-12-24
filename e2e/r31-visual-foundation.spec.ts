import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openR30FixtureArticle, restartR30, withR30Window, type R30Fixture } from './helpers/r30-windows-fixture'

const shots = process.env.GLASSNEWS_R31_SHOTS ?? 'artifacts/r31/w2/shots'
const papers = ['studio-white', 'ivory-carbon', 'newsprint-burgundy', 'stone-pine', 'charcoal-ink'] as const
const shot = async ({ page }: R30Fixture, name: string) => {
  mkdirSync(shots, { recursive: true })
  await page.screenshot({ path: join(shots, name + '.png') })
}
const settingsPath = ({ profile }: R30Fixture) => join(profile, 'settings.json')
const readSettings = (fixture: R30Fixture) => JSON.parse(readFileSync(settingsPath(fixture), 'utf8'))
const fontOf = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((node) => getComputedStyle(node).fontFamily)

test.beforeEach(() => {
  test.skip(process.platform !== 'win32', 'R31 desktop acceptance runs on Windows only')
})

test('R31 W2 every paper resolves the interface sizes, radii and scrollbar', async () => {
  await withR30Window({}, async (fixture) => {
    const { page } = fixture
    const seen = await page.evaluate((names) => {
      const root = document.documentElement
      const original = root.dataset.paper
      const probe = document.createElement('div')
      probe.style.cssText = 'position:fixed;overflow:scroll;width:100px;height:100px;left:-200px'
      probe.innerHTML = '<div style="height:900px"></div>'
      document.body.append(probe)
      const size = (name: string) => {
        probe.style.fontSize = `var(${name})`
        return getComputedStyle(probe).fontSize
      }
      const radius = (name: string) => getComputedStyle(root).getPropertyValue(name).trim()
      const result = names.map((paper) => {
        root.dataset.paper = paper
        return {
          paper, gutter: probe.offsetWidth - probe.clientWidth,
          thumb: getComputedStyle(probe, '::-webkit-scrollbar-thumb').backgroundColor,
          sizes: ['--text-caption', '--text-ui', '--text-lead', '--text-view-title'].map(size),
          radii: ['--r-sm', '--r-md', '--r-lg'].map(radius),
        }
      })
      probe.remove()
      if (original) root.dataset.paper = original
      return result
    }, papers)
    for (const entry of seen) {
      expect(entry, entry.paper).toMatchObject({ gutter: 10, sizes: ['12px', '14px', '16px', '28px'], radii: ['6px', '10px', '14px'] })
      expect(entry.thumb, entry.paper).not.toBe('rgba(0, 0, 0, 0)')
    }
    expect(new Set(seen.map(({ thumb }) => thumb)).size).toBeGreaterThan(1)
  })
})

test('R31 the bundled serif is the default title font, and the sans choice still turns it off', async () => {
  await withR30Window({}, async (fixture) => {
    const title = 'h1.font-editorial'
    await openR30FixtureArticle(fixture)
    expect(await fontOf(fixture.page, title)).toContain('Noto Serif SC Variable')
    const body = await fontOf(fixture.page, 'body')
    const fonts = await fixture.page.evaluate(async () => {
      await document.fonts.load("600 28px 'Noto Serif SC Variable'", '城市轨道')
      return {
        loaded: [...document.fonts].filter((font) => font.family.includes('Noto Serif SC') && font.status === 'loaded').length,
        remote: performance.getEntriesByType('resource').filter(({ name }) => /noto-serif/.test(name) && /^https?:/.test(name)).length,
      }
    })
    expect(fonts.loaded).toBeGreaterThan(0)
    expect(fonts.remote).toBe(0)
    await shot(fixture, 'title-default')

    const settings = readSettings(fixture)
    settings.appearance = { ...settings.appearance, serifFont: 'same-as-sans' }
    await fixture.app.close()
    writeFileSync(settingsPath(fixture), JSON.stringify(settings))
    await restartR30(fixture)
    await openR30FixtureArticle(fixture)
    expect(await fontOf(fixture.page, title)).not.toContain('Noto Serif SC Variable')
    expect(await fontOf(fixture.page, 'body')).toBe(body)
    await shot(fixture, 'title-sans')
  })
})

test('R31 W2 deleting a topic asks in the page, defaults to cancel and names the topic', async () => {
  await withR30Window({}, async (fixture) => {
    const settings = readSettings(fixture)
    settings.navigation = { ...settings.navigation, customTopics: [{ id: 'r31-orbit', label: '轨道专题', keywords: ['轨道'], scope: 'all' }] }
    await fixture.app.close()
    writeFileSync(settingsPath(fixture), JSON.stringify(settings))
    await restartR30(fixture)
    const { page } = fixture
    let native = 0
    page.on('dialog', (dialog) => { native++; void dialog.dismiss() })
    const chip = page.getByRole('button', { name: /轨道专题/ }).first()
    const ask = async () => {
      await chip.click({ button: 'right' })
      await page.getByRole('menuitem', { name: '删除专题' }).or(page.getByRole('button', { name: '删除专题', exact: true })).first().click()
      const dialog = page.getByRole('alertdialog')
      await expect(dialog).toContainText('轨道专题')
      await expect(dialog.getByRole('button', { name: '取消' })).toBeFocused()
      return dialog
    }
    const dialog = await ask()
    await shot(fixture, 'confirm-delete-topic')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(chip).toBeVisible()
    await (await ask()).getByRole('button', { name: '删除专题', exact: true }).click()
    await expect(chip).toHaveCount(0)
    await expect.poll(() => readSettings(fixture).navigation.customTopics.length).toBe(0)
    expect(native).toBe(0)
  })
})
