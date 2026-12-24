import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ArticleToolbar } from '@/components/reader/ArticleToolbar'
import { useReaderWebHost } from '@/components/reader/hooks/useReaderWebHost'
import type { SourceItem } from '@/contracts/glassnews'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter } from '@/platform'
import { SavedArticleMetaBar } from '@/views/watchlist/SavedArticleMetaBar'
import { fixtureSystemUiLocale } from './helpers/system-ui-locale'

const source: SourceItem = {
  id: 'source-id', url: 'https://example.test/article', title: '文章', excerpt: '',
  platform: 'github', region: 'en', publishedAt: '2026-01-01T00:00:00Z', sentiment: 'neutral', engagementScore: 0,
}
let root: Root
let host: HTMLElement

beforeEach(async () => {
  const { document, window } = parseHTML('<html><body><div id="root"></div></body></html>')
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  vi.stubGlobal('HTMLElement', window.HTMLElement)
  vi.stubGlobal('HTMLFieldSetElement', class {})
  vi.stubGlobal('HTMLFormElement', class {})
  vi.stubGlobal('MutationObserver', window.MutationObserver)
  vi.stubGlobal('HTMLInputElement', window.HTMLInputElement)
  vi.stubGlobal('HTMLButtonElement', window.HTMLButtonElement)
  vi.stubGlobal('HTMLSelectElement', window.HTMLSelectElement)
  vi.stubGlobal('HTMLTextAreaElement', window.HTMLTextAreaElement)
  vi.stubGlobal('HTMLOutputElement', class {})
  vi.stubGlobal('HTMLMeterElement', class {})
  vi.stubGlobal('HTMLProgressElement', class {})
  vi.stubGlobal('Element', window.Element)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  host = document.getElementById('root')!
  const { createRoot } = await import('react-dom/client')
  root = createRoot(host)
})

afterEach(async () => {
  await act(() => root.unmount())
  resetPlatformAdapter()
  vi.unstubAllGlobals()
})

async function click(text: string) {
  const button = Array.from(host.querySelectorAll('button')).find((el) => el.textContent === text || el.getAttribute('aria-label') === text)
  expect(button, text).toBeDefined()
  await act(() => button!.click())
}

