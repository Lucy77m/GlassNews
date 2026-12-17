import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TopicCluster } from '@/contracts/glassnews'
import { detectAiCircleMetadata } from '@/lib/ai-circle'
import { buildOpmlDocument, parseOpmlUrls } from '@/lib/opml'
import { buildRsshubRouteUrl } from '@/lib/rsshub-presets'
import { filterAiClustersBySubtag, filterClustersByCategory } from '@/lib/workspace-filters'

const tempRoot = mkdtempSync(join(tmpdir(), 'glassnews-r5-ai-'))

vi.mock('electron', () => ({
  app: { getPath: () => tempRoot },
}))

const backend = await import('../electron/backend-service')
const { getDatabase } = await import('../electron/backend/database')

function makeCluster(overrides: Partial<TopicCluster> = {}): TopicCluster {
  return {
    id: overrides.id ?? 'topic-1',
    headline: overrides.headline ?? '测试标题',
    neutralSummary: overrides.neutralSummary ?? '测试摘要',
    category: overrides.category ?? 'hot',
    isAiRelated: overrides.isAiRelated,
    aiTags: overrides.aiTags,
    tags: overrides.tags ?? [],
    heatIndex: overrides.heatIndex ?? 60,
    temperatureGapScore: 0,
    temperatureGapLabel: '等待更多中英文信号',
    sparkline24h: [60],
    cnStances: [],
    enStances: [],
    sources: overrides.sources ?? [],
    hasDebate: false,
    hasSwarm: false,
    updatedAt: '2026-12-14T00:00:00.000Z',
  }
}

