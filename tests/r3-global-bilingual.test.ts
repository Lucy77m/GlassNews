import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tempRoot = mkdtempSync(join(tmpdir(), 'glassnews-r3-'))

vi.mock('electron', () => ({
  app: { getPath: () => tempRoot },
}))

const backend = await import('../electron/backend-service')
const { listRegisteredAdapters } = await import('../electron/backend/sources/registry')
const { hnAdapter } = await import('../electron/backend/sources/global/hn')
const { githubAdapter, parseGitHubTrendingHtml } = await import(
  '../electron/backend/sources/global/github'
)
const { producthuntAdapter } = await import('../electron/backend/sources/global/producthunt')
const { anthropicAdapter } = await import('../electron/backend/sources/global/anthropic')
const { redditAdapter } = await import('../electron/backend/sources/global/reddit')
const { isValidProxyUrl } = await import('../electron/backend/net-client')
const { computeTopicSimilarity, inferTopicCategory } = await import(
  '../electron/backend/clustering'
)

function okResponse(body: string, contentType = 'application/json', url = 'https://example.com') {
  return {
    ok: true,
    status: 200,
    url,
    headers: new Headers({ 'content-type': contentType }),
    arrayBuffer: async () => Buffer.from(body, 'utf8'),
  } as unknown as Response
}

function failResponse(status: number, body = 'forbidden', url = 'https://example.com') {
  return {
    ok: false,
    status,
    url,
    headers: new Headers({ 'content-type': 'text/plain' }),
    arrayBuffer: async () => Buffer.from(body, 'utf8'),
  } as unknown as Response
}

