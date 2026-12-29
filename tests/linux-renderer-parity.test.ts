import { readGlobalStyles } from './global-styles'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseHTML } from 'linkedom'
import { describe, expect, it } from 'vitest'
import { TopUtilityBar } from '@/components/shell/TopUtilityBar'

const css = readGlobalStyles()

describe('Linux renderer parity', () => {
  it('uses CSS optics only on the existing Linux tinted capsules without live glass', () => {
    const noop = () => {}
    const header = renderToStaticMarkup(createElement(TopUtilityBar, {
      view: 'realtime', cluster: null, domainFilter: 'all', onResetDomain: noop,
      settingsOpen: false, rightRailCollapsed: false, onToggleRightRail: noop,
      onOpenContrast: noop, onOpenCapture: noop, onOpenExport: noop, onSyncAll: noop,
    }))
    const { document } = parseHTML(`<html data-desktop-os="linux"><body>${header}<div data-glass-host></div></body></html>`)
    const style = css.match(/(:where\(html\[data-desktop-os='linux'\]\) \.gn-tinted-capsule\[data-glass-material='tinted'\]:not\(\[data-glass-ready\]\))\s*\{([^}]+)\}/)
    expect(style?.[2]).toContain('background-image: linear-gradient')
    expect(style?.[2]).toContain('box-shadow:')
    expect(style?.[2]).not.toMatch(/\b(?:border|padding|margin|width|height):/)
    const selector = style![1]
    const hosts = Array.from(document.querySelectorAll('[data-glass-host]'))
    expect(hosts.length).toBe(2) // one grouped toolbar and the unrelated fixture host
    expect(document.querySelectorAll(selector)).toHaveLength(1)
    expect(hosts[0].querySelectorAll('button').length).toBeGreaterThanOrEqual(2)
    hosts[0].setAttribute('data-glass-ready', '')
    expect(document.querySelectorAll(selector)).toHaveLength(0)
    hosts[0].removeAttribute('data-glass-ready')
    expect(document.querySelectorAll(selector)).toHaveLength(1)
    document.documentElement.setAttribute('data-desktop-os', 'win32')
    expect(document.querySelectorAll(selector)).toHaveLength(0)
  })

  it('selects distro-installed Chinese family names without a web dependency or changing Windows settings', () => {
    const defaults = css.match(/html\[data-desktop-os='linux'\]\s*\{([^}]+)\}/)?.[1]
    expect(defaults).toContain("--font-sans: 'Inter'")
    expect(defaults).toContain("--font-editorial: 'Newsreader'")
    expect(defaults).toContain("'Noto Sans CJK SC'")
    expect(defaults).toContain("'Noto Serif CJK SC'")
    expect(defaults).toContain("'Noto Sans SC Variable'")
    expect(defaults).not.toContain('url(')
    expect(css.match(/:root\s*\{([^}]+)\}/)?.[1]).not.toContain('Noto Sans CJK SC')
    expect(css).toMatch(/html\[data-desktop-os='linux'\]\[data-font-serif='same-as-sans'\]\s*\{\s*--font-editorial: var\(--font-sans\)/)
  })

  it('ships real local font subsets for the core Chinese reading UI', () => {
    const root = new URL('../node_modules/@fontsource-variable/noto-sans-sc/', import.meta.url)
    const fontCss = readFileSync(new URL('index.css', root), 'utf8')
    const ranges = Array.from(fontCss.matchAll(/U\+([0-9a-f]+)(?:-([0-9a-f]+))?/gi), ([, low, high]) =>
      [Number.parseInt(low, 16), Number.parseInt(high || low, 16)],
    )
    expect(fontCss).toContain("font-family: 'Noto Sans SC Variable'")
    for (const character of new Set('实时热点，平台与频道、开源、关注与收藏。研判台，纯净阅读，原貌网页，刷新热点。本地快照。')) {
      const point = character.codePointAt(0)!
      expect(ranges.some(([low, high]) => low <= point && point <= high), character).toBe(true)
    }
    const sources = Array.from(fontCss.matchAll(/src: url\(([^)]+)\)/g), ([, path]) => path)
    expect(sources).toHaveLength(101)
    for (const path of sources) {
      expect(path).toMatch(/^\.\/files\/noto-sans-sc-[a-z0-9-]+-wght-normal\.woff2$/)
      expect(readFileSync(new URL(path, root)).subarray(0, 4).toString()).toBe('wOF2')
    }
    expect(readFileSync(new URL('LICENSE', root), 'utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1')
  })
})
