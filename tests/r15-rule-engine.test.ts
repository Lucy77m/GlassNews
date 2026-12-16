import { describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { migrateDatabase } from '../electron/backend/database'
import { BUILTIN_RULE_TEMPLATES, createRuleFromTemplate } from '../src/contracts/automation-templates'
import {
  evaluateAutomationRules,
  listRuleMatches,
  matchRuleConditions,
  queryRuleChannelTopics,
  summarizeRuleMatches,
} from '../electron/backend/rule-engine'
import type { AutomationRule } from '../src/contracts/automation'
import { emptyRuleActions, emptyRuleConditions } from '../src/contracts/automation'
import type { Platform, TopicCluster, TopicCategory } from '../src/contracts/glassnews'

function makeCluster(overrides: {
  id: string
  headline: string
  summary?: string
  category?: Exclude<TopicCategory, 'all'>
  heat?: number
  tempGap?: number
  platformCount?: number
  badges?: TopicCluster['lifecycleBadges']
  tags?: string[]
  muted?: boolean
}): TopicCluster {
  const platforms: Platform[] = ['weibo', 'zhihu', 'hn', 'rss']
  const count = overrides.platformCount ?? 1
  const sources = Array.from({ length: count }, (_, index) => ({
    id: `src-${overrides.id}-${index}`,
    platform: platforms[index % platforms.length]!,
    region: index % 2 === 0 ? ('cn' as const) : ('en' as const),
    title: `${overrides.headline} 来源 ${index}`,
    excerpt: overrides.summary ?? '摘要',
    url: `https://example.org/${overrides.id}/${index}`,
    sourceLabel: `来源${index}`,
    publishedAt: '2026-12-16T08:00:00.000Z',
    engagementScore: 50,
    sentiment: 'neutral' as const,
    consecutiveRuns: 1,
  }))
  return {
    id: overrides.id,
    headline: overrides.headline,
    neutralSummary: overrides.summary ?? '中性摘要',
    category: overrides.category ?? 'tech',
    tags: overrides.tags ?? [],
    heatIndex: overrides.heat ?? 60,
    temperatureGapScore: overrides.tempGap ?? 0,
    temperatureGapLabel: '低温差',
    sparkline24h: [1, 2, 3],
    cnStances: [],
    enStances: [],
    sources,
    hasDebate: false,
    hasSwarm: false,
    platformCount: count,
    maxRankDelta: 0,
    lifecycleBadges: overrides.badges ?? [],
    muted: overrides.muted,
    updatedAt: '2026-12-16T09:00:00.000Z',
  }
}

function makeRule(id: string, patch: Partial<AutomationRule> = {}): AutomationRule {
  return {
    id,
    name: `规则 ${id}`,
    enabled: true,
    conditions: emptyRuleConditions(),
    actions: emptyRuleActions(),
    createdAt: '2026-12-16T00:00:00.000Z',
    updatedAt: '2026-12-16T00:00:00.000Z',
    ...patch,
  }
}

describe('If-Then 规则引擎', () => {
  it('ships 4 built-in templates and creates enabled rules from them', () => {
    expect(BUILTIN_RULE_TEMPLATES).toHaveLength(4)
    expect(BUILTIN_RULE_TEMPLATES.map((tpl) => tpl.id)).toEqual([
      'ai-cross-platform', 'cross-region-divergence', 'macro-policy', 'entertainment-mute',
    ])
    const rule = createRuleFromTemplate('ai-cross-platform', '2026-12-16T00:00:00.000Z')
    expect(rule).not.toBeNull()
    expect(rule!.enabled).toBe(true)
    expect(rule!.templateId).toBe('ai-cross-platform')
    expect(rule!.actions.promotedToSidebar).toBe(true)
    expect(createRuleFromTemplate('missing')).toBeNull()
  })

  it('evaluates all/any conditions, exclusion veto and numeric thresholds', () => {
    const cluster = makeCluster({
      id: 't1', headline: 'OpenAI 发布新模型', category: 'ai', heat: 88, tempGap: 30, platformCount: 3, badges: ['surging'],
    })
    expect(matchRuleConditions({
      ...emptyRuleConditions(),
      matchMode: 'all',
      keywords: ['openai'],
      categories: ['ai'],
      minHeatIndex: 80,
      minPlatformCount: 2,
      minTempGap: 25,
      lifecycleStates: ['surging'],
    }, cluster)).toBe(true)
    // 排除词一票否决
    expect(matchRuleConditions({
      ...emptyRuleConditions(),
      matchMode: 'any',
      keywords: ['openai'],
      excludeKeywords: ['发布'],
    }, cluster)).toBe(false)
    // any 模式任一满足
    expect(matchRuleConditions({
      ...emptyRuleConditions(),
      matchMode: 'any',
      keywords: ['不存在的词'],
      categories: ['ai'],
    }, cluster)).toBe(true)
    expect(matchRuleConditions({
      ...emptyRuleConditions(),
      matchMode: 'all',
      keywords: ['不存在的词'],
      categories: ['ai'],
    }, cluster)).toBe(false)
    // 无条件不命中
    expect(matchRuleConditions(emptyRuleConditions(), cluster)).toBe(false)
  })

  it('records idempotent matches and only fires side effects on new hits', () => {
    const db = new DatabaseSync(':memory:')
    migrateDatabase(db)
    const clusters = [
      makeCluster({ id: 'ai-1', headline: 'OpenAI 跨平台大事件', category: 'ai', platformCount: 2, badges: ['new'] }),
      makeCluster({ id: 'div-1', headline: '中外温差争议', category: 'society', tempGap: 32, platformCount: 2 }),
    ]
    const rules: AutomationRule[] = [
      makeRule('r-ai', {
        conditions: { ...emptyRuleConditions(), matchMode: 'all', categories: ['ai'], minPlatformCount: 2 },
        actions: {
          ...emptyRuleActions(),
          routeToChannel: true,
          promotedToSidebar: true,
          pinBoost: true,
          autoBookmark: true,
          autoOfflineCache: true,
          desktopNotify: true,
          webhookChannelIds: ['wh-1'],
        },
      }),
      makeRule('r-div', {
        conditions: { ...emptyRuleConditions(), matchMode: 'all', minTempGap: 25 },
        actions: { ...emptyRuleActions(), routeToChannel: true, promotedToSidebar: true, autoBookmark: true },
      }),
      makeRule('r-mute', {
        conditions: { ...emptyRuleConditions(), matchMode: 'all', keywords: ['争议'] },
        actions: { ...emptyRuleActions(), mute: true },
      }),
    ]
    const first = evaluateAutomationRules(clusters, rules, { db, nowMs: Date.parse('2026-12-16T12:00:00.000Z') })
    expect(first.newMatchCount).toBe(3)
    expect(first.matchedRuleIds).toEqual(['r-ai', 'r-div', 'r-mute'])
    expect(first.promotedToSidebarRuleIds).toEqual(['r-ai', 'r-div'])
    expect(first.pinBoostTopicIds).toEqual(['ai-1'])
    expect(first.mutedTopicIds).toEqual(['div-1'])
    expect(first.autoBookmarkTopicIds).toEqual(expect.arrayContaining(['ai-1', 'div-1']))
    expect(first.autoOfflineUrls).toEqual(['https://example.org/ai-1/0'])
    expect(first.desktopNotifications).toHaveLength(1)
    expect(first.webhookHits).toHaveLength(1)
    expect(first.webhookHits[0]!.dedupeBase).toBe('rule:r-ai:ai-1')
    expect(listRuleMatches(db).map((row) => row.ruleId).sort()).toEqual(['r-ai', 'r-div', 'r-mute'])
    const summary = summarizeRuleMatches(db)
    expect(summary.find((item) => item.ruleId === 'r-ai')?.count).toBe(1)

    // 自动收藏写入 workspace_state
    const ws = db.prepare('SELECT payload FROM workspace_state WHERE id = 1').get() as { payload: string }
    const parsed = JSON.parse(ws.payload) as { savedArticles?: Array<{ url: string }> }
    expect(parsed.savedArticles?.map((item) => item.url)).toEqual(expect.arrayContaining(['https://example.org/ai-1/0', 'https://example.org/div-1/0']))
    const savedCount = parsed.savedArticles?.length ?? 0

    // 第二次评估：命中幂等，不再触发副作用
    const second = evaluateAutomationRules(clusters, rules, { db, nowMs: Date.parse('2026-12-16T12:30:00.000Z') })
    expect(second.newMatchCount).toBe(0)
    expect(second.autoBookmarkTopicIds).toEqual([])
    expect(second.desktopNotifications).toEqual([])
    expect(second.webhookHits).toEqual([])
    expect(second.matchedRuleIds).toEqual(['r-ai', 'r-div', 'r-mute'])
    const wsAfter = db.prepare('SELECT payload FROM workspace_state WHERE id = 1').get() as { payload: string }
    expect((JSON.parse(wsAfter.payload) as { savedArticles?: unknown[] }).savedArticles?.length).toBe(savedCount)

    // 动态智能频道查询：命中并保留静默标记
    const channelTopics = queryRuleChannelTopics('r-div', { rules, clusters })
    expect(channelTopics.map((item) => item.id)).toEqual(['div-1'])
    expect(channelTopics[0]!.muted).toBe(true)
    db.close()
  })

  it('caps auto offline cache candidates at 3 per run', () => {
    const db = new DatabaseSync(':memory:')
    migrateDatabase(db)
    const clusters = Array.from({ length: 6 }, (_, index) =>
      makeCluster({ id: `c${index}`, headline: `离线候选 ${index}` }))
    const rules = [makeRule('r-offline', {
      conditions: { ...emptyRuleConditions(), matchMode: 'all', keywords: ['离线候选'] },
      actions: { ...emptyRuleActions(), autoOfflineCache: true },
    })]
    const result = evaluateAutomationRules(clusters, rules, { db })
    expect(result.autoOfflineUrls).toHaveLength(3)
    expect(result.newMatchCount).toBe(6)
    db.close()
  })
})
