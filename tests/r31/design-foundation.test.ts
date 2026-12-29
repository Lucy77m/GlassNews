import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PAPER_THEMES } from '@/styles/palette'
import { resolveReaderTypography } from '@/lib/reader-typography'

type Report = {
  ok: boolean
  undefinedVariables: Array<{ file: string; line: number; name: string; bundle: string }>
  undefinedClasses: Array<{ file: string; name: string }>
  isolation: string[]
  debts: Record<string, number>
}
const fixtures: string[] = []
function runGate(root?: string): Report & { exit: number | null } {
  const run = spawnSync(process.execPath, [resolve('scripts/check-design-tokens.mjs'), '--json', ...(root ? ['--root', root] : [])], { encoding: 'utf8' })
  return { ...JSON.parse(run.stdout) as Report, exit: run.status }
}
function fixture(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'gn-r31-tokens-'))
  fixtures.push(root)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
  return root
}
afterEach(() => { for (const root of fixtures.splice(0)) rmSync(root, { recursive: true, force: true }) })

const desktopCss = (name: string) => readFileSync(`src/styles/desktop/${name}.css`, 'utf8')
type Rgb = [number, number, number]
const rgb = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as Rgb
const luminance = (color: Rgb) => {
  const [r, g, b] = color.map((part) => {
    const value = part / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: Rgb, b: Rgb) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number]
  return (high + 0.05) / (low + 0.05)
}

describe('R31 W2 design variable gate', () => {
  it('rejects direct icons in wrapped button labels, including conditional icons', () => {
    const report = runGate(fixture({
      'src/buttons.tsx': `import { Star as Mark } from 'lucide-react'
        const buttons = <>
          <EditorialButton><Mark />Save</EditorialButton>
          <EditorialButton variant="ghost">{busy ? <Mark /> : null}Wait</EditorialButton>
          <EditorialButton icon={<Mark />}>Save</EditorialButton>
          <EditorialButton variant="plain"><Mark />Save</EditorialButton>
        </>`,
    }))
    expect(report.debts.directButtonIcons).toBe(2)
    expect(report.exit).toBe(1)
  })

  it('passes on the repository', () => {
    const report = runGate()
    expect(report.undefinedVariables).toEqual([])
    expect(report.undefinedClasses).toEqual([])
    expect(report.isolation).toEqual([])
    expect(report.exit).toBe(0)
  })

  it('R38 reports concrete desktop debts and ignores frozen mobile markup', () => {
    const markup = '<button className="' + 'x'.repeat(81) + '" />'
    const report = runGate(fixture({
      'index.html': '<style>@layer base, utilities;</style>',
      'src/styles/globals.css': "@import 'tailwindcss';",
      'src/styles/desktop/debt.css': '@layer gn-components { .gn-unused { font-size: 13px; } }',
      'src/mobile/View.tsx': 'const mobile = <p className="text-lg" />',
      'src/View.tsx': 'const view = <><GlassButtonGroup><Button /></GlassButtonGroup>' +
        '<Icon className="h-3.5 w-3.5 text-sm rounded-[var(--radius-md)]" />' + markup.repeat(41) + '</>',
    }))
    expect(report.exit).toBe(1)
    expect(report.debts).toMatchObject({
      layerOrder: 2, radiusTokens: 1, tailwindFixedSizes: 1, fixedCssFontSizes: 1, iconSizeClasses: 1,
      unusedClasses: 1, singleItemGlassCapsule: 1, desktopBreakpoints: 2, longNativeButtons: 41,
    })
  })

  it('reports unknown names, even behind a fallback, and ignores comments and ids', () => {
    const report = runGate(fixture({
      'src/styles/global/themes.css': '@layer gn-components { :root { --ink: red; } .gn-known { color: var(--ink); } }',
      'src/View.tsx': [
        '/* var(--in-comment) */',
        'export const a = <p id="gn-an-id" className="gn-known text-[var(--ink)]" />',
        'export const b = <p className="gn-ghost bg-[var(--missing)] text-[var(--also-missing,red)]" />',
        "export const c = <p style={{ '--local': 1 }} className=\"w-[var(--local)]\" />",
      ].join('\n'),
    }))
    expect(report.undefinedVariables.map(({ line, name }) => `${line} ${name}`)).toEqual(['3 --missing', '3 --also-missing'])
    expect(report.undefinedClasses.map(({ name }) => name)).toEqual(['gn-ghost'])
    expect(report.exit).toBe(1)
  })

  it('does not let a desktop-only variable satisfy code the mobile entry loads', () => {
    const report = runGate(fixture({
      'src/main.tsx': "import './styles/desktop/tokens.css'\nimport { Shared } from './Shared'\nexport default Shared",
      'src/mobile/main.tsx': "import { Shared } from '../Shared'\nexport default Shared",
      'src/Shared.tsx': 'export const Shared = () => <p className="p-[var(--desktop-only)]" />',
      'src/styles/desktop/tokens.css': '@layer gn-components { :root { --desktop-only: 1px; } }',
    }))
    expect(report.undefinedVariables).toMatchObject([{ file: 'src/Shared.tsx', name: '--desktop-only', bundle: 'mobile' }])
  })

  it('rejects unlayered desktop rules and a second importer', () => {
    const report = runGate(fixture({
      'src/main.tsx': "import './styles/desktop/a.css'",
      'src/Other.tsx': "import './styles/desktop/a.css'",
      'src/styles/desktop/a.css': '@layer gn-components { .gn-a { @media print { color: red; } } }\nbutton { all: unset; }',
    }))
    expect(report.isolation).toHaveLength(2)
  })

  it('rejects icon sizes off the 14/16/20 scale and font sizes written in pixels', () => {
    const files = {
      'src/main.tsx': `import './ui/Bad'`,
      'src/mobile/main.tsx': `import '../styles/globals.css'`,
      'src/styles/globals.css': ':root { --ink: #111 }',
      'src/ui/Good.tsx': `export const Good = () => <><Icon size={14} /><Icon size={16} /><Icon size={20} /><p className="text-[var(--ink)]" /></>`,
    }
    expect(runGate(fixture(files))).toMatchObject({ exit: 0, debts: { iconSizes: 0, fixedFontSizes: 0 } })
    const report = runGate(fixture({ ...files, 'src/ui/Bad.tsx': `export const Bad = () => <><Icon size={13} /><Icon size={18} /><p className="text-[15px]" /></>` }))
    expect(report).toMatchObject({ exit: 1, ok: false, debts: { iconSizes: 2, fixedFontSizes: 1 } })
  })
})

