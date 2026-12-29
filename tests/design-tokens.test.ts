import { readGlobalStyles } from './global-styles'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseModelListDraft } from '@/lib/byok-helpers'
import { PALETTE, PAPER_THEMES } from '@/styles/palette'

const ROOT_DIR = resolve(__dirname, '..')
const SRC_DIR = join(ROOT_DIR, 'src')
const LIQUID_GLASS_DIR = join(SRC_DIR, 'components', 'liquid-glass')
const PALETTE_FILE = join(SRC_DIR, 'styles', 'palette.ts')
const GLOBALS_CSS = join(SRC_DIR, 'styles', 'globals.css')
const ELECTRON_SETTINGS_SERVICE = join(ROOT_DIR, 'electron', 'settings-service.ts')

function collectSourceFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (full === LIQUID_GLASS_DIR) continue
    const stat = statSync(full)
    if (stat.isDirectory()) {
      results.push(...collectSourceFiles(full))
    } else if (/\.(ts|tsx|css)$/.test(entry)) {
      results.push(full)
    }
  }
  return results
}

function parseCssVarBlock(css: string, selectorRegex: RegExp): Record<string, string> {
  const match = css.match(selectorRegex)
  if (!match) return {}
  const tokens: Record<string, string> = {}
  for (const line of match[1].split(/\r?\n/)) {
    const m = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/i)
    if (m) tokens[m[1]] = m[2].trim()
  }
  return tokens
}

function stripThemeBlocks(css: string): string {
  return css
    .replace(/:root\s*\{[\s\S]*?\}/, '')
    .replace(/html\[data-paper='[a-z-]+'\]\s*\{[\s\S]*?\}/g, '')
}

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

