import { readModuleSource } from './module-source'
import { readGlobalStyles } from './global-styles'
import { reserveBroadsheetDock } from '../src/components/reader/audio-dock-clearance'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  SCROLL_TOP_HIDE_THRESHOLD,
  SCROLL_TOP_PROGRESS_RADIUS,
  SCROLL_TOP_SHOW_THRESHOLD,
  SCROLL_TOP_UNDO_DISMISS_DELTA,
  SCROLL_TOP_UNDO_WINDOW_MS,
  computeProgressDashOffset,
  computeScrollProgress,
  nextScrollTopVisible,
  resolveScrollBehavior,
} from '../src/lib/scroll-top'
import {
  DEFAULT_EDITORIAL_KEYMAP,
  EDITORIAL_SHORTCUT_ACTION_IDS,
  EDITORIAL_SHORTCUT_DEFINITIONS,
  SHORTCUT_ACTION_DEFINITIONS,
  resolveEditorialKeymap,
  resolveKeymap,
} from '../src/lib/keymap'
import {
  EDITORIAL_DISCUSSIONS_EVENT,
  EDITORIAL_GG_WINDOW_MS,
  advanceEditorialSequence,
  applyEditorialScroll,
  isEditorialKeyEventIgnored,
  isEditorialNavTargetIgnored,
  matchesEditorialKeyBinding,
  normalizeEditorialEventKey,
  resolveEditorialScrollBehavior,
  triggerDiscussions,
} from '../src/lib/use-editorial-navigation-keys'
import { sanitizeKeymap, validateEditorialKey } from '../src/settings/defaults'
import { GLASSNEWS_BILINGUAL_WORLD_ID, buildReaderWebScrollToTopScript } from '../electron/reader-bilingual-runtime'
import { createReaderWebController } from '../electron/reader-webview'
import type { ReaderWebState } from '../src/contracts/backend'

vi.mock('electron', () => ({
  WebContentsView: class {
    setVisible = vi.fn()
    setBounds = vi.fn()
    webContents = Object.assign(new EventEmitter(), {
      isDestroyed: () => false,
      getURL: vi.fn(() => 'https://example.org/article'),
      getTitle: () => 'Article',
      setWindowOpenHandler: vi.fn(),
      setAudioMuted: vi.fn(),
      navigationHistory: { canGoBack: () => false, canGoForward: () => false },
      loadURL: vi.fn().mockResolvedValue(undefined),
      reload: vi.fn(),
      close: vi.fn(),
      executeJavaScriptInIsolatedWorld: vi.fn().mockResolvedValue(true),
    })
  },
}))

const root = path.resolve(__dirname, '..')
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8')
const lineCount = (relative: string) => read(relative).replace(/\r\n/g, '\n').trimEnd().split('\n').length

const scrollContainers = [
  'src/components/common/RailColumn.tsx',
  'src/components/reader/ArticleReaderPane.tsx',
  'src/views/pulse/PulseView.tsx',
  'src/views/pulse/FrontPageOverview.tsx',
  'src/views/pulse/BurstRadarView.tsx',
  'src/views/pulse/DifferenceEvidence.tsx',
  'src/views/pulse/ProgressWorkspace.tsx',
  'src/views/pulse/RumorDeskWorkspace.tsx',
  'src/views/channels/NewsstandOverview.tsx',
  'src/views/github/GitHubView.tsx',
  'src/views/github/GitHubRepoReaderPane.tsx',
  'src/views/watchlist/dossier/DossierWorkspace.tsx',
  'src/views/watchlist/HighlightDetail.tsx',
  'src/views/watchlist/TrackedTopicDetail.tsx',
  'src/views/debate/DebateTranscript.tsx',
  'src/views/swarm/SwarmView.tsx',
  'src/views/ledger/LedgerListPane.tsx',
  'src/components/settings/SettingsOverlay.tsx',
  'src/components/briefing/DailyBriefingModal.tsx',
  'src/components/drawers/CopilotDrawerPanels.tsx',
  'src/components/drawers/ChangeLogDrawer.tsx',
  'src/components/drawers/ContrastDrawer.tsx',
  'src/components/drawers/InterviewDrawer.tsx',
  'src/components/modals/ExportPreviewModal.tsx',
  'src/components/modals/HelpGlossaryModal.tsx',
]

