import { beforeEach, describe, expect, it, vi } from 'vitest'
import { syncSingleChannel } from '@/mobile/engine/sync-service'
import { InMemoryMobileRepository } from '@/mobile/storage'

const unrelated = vi.hoisted(() => ({
  feedSync: vi.fn(async () => []),
  watchSync: vi.fn(async () => []),
  inbox: vi.fn(async () => ({ insertedSources: 0 })),
  rules: vi.fn(async () => undefined),
  bgConfig: vi.fn(async () => undefined),
  widget: vi.fn(async () => undefined),
}))
vi.mock('@/mobile/engine/feed-sync-service', () => ({ syncAllMobileFeedSyncAccounts: unrelated.feedSync }))
vi.mock('@/mobile/engine/watches-and-discovery-service', () => ({ syncAllMobileWatches: unrelated.watchSync }))
vi.mock('@/mobile/engine/automation-rules-service', () => ({
  consumeMobileBackgroundSyncInbox: unrelated.inbox,
  evaluateMobileAutomationRulesAfterSync: unrelated.rules,
  saveMobileBackgroundSyncConfig: unrelated.bgConfig,
}))
vi.mock('@/mobile/engine/widget-snapshot-service', () => ({ refreshMobileWidgetSnapshot: unrelated.widget }))

const target = 'https://feeds.example.test/selected.xml'
const other = 'https://feeds.example.test/not-selected.xml'
const article = 'https://news.example.test/report-123'
const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>Fixture Feed</title><link>${target}</link><description>Fixture RSS</description><item><title>Unique report from selected feed</title><link>${article}</link><description>Only this feed was requested.</description></item></channel></rss>`

async function makeRepo() {
  const repo = new InMemoryMobileRepository()
  await repo.init()
  for (const [id, url] of [['selected', target], ['other', other]]) {
    await repo.upsertFeed({
      id: id!, url: url!, title: id!, category: 'tech', enabled: 1, last_synced_at: null,
      last_error: null, created_at: '2026-06-20T09:00:00Z',
    })
  }
  return repo
}

describe('A5 N11: retrying one channel only runs the selected source', () => {
  beforeEach(() => vi.clearAllMocks())

  it('fetches exactly the requested feed and still installs the local evidence and topic', async () => {
    const repo = await makeRepo()
    const fetchImpl = vi.fn(async () => new Response(rss, { headers: { 'Content-Type': 'application/rss+xml' } }))
    expect(await syncSingleChannel(repo, 'custom-feed:selected', { fetchImpl })).toEqual({ ok: true, itemCount: 1 })
    expect(fetchImpl.mock.calls).toHaveLength(1)
    expect(fetchImpl).toHaveBeenCalledWith(target, expect.anything())
    expect((await repo.listSources()).map((row) => row.url)).toEqual([article])
    expect((await repo.listTopicSources())).toHaveLength(1)
    for (const spy of Object.values(unrelated)) expect(spy).not.toHaveBeenCalled()
  })

  it('does not trigger unrelated work or touch the other source when the selected feed fails', async () => {
    const repo = await makeRepo()
    const fetchImpl = vi.fn(async () => { throw Error('Fixture request unavailable') })
    const result = await syncSingleChannel(repo, 'custom-feed:selected', { fetchImpl })
    expect(result).toMatchObject({ ok: false, itemCount: 0 })
    expect((await repo.listAdapterStates()).map((row) => row.adapter_id)).toEqual(['custom-feed:selected'])
    for (const spy of Object.values(unrelated)) expect(spy).not.toHaveBeenCalled()
  })
})
