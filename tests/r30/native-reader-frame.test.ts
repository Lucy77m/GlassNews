import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReaderWebState } from '@/contracts/backend'
import { useNativeReaderWebFrame, type NativeReaderWebFrameApi } from '@/components/reader/hooks/useNativeReaderWebFrame'

type FrameProps = { suppressed?: boolean; enabled?: boolean; url?: string }
const firstUrl = 'https://news.example.invalid/first'
const secondUrl = 'https://news.example.invalid/second'
const state: ReaderWebState = {
  visible: true, url: firstUrl, title: 'A local test fixture', loading: false,
  canGoBack: false, canGoForward: false, audible: false, muted: false,
  bilingual: { active: false, status: 'idle', engine: 'free-direct', targetLang: 'zh-CN', translated: 0, pending: 0, total: 0 },
}
const api = {
  open: vi.fn<NativeReaderWebFrameApi['open']>().mockResolvedValue(state),
  close: vi.fn<NativeReaderWebFrameApi['close']>().mockResolvedValue(true),
  setVisible: vi.fn<NativeReaderWebFrameApi['setVisible']>().mockResolvedValue(true),
  setBounds: vi.fn<NativeReaderWebFrameApi['setBounds']>().mockResolvedValue(true),
} satisfies NativeReaderWebFrameApi

let root: Root | undefined

function Host({ suppressed = false, enabled = true, url = firstUrl }: FrameProps) {
  const ref = useNativeReaderWebFrame(api, url, enabled, suppressed)
  return createElement('div', { ref })
}

async function update(props: FrameProps) {
  await act(() => root?.render(createElement(Host, props)))
}

afterEach(async () => {
  if (root) await act(() => root?.unmount())
  root = undefined
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('R30 W5 reader frame overlay boundary (DOM and fake native adapter)', () => {
  it('hides immediately, suppresses a pending open, and restores without reloading the same article', async () => {
    const { document, window } = parseHTML('<html><body><div id="root"></div></body></html>')
    vi.stubGlobal('document', document)
    vi.stubGlobal('window', window)
    vi.stubGlobal('HTMLElement', window.HTMLElement)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const queue = new Map<number, FrameRequestCallback>()
    let id = 0
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { queue.set(++id, fn); return id })
    vi.stubGlobal('cancelAnimationFrame', (frame: number) => { queue.delete(frame) })
    const browserFrame = () => {
      for (const [frame, callback] of Array.from(queue)) {
        queue.delete(frame)
        callback(0)
      }
    }
    let size = { left: 10, top: 20, width: 600, height: 300 }
    vi.spyOn(window.HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => size as DOMRect)

    const { createRoot } = await import('react-dom/client')
    root = createRoot(document.getElementById('root')!)
    await update({})
    browserFrame()
    expect(api.open).toHaveBeenCalledExactlyOnceWith(firstUrl, { x: 10, y: 20, width: 600, height: 300 })

    await update({ suppressed: true })
    expect(api.setVisible).toHaveBeenLastCalledWith(false)
    expect(queue.size).toBe(0)
    size = { ...size, width: 495 }
    await update({})
    browserFrame()
    expect(api.open).toHaveBeenCalledOnce()
    expect(api.setBounds).toHaveBeenLastCalledWith({ x: 10, y: 20, width: 495, height: 300 })
    expect(api.setVisible).toHaveBeenLastCalledWith(true)

    await update({ url: secondUrl })
    expect(queue.size).toBeGreaterThan(0)
    await update({ url: secondUrl, suppressed: true })
    browserFrame()
    expect(api.open).toHaveBeenCalledOnce()
    expect(api.setVisible).toHaveBeenLastCalledWith(false)
    await update({ url: secondUrl })
    browserFrame()
    expect(api.open).toHaveBeenCalledTimes(2)
    expect(api.open).toHaveBeenLastCalledWith(secondUrl, { x: 10, y: 20, width: 495, height: 300 })
    await update({ url: secondUrl, enabled: false })
    expect(api.close).toHaveBeenCalledOnce()
  })
})
