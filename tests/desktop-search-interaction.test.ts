import { act, createElement, useRef } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandPaletteModal } from '@/components/modals/CommandPaletteModal'
import { ArticleFindBar } from '@/components/reader/ArticleFindBar'
import { useReaderFindShortcut } from '@/components/reader/hooks/useArticleReaderTools'
import type { SearchQueryResult } from '@/contracts/r8'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter } from '@/platform'
import { fixtureSystemUiLocale } from './helpers/system-ui-locale'

let root: Root
let host: HTMLElement

beforeEach(async () => {
  const { document, window } = parseHTML('<html><body><div id="root"></div></body></html>')
  // React detects native input-event support once when the client loads.
  Object.defineProperty(document, 'oninput', { value: null })
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  vi.stubGlobal('HTMLElement', window.HTMLElement)
  vi.stubGlobal('HTMLInputElement', window.HTMLInputElement)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  host = document.getElementById('root')!
  const { createRoot } = await import('react-dom/client')
  root = createRoot(host)
  vi.useFakeTimers()
})

afterEach(async () => {
  await act(() => root.unmount())
  resetPlatformAdapter()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function press(target: EventTarget, key: string, props: Partial<KeyboardEvent> = {}) {
  const event = new window.Event('keydown', { bubbles: true, cancelable: true })
  Object.assign(event, {
    key, code: key.length === 1 ? 'Key' + key.toUpperCase() : key,
    ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...props,
  })
  await act(() => { target.dispatchEvent(event) })
  return event.defaultPrevented
}

async function fill(value: string) {
  const input = host.querySelector('input')!
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(() => {
    setter.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

function hit(id: string): SearchQueryResult {
  return {
    query: id, mode: 'fts5', totalIndexed: 2, tookMs: 1,
    hits: [{ docId: 'topic:' + id, kind: 'topic', entityId: id, title: id, snippet: '', score: 1 }],
  }
}

async function renderPalette(systemLanguage = 'zh-CN') {
  fixtureSystemUiLocale(systemLanguage)
  const adapter = createBrowserPlatformAdapter()
  const query = vi.spyOn(adapter.search, 'query')
  const fallback = vi.spyOn(adapter.backend, 'searchLocal')
  const readArticle = vi.spyOn(adapter.backend, 'readArticle')
  setPlatformAdapter(adapter)
  const onSelectCluster = vi.fn()
  const onClose = vi.fn()
  const onOpenSettings = vi.fn()
  await act(() => root.render(createElement(CommandPaletteModal, {
    clusters: [], view: 'realtime', activeClusterId: '', paperTheme: 'studio-white',
    focusMode: false, rightRailCollapsed: false, onSelectReading: vi.fn(), onSelectDebate: vi.fn(),
    onSelectView: vi.fn(), onSelectPaperTheme: vi.fn(), onToggleFocusMode: vi.fn(),
    onToggleRightRail: vi.fn(), onOpenContrast: vi.fn(), onOpenCapture: vi.fn(),
    onOpenExport: vi.fn(), onOpenHelp: vi.fn(), onOpenSettings, onClose, onSelectCluster,
  })))
  return { input: host.querySelector('input')!, onSelectCluster, onClose, onOpenSettings, query, fallback, readArticle }
}

async function debounce() {
  await act(() => vi.advanceTimersByTimeAsync(110))
}

describe('command palette: keyboard selection and local search', () => {
  it('uses the English fallback on a system with an unsupported display language', async () => {
    await renderPalette('fr-FR')
    expect(document.documentElement.dataset.locale).toBe('en-US')
    expect(host.querySelector('[role="group"][aria-label="Search scope"]')).not.toBeNull()
  })

  it('lets Enter activate a scope button instead of running the first result', async () => {
    const { query, fallback, onClose } = await renderPalette()
    const saved = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === '收藏')!
    expect(await press(saved, 'Enter')).toBe(false)
    expect(onClose).not.toHaveBeenCalled()
    // linkedom does not synthesize the native button click after Enter.
    await act(() => saved.click())
    query.mockResolvedValue({ ...hit('收藏'), hits: [], totalIndexed: 0 })
    await fill('收藏')
    await debounce()
    expect(query).toHaveBeenCalledWith(expect.objectContaining({ query: '收藏', scope: 'saved' }))
    expect(fallback).not.toHaveBeenCalled()
    expect(host.querySelectorAll('[role="option"]')).toHaveLength(0)
    expect(host.textContent).toContain('所选范围内没有匹配结果')
  })

  it('never opens stale results during debounce or after a delayed search resolves', async () => {
    const { query, onSelectCluster, input, fallback } = await renderPalette()
    let resolveDelayed!: (result: SearchQueryResult) => void
    const delayed = new Promise<SearchQueryResult>((resolve) => { resolveDelayed = resolve })
    query.mockResolvedValueOnce(hit('前一篇')).mockReturnValueOnce(delayed).mockResolvedValueOnce(hit('新文章'))
    await fill('前一篇')
    await debounce()
    expect(host.textContent).toContain('前一篇')
    await fill('下一篇')
    expect(host.textContent).not.toContain('前一篇')
    expect(host.querySelector('[role="listbox"]')?.getAttribute('aria-busy')).toBe('true')
    await press(input, 'Enter')
    expect(onSelectCluster).not.toHaveBeenCalled()
    await debounce()
    await fill('新文章')
    await debounce()
    await act(async () => resolveDelayed({ ...hit('下一篇'), hits: [], totalIndexed: 0 }))
    expect(fallback).not.toHaveBeenCalled()
    expect(host.textContent).toContain('新文章')
    await press(input, 'Enter', { isComposing: true })
    expect(onSelectCluster).not.toHaveBeenCalled()
    await press(input, 'Enter')
    expect(onSelectCluster).toHaveBeenCalledExactlyOnceWith('新文章')
  })

  it('keeps an explicitly selected command as asynchronous local hits arrive', async () => {
    const { query, onOpenSettings, input } = await renderPalette()
    query.mockResolvedValueOnce(hit('设置'))
    await fill('打开工作台设置')
    await press(input, 'ArrowDown')
    const chosen = input.getAttribute('aria-activedescendant')
    expect(chosen).toBe('command-action-settings')
    await debounce()
    expect(input.getAttribute('aria-activedescendant')).toBe(chosen)
    await press(input, 'Enter')
    expect(onOpenSettings).toHaveBeenCalledOnce()
  })

  it('reads a cached body without a channel or live URL request; both Back and Escape preserve the search', async () => {
    const { input, query, readArticle, onClose, onSelectCluster } = await renderPalette()
    const url = 'https://example.org/retired'
    const term = 'C++'
    const title = '本机存档'
    const plainText = '中文 C++ <img src="https://example.org/private.jpg"> 内容'
    query.mockResolvedValue({
      ...hit(term),
      hits: [{ docId: 'article:hash', entityId: 'hash', kind: 'article', url, title, snippet: term, score: 1 }],
    })
    readArticle.mockResolvedValueOnce({
      url, urlHash: 'hash', title, status: 'ok', plainText, blocks: [], fetchedAt: '2026-01-01T00:00:00Z',
    }).mockRejectedValueOnce(new Error('cache unavailable'))
    const scope = () => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === '正文')!
    await act(() => scope().click())
    await fill(term)
    await debounce()
    await press(input, 'Enter')
    expect(readArticle).toHaveBeenCalledExactlyOnceWith({ url, cacheOnly: true })
    expect(host.querySelector('article h1')?.textContent).toBe(title)
    expect(host.querySelector('[data-cached-body]')?.textContent).toBe(plainText)
    expect(host.querySelector('mark')?.textContent).toBe(term)
    expect(host.querySelector('img')).toBeNull()
    await press(window, 'Escape')
    expect(onClose).not.toHaveBeenCalled()
    expect(host.querySelector('input')?.value).toBe(term)
    expect(scope().getAttribute('aria-pressed')).toBe('true')
    await act(() => host.querySelector<HTMLButtonElement>('[role="option"]')!.click())
    expect(host.textContent).toContain('未联网重新抓取')
    expect(host.querySelector('[data-cached-body]')).toBeNull()
    const back = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('返回搜索结果'))!
    await act(() => back.click())
    expect(scope().getAttribute('aria-pressed')).toBe('true')
    expect(query).toHaveBeenCalledOnce()
    expect(onSelectCluster).not.toHaveBeenCalled()
    await press(window, 'Escape')
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('shows a manual source without routing into an unrelated feed', async () => {
    const { input, query, readArticle, onClose } = await renderPalette()
    query.mockResolvedValue({
      ...hit('手动'),
      hits: [{ docId: 'source:1', entityId: '1', kind: 'source', platform: 'manual',
        title: '手动资料', snippet: '仅存本机的摘录', score: 1 }],
    })
    await fill('手动')
    await debounce()
    await press(input, 'Enter')
    expect(onClose).not.toHaveBeenCalled()
    expect(readArticle).not.toHaveBeenCalled()
    expect(host.querySelector('article')?.textContent).toContain('仅存本机的摘录')
  })

  it('distinguishes failure from no matches and retries without losing the query', async () => {
    const { query, input } = await renderPalette()
    query.mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce(hit('跨平台检索'))
    await fill('跨平台检索')
    await debounce()
    expect(host.textContent).not.toContain('未找到匹配')
    const retry = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('重试'))!
    await act(() => retry.click())
    await debounce()
    expect(input.value).toBe('跨平台检索')
    expect(host.textContent).toContain('跨平台检索')
    expect(host.textContent).not.toContain('检索失败')
  })
})

describe('local article find', () => {
  it('keeps the focus-mode and capture shortcuts separate, and ignores background, web and IME input', async () => {
    const setTocOpen = vi.fn()
    const setFindOpen = vi.fn()
    function Reader(props: { blocked: boolean; inWebMode: boolean; captureShortcut?: string }) {
      const articleRootRef = useRef<HTMLElement>(null)
      useReaderFindShortcut({ ...props, articleRootRef, setTocOpen, setFindOpen })
      return createElement('article', { ref: articleRootRef })
    }
    const available = { blocked: false, inWebMode: false }
    await act(() => root.render(createElement(Reader, available)))
    for (const props of [{ shiftKey: true }, { altKey: true }, { isComposing: true }, { keyCode: 229 }]) {
      await press(window, 'f', { ctrlKey: true, ...props })
    }
    expect(setFindOpen).not.toHaveBeenCalled()
    expect(await press(window, 'f', { ctrlKey: true })).toBe(true)
    expect(setFindOpen).toHaveBeenCalledExactlyOnceWith(true)
    expect(setTocOpen).toHaveBeenCalledExactlyOnceWith(false)
    setFindOpen.mockClear()
    await act(() => root.render(createElement(Reader, { ...available, blocked: true })))
    await press(window, 'f', { ctrlKey: true })
    await act(() => root.render(createElement(Reader, { ...available, captureShortcut: 'CommandOrControl+F' })))
    await press(window, 'f', { ctrlKey: true })
    expect(setFindOpen).not.toHaveBeenCalled()
    setFindOpen.mockClear()
    setTocOpen.mockClear()
    await act(() => root.render(createElement(Reader, { ...available, inWebMode: true })))
    await press(window, 'f', { ctrlKey: true })
    // R20: web mode keeps the same Ctrl+F entry and drives native findInPage via ReaderFindLayer.
    expect(setFindOpen).toHaveBeenCalledExactlyOnceWith(true)
    expect(setTocOpen).toHaveBeenCalledWith(false)
  })

  it('does not let IME confirmation or cancellation navigate results or close the find bar', async () => {
    const onPrev = vi.fn()
    const onNext = vi.fn()
    const onClose = vi.fn()
    Object.assign(HTMLInputElement.prototype, { select: vi.fn() })
    await act(() => root.render(createElement(ArticleFindBar, {
      query: '本机', matchCount: 2, activeIndex: 0, onQueryChange: vi.fn(), onPrev, onNext, onClose,
    })))
    const input = host.querySelector('input')!
    await press(input, 'Enter', { isComposing: true })
    await press(input, 'Enter', { keyCode: 229 })
    await press(input, 'Escape', { isComposing: true })
    expect(onNext).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    await press(input, 'Enter')
    await press(input, 'Enter', { shiftKey: true })
    await press(host.querySelector('button')!, 'Escape')
    expect(onPrev).toHaveBeenCalledOnce()
    expect(onNext).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
  })
})
