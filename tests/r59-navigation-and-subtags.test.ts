import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import {
  moveNavigationCategoryByStep, reorderNavigationCategory, resetNavigationCategoryOrder,
  resolveSidebarCategoryModel, toggleNavigationCategoryPin,
} from '@/lib/category-preferences'
import { getBuiltInSubtags, orderSubfilterItems, resolveCategorySubtags } from '@/lib/category-subtags'
import { buildGroupedChannelDirectory } from '@/lib/channel-directory'
import { buildCustomTopicIndex, matchCustomTopic, parseTopicKeywords } from '@/lib/custom-topic-matcher'
import { computeKeyForSettings, getCachedTranslationText, hydrateTranslationStore, resetTranslationStoreForTests } from '@/lib/translation-store'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter } from '@/platform'
import { cloneDefaultSettings, validateSettingsImportJson, sanitizeSettings, serializeSettingsForExport } from '@/settings/defaults'
import type { CustomTopicRule } from '@/settings/schema'

const time = '2026-12-14T03:00:00.000Z'
const baseRule: CustomTopicRule = {
  id: 'league', label: '联赛观察', keywords: ['湖人'], scope: 'all', createdAt: time, promotedToSidebar: true,
}
const source = (title: string, extra: Partial<SourceItem> = {}): SourceItem => ({
  id: title, title, region: 'cn', platform: 'rss', excerpt: '', url: 'https://example.test/article',
  publishedAt: time, engagementScore: 1, sentiment: 'neutral', ...extra,
})
const cluster = (headline: string, category: TopicCluster['category'], sources: SourceItem[] = []): TopicCluster => ({
  id: headline, headline, category, sources, neutralSummary: '', tags: [], heatIndex: 1,
  temperatureGapScore: 0, temperatureGapLabel: '', sparkline24h: [], cnStances: [], enStances: [],
  hasDebate: false, hasSwarm: false, updatedAt: time,
})

afterEach(() => {
  resetTranslationStoreForTests()
  resetPlatformAdapter()
})

