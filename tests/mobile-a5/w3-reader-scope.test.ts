import { parseHTML } from 'linkedom'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobileArticleResult } from '@/mobile/engine/reader-service'
import { useMobileReaderController, type UseMobileReaderControllerInput } from '@/mobile/hooks/useMobileReaderController'
import { DEFAULT_MOBILE_SETTINGS, InMemoryMobileRepository } from '@/mobile/storage'

const engine = vi.hoisted(() => ({
  readMobileArticle: vi.fn(),
  getMobileReadingProgress: vi.fn().mockResolvedValue(null),
  markItemRead: vi.fn().mockResolvedValue(undefined),
  runMobileReaderAiSummary: vi.fn(),
}))
vi.mock('@/mobile/engine', () => engine)

const A = 'https://news.example.test/article-a'
const B = 'https://news.example.test/article-b'

function deferred<T>() {
  let resolve!: (result: T) => void
  const promise = new Promise<T>((done) => (resolve = done))
  return { promise, resolve }
}

function article(url: string, title: string): MobileArticleResult {
  return {
    urlHash: url, url, normalizedUrl: url, title, byline: '', siteName: 'Fixture',
    publishedAt: null, blocks: [{ type: 'paragraph', text: title }], plainText: title,
    excerpt: title, contentSource: 'fixture', status: 'ready', errorMessage: null,
    fetchedAt: '2026-06-20T00:00:00.000Z', pinnedOffline: false, fromCache: false,
    relatedFullTextSources: [],
  }
}

describe('A5 S13: reader UI ignores obsolete article operations', () => {
  let root: Root
  let box: HTMLElement
  let current: ReturnType<typeof useMobileReaderController>
  let repo: InMemoryMobileRepository
  const audio = { state: { mode: 'idle', articleUrl: null, paragraphIndex: 0 } } as UseMobileReaderControllerInput['audio']
  const onChanged = vi.fn().mockResolvedValue(undefined)
  const showToast = vi.fn()
  const t = (key: string) => key
  const noop = async () => null
  const noDelete = async () => false

  function ReaderProbe({ url }: { url: string }) {
    current = useMobileReaderController({
      repo, url, title: '', settings: DEFAULT_MOBILE_SETTINGS, highlights: [], sources: [], audio, t,
      onCreateHighlight: noop, onUpdateHighlight: noop, onDeleteHighlight: noDelete,
      onChanged, onShowToast: showToast,
    })
    return createElement('div', null, current.loading ? 'loading' : current.article?.title ?? 'reader error', ' · ', current.aiSummary ?? '')
  }

  async function show(url: string): Promise<void> {
    await act(async () => root.render(createElement(ReaderProbe, { url })))
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    const dom = parseHTML('<html><body><div id="reader"></div></body></html>')
    vi.stubGlobal('window', dom.window)
    vi.stubGlobal('document', dom.document)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    dom.window.scrollTo = vi.fn()
    dom.window.requestAnimationFrame = (callback) => setTimeout(() => callback(0), 0) as unknown as number
    dom.window.cancelAnimationFrame = (handle) => clearTimeout(handle)
    box = dom.document.getElementById('reader')!
    root = createRoot(box)
    repo = new InMemoryMobileRepository()
    await repo.init()
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  })

  it('keeps article B when the earlier article A resolves last', async () => {
    const slowA = deferred<MobileArticleResult>()
    engine.readMobileArticle.mockImplementation((_repo, { url }) =>
      url === A ? slowA.promise : Promise.resolve(article(B, 'Body B')))
    await show(A)
    expect(box.textContent).toContain('loading')
    await show(B)
    expect(box.textContent).toContain('Body B')
    await act(async () => slowA.resolve(article(A, 'Body A')))
    expect(box.textContent).toContain('Body B')
    expect(box.textContent).not.toContain('Body A')
    expect(engine.markItemRead).not.toHaveBeenCalledWith(repo, A)
  })

  it('does not leave an old summary or let a late summary replace the current one', async () => {
    type Summary = { ok: true; content: string }
    const slowA = deferred<Summary>()
    engine.readMobileArticle.mockImplementation((_repo, { url }) => Promise.resolve(article(url, url === A ? 'Body A' : 'Body B')))
    engine.runMobileReaderAiSummary.mockResolvedValueOnce({ ok: true, content: 'Initial A summary' })
      .mockReturnValueOnce(slowA.promise)
      .mockResolvedValueOnce({ ok: true, content: 'Summary B' })
    await show(A)
    await act(async () => { await current.handleAiSummary() })
    expect(box.textContent).toContain('Initial A summary')
    await act(async () => { void current.handleAiSummary() })
    await show(B)
    expect(box.textContent).not.toContain('Initial A summary')
    await act(async () => { await current.handleAiSummary() })
    expect(box.textContent).toContain('Summary B')
    await act(async () => slowA.resolve({ ok: true, content: 'Late A summary' }))
    expect(box.textContent).toContain('Summary B')
    expect(box.textContent).not.toContain('Late A summary')
    expect(showToast).not.toHaveBeenCalled()
  })

  it('can retry the current page after a read rejection without reviving the previous page', async () => {
    engine.readMobileArticle.mockResolvedValueOnce(article(A, 'Body A'))
      .mockRejectedValueOnce(new Error('Synthetic read failure'))
      .mockResolvedValueOnce(article(B, 'Body B after retry'))
    await show(A)
    await show(B)
    expect(box.textContent).toContain('reader error')
    expect(box.textContent).not.toContain('Body A')
    await act(async () => { await current.loadArticle(true) })
    expect(box.textContent).toContain('Body B after retry')
  })
})