describe('R31 W2 desktop foundation', () => {
  it('leaves the shared theme and palette byte-for-byte as they were at the R31 baseline', () => {
    const sha = (path: string) => createHash('sha256').update(readFileSync(path, 'utf8').replaceAll('\r\n', '\n')).digest('hex')
    expect(sha('src/styles/global/themes.css')).toBe('697ed6c61e319de17dee6bc1690996caf5d98b28c8a10913ffc019e7391da37f')
    expect(sha('src/styles/palette.ts')).toBe('87ff6a3ec7006160a91d0c79615aa5eb24373631ee6f18af814f81d71c2c8ca5')
  })

  it('offers only the agreed interface sizes and corner radii', () => {
    const css = desktopCss('tokens')
    const sizes = [...css.matchAll(/(--text-[\w-]+): max\(12px, calc\((\d+)px \* var\(--font-scale\)\)\)/g)]
    expect(sizes).toHaveLength(6)
    expect(Object.fromEntries(sizes.map(([, name, size]) => [name, Number(size)]))).toEqual({
      '--text-caption': 12, '--text-ui': 14, '--text-wire-title': 15,
      '--text-lead': 16, '--text-view-title': 28, '--text-headline': 28,
    })
    expect(css).not.toContain('--text-body:')
    const radii = [...css.matchAll(/--r-\w+: (\d+)px/g)].map((match) => Number(match[1]))
    expect([...new Set(radii)]).toEqual([6, 10, 14])
    for (const name of readdirSync('src/styles/desktop')) {
      expect(readFileSync(join('src/styles/desktop', name), 'utf8'), name).not.toMatch(/font-size:\s*[\d.]+(?:px|rem)/)
    }
  })

  it('keeps field edges and scrollbars at 3:1 on every paper', () => {
    const mixes = [...desktopCss('tokens').matchAll(/color-mix\(in srgb, var\(--ink-subtle\) (\d+)%, transparent\)/g)].map((match) => Number(match[1]) / 100)
    expect(mixes).toHaveLength(2)
    for (const alpha of mixes) for (const { id, palette } of PAPER_THEMES) {
      for (const name of ['canvas', 'paper', 'sheet', 'surface', 'surfaceTint', 'surfaceSubtle'] as const) {
        const back = rgb(palette[name])
        const edge = rgb(palette.inkSubtle).map((part, index) => part * alpha + back[index]! * (1 - alpha)) as Rgb
        expect(contrast(edge, back), `${id} ${name}`).toBeGreaterThanOrEqual(3)
      }
    }
  })

  it('hands the scrollbar back to the system in high contrast mode', () => {
    const css = desktopCss('scrollbar')
    expect(css.indexOf('(forced-colors: none)')).toBeGreaterThan(-1)
    expect(css.indexOf('(forced-colors: none)')).toBeLessThan(css.indexOf('::-webkit-scrollbar'))
    expect(css).toMatch(/::-webkit-scrollbar-button\s*\{\s*display: none/)
  })
})

describe('R31 W6 night paper contrast and glass', () => {
  const hex = (color: Rgb) => '#' + color.map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')
  const nightSubtle = () => {
    const night = PAPER_THEMES.find(({ id }) => id === 'charcoal-ink')!.palette
    const value = desktopCss('tokens').match(/html\[data-paper='charcoal-ink'\]\s*\{([^}]*)\}/)?.[1]
      ?.match(/--ink-subtle:\s*([^;]+);/)?.[1].trim()
    if (!value) return null
    const mix = value.match(/^color-mix\(in srgb, var\(--ink-muted\) (\d+)%, var\(--surface-subtle\)\)$/)
    if (!mix) return value
    const weight = Number(mix[1]) / 100
    const muted = rgb(night.inkMuted)
    const back = rgb(night.surfaceSubtle)
    return hex(back.map((part, index) => part * (1 - weight) + muted[index]! * weight) as Rgb)
  }

  it('keeps small text at 4.5:1 on every paper surface, including the desktop night override', () => {
    const override = nightSubtle()
    expect(override, 'desktop charcoal-ink --ink-subtle override').toBeDefined()
    for (const { id, palette } of PAPER_THEMES) {
      const subtle = id === 'charcoal-ink' ? override! : palette.inkSubtle
      for (const name of ['canvas', 'paper', 'sheet', 'surface', 'surfaceTint', 'surfaceSubtle'] as const) {
        const back = palette[name]
        if (!/^#[0-9a-fA-F]{6}$/.test(back)) continue
        expect(contrast(rgb(subtle), rgb(back)), `${id} ${name}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('uses the desktop night override to keep input edges and scrollbars at 3:1', () => {
    const override = nightSubtle()
    expect(override).toBeDefined()
    const mixes = [...desktopCss('tokens').matchAll(/color-mix\(in srgb, var\(--ink-subtle\) (\d+)%, transparent\)/g)].map((match) => Number(match[1]) / 100)
    expect(mixes).toHaveLength(2)
    const night = PAPER_THEMES.find(({ id }) => id === 'charcoal-ink')!
    for (const alpha of mixes) for (const name of ['canvas', 'paper', 'sheet', 'surface', 'surfaceTint', 'surfaceSubtle'] as const) {
      const back = rgb(night.palette[name])
      const edge = rgb(override!).map((part, index) => part * alpha + back[index]! * (1 - alpha)) as Rgb
      expect(contrast(edge, back), `charcoal-ink ${name}`).toBeGreaterThanOrEqual(3)
    }
  })

  it('tones the tinted night capsules with the night surface and muted ink in desktop styles only', () => {
    expect(desktopCss('controls')).toMatch(/html\[data-paper='charcoal-ink'\]\s+\.gn-tinted-capsule\[data-glass-material='tinted'\]\s*\{[^}]*background-color:\s*var\(--surface-glass-pill\)\s*!important;[^}]*color:\s*var\(--ink-muted\)\s*!important;/s)
    expect(readFileSync('src/styles/global/themes.css', 'utf8')).not.toContain('gn-tinted-capsule')
  })
})

describe('R31 W2 bundled serif titles', () => {
  it('applies to large titles only and yields to the title font, language and reader settings', () => {
    expect(desktopCss('typography')).toMatch(/\.font-editorial:is\(\.gn-headline, \.gn-view-title, \.gn-section-title\)\s*\{\s*font-family: var\(--font-display, var\(--font-editorial\)\)/)
    const reset = desktopCss('tokens').match(/((?:\s*html\[[^\]]+\],?)+)\s*\{\s*--font-display: initial/)?.[1]
    for (const selector of ["data-font-serif='same-as-sans'", "data-font-serif='system-serif'", "lang='ja-JP'", "lang='ko-KR'"]) {
      expect(reset).toContain(selector)
    }
    expect(resolveReaderTypography({ reading: { readerFontFamily: 'mono' } }).style['--font-display']).toContain('monospace')
    expect(resolveReaderTypography().style['--font-display']).toBeUndefined()
  })

  it('ships local subsets under the OFL, inside the size limit and outside the mobile bundle', () => {
    const root = 'node_modules/@fontsource-variable/noto-serif-sc'
    const files = readdirSync(join(root, 'files')).filter((name) => name.endsWith('.woff2'))
    expect(files.length).toBeGreaterThan(90)
    expect(files.reduce((total, name) => total + readFileSync(join(root, 'files', name)).length, 0)).toBeLessThan(7 * 1024 * 1024)
    expect(readFileSync(join(root, 'index.css'), 'utf8')).not.toMatch(/https?:/)
    expect(readFileSync(join(root, 'LICENSE'), 'utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1')
    const builder = readFileSync('electron-builder.yml', 'utf8').replaceAll('\r\n', '\n')
    expect(builder).toContain(`- from: ${root}/LICENSE\n    to: licenses/NotoSerifSC-OFL.txt`)
    expect(readFileSync('THIRD_PARTY_NOTICES.md', 'utf8')).toContain('licenses/NotoSerifSC-OFL.txt')
    expect(JSON.parse(readFileSync('package.json', 'utf8')).devDependencies['@fontsource-variable/noto-serif-sc']).toBe('5.3.2')
  })
})