describe('Stage R3 global adapters, proxy validation, and zero-AI cross-lingual resonance', () => {
  beforeEach(() => {
    backend.closeBackend()
    rmSync(join(tempRoot, 'glassnews.db'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-wal'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-shm'), { force: true })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  afterAll(() => {
    backend.closeBackend()
    rmSync(tempRoot, { recursive: true, force: true })
  })

  it('registers global adapters cleanly while isolating cn-direct from global mode', () => {
    const cnOnly = listRegisteredAdapters('cn-direct')
    const globalAll = listRegisteredAdapters('global')

    expect(cnOnly.every((a) => a.networkTier === 'cn-direct')).toBe(true)
    expect(cnOnly).toHaveLength(29)
    // R15/R22 新增默认关闭的可选源包适配器（hf_papers / polymarket / zhihu_daily），默认开箱集保持不变
    expect(globalAll).toHaveLength(36)
    expect(globalAll.find((a) => a.id === 'hf_papers')).toMatchObject({ defaultEnabled: false, packId: 'ai-research' })
    expect(globalAll.find((a) => a.id === 'polymarket')).toMatchObject({ defaultEnabled: false, packId: 'macro-markets' })
    expect(globalAll.find((a) => a.id === 'zhihu_daily')).toMatchObject({ defaultEnabled: false, packId: 'cn-culture-community' })
    expect(globalAll.find((a) => a.id === 'hn')?.defaultEnabled).toBe(true)
    expect(globalAll.find((a) => a.id === 'github')?.defaultEnabled).toBe(true)
    expect(globalAll.find((a) => a.id === 'producthunt')?.defaultEnabled).toBe(true)
    expect(globalAll.find((a) => a.id === 'anthropic')?.defaultEnabled).toBe(true)
    expect(globalAll.some((a) => a.id === 'reddit')).toBe(false)
    expect(globalAll.find(a => a.id === 'googletrends')?.defaultEnabled).toBe(true)

    expect(isValidProxyUrl('http://127.0.0.1:7890')).toBe(true)
    expect(isValidProxyUrl('socks5://127.0.0.1:7891')).toBe(true)
    expect(isValidProxyUrl('javascript:alert(1)')).toBe(false)
  })

  it('parses Hacker News (with Firebase fallback), GitHub Trending, Product Hunt, and Reddit errors honestly', async () => {
    const hnItems = await hnAdapter.fetchItems({
      retries: 0,
      fetchImpl: async (url) => {
        const s = String(url)
        if (s.includes('hn.algolia.com')) {
          return failResponse(503, 'upstream busy', s)
        }
        if (s.includes('topstories.json')) {
          return okResponse(JSON.stringify([42001]), 'application/json', s)
        }
        return okResponse(
          JSON.stringify({
            id: 42001,
            title: 'DeepSeek open-sources inference kernel',
            url: 'https://github.com/deepseek-ai/DeepSeek-R1',
            score: 412,
            descendants: 89,
            by: 'alice',
            time: 1765680000,
          }),
          'application/json',
          s,
        )
      },
    })
    expect(hnItems).toHaveLength(1)
    expect(hnItems[0].title).toContain('DeepSeek')
    expect(hnItems[0].engagementScore).toBe(412)
    expect(hnItems[0].heatRaw).toContain('412 pts')

    const ghHtml = `
      <article class="Box-row">
        <h2><a href="/deepseek-ai/DeepSeek-R1">deepseek-ai / DeepSeek-R1</a></h2>
        <p>Open-weight reasoning model suite</p>
        <span itemprop="programmingLanguage">Python</span>
        <a href="/deepseek-ai/DeepSeek-R1/stargazers">92,100</a>
        <span>1,240 stars today</span>
      </article>
    `
    const ghParsed = parseGitHubTrendingHtml(ghHtml, new Date('2026-12-14T00:00:00.000Z'))
    expect(ghParsed).toHaveLength(1)
    expect(ghParsed[0].url).toBe('https://github.com/deepseek-ai/DeepSeek-R1')
    expect(ghParsed[0].engagementScore).toBe(1240)

    const phItems = await producthuntAdapter.fetchItems({
      retries: 0,
      fetchImpl: async () =>
        okResponse(
          `<?xml version="1.0" encoding="UTF-8"?>
          <feed xmlns="http://www.w3.org/2005/Atom">
            <entry>
              <id>ph-1</id>
              <title>GlassReader</title>
              <link rel="alternate" href="https://www.producthunt.com/posts/glassreader" />
              <published>2026-12-14T01:00:00Z</published>
              <summary>Editorial news reader</summary>
            </entry>
          </feed>`,
          'application/atom+xml',
        ),
    })
    expect(phItems).toHaveLength(1)
    expect(phItems[0].title).toBe('GlassReader')

    await expect(
      redditAdapter.fetchItems({
        retries: 0,
        fetchImpl: async () => failResponse(403, 'Blocked'),
      }),
    ).rejects.toThrow('HTTP 403')

    const ghFetched = await githubAdapter.fetchItems({
      retries: 0,
      fetchImpl: async () => okResponse(ghHtml, 'text/html'),
    })
    expect(ghFetched).toHaveLength(1)

    const anthropicHtml = `
      <main>
        <a href="/news/announcements">Announcements</a>
        <a href="/news/claude-4-5-research-update"><h2>Introducing Claude 4.5 with stronger mathematical reasoning</h2><p>New benchmark gains across math and coding.</p></a>
      </main>
    `
    const anthropicItems = await anthropicAdapter.fetchItems({
      retries: 0,
      fetchImpl: async () => okResponse(anthropicHtml, 'text/html', 'https://www.anthropic.com/news'),
    })
    expect(anthropicItems).toHaveLength(1)
    expect(anthropicItems[0]?.title).toContain('Claude 4.5')
    expect(anthropicItems[0]?.url).toBe('https://www.anthropic.com/news/claude-4-5-research-update')
  })

  it('prevents EN substring false categories (e.g. claims matching ai) and clusters cross-lingual topics safely', () => {
    expect(inferTopicCategory('Iran claims three oil tankers hit mines in Hormuz', 'hot')).toBe(
      'finance',
    )
    expect(inferTopicCategory('Federal Reserve holds interest rates steady amid inflation concerns', 'hot')).toBe(
      'finance',
    )
    expect(inferTopicCategory('Senate passes new privacy regulation after antitrust hearing', 'hot')).toBe(
      'society',
    )
    expect(inferTopicCategory('Nintendo Switch 2 holiday game bundle tops sales charts', 'hot')).toBe(
      'culture',
    )

    const now = '2026-12-14T02:00:00.000Z'

    // Cross-lingual positive: Nvidia + Blackwell + chip/launch -> strong resonance
    const nvidiaMatch = computeTopicSimilarity(
      {
        title: 'Nvidia launches new Blackwell chip for faster AI inference',
        excerpt: 'GPU throughput doubles in data center tests.',
        publishedAt: now,
        url: 'https://example.com/en-nvidia',
      },
      {
        headline: '英伟达正式发布新一代 Blackwell 芯片，算力推理翻倍',
        neutralSummary: '数据中心 GPU 能效显著提升',
        updatedAt: '2026-12-14T01:00:00.000Z',
        sourceUrls: ['https://example.com/cn-nvidia'],
      },
    )
    expect(nvidiaMatch).toBeGreaterThanOrEqual(0.24)

    // Cross-lingual positive via canonical GitHub URL reference
    const urlMatch = computeTopicSimilarity(
      {
        title: 'deepseek-ai/DeepSeek-R1',
        excerpt: 'Open reasoning weights',
        publishedAt: now,
        url: 'https://github.com/deepseek-ai/DeepSeek-R1?utm_source=hn',
      },
      {
        headline: '某开发者社区热议开源推理项目',
        neutralSummary: '项目地址 https://www.github.com/deepseek-ai/DeepSeek-R1/',
        updatedAt: '2026-12-14T01:30:00.000Z',
        sourceUrls: ['https://juejin.cn/post/123456'],
      },
    )
    expect(urlMatch).toBeGreaterThanOrEqual(0.8)

    // Anti-false-merge negative: only shares 1 entity ('apple') and unrelated events
    const falseMerge = computeTopicSimilarity(
      {
        title: 'Apple quarterly services revenue beats expectations',
        excerpt: 'Strong App Store growth.',
        publishedAt: now,
      },
      {
        headline: '苹果宣布召回部分旧款电源适配器',
        neutralSummary: '用户可免费更换配件',
        updatedAt: '2026-12-14T01:30:00.000Z',
      },
    )
    expect(falseMerge).toBe(0)
  })

  it('only syncs global adapters in global mode and lights up bilingual stances + gap label', async () => {
    const requestedUrls: string[] = []
    const cnOnlySync = await backend.syncBackendAll({
      networkMode: 'cn-direct',
      enabledAdapterIds: ['cls', 'hn'],
      retries: 0,
      fetchImpl: async (input) => {
        const u = String(input)
        requestedUrls.push(u)
        if (u.includes('cls.cn')) {
          return okResponse(
            JSON.stringify({
              data: {
                roll_data: [
                  {
                    id: 901,
                    title: '英伟达 Blackwell 芯片发布并加速量产，推理突破获利好',
                    brief: '多家机构看好算力需求突破。',
                    ctime: Math.floor(Date.now() / 1000) - 3600,
                    shareurl: 'https://www.cls.cn/detail/901',
                  },
                ],
              },
            }),
          )
        }
        return failResponse(500, 'unexpected', u)
      },
    })
    expect(cnOnlySync.ok).toBe(true)
    expect(requestedUrls.some((u) => u.includes('hn.algolia.com'))).toBe(false)

    const globalSync = await backend.syncBackendAll({
      networkMode: 'global',
      enabledAdapterIds: ['cls', 'hn'],
      retries: 0,
      fetchImpl: async (input) => {
        const u = String(input)
        if (u.includes('cls.cn')) {
          return okResponse(
            JSON.stringify({
              data: {
                roll_data: [
                  {
                    id: 901,
                    title: '英伟达 Blackwell 芯片发布并加速量产，推理突破获利好',
                    brief: '多家机构看好算力需求突破。',
                    ctime: Math.floor(Date.now() / 1000) - 3600,
                    shareurl: 'https://www.cls.cn/detail/901',
                  },
                ],
              },
            }),
          )
        }
        if (u.includes('hn.algolia.com')) {
          return okResponse(
            JSON.stringify({
              hits: [
                {
                  objectID: '888',
                  title: 'Nvidia Blackwell chip rollout sparks supply delay concern and risk',
                  url: 'https://example.com/hn-blackwell',
                  points: 320,
                  num_comments: 110,
                  author: 'tester',
                  created_at: new Date(Date.now() - 2400_000).toISOString(),
                },
              ],
            }),
          )
        }
        return failResponse(404, 'not mocked', u)
      },
    })

    expect(globalSync.ok).toBe(true)
    const clusters = backend.listBackendClusters()
    const resonated = clusters.find(
      (c) => c.cnStances.length > 0 && c.enStances.length > 0,
    )
    expect(resonated).toBeDefined()
    expect(resonated?.headline).toContain('英伟达')
    expect(resonated?.temperatureGapScore).toBeGreaterThan(0)
    expect(resonated?.temperatureGapLabel).not.toBe('等待更多中英文信号')
  })
})
