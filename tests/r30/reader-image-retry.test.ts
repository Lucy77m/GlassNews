import { act, createElement as h, Fragment, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArticleDocument } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import { ProxiedArticleImage } from '@/components/reader/ArticleBlockList'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import { RetryArticleImagesButton } from '@/components/reader/RetryArticleImagesButton'
import { ArticleImageRetryContext, createArticleImageRetryScope } from '@/components/reader/article-image-retries'
import { safeReaderImageOriginal } from '@/components/reader/reader-image-original'
import { dismissToast, getToast } from '@/lib/toast-store'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter, type PlatformAdapter } from '@/platform'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

const originalA = 'https://example.org/reader-a.png'
const originalB = 'https://example.org/reader-b.webp'
const originalC = 'https://example.org/reader-c.jpg'
const inline = 'data:image/png;base64,iVBORw0KGgo=' // decoded/error events simulated in this DOM-only suite
const ok = { ok: true, dataUrl: inline } as const
const failed = { ok: false, error: 'isolated fixture failed' } as const
const noop = () => {}
let root: Root
let host: HTMLElement
const proxy = vi.fn<PlatformAdapter['backend']['proxyImage']>()
const external = vi.fn<PlatformAdapter['external']['openUrl']>()
const readArticle = vi.fn<PlatformAdapter['backend']['readArticle']>()
const source: SourceItem = {
  id: 'reader-img', platform: 'hn', region: 'en', title: 'Synthetic article for image retry',
  url: 'https://example.org/article', excerpt: 'Fixture excerpt', publishedAt: '2026-12-21T00:00:00Z',
  engagementScore: 1, sentiment: 'neutral',
}

beforeEach(async () => {
  const { document: doc, window: fakeWindow } = parseHTML('<html><body><div id="root"></div></body></html>')
  Object.defineProperty(doc, 'oninput', { value: null })
  let active: HTMLElement | null = null
  Object.defineProperty(doc, 'activeElement', { get: () => active ?? doc.body })
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', fakeWindow)
  for (const name of [
    'Element', 'HTMLElement', 'Node', 'HTMLImageElement', 'HTMLButtonElement', 'HTMLInputElement',
    'HTMLSelectElement', 'HTMLTextAreaElement', 'HTMLFieldSetElement', 'HTMLFormElement',
    'HTMLOutputElement', 'HTMLMeterElement', 'HTMLProgressElement', 'MutationObserver', 'HTMLIFrameElement',
  ]) vi.stubGlobal(name, (fakeWindow as unknown as Record<string, unknown>)[name] ?? class {})
  vi.stubGlobal('navigator', { userAgent: 'GlassNews isolated fixture' })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', noop)
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('No network in fixture')))
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement) { active = this })
  const adapter = createBrowserPlatformAdapter()
  adapter.desktop = { platform: 'win32' } as PlatformAdapter['desktop']
  adapter.backend.proxyImage = proxy.mockReset()
  adapter.backend.readArticle = readArticle.mockReset()
  adapter.external.openUrl = external.mockReset().mockResolvedValue(undefined)
  setPlatformAdapter(adapter)
  fixtureSystemUiLocale('zh-CN')
  dismissToast()
  host = doc.getElementById('root')!
  root = (await import('react-dom/client')).createRoot(host)
})