describe('R22 W2 · ScrollToTopButton hysteresis, progress and behavior', () => {
  it('uses the documented thresholds and timing constants', () => {
    expect(SCROLL_TOP_SHOW_THRESHOLD).toBe(360)
    expect(SCROLL_TOP_HIDE_THRESHOLD).toBe(220)
    expect(SCROLL_TOP_UNDO_WINDOW_MS).toBe(6000)
    expect(SCROLL_TOP_UNDO_DISMISS_DELTA).toBe(120)
    expect(SCROLL_TOP_PROGRESS_RADIUS).toBe(12.5)
  })

  it('applies hysteresis so the button does not flicker between 220 and 360', () => {
    expect(nextScrollTopVisible(false, 359)).toBe(false)
    expect(nextScrollTopVisible(false, 360)).toBe(true)
    expect(nextScrollTopVisible(true, 221)).toBe(true)
    expect(nextScrollTopVisible(true, 220)).toBe(false)
    expect(nextScrollTopVisible(true, 359)).toBe(true)
  })

  it('computes clamped reading progress and SVG dash offset', () => {
    expect(computeScrollProgress(0, 2000, 1000)).toBe(0)
    expect(computeScrollProgress(500, 2000, 1000)).toBe(50)
    expect(computeScrollProgress(9999, 2000, 1000)).toBe(100)
    expect(computeScrollProgress(-50, 2000, 1000)).toBe(0)
    expect(computeScrollProgress(100, 500, 500)).toBe(0)
    expect(computeScrollProgress(100, 400, 500)).toBe(0)

    const circumference = 2 * Math.PI * SCROLL_TOP_PROGRESS_RADIUS
    expect(computeProgressDashOffset(0)).toBeCloseTo(circumference, 5)
    expect(computeProgressDashOffset(50)).toBeCloseTo(circumference / 2, 5)
    expect(computeProgressDashOffset(100)).toBeCloseTo(0, 5)
    expect(computeProgressDashOffset(Number.NaN)).toBeCloseTo(circumference, 5)
    expect(computeProgressDashOffset(-10)).toBeCloseTo(circumference, 5)
    expect(computeProgressDashOffset(180)).toBeCloseTo(0, 5)
  })

  it('degrades smooth scrolling to auto when motion is off or reduced motion is requested', () => {
    expect(resolveScrollBehavior(false, false)).toBe('smooth')
    expect(resolveScrollBehavior(true, false)).toBe('auto')
    expect(resolveScrollBehavior(false, true)).toBe('auto')
    expect(resolveScrollBehavior(true, true)).toBe('auto')
  })

  it('stays pure CSS anchored absolutely without glass hosts or fixed positioning', () => {
    const source = read('src/components/common/ScrollToTopButton.tsx')
    expect(source).not.toMatch(/\bfixed\b/)
    expect(source).not.toContain('data-glass-host')
    expect(source).not.toContain('dangerouslySetInnerHTML')
    expect(source).toContain('data-scroll-top-anchor')
    expect(source).toContain('gn-scroll-top')
    expect(source).toContain('gn-scroll-undo')
    expect(source).toContain('--gn-audio-dock-offset')
    expect(read('src/lib/scroll-top.ts')).toContain('prefers-reduced-motion: reduce')
    expect(source).toContain('showProgressRing')
    expect(source).toContain('RotateCcw')
    expect(source).toContain('-rotate-90')
    const resetBranch = source.match(/if \(undoKeyState !== resetKey\) \{[\s\S]*?\}/)
    expect(resetBranch?.[0]).toContain('setUndoMeta(null)')
    const cleanupEffect = source.match(/useEffect\(\(\) => \(\) => \{[\s\S]*?\}, \[resetKey\]\)/)
    expect(cleanupEffect?.[0]).toContain('undoActiveRef.current = false')
  })

  it('reserves actual audio dock clearance on wrapping and resize, then restores the default', () => {
    expect(readGlobalStyles()).toContain('--gn-audio-dock-offset: 0px;')
    expect(read('src/components/reader/BroadsheetAudioBar.tsx')).toContain('reserveBroadsheetDock(dock)')
    const rail = read('src/views/pulse/LiveWireRail.tsx')
    expect(rail).toMatch(/bodyStyle=\{\{ paddingBottom:[^\n]*--gn-audio-dock-offset/)
    expect(rail).toMatch(/footerStyle=\{\{ paddingBottom:[^\n]*--gn-audio-dock-offset/)

    const property = '--gn-audio-dock-offset'
    const style = new Map<string, string>()
    const root = {
      clientHeight: 760,
      style: {
        setProperty: (key: string, value: string) => style.set(key, value),
        removeProperty: (key: string) => style.delete(key),
      },
    }
    const resizeListeners = new Set<() => void>()
    const observe = vi.fn()
    const disconnect = vi.fn()
    let notifyDockResize: () => void = () => { throw new Error('Dock observer not installed') }
    const viewport = {
      ResizeObserver: class {
        constructor(notify: () => void) { notifyDockResize = notify }
        observe = observe
        disconnect = disconnect
      },
      addEventListener: (type: string, listener: () => void) => { if (type === 'resize') resizeListeners.add(listener) },
      removeEventListener: (type: string, listener: () => void) => { if (type === 'resize') resizeListeners.delete(listener) },
    }
    let top = 716.25
    const dock = { ownerDocument: { documentElement: root, defaultView: viewport }, getBoundingClientRect: () => ({ top }) }
    const release = reserveBroadsheetDock(dock as unknown as HTMLElement)

    expect(observe).toHaveBeenCalledExactlyOnceWith(dock)
    expect(style.get(property)).toBe('44px')
    top = 676.25
    notifyDockResize()
    expect(style.get(property)).toBe('84px')
    root.clientHeight = 920
    top = 851.1
    expect(resizeListeners.size).toBe(1)
    resizeListeners.forEach((notify) => notify())
    expect(style.get(property)).toBe('69px')
    release()
    expect(disconnect).toHaveBeenCalledTimes(1)
    expect(resizeListeners.size).toBe(0)
    expect(style.has(property)).toBe(false)
  })

  it('keeps the coverage strip available without duplicating it in LiveWire', () => {
    expect(read('src/views/pulse/LiveWireRail.tsx')).not.toContain('CoverageBlindspotStrip')
    expect(readModuleSource('src/views/pulse/PulseView.tsx')).toContain('CoverageBlindspotStrip')
  })
})

describe('R22 W2 · container coverage and reader-web scroll-to-top plumbing', () => {
  it('mounts ScrollToTopButton across rails, main panes, drawers and modals', () => {
    for (const file of scrollContainers) {
      const source = readModuleSource(file)
      expect(source, file).toContain('ScrollToTopButton')
      expect(source, file).toContain('<ScrollToTopButton')
    }
    const pulse = read('src/views/pulse/PulseView.tsx')
    expect(pulse).toContain('<PulseDetail')
    expect(read('src/views/pulse/PulseDetail.tsx')).toContain('<PulseTopicBody')
    expect(read('src/views/pulse/PulseTopicBody.tsx')).toContain('<PulseTopicSummary')
    expect(read('src/views/pulse/PulseTopicSummary.tsx')).toContain('<ScrollToTopButton scrollRef={detailScrollRef} resetKey={leadCluster.id}')
    const github = read('src/views/github/GitHubView.tsx')
    expect(github).toContain('<GitHubRepositoryRail')
    expect(read('src/views/github/GitHubRepositoryRail.tsx')).toContain("<ScrollToTopButton scrollRef={listScrollRef} resetKey={board + ':' + selection}")
    expect(read('src/components/drawers/CopilotDrawer.tsx')).toContain('<CopilotMessages')
    const progress = read('src/views/pulse/ProgressWorkspace.tsx')
    expect(progress.match(/<ScrollToTopButton/g)?.length).toBe(2)
    const rumor = read('src/views/pulse/RumorDeskWorkspace.tsx')
    expect(rumor.match(/<ScrollToTopButton/g)?.length).toBe(2)
    expect(read('src/components/reader/ArticleReaderPane.tsx')).toContain('showProgressRing')
    expect(read('src/views/github/GitHubRepoReaderPane.tsx')).toContain('showProgressRing')
    expect(read('src/components/common/RailColumn.tsx')).toContain('relative flex min-h-0 flex-1 flex-col')
  })

  it('wires original-page scrollToTop through isolated world, IPC, preload, bridge and toolbar', () => {
    const runtime = read('electron/reader-bilingual-runtime.ts')
    expect(runtime).toContain('buildReaderWebScrollToTopScript')
    const webview = read('electron/reader-webview.ts')
    expect(webview).toContain('scrollToTop(smooth?: boolean): Promise<boolean>')
    expect(webview).toContain('executeJavaScriptInIsolatedWorld(GLASSNEWS_BILINGUAL_WORLD_ID')
    const ipc = read('electron/ipc/reader-ipc.ts')
    expect(ipc).toContain("'reader-web:scroll-to-top'")
    expect(read('electron/preload.ts')).toContain('readerWebScrollToTop')
    expect(read('src/env.d.ts')).toContain('readerWebScrollToTop')
    expect(read('src/platform/types.ts')).toContain('scrollToTop')
    expect(read('src/platform/electron-adapter.ts')).toContain('readerWebScrollToTop')
    const toolbar = read('src/components/reader/ArticleToolbar.tsx')
    expect(toolbar).toContain('r22.scroll.webTop')
    expect(toolbar).toContain('readerWebApi.scrollToTop()')
    expect(toolbar).toContain('ArrowUp')
  })

  it('keeps four-language r22 scroll keys equivalent and non-empty', () => {
    const locales = ['zh-CN', 'en-US', 'ja-JP', 'ko-KR']
    const keySets = locales.map((locale) => {
      const source = read(`src/i18n/locales/${locale}/r22.ts`)
      const keys = Array.from(source.matchAll(/'([^']+)':/g), (match) => match[1]).sort()
      expect(keys.length).toBeGreaterThanOrEqual(4)
      expect(read(`src/i18n/locales/${locale}/index.ts`)).toContain("from './r22'")
      for (const key of keys) {
        const value = source.match(new RegExp(`'${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}':\\s*'([^']+)'`))
        expect(value?.[1]?.trim(), `${locale}:${key}`).toBeTruthy()
      }
      return keys.join(',')
    })
    expect(new Set(keySets).size).toBe(1)
    expect(keySets[0]).toContain('r22.scroll.top')
    expect(keySets[0]).toContain('r22.scroll.undo')
    expect(keySets[0]).toContain('r22.scroll.progress')
    expect(keySets[0]).toContain('r22.scroll.webTop')
  })

  it('keeps core line limits and zero new glass hosts inside the scroll button', () => {
    expect(lineCount('electron/main.ts')).toBeLessThanOrEqual(350)
    expect(lineCount('electron/backend-service.ts')).toBeLessThanOrEqual(250)
    expect(lineCount('src/app/App.tsx')).toBeLessThanOrEqual(450)
    expect(lineCount('src/components/reader/ArticleReaderPane.tsx')).toBeLessThanOrEqual(500)
    expect(lineCount('src/components/settings/sections/SourcesSection.tsx')).toBeLessThanOrEqual(420)
    expect(lineCount('src/views/swarm/SwarmView.tsx')).toBeLessThanOrEqual(380)
  })

  it('executes scroll-to-top only in the isolated world while the web view is visible', async () => {
    const smooth = buildReaderWebScrollToTopScript()
    expect(smooth).toContain('window.scrollTo')
    expect(smooth).toContain('top: 0')
    expect(smooth).toContain('"smooth"')
    expect(smooth).not.toContain('innerHTML')
    expect(smooth).not.toContain('require(')
    expect(smooth).not.toContain('ipcRenderer')
    const auto = buildReaderWebScrollToTopScript(false)
    expect(auto).toContain('"auto"')
    expect(auto).not.toBe(smooth)

    const addChildView = vi.fn()
    const send = vi.fn((_channel: string, _state: ReaderWebState) => {})
    const win = {
      isDestroyed: () => false,
      contentView: { addChildView },
      webContents: { isDestroyed: () => false, send },
    }
    const reader = createReaderWebController(() => win as unknown as Electron.BrowserWindow)
    const bounds = { x: 55, y: 56, width: 800, height: 600 }
    await reader.open('https://example.org/article', bounds)
    const view = addChildView.mock.calls[0][0] as Electron.WebContentsView
    const wc = view.webContents as unknown as { executeJavaScriptInIsolatedWorld: ReturnType<typeof vi.fn> }

    await expect(reader.scrollToTop()).resolves.toBe(true)
    expect(wc.executeJavaScriptInIsolatedWorld).toHaveBeenCalledWith(
      GLASSNEWS_BILINGUAL_WORLD_ID,
      [{ code: buildReaderWebScrollToTopScript(true) }],
    )

    await expect(reader.scrollToTop(false)).resolves.toBe(true)
    expect(wc.executeJavaScriptInIsolatedWorld).toHaveBeenLastCalledWith(
      GLASSNEWS_BILINGUAL_WORLD_ID,
      [{ code: buildReaderWebScrollToTopScript(false) }],
    )

    const callsBeforeHide = wc.executeJavaScriptInIsolatedWorld.mock.calls.length
    reader.setVisible(false)
    await expect(reader.scrollToTop()).resolves.toBe(false)
    expect(wc.executeJavaScriptInIsolatedWorld).toHaveBeenCalledTimes(callsBeforeHide)

    wc.executeJavaScriptInIsolatedWorld.mockRejectedValueOnce(new Error('destroyed'))
    reader.setVisible(true)
    await expect(reader.scrollToTop()).resolves.toBe(false)
  })
})

describe('R22 W2 · editorial keymap and keyboard quick-browse pure helpers', () => {
  it('extends keymap with optional editorial slots without breaking the nine R20 actions', () => {
    expect(SHORTCUT_ACTION_DEFINITIONS).toHaveLength(9)
    expect(EDITORIAL_SHORTCUT_DEFINITIONS).toHaveLength(2)
    expect(EDITORIAL_SHORTCUT_ACTION_IDS).toEqual(['scrollToTop', 'toggleDiscussions'])
    expect(DEFAULT_EDITORIAL_KEYMAP).toEqual({ scrollToTop: 'Home', toggleDiscussions: 'C' })
    expect(resolveEditorialKeymap(undefined)).toEqual({ scrollToTop: 'Home', toggleDiscussions: 'C' })
    expect(resolveEditorialKeymap({ scrollToTop: 'home', toggleDiscussions: ' k ' })).toEqual({ scrollToTop: 'Home', toggleDiscussions: 'K' })
    expect(resolveEditorialKeymap({ scrollToTop: 'Ctrl+K' as never, toggleDiscussions: '' as never })).toEqual({
      scrollToTop: 'Home',
      toggleDiscussions: 'C',
    })
    const legacy = resolveKeymap({ openCopilot: 'CommandOrControl+Shift+Y', scrollToTop: 'End' })
    expect(legacy.openCopilot).toBe('CommandOrControl+Shift+Y')
    expect(Object.keys(legacy)).toHaveLength(9)
  })

  it('validates and sanitizes editorial keys while keeping legacy settings compatible', () => {
    expect(validateEditorialKey('home')).toBe('Home')
    expect(validateEditorialKey('Home')).toBe('Home')
    expect(validateEditorialKey(' ')).toBeNull()
    expect(validateEditorialKey('Space')).toBe('Space')
    expect(validateEditorialKey('c')).toBe('C')
    expect(validateEditorialKey('7')).toBe('7')
    expect(validateEditorialKey('PageDown')).toBe('PageDown')
    expect(validateEditorialKey('Ctrl+K')).toBeNull()
    expect(validateEditorialKey('')).toBeNull()

    const clean = sanitizeKeymap({
      openCopilot: 'CommandOrControl+Shift+A',
      toggleTts: 'Ctrl+Shift+L',
      scrollToTop: ' home ',
      toggleDiscussions: 'j',
      unknownAction: 'x',
    })
    expect(clean).toEqual({
      openCopilot: 'CommandOrControl+Shift+A',
      toggleTts: 'Ctrl+Shift+L',
      scrollToTop: 'Home',
      toggleDiscussions: 'J',
    })
    expect(sanitizeKeymap({ scrollToTop: 'Ctrl+K', toggleDiscussions: '' })).toEqual({})
    expect(sanitizeKeymap(null)).toEqual({})
    expect(sanitizeKeymap({ openCopilot: 'Shift' })).toEqual({})
  })

  it('ignores inputs, editable targets, composition and blocked overlay states', () => {
    expect(isEditorialNavTargetIgnored(null)).toBe(false)
    expect(isEditorialNavTargetIgnored({ tagName: 'input' } as unknown as EventTarget)).toBe(true)
    expect(isEditorialNavTargetIgnored({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true)
    expect(isEditorialNavTargetIgnored({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true)
    expect(isEditorialNavTargetIgnored({ isContentEditable: true } as unknown as EventTarget)).toBe(true)
    expect(isEditorialNavTargetIgnored({ tagName: 'DIV', closest: () => ({}) } as unknown as EventTarget)).toBe(true)
    expect(isEditorialNavTargetIgnored({ tagName: 'DIV', closest: () => null } as unknown as EventTarget)).toBe(false)

    const base = {
      defaultPrevented: false,
      isComposing: false,
      keyCode: 74,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      target: null,
    } as KeyboardEvent
    expect(isEditorialKeyEventIgnored(base)).toBe(false)
    expect(isEditorialKeyEventIgnored({ ...base, defaultPrevented: true } as KeyboardEvent)).toBe(true)
    expect(isEditorialKeyEventIgnored({ ...base, isComposing: true } as KeyboardEvent)).toBe(true)
    expect(isEditorialKeyEventIgnored({ ...base, keyCode: 229 } as KeyboardEvent)).toBe(true)
    expect(isEditorialKeyEventIgnored({ ...base, ctrlKey: true } as KeyboardEvent)).toBe(true)
    expect(isEditorialKeyEventIgnored({ ...base, metaKey: true } as KeyboardEvent)).toBe(true)
    expect(isEditorialKeyEventIgnored({ ...base, altKey: true } as KeyboardEvent)).toBe(true)
    expect(isEditorialKeyEventIgnored({ ...base, target: { tagName: 'INPUT' } as unknown as EventTarget } as KeyboardEvent)).toBe(true)
    expect(isEditorialKeyEventIgnored(base, { blocked: true })).toBe(true)
    const inertTarget = { tagName: 'DIV', closest: (selector: string) => (selector.includes('[inert]') ? {} : null) }
    expect(isEditorialKeyEventIgnored({ ...base, target: inertTarget as unknown as EventTarget } as KeyboardEvent)).toBe(true)
  })

  it('detects double-g scroll-to-top within 600ms and resets on other keys or timeout', () => {
    expect(EDITORIAL_GG_WINDOW_MS).toBe(600)
    const far = advanceEditorialSequence({ lastKey: null, lastTime: 0 }, 'g', 1000)
    expect(far.triggerScrollTop).toBe(false)
    expect(far.state).toEqual({ lastKey: 'g', lastTime: 1000 })
    const second = advanceEditorialSequence(far.state, 'g', 1600)
    expect(second.triggerScrollTop).toBe(true)
    expect(second.state).toEqual({ lastKey: null, lastTime: 0 })
    const late = advanceEditorialSequence(far.state, 'g', 1601)
    expect(late.triggerScrollTop).toBe(false)
    expect(late.state).toEqual({ lastKey: 'g', lastTime: 1601 })
    const other = advanceEditorialSequence(far.state, 'j', 1100)
    expect(other.triggerScrollTop).toBe(false)
    expect(other.state).toEqual({ lastKey: null, lastTime: 0 })
  })

  it('matches configured keys and scrolls containers with motion-safe behavior', () => {
    expect(normalizeEditorialEventKey(' ')).toBe('Space')
    expect(normalizeEditorialEventKey('c')).toBe('C')
    expect(normalizeEditorialEventKey('Home')).toBe('Home')
    expect(matchesEditorialKeyBinding('c', 'C')).toBe(true)
    expect(matchesEditorialKeyBinding('Home', 'home')).toBe(true)
    expect(matchesEditorialKeyBinding('End', 'Home')).toBe(false)
    expect(matchesEditorialKeyBinding('Home', 'Ctrl+K')).toBe(false)
    expect(resolveEditorialScrollBehavior(false, false)).toBe('smooth')
    expect(resolveEditorialScrollBehavior(true, false)).toBe('auto')
    expect(resolveEditorialScrollBehavior(false, true)).toBe('auto')

    const scrollTo = vi.fn()
    const container = { scrollHeight: 1200, clientHeight: 300, scrollTop: 500, scrollTo } as unknown as HTMLElement
    expect(applyEditorialScroll('top', container, 'smooth')).toBe(true)
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'smooth' })
    expect(applyEditorialScroll('bottom', container, 'auto')).toBe(true)
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 900, behavior: 'auto' })
    expect(applyEditorialScroll('top', null)).toBe(false)

    const fallback = { scrollHeight: 900, clientHeight: 200, scrollTop: 40 } as unknown as HTMLElement
    expect(applyEditorialScroll('bottom', fallback, 'auto')).toBe(true)
    expect(fallback.scrollTop).toBe(700)

    const throwing = {
      scrollHeight: 900,
      clientHeight: 200,
      scrollTop: 10,
      scrollTo: () => { throw new Error('unsupported') },
    } as unknown as HTMLElement
    expect(applyEditorialScroll('top', throwing, 'smooth')).toBe(true)
    expect(throwing.scrollTop).toBe(0)
  })

  it('triggers the discussions anchor event and keeps the hook free of settings store imports', () => {
    expect(EDITORIAL_DISCUSSIONS_EVENT).toBe('gn:expand-discussions')
    const anchor = { dispatchEvent: vi.fn(), scrollIntoView: vi.fn() } as unknown as HTMLElement
    const rootNode = { querySelector: vi.fn((selector: string) => (selector === '[data-discussions-anchor]' ? anchor : null)) }
    expect(triggerDiscussions(rootNode as unknown as Document, 'auto')).toBe(anchor)
    expect(rootNode.querySelector).toHaveBeenCalledWith('[data-discussions-anchor]')
    expect(anchor.dispatchEvent).toHaveBeenCalledTimes(1)
    expect(anchor.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' })
    const dispatched = (anchor.dispatchEvent as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0] as CustomEvent
    expect(dispatched.type).toBe(EDITORIAL_DISCUSSIONS_EVENT)
    expect(dispatched.bubbles).toBe(true)
    expect(triggerDiscussions({ querySelector: () => null } as unknown as Document)).toBeNull()
    expect(triggerDiscussions(null)).toBeNull()

    const hookSource = read('src/lib/use-editorial-navigation-keys.ts')
    expect(hookSource).not.toContain('useSettings')
    expect(hookSource).not.toContain('dangerouslySetInnerHTML')
    for (const device of ["'G'", "'j'", "'k'", "'m'", 'scrollTop', 'scrollBottom', 'moveNext', 'movePrev', 'toggleRead', 'toggleDiscussions']) {
      expect(hookSource).toContain(device)
    }
    const appShell = read('src/components/shell/AppShell.tsx')
    expect(appShell).toContain('useEditorialNavigationKeys')
    expect(appShell).toContain('keymap?: KeymapSettings')
    expect(appShell).toContain('rootRef: mainRef')
    expect(read('src/app/App.tsx')).toContain('keymap={settings.shortcuts.keymap}')
    const pulse = readModuleSource('src/views/pulse/PulseView.tsx')
    expect(pulse).toContain('useEditorialNavigationKeys')
    expect(pulse).toContain('computeNextListIndex(selectedRailIndex, visibleRailClusters.length, direction)')
    expect(pulse.indexOf('useEditorialNavigationKeys')).toBeLessThan(pulse.indexOf('useListKeyboardNav({'))
  })
})
