import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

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
    const mainSource = readFileSync(join(ROOT_DIR, 'electron', 'main.ts'), 'utf8')

    expect(mainSource).not.toContain('../preload/index.mjs')
    const cjsMatches = mainSource.match(/\.\.\/preload\/index\.cjs/g) ?? []
    expect(cjsMatches.length).toBeGreaterThanOrEqual(2)
    expect(mainSource).toContain('contextIsolation: true')
    expect(mainSource).toContain('nodeIntegration: false')
    expect(mainSource).toContain('sandbox: true')
  })

  it('emits CommonJS preload bundle without top-level ESM import when built', () => {
    const builtPreloadPath = join(ROOT_DIR, 'out', 'preload', 'index.cjs')
    if (!existsSync(builtPreloadPath)) return

    const built = readFileSync(builtPreloadPath, 'utf8')
    expect(built).toContain('require("electron")')
    expect(built).not.toMatch(/^\s*import\s+[\s\S]*?\s+from\s+['"]electron['"]/m)
  })

  it('keeps TopUtilityBar, AppShell, WindowControls, and globals.css aligned on shared geometry tokens with zero glass hosts', () => {
    const css = readFileSync(join(ROOT_DIR, 'src', 'styles', 'globals.css'), 'utf8')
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
