import { parseHTML } from 'linkedom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { MobileCommentsPanel } from '@/mobile/views/MobileCommentsPanel'
import { InMemoryMobileRepository } from '@/mobile/storage'

const { fetchComments, summarize } = vi.hoisted(() => ({ fetchComments: vi.fn(), summarize: vi.fn() }))
vi.mock('@/mobile/engine', () => ({
  fetchMobileArticleComments: fetchComments,
  runMobileCommentSynthesisByok: summarize,
}))

afterEach(() => { vi.unstubAllGlobals() })

it('21-D1 clears completed summaries and rejects late summaries for a previous comment batch', async () => {
  const { window, document } = parseHTML('<html><body><div id="app"></div></body></html>')
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', document)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.getElementById('app')!
  const root = createRoot(container)
  const repo = new InMemoryMobileRepository()
  await repo.init()
  const toast = vi.fn()
  const click = async (key: string) => {
    const button = [...container.querySelectorAll('button')].find(el => el.textContent?.endsWith('.' + key))
    expect(button, key).toBeDefined()
    await act(async () => { button!.click() })
  }
  for (const body of ['first', 'second', 'third']) {
    fetchComments.mockResolvedValueOnce({ comments: [{ id: 'same-id', body }], sources: [], totalCount: 1 })
  }
  let finish!: (value: unknown) => void
  summarize.mockResolvedValueOnce({ ok: true, content: 'original summary' })
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce({ ok: true, content: 'current summary' })
    .mockRejectedValueOnce(new Error('test rejection'))
  try {
    await act(async () => root.render(createElement(MobileCommentsPanel, {
      repo, scope: 'article', url: 'https://example.org/', targetLang: 'en', t: key => key, onShowToast: toast,
    })))
    expect(fetchComments).not.toHaveBeenCalled()
    await click('expand')
    await click('synthesis')
    expect(container.textContent).toContain('original summary')
    await click('refresh')
    expect(container.textContent).not.toContain('original summary')
    await click('synthesis')
    await click('refresh')
    await click('synthesis')
    await act(async () => { finish({ ok: true, content: 'late summary' }) })
    expect(container.textContent).toContain('third')
    expect(container.textContent).toContain('current summary')
    expect(container.textContent).not.toContain('late summary')
    await click('synthesis')
    expect(toast).toHaveBeenCalledWith('mobile.operationFailed')
    expect(container.textContent).not.toContain('synthesisRunning')
  } finally { await act(async () => root.unmount()) }
})
