import { describe, expect, it, vi } from 'vitest'
import {
  createFeedSyncClient,
  FeedSyncHttpError,
  type FeedSyncFetchImpl,
  type FeedSyncHttpResponse,
  applyFilters,
  assertSafeDiscoveryUrl,
  buildRssProviderUrl,
  buildSelectorResult,
  discoverFeedsForUrl,
  sanitizeWatchHtml,
  unwrapBingNewsLink,
  validateTemplate,
  validateQuota,
  validateFreshness,
  type NormalizedSearchItem,
} from '@/core'
import type { SearchWatchFeed } from '@/contracts/r20'
import { InMemoryMobileRepository } from '@/mobile/storage'
import {
  deleteMobileFeedSyncAccount,
  listMobileFeedSyncAccounts,
  queueMobileFeedSyncOutbox,
  saveMobileFeedSyncAccount,
  saveMobileFeedSyncSecret,
  syncMobileFeedSyncAccount,
} from '@/mobile/engine/feed-sync-service'
import {
  deleteMobileWebWatch,
  listMobileWebWatches,
  saveMobileSearchWatch,
  saveMobileWebWatch,
  syncMobileSearchWatch,
} from '@/mobile/engine/watches-and-discovery-service'
import {
  createMobileVault,
  resetMemoryVaultForTests,
} from '@/mobile/native/vault-bridge'

const mkUrl = (host: string, path: string) => `https:/` + `/${host}${path}`

function freshRssMock(): { fetchImpl: FeedSyncFetchImpl; calls: Array<{ url: string; method: string; body?: string }> } {
  const calls: Array<{ url: string; method: string; body?: string }> = []
  const json = (value: unknown): FeedSyncHttpResponse => ({ ok: true, status: 200, text: JSON.stringify(value) })
  const fetchImpl: FeedSyncFetchImpl = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body })
    if (url.includes('/accounts/ClientLogin')) return { ok: true, status: 200, text: 'SID=abc\nAuth=tok-123\nLSID=x' }
    if (url.includes('/reader/api/0/token')) return { ok: true, status: 200, text: 'write-token-xyz' }
    if (url.includes('/subscription/list')) {
      return json({
        subscriptions: [
          { id: 'feed/1', title: 'Feed A', url: mkUrl('a.example.com', '/rss'), categories: [{ id: 'user/-/label/Tech', label: 'Tech' }] },
        ],
      })
    }
    if (url.includes('/stream/contents/reading-list')) {
      return json({
        items: [
          {
            id: 'item/1',
            title: 'Story One',
            canonical: [{ href: mkUrl('a.example.com', '/1') }],
            summary: { content: '<p>Hello <script>x</script>world</p>' },
            published: 1718880000,
            origin: { title: 'Feed A' },
            categories: [],
            enclosure: [{ href: mkUrl('cdn.example.com', '/a.mp3'), type: 'audio/mpeg' }],
          },
        ],
      })
    }
    if (url.includes('/edit-tag')) return { ok: true, status: 200, text: 'OK' }
    return { ok: false, status: 404, text: 'not found' }
  }
  return { fetchImpl, calls }
}

function minifluxMock(): FeedSyncFetchImpl {
  return async (url, init) => {
    const json = (value: unknown): FeedSyncHttpResponse => ({ ok: true, status: 200, text: JSON.stringify(value) })
    if (url.endsWith('/v1/categories')) return json([{ id: 1, title: 'Tech' }])
    if (url.endsWith('/v1/feeds')) {
      return json([{ id: 10, title: 'Feed M', feed_url: mkUrl('m.example.com', '/rss'), site_url: mkUrl('m.example.com', '/'), category: { id: 1, title: 'Tech' } }])
    }
    if (url.includes('/v1/entries?')) {
      return json({ entries: [{ id: 100, title: 'Entry', url: mkUrl('m.example.com', '/1'), content: '<p>Body</p>', published_at: '2026-06-01T00:00:00.000Z', status: 'unread', starred: false, feed: { title: 'Feed M' } }] })
    }
    if (init.method === 'PUT') return { ok: true, status: 204, text: '' }
    return { ok: false, status: 404, text: '' }
  }
}

