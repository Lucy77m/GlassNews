import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  getExportLightOptics,
  getLightGlassCardOptics,
  getPaperPalette,
  PAPER_THEMES,
} from '../src/styles/palette'
import { DEFAULT_SETTINGS, sanitizeSettings } from '../src/settings/defaults'
import { resolveWindowThemeColors } from '../electron/settings-service'
import { applySettingsToDocument, resolveEffectivePaperTheme, type DocumentLike } from '../src/settings/apply'

const ROOT_DIR = resolve(__dirname, '..')
const CSS = readFileSync(join(ROOT_DIR, 'src', 'styles', 'globals.css'), 'utf8')

function hexToLinearRgb(hex: string): [number, number, number] {
  const normalized = hex.replace('#', '')
  const r = parseInt(normalized.slice(0, 2), 16) / 255
  const g = parseInt(normalized.slice(2, 4), 16) / 255
  const b = parseInt(normalized.slice(4, 6), 16) / 255
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return [toLinear(r), toLinear(g), toLinear(b)]
}

function luminance(hex: string): number {
  const [r, g, b] = hexToLinearRgb(hex)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = luminance(fgHex)
  const l2 = luminance(bgHex)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

function createDoc() {
  const classes = new Set<string>()
  const styles = new Map<string, string>()
  const doc: DocumentLike = {
    documentElement: {
      dataset: {},
      lang: '',
      classList: {
        toggle: (name: string, force?: boolean) => {
          const next = force === undefined ? !classes.has(name) : force
          if (next) classes.add(name)
          else classes.delete(name)
        },
        contains: (name: string) => classes.has(name),
      },
      style: {
        getPropertyValue: (name: string) => styles.get(name) ?? '',
        setProperty: (name: string, value: string) => styles.set(name, value),
      },
    },
  }
  return { doc, classes, styles }
}

describe('R15 暖炭黑墨（charcoal-ink）第 5 套纸面', () => {
  it('defines charcoal-ink as the only dark paper with WCAG AA contrast and no pure black', () => {
    expect(PAPER_THEMES).toHaveLength(5)
    const darkThemes = PAPER_THEMES.filter((theme) => theme.isDark)
    expect(darkThemes.map((theme) => theme.id)).toEqual(['charcoal-ink'])
    const spec = PAPER_THEMES.find((theme) => theme.id === 'charcoal-ink')!
    const p = spec.palette
    expect(p.canvas).toBe('#131312')
    expect(p.paper).toBe('#171614')
    expect(p.sheet).toBe('#1E1D1A')
    expect(p.ink).toBe('#ECE8E0')
    expect(p.accent).toBe('#C99E61')
    expect(luminance(p.canvas)).toBeLessThan(0.05)
    expect(luminance(p.sheet)).toBeLessThan(0.06)
    for (const value of Object.values(p)) {
      if (typeof value !== 'string' || !value.startsWith('#')) continue
      expect(value.toLowerCase()).not.toBe('#000')
      expect(value.toLowerCase()).not.toBe('#000000')
    }
    for (const bg of [p.sheet, p.surface]) {
      expect(contrastRatio(p.ink, bg)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.inkMuted, bg)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.accent, bg)).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrastRatio(p.inkSubtle, p.canvas)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(p.inkSubtle, p.sheet)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(p.accent, p.accentSoft)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(p.vermilion, p.vermilionSoft)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(p.pine, p.pineSoft)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(p.amber, p.amberSoft)).toBeGreaterThanOrEqual(4.5)
    expect(getPaperPalette('charcoal-ink')).toBe(p)
  })

  it('ships a dark CSS variable block plus inset highlight tokens replacing hardcoded white shadows', () => {
    expect(CSS).toMatch(/html\[data-paper='charcoal-ink'\]\s*\{/)
    const block = CSS.match(/html\[data-paper='charcoal-ink'\]\s*\{([\s\S]*?)\}/)?.[1] ?? ''
    expect(block).toContain('color-scheme: dark')
    expect(block).toContain('--canvas: #131312')
    expect(block).toContain('--sheet: #1e1d1a')
    expect(block).toContain('--ink: #ece8e0')
    expect(block).toContain('--accent: #c99e61')
    expect(block).toContain('--inset-highlight:')
    expect(block).toContain('--inset-shadow:')
    // 禁止残留硬编码浅色 inset 阴影（否则暖炭纸面会发白边）；统一走 token
    expect(CSS).not.toContain('box-shadow: inset 0 1px 0 rgba(255, 255, 255')
    expect(CSS).not.toContain('box-shadow: inset 0 1px 0 rgb(255 255 255')
    expect(CSS).toContain('var(--inset-highlight)')
    expect(CSS).toContain('var(--inset-shadow)')
    expect(CSS).toContain('--inset-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.72)')
  })

  it('returns smoked mineral glass optics for dark paper while keeping legacy names and light optics', () => {
    const darkPalette = getPaperPalette('charcoal-ink')
    const card = getLightGlassCardOptics('charcoal-ink')
    expect(card.tintColor).toBe(darkPalette.surface)
    expect(card.borderColor).toBe('#ECE8E0')
    expect(card.borderAlpha).toBe(0.13)
    expect(card.outlineAlpha).toBe(0.05)
    const exportOptics = getExportLightOptics('charcoal-ink')
    expect(exportOptics).toMatchObject({
      tintColor: darkPalette.surface,
      borderColor: '#ECE8E0',
      borderAlpha: 0.13,
      outlineAlpha: 0.05,
    })
    const lightCard = getLightGlassCardOptics('studio-white')
    expect(lightCard.borderAlpha).toBe(0.1)
    const lightExport = getExportLightOptics()
    expect(lightExport.borderAlpha).toBe(0.1)
  })

  it('resolves Electron window colors with followSystemDark and preferredLightTheme', () => {
    expect(resolveWindowThemeColors({ appearance: { paperTheme: 'charcoal-ink' } }, false)).toEqual({
      canvas: '#131312', ink: '#ECE8E0',
    })
    expect(resolveWindowThemeColors({ appearance: { followSystemDark: true, preferredLightTheme: 'stone-pine' } }, true)).toEqual({
      canvas: '#131312', ink: '#ECE8E0',
    })
    expect(resolveWindowThemeColors({ appearance: { followSystemDark: true, preferredLightTheme: 'stone-pine', paperTheme: 'studio-white' } }, false)).toEqual({
      canvas: '#EDEFEC', ink: '#141916',
    })
    // 未开启跟随时系统暗色不改变亮色窗口底色
    expect(resolveWindowThemeColors({ appearance: { paperTheme: 'studio-white' } }, true)).toEqual({
      canvas: '#F3F4F6', ink: '#111214',
    })
    // 跟随系统但未设置 preferredLightTheme 时回退 studio-white
    expect(resolveWindowThemeColors({ appearance: { followSystemDark: true, paperTheme: 'charcoal-ink' } }, false)).toEqual({
      canvas: '#F3F4F6', ink: '#111214',
    })
    expect(resolveWindowThemeColors(null)).toEqual({ canvas: '#F3F4F6', ink: '#111214' })
  })

  it('sanitizes appearace defaults safely for old settings and backups', () => {
    expect(DEFAULT_SETTINGS.appearance.paperTheme).toBe('studio-white')
    expect(DEFAULT_SETTINGS.appearance.followSystemDark).toBe(false)
    expect(DEFAULT_SETTINGS.appearance.preferredLightTheme).toBe('studio-white')
    expect(sanitizeSettings({}).appearance.followSystemDark).toBe(false)
    const settings = sanitizeSettings({
      appearance: { paperTheme: 'charcoal-ink', followSystemDark: true, preferredLightTheme: 'charcoal-ink' },
    })
    expect(settings.appearance.paperTheme).toBe('charcoal-ink')
    expect(settings.appearance.followSystemDark).toBe(true)
    expect(settings.appearance.preferredLightTheme).toBe('studio-white')
    expect(sanitizeSettings({ appearance: { preferredLightTheme: 'stone-pine' } }).appearance.preferredLightTheme).toBe('stone-pine')
  })

  it('hot-switches document data-paper, glass surface and html.dark class', () => {
    const base = sanitizeSettings({})
    expect(resolveEffectivePaperTheme({ appearance: { ...base.appearance, paperTheme: 'charcoal-ink' } }, false)).toBe('charcoal-ink')
    expect(resolveEffectivePaperTheme({
      appearance: { ...base.appearance, followSystemDark: true, preferredLightTheme: 'newsprint-burgundy' },
    }, true)).toBe('charcoal-ink')
    expect(resolveEffectivePaperTheme({
      appearance: { ...base.appearance, followSystemDark: true, preferredLightTheme: 'newsprint-burgundy' },
    }, false)).toBe('newsprint-burgundy')

    const { doc, classes, styles } = createDoc()
    applySettingsToDocument({ ...base, appearance: { ...base.appearance, paperTheme: 'charcoal-ink' } }, doc, { prefersDark: false })
    expect(doc.documentElement.dataset.paper).toBe('charcoal-ink')
    expect(classes.has('dark')).toBe(true)
    expect(styles.get('--glass-surface')?.toLowerCase()).toBe('#1e1d1a')

    applySettingsToDocument({ ...base, appearance: { ...base.appearance, paperTheme: 'studio-white' } }, doc, { prefersDark: true })
    expect(doc.documentElement.dataset.paper).toBe('studio-white')
    expect(classes.has('dark')).toBe(false)

    // followSystemDark 热切：亮色系统回到 preferredLightTheme，暗色系统切到 charcoal-ink
    const follow = { ...base, appearance: { ...base.appearance, followSystemDark: true, preferredLightTheme: 'ivory-carbon' as const } }
    applySettingsToDocument(follow, doc, { prefersDark: false })
    expect(doc.documentElement.dataset.paper).toBe('ivory-carbon')
    expect(classes.has('dark')).toBe(false)
    applySettingsToDocument(follow, doc, { prefersDark: true })
    expect(doc.documentElement.dataset.paper).toBe('charcoal-ink')
    expect(classes.has('dark')).toBe(true)
  })
})
