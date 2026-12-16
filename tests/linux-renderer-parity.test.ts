import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseHTML } from 'linkedom'
import { describe, expect, it } from 'vitest'
import { TopUtilityBar } from '@/components/shell/TopUtilityBar'

const css = readFileSync(new URL('../src/styles/globals.css', import.meta.url), 'utf8')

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
    expect(hosts.length).toBe(3) // two existing toolbar hosts plus the fixture survivor
    expect(document.querySelectorAll(selector)).toHaveLength(2)
    hosts[0].setAttribute('data-glass-ready', '')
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
    expect(defaults).not.toContain('url(')
    expect(css.match(/:root\s*\{([^}]+)\}/)?.[1]).not.toContain('Noto Sans CJK SC')
    expect(css).toMatch(/html\[data-desktop-os='linux'\]\[data-font-serif='same-as-sans'\]\s*\{\s*--font-editorial: var\(--font-sans\)/)
  })
})