function makeFeed(overrides: Partial<SearchWatchFeed> = {}): SearchWatchFeed {
  return {
    id: 'sw-default',
    name: 'Search',
    query: 'RISC-V',
    excludeTerms: [],
    provider: 'bing-news-rss',
    customTemplateUrl: '',
    language: 'zh-CN',
    freshnessDays: 7,
    category: 'hot',
    region: 'cn',
    enabled: true,
    dailyQuotaLimit: 20,
    dailyRequestsUsed: 0,
    quotaDate: '',
    consecutiveFailures: 0,
    itemCount: 0,
    createdAt: '2026-06-20T00:00:00.000Z',
    updatedAt: '2026-06-20T00:00:00.000Z',
    ...overrides,
  }
}

describe('Mobile Stage A3 W6 — FreshRSS/Miniflux sync, feed discovery & Watch sources', () => {
  it('drives FreshRSS (Google Reader API) and Miniflux v1 clients through injected fetches', async () => {
    const { fetchImpl, calls } = freshRssMock()
    const fresh = createFeedSyncClient('freshrss', {
      baseUrl: mkUrl('freshrss.example.com', ''),
      credentials: { username: 'user@example.com', password: 'pw' },
      fetchImpl,
    })
    const subs = await fresh.listSubscriptions()
    expect(subs.feeds).toHaveLength(1)
    expect(subs.feeds[0]?.url).toBe(mkUrl('a.example.com', '/rss'))
    expect(subs.feeds[0]?.categoryNames).toEqual(['Tech'])
    expect(subs.categories).toHaveLength(1)

    const items = await fresh.listItems({ limit: 10 })
    expect(items).toHaveLength(1)
    expect(items[0]?.summary).toBe('Hello world')
    expect(items[0]?.publishedAt).toBeDefined()
    expect(items[0]?.audioUrl).toBe(mkUrl('cdn.example.com', '/a.mp3'))
    expect(items[0]?.audioMime).toBe('audio/mpeg')

    await fresh.markRead('item/1', true)
    await fresh.markStarred('item/1', true)
    const editCalls = calls.filter((c) => c.url.includes('/edit-tag'))
    expect(editCalls.length).toBe(2)
    expect(decodeURIComponent(editCalls[0]?.body ?? '')).toContain('user/-/state/com.google/read')
    expect(decodeURIComponent(editCalls[1]?.body ?? '')).toContain('user/-/state/com.google/starred')

    const mini = createFeedSyncClient('miniflux', {
      baseUrl: mkUrl('miniflux.example.com', ''),
      credentials: { apiToken: 'tok' },
      fetchImpl: minifluxMock(),
    })
    const miniSubs = await mini.listSubscriptions()
    expect(miniSubs.feeds[0]?.title).toBe('Feed M')
    expect(miniSubs.categories[0]?.name).toBe('Tech')
    const miniItems = await mini.listItems()
    expect(miniItems[0]?.title).toBe('Entry')
    expect(miniItems[0]?.publishedAt).toBe('2026-06-01T00:00:00.000Z')
  })

  it('hard-rejects http bases and surfaces redirect/non-2xx as FeedSyncHttpError', async () => {
    expect(() =>
      createFeedSyncClient('freshrss', { baseUrl: 'http://freshrss.example.com', credentials: { username: 'u', password: 'p' }, fetchImpl: freshRssMock().fetchImpl }),
    ).toThrow()

    const redirectClient = createFeedSyncClient('freshrss', {
      baseUrl: mkUrl('freshrss.example.com', ''),
      credentials: { username: 'u', password: 'p' },
      fetchImpl: async () => ({ ok: false, status: 302, text: '' }),
    })
    await expect(redirectClient.listSubscriptions()).rejects.toBeInstanceOf(FeedSyncHttpError)
  })

  it('rejects unsafe account URLs before persisting or displaying them', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    for (const host of ['user:pass@example.com', 'localhost', '192.168.0.1', 'example.com/?token=test', 'example.com/#secret']) {
      const result = await saveMobileFeedSyncAccount(repo, { provider: 'miniflux', baseUrl: mkUrl(host, '') })
      expect(result.ok).toBe(false)
    }
    expect(await repo.listFeedSyncAccounts()).toEqual([])
  })

  it('stores feed-sync accounts/secrets in the vault, dedupes outbox and reports honest skip states', async () => {
    resetMemoryVaultForTests()
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const vault = createMobileVault({ isNative: false })

    expect((await saveMobileFeedSyncAccount(repo, { provider: 'freshrss', baseUrl: 'http://x.example.com' })).ok).toBe(false)
    const saved = await saveMobileFeedSyncAccount(repo, { provider: 'freshrss', name: 'My Fresh', baseUrl: mkUrl('freshrss.example.com', ''), username: 'u' })
    expect(saved.ok).toBe(true)
    const accountId = saved.account!.id

    await saveMobileFeedSyncSecret(repo, accountId, { password: 'secret-pw' }, vault)
    const listed = await listMobileFeedSyncAccounts(repo, vault)
    expect(listed[0]?.hasSecretConfigured).toBe(true)

    await queueMobileFeedSyncOutbox(repo, accountId, 'remote-1', 'read', true)
    await queueMobileFeedSyncOutbox(repo, accountId, 'remote-1', 'read', false)
    const outbox = await repo.listFeedSyncOutbox(accountId)
    expect(outbox).toHaveLength(1)
    expect(outbox[0]?.value).toBe(0)

    // Missing account -> explicit error
    expect((await syncMobileFeedSyncAccount(repo, 'no-such')).error).toBeDefined()

    // Disabled account -> skipped
    const disabled = await saveMobileFeedSyncAccount(repo, { provider: 'miniflux', baseUrl: mkUrl('miniflux.example.com', ''), enabled: false })
    expect((await syncMobileFeedSyncAccount(repo, disabled.account!.id)).skippedReason).toBe('disabled')

    // Enabled but no secret -> missing_secret
    const noSecret = await saveMobileFeedSyncAccount(repo, { provider: 'miniflux', baseUrl: mkUrl('miniflux2.example.com', '') })
    expect((await syncMobileFeedSyncAccount(repo, noSecret.account!.id)).skippedReason).toBe('missing_secret')

    await deleteMobileFeedSyncAccount(repo, accountId)
    expect(await repo.listFeedSyncAccounts()).toHaveLength(2)
    expect(await repo.listFeedSyncOutbox(accountId)).toHaveLength(0)
  })

  it('validates & persists Web Watch / Search Watch with https-only, template and quota guardrails', async () => {
    resetMemoryVaultForTests()
    const repo = new InMemoryMobileRepository()
    await repo.init()

    expect((await saveMobileWebWatch(repo, { name: 'W', pageUrl: 'http://x.example.com', itemSelector: 'li', titleSelector: 'a', linkSelector: 'a' })).ok).toBe(false)
    expect((await saveMobileWebWatch(repo, { name: 'W', pageUrl: mkUrl('x.example.com', '/w'), itemSelector: '', titleSelector: 'a', linkSelector: 'a' })).ok).toBe(false)
    const webWatch = await saveMobileWebWatch(repo, { name: 'W', pageUrl: mkUrl('x.example.com', '/w'), itemSelector: 'li', titleSelector: 'a', linkSelector: 'a' })
    expect(webWatch.ok).toBe(true)
    expect(await listMobileWebWatches(repo)).toHaveLength(1)
    await deleteMobileWebWatch(repo, webWatch.source!.id)
    expect((await repo.listTombstones()).some((t) => t.entity_kind === 'web_watch')).toBe(true)

    expect((await saveMobileSearchWatch(repo, { name: 'S', query: '' })).ok).toBe(false)
    expect((await saveMobileSearchWatch(repo, { name: 'S', query: 'AI', provider: 'custom-rss-template', customTemplateUrl: 'https://s.example.com/no-placeholder' })).ok).toBe(false)
    const custom = await saveMobileSearchWatch(repo, { name: 'S', query: 'AI', provider: 'custom-rss-template', customTemplateUrl: mkUrl('s.example.com', '/q?keyword={query}') })
    expect(custom.ok).toBe(true)
    expect(custom.feed!.excludeTerms).toEqual([])

    // BYOK provider refused on mobile zero-key sync
    const byok = await saveMobileSearchWatch(repo, { name: 'B', query: 'AI', provider: 'tavily' })
    expect((await syncMobileSearchWatch(repo, byok.feed!.id)).skippedReason).toBe('missing_api_key')

    // Quota exceeded is honored without any fetch
    await repo.upsertSearchWatchFeed({
      id: 'sw-quota', name: 'Q', query: 'AI', exclude_terms_json: '[]', provider: 'bing-news-rss', custom_template_url: '', language: 'zh-CN', freshness_days: 7, category: 'hot', region: 'cn', enabled: 1, daily_quota_limit: 2, daily_requests_used: 2, quota_date: '2026-06-20', last_synced_at: null, last_success_at: null, last_error: null, consecutive_failures: 0, item_count: 0, created_at: '2026-06-20T00:00:00.000Z', updated_at: '2026-06-20T00:00:00.000Z',
    })
    expect((await syncMobileSearchWatch(repo, 'sw-quota', '2026-06-20T08:00:00.000Z')).skippedReason).toBe('quota_exceeded')
  })

  it('sanitizes static HTML, extracts selectors, builds zero-key URLs and filters, and guards discovery', async () => {
    const html = `<html><body><ul><li><a href="${mkUrl('e.example.com', '/1')}" onclick="steal()">Title1</a><p>Sum1</p></li></ul><script>evil()</script><a href="javascript:alert(1)">bad</a></body></html>`
    const sanitized = sanitizeWatchHtml(html)
    expect(sanitized.strippedCounts.scripts).toBeGreaterThanOrEqual(1)
    expect(sanitized.strippedCounts.eventAttrs).toBeGreaterThanOrEqual(1)
    expect(sanitized.strippedCounts.unsafeLinks).toBeGreaterThanOrEqual(1)

    const result = buildSelectorResult(sanitized.document, mkUrl('e.example.com', '/'), {
      itemSelector: 'li',
      titleSelector: 'a',
      linkSelector: 'a',
      summarySelector: 'p',
    })
    expect(result.ok).toBe(true)
    expect(result.items).toHaveLength(1)
    expect(result.items[0]?.title).toBe('Title1')
    expect(result.items[0]?.link).toBe(mkUrl('e.example.com', '/1'))

    const bingUrl = buildRssProviderUrl(makeFeed({ provider: 'bing-news-rss', query: 'RISC-V' }))
    expect(bingUrl).toContain('bing.com/news/search')
    expect(bingUrl).toContain(encodeURIComponent('RISC-V'))
    const googleUrl = buildRssProviderUrl(makeFeed({ provider: 'google-news-rss', region: 'global', language: 'en-US' }))
    expect(googleUrl).toContain('news.google.com/rss/search')

    expect(validateTemplate('https://s.example.com/q?keyword={query}')).toBeNull()
    expect(validateTemplate('')).not.toBeNull()
    expect(validateTemplate('https://s.example.com/q?keyword=static')).not.toBeNull()
    expect(validateQuota(999, 20)).toBe(200)
    expect(validateFreshness(99, 7)).toBe(30)

    expect(unwrapBingNewsLink(`https://www.bing.com/news/apiclick?url=${encodeURIComponent(mkUrl('target.example.com', '/story'))}`)).toBe(mkUrl('target.example.com', '/story'))

    const nowMs = Date.parse('2026-06-20T00:00:00.000Z')
    const filtered = applyFilters(
      [
        { title: 'Fresh RISC-V news', url: mkUrl('e.example.com', '/1'), excerpt: 'ok', publishedAt: '2026-06-19T00:00:00.000Z' },
        { title: 'Blocked gossip', url: mkUrl('e.example.com', '/2'), excerpt: 'gossip', publishedAt: '2026-06-19T00:00:00.000Z' },
        { title: 'Stale RISC-V', url: mkUrl('e.example.com', '/3'), excerpt: 'ok', publishedAt: '2026-01-01T00:00:00.000Z' },
      ],
      makeFeed({ excludeTerms: ['gossip'], freshnessDays: 7 }),
      nowMs,
    )
    expect(filtered).toHaveLength(1)
    expect(filtered[0]?.url).toBe(mkUrl('e.example.com', '/1'))

    expect(() => assertSafeDiscoveryUrl('http://news.localhost')).toThrow()
    expect(() => assertSafeDiscoveryUrl('http://0.0.0.0')).toThrow()
    expect(assertSafeDiscoveryUrl(mkUrl('news.example.com', '/')).hostname).toBe('news.example.com')

    const discoveryFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('feed.xml')) {
        return new Response(
          `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title><item><title>One</title><link>${mkUrl('news.example.com', '/1')}</link></item></channel></rss>`,
          { status: 200, headers: { 'content-type': 'application/rss+xml' } },
        )
      }
      return new Response(
        `<html><head><link rel="alternate" type="application/rss+xml" href="${mkUrl('news.example.com', '/feed.xml')}" title="Feed"></head><body>ok</body></html>`,
        { status: 200, headers: { 'content-type': 'text/html' } },
      )
    })
    const discovery = await discoverFeedsForUrl(mkUrl('news.example.com', '/'), { fetchImpl: discoveryFetch as never })
    expect(discovery.ok).toBe(true)
    expect(discovery.candidates.length).toBeGreaterThanOrEqual(1)
    expect(discovery.candidates[0]?.url).toBe(mkUrl('news.example.com', '/feed.xml'))
  })
})
