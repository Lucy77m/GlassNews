import { createElement, act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { expect, it, vi } from 'vitest'
import { VirtualList } from '@/components/common/VirtualList'

const ROWS = Array.from({ length: 10 }, (_, i) => i)

it('anchors the visible item as earlier rows grow and reaches either end of 2000 topics', async () => {
  const { document, window } = parseHTML('<html><body><div></div></body></html>')
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  let resize = () => {}
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback }
    observe() {}
    disconnect() {}
  })
  const scroll = document.querySelector('div')!
  Object.defineProperties(scroll, { clientHeight: { value: 400 }, scrollTop: { value: 0, writable: true } })
  const root = createRoot(scroll)
  const items = Array.from({ length: 2000 }, (_, i) => i)
  const scrollRef = { current: scroll }
  const render = (selectedIndex: number, data = items, enabled = true) => act(async () => root.render(createElement(VirtualList<number>, {
    items: data, enabled, selectedIndex, scrollRef, estimateItemHeight: 60, measurementKey: 'zh',
    getKey: item => item, renderRow: String,
  })))
  try {
    await render(-1)
    const list = scroll.firstElementChild as HTMLDivElement
    Object.defineProperty(list, 'clientWidth', { value: 360 })
    list.getBoundingClientRect = () => ({ top: -scroll.scrollTop }) as DOMRect
    await act(async () => {
      scroll.scrollTop = 6004
      scroll.dispatchEvent(new window.Event('scroll'))
      await new Promise(resolve => setTimeout(resolve, 5))
    })
    expect(list.children.length).toBeLessThanOrEqual(40)
    const row = list.querySelector<HTMLElement>('[data-row-index="98"]')!
    row.getBoundingClientRect = () => ({ height: 81 }) as DOMRect
    await act(async () => resize())
    expect(scroll.scrollTop).toBe(6025)
    await render(1999)
    expect(scroll.scrollTop).toBe(119621)
    expect(list.querySelector('[data-row-index="1999"]')).toBeTruthy()
    await render(0)
    expect(scroll.scrollTop).toBe(0)
    await render(5, items.slice(0, 6))
    expect(list.children.length).toBe(6)
    await render(5, items, false)
    expect(list.children.length).toBe(0)
    await render(1999, items)
    expect(list.querySelector('[data-row-index="1999"]')).toBeTruthy()
    await render(2000, [...items, 2000])
    expect(list.querySelector('[data-row-index="2000"]')).toBeTruthy()
    expect(list.children.length).toBeLessThanOrEqual(40)
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})

it('measures rows when the list mounts together with its scroll container', async () => {
  const { document, window } = parseHTML('<html><body><div></div></body></html>')
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  let resize = () => {}
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback }
    observe() {}
    disconnect() {}
  })
  const create = document.createElement.bind(document)
  document.createElement = ((tag: string) => Object.defineProperties(create(tag), {
    scrollTop: { value: 0, writable: true }, clientHeight: { value: 400 }, clientWidth: { value: 360 },
    getBoundingClientRect: { value: () => ({ top: 0, height: 82 }) },
  })) as typeof document.createElement
  // The parent's ref is attached after the list's own layout effects.
  function Rail() {
    const scrollRef = useRef<HTMLDivElement>(null)
    return createElement('section', { ref: scrollRef }, createElement(VirtualList<number>, {
      items: ROWS, selectedIndex: 9, scrollRef, estimateItemHeight: 76, measurementKey: 'zh', getKey: item => item, renderRow: String,
    }))
  }
  const root = createRoot(document.querySelector('div')!)
  try {
    await act(async () => root.render(createElement(Rail)))
    await act(async () => resize())
    expect(document.querySelector<HTMLElement>('[data-row-index="1"]')!.style.top).toBe('82px')
    // Measuring late must not move the position the page has just restored.
    expect(document.querySelector('section')!.scrollTop).toBe(0)
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
