import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, expect, it, vi } from 'vitest'
import { useBackendSync } from '@/app/hooks/useBackendSync'
import { cloneDefaultSettings } from '@/settings/defaults'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter } from '@/platform'
import type { TopicCluster } from '@/contracts/glassnews'

const cluster = (id: string) => ({ id } as TopicCluster)
const finished = { syncedAt: '2026-10-01T00:00:00Z', adapterResults: [], feedResults: [] }
let root: Root | undefined
let latest: ReturnType<typeof useBackendSync>
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
async function mount(list: () => Promise<TopicCluster[]>, sync: () => Promise<unknown>) {
  vi.useFakeTimers()
  const { document, window } = parseHTML('<html><body><div id="app"></div></body></html>')
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const adapter = createBrowserPlatformAdapter()
  setPlatformAdapter({ ...adapter, runtime: 'electron', backend: { ...adapter.backend,
    listClusters: list, syncAll: sync, getSyncStatus: async () => [], listAdapterStatuses: async () => [],
  }} as typeof adapter)
  const settings = cloneDefaultSettings()
  settings.sources.refreshIntervalMin = 0
  function Screen() {
    latest = useBackendSync({ settings, isCaptureWindow: false, view: 'realtime' })
    return null
  }
  root = createRoot(document.querySelector('#app') as HTMLElement)
  await act(async () => { root!.render(createElement(Screen)) })
}
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  root = undefined
  vi.useRealTimers()
  resetPlatformAdapter()
  vi.unstubAllGlobals()
})

it('shows already committed local topics while a slow first sync is still running', async () => {
  const network = deferred<typeof finished>()
  const sync = vi.fn(() => network.promise)
  const list = vi.fn<() => Promise<TopicCluster[]>>()
    .mockResolvedValueOnce([]).mockResolvedValueOnce([cluster('early')]).mockResolvedValue([cluster('final')])
  await mount(list, sync)
  await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
  expect(latest.backendClusters.map(row => row.id)).toEqual(['early'])
  expect(latest.backendSyncing).toBe(true)
  expect(latest.lastSyncedAt).toBe(null)
  expect(sync).toHaveBeenCalledTimes(1)
  await act(async () => { network.resolve(finished) })
  expect(latest.backendClusters.map(row => row.id)).toEqual(['final'])
  expect(latest.backendSyncing).toBe(false)
})

it('never lets a late preview replace the authoritative completed page', async () => {
  const network = deferred<typeof finished>()
  const late = deferred<TopicCluster[]>()
  const list = vi.fn<() => Promise<TopicCluster[]>>()
    .mockResolvedValueOnce([]).mockImplementationOnce(() => late.promise).mockResolvedValue([cluster('final')])
  await mount(list, () => network.promise)
  await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
  expect(list).toHaveBeenCalledTimes(2)
  await act(async () => { network.resolve(finished) })
  await act(async () => { late.resolve([cluster('stale')]); await vi.advanceTimersByTimeAsync(180000) })
  expect(latest.backendClusters.map(row => row.id)).toEqual(['final'])
  expect(list).toHaveBeenCalledTimes(3)
})

it('does no extra reads after immediate completion or when a populated library opens', async () => {
  const list = vi.fn<() => Promise<TopicCluster[]>>().mockResolvedValueOnce([]).mockResolvedValue([cluster('ready')])
  const sync = vi.fn(async () => finished)
  await mount(list, sync)
  await act(async () => { await vi.advanceTimersByTimeAsync(180000) })
  expect(list).toHaveBeenCalledTimes(2)
  expect(sync).toHaveBeenCalledTimes(1)
  await act(async () => root!.unmount())
  root = undefined
  list.mockClear(); sync.mockClear()
  await mount(list, sync)
  await act(async () => { await vi.advanceTimersByTimeAsync(180000) })
  expect(list).toHaveBeenCalledTimes(1)
  expect(sync).not.toHaveBeenCalled()
})

it('bounds empty-library reads even if a source takes indefinitely long', async () => {
  const network = deferred<typeof finished>()
  const list = vi.fn(async (): Promise<TopicCluster[]> => [])
  await mount(list, () => network.promise)
  await act(async () => { await vi.advanceTimersByTimeAsync(600000) })
  const attempts = list.mock.calls.length
  expect(attempts).toBeGreaterThan(1)
  expect(attempts).toBeLessThanOrEqual(16)
  await act(async () => { await vi.advanceTimersByTimeAsync(600000) })
  expect(list).toHaveBeenCalledTimes(attempts)
})

it('drops a single in-flight preview after a newer local refresh', async () => {
  const late = deferred<TopicCluster[]>()
  const network = deferred<typeof finished>()
  const list = vi.fn<() => Promise<TopicCluster[]>>()
    .mockResolvedValueOnce([]).mockImplementationOnce(() => late.promise).mockResolvedValue([cluster('newer')])
  await mount(list, () => network.promise)
  await act(async () => { await vi.advanceTimersByTimeAsync(12000) })
  expect(list).toHaveBeenCalledTimes(2) // timer must not pile requests up behind a slow read
  await act(async () => { await latest.refreshBackendState() })
  await act(async () => { late.resolve([cluster('stale')]); await vi.advanceTimersByTimeAsync(60000) })
  expect(latest.backendClusters.map(row => row.id)).toEqual(['newer'])
  expect(list).toHaveBeenCalledTimes(3)
})

it('does not reschedule when an outstanding empty read settles after unmount', async () => {
  const late = deferred<TopicCluster[]>()
  const network = deferred<typeof finished>()
  const list = vi.fn<() => Promise<TopicCluster[]>>().mockResolvedValueOnce([]).mockImplementation(() => late.promise)
  await mount(list, () => network.promise)
  await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
  expect(list).toHaveBeenCalledTimes(2)
  await act(async () => root!.unmount())
  root = undefined
  await act(async () => { late.resolve([]); await vi.advanceTimersByTimeAsync(180000) })
  expect(list).toHaveBeenCalledTimes(2)
})
