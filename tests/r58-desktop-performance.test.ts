import { createElement, act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ListTitleText } from '@/components/common/BilingualText'
import { VirtualList } from '@/components/common/VirtualList'
import type { TranslationBatchRequest, TranslationBatchResponse, TranslationUnitInput } from '@/contracts/translation'
import { decodeDisplayEntities } from '@/lib/editorial-display'
import * as language from '@/lib/translation-lang'
import {
  computeKeyForSettings, resetTranslationStoreForTests, resolveTranslationEntry, setSessionDisplayMode,
  translateUnits, useTranslationKeySnapshot,
} from '@/lib/translation-store'
import { useVisibleTitleTranslation } from '@/lib/use-visible-title-translation'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter } from '@/platform'
import { applySettingsToDocument } from '@/settings/apply'
import { cloneDefaultSettings, migrateSettings } from '@/settings/defaults'
import { parseFeedXml } from '../electron/backend/feed-parser'

const unit = (label: string): TranslationUnitInput => ({
  unitId: label, text: 'The editor reports on the international music festival ' + label, fieldKind: 'title',
})
const success = (request: TranslationBatchRequest): TranslationBatchResponse => ({
  ok: true, engineTier: 'free', engineLabel: '免费直译 · Edge',
  items: request.units.map(({ unitId }) => ({ unitId, translatedText: '音乐节报道' + unitId })),
})

let root: ReturnType<typeof createRoot> | undefined

