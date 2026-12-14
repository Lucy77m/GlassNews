import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tempRoot = mkdtempSync(join(tmpdir(), 'glassnews-cluster-'))

vi.mock('electron', () => ({
  app: { getPath: () => tempRoot },
}))

const backend = await import('../electron/backend-service')
const {
  applyKeywordFilterToClusters,
  applyKeywordFilterToSources,
  categoryToDomainTheme,
  computeClusterHeat,
  computeTopicSimilarity,
  inferTopicCategory,
} = await import('../electron/backend/clustering')

describe('零 AI 聚类、6 档分类、降噪与本地全文搜索', () => {
  beforeEach(() => {
    backend.closeBackend()
    rmSync(join(tempRoot, 'glassnews.db'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-wal'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-shm'), { force: true })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('中文二元组与高信号实体加权能合并跨平台同题新闻，并受 48h 时间窗隔离', () => {
    const now = '2026-12-14T02:00:00.000Z'
    const scoreSameEvent = computeTopicSimilarity(
      {
        title: '英伟达发布新一代 Blackwell 芯片，推理算力翻倍',
        excerpt: '芯片能效大幅提升',
        publishedAt: now,
      },
      {
        headline: '英伟达 Blackwell 芯片正式量产，推理算力供应链迎利好',
        neutralSummary: '产业链订单持续增加',
        updatedAt: '2026-12-13T18:00:00.000Z',
      },
    )
    expect(scoreSameEvent).toBeGreaterThanOrEqual(0.24)

    const scoreStaleEvent = computeTopicSimilarity(
      {
        title: '英伟达发布新一代 Blackwell 芯片，推理算力翻倍',
        excerpt: '芯片能效大幅提升',
        publishedAt: now,
      },
      {
        headline: '英伟达发布新一代 Blackwell 芯片，推理算力翻倍',
        neutralSummary: '三年前的旧新闻',
        updatedAt: '2026-12-10T00:00:00.000Z',
      },
    )
    expect(scoreStaleEvent).toBe(0)
  })

  it('6 档通用分类规则准确归类并保留单源高排名热榜条目', async () => {
    expect(inferTopicCategory('DeepSeek 开源大模型推理芯片算力突破', 'hot')).toBe('tech')
    expect(inferTopicCategory('央行降息预期升温，A股与港股集体走强', 'hot')).toBe('finance')
    expect(inferTopicCategory('国务院发布医保与高校就业新政策通报', 'hot')).toBe('society')
    expect(inferTopicCategory('年度电影票房破纪录，独立游戏获大奖', 'hot')).toBe('culture')
    expect(inferTopicCategory('今天心情不错大家都在讨论周末去哪吃顿好的', 'hot')).toBe('hot')
    expect(categoryToDomainTheme('tech')).toBe('ai')
    expect(categoryToDomainTheme('society')).toBe('governance')

    const heatSingleTop = computeClusterHeat([
      {
        id: 's1',
        platform: 'weibo',
        region: 'cn',
        title: '微博热搜第一',
        excerpt: '热度飙升',
        url: 'https://s.weibo.com/1',
        publishedAt: '2026-12-14T00:00:00.000Z',
        engagementScore: 1500000,
        sentiment: 'neutral',
        sourceRank: 1,
      },
    ])
    const heatMulti = computeClusterHeat([
      {
        id: 's1',
        platform: 'weibo',
        region: 'cn',
        title: '共振话题',
        excerpt: 'a',
        url: 'https://s.weibo.com/1',
        publishedAt: '2026-12-14T00:00:00.000Z',
        engagementScore: 1500000,
        sentiment: 'neutral',
        sourceRank: 1,
      },
      {
        id: 's2',
        platform: 'zhihu',
        region: 'cn',
        title: '共振话题',
        excerpt: 'b',
        url: 'https://www.zhihu.com/question/1',
        publishedAt: '2026-12-14T00:00:00.000Z',
        engagementScore: 900000,
        sentiment: 'positive',
        sourceRank: 2,
      },
    ])
    expect(heatSingleTop).toBeGreaterThanOrEqual(40)
    expect(heatMulti).toBeGreaterThan(heatSingleTop)
  })

  it('关键词屏蔽过滤与关心词置顶标记在专题与频道流均生效', () => {
    const filteredSources = applyKeywordFilterToSources(
      [
        { title: '某明星八卦绯闻', excerpt: '娱乐热搜' },
        { title: '普通行业周报', excerpt: '常规进展' },
        { title: 'OpenAI 发布新推理模型', excerpt: '开发者生态关注' },
      ],
      ['八卦'],
      ['openai'],
    )
    expect(filteredSources).toHaveLength(2)
    expect(filteredSources[0]?.title).toContain('OpenAI')
    expect(filteredSources[0]?.boosted).toBe(true)

    const mockClusters = [
      {
        id: 'c1',
        headline: '常规社会新闻',
        neutralSummary: '民生通知',
        tags: [],
        heatIndex: 50,
        temperatureGapScore: 0,
        temperatureGapLabel: '',
        sparkline24h: [50],
        cnStances: [],
        enStances: [],
        sources: [],
        hasDebate: false,
        hasSwarm: false,
        updatedAt: '2026-12-14T00:00:00.000Z',
      },
      {
        id: 'c2',
        headline: '娱乐八卦传闻',
        neutralSummary: '营销号消息',
        tags: [],
        heatIndex: 80,
        temperatureGapScore: 0,
        temperatureGapLabel: '',
        sparkline24h: [80],
        cnStances: [],
        enStances: [],
        sources: [],
        hasDebate: false,
        hasSwarm: false,
        updatedAt: '2026-12-14T00:00:00.000Z',
      },
      {
        id: 'c3',
        headline: '开源芯片最新进展',
        neutralSummary: 'RISC-V 生态加速',
        tags: [],
        heatIndex: 45,
        temperatureGapScore: 0,
        temperatureGapLabel: '',
        sparkline24h: [45],
        cnStances: [],
        enStances: [],
        sources: [],
        hasDebate: false,
        hasSwarm: false,
        updatedAt: '2026-12-14T00:00:00.000Z',
      },
    ]
    const filteredClusters = applyKeywordFilterToClusters(mockClusters, ['八卦'], ['芯片'])
    expect(filteredClusters.map((c) => c.id)).toEqual(['c3', 'c1'])
    expect(filteredClusters[0]?.boosted).toBe(true)
  })

  it('searchBackendLocal 支持跨议题、信源与正文缓存的本地多词检索', async () => {
    await backend.captureBackendSource({
      title: '本地知识库与零依赖架构实践',
      excerpt: '围绕 SQLite WAL 与全文索引设计',
      url: 'https://example.test/post/local-first',
      rawInput: 'https://example.test/post/local-first\n本地知识库与零依赖架构实践',
    })

    const articleHtml = `<!doctype html><html><head><title>本地知识库实践</title></head><body><article><h1>本地知识库实践</h1><p>在 Electron 单栈方案中，利用 node:sqlite 存储清洗后的结构化正文段落，可以实现完全离线的毫秒级检索体验，尤其适合长文精读场景。</p><p>第二段补充说明了离线全文检索如何避免依赖外部云端数据库。</p></article></body></html>`
    const fetchArticle = vi.fn().mockResolvedValue(
      new Response(articleHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }),
    )
    const doc = await backend.readBackendArticle(
      { url: 'https://example.test/post/local-first', title: '本地知识库实践' },
      { fetchImpl: fetchArticle, retries: 0 },
    )
    expect(doc.status).toBe('ok')

    const hits = backend.searchBackendLocal({ query: '离线 精读' })
    expect(hits.some((h) => h.kind === 'article' && h.url === 'https://example.test/post/local-first')).toBe(true)

    const topicHits = backend.searchBackendLocal({ query: 'SQLite 零依赖' })
    expect(topicHits.some((h) => h.kind === 'topic' || h.kind === 'source')).toBe(true)
  })
})

afterAll(() => {
  backend.closeBackend()
  rmSync(tempRoot, { recursive: true, force: true })
})
