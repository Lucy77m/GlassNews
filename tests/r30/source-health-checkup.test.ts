import { act, createElement as h } from 'react'
import { parseHTML } from 'linkedom'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackendSyncStatus, SourceAdapterStatus } from '@/contracts/backend'
import type { SourceHealthProbeResult } from '@/contracts/r9'
import { buildSyncAllOptionsFromSettings } from '@/contracts/sync-options'
import { SOURCE_PACKS } from '@/contracts/source-packs'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { cloneDefaultSettings } from '@/settings/constants'
import { flushSettings, getSettingsSnapshot, updateSettings, useDesktopSettings } from '@/settings/store'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter, type PlatformAdapter } from '@/platform'
import { sourceUrlKey } from '@/lib/source-url-key'
import { requestConfirm } from '@/lib/confirm-store'
import { SourceHealthCheckupPanel, SourceHealthDetails, useSourceHealth } from '@/components/settings/sections/sources/SourceHealthCheckupPanel'
import { buildProbeRequest } from '@/components/settings/sections/sources/source-health-probe'
import {
  disableObservedRss, observedSourceRows, summarizeObservedSources,
} from '@/components/settings/sections/sources/source-health-insights'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

vi.mock('@/lib/confirm-store', async (original) => ({ ...await original<object>(), requestConfirm: vi.fn(async () => false) }))

const now = Date.parse('2026-12-21T15:00:00Z')
const delayed = new Date(now + 15 * 60_000).toISOString()
const expired = new Date(now - 1).toISOString()
const pack = SOURCE_PACKS.find((entry) => entry.networkMode === 'cn-direct' && entry.feeds.length > 0)!
const packFeed = pack.feeds[0]!
const globalPack = SOURCE_PACKS.find((entry) => entry.networkMode === 'global' && entry.feeds.length > 0)!
const otherGlobalFeed = globalPack.feeds[0]!
const feedA = packFeed.url
const feedAlias = feedA + '#fixture-alias'
const untouched = 'https://example.org/healthy.xml'
const separate = 'https://example.org/one-failure.xml'
const statusList: BackendSyncStatus[] = [
  { feedId: 'known-rss', url: feedA, consecutiveFailures: 3, lastError: 'timeout', errorKind: 'timeout',
    cooldownUntil: delayed, avgLatencyMs: 9130 },
  { feedId: 'separate-rss', url: separate, consecutiveFailures: 1, lastError: 'network failure', errorKind: 'network',
    cooldownUntil: expired, lastLatencyMs: 3100 },
  { feedId: 'untouched-rss', url: untouched, errorKind: 'not_modified', avgLatencyMs: 180 },
  { feedId: 'disabled-mode', url: otherGlobalFeed.url, consecutiveFailures: 5, lastError: 'not in scope',
    errorKind: 'http_5xx', cooldownUntil: delayed, avgLatencyMs: 20_000 },
]
const adapterList: SourceAdapterStatus[] = [
  { adapterId: 'weibo', enabled: true, label: 'Fixture Weibo', networkTier: 'cn-direct', defaultCategory: 'hot',
    hasFullText: false, itemCount: 0, consecutiveFailures: 4, lastError: '429', errorKind: 'http_429',
    cooldownUntil: delayed, avgLatencyMs: 6100 },
  { adapterId: 'zhihu', enabled: true, label: 'Fixture Zhihu', networkTier: 'cn-direct', defaultCategory: 'hot',
    hasFullText: false, itemCount: 1, consecutiveFailures: 0, lastLatencyMs: 3100 },
]

function exampleSources(): DesktopSettingsV1['sources'] {
  const defaults = cloneDefaultSettings().sources
  return {
    ...defaults, networkMode: 'cn-direct',
    enabledAdapters: { ...defaults.enabledAdapters, weibo: true, zhihu: true },
    enabledSourcePacks: { [pack.id]: true, [globalPack.id]: true },
    disabledPackSources: [],
    cnRssPresets: [{ id: 'fixture-cn-1', url: feedA, label: 'Exact RSS', enabled: true, category: 'tech' }],
    globalRssPresets: [{ id: 'fixture-global-1', url: feedA, label: 'Inactive copy', enabled: true, category: 'tech' }],
    customRssUrls: [feedAlias, separate, untouched],
    disabledCustomRssUrls: [],
    sourceProxyModes: { weibo: 'proxy', [sourceUrlKey(feedA)]: 'direct' },
  }
}

