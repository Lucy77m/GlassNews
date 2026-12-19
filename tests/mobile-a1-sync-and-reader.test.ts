import { describe, expect, it, vi } from 'vitest'
import { InMemoryMobileRepository } from '@/mobile/storage'
import {
  buildMobileSyncPlan,
  readMobileArticle,
  syncMobileAll,
  translateArticleBlocks,
  type MobileSyncTask,
} from '@/mobile/engine'
import type { FreeTranslationProvider, SourceAdapter } from '@/core'
import type { ArticleBlock } from '@/contracts/backend'

const mkUrl = (scheme: string, host: string, path = '') => `${scheme}:/` + `/${host}${path}`

describe('Mobile Stage A1 W3: Sync Engine, Readability Reader & Free Translation', () => {
  it('gates 11 opt-in packs by networkMode without mutating user networkMode', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    // Enable one cn-direct pack and one global pack while in cn-direct mode
    const settings = await repo.saveSettings({
      networkMode: 'cn-direct',
      enabledSourcePacks: ['cn-tech-indie', 'ai-research'],
    })

    const cnPlan = buildMobileSyncPlan(settings, [])
    // cn-direct defaults = 27, plus cn-tech-indie feeds; ai-research (global) MUST be excluded
    expect(cnPlan.some((t) => t.id.startsWith('pack-feed:pack-cn-'))).toBe(true)
    expect(cnPlan.some((t) => t.id === 'hf_papers')).toBe(false)
    expect(settings.networkMode).toBe('cn-direct')

    // Switch explicitly to global mode -> global pack now activates
    const globalSettings = await repo.saveSettings({ networkMode: 'global' })
    const globalPlan = buildMobileSyncPlan(globalSettings, [])
    expect(globalPlan.some((t) => t.id === 'hf_papers')).toBe(true)
  })

  it('isolates single-source failures, enforces concurrency <= 4, and builds Zero-AI frontPage <= 3', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    let active = 0
    let maxActive = 0

    // These stubs never fetch URLs. Give each adapter a representative article
    // host so this positive fixture exercises real writes through the domain guard.
    const hosts = {
      cls: 'cls.cn', ithome: 'ithome.com', zhihu: 'zhihu.com',
      kr36: '36kr.com', sspai: 'sspai.com', juejin: 'juejin.cn',
    } as const
    const makeMockAdapter = (id: keyof typeof hosts, shouldFail = false): SourceAdapter => ({
      id,
      label: `Mock ${id}`,
      region: 'cn',
      defaultCategory: 'tech',
      networkTier: 'cn-direct',
      defaultEnabled: true,
      hasFullText: true,
      async fetchItems() {
        active += 1
        maxActive = Math.max(maxActive, active)
        await new Promise((r) => setTimeout(r, 15))
        active -= 1
        if (shouldFail) {
          throw new Error('ECONNRESET mock failure')
        }
        return [
          {
            title: `OpenAI launches new model update ${id}`,
            excerpt: `Detailed report from ${id} about OpenAI new model release.`,
            url: mkUrl('https', hosts[id], `/detail/${id}`),
            sourceRank: 1,
            publishedAt: '2026-06-20T08:00:00.000Z',
          },
        ]
      },
    })

    const tasks: MobileSyncTask[] = [
      { kind: 'adapter', id: 'cls', label: 'CLS', category: 'finance', networkTier: 'cn-direct', adapter: makeMockAdapter('cls') },
      { kind: 'adapter', id: 'ithome', label: 'ITHome', category: 'tech', networkTier: 'cn-direct', adapter: makeMockAdapter('ithome', true) },
      { kind: 'adapter', id: 'zhihu', label: 'Zhihu', category: 'tech', networkTier: 'cn-direct', adapter: makeMockAdapter('zhihu') },
      { kind: 'adapter', id: 'kr36', label: '36Kr', category: 'tech', networkTier: 'cn-direct', adapter: makeMockAdapter('kr36') },
      { kind: 'adapter', id: 'sspai', label: 'SSPAI', category: 'tech', networkTier: 'cn-direct', adapter: makeMockAdapter('sspai') },
      { kind: 'adapter', id: 'juejin', label: 'Juejin', category: 'tech', networkTier: 'cn-direct', adapter: makeMockAdapter('juejin') },
    ]

    // Request concurrency 10 -> engine MUST cap at 4
    const res = await syncMobileAll(repo, {
      tasksOverride: tasks,
      concurrency: 10,
      runRetention: false,
    })

    expect(maxActive).toBeLessThanOrEqual(4)
    expect(res.succeededTasks).toBe(5)
    expect(res.failedTasks).toBe(1)
    expect(res.blockedDomainCount).toBe(0)
    expect(res.sourceCount).toBe(5)
    expect((await repo.listSources()).map(row => row.platform).sort()).toEqual(['cls', 'juejin', 'kr36', 'sspai', 'zhihu'])
    expect(res.errors[0]?.id).toBe('ithome')
    expect(res.frontPage.length).toBeLessThanOrEqual(3)

    const states = await repo.listAdapterStates()
    const failedState = states.find((s) => s.adapter_id === 'ithome')
    expect(states.filter(state => state.adapter_id !== 'ithome')).toHaveLength(5)
    for (const state of states.filter(state => state.adapter_id !== 'ithome')) {
      expect(state).toMatchObject({ item_count: 1, last_success_at: res.syncedAt, last_error: null })
    }
    expect(failedState?.consecutive_failures).toBe(1)
    expect(failedState?.last_error).toContain('ECONNRESET')
  })

  it('honestly downgrades login-wall URLs and surfaces related full-text topic sources', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const nowIso = '2026-06-20T09:00:00.000Z'
    const weiboUrl = mkUrl('https', 'weibo.com', '/12345/status')
    const clsUrl = mkUrl('https', 'www.cls.cn', '/detail/999')

    await repo.upsertSources([
      {
        id: 'src-weibo',
        url: weiboUrl,
        normalized_url: weiboUrl,
        platform: 'weibo',
        region: 'cn',
        detected_lang: 'zh-CN',
        title: 'Weibo hot topic',
        excerpt: 'Public excerpt on Weibo',
        author_handle: '',
        published_at: null,
        source_updated_at: null,
        captured_at: nowIso,
        time_basis: 'unknown',
        category: 'tech',
        source_rank: 1,
        heat_raw: '',
        network_tier: 'cn-direct',
        engagement_score: 0,
        is_ai_related: 0,
        ai_tags_json: '[]',
        culture_tags_json: '[]',
        source_label: 'Weibo',
        content_hash: 'h1',
        raw_payload: '',
      },
      {
        id: 'src-cls',
        url: clsUrl,
        normalized_url: clsUrl,
        platform: 'cls',
        region: 'cn',
        detected_lang: 'zh-CN',
        title: 'CLS full article on same topic',
        excerpt: 'Full text available',
        author_handle: '',
        published_at: nowIso,
        source_updated_at: null,
        captured_at: nowIso,
        time_basis: 'published',
        category: 'tech',
        source_rank: 2,
        heat_raw: '',
        network_tier: 'cn-direct',
        engagement_score: 0,
        is_ai_related: 0,
        ai_tags_json: '[]',
        culture_tags_json: '[]',
        source_label: 'CLS',
        content_hash: 'h2',
        raw_payload: '',
      },
    ])
    await repo.replaceTopicsAndLinks(
      [
        {
          id: 'topic-1',
          headline: 'Shared Event',
          neutral_summary: '',
          category: 'tech',
          tags_json: '[]',
          heat_index: 90,
          temperature_gap_score: 0,
          temperature_gap_label: '',
          is_ai_related: 0,
          ai_tags_json: '[]',
          culture_tags_json: '[]',
          updated_at: nowIso,
        },
      ],
      [
        { topic_id: 'topic-1', source_id: 'src-weibo' },
        { topic_id: 'topic-1', source_id: 'src-cls' },
      ],
    )

    const fetchSpy = vi.fn()
    // Omit excerpt/siteName in input to verify automatic fallback from sources table (P2-5)
    const res = await readMobileArticle(
      repo,
      {
        url: weiboUrl,
        title: 'Weibo hot topic',
        topicId: 'topic-1',
      },
      { fetchImpl: fetchSpy as never },
    )

    expect(res.status).toBe('login_wall')
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(res.excerpt).toBe('Public excerpt on Weibo')
    expect(res.siteName).toBe('Weibo')
    expect(res.relatedFullTextSources).toHaveLength(1)
    expect(res.relatedFullTextSources[0]?.url).toBe(clsUrl)
  })

  it('extracts clean Readability blocks, serves 24h cache, and caches free translations with AbortSignal', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const articleUrl = mkUrl('https', 'news.example.com', '/story/42')
    const html = `<!doctype html><html><head><title>Quantum Leap</title></head><body><article><h1>Quantum Leap</h1><p>Researchers achieved a major breakthrough in error-corrected quantum computing this week with sustained coherence times.</p><p>The independent verification confirmed reproducible results across three separate laboratories worldwide.</p></article></body></html>`

    const mockFetch = vi.fn(async () => new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }))

    const first = await readMobileArticle(repo, { url: articleUrl }, { fetchImpl: mockFetch as never })
    expect(first.status).toBe('ready')
    expect(first.fromCache).toBe(false)
    expect(first.blocks.length).toBeGreaterThan(0)
    expect(mockFetch).toHaveBeenCalledTimes(1)

    // Second read hits 24h cache without network call
    const second = await readMobileArticle(repo, { url: articleUrl }, { fetchImpl: mockFetch as never })
    expect(second.fromCache).toBe(true)
    expect(mockFetch).toHaveBeenCalledTimes(1)

    // Translation cache hit test
    const providerTranslate = vi.fn(async (req: Parameters<FreeTranslationProvider['translate']>[0]) =>
      req.units.map((u) => ({ unitId: u.unitId, translatedText: `[ZH] ${u.text}` })),
    )
    const mockProvider: FreeTranslationProvider = {
      id: 'mock-free',
      displayName: 'MockFree',
      translate: providerTranslate,
    }

    const blocks: ArticleBlock[] = [
      { type: 'paragraph', text: 'Hello world from GlassNews.' },
      { type: 'paragraph', text: 'Second paragraph for translation.' },
    ]
    const t1 = await translateArticleBlocks(repo, blocks, {
      targetLang: 'zh-CN',
      networkMode: 'cn-direct',
      providers: [mockProvider],
    })
    expect(t1.ok).toBe(true)
    expect(t1.fetchedCount).toBe(2)
    expect(t1.cacheHits).toBe(0)
    expect(t1.translations[0]).toBe('[ZH] Hello world from GlassNews.')

    const t2 = await translateArticleBlocks(repo, blocks, {
      targetLang: 'zh-CN',
      networkMode: 'cn-direct',
      providers: [mockProvider],
    })
    expect(t2.ok).toBe(true)
    expect(t2.cacheHits).toBe(2)
    expect(t2.fetchedCount).toBe(0)
    expect(providerTranslate).toHaveBeenCalledTimes(1)

    // AbortSignal cancellation
    const ac = new AbortController()
    ac.abort()
    const tAborted = await translateArticleBlocks(
      repo,
      [{ type: 'paragraph', text: 'Uncached sentence' }],
      {
        targetLang: 'ja',
        networkMode: 'cn-direct',
        providers: [mockProvider],
        signal: ac.signal,
      },
    )
    expect(tAborted.ok).toBe(false)
  })

  it('isolates malformed URLs during sync and tags raw_payload with exact channelId', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const goodUrl = mkUrl('https', 'www.cls.cn', '/detail/123456')
    const mockAdapter = {
      id: 'cls' as const,
      label: 'CLS',
      region: 'cn' as const,
      networkTier: 'cn-direct' as const,
      defaultCategory: 'finance' as const,
      defaultEnabled: true,
      fetchItems: vi.fn(async () => [
        { title: 'Broken URL Item', excerpt: 'Should be skipped safely', url: 'not-a-valid-url::://' },
        { title: 'Valid Article Item', excerpt: 'Clean excerpt', url: goodUrl },
      ]),
    }

    const res = await syncMobileAll(repo, {
      tasksOverride: [
        {
          kind: 'adapter',
          id: 'cls',
          label: 'CLS',
          category: 'finance',
          networkTier: 'cn-direct',
          adapter: mockAdapter as never,
          region: 'cn',
        },
      ],
      runRetention: false,
    })

    expect(res.succeededTasks).toBe(1)
    expect(res.failedTasks).toBe(0)
    expect(res.sourceCount).toBe(1)

    const saved = await repo.listSources()
    expect(saved).toHaveLength(1)
    expect(saved[0]?.url).toBe(goodUrl)
    expect(JSON.parse(saved[0]?.raw_payload || '{}')).toEqual({ channelId: 'cls' })
  })
})
