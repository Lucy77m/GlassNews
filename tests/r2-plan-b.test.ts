import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import { toggleSavedArticle, markSavedArticleRead } from '@/lib/workspace-actions'
import {
  applyKeywordFilterToClustersClient,
  CATEGORY_ORDER,
  filterClustersByCategory,
  normalizeCategoryFilter,
  normalizeViewId,
  resolveClusterCategory,
  resolveLegacyAiDeskTab,
} from '@/lib/workspace-filters'
import { createWorkspaceFromSeeds, sanitizeWorkspace } from '@/lib/workspace-store'

const ROOT_DIR = resolve(__dirname, '..')

function makeSource(overrides: Partial<SourceItem> = {}): SourceItem {
  return {
    id: overrides.id ?? 'src-1',
    platform: overrides.platform ?? 'cls',
    region: overrides.region ?? 'cn',
    title: overrides.title ?? '国产大模型推理效率提升',
    excerpt: overrides.excerpt ?? '多家机构发布实测数据。',
    url: overrides.url ?? 'https://www.cls.cn/detail/1001',
    publishedAt: overrides.publishedAt ?? '2026-12-14T01:00:00.000Z',
    engagementScore: overrides.engagementScore ?? 80,
    sentiment: overrides.sentiment ?? 'positive',
    category: overrides.category,
  }
}

function makeCluster(overrides: Partial<TopicCluster> = {}): TopicCluster {
  return {
    id: overrides.id ?? 'topic-1',
    headline: overrides.headline ?? '测试热点标题',
    neutralSummary: overrides.neutralSummary ?? '测试热点摘要',
    category: overrides.category,
    domainTheme: overrides.domainTheme,
    tags: overrides.tags ?? ['科技'],
    heatIndex: overrides.heatIndex ?? 60,
    temperatureGapScore: overrides.temperatureGapScore ?? 0,
    temperatureGapLabel: overrides.temperatureGapLabel ?? '跨平台热议',
    sparkline24h: overrides.sparkline24h ?? [40, 60],
    cnStances: overrides.cnStances ?? [],
    enStances: overrides.enStances ?? [],
    sources: overrides.sources ?? [makeSource()],
    hasDebate: false,
    hasSwarm: false,
    updatedAt: overrides.updatedAt ?? '2026-12-14T01:00:00.000Z',
  }
}

describe('Stage R2 Plan B navigation, filters, saved articles, and zero-mock guards', () => {
  it('maps Plan B views and 8-tier categories losslessly from legacy settings', () => {
    expect(CATEGORY_ORDER).toEqual(['all', 'ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'])
    expect(normalizeViewId('pulse')).toBe('realtime')
    expect(normalizeViewId('channels')).toBe('channels')
    expect(normalizeViewId('watchlist')).toBe('watchlist')
    expect(normalizeViewId('debate')).toBe('ai_desk')
    expect(normalizeViewId('ledger')).toBe('ai_desk')
    expect(normalizeViewId('unknown')).toBe('realtime')

    expect(resolveLegacyAiDeskTab('ledger')).toBe('ledger')
    expect(resolveLegacyAiDeskTab('swarm')).toBe('swarm')
    expect(resolveLegacyAiDeskTab('debate')).toBe('debate')

    expect(normalizeCategoryFilter('ai')).toBe('ai')
    expect(normalizeCategoryFilter('governance')).toBe('society')
    expect(normalizeCategoryFilter('creator')).toBe('culture')
    expect(normalizeCategoryFilter('finance')).toBe('finance')
    expect(normalizeCategoryFilter('invalid')).toBe('all')
  })

  it('filters clusters by 6-tier category and applies mute/boost keywords accurately', () => {
    const c1 = makeCluster({ id: 't1', headline: '央行降准释放流动性', category: 'finance' })
    const c2 = makeCluster({ id: 't2', headline: '某明星综艺八卦热搜', category: 'culture' })
    const c3 = makeCluster({ id: 't3', headline: 'DeepSeek 新开源推理方案公布', category: 'tech' })

    expect(resolveClusterCategory(c1)).toBe('finance')
    expect(filterClustersByCategory([c1, c2, c3], 'tech').map((c) => c.id)).toEqual(['t3'])

    const filtered = applyKeywordFilterToClustersClient([c1, c2, c3], ['八卦'], ['DeepSeek'])
    expect(filtered.mutedCount).toBe(1)
    expect(filtered.visible.map((c) => c.id)).toEqual(['t3', 't1'])
    expect(filtered.visible[0].boosted).toBe(true)
    expect(filtered.visible[1].boosted).toBeFalsy()
  })

  it('toggles saved articles, tracks read state, and stays compatible with legacy workspace files', () => {
    const now = new Date('2026-12-14T02:00:00.000Z')
    let ws = createWorkspaceFromSeeds([], [], now)
    const src = makeSource({ url: 'https://www.ithome.com/0/800/123.htm', title: 'IT之家快讯' })

    const added = toggleSavedArticle(ws, src, 'topic-9', now)
    expect(added.saved).toBe(true)
    ws = added.workspace
    expect(ws.savedArticles).toHaveLength(1)
    expect(ws.savedArticles?.[0].readAt).toBeUndefined()

    ws = markSavedArticleRead(ws, src.url, new Date('2026-12-14T02:05:00.000Z'))
    expect(ws.savedArticles?.[0].readAt).toBe('2026-12-14T02:05:00.000Z')

    const removed = toggleSavedArticle(ws, src, 'topic-9', now)
    expect(removed.saved).toBe(false)
    expect(removed.workspace.savedArticles).toHaveLength(0)

    const { savedArticles: _omitted, ...legacyShape } = ws
    const sanitizedLegacy = sanitizeWorkspace(legacyShape, [], [], now)
    expect(sanitizedLegacy.savedArticles).toEqual([])
  })

  it('removes mock fallback from App.tsx and keeps ArticleReaderPane free of unsafe HTML/CORS patterns', () => {
    const appCode = readFileSync(resolve(ROOT_DIR, 'src/app/App.tsx'), 'utf8')
    expect(appCode).not.toContain("@/data/mock")

    const readerCode = readFileSync(resolve(ROOT_DIR, 'src/components/reader/ArticleReaderPane.tsx'), 'utf8')
    const readerBodyCode = readFileSync(resolve(ROOT_DIR, 'src/components/reader/ArticleReaderBody.tsx'), 'utf8')
    expect(readerCode).not.toContain('dangerouslySetInnerHTML')
    expect(readerBodyCode).not.toContain('dangerouslySetInnerHTML')
    const bodyStart = readerBodyCode.indexOf('<div data-reader-body')
    expect(bodyStart).toBeGreaterThan(0)
    const articleBody = readerBodyCode.slice(bodyStart)
    expect(articleBody).not.toMatch(/data-glass-host|<(?:GlassTabs|GlassButtonGroup|GlassButton)\b/)
    const blocks = readFileSync(resolve(ROOT_DIR, 'src/components/reader/ArticleBlockList.tsx'), 'utf8')
    expect(blocks).toContain('loadProxiedImage')
    expect(blocks).not.toMatch(/dangerouslySetInnerHTML|data-glass-host|<(?:GlassTabs|GlassButtonGroup|GlassButton)\b/)
  })
})
