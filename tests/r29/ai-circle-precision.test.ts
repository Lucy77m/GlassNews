import { describe, expect, it } from 'vitest'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import { classifyAiCircle, detectAiCircleMetadata, resolveTopicAiCircle } from '@/lib/ai-circle'
import {
  countBroadAiClusters,
  filterClustersByCategory,
  isClusterAiCircle,
  resolveClusterAiCircleTier,
} from '@/lib/workspace-filters'
import { DEFAULT_SETTINGS, sanitizeSettings } from '@/settings/defaults'
import { computeClusterHeat } from '@/core/clustering/category-and-heat'

function makeCluster(overrides: Partial<TopicCluster> = {}): TopicCluster {
  return {
    id: overrides.id ?? 'topic-1',
    headline: overrides.headline ?? '普通议题',
    neutralSummary: overrides.neutralSummary ?? '',
    category: overrides.category ?? 'hot',
    isAiRelated: overrides.isAiRelated,
    aiCircleTier: overrides.aiCircleTier,
    aiTags: overrides.aiTags,
    tags: overrides.tags ?? [],
    heatIndex: overrides.heatIndex ?? 60,
    temperatureGapScore: 0,
    temperatureGapLabel: '',
    sparkline24h: [60],
    cnStances: [],
    enStances: [],
    sources: overrides.sources ?? [],
    hasDebate: false,
    hasSwarm: false,
    updatedAt: '2026-12-21T00:00:00.000Z',
  }
}

function makeSource(overrides: Partial<SourceItem> = {}): SourceItem {
  return {
    id: overrides.id ?? 's1',
    platform: overrides.platform ?? 'weibo',
    region: 'cn',
    title: overrides.title ?? '普通标题',
    excerpt: overrides.excerpt ?? '',
    url: overrides.url ?? 'https://example.org/1',
    publishedAt: overrides.publishedAt ?? '2026-12-21T00:00:00.000Z',
    engagementScore: overrides.engagementScore ?? 0,
    sentiment: 'neutral',
    sourceRank: overrides.sourceRank ?? 1,
    sourceLabel: overrides.sourceLabel,
    ...overrides,
  }
}