describe('R30 source health view from actual settings membership and telemetry', () => {
  it('counts each enabled source once, ranks measurements and separates the underlying reasons', () => {
    const rows = observedSourceRows(buildSyncAllOptionsFromSettings({ sources: exampleSources() }), adapterList, statusList)
    const decoded = summarizeObservedSources(rows, now)
    expect(decoded.counts.cooldown).toBe(2)
    expect(decoded.retryCount).toBe(3)
    expect(decoded.cooling).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: 'Exact RSS', minutes: 15 }),
      expect.objectContaining({ label: 'Fixture Weibo', minutes: 15 }),
    ]))
    expect(decoded.failures).toEqual([['http_429', 1], ['network', 1], ['timeout', 1]])
    expect(decoded.slowest.map((entry) => entry.latencyMs)).toEqual([9130, 6100, 3100])
    expect(decoded.repeatedlyFailingRss).toEqual(new Set([sourceUrlKey(feedA)]))
    const atBoundary = summarizeObservedSources(rows, Date.parse(delayed))
    expect(atBoundary.counts.cooldown).toBe(0)
    expect(atBoundary.retryCount).toBe(3)
  })

  it('only disables the exact currently enabled RSS memberships, including the matching source pack feed', () => {
    const sources = exampleSources()
    const changed = disableObservedRss(sources, new Set([sourceUrlKey(feedA), sourceUrlKey(otherGlobalFeed.url)]))
    expect(changed.changed).toBe(1)
    expect(changed.sources.cnRssPresets[0].enabled).toBe(false)
    expect(changed.sources.disabledCustomRssUrls).toEqual([feedAlias])
    expect(changed.sources.disabledPackSources).toEqual([packFeed.id])
    expect(changed.sources.globalRssPresets).toBe(sources.globalRssPresets)
    expect(changed.sources.enabledAdapters).toBe(sources.enabledAdapters)
    expect(changed.sources.enabledSourcePacks).toBe(sources.enabledSourcePacks)
    expect(changed.sources.sourceProxyModes).toBe(sources.sourceProxyModes)
    expect(changed.sources.customRssUrls).toBe(sources.customRssUrls)
    const remaining = buildSyncAllOptionsFromSettings(changed)
    expect([...(remaining.cnRssFeeds ?? []).map((feed) => feed.url), ...(remaining.customRssUrls ?? [])].map(sourceUrlKey))
      .not.toContain(sourceUrlKey(feedA))
  })

  it('keeps unmeasured and unclassified signals honest and sends bypass only for explicit retries', () => {
    const sources = exampleSources()
    const lists = buildSyncAllOptionsFromSettings({ sources })
    const rows = observedSourceRows({ enabledAdapterIds: ['weibo'], customRssUrls: [feedA] }, [],
      [{ feedId: 'unknown-error', url: feedA, consecutiveFailures: 1, errorKind: 'ok' }])
    const model = summarizeObservedSources(rows, now)
    expect(model.failures).toEqual([['unknown', 1]])
    expect(model.slowest).toEqual([])
    expect(model.counts).toMatchObject({ idle: 1, failing: 1 })
    const generic = buildProbeRequest({ scope: 'enabled' }, sources, lists)
    expect(generic.bypassCooldown).toBeUndefined()
    expect(buildProbeRequest({ scope: 'failed-only' }, sources, lists)).toMatchObject({ scope: 'failed-only', bypassCooldown: true })
    expect(buildProbeRequest({ scope: 'single', targetType: 'rss', feedUrl: feedA }, sources, lists))
      .toMatchObject({ scope: 'single', bypassCooldown: true, feedUrl: feedA })
    expect(generic).not.toHaveProperty('sourceRouting')
  })
})