async function renderReader() {
  fixtureSystemUiLocale('zh-CN')
  const adapter = createBrowserPlatformAdapter()
  const clearSession = vi.fn<() => Promise<boolean>>()
  const emptyBilingual = { active: false, status: 'idle' as const, engine: 'free-direct' as const, targetLang: 'zh-CN' as const, translated: 0, pending: 0, total: 0 }
  const open = vi.fn(async () => ({
    visible: true, url: source.url, title: source.title, loading: false, canGoBack: false, canGoForward: false,
    audible: false, muted: false, bilingual: { ...emptyBilingual },
  }))
  const close = vi.fn(async () => true)
  const reload = vi.fn(async () => true)
  const onToast = vi.fn()
  const makeNoop = async () => true
  setPlatformAdapter({
    ...adapter,
    desktop: {
      platform: 'linux',
      minimizeWindow: vi.fn(), toggleMaximizeWindow: vi.fn(), isWindowMaximized: vi.fn(), closeWindow: vi.fn(),
      onWindowMaximizedChange: vi.fn(), onWindowFocusChange: vi.fn(), closeCapture: vi.fn(), submitCapture: vi.fn(),
      onCaptureSubmitted: vi.fn(), onNavigateReviewQueue: vi.fn(), getCaptureShortcut: vi.fn(), updateCaptureShortcut: vi.fn(),
      probeOllama: vi.fn(), getDiagnosticsMeta: vi.fn(),
      readerWeb: {
        open, close, reload, clearSession, scrollToTop: makeNoop, setBounds: makeNoop, setVisible: makeNoop, goBack: makeNoop, goForward: makeNoop,
        toggleMute: vi.fn(async () => false),
        bilingualToggle: vi.fn(async () => ({ visible: true, url: source.url, title: source.title, loading: false, canGoBack: false, canGoForward: false, audible: false, muted: false, bilingual: { ...emptyBilingual } })),
        switchBilingualEngine: vi.fn(async () => ({ visible: true, url: source.url, title: source.title, loading: false, canGoBack: false, canGoForward: false, audible: false, muted: false, bilingual: { ...emptyBilingual } })),
        restoreBilingual: vi.fn(async () => ({ visible: true, url: source.url, title: source.title, loading: false, canGoBack: false, canGoForward: false, audible: false, muted: false, bilingual: { ...emptyBilingual } })),
        findInPage: vi.fn(async () => 0),
        stopFind: vi.fn(async () => true),
        onFindResult: () => () => {},
        onState: () => () => {},
      },
    },
  })
  function Harness() {
    const reader = useReaderWebHost({ activeSource: source, doc: null, loading: false, effectiveWebViewSuppressed: false })
    return createElement('div', { 'data-mode': reader.inWebMode ? 'web' : 'pure', 'data-auto-translation-suppressed': String(reader.suppressAutoTranslation) },
      createElement('button', { onClick: () => reader.switchToMode('web') }, '打开原貌'),
      createElement(ArticleToolbar, {
        ...reader, onBack: undefined, backLabel: '返回', sourceStack: [source], handleBackNavigation: vi.fn(),
        activeSource: source, tocItems: [], tocOpen: false, setTocOpen: vi.fn(), setFindOpen: vi.fn(), findOpen: false,
        isForeignArticle: true, settings: undefined, bilingualActive: false, translatingArticle: false, loading: false,
        showOriginal: true, titleTranslation: {
          cacheKey: 'local-example', sourceText: 'Article', translatedText: '文章', detectedLang: 'en', targetLang: 'zh-CN',
          style: 'editorial', engineLabel: 'sample', origin: 'sample', createdAt: source.publishedAt, lastAccessedAt: source.publishedAt,
        }, handleTranslateArticle: vi.fn(), activeSaved: false, onToggleSave: vi.fn(),
        setReaderMenuOpen: vi.fn(), displayMode: 'original', onOpenAiDesk: undefined, hasFreeOrSampleInArticle: false,
        handleForceRefresh: vi.fn(), doc: null, highlights: [], savedNote: undefined, savedTags: undefined, onToast, extraActions: null,
      }),
    )
  }
  await act(() => root.render(createElement(Harness)))
  await click('打开原貌')
  await click('阅读更多')
  return { clearSession, open, onToast }
}

describe('reader website session cleanup', () => {
  it.each(['success', 'failed', 'rejected'])('closes the menu and returns to pure reading on %s', async (outcome) => {
    const { clearSession, open, onToast } = await renderReader()
    let finish!: (ok: boolean) => void
    let fail!: () => void
    clearSession.mockImplementation(() => new Promise<boolean>((resolve, reject) => {
      finish = resolve
      fail = () => reject(new Error('IPC unavailable'))
    }))
    await click('清理登录会话')
    expect(clearSession).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[aria-label="阅读更多"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(host.textContent).toContain('正在清理网页登录会话…')
    expect(host.querySelector('[aria-label="刷新网页"]')?.hasAttribute('disabled')).toBe(true)
    expect(onToast).not.toHaveBeenCalled()
    await act(() => {
      if (outcome === 'rejected') fail()
      else finish(outcome === 'success')
    })
    expect(host.querySelector('[data-mode]')?.getAttribute('data-mode')).toBe('pure')
    expect(host.querySelector('[data-mode]')?.getAttribute('data-auto-translation-suppressed')).toBe('true')
    expect(host.querySelector('[aria-label="刷新网页"]')).toBeNull()
    expect(open).not.toHaveBeenCalled()
    expect(onToast).toHaveBeenCalledExactlyOnceWith(...(outcome === 'success'
      ? ['已清理内嵌网页登录会话与缓存。', 'success']
      : ['未能清理内嵌网页登录会话与缓存，请重试。', 'error']))
  })
})

it('labels an offline snapshot without promising that all images were cached', async () => {
  fixtureSystemUiLocale('zh-CN')
  await act(() => root.render(createElement(SavedArticleMetaBar, {
    item: { ...source, savedAt: source.publishedAt, offlineStatus: 'ready' },
  })))
  const badge = host.querySelector('.gn-offline-badge-ready')
  expect(badge?.textContent).toBe('本地快照')
  expect(badge?.getAttribute('title')).toBe('离线时只能查看已缓存的正文和配图，部分内容可能未缓存')
})