describe('R29 W1 · AI 圈高精度三层判定', () => {
  it('标题主判、摘要仅辅助：标题无关时摘要擦边词不拉入 AI 圈', () => {
    const result = classifyAiCircle({
      title: '周末公园游记：市民踏青赏花',
      excerpt: '文章顺带提到 OpenAI、ChatGPT、大模型、算力、论文、Hugging Face 与 benchmark 等一堆热词。',
    })
    expect(result).toEqual({ tier: 'none', isAiRelated: false, aiTags: [] })
    expect(detectAiCircleMetadata('普通社区通知', 'society')).toEqual({ isAiRelated: false, aiTags: [] })

    const upgraded = classifyAiCircle({
      title: 'AI 新突破引发热议',
      excerpt: 'OpenAI 开源新模型并发布基准测试，论文同步上线 arXiv。',
    })
    expect(upgraded.tier).toBe('core')
    expect(upgraded.isAiRelated).toBe(true)
  })

  it('移除孤立短 token o1/o3/o4/yi 与泛算力，保留品牌/版本上下文', () => {
    expect(classifyAiCircle({ title: 'O1 签证面签攻略分享', excerpt: '普通出行经验' }).tier).toBe('none')
    expect(classifyAiCircle({ title: 'O3 水价调整听证会召开' }).tier).toBe('none')
    expect(classifyAiCircle({ title: 'O4 标准征求意见稿发布' }).tier).toBe('none')
    expect(classifyAiCircle({ title: 'Yi 姓氏拼音起源科普' }).tier).toBe('none')
    expect(classifyAiCircle({ title: '企业算力开支与电费成本上升' }).tier).toBe('none')

    const versioned = classifyAiCircle({ title: 'OpenAI 发布 o3-mini 推理模型' })
    expect(versioned.tier).toBe('core')
    expect(versioned.aiTags).toContain('openai')
    const cnLab = classifyAiCircle({ title: '零一万物 Yi-Large 开源模型评测' })
    expect(cnLab.tier).toBe('core')
    expect(cnLab.aiTags).toContain('cn-labs')
  })

  it('强冲突域抑制：体育源/转会比赛/游戏嘉年华/消费电子/迷你主机标题无硬核语境判 none', () => {
    expect(
      classifyAiCircle({
        title: 'AI 预测本轮英超冠军归属',
        excerpt: 'OpenAI 与 ChatGPT 给出的预测',
        platform: 'dongqiudi',
      }).tier,
    ).toBe('none')
    expect(
      classifyAiCircle({
        title: '转会窗：球员用 ChatGPT 分析下家',
        excerpt: '球迷热议 AI 预测',
        platform: 'hupu',
      }).tier,
    ).toBe('none')
    expect(classifyAiCircle({ title: 'ChinaJoy 游戏嘉年华：AI 捏脸试玩排长队' }).tier).toBe('none')
    expect(classifyAiCircle({ title: '迷你主机评测：锐龙 AI 9 性能与功耗实测' }).tier).toBe('none')
    expect(classifyAiCircle({ title: '英伟达发布 RTX 5090 游戏显卡' }).tier).toBe('none')
    expect(classifyAiCircle({ title: '旗舰手机新品搭载 AI 拍照功能' }).tier).toBe('none')

    const override = classifyAiCircle({ title: '游戏嘉年华发布 AI 大模型推理芯片' })
    expect(override.tier).toBe('core')
  })

  it('区分 core 硬核核心与 broad 泛 AI 使用梗', () => {
    const meme = classifyAiCircle({ title: '豆包评价中国历史前十五的昏君' })
    expect(meme.tier).toBe('broad')
    expect(meme.isAiRelated).toBe(true)
    expect(meme.aiTags).toContain('cn-labs')

    const opinion = classifyAiCircle({
      title: '莫言对谈刘震云：在AI时代，作家应保留“人味”',
      category: 'society',
    })
    expect(opinion.tier).toBe('broad')
    expect(opinion.isAiRelated).toBe(true)
    expect(opinion.aiTags).toContain('voices')

    expect(classifyAiCircle({ title: 'OpenAI 发布 GPT-6.3 模型并开源权重' }).tier).toBe('core')
    expect(classifyAiCircle({ title: 'DeepSeek 与 Kimi 联合开源推理评估基准，英伟达算力集群吞吐翻倍' }).tier).toBe('core')
    expect(classifyAiCircle({ title: '英伟达发布 Blackwell B200 AI 芯片' }).tier).toBe('core')
    expect(classifyAiCircle({ title: '黄仁勋谈算力芯片与下一代数据中心' }).tier).toBe('core')
    expect(classifyAiCircle({ title: 'Anthropic releases new safety evaluation' }).tier).toBe('core')
  })

  it('专题级打破单源传染：主标题或核心来源多数决定分级', () => {
    const noiseSource = { title: '社区周末市集活动回顾', excerpt: '', category: 'society', aiCircleTier: 'none' as const }
    const coreSource = {
      title: 'OpenAI 发布 GPT-6.3 模型',
      excerpt: '开源权重同步发布',
      category: 'ai',
      aiCircleTier: 'core' as const,
    }
    const singleInfected = resolveTopicAiCircle({
      headline: '社区周末市集活动回顾',
      summary: '普通生活报道',
      category: 'society',
      sources: [coreSource, noiseSource, { ...noiseSource, title: '市民参与市集' }],
    })
    expect(singleInfected.tier).toBe('none')
    expect(singleInfected.isAiRelated).toBe(false)

    const majorityCore = resolveTopicAiCircle({
      headline: '社区周末市集活动回顾',
      summary: '普通生活报道',
      category: 'society',
      sources: [coreSource, { ...coreSource, title: 'DeepSeek 开源新模型' }, noiseSource],
    })
    expect(majorityCore.tier).toBe('core')

    const headlineCore = resolveTopicAiCircle({
      headline: 'OpenAI 发布 GPT-6.3',
      summary: '',
      category: 'tech',
      sources: [noiseSource],
    })
    expect(headlineCore.tier).toBe('core')

    const broad = resolveTopicAiCircle({
      headline: '豆包评价中国历史前十五的昏君',
      summary: '',
      category: 'culture',
      sources: [{ title: '豆包评价中国历史前十五的昏君', excerpt: '', category: 'culture', aiCircleTier: 'broad' }],
    })
    expect(broad.tier).toBe('broad')
  })

  it('AI 圈筛选默认只含 core，泛 AI 开关开启后才纳入 broad 并可统计 N', () => {
    const core = makeCluster({ id: 'core', headline: 'OpenAI 发布 GPT-6.3 模型', category: 'tech', aiCircleTier: 'core' })
    const broad = makeCluster({ id: 'broad', headline: '豆包评价中国历史前十五的昏君', category: 'culture', aiCircleTier: 'broad' })
    const none = makeCluster({ id: 'none', headline: '社区周末市集活动回顾', category: 'society', aiCircleTier: 'none' })
    const clusters = [core, broad, none]

    expect(resolveClusterAiCircleTier(core)).toBe('core')
    expect(resolveClusterAiCircleTier(broad)).toBe('broad')
    expect(isClusterAiCircle(core)).toBe(true)
    expect(isClusterAiCircle(broad)).toBe(false)
    expect(isClusterAiCircle(broad, { includeBroad: true })).toBe(true)
    expect(filterClustersByCategory(clusters, 'ai').map((c) => c.id)).toEqual(['core'])
    expect(filterClustersByCategory(clusters, 'ai', { includeBroad: true }).map((c) => c.id)).toEqual(['core', 'broad'])
    expect(countBroadAiClusters(clusters)).toBe(1)

    expect(DEFAULT_SETTINGS.reading.aiCircleIncludeBroadMentions).toBe(false)
    expect(sanitizeSettings({ version: 1 }).reading.aiCircleIncludeBroadMentions).toBe(false)
    expect(
      sanitizeSettings({ version: 1, reading: { aiCircleIncludeBroadMentions: true } }).reading.aiCircleIncludeBroadMentions,
    ).toBe(true)
  })
})

