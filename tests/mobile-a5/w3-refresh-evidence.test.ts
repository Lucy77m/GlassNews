import { parseHTML } from 'linkedom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useMobileWorkspace } from '@/mobile/hooks/useMobileWorkspace'
import { syncMobileAll as appSync } from '@/mobile/engine'
import { syncMobileAll, shouldAutoRefreshOnLaunch } from '@/mobile/engine/sync-service'
import { createMobileRepository, InMemoryMobileRepository } from '@/mobile/storage'
import { triggerMobileHaptic } from '@/mobile/native/device-bridge'

vi.mock('@/mobile/storage', async original => ({ ...await original<typeof import('@/mobile/storage')>(), createMobileRepository: vi.fn() }))
vi.mock('@/mobile/engine', async original => ({ ...await original<typeof import('@/mobile/engine')>(), syncMobileAll: vi.fn() }))
vi.mock('@/mobile/bootstrap-platform', () => ({ applyMobileAppearanceToDocument: () => {}, subscribeMobileSystemDark: () => () => {} }))
vi.mock('@/mobile/native/device-bridge', async original => ({ ...await original<typeof import('@/mobile/native/device-bridge')>(), triggerMobileHaptic: vi.fn() }))
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals() })

describe('A5 N06: a completed request is not necessarily a refreshed source', () => {
  it('records an empty attempt without advancing last eligible story or discarding previously stored topics', async () => {
    const repo = new InMemoryMobileRepository(); await repo.init()
    const previous = '2026-01-01T00:00:00Z'
    await repo.upsertAdapterState({ adapter_id: 'fixture', enabled: 1, network_tier: 'global', last_synced_at: previous,
      last_success_at: previous, last_error: null, consecutive_failures: 0, item_count: 4, error_kind: null })
    const reindex = vi.spyOn(repo, 'replaceTopicsAndLinks')
    const result = await syncMobileAll(repo, {tasksOverride: [{ id: 'fixture', label: 'Fixture', kind: 'rss', category: 'tech', networkTier:'global', rssUrl:'https://news.example.test/empty' }],
      fetchImpl: async () => new Response('<rss version="2.0"><channel><title>No eligible rows</title></channel></rss>'),
      runRetention: false, runEcosystem: false, runDerived: false, runAutomation: false })
    expect(result).toMatchObject({ failedTasks: 0, succeededTasks: 0, sourceCount: 0 })
    expect((await repo.listAdapterStates())[0]).toMatchObject({ last_success_at: previous, last_synced_at: result.syncedAt, item_count: 0, last_error: null })
    expect(reindex).not.toHaveBeenCalled()
  })

  it('distinguishes a completed but filtered request from one that stores an eligible story', async () => {
    const repo = new InMemoryMobileRepository(); await repo.init()
    const previous = '2026-01-01T00:00:00.000Z'
    await repo.upsertAdapterState({ adapter_id: 'zhihu', enabled: 1, network_tier: 'cn-direct', last_synced_at: previous,
      last_success_at: previous, last_error: null, consecutive_failures: 0, item_count: 1, error_kind: null })
    const result = await syncMobileAll(repo, { tasksOverride: [{
      kind: 'adapter', id: 'zhihu', label: 'Fixture Zhihu', category: 'tech', networkTier: 'cn-direct',
      adapter: {
        id: 'zhihu', label: 'Fixture Zhihu', defaultCategory: 'tech', region: 'cn', networkTier: 'cn-direct',
        defaultEnabled: true, hasFullText: false,
        fetchItems: async () => [{ title: 'Fixture article', excerpt: '', url: 'https://example.org/article', sourceRank: 1 }],
      },
    }], runRetention: false, runEcosystem: false, runDerived: false, runAutomation: false })
    expect(result).toMatchObject({ totalTasks: 1, failedTasks: 0, succeededTasks: 0, sourceCount: 0, blockedDomainCount: 1 })
    expect(await repo.listSources()).toEqual([])
    expect((await repo.listAdapterStates())[0]).toMatchObject({ last_success_at: previous, last_synced_at: result.syncedAt, item_count: 0, last_error: null })
  })

  it.each([
    [2, 2, 0, 'All requests failed', true],
    [2, 1, 3, 'sources failed', true],
    [2, 0, 0, 'no eligible stories', true],
    [2, 0, 4, 'Updated 4 items', false],
  ] as const)('surfaces the real outcome and cold-start gate for %i sources / %i failures / %i records', async (total, failed, records, message, nextShouldRun) => {
    const dom = parseHTML('<html><body><main></main></body></html>')
    vi.stubGlobal('window', dom.window); vi.stubGlobal('document', dom.document)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const repo = new InMemoryMobileRepository(); await repo.init()
    await repo.saveSettings({ locale: 'en-US', wifiAutoRefreshOnLaunch: true })
    vi.mocked(createMobileRepository).mockResolvedValue(repo)
    vi.mocked(appSync).mockResolvedValue({ totalTasks: total, failedTasks: failed, succeededTasks: records ? total - failed : 0, sourceCount: records,
      syncedAt: new Date().toISOString(), errors: [], frontPage: [], blockedDomainCount: 0, topicCount: records })
    const main = dom.document.querySelector('main')!
    const root = createRoot(main)
    function Header() {
      const ws = useMobileWorkspace()
      return createElement('button', { onClick: () => void ws.handleRefresh() }, ws.toast ?? 'Refresh')
    }
    try {
      await act(async () => { root.render(createElement(Header)) })
      await act(async () => { main.querySelector('button')!.click() })
      expect(main.textContent).toContain(message)
      if (nextShouldRun) expect(triggerMobileHaptic).not.toHaveBeenCalledWith('success', expect.anything())
      else expect(triggerMobileHaptic).toHaveBeenCalledWith('success', expect.anything())
      expect((await shouldAutoRefreshOnLaunch(repo, { networkInfo: {connected: true, connectionType: 'wifi', isWifi:true, isCellular:false} })).shouldRefresh).toBe(nextShouldRun)
    } finally { await act(async () => root.unmount()) }
  })
})
