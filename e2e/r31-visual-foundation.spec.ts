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

function rgbOf(value: string): [number, number, number] {
  const hex = value.trim().match(/^#([0-9a-f]{6})$/i)
  if (hex) return [0, 2, 4].map((at) => Number.parseInt(hex[1].slice(at, at + 2), 16)) as [number, number, number]
  const srgb = value.trim().match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/)
  if (srgb) return srgb.slice(1, 4).map((part) => Number(part) * 255) as [number, number, number]
  const parts = (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
  if (parts.length !== 3) throw new Error('Unsupported colour: ' + value)
  return parts as [number, number, number]
}
function contrastRatio(a: string, b: string) {
  const luminance = (color: [number, number, number]) => {
    const [r, g, blue] = color.map((part) => {
      const value = part / 255
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * blue
  }
  const [low, high] = [luminance(rgbOf(a)), luminance(rgbOf(b))].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

test('R31 W6 the night paper lifts small text and tones down the top-bar glass', async ({}, info) => {
  await withR30Window({}, async (fixture) => {
    const settings = readSettings(fixture)
    settings.appearance = { ...settings.appearance, paperTheme: 'charcoal-ink' }
    await fixture.app.close()
    writeFileSync(settingsPath(fixture), JSON.stringify(settings))
    await restartR30(fixture)
    const { page } = fixture
    await expect(page.locator('html')).toHaveAttribute('data-paper', 'charcoal-ink')
    await expect(page.locator('[data-pulse-key-row]').first()).toBeVisible()
    const measured = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement)
      const probe = document.createElement('div')
      document.body.append(probe)
      const resolved = (name: string) => {
        probe.style.color = `var(${name})`
        return getComputedStyle(probe).color
      }
      const subtle = resolved('--ink-subtle')
      const ink = resolved('--ink')
      const surfaceSubtle = resolved('--surface-subtle')
      const focusRing = resolved('--focus-ring')
      const rawSubtle = root.getPropertyValue('--ink-subtle').trim()
      const scrollThumb = root.getPropertyValue('--gn-scroll-thumb').trim()
      probe.remove()
      const glass = document.querySelector('header .gn-tinted-capsule[data-glass-material="tinted"]') as HTMLElement | null
      const item = glass?.querySelector('button') ?? null
      let glassBg: string | null = null
      if (glass) {
        // The glass layer reads its own fill while its `data-glass-ready` attribute is briefly lifted.
        const ready = glass.hasAttribute('data-glass-ready')
        if (ready) glass.removeAttribute('data-glass-ready')
        glassBg = getComputedStyle(glass).backgroundColor
        if (ready) glass.setAttribute('data-glass-ready', '')
      }
      const style = glass ? getComputedStyle(glass) : null
      return {
        subtle,
        ink,
        rawSubtle,
        scrollThumb,
        surfaceSubtle,
        focusRing,
        inputBorder: root.getPropertyValue('--input-border').trim(),
        glassBg,
        glassColor: style?.color ?? null,
        itemColor: item ? getComputedStyle(item).color : null,
        glassHosts: document.querySelectorAll('[data-glass-host]').length,
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    expect(contrastRatio(measured.subtle, measured.surfaceSubtle)).toBeGreaterThanOrEqual(4.5)
    expect(measured.rawSubtle).not.toBe('')
    expect(measured.scrollThumb).not.toBe('')
    expect(measured.subtle).not.toBe(measured.ink)
    expect(contrastRatio(measured.focusRing, measured.surfaceSubtle)).toBeGreaterThanOrEqual(3)
    expect(measured.glassBg).toBe('rgba(38, 37, 34, 0.86)')
    expect(measured.glassColor).toBe('rgb(184, 178, 167)')
    expect(measured.itemColor).toBe(measured.glassColor)
    expect(measured.glassHosts).toBeLessThanOrEqual(8)
    expect(measured.overflowX).toBe(0)
    await info.attach('r31-w6-night-contrast-glass', { body: JSON.stringify(measured), contentType: 'application/json' })
    await shot(fixture, 'night-contrast-glass')
  })
})