describe('Stage R5 AI 圈跨板块识别、OPML/RSSHub 与 SQLite v5 持久化', () => {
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

  it('detects wide-net AI circle metadata accurately without English substring false positives', () => {
    expect(
      detectAiCircleMetadata('Iran claims three oil tankers hit mines and main train service delayed', 'society'),
    ).toEqual({ isAiRelated: false, aiTags: [] })

    const mathBreakthrough = detectAiCircleMetadata(
      'OpenAI announces breakthrough as mathematicians solve conjecture using reasoning models',
      'hot',
    )
    expect(mathBreakthrough.isAiRelated).toBe(true)
    expect(mathBreakthrough.aiTags).toContain('openai')
    expect(mathBreakthrough.aiTags).toContain('science')

    const voiceHit = detectAiCircleMetadata(
      '莫言对谈刘震云：在AI时代，作家应保留“人味”',
      'society',
    )
    expect(voiceHit.isAiRelated).toBe(true)
    expect(voiceHit.aiTags).toContain('voices')

    const cnLabsHit = detectAiCircleMetadata(
      'DeepSeek 与 Kimi 联合开源推理评估基准，英伟达算力集群吞吐翻倍',
      'tech',
    )
    expect(cnLabsHit.isAiRelated).toBe(true)
    expect(cnLabsHit.aiTags).toEqual(expect.arrayContaining(['deepseek', 'kimi', 'compute']))
  })

  it('keeps original category for cross-domain news while also surfacing it in AI circle without duplicating All', async () => {
    await backend.syncBackendAll({
      networkMode: 'cn-direct',
      enabledAdapterIds: ['cls', 'chinanews'],
      retries: 0,
      fetchImpl: async (input) => {
        const u = String(input)
        if (u.includes('cls.cn')) {
          return new Response(
            JSON.stringify({
              data: {
                roll_data: [
                  {
                    id: 1001,
                    title: '财联社：英伟达财报超预期带动A股算力股集体涨停',
                    brief: '券商看好人工智能算力与芯片需求。',
                    shareurl: 'https://www.cls.cn/detail/1001',
                    ctime: 1797180000,
                  },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(
          `<?xml version="1.0" encoding="utf-8"?><rss><channel><item><guid>cn-ai-1</guid><title>莫言谈AI时代文学创作</title><description>作家呼吁保持人的温度</description><link>https://www.chinanews.com.cn/cul/2026/12-13/1.shtml</link></item></channel></rss>`,
          { status: 200, headers: { 'content-type': 'text/xml; charset=utf-8' } },
        )
      },
    })

    const schemaVersion = getDatabase()
      .prepare("SELECT value FROM schema_meta WHERE key = 'version'")
      .get() as { value: string }
    expect(schemaVersion.value).toBe('17')

    // 重载数据库验证 is_ai_related 与 ai_tags_json 已持久化
    backend.closeBackend()
    const reloadedClusters = backend.listBackendClusters()
    expect(reloadedClusters).toHaveLength(2)

    const clsTopic = reloadedClusters.find((c) => c.sources[0]?.platform === 'cls')!
    expect(clsTopic.category).toBe('finance')
    expect(clsTopic.isAiRelated).toBe(true)
    expect(clsTopic.aiTags).toContain('compute')

    const allClusters = filterClustersByCategory(reloadedClusters, 'all')
    const financeClusters = filterClustersByCategory(reloadedClusters, 'finance')
    const aiClusters = filterClustersByCategory(reloadedClusters, 'ai')

    expect(allClusters).toHaveLength(2) // 不重复计数
    expect(financeClusters.map((c) => c.id)).toContain(clsTopic.id) // 保留在财经快讯
    expect(aiClusters.map((c) => c.id)).toContain(clsTopic.id) // 同步汇入 AI 圈

    const computeFiltered = filterAiClustersBySubtag(aiClusters, 'compute')
    expect(computeFiltered.map((c) => c.id)).toEqual([clsTopic.id])
  })

  it('parses and exports OPML safely and builds validated RSSHub route URLs', () => {
    const opmlXml = buildOpmlDocument({
      cnRssPresets: [
        { id: 'ifanr', label: '爱范儿 & 科技', url: 'https://www.ifanr.com/feed', category: 'ai', enabled: true },
        { id: 'off', label: 'Disabled', url: 'https://disabled.example.com/rss', category: 'tech', enabled: false },
      ],
      globalRssPresets: [
        { id: 'openai', label: 'OpenAI News', url: 'https://openai.com/news/rss.xml', category: 'ai', enabled: true },
      ],
      customRssUrls: ['https://example.com/custom.xml', 'https://www.ifanr.com/feed'],
    })

    expect(opmlXml).toContain('https://www.ifanr.com/feed')
    expect(opmlXml).not.toContain('disabled.example.com')

    const parsed = parseOpmlUrls(`
      ${opmlXml}
      <outline xmlUrl="javascript:alert(1)" title="bad" />
      <outline xmlUrl="https://openai.com/news/rss.xml" title="dup" />
    `)
    expect(parsed.map((item) => item.url)).toEqual([
      'https://www.ifanr.com/feed',
      'https://openai.com/news/rss.xml',
      'https://example.com/custom.xml',
    ])

    expect(buildRsshubRouteUrl('https://rsshub.example.com', '/twitter/user/{param}', '@OpenAI')).toBe(
      'https://rsshub.example.com/twitter/user/OpenAI',
    )
    expect(buildRsshubRouteUrl('https://rsshub.example.com/sub/', '/github/release/{param}', 'openai/codex')).toBe(
      'https://rsshub.example.com/sub/github/release/openai/codex',
    )
    expect(buildRsshubRouteUrl('https://rsshub.example.com', '/twitter/user/{param}', '../etc/passwd')).toBeNull()
    expect(buildRsshubRouteUrl('ftp://rsshub.example.com', '/twitter/user/{param}', 'OpenAI')).toBeNull()

    const fallbackAiCluster = makeCluster({
      id: 'legacy-topic',
      headline: 'Anthropic releases new safety evaluation',
      neutralSummary: 'Claude evaluation report',
      category: 'tech',
    })
    expect(filterClustersByCategory([fallbackAiCluster], 'ai')).toHaveLength(1)
  })
})
