import { readFileSync } from 'node:fs'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { syncMobileStatusBar } from '@/mobile/native/device-bridge'
import { getPaperTheme, type PaperThemeId } from '@/styles/palette'

const mocks = vi.hoisted(() => ({
  native: vi.fn<() => boolean>(),
  platform: vi.fn<() => string>(),
  paperStatusBar: vi.fn<(options: { color: string }) => Promise<{ applied: boolean }>>(),
  legacyStyle: vi.fn<(options: { style: string }) => Promise<void>>(),
  legacyColor: vi.fn<(options: { color: string }) => Promise<void>>(),
}))

vi.mock('@capacitor/core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@capacitor/core')>(),
  Capacitor: { isNativePlatform: mocks.native, getPlatform: mocks.platform },
}))
vi.mock('@/mobile/native/app-shortcut-bridge', () => ({
  GlassNewsAppShortcuts: { setPaperStatusBar: mocks.paperStatusBar },
}))
vi.mock('@capacitor/status-bar', () => ({
  StatusBar: { setStyle: mocks.legacyStyle, setBackgroundColor: mocks.legacyColor },
  Style: { Dark: 'DARK', Light: 'LIGHT' },
}))

const papers = ['studio-white', 'ivory-carbon', 'newsprint-burgundy', 'stone-pine', 'charcoal-ink'] as const satisfies readonly PaperThemeId[]

function mountDocument() {
  const { document } = parseHTML('<html><head></head><body></body></html>')
  vi.stubGlobal('document', document)
  return document
}

let fixtureDocument: ReturnType<typeof mountDocument>
beforeEach(() => {
  vi.resetAllMocks()
  mocks.native.mockReturnValue(true)
  mocks.platform.mockReturnValue('android')
  mocks.paperStatusBar.mockResolvedValue({ applied: true })
  fixtureDocument = mountDocument()
})
afterEach(() => vi.unstubAllGlobals())

describe('W5 Android status bar paints and chooses contrast from the same paper', () => {
  it.each(papers)('%s passes one opaque canvas color to the owning native setter', async (paper) => {
    const theme = getPaperTheme(paper)
    await syncMobileStatusBar(paper)
    expect(theme.palette.canvas).toMatch(/^#[0-9a-f]{6}$/i)
    expect(mocks.paperStatusBar).toHaveBeenCalledExactlyOnceWith({ color: theme.palette.canvas })
    expect(mocks.legacyStyle).not.toHaveBeenCalled()
    expect(mocks.legacyColor).not.toHaveBeenCalled()
    expect(fixtureDocument.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(theme.palette.canvas)
    expect(fixtureDocument.documentElement.dataset.systemBarTone).toBe(theme.isDark ? 'light-content' : 'dark-content')
  })

  it.each(['older-api', 'method-not-implemented'] as const)('preserves the legacy Android API sequence for %s', async (kind) => {
    if (kind === 'older-api') mocks.paperStatusBar.mockResolvedValue({ applied: false })
    else mocks.paperStatusBar.mockRejectedValue(new Error('UNIMPLEMENTED: synthetic bridge'))
    const paper = getPaperTheme('charcoal-ink')
    await syncMobileStatusBar('charcoal-ink')
    expect(mocks.legacyStyle).toHaveBeenCalledExactlyOnceWith({ style: 'DARK' })
    expect(mocks.legacyColor).toHaveBeenCalledExactlyOnceWith({ color: paper.palette.canvas })
    expect(mocks.legacyStyle.mock.invocationCallOrder[0]).toBeLessThan(mocks.legacyColor.mock.invocationCallOrder[0]!)
  })

  it('does not send a paper status-bar bridge command in iOS or in a browser', async () => {
    mocks.platform.mockReturnValueOnce('ios')
    const canvas = getPaperTheme('stone-pine').palette.canvas
    await syncMobileStatusBar('stone-pine')
    expect(mocks.paperStatusBar).not.toHaveBeenCalled()
    expect(mocks.legacyStyle).toHaveBeenCalledExactlyOnceWith({ style: 'LIGHT' })
    expect(mocks.legacyColor).toHaveBeenCalledExactlyOnceWith({ color: canvas })
    vi.clearAllMocks()
    mocks.native.mockReturnValue(false)
    await syncMobileStatusBar('charcoal-ink')
    expect(mocks.paperStatusBar).not.toHaveBeenCalled()
    expect(mocks.legacyStyle).not.toHaveBeenCalled()
    expect(mocks.legacyColor).not.toHaveBeenCalled()
    expect(fixtureDocument.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(getPaperTheme('charcoal-ink').palette.canvas)
  })

  it('uses a native top-only drawable, not a change to existing content or IME padding', () => {
    const activity = readFileSync(new URL(
      '../../android/app/src/main/java/com/glassnews/app/mobile/MainActivity.java', import.meta.url,
    ), 'utf8')
    expect(activity).toContain('view.setPadding(bars.left, bars.top, bars.right, bottom)')
    expect(activity).toContain('int bottom = Math.max(bars.bottom, imeHeight)')
    expect(activity).toContain("r.style.setProperty('--ime-height'")
    expect(activity).toContain('windowInsets.getInsets(WindowInsetsCompat.Type.statusBars()).top')
    expect(activity).toContain('getOverlay().add(')
    expect(activity).toContain('setAppearanceLightStatusBars(')
  })
})
