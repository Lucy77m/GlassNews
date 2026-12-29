import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveWindowThemeColors } from '../electron/settings-service'
import { DESK_PAPERS } from '../src/styles/desk-papers'
import { choosePaper, resolveDeskPaper, type DeskPaperId } from '../src/settings/desk-paper'
import { DEFAULT_SETTINGS, sanitizeSettings } from '../src/settings/defaults'
import { toggleWindowsTrayPaper } from '../src/settings/windows-tray-settings'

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

const css = readFileSync('src/styles/desktop/papers.css', 'utf8')
const base = DEFAULT_SETTINGS.appearance
describe('R40 desktop paper', () => {
  for (const id of Object.keys(DESK_PAPERS) as DeskPaperId[]) {
    it(id + ' survives sanitization, matches CSS and native colors and has readable text', () => {
      const p = DESK_PAPERS[id]
      const appearance = sanitizeSettings({ ...DEFAULT_SETTINGS, appearance: { ...base, ...choosePaper(base, id) } }).appearance
      expect(resolveDeskPaper(appearance, false)).toBe(id)
      expect(resolveWindowThemeColors({ appearance })).toEqual({ canvas: p.canvas[1], ink: p.ink, isDark: id === 'aubergine-butter' })
      const block = css.split("html[data-desk-paper='" + id + "'] {")[1].split('}')[0]
      for (const color of Object.values(p).flat()) expect(block).toContain(color)
      const sidebar = css.split("html[data-desk-paper='" + id + "'] .gn-sidebar {")[1]?.split('}')[0]
      for (const bg of [p.sheet, ...p.canvas, ...p.lead, ...p.sidebar]) {
        const inks = sidebar && p.sidebar.some(c => c === bg) ? sidebar.match(/#[0-9A-F]{6}/g)! : [p.ink, p.inkMuted, p.inkSubtle]
        for (const ink of inks) {
          const [lo, hi] = [luminance(bg), luminance(ink)].sort((a, b) => a - b)
          expect((hi + 0.05) / (lo + 0.05), ink + ' on ' + bg).toBeGreaterThanOrEqual(4.5)
        }
      }
    })
  }

  it('keeps both preferences across system and tray toggles and releases stale overrides', () => {
    const light = { ...base, ...choosePaper(base, 'amethyst-dusk') }
    const auto = { ...light, ...choosePaper(light, 'aubergine-butter', true) }
    expect(resolveDeskPaper(auto, true)).toBe('aubergine-butter')
    expect(resolveDeskPaper(auto, false)).toBe('amethyst-dusk')
    const night = toggleWindowsTrayPaper({ ...DEFAULT_SETTINGS, appearance: auto }, 'studio-white')
    expect(night.appearance.deskPaper).toBe('aubergine-butter')
    expect(toggleWindowsTrayPaper(night, 'charcoal-ink').appearance.deskPaper).toBe('amethyst-dusk')
    expect(resolveDeskPaper({ ...light, paperTheme: 'stone-pine' }, false)).toBeUndefined()
    expect(choosePaper(light, 'studio-white').deskPaper).toBeUndefined()
    expect(sanitizeSettings({ appearance: { deskPaper: 'unknown' } }).appearance.deskPaper).toBeUndefined()
  })
})
