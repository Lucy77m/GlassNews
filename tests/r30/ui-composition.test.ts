import { act, createElement as h, type ComponentProps } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BilingualText } from '@/components/common/BilingualText'
import { SubfilterBar } from '@/components/common/SubfilterBar'
import { CustomRssSubscriptions } from '@/components/settings/sections/sources/CustomRssSubscriptions'
import { SourceKeywordFilters } from '@/components/settings/sections/sources/SourceKeywordFilters'
import { SourceProxySetting } from '@/components/settings/sections/sources/SourceProxySetting'
import { SidebarSourceStatus } from '@/components/shell/SidebarSourceStatus'
import type { SourceAdapterStatus } from '@/contracts/backend'
import type { TranslationBatchRequest, TranslationBatchResponse } from '@/contracts/translation'
import { translate } from '@/i18n'
import { resetTranslationStoreForTests, setSessionDisplayMode } from '@/lib/translation-store'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter, type PlatformAdapter } from '@/platform'
import { cloneDefaultSettings } from '@/settings/constants'
import { flushSettings, getSettingsSnapshot, updateSettings, useDesktopSettings } from '@/settings/store'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

const noop = () => {}
const locale = 'en-US'
const clickLabel = (key: Parameters<typeof translate>[1], vars?: Parameters<typeof translate>[2]) => translate(locale, key, vars)
let root: Root
let host: HTMLElement
let win: ReturnType<typeof parseHTML>['window']

function exactButton(label: string) {
  const result = Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
    .find((button) => button.textContent?.trim() === label || button.getAttribute('aria-label') === label)
  if (!result) throw new Error('Missing button: ' + label)
  return result
}

function dispatch(target: Element, type: string, data: object = {}) {
  const event = new win.Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, data)
  target.dispatchEvent(event)
}

async function input(label: string, value: string) {
  const target = host.querySelector<HTMLInputElement>('input[aria-label="' + label + '"]')!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(target, value)
    dispatch(target, 'input')
  })
  return target
}

beforeEach(async () => {
  vi.useFakeTimers()
  const { document, window } = parseHTML('<html><body><div id="root"></div></body></html>')
  win = window
  Object.defineProperty(document, 'oninput', { value: null })
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  for (const name of ['Event', 'Element', 'Node', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLFieldSetElement', 'HTMLFormElement', 'MutationObserver']) {
    vi.stubGlobal(name, (window as unknown as Record<string, unknown>)[name])
  }
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => fn(16), 16))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('This renderer fixture makes no network requests')))
  setPlatformAdapter(createBrowserPlatformAdapter())
  fixtureSystemUiLocale(locale)
  host = document.getElementById('root')!
  root = (await import('react-dom/client')).createRoot(host)
})

