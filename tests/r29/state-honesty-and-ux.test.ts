import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createWelcomeProgress } from '@/lib/welcome-progress'
import { readerTopicHeat, sourceHealthState, topicHeatScore } from '@/core/r29-source-metrics'
import { HistoryGuideCard } from '@/components/pulse/HistoryGuideCard'
import { LocaleNetworkNotice } from '@/components/shell/LocaleNetworkNotice'
import { StabilityBanner } from '@/app/components/StabilityBanner'
const environment = vi.hoisted(() => ({ locale: 'zh-CN', fault: '' }))
vi.mock('@/platform/stability', () => ({ stability: { state: () => ({ fault: environment.fault }) } }))
vi.mock('@/i18n/useI18n', () => ({ useI18n: () => ({ locale: environment.locale, t: (key: string) => key }) }))
beforeEach(() => {
  vi.stubGlobal('sessionStorage', { getItem: () => null })
  environment.fault = ''
  environment.locale = 'zh-CN'
})
function firstScreen(networkMode: 'cn-direct' | 'global' = 'cn-direct') {
  return renderToStaticMarkup(createElement(StabilityBanner, { fallback: createElement(LocaleNetworkNotice,
    {networkMode, fallback: createElement('div', {'data-test-quick-setup': ''})}) }))
}
describe('R29 onboarding', () => {
  it('renders only the stability warning over foreign-language guidance and presets', () => {
    environment.locale = 'ja-JP'; environment.fault = 'storage'
    const html = firstScreen()
    expect(html).toContain('data-stability-banner')
    expect(html).not.toContain('data-locale-network-notice')
    expect(html).not.toContain('data-test-quick-setup')
  })
  it('shows locale guidance only when relevant; it replaces, never overlays, setup', () => {
    environment.locale = 'ko-KR'
    expect(firstScreen()).toContain('data-locale-network-notice')
    expect(firstScreen()).not.toContain('data-test-quick-setup')
    expect(firstScreen('global')).toContain('data-test-quick-setup')
    environment.locale = 'zh-CN'
    expect(firstScreen()).toContain('data-test-quick-setup')
  })
  it('two distinct article reads collapse once; reopening is explicit and does not replay the cold start', () => {
    const persist = vi.fn(), changed = vi.fn(), state = createWelcomeProgress(false, persist)
    const unsubscribe = state.subscribe(changed)
    state.article(''); state.article('https://example.test/1'); state.article('https://example.test/1?utm_source=share')
    expect(state.snapshot()).toBe('auto')
    state.article('https://example.test/2')
    expect(state.snapshot()).toBe('collapsed')
    expect(persist).toHaveBeenCalledOnce(); expect(persist.mock.calls[0]).toEqual([])
    state.reopen(); expect(state.snapshot()).toBe('opened')
    state.navigate(); expect(state.snapshot()).toBe('collapsed')
    expect(persist).toHaveBeenCalledOnce(); expect(changed).toHaveBeenCalledTimes(3)
    unsubscribe(); state.reopen(); expect(changed).toHaveBeenCalledTimes(3)
  })
  it('a real navigation can complete setup without any reads; restart respects just the flag', () => {
    const save = vi.fn(); const state = createWelcomeProgress(false, save)
    state.navigate(); state.navigate(); expect(save).toHaveBeenCalledOnce()
    const reopened = createWelcomeProgress(true, save)
    reopened.article('https://example.test/3'); expect(reopened.snapshot()).toBe('collapsed')
    reopened.reopen(); reopened.skip(); expect(reopened.snapshot()).toBe('collapsed')
  })
})
describe('R29 simple source and article metrics', () => {
  it('waits for data and never claims every enabled source is healthy while some are unknown', () => {
    expect(sourceHealthState(0,0,0)).toBe('waiting'); expect(sourceHealthState(3,0,0)).toBe('waiting')
    expect(sourceHealthState(3,1,1)).toBe('partial'); expect(sourceHealthState(3,3,0)).toBe('unavailable')
    expect(sourceHealthState(3,3,3)).toBe('all')
  })
  it('uses one 0–100 topic scale and never attributes the active tab heat to an unrelated article', () => {
    expect(topicHeatScore(NaN)).toBeUndefined(); expect(topicHeatScore(-1)).toBe(0)
    expect(topicHeatScore(150)).toBe(100)
    const topic = { heatIndex: 71.6, sourceUrls: ['https://example.test/story'] }
    expect(readerTopicHeat(topic.sourceUrls[0], topic)).toBe(72)
    expect(readerTopicHeat('https://example.test/other', topic)).toBeUndefined()
    expect(readerTopicHeat('https://example.test/other')).toBeUndefined()
  })
  it.each(['radar','trend','catchUp','entity'] as const)('renders a labeled next step for %s, not placeholder metrics', (kind) => {
    const html = renderToStaticMarkup(createElement(HistoryGuideCard, {kind, onAction: () => {}}))
    expect(html).toContain('r29.guide.' + kind); expect(html).toContain('r29.guide.openFront'); expect(html).toContain('<button')
    expect(html).not.toContain('<meter')
  })
})
