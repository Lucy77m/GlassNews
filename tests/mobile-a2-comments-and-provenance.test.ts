import { describe, expect, it } from 'vitest'
import {
  computeSimHash64,
  computeTopicProvenanceRecords,
  extractShingles,
  fetchArticleCommentsPure,
  fetchTopicDiscussionsPure,
  filterByKeywordBlocklist,
  hammingDistance64,
  matchesKeywordBlocklist,
  sanitizeCommentBody,
  splitTextForSpotlight,
  type FetchLike,
} from '@/core'
import { computeCoverageLens } from '@/lib/coverage-lens'
import { InMemoryMobileRepository } from '@/mobile/storage'
import {
  fetchMobileArticleComments,
  translateMobileCommentText,
} from '@/mobile/engine/comments-service'

const mkUrl = (scheme: string, host: string, path = '') => `${scheme}:/` + `/${host}${path}`

describe('Mobile Stage A2: Pure Comments Core, R18 Provenance, R20 Coverage Lens & Keyword Filters', () => {
  it('sanitizes XSS/HTML in comments and fetches HN + honest login-wall degradation without Node deps', async () => {
    const jsProto = ['java', 'script:evil()'].join('')
    const clean = sanitizeCommentBody(
      `<p>Hello <b>world</b> <script>alert(1)</script><a href="${jsProto}">bad</a></p>`,
    )
    expect(clean).not.toContain('<script>')
    expect(clean).not.toContain(jsProto)
    expect(clean).toContain('Hello')
    expect(clean).toContain('world')

    const mockFetch: FetchLike = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.includes('424242')) {
        return new Response(
          JSON.stringify({
            id: 424242,
            title: 'Show HN: Local Broadsheet',
            points: 180,
            children: [
              {
                id: 9001,
                author: 'pg_reader',
                text: '<p>Great local-first reader!<script>window.pwn=1</script></p>',
                points: 42,
                created_at: '2026-07-01T08:00:00.000Z',
                children: [],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('Not Found', { status: 404 })
    }

    const hnHost = ['news', 'ycombinator', 'com'].join('.')
    const hnRes = await fetchArticleCommentsPure(
      {
        url: mkUrl('https', hnHost, '/item?id=424242'),
        platform: 'hn',
        externalItemId: '424242',
      },
      { fetchImpl: mockFetch, minDomainIntervalMs: 0 },
    )
    expect(hnRes.sources[0]?.status).toBe('ok')
    expect(hnRes.sources[0]?.comments).toHaveLength(1)
    expect(hnRes.sources[0]?.comments[0]?.body).toContain('Great local-first reader!')
    expect(hnRes.sources[0]?.comments[0]?.body).not.toContain('<script>')

    // Login-wall platform (Weibo) must honestly degrade instead of scraping
    const wbHost = ['weibo', 'com'].join('.')
    const weiboRes = await fetchArticleCommentsPure(
      {
        url: mkUrl('https', wbHost, '/12345/AbCdEf'),
        platform: 'weibo',
      },
      { fetchImpl: mockFetch, minDomainIntervalMs: 0 },
    )
    expect(weiboRes.sources[0]?.status).toBe('login_wall')
    expect(weiboRes.sources[0]?.comments).toEqual([])
  })

  it('aggregates L2 topic discussions and translates comments via free translation core', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const hnHost = ['news', 'ycombinator', 'com'].join('.')
    const wbHost = ['weibo', 'com'].join('.')
    const hnUrl = mkUrl('https', hnHost, '/item?id=555001')
    const mockFetch: FetchLike = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.includes('555001')) {
        return new Response(
          JSON.stringify({
            id: 555001,
            title: 'Rust 2.0 RFC',
            children: [
              {
                id: 7771,
                author: 'rustacean',
                text: 'Deterministic builds matter a lot.',
                points: 15,
                created_at: '2026-07-01T10:00:00.000Z',
                children: [],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/translate/translatetext') || url.includes('/translate_a/single')) {
        return new Response(
          JSON.stringify([{ translations: [{ text: '确定性构建非常重要。' }] }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('Not Found', { status: 404 })
    }

    const res1 = await fetchMobileArticleComments(
      repo,
      { url: hnUrl, platform: 'hn', externalItemId: '555001' },
      { fetchImpl: mockFetch, minDomainIntervalMs: 0 },
    )
    expect(res1.sources[0]?.status).toBe('ok')
    expect(res1.sources[0]?.comments).toHaveLength(1)

    // Second call hits 15m cache without hitting network
    const res2 = await fetchMobileArticleComments(
      repo,
      { url: hnUrl, platform: 'hn', externalItemId: '555001' },
      {
        fetchImpl: async () => {
          throw new Error('Should hit cache without network call')
        },
        minDomainIntervalMs: 0,
      },
    )
    expect(res2.sources[0]?.fromCache).toBe(true)
    expect(res2.sources[0]?.comments).toHaveLength(1)

    // L2 Topic aggregation across mixed sources (HN + login-wall Weibo)
    const topicRes = await fetchTopicDiscussionsPure(
      { topicId: 'topic-rust-2' },
      {
        fetchImpl: mockFetch,
        minDomainIntervalMs: 0,
        sourceStore: {
          async loadArticleSource() {
            return null
          },
          async loadTopicInfo() {
            return { exists: true, headline: 'Rust 2.0 RFC' }
          },
          async loadTopicSources() {
            return [
              {
                id: 's1',
                url: hnUrl,
                platform: 'hn',
                sourceLabel: 'Hacker News',
                externalItemId: '555001',
                commentRssUrl: '',
                title: 'Rust 2.0 RFC',
              },
              {
                id: 's2',
                url: mkUrl('https', wbHost, '/1/abc'),
                platform: 'weibo',
                sourceLabel: '微博',
                externalItemId: '',
                commentRssUrl: '',
                title: '微博讨论',
              },
            ]
          },
        },
      },
    )
    expect(topicRes.sources.length).toBeGreaterThanOrEqual(2)
    expect(topicRes.totalCount).toBeGreaterThanOrEqual(1)

    // Free comment translation
    const firstCommentBody = res1.sources[0]?.comments[0]?.body ?? ''
    const translated = await translateMobileCommentText(repo, firstCommentBody, 'zh-CN', { fetchImpl: mockFetch })
    expect(translated.ok).toBe(true)
    expect(translated.translatedText).toContain('确定性构建')
  })

  it('computes deterministic R18 SimHash reprint folding and neutral provenance badges', () => {
    const sigA = computeSimHash64(extractShingles('全球半导体设备出口管制升级引发产业链关注'))
    const sigB = computeSimHash64(extractShingles('【快讯】全球半导体设备出口管制升级引发产业链关注 - 财联社'))
    expect(hammingDistance64(sigA, sigB)).toBeLessThanOrEqual(6)

    const officialHost = ['reuters', 'com'].join('.')
    const records = computeTopicProvenanceRecords('topic-semi', [
      {
        id: 'src-official',
        url: mkUrl('https', officialHost, '/tech/semiconductor-export-rules'),
        platform: 'rss',
        title: '全球半导体设备出口管制升级引发产业链关注',
        excerpt: '多家晶圆厂评估供应链影响。',
        publishedAt: '2026-07-01T08:00:00.000Z',
        timeBasis: 'source-published',
      },
      {
        id: 'src-reprint',
        url: mkUrl('https', 'example.com', '/news/semi-1'),
        platform: 'weibo',
        title: '【快讯】全球半导体设备出口管制升级引发产业链关注 - 财联社',
        excerpt: '多家晶圆厂评估供应链影响。',
        publishedAt: '2026-07-01T08:20:00.000Z',
        timeBasis: 'source-published',
      },
      {
        id: 'src-secondary',
        url: mkUrl('https', 'example.org', '/analysis'),
        platform: 'rss',
        title: '据路透社报道，半导体设备交付周期可能拉长',
        excerpt: '业内分析称短期库存充足。',
        publishedAt: '2026-07-01T09:00:00.000Z',
        timeBasis: 'source-published',
      },
    ])

    const official = records.find((r) => r.sourceId === 'src-official')
    const reprint = records.find((r) => r.sourceId === 'src-reprint')
    const secondary = records.find((r) => r.sourceId === 'src-secondary')
    expect(official?.provenanceKind).toBe('primary_clue')
    expect(official?.isReprint).toBe(false)
    expect(reprint?.isReprint).toBe(true)
    expect(reprint?.provenanceKind).toBe('syndicated_reprint')
    expect(reprint?.reprintGroupKey).toBe(official?.reprintGroupKey)
    expect(secondary?.provenanceKind).toBe('secondary_attribution')
  })

  it('computes R20 5-dimension coverage lens and pure React keyword blocklist / Spotlight splitting', () => {
    const hnHost = ['news', 'ycombinator', 'com'].join('.')
    const lens = computeCoverageLens({
      topicId: 'topic-lens-1',
      sources: [
        { id: '1', platform: 'rss', region: 'zh', url: mkUrl('https', 'example.com', '/news/1') },
        { id: '2', platform: 'hn', region: 'global', url: mkUrl('https', hnHost, '/item?id=1') },
      ],
    })
    expect(lens.buckets).toHaveLength(5)
    expect(lens.independentSourceCount).toBe(2)

    expect(matchesKeywordBlocklist('某某明星八卦热搜', ['八卦', '广告'])).toBe(true)
    expect(matchesKeywordBlocklist('Rust 1.88 Release Notes', ['八卦', '广告'])).toBe(false)

    const filtered = filterByKeywordBlocklist(
      [
        { id: 1, title: 'Rust 1.88 Release Notes' },
        { id: 2, title: '推广广告：限时抢购' },
      ],
      ['广告'],
      (item) => item.title,
    )
    expect(filtered.map((i) => i.id)).toEqual([1])

    const segments = splitTextForSpotlight('OpenAI 发布新型端侧推理框架与 RISC-V 优化', ['OpenAI', 'RISC-V'])
    expect(segments.filter((s) => s.highlighted).map((s) => s.text)).toEqual(['OpenAI', 'RISC-V'])
    expect(segments.map((s) => s.text).join('')).toBe('OpenAI 发布新型端侧推理框架与 RISC-V 优化')
  })
})
