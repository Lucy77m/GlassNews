import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TopicCluster } from '@/contracts/glassnews'
import type { PlatformAdapter } from '@/platform'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

vi.mock('@/lib/workspace-store', () => ({ hydrateWorkspaceStore: async () => {} }))
vi.mock('@/lib/translation-store', () => ({ hydrateTranslationStore: async () => {} }))
vi.mock('@/settings/store', () => ({
  updateSettings: vi.fn(), useSettings: () => ({ settings: { appearance: { language: 'system' } } }),
}))
vi.mock('@/lib/toast-store', () => ({ showToast: vi.fn() }))
vi.mock('@/lib/welcome-progress', () => ({ welcomeProgress: { navigate: () => {} } }))
vi.mock('@/platform/stability', () => ({ inSafeMode: false }))

const NOW = '2026-12-21T10:00:00.000Z'
const oneLocalTopic: TopicCluster = {
  id: 'local', category: 'tech', headline: 'Cached fixture', neutralSummary: '', tags: [], heatIndex: 30,
  temperatureGapScore: 0, temperatureGapLabel: '', sparkline24h: [], cnStances: [], enStances: [], sources: [],
  updatedAt: NOW, hasDebate: false, hasSwarm: false,
}
const noop = () => {}

describe('R30 W4 renderer sync intent at the existing backend boundary', () => {
  let root: Root
  let host: HTMLElement
  let resetPlatform: () => void
  let nativeNotice: ((payload: { syncedAt?: string; trigger: 'tray' | 'interval'; totalImported: number; clusters: number }) => void) | undefined
  const syncAll = vi.fn<PlatformAdapter['backend']['syncAll']>()
  const listClusters = vi.fn<PlatformAdapter['backend']['listClusters']>()
  const syncAdapter = vi.fn<PlatformAdapter['backend']['syncAdapter']>()
  const syncFeeds = vi.fn<PlatformAdapter['backend']['syncFeeds']>()
  const intervalCallbacks = new Map<number, () => void>()

  beforeEach(async () => {
    const { document: doc, window: dom } = parseHTML('<html><body><div id="root"></div></body></html>')
    Object.defineProperty(doc, 'oninput', { value: null })
    vi.stubGlobal('window', dom)
    vi.stubGlobal('document', doc)
    for (const name of ['Element', 'HTMLElement', 'Node', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLIFrameElement']) {
      vi.stubGlobal(name, (dom as unknown as Record<string, unknown>)[name] ?? class {})
    }
    vi.stubGlobal('navigator', { userAgent: 'GlassNews W4 isolated mock' })
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Renderer intent tests perform no network requests')))
    let nextTimer = 0
    intervalCallbacks.clear()
    vi.stubGlobal('setInterval', vi.fn((callback: () => void) => {
      intervalCallbacks.set(++nextTimer, callback)
      return nextTimer
    }))
    vi.stubGlobal('clearInterval', (timer: number) => { intervalCallbacks.delete(timer) })
    fixtureSystemUiLocale('zh-CN')
    host = doc.getElementById('root')!
    root = (await import('react-dom/client')).createRoot(host)
    nativeNotice = undefined
    syncAll.mockReset().mockImplementation(async (options) => ({
      ok: true, syncedAt: NOW, networkMode: options?.networkMode ?? 'cn-direct',
      adapterResults: [], feedResults: [], totalImported: 0, clusters: 0,
    }))
    listClusters.mockReset()
    syncAdapter.mockReset()
    syncFeeds.mockReset().mockResolvedValue([])
  })

  afterEach(async () => {
    await act(async () => { root.unmount() })
    resetPlatform?.()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  async function mount({ warm, native = false, interval = 0 }: { warm: boolean; native?: boolean; interval?: 0 | 30 }) {
    const [platform, settingsStore, hook] = await Promise.all([
      import('@/platform'), import('@/settings/constants'), import('@/app/hooks/useBackendSync'),
    ])
    listClusters.mockResolvedValue(warm ? [oneLocalTopic] : [])
    const base = platform.createBrowserPlatformAdapter()
    const adapter: PlatformAdapter = {
      ...base,
      ...(native ? { runtime: 'electron', desktop: {
        platform: 'win32',
        onBackgroundSynced(callback: typeof nativeNotice) { nativeNotice = callback; return noop },
      } as unknown as PlatformAdapter['desktop'] } : {}),
      backend: {
        ...base.backend, listClusters, listFeeds: async () => [], getSyncStatus: async () => [],
        listAdapterStatuses: async () => [], syncAll, syncAdapter, syncFeeds,
      },
    }
    const settings = settingsStore.cloneDefaultSettings()
    settings.sources.refreshIntervalMin = interval
    settings.sources.customRssUrls = ['https://synthetic.example.test/only-local-fixture']
    platform.setPlatformAdapter(adapter)
    resetPlatform = platform.resetPlatformAdapter
    function Fixture() {
      const result = hook.useBackendSync({ settings, isCaptureWindow: false, view: 'realtime' })
      return createElement('div', null,
        createElement('button', { id: 'refresh', onClick: () => void result.syncAllSources() }, 'Refresh'),
        createElement('button', { id: 'global', onClick: () => result.handleSwitchNetworkMode('global') }, 'Network mode'),
        createElement('button', { id: 'retry', onClick: () => void result.syncSingleAdapter('hn') }, 'Retry source'),
        createElement('button', { id: 'feeds', onClick: () => void result.syncConfiguredFeeds() }, 'Refresh subscriptions'),
      )
    }
    await act(async () => { root.render(createElement(Fixture)) })
  }

  async function click(id: string) {
    await act(async () => { host.querySelector<HTMLButtonElement>('#' + id)!.click() })
  }

  it('sends false on cold start and fallback polling, but true only from the explicit refresh action', async () => {
    await mount({ warm: false, interval: 30 })
    expect(syncAll).toHaveBeenCalledTimes(1)
    expect(syncAll.mock.calls[0][0]).toMatchObject({ bypassCooldown: false, networkMode: 'cn-direct' })
    const tick = [...intervalCallbacks.values()][0]
    expect(tick).toBeTypeOf('function')
    await act(async () => { tick() })
    expect(syncAll.mock.calls[1][0]).toMatchObject({ bypassCooldown: false, networkMode: 'cn-direct' })
    await click('refresh')
    expect(syncAll.mock.calls[2][0]).toMatchObject({ bypassCooldown: true, networkMode: 'cn-direct' })
    await click('global')
    expect(syncAll.mock.calls[3][0]).toMatchObject({ bypassCooldown: false, networkMode: 'global' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('reloads local cache on native background notifications without starting another sync', async () => {
    await mount({ warm: true, native: true, interval: 30 })
    expect(syncAll).not.toHaveBeenCalled()
    expect(intervalCallbacks.size).toBe(0)
    expect(nativeNotice).toBeTypeOf('function')
    const before = listClusters.mock.calls.length
    await act(async () => { nativeNotice?.({ syncedAt: NOW, trigger: 'interval', totalImported: 0, clusters: 1 }) })
    expect(listClusters.mock.calls.length).toBe(before + 1)
    expect(syncAll).not.toHaveBeenCalled()
    await click('refresh')
    expect(syncAll.mock.calls[0][0]).toMatchObject({ bypassCooldown: true })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps single-source and subscription retry on their existing manual backend methods', async () => {
    await mount({ warm: true })
    syncAdapter.mockResolvedValue({
      adapterId: 'hn', ok: true, imported: 0, updated: 0, itemCount: 0, durationMs: 0,
    })
    await click('retry')
    expect(syncAdapter).toHaveBeenCalledExactlyOnceWith('hn')
    await click('feeds')
    expect(syncFeeds).toHaveBeenCalledExactlyOnceWith(['https://synthetic.example.test/only-local-fixture'])
    expect(syncAll).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })
})