describe('R29 W1 · 热度非线性压缩防 100 饱和', () => {
  it('头版前排保持梯度且不出现多条 100 分饱和', () => {
    const now = Date.parse('2026-12-21T00:00:00.000Z')
    const platforms = ['weibo', 'zhihu', 'bilibili', 'douyin', 'baidu', 'toutiao', 'thepaper', 'wallstreetcn'] as const
    const heats: number[] = []
    for (let count = 1; count <= 8; count += 1) {
      const sources = Array.from({ length: count }, (_, index) => makeSource({
        id: `s-${count}-${index}`,
        platform: platforms[index]!,
        sourceRank: 1,
        engagementScore: 1_500_000,
        publishedAt: new Date(now).toISOString(),
      }))
      heats.push(computeClusterHeat(sources, now))
    }
    expect(new Set(heats).size).toBeGreaterThanOrEqual(6)
    expect(Math.max(...heats)).toBeLessThan(100)
    expect(heats.every((heat) => heat >= 10 && heat <= 99)).toBe(true)
    for (let i = 1; i < heats.length; i += 1) {
      expect(heats[i]!).toBeGreaterThanOrEqual(heats[i - 1]!)
    }

    const rssLead = computeClusterHeat([
      makeSource({ platform: 'rss', sourceRank: 1, publishedAt: new Date(now).toISOString() }),
    ], now)
    expect(rssLead).toBeGreaterThanOrEqual(46)
    expect(rssLead).toBeLessThanOrEqual(72)
  })
})