function mount() {
  const { document, window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  const host = document.querySelector('#root')!
  root = createRoot(host)
  return host
}

function install(translateBatch = vi.fn(async (request: TranslationBatchRequest) => success(request))) {
  const adapter = createBrowserPlatformAdapter()
  setPlatformAdapter({
    ...adapter,
    translation: { ...adapter.translation, loadCache: async () => null, saveCache: async () => {}, translateBatch },
  })
  return translateBatch
}

describe('R5.8 desktop virtualization and translation', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(async () => {
    if (root) await act(() => root?.unmount())
    root = undefined
    resetTranslationStoreForTests()
    resetPlatformAdapter()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('keeps at most visible rows plus overscan and updates the range on scrolling', async () => {
    const host = mount()
    const items = Array.from({ length: 2000 }, (_, index) => index)
    const onVisibleRangeChange = vi.fn()
    function Fixture({ selectedIndex }: { selectedIndex?: number }) {
      const scrollRef = useRef<HTMLDivElement>(null)
      return createElement('div', { ref: scrollRef }, createElement(VirtualList<number>, {
        items, scrollRef, estimateItemHeight: 50, selectedIndex, getKey: (item) => item,
        renderRow: (item) => String(item), onVisibleRangeChange,
      }))
    }
    await act(async () => root!.render(createElement(Fixture)))
    expect(host.querySelectorAll('[data-virtual-row]')).toHaveLength(20)

    const scroll = host.firstElementChild as HTMLDivElement
    Object.defineProperty(scroll, 'clientHeight', { value: 400 })
    Object.defineProperty(scroll, 'scrollTop', { value: 5000, writable: true })
    const list = host.querySelector('[data-virtual-list]') as HTMLDivElement
    list.getBoundingClientRect = () => ({ top: -scroll.scrollTop }) as DOMRect
    const scrollEvent = new window.Event('scroll')
    await act(async () => {
      scroll.dispatchEvent(scrollEvent)
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(onVisibleRangeChange).toHaveBeenLastCalledWith({ start: 100, end: 107 })
    expect(host.querySelectorAll('[data-virtual-row]')).toHaveLength(20)

    await act(async () => root!.render(createElement(Fixture, { selectedIndex: 1900 })))
    expect(scroll.scrollTop).toBe(94_650)
  })

  it('memoizes glossary work and updates only the matching title subscriber', async () => {
    const host = mount()
    install()
    const settings = cloneDefaultSettings()
    settings.translation.customGlossary = 'festival=音乐节'
    const memo = vi.spyOn(language, 'mergeGlossaryEntries')
    computeKeyForSettings(unit('A').text, settings)
    computeKeyForSettings(unit('B').text, settings)
    expect(memo).toHaveBeenCalledTimes(1)
    const renders = vi.fn()
    function Observer({ label }: { label: string }) {
      useTranslationKeySnapshot(unit(label).text, settings, false, false)
      renders(label)
      return createElement(ListTitleText, { text: unit(label).text, settings })
    }
    await act(async () => root!.render([createElement(Observer, { label: 'A', key: 'A' }), createElement(Observer, { label: 'B', key: 'B' })]))
    renders.mockClear()
    await act(async () => { await translateUnits([unit('A')], settings) })
    expect(renders.mock.calls).toEqual([['A']])
    const first = host.querySelector('[data-list-title]')!
    expect(first.textContent).toBe('音乐节报道A')
    expect(first.getAttribute('title')).toBe(unit('A').text)
    await act(async () => setSessionDisplayMode('original'))
    expect(first.textContent).toBe(unit('A').text)
    expect(first.hasAttribute('title')).toBe(false)
  })

  it('prioritizes manual work, preserves finished requests and cools down only low priority for 45 seconds', async () => {
    const settings = cloneDefaultSettings()
    let release!: () => void
    let started!: () => void
    const firstStarted = new Promise<void>((resolve) => { started = resolve })
    const hold = new Promise<void>((resolve) => { release = resolve })
    const translate = install(vi.fn(async (request: TranslationBatchRequest) => {
      if (request.units[0]?.unitId === 'hold') { started(); await hold }
      if (request.units[0]?.unitId === '429') return { ok: false, errorCode: 'rate_limited', message: '429' }
      return success(request)
    }))
    const controller = new AbortController()
    const inFlight = translateUnits([unit('hold')], settings, { priority: 'low', signal: controller.signal })
    await firstStarted
    const low = translateUnits([unit('429')], settings, { priority: 'low' })
    const high = translateUnits([unit('manual')], settings)
    controller.abort()
    release()
    await Promise.all([inFlight, low, high])
    expect(translate.mock.calls.map(([request]) => request.units[0]?.unitId)).toEqual(['hold', 'manual', '429'])
    expect(resolveTranslationEntry(unit('hold').text, settings)).not.toBeNull()
    await translateUnits([unit('cooling')], settings, { priority: 'low' })
    expect(translate).toHaveBeenCalledTimes(3)
    await translateUnits([unit('still-manual')], settings)
    await vi.advanceTimersByTimeAsync(45_000)
    await translateUnits([unit('resumed')], settings, { priority: 'low' })
    expect(translate).toHaveBeenCalledTimes(5)
  })

  it('debounces the latest viewport and batches at most ten, only with free auto-translation enabled', async () => {
    mount()
    const translate = install()
    const items = Array.from({ length: 60 }, (_, index) => unit(String(index)))
    const getTitle = (item: TranslationUnitInput) => item.text
    const base = cloneDefaultSettings()
    function Fixture({ start, settings }: { start: number; settings: typeof base }) {
      useVisibleTitleTranslation(items, { start, end: start + 5 }, settings, getTitle)
      return null
    }
    const render = async (start: number, settings = base) => act(async () => {
      root!.render(createElement(Fixture, { start, settings }))
    })
    const advance = async (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
    await render(0, { ...base, desktop: { ...base.desktop, lowLoadMode: true } })
    await advance(200)
    expect(translate).not.toHaveBeenCalled()
    await render(0)
    await advance(100)
    await render(20)
    await advance(179)
    expect(translate).not.toHaveBeenCalled()
    await advance(1)
    expect(translate.mock.calls.map(([request]) => request.units.length)).toEqual([10, 6])
    expect(translate.mock.calls[0]?.[0].units[0]?.text).toBe(items[20]?.text)

    for (const patch of [{ engine: 'byok-llm' }, { engine: 'deepl' }, { autoTranslateListTitles: false }, { displayMode: 'original' }] as const) {
      await render(40, { ...base, translation: { ...base.translation, ...patch } })
      await advance(200)
    }
    expect(translate).toHaveBeenCalledTimes(2)
    expect(migrateSettings({ translation: { engine: 'free-direct' } }).translation.autoTranslateListTitles).toBe(true)
  })

  it('writes HTML appearance attributes once for identical visual settings', () => {
    const { document, window } = parseHTML('<html></html>')
    const mutations: MutationRecord[] = []
    const observer = new window.MutationObserver((records) => mutations.push(...records))
    observer.observe(document.documentElement, { attributes: true })
    const settings = cloneDefaultSettings()
    applySettingsToDocument(settings, document as unknown as Document)
    const first = observer.takeRecords()
    expect(first.length).toBeGreaterThan(0)
    applySettingsToDocument(settings, document as unknown as Document)
    expect(observer.takeRecords()).toHaveLength(0)
    expect(mutations).toHaveLength(0)
    observer.disconnect()
  })

  it('decodes historical and freshly parsed entities, including astral code points', () => {
    const encoded = 'An editor&rsquo;s note&hellip; &mdash; &#8230; &#x1f680; &bull; &middot; &ndash;'
    const expected = "An editor's note… — … 🚀 • · –"
    expect(decodeDisplayEntities(encoded)).toBe(expected)
    expect(decodeDisplayEntities('&#x110000; &#xD800; &unknown;')).toBe('&#x110000; &#xD800; &unknown;')
    expect(parseFeedXml('<rss><channel><item><title>' + encoded + '</title><link>https://example.org/story</link></item></channel></rss>')[0]?.title).toBe(expected)
  })
})
