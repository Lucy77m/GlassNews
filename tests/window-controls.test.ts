import { readGlobalStyles } from './global-styles'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fixtureSystemUiLocale } from './helpers/system-ui-locale'

const ROOT_DIR = resolve(__dirname, '..')

describe('Electron sandboxed preload & window controls invariants', () => {
  it('configures electron-vite preload build to emit CommonJS .cjs for sandboxed Electron', () => {
    const configSource = readFileSync(join(ROOT_DIR, 'electron.vite.config.ts'), 'utf8')
    const preloadSection = configSource.split('preload:')[1]?.split('renderer:')[0] ?? ''

    expect(preloadSection).toContain('rolldownOptions')
    expect(preloadSection).toMatch(/format:\s*['"]cjs['"]/)
    expect(preloadSection).toMatch(/entryFileNames:\s*['"]\[name\]\.cjs['"]/)
  })

  it('loads ../preload/index.cjs in both mainWindow and captureWindow with sandbox security preserved', () => {
    for (const filename of ['main-window-lifecycle.ts', 'capture-window.ts']) {
      const source = readFileSync(join(ROOT_DIR, 'electron', filename), 'utf8')
      expect(source).not.toContain('../preload/index.mjs')
      expect(source).toContain('../preload/index.cjs')
      expect(source).toContain('contextIsolation: true')
      expect(source).toContain('nodeIntegration: false')
      expect(source).toContain('sandbox: true')
    }
  })

  it('emits CommonJS preload bundle without top-level ESM import when built', () => {
    const builtPreloadPath = join(ROOT_DIR, 'out', 'preload', 'index.cjs')
    if (!existsSync(builtPreloadPath)) return

    const built = readFileSync(builtPreloadPath, 'utf8')
    expect(built).toContain('require("electron")')
    expect(built).not.toMatch(/^\s*import\s+[\s\S]*?\s+from\s+['"]electron['"]/m)
  })

  it('keeps TopUtilityBar, AppShell, WindowControls, and globals.css aligned on shared geometry tokens with zero glass hosts', () => {
    const css = readGlobalStyles()
    const appShell = readFileSync(join(ROOT_DIR, 'src', 'components', 'shell', 'AppShell.tsx'), 'utf8')
    const topBar = readFileSync(join(ROOT_DIR, 'src', 'components', 'shell', 'TopUtilityBar.tsx'), 'utf8')
    const winControls = readFileSync(
      join(ROOT_DIR, 'src', 'components', 'shell', 'WindowControls.tsx'),
      'utf8',
    )

    expect(css).toContain('--gn-shell-max-w: 1680px;')
    expect(css).toContain('--gn-titlebar-h: 44px;')
    expect(css).toContain('--gn-win-controls-w: 120px;')
    expect(css).toContain('--gn-win-controls-gap: 32px;')
    expect(css).toContain('--gn-win-controls-safe: 152px;')

    expect(appShell).toContain('var(--gn-titlebar-h)')
    expect(appShell).toContain('var(--gn-shell-max-w)')

    expect(topBar).toContain('var(--gn-titlebar-h)')
    expect(topBar).toContain('var(--gn-win-controls-safe)')
    expect(topBar).toContain('var(--gn-shell-max-w)')

    expect(winControls).toContain('var(--gn-titlebar-h)')
    expect(winControls).toContain('min-[1960px]:hidden')
    expect(winControls).not.toContain('data-glass-host')
    expect(winControls).not.toContain('GlassButton')
  })
})

describe('compact desktop toolbar', () => {
  it('provides the preview toggle even when settings were opened from the newsstand, with only one multi-action glass host', async () => {
    fixtureSystemUiLocale('zh-CN')
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { parseHTML } = await import('linkedom')
    const { TopUtilityBar } = await import('@/components/shell/TopUtilityBar')
    const noop = () => {}
    const render = (settingsOpen: boolean, rightRailCollapsed: boolean) => {
      const markup = renderToStaticMarkup(createElement(TopUtilityBar, {
        view: 'channels', cluster: null, domainFilter: 'all', onResetDomain: noop,
        hideRailToggle: true, settingsOpen, rightRailCollapsed, onToggleRightRail: noop,
        onOpenContrast: noop, onOpenCapture: noop, onOpenExport: noop, onCloseSettings: noop, onSyncAll: noop,
      }))
      return parseHTML(`<html><body>${markup}</body></html>`).document
    }
    const newsstand = render(false, false)
    expect(newsstand.querySelector('[aria-label="收起设置预览栏"]')).toBeNull()
    const settings = render(true, false)
    expect(settings.querySelector('[aria-label="收起设置预览栏"]')?.getAttribute('aria-expanded')).toBe('true')
    expect(newsstand.querySelectorAll('[data-glass-host]')).toHaveLength(0)
    expect(settings.querySelectorAll('[data-glass-host]')).toHaveLength(1)
    expect(settings.querySelectorAll('[data-glass-host] button').length).toBeGreaterThanOrEqual(2)
    expect(render(true, true).querySelector('[aria-label="展开设置预览栏"]')?.getAttribute('aria-expanded')).toBe('false')
  })
})