describe('R5.9 navigation preferences', () => {
  it('migrates old settings, sanitizes imports and keeps arrays stable on export', () => {
    expect(sanitizeSettings({ version: 1 }).navigation).toEqual(cloneDefaultSettings().navigation)
    const settings = sanitizeSettings({
      navigation: {
        categoryOrder: ['all', 'missing', 'sports', 'sports', 'custom:league', 'custom:normal'],
        pinnedCategories: ['all', 'removed', 'custom:league', 'custom:league', 'tech'],
        customTopics: [
          { ...baseRule, label: '体'.repeat(17), keywords: [' 湖人 ', '湖人'], excludeKeywords: Array.from({ length: 12 }, (_, i) => String(i)) },
          { ...baseRule, label: '重复' },
          { ...baseRule, id: 'normal', promotedToSidebar: false },
          { ...baseRule, id: 'invalid:id' },
          { ...baseRule, id: 'empty', keywords: [] },
        ],
        hiddenBuiltInSubtags: { sports: ['nba', 'nba', 'fake'], missing: ['nba'] },
      },
      sessionMemory: { lastDomain: 'sports', lastCustomTopicId: 'league' },
    })
    expect(settings.navigation.categoryOrder).toEqual(['sports', 'custom:league', 'ai', 'hot', 'tech', 'finance', 'society', 'culture'])
    expect(settings.navigation.pinnedCategories).toEqual(['custom:league', 'tech'])
    expect(settings.navigation.hiddenBuiltInSubtags).toEqual({ sports: ['nba'] })
    expect(settings.navigation.customTopics).toHaveLength(2)
    expect(settings.navigation.customTopics[0]).toMatchObject({ label: '体'.repeat(16), keywords: ['湖人'] })
    expect(settings.navigation.customTopics[0].excludeKeywords).toHaveLength(10)
    expect(settings.sessionMemory).toMatchObject({ lastDomain: 'sports', lastCustomTopicId: 'league' })
    const imported = validateSettingsImportJson(serializeSettingsForExport(settings))
    expect(imported.ok && imported.settings.navigation).toEqual(settings.navigation)
    const capped = sanitizeSettings({ navigation: {
      customTopics: Array.from({ length: 31 }, (_, i) => ({ ...baseRule, id: 'id' + i,
        keywords: Array.from({ length: 21 }, (_, word) => 'word' + word) })),
    } }).navigation.customTopics
    expect(capped).toHaveLength(30)
    expect(capped[0].keywords).toHaveLength(20)
  })

  it('reorders before and after, crosses groups, pins, and resets while keeping topic rules', () => {
    const initial = sanitizeSettings({ navigation: { customTopics: [baseRule] } }).navigation
    expect(toggleNavigationCategoryPin(initial, 'all')).toBe(initial)
    let nav = reorderNavigationCategory(initial, 'sports', { group: 'regular', target: 'hot', edge: 'before' })
    expect(resolveSidebarCategoryModel(nav).order.slice(0, 4)).toEqual(['all', 'ai', 'sports', 'hot'])
    nav = reorderNavigationCategory(nav, 'sports', { group: 'pinned' })
    nav = reorderNavigationCategory(nav, 'tech', { group: 'pinned', target: 'sports', edge: 'after' })
    nav = moveNavigationCategoryByStep(nav, 'tech', -1)
    expect(resolveSidebarCategoryModel(nav).order.slice(0, 4)).toEqual(['all', 'tech', 'sports', 'ai'])
    nav = reorderNavigationCategory(nav, 'tech', { group: 'regular', target: 'culture', edge: 'after' })
    expect(nav.pinnedCategories).toEqual(['sports'])
    expect(resolveSidebarCategoryModel(nav).regular.slice(-2)).toEqual(['tech', 'custom:league'])
    nav = toggleNavigationCategoryPin(nav, 'sports')
    expect(nav.pinnedCategories).toEqual([])
    expect(resetNavigationCategoryOrder(nav)).toEqual(initial)
  })

  it('applies the same built-in order to the channel directory', () => {
    const settings = sanitizeSettings({ navigation: {
      categoryOrder: ['finance', 'tech'], pinnedCategories: ['sports'], customTopics: [baseRule],
    } })
    const categories = buildGroupedChannelDirectory(settings, [], []).map(({ category }) => category)
    expect(categories.slice(0, 3)).toEqual(['sports', 'finance', 'tech'])
    expect(categories).toHaveLength(7)
  })
})