describe('Design token consolidation & WCAG contrast invariants', () => {
  it('contains zero bare hex color literals outside globals.css theme blocks and palette.ts', () => {
    const files = collectSourceFiles(SRC_DIR)
    const violations: string[] = []

    for (const file of files) {
      if (file === PALETTE_FILE || file === join(SRC_DIR, 'styles', 'desk-papers.ts') || file === join(SRC_DIR, 'styles', 'desktop', 'papers.css')) continue
      let content = readFileSync(file, 'utf8')
      if (file === GLOBALS_CSS || file === join(SRC_DIR, 'styles', 'global', 'themes.css')) {
        content = stripThemeBlocks(content)
      }
      const noComments = content
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1')
      const matches = noComments.match(/#[0-9a-fA-F]{3,8}\b/g)
      if (matches && matches.length > 0) {
        violations.push(`${relative(ROOT_DIR, file)} -> ${matches.join(', ')}`)
      }
    }

    expect(violations).toEqual([])
  })

  it('keeps all 5 Paper & Ink themes synchronized across CSS, palette.ts, and Electron, and passes WCAG AA contrast', () => {
    const css = readGlobalStyles()
    const rootTokens = parseCssVarBlock(css, /:root\s*\{([\s\S]*?)\}/)
    const electronSource = readFileSync(ELECTRON_SETTINGS_SERVICE, 'utf8')

    expect(PAPER_THEMES).toHaveLength(5)
    expect(PAPER_THEMES.filter((spec) => spec.isDark).map((spec) => spec.id)).toEqual(['charcoal-ink'])

    for (const spec of PAPER_THEMES) {
      const p = spec.palette
      const cssTokens =
        spec.id === 'studio-white'
          ? rootTokens
          : parseCssVarBlock(
              css,
              new RegExp(`html\\[data-paper='${spec.id}'\\]\\s*\\{([\\s\\S]*?)\\}`),
            )

      expect(cssTokens['--canvas']?.toLowerCase()).toBe(p.canvas.toLowerCase())
      expect(cssTokens['--sheet']?.toLowerCase()).toBe(p.sheet.toLowerCase())
      expect(cssTokens['--paper']?.toLowerCase()).toBe(p.paper.toLowerCase())
      expect(cssTokens['--surface']?.toLowerCase()).toBe(p.surface.toLowerCase())
      expect(cssTokens['--glass-surface']?.toLowerCase()).toBe(p.sheet.toLowerCase())
      expect(cssTokens['--ink']?.toLowerCase()).toBe(p.ink.toLowerCase())
      expect(cssTokens['--ink-muted']?.toLowerCase()).toBe(p.inkMuted.toLowerCase())
      expect(cssTokens['--ink-subtle']?.toLowerCase()).toBe(p.inkSubtle.toLowerCase())
      expect(cssTokens['--accent']?.toLowerCase()).toBe(p.accent.toLowerCase())
      expect(cssTokens['--accent-soft']?.toLowerCase()).toBe(p.accentSoft.toLowerCase())
      expect(cssTokens['--focus-ring']?.toLowerCase()).toBe(p.focusRing.toLowerCase())
      expect(cssTokens['--vermilion']?.toLowerCase()).toBe(p.vermilion.toLowerCase())
      expect(cssTokens['--pine']?.toLowerCase()).toBe(p.pine.toLowerCase())
      expect(cssTokens['--amber']?.toLowerCase()).toBe(p.amber.toLowerCase())

      // Ensure Electron startup backgroundColor and titlebar symbolColor match palette.ts
      const electronPattern = new RegExp(
        `'?${spec.id}'?\\s*:\\s*\\{\\s*canvas:\\s*'(${p.canvas})'\\s*,\\s*ink:\\s*'(${p.ink})'\\s*\\}`,
        'i',
      )
      expect(electronSource).toMatch(electronPattern)

      // 亮色纸面维持编辑大报亮度地板；暖炭黑墨为唯一夜间纸面
      if (spec.isDark) {
        expect(luminance(p.canvas)).toBeLessThan(0.05)
        expect(luminance(p.sheet)).toBeLessThan(0.06)
        expect(p.canvas.toLowerCase()).not.toBe('#000000')
      } else {
        expect(luminance(p.canvas)).toBeGreaterThanOrEqual(0.72)
        expect(luminance(p.sheet)).toBeGreaterThanOrEqual(0.88)
      }

      // WCAG AA/AAA contrast guarantees for each Paper & Ink theme
      expect(contrastRatio(p.ink, p.sheet)).toBeGreaterThanOrEqual(12)
      expect(contrastRatio(p.inkMuted, p.canvas)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.inkSubtle, p.canvas)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.inkSubtle, p.sheet)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.accent, p.sheet)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.accent, p.accentSoft)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.surface, p.accent)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.focusRing, p.canvas)).toBeGreaterThanOrEqual(3.0)
      expect(contrastRatio(p.vermilion, p.vermilionSoft)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.pine, p.pineSoft)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.amber, p.amberSoft)).toBeGreaterThanOrEqual(4.5)
    }

    expect(contrastRatio(rootTokens['--amber'], rootTokens['--amber-soft'])).toBeGreaterThanOrEqual(4.5)
    expect(rootTokens['--canvas']?.toLowerCase()).toBe(PALETTE.canvas.toLowerCase())
  })

  it('has zero undefined var(--danger) usages and no authored sub-12px text', () => {
    const files = collectSourceFiles(SRC_DIR)
    const dangerViolations: string[] = []
    const smallFontViolations: string[] = []
    for (const file of files) {
      const content = readFileSync(file, 'utf8')
      if (content.includes('var(--danger)')) dangerViolations.push(relative(ROOT_DIR, file))
      // Authored Tailwind arbitrary font sizes below the 12px floor.
      for (const m of content.matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)) {
        if (Number(m[1]) < 12) smallFontViolations.push(`${relative(ROOT_DIR, file)} -> ${m[0]}`)
      }
    }
    expect(dangerViolations).toEqual([])
    expect(smallFontViolations).toEqual([])

    // Canvas poster fonts must all meet the 12px floor and set an explicit font on the footer.
    const poster = readFileSync(join(SRC_DIR, 'lib', 'export-poster.ts'), 'utf8')
    for (const m of poster.matchAll(/ctx\.font\s*=\s*'[^']*?(\d+(?:\.\d+)?)px/g)) {
      expect(Number(m[1])).toBeGreaterThanOrEqual(12)
    }
    expect(poster).not.toMatch(/10\.5px|11px/)
    expect(poster).toContain("ctx.font = '400 12px")
  })

  it('never writes human-readable text into CSS width', () => {
    const files = collectSourceFiles(SRC_DIR)
    const violations: string[] = []
    for (const file of files) {
      const content = readFileSync(file, 'utf8')
      // formatShare() returns "暂无声量" for null — it must not be used as a width value.
      for (const m of content.matchAll(/width:\s*`?\$\{formatShare\(/g)) {
        violations.push(relative(ROOT_DIR, file))
      }
    }
    expect(violations).toEqual([])
  })

  it('preserves @custom-variant dark and layered Tailwind v4 isolation', () => {
    const css = readGlobalStyles()
    expect(css).toContain('@custom-variant dark')
    expect(css).toContain('@layer base {')
    expect(css).toContain('@layer gn-components {')
    const beforeBase = css.split('@layer base {')[0] ?? ''
    expect(beforeBase).not.toMatch(/^\s*\*\s*\{/m)
    expect(beforeBase).not.toMatch(/^\s*button\s*\{/m)
  })

  it('parses BYOK model list drafts cleanly without dropping valid entries or duplicates', () => {
    expect(parseModelListDraft('qwen3:32b, ')).toEqual(['qwen3:32b'])
    expect(parseModelListDraft('qwen3:32b, deepseek-r1:32b, qwen3:32b,  ')).toEqual([
      'qwen3:32b',
      'deepseek-r1:32b',
    ])
    expect(parseModelListDraft(' , , ')).toEqual([])
  })

  it('keeps liquid-glass-probe capability detection cached and calls loseContext', () => {
    const probeSource = readFileSync(join(SRC_DIR, 'lib', 'liquid-glass-probe.ts'), 'utf8')
    expect(probeSource).toContain('cachedCapabilities')
    expect(probeSource).toContain('WEBGL_lose_context')
  })
})