afterEach(async () => {
  try {
    await act(() => root.unmount())
    resetTranslationStoreForTests()
    await flushSettings()
  } finally {
    resetPlatformAdapter()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

describe('R30 renderer responsibility splits preserve behavior', () => {
  it('keeps translation opt-in, reveals cached lines by mode, and sends no work when toggling text', async () => {
    const translateBatch = vi.fn(async (request: TranslationBatchRequest): Promise<TranslationBatchResponse> => ({
      ok: true, engineTier: 'free', engineLabel: 'Free fixture',
      items: request.units.map((unit) => ({ unitId: unit.unitId, translatedText: '深夜天文台正式开放', detectedLang: 'en' })),
    }))
    const adapter = createBrowserPlatformAdapter()
    setPlatformAdapter({ ...adapter, translation: { ...adapter.translation, translateBatch } })
    const settings = cloneDefaultSettings()
    const onRead = vi.fn()
    const onParentClick = vi.fn()
    const props: ComponentProps<typeof BilingualText> = {
      unitId: 'fixture-one', fieldKind: 'quote', text: 'The new astronomy observatory opens at midnight tonight.',
      contextHeadline: 'Fixture headline', settings, variant: 'quote', quoteWrap: true,
      renderOriginal: (text) => h('em', null, text), renderTranslated: (text) => h('strong', null, text),
    }

    await act(() => {
      setSessionDisplayMode('original')
      root.render(h('div', { onClick: onParentClick }, h(BilingualText, props)))
    })
    expect(translateBatch).not.toHaveBeenCalled()
    await act(async () => exactButton(clickLabel('common.translate')).click())
    expect(translateBatch).toHaveBeenCalledOnce()
    expect(translateBatch.mock.calls[0]?.[0].units[0]).toMatchObject({
      unitId: 'fixture-one', fieldKind: 'quote', contextHeadline: 'Fixture headline',
    })
    expect(onParentClick).not.toHaveBeenCalled()
    expect(host.querySelector('[data-bilingual-role=original] em')?.textContent).toContain(props.text)
    expect(host.querySelector('[data-bilingual-role=translated]')).toBeNull()

    await act(() => exactButton(clickLabel('common.showTranslation')).click())
    expect(host.querySelector('[data-bilingual-role=translated] strong')?.textContent).toContain('深夜天文台正式开放')
    expect(host.querySelector('[data-bilingual-role=original]')).toBeNull()
    await act(() => exactButton(clickLabel('common.onlyReadTheOriginalText')).click())
    expect(host.querySelector('[data-bilingual-role=translated]')).toBeNull()

    await act(() => setSessionDisplayMode('translated'))
    expect(host.querySelector('[data-bilingual-role=original]')).toBeNull()
    await act(() => exactButton(clickLabel('common.viewOriginalText')).click())
    expect(host.querySelector('[data-bilingual-role=original] em')?.textContent).toContain(props.text)
    expect(translateBatch).toHaveBeenCalledOnce()

    await act(() => {
      setSessionDisplayMode('bilingual')
      root.render(h(BilingualText, { ...props, inline: true, onRead }))
    })
    expect(host.querySelector('button')?.textContent).toContain('深夜天文台正式开放')
    expect(host.querySelector('button span')?.textContent).toBe(props.text)
    await act(() => host.querySelector('button')!.click())
    expect(onRead).toHaveBeenCalledOnce()
    expect(translateBatch).toHaveBeenCalledOnce()
  })

  it('keeps the subfilter’s real scrollbar controls, prevents drag selection, and allows key activation', async () => {
    const select = vi.fn()
    const props: ComponentProps<typeof SubfilterBar> = {
      category: 'ai', items: [{ id: 'fixture', label: 'Fixture', count: 3 }], topics: [], hidden: [],
      active: 'all', total: 3, onSelect: select, onHide: noop, onRestore: noop,
      onCreate: noop, getTopicActions: () => [],
    }
    await act(() => root.render(h(SubfilterBar, props)))
    const scroller = host.querySelector<HTMLDivElement>('.gn-subfilters')!
    const label = scroller.querySelector<HTMLButtonElement>('[data-subfilter-id=fixture]')!
    const reveal = vi.fn()
    const captured = new Set<number>()
    Object.defineProperties(scroller, {
      scrollLeft: { configurable: true, writable: true, value: 0 },
      clientWidth: { configurable: true, value: 200 },
      scrollWidth: { configurable: true, value: 800 },
    })
    Object.assign(scroller, {
      setPointerCapture: (id: number) => captured.add(id),
      hasPointerCapture: (id: number) => captured.has(id),
      releasePointerCapture: (id: number) => captured.delete(id),
    })
    Object.assign(label, { scrollIntoView: reveal })
    await act(async () => {
      dispatch(scroller, 'scroll')
      await vi.advanceTimersByTimeAsync(35)
    })

    const rail = host.querySelector<HTMLDivElement>('[role=scrollbar]')!
    expect(rail.getAttribute('aria-controls')).toBe(scroller.id)
    expect(rail.getAttribute('aria-valuemax')).toBe('600')
    await act(() => dispatch(rail, 'keydown', { key: 'End' }))
    expect(scroller.scrollLeft).toBe(600)
    await act(() => dispatch(rail, 'keydown', { key: 'Home' }))
    expect(scroller.scrollLeft).toBe(0)

    const pointer = { pointerId: 1, button: 0, isPrimary: true, clientY: 10 }
    await act(() => {
      dispatch(label, 'pointerdown', { ...pointer, clientX: 42 })
      dispatch(scroller, 'pointermove', { ...pointer, clientX: 18 })
      dispatch(scroller, 'pointerup', { ...pointer, clientX: 18 })
      dispatch(label, 'click', { detail: 1 })
    })
    expect(scroller.scrollLeft).toBe(24)
    expect(captured.size).toBe(0)
    expect(select).not.toHaveBeenCalled()
    await act(() => dispatch(label, 'click', { detail: 0 }))
    expect(select).toHaveBeenCalledExactlyOnceWith('fixture')
    expect(reveal).toHaveBeenCalledWith(expect.objectContaining({ block: 'nearest', inline: 'nearest' }))

    await act(() => host.querySelector<HTMLButtonElement>('button[aria-expanded=false]')!.click())
    expect(scroller.getAttribute('data-expanded')).toBe('true')
    expect(host.querySelector('[role=scrollbar]')).toBeNull()
    await act(() => root.render(h(SubfilterBar, { ...props, category: 'culture' })))
    expect(scroller.hasAttribute('data-expanded')).toBe(false)
    expect(host.querySelector('[role=scrollbar]')).not.toBeNull()
  })

  it('keeps keyword, custom-feed, and proxy settings tied to their own real controls', async () => {
    const base = createBrowserPlatformAdapter()
    setPlatformAdapter({ ...base, runtime: 'electron' } as PlatformAdapter)
    const previous = getSettingsSnapshot().settings
    const url = 'https://example.org/w5-custom.xml'
    const initial = cloneDefaultSettings()
    const onProbe = vi.fn()
    const onSyncFeeds = vi.fn()
    function Fixture() {
      const settings = useDesktopSettings().settings
      const { sources } = settings
      return h('div', null,
        h(SourceKeywordFilters, { sources }),
        h(SourceProxySetting, { customProxyUrl: sources.customProxyUrl }),
        h(CustomRssSubscriptions, { sources, onSyncFeeds, syncingFeeds: false, syncStatuses: [], onProbe, probing: false }))
    }
    await act(() => {
      updateSettings(() => ({
        ...initial,
        sources: { ...initial.sources, customRssUrls: [url], customProxyUrl: 'http://127.0.0.1:8010' },
      }))
      root.render(h(Fixture))
    })
    try {
      expect(host.querySelector('[data-settings-anchor=sources-keywords]')).not.toBeNull()
      expect(host.querySelector('[data-settings-anchor=sources-custom]')?.textContent).toContain(url)
      const proxy = host.querySelector<HTMLInputElement>('input[aria-label="' + clickLabel('settings.optionalLocalProxyAddress') + '"]')!
      expect(proxy.value).toBe('http://127.0.0.1:8010')
      await input(clickLabel('settings.optionalLocalProxyAddress'), 'http://127.0.0.1:8011')
      expect(proxy.value).toBe('http://127.0.0.1:8011')
      expect(getSettingsSnapshot().settings.sources.customProxyUrl).toBe('http://127.0.0.1:8010')
      await act(() => updateSettings((current) => ({
        ...current, sources: { ...current.sources, customProxyUrl: 'http://127.0.0.1:8012' },
      })))
      expect(proxy.value).toBe('http://127.0.0.1:8012')

      const muted = await input(clickLabel('settings.addBlockingWords'), ' QUIET ')
      await act(() => dispatch(muted, 'keydown', { key: 'Enter' }))
      expect(getSettingsSnapshot().settings.sources.mutedKeywords).toEqual(['QUIET'])
      expect(getSettingsSnapshot().settings.sources.boostKeywords).toEqual([])
      await act(() => exactButton(clickLabel('settings.removeBlockWord', { kw: 'QUIET' })).click())
      expect(getSettingsSnapshot().settings.sources.mutedKeywords).toEqual([])

      await act(() => exactButton(clickLabel('settings.speedTest') + url).click())
      expect(onProbe).toHaveBeenCalledExactlyOnceWith(url)
      await act(() => exactButton(clickLabel('settings.syncRss')).click())
      expect(onSyncFeeds).toHaveBeenCalledOnce()
      await act(() => exactButton(clickLabel('settings.enableSubscription') + url).click())
      expect(getSettingsSnapshot().settings.sources.disabledCustomRssUrls).toEqual([url])
      await act(() => exactButton(clickLabel('settings.removeSubscription', { url })).click())
      expect(getSettingsSnapshot().settings.sources.customRssUrls).toEqual([url])
      await act(() => exactButton(clickLabel('settings.confirmRemoval2')).click())
      expect(getSettingsSnapshot().settings.sources.customRssUrls).toEqual([])
      expect(getSettingsSnapshot().settings.sources.disabledCustomRssUrls).toEqual([])
      expect(exactButton(clickLabel('settings.syncRss')).disabled).toBe(true)
    } finally {
      await act(() => updateSettings(() => previous))
    }
  })

  it('keeps sidebar source health honest and the network switch separate from opening settings', async () => {
    const onOpenSourcesSettings = vi.fn()
    const onToggleNetworkMode = vi.fn()
    const prior = new Date('2026-12-21T10:00:00Z').toISOString()
    const healthy: SourceAdapterStatus = {
      adapterId: 'weibo', enabled: true, label: 'Fixture adapter', networkTier: 'cn-direct', defaultCategory: 'hot',
      hasFullText: false, itemCount: 3, consecutiveFailures: 0, lastSyncedAt: prior, lastSuccessAt: prior,
    }
    const props: ComponentProps<typeof SidebarSourceStatus> = {
      collapsed: false, probe: null, adapterStatuses: [healthy, { ...healthy, adapterId: 'zhihu', enabled: false }],
      onOpenSourcesSettings, onToggleNetworkMode,
    }
    const modeLabel = clickLabel('common.domesticDirectConnection')
    await act(() => root.render(h(SidebarSourceStatus, props)))
    const health = exactButton(clickLabel('common.sourceHealthStatusClickTo', {
      modeLabel, sourceHealthSummary: clickLabel('r29.health.all'),
    }))
    expect(health.title).toContain(clickLabel('r29.health.detail', { ok: 1, total: 1 }))
    await act(() => health.click())
    expect(onOpenSourcesSettings).toHaveBeenCalledOnce()
    expect(onToggleNetworkMode).not.toHaveBeenCalled()
    const toggleLabel = clickLabel('common.switchNetworkModeCurrently', { modeLabel })
    await act(() => exactButton(toggleLabel).click())
    expect(onToggleNetworkMode).toHaveBeenCalledOnce()
    await act(() => root.render(h(SidebarSourceStatus, { ...props, syncing: true })))
    expect(exactButton(toggleLabel).disabled).toBe(true)
    await act(() => root.render(h(SidebarSourceStatus, { ...props, collapsed: true })))
    expect(host.querySelectorAll('button')).toHaveLength(1)
    await act(() => host.querySelector('button')!.click())
    expect(onOpenSourcesSettings).toHaveBeenCalledTimes(2)
  })
})