describe('R5.9 local subfilters and keyword topics', () => {
  it.each([
    ['sports', 'nba', '湖人胜出', 'Lakers win'], ['sports', 'ucl', '欧冠开赛', 'Champions League draw'],
    ['sports', 'top-leagues', '英超转会', 'Premier League transfer'], ['sports', 'cn-football', '国足热身', 'Chinese Super League kicks off'],
    ['sports', 'cba', '中国男篮联赛', 'CBA playoffs'], ['sports', 'olympics', '羽毛球奥运资格', 'Badminton finals'],
    ['sports', 'racing-fight', '一级方程式排位', 'F1 qualifying'], ['sports', 'us-leagues', '美国职业棒球揭幕', 'MLB opening'],
    ['tech', 'apple', '苹果发布手机', 'Apple introduces iPhone'], ['tech', 'huawei', '鸿蒙更新', 'Huawei updates HarmonyOS'],
    ['tech', 'auto', '特斯拉发布智驾', 'Tesla releases self-driving update'],
    ['tech', 'chips', '英伟达新芯片', 'NVIDIA announces semiconductor'],
    ['finance', 'cn-stocks', '港股上行', 'Hong Kong stocks climb'], ['finance', 'us-stocks', '美股走势', 'Wall Street rallies'],
    ['finance', 'macro', '美联储降息', 'Fed lowers rates'], ['finance', 'crypto', '比特币反弹', 'Bitcoin rallies'],
    ['society', 'world', '外交会谈后停火', 'Ceasefire talks resume'],
    ['society', 'privacy', '个人信息泄露', 'New data breach'],
    ['culture', 'music-rap', '说唱专辑发行', 'Rap album released'],
    ['ai', 'deepseek', 'DeepSeek 发布新模型', 'DeepSeek ships a new model'],
  ] as const)('detects %s/%s in Chinese and English', (category, tag, zh, en) => {
    for (const text of [zh, en]) expect(resolveCategorySubtags(category, cluster(text, category))).toContain(tag)
  })

  it('matches hot tags by sources and recency, and orders populated entries ahead of zero entries', () => {
    const hot = cluster('热榜', 'hot', [source('国内', { sourceLabel: '甲刊' }), source('Overseas', { region: 'en', sourceLabel: 'B News' })])
    expect(resolveCategorySubtags('hot', hot, Date.parse(time) + 1)).toEqual(getBuiltInSubtags('hot').map(({ id }) => id))
    expect(resolveCategorySubtags('hot', hot, Date.parse(time) + 8_000_000)).not.toContain('breaking')
    expect(resolveCategorySubtags('hot', { ...hot, sources: [hot.sources[0], hot.sources[0]] }, Date.parse(time))).not.toContain('cross-platform')
    const entries = getBuiltInSubtags('hot').map((item, i) => ({ ...item, count: i % 2 ? i : 0 }))
    expect(orderSubfilterItems(entries, ['breaking']).map(({ id }) => id)).toEqual(['domestic', 'cross-platform', 'global'])
  })

  it('matches OR terms, synonyms, exclusions, word boundaries, scope and the cache without requesting translation', async () => {
    const settings = cloneDefaultSettings()
    const title = 'A report on winter energy tariffs'
    const key = computeKeyForSettings(title, settings)
    const translateBatch = vi.fn()
    const adapter = createBrowserPlatformAdapter()
    setPlatformAdapter({ ...adapter, translation: { ...adapter.translation, translateBatch,
      loadCache: async () => ({ version: 1, updatedAt: time, entries: { [key]: {
        cacheKey: key, sourceText: title, translatedText: '冬季电价预警', targetLang: 'zh-CN',
        detectedLang: 'en', createdAt: time, lastAccessedAt: time, engineLabel: '免费直译', style: settings.translation.style, origin: 'live',
      } } }),
    } })
    await hydrateTranslationStore()
    expect(getCachedTranslationText(title, settings)).toBe('冬季电价预警')
    const corpus = [
      cluster('Chair review', 'tech'), cluster('AI product', 'tech'), cluster('Lakers win', 'sports'),
      cluster('Lakers transfer rumor', 'sports'), cluster('World report', 'society', [source(title)]),
      cluster('Market update', 'finance', [source('Global dispatch', { sourceLabel: '特约晨报', excerpt: '黄金' })]),
    ]
    const index = buildCustomTopicIndex(corpus, settings)
    const parsed = parseTopicKeywords('ai，湖人\n冬季电价，-rumor', 'chair')
    expect(parsed).toEqual({ keywords: ['ai', '湖人', '冬季电价'], excludeKeywords: ['rumor', 'chair'] })
    const hits = (words: string[], scope: CustomTopicRule['scope'] = 'all') =>
      matchCustomTopic({ ...parsed, scope, keywords: words }, index).map(({ headline }) => headline)
    expect(hits(parsed.keywords)).toEqual(['AI product', 'Lakers win', 'World report'])
    expect(hits(['ai', 'ev'])).toEqual(['AI product'])
    expect(hits(['Lakers'], 'sports')).toEqual(['Lakers win'])
    expect(hits(['特约晨报', '黄金'], 'finance')).toEqual(['Market update'])
    expect(hits(['冬季电价'], 'tech')).toEqual([])
    expect(translateBatch).not.toHaveBeenCalled()
  })
})