afterEach(async () => {
  await act(() => root.unmount())
  resetPlatformAdapter()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function render(child: ReactNode) {
  await act(() => root.render(child))
}
function textButton(label: string, from: ParentNode = host) {
  return [...from.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === label)
}
function retryBadge() {
  return host.querySelector<HTMLButtonElement>('button[aria-label^="重试本篇失败图片"]')
}

describe('R30 reader image recovery', () => {
  it('retries a single failed proxy request, then opens only its safe original when user clicks', async () => {
    proxy.mockResolvedValueOnce(failed).mockResolvedValue(ok)
    await render(h(ProxiedArticleImage, { proxyUrl: '', originalUrl: originalA, alt: 'Caption', showOriginalOnFailure: true }))
    expect(proxy).toHaveBeenCalledExactlyOnceWith(originalA)
    expect(host.querySelector('[role="status"]')?.textContent).toContain('图片加载失败')
    expect(external).not.toHaveBeenCalled()
    await act(() => textButton('浏览器看原图')!.click())
    expect(external).toHaveBeenCalledExactlyOnceWith(originalA)
    await act(() => textButton('重试加载')!.click())
    expect(proxy.mock.calls).toEqual([[originalA], [originalA]])
    expect(host.querySelector('img')?.getAttribute('src')).toBe(inline)
    expect(document.activeElement).toBe(host.querySelector('figure'))
    expect(textButton('浏览器看原图')).toBeUndefined()
  })

  it('counts proxy failures and decoder errors in the real article toolbar, and skips good images', async () => {
    const hits = new Map<string, number>()
    proxy.mockImplementation(async (url) => {
      hits.set(url, (hits.get(url) ?? 0) + 1)
      return url === originalB && hits.get(url) === 1 ? failed : ok
    })
    const doc: ArticleDocument = {
      urlHash: 'fixture', url: source.url, status: 'ok', title: source.title, plainText: 'Article text',
      blocks: [
        { type: 'paragraph', text: 'Article text' },
        { type: 'image', proxyUrl: '', originalUrl: originalA, alt: 'Photo A' },
        { type: 'image', proxyUrl: '', originalUrl: originalB, alt: 'Photo B' },
        { type: 'image', proxyUrl: '', originalUrl: originalC, alt: 'Photo C' },
      ],
      fetchedAt: source.publishedAt,
    }
    readArticle.mockResolvedValue(doc)
    await render(h(ArticleReaderPane, { source, isSaved: false, onToggleSave: noop }))
    expect(retryBadge()?.getAttribute('aria-label')).toBe('重试本篇失败图片（1）')
    const decodedFailed = host.querySelector<HTMLImageElement>('img[alt="Photo A"]')!
    expect(decodedFailed).not.toBeNull()
    await act(() => { decodedFailed.dispatchEvent(new window.Event('error')) })
    expect(retryBadge()?.getAttribute('aria-label')).toBe('重试本篇失败图片（2）')
    expect(host.querySelector('img[alt="Photo C"]')).not.toBeNull()
    expect(host.querySelector('[data-reader-body] [data-glass-host]')).toBeNull()
    await act(() => retryBadge()!.click())
    expect([...hits.entries()]).toEqual([[originalA, 2], [originalB, 2], [originalC, 1]])
    expect(retryBadge()).toBeNull()
    expect([...host.querySelectorAll('[data-reader-body] img')].map((img) => img.getAttribute('alt'))).toEqual(
      ['Photo A', 'Photo B', 'Photo C'],
    )
    expect(external).not.toHaveBeenCalled()
  })

  it('counts separate visual image blocks even when the source URL is repeated', async () => {
    const doc: ArticleDocument = {
      urlHash: 'duplicate-fixture', url: source.url, status: 'ok', title: source.title, plainText: 'Article text',
      blocks: [
        { type: 'image', proxyUrl: '', originalUrl: originalA, alt: 'First instance' },
        { type: 'image', proxyUrl: '', originalUrl: originalA, alt: 'Second instance' },
      ],
      fetchedAt: source.publishedAt,
    }
    readArticle.mockResolvedValue(doc)
    proxy.mockResolvedValue(failed)
    await render(h(ArticleReaderPane, { source, isSaved: false, onToggleSave: noop }))
    expect(retryBadge()?.getAttribute('aria-label')).toBe('重试本篇失败图片（2）')
    expect(host.querySelectorAll('[data-reader-body] figure')).toHaveLength(2)
    proxy.mockResolvedValue(ok)
    await act(() => retryBadge()!.click())
    expect(proxy.mock.calls).toEqual([[originalA], [originalA], [originalA], [originalA]])
    expect(host.querySelectorAll('[data-reader-body] img')).toHaveLength(2)
    expect(retryBadge()).toBeNull()
  })

  it('keeps late results from a previous document out of the new article scope', async () => {
    let resolveOld!: (value: typeof ok) => void
    proxy.mockImplementation((url) => url === originalA
      ? new Promise((resolve) => { resolveOld = resolve }) : Promise.resolve(failed))
    const articleA = createArticleImageRetryScope()
    const articleB = createArticleImageRetryScope()
    const panel = (scope: typeof articleA, url: string) => h(ArticleImageRetryContext.Provider, { value: scope },
      h(Fragment, null, h(RetryArticleImagesButton, { scope }), h(ProxiedArticleImage, { proxyUrl: '', originalUrl: url })))
    await render(panel(articleA, originalA))
    expect(retryBadge()).toBeNull()
    await render(panel(articleB, originalB))
    expect(retryBadge()?.getAttribute('aria-label')).toContain('（1）')
    await act(() => resolveOld(ok))
    expect(host.querySelector('img')).toBeNull()
    expect(articleA.getFailedCount()).toBe(0)
    expect(articleB.getFailedCount()).toBe(1)
    expect(proxy.mock.calls).toEqual([[originalA], [originalB]])
  })

  it('lets a broken inline preview retry through the existing proxy when a valid original is available', async () => {
    proxy.mockResolvedValue(ok)
    const resolved = vi.fn()
    const scope = createArticleImageRetryScope()
    await render(h(ArticleImageRetryContext.Provider, { value: scope },
      h(ProxiedArticleImage, { proxyUrl: inline, originalUrl: originalA, onImageResolved: resolved, showOriginalOnFailure: true })))
    expect(proxy).not.toHaveBeenCalled()
    await act(() => { host.querySelector('img')!.dispatchEvent(new window.Event('error')) })
    expect(scope.getFailedCount()).toBe(1)
    expect(resolved).not.toHaveBeenCalled()
    await act(() => textButton('重试加载')!.click())
    expect(proxy).toHaveBeenCalledExactlyOnceWith(originalA)
    await act(() => { host.querySelector('img')!.dispatchEvent(new window.Event('load')) })
    expect(resolved).toHaveBeenCalledExactlyOnceWith({ src: inline, originalUrl: originalA, alt: undefined })
    expect(scope.getFailedCount()).toBe(0)
  })

  it('omits the browser escape for unsupported originals and does not produce a false success', async () => {
    proxy.mockResolvedValue(failed)
    await render(h(ProxiedArticleImage, { proxyUrl: '', originalUrl: 'file:///C:/image-fixture.png', showOriginalOnFailure: true }))
    expect(textButton('浏览器看原图')).toBeUndefined()
    expect(textButton('重试加载')).toBeUndefined()
    expect(proxy).not.toHaveBeenCalled()
    await render(h(ProxiedArticleImage, { proxyUrl: '', originalUrl: originalA }))
    expect(textButton('浏览器看原图')).toBeUndefined()
    external.mockRejectedValueOnce(new Error('Fixture system browser unavailable'))
    await render(h(ProxiedArticleImage, { proxyUrl: '', originalUrl: originalA, showOriginalOnFailure: true }))
    await act(() => textButton('浏览器看原图')!.click())
    expect(getToast()?.message).toBeTruthy()
    expect(getToast()?.message).not.toContain(originalA)
    expect(host.querySelector('[role="status"]')?.textContent).toContain('图片加载失败')
    expect(safeReaderImageOriginal('http://example.org/test.png')).toBeUndefined()
    expect(safeReaderImageOriginal('https://localhost/test.png')).toBeUndefined()
    expect(safeReaderImageOriginal(originalA)).toBe(originalA)
  })

  it('does not retry an identical pending batch a second time, or a different article', () => {
    const article = createArticleImageRetryScope()
    const other = createArticleImageRetryScope()
    const active = vi.fn()
    const stale = vi.fn()
    const dispose = article.register(stale)
    article.register(active)
    other.register(stale)
    dispose()
    expect(article.getFailedCount()).toBe(1)
    article.retryFailures()
    article.retryFailures()
    expect(active).toHaveBeenCalledOnce()
    expect(stale).not.toHaveBeenCalled()
    expect(other.getFailedCount()).toBe(1)
  })
})