describe('R30 health panel interactions on isolated DOM and platform fixture', () => {
  const nodeBackend = createBrowserPlatformAdapter()
  const fixtureProbe = vi.fn<typeof nodeBackend.backend.probeSources>()
  const refresh = vi.fn(async () => {})
  const toast = vi.fn()
  let root: Root
  let host: HTMLElement
  let unmounted = false

  function Panel({ badges = false }: { badges?: boolean }) {
    const { settings } = useDesktopSettings()
    const data = useSourceHealth({
      sources: settings.sources, adapterStatuses: adapterList, syncStatuses: statusList,
      onToast: toast, onRefresh: refresh,
    })
    return h('div', null,
      h(SourceHealthCheckupPanel, {
        health: data.health, probing: data.probing, canProbe: data.canProbe, failedCount: data.failedCount,
        onProbe: data.runProbe, onDisableFailures: data.disableFailures,
      }),
      badges ? h('div', null, h(SourceHealthDetails, { status: adapterList[0] }), h(SourceHealthDetails, { status: statusList[0] })) : null,
    )
  }

  const textButton = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
    button.textContent?.includes(text))!
  const group = (value: string) => host.querySelector('[data-health-group="' + value + '"]')!

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const { document, window } = parseHTML('<html><body><div id="root"></div></body></html>')
    Object.defineProperty(document, 'oninput', { value: null })
    vi.stubGlobal('document', document)
    vi.stubGlobal('window', window)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    for (const name of ['Element', 'Node', 'HTMLElement', 'HTMLButtonElement', 'MutationObserver', 'HTMLIFrameElement']) {
      vi.stubGlobal(name, (window as unknown as Record<string, unknown>)[name] ?? class {})
    }
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Error('No network in panel fixture')))
    const browser = createBrowserPlatformAdapter()
    const adapter: PlatformAdapter = {
      ...browser, runtime: 'electron', backend: { ...browser.backend, probeSources: fixtureProbe.mockReset() },
    }
    setPlatformAdapter(adapter)
    fixtureSystemUiLocale('zh-CN')
    updateSettings((previous) => ({
      ...previous, appearance: { ...previous.appearance, language: 'zh-CN' }, sources: exampleSources(),
    }))
    refresh.mockClear()
    toast.mockClear()
    host = document.getElementById('root')!
    root = (await import('react-dom/client')).createRoot(host)
    unmounted = false
  })

  afterEach(async () => {
    if (!unmounted) await act(() => root.unmount())
    await flushSettings()
    resetPlatformAdapter()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('renders cooling rows without probing on mount, and only changes failed RSS on a confirmed click', async () => {
    await act(() => root.render(h(Panel)))
    expect(group('cooling').textContent).toContain('Exact RSS')
    expect(group('cooling').textContent).toContain('Fixture Weibo')
    expect(group('slowest').querySelectorAll('li')).toHaveLength(3)
    expect(group('failures').textContent).toContain('429')
    expect(host.querySelector('[data-glass-host]')).toBeNull()
    expect(fixtureProbe).not.toHaveBeenCalled()
    const disable = textButton('停用停更与连续失败的源（1）')
    expect(disable).toBeDefined()
    expect(getSettingsSnapshot().settings.sources.cnRssPresets[0].enabled).toBe(true)
    await act(async () => { disable.click() })
    expect(vi.mocked(requestConfirm).mock.calls[0][0].body).toContain('Exact RSS (连续失败)')
    expect(getSettingsSnapshot().settings.sources.cnRssPresets[0].enabled).toBe(true)
    vi.mocked(requestConfirm).mockResolvedValueOnce(true)
    await act(async () => { disable.click() })
    const saved = getSettingsSnapshot().settings.sources
    expect(saved.cnRssPresets[0].enabled).toBe(false)
    expect(saved.enabledAdapters.weibo).toBe(true)
    expect(saved.globalRssPresets[0].enabled).toBe(true)
    expect(saved.sourceProxyModes).toEqual(exampleSources().sourceProxyModes)
    expect(fixtureProbe).not.toHaveBeenCalled()
    expect(group('cooling').textContent).not.toContain('Exact RSS')
    expect(toast).toHaveBeenCalledOnce()
  })

  it('uses the real all-failed and single retry DTOs and refreshes observed status', async () => {
    const report: SourceHealthProbeResult = {
      probedAt: new Date(now).toISOString(),
      items: [{
        targetType: 'rss', id: 'failed', label: 'Exact RSS', url: feedA, errorKind: 'timeout',
        networkTier: 'cn-direct', ok: false, latencyMs: 9000, itemCount: 0, hint: 'Timing fixture',
      }],
      summary: { total: 1, healthy: 0, slow: 0, failing: 1, notModified: 0, avgLatencyMs: 9000 },
    }
    fixtureProbe.mockResolvedValue(report)
    await act(() => root.render(h(Panel)))
    await act(async () => { textButton('重试全部故障源').click() })
    expect(fixtureProbe).toHaveBeenCalledOnce()
    expect(fixtureProbe.mock.calls[0][0]).toMatchObject({ scope: 'failed-only', networkMode: 'cn-direct', bypassCooldown: true })
    expect(refresh).toHaveBeenCalledOnce()
    await act(async () => { textButton('单源复测').click() })
    expect(fixtureProbe.mock.calls[1][0]).toMatchObject({ scope: 'single', targetType: 'rss', feedUrl: feedA, bypassCooldown: true })
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(getSettingsSnapshot().settings.sources.sourceProxyModes).toEqual(exampleSources().sourceProxyModes)
  })

  it('does not present a skipped cooldown as a fresh probe or a measured latency', async () => {
    fixtureProbe.mockResolvedValue({
      probedAt: new Date(now).toISOString(),
      items: [{
        targetType: 'rss', id: 'cooling-rss', label: 'Exact RSS', url: feedA, errorKind: 'timeout',
        networkTier: 'cn-direct', ok: false, skipped: true, skippedReason: 'cooldown', latencyMs: 0, itemCount: 0, hint: 'Skipped',
      }],
      summary: { total: 1, healthy: 0, slow: 0, failing: 0, notModified: 0, avgLatencyMs: 0 },
    })
    await act(() => root.render(h(Panel)))
    await act(async () => { textButton('一键体检已启用源').click() })
    expect(fixtureProbe.mock.calls[0][0]).toMatchObject({ scope: 'enabled', networkMode: 'cn-direct' })
    expect(fixtureProbe.mock.calls[0][0]?.bypassCooldown).toBeUndefined()
    expect(host.querySelector('[data-health-metric="skipped"] dd')?.textContent).toBe('1')
    expect(host.querySelector('.gn-source-health-summary')?.textContent).not.toContain('平均耗时')
    expect(toast).toHaveBeenCalledWith('这些信源仍在退避，本次未发出探测请求', 'warning')
  })

  it('releases the shared cooldown clock on unmount and drops late request callbacks', async () => {
    let resolve!: (report: SourceHealthProbeResult) => void
    fixtureProbe.mockImplementation(() => new Promise((done) => { resolve = done }))
    const interval = vi.spyOn(globalThis, 'setInterval')
    const clear = vi.spyOn(globalThis, 'clearInterval')
    await act(() => root.render(h(Panel, { badges: true })))
    expect(interval.mock.calls.filter((call) => call[1] === 15_000)).toHaveLength(1)
    await act(async () => { textButton('重试全部故障源').click() })
    await act(() => root.unmount())
    unmounted = true
    expect(clear).toHaveBeenCalledOnce()
    await act(() => { resolve({
      probedAt: new Date(now).toISOString(), items: [],
      summary: { total: 0, healthy: 0, slow: 0, failing: 0, notModified: 0, avgLatencyMs: 0 },
    }) })
    expect(refresh).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
  })
})
