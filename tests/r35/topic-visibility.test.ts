import { describe, expect, it } from 'vitest'
import type { AutomationRule } from '@/contracts/automation'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import { filterPersonalCuratedClusters, getCurationSourceKeys } from '@/core/personal-curation-pure'
import { matchRuleConditionsClient } from '@/lib/automation-channels'
import {
  dropRestoredTopic, explainBlocked, explainVisible, MAX_RESTORED_TOPICS, projectTopicVisibility, restoreBlockedTopic, type VisibilityRules,
} from '@/lib/topic-visibility'
import { applyKeywordFilterToClustersClient } from '@/lib/workspace-filters'
import { cloneDefaultSettings } from '@/settings/constants'
import { sanitizeSettings } from '@/settings/sanitize-settings'

const now = '2026-12-20T08:00:00.000Z'
const source = (id: string, platform: SourceItem['platform'], title = id): SourceItem => ({
  id, url: `https://example.test/${id}`, platform, region: 'cn', title, excerpt: '', publishedAt: now, capturedAt: now,
  contentHash: id, rawPayload: '{}', sentiment: 'neutral', sourceLabel: `来源 ${platform}`,
} as unknown as SourceItem)
const topic = (id: string, headline: string, platforms: SourceItem['platform'][] = ['cls'], heat = 50): TopicCluster => ({
  id, headline, neutralSummary: headline, tags: [], category: 'tech', heatIndex: heat, temperatureGapScore: 0, temperatureGapLabel: '',
  sparkline24h: [], cnStances: [], enStances: [], hasDebate: false, hasSwarm: false, updatedAt: now,
  sources: platforms.map((platform) => source(`${id}-${platform}`, platform, headline)),
})
const rule = (id: string, keyword: string, action: 'mute' | 'pinBoost'): AutomationRule => ({
  id, name: `规则 ${id}`, enabled: true, createdAt: now, updatedAt: now,
  conditions: { matchMode: 'all', keywords: [keyword], excludeKeywords: [], platforms: [], categories: [], lifecycleStates: [] },
  actions: { routeToChannel: false, promotedToSidebar: false, pinBoost: action === 'pinBoost', mute: action === 'mute', autoBookmark: false,
    autoOfflineCache: false, desktopNotify: false, webhookChannelIds: [] },
})
const keyOf = (platform: SourceItem['platform']) => [...getCurationSourceKeys(source('k', platform))][0]!
const none: VisibilityRules = { mutedKeywords: [], boostKeywords: [], automation: [] }
const topics = [
  topic('a', '甲公司发布电池'), topic('b', '乙城举办球赛', ['weibo']), topic('c', '丙机构谈芯片', ['cls', 'weibo']),
  topic('d', '丁市降雨'), topic('e', '戊队夺冠球赛', ['zhihu']),
]
const project = (rules: Partial<VisibilityRules>, input = topics) => projectTopicVisibility(input, { ...none, ...rules }, '不足')
const ids = (list: TopicCluster[]) => list.map(({ id }) => id)

/** R34 的原始三步过滤，用来证明顺序没有改变。 */
function legacy(rules: VisibilityRules) {
  const curated = filterPersonalCuratedClusters(topics, rules.mutedSources, rules.hiddenTopicIds, '不足').visible
  return applyKeywordFilterToClustersClient(curated, rules.mutedKeywords, rules.boostKeywords).visible.flatMap((cluster) => {
    const matched = rules.automation.filter((item) => matchRuleConditionsClient(item.conditions, cluster))
    return matched.some((item) => item.actions.mute) ? [] : [{ ...cluster, ruleBoosted: matched.some((item) => item.actions.pinBoost) }]
  })
}

const MECHANISMS: Record<string, Partial<VisibilityRules>> = {
  hidden: { hiddenTopicIds: ['a'] },
  sources: { mutedSources: [keyOf('weibo')] },
  keywords: { mutedKeywords: ['球赛'] },
  rules: { automation: [rule('r1', '降雨', 'mute')] },
}

describe('R35 过滤与解释同源', () => {
  it('没有规则时顺序与内容逐项不变，也没有屏蔽', () => {
    const { visible, blocked } = project({})
    expect(visible).toEqual(legacy(none))
    expect(ids(visible)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(blocked).toEqual([])
  })

  it.each(Object.keys(MECHANISMS))('单独的 %s 与原流程一致，并且每条都说得出原因', (name) => {
    const rules = { ...none, ...MECHANISMS[name] }
    const { visible, blocked } = projectTopicVisibility(topics, rules, '不足')
    expect(visible).toEqual(legacy(rules))
    expect(blocked.length).toBeGreaterThan(0)
    expect(visible.length + blocked.length).toBe(topics.length)
    for (const item of blocked) expect(explainBlocked(item, rules).map(({ kind }) => kind)).toEqual([name])
    for (const item of visible) expect(explainBlocked(topics.find(({ id }) => id === item.id)!, rules)).toEqual([])
  })

  it('任意叠加时：结果与原流程一致，被挡的至少一个原因，可见的没有原因', () => {
    const names = Object.keys(MECHANISMS)
    for (let mask = 0; mask < 2 ** names.length; mask += 1) {
      for (const boostKeywords of [[], ['芯片']]) {
        const rules: VisibilityRules = Object.assign({ ...none, boostKeywords }, ...names.filter((_, bit) => mask & (1 << bit)).map((name) => MECHANISMS[name]))
        const { visible, blocked } = projectTopicVisibility(topics, rules, '不足')
        expect(visible).toEqual(legacy(rules))
        expect(ids([...visible, ...blocked]).sort()).toEqual(ids(topics).sort())
        for (const item of blocked) expect(explainBlocked(item, rules).length).toBeGreaterThan(0)
        for (const item of visible) expect(explainBlocked(topics.find(({ id }) => id === item.id)!, rules)).toEqual([])
      }
    }
  })

  it('同一话题被多条规则挡住时全部列出，规则与词给出名字', () => {
    const rules = { ...none, hiddenTopicIds: ['e'], mutedSources: [keyOf('zhihu')], mutedKeywords: ['球赛', '夺冠', '无关'], automation: [rule('r2', '戊队', 'mute')] }
    expect(explainBlocked(topics[4]!, rules)).toEqual([
      { kind: 'hidden' },
      { kind: 'sources', sources: [{ key: keyOf('zhihu'), label: '来源 zhihu' }] },
      { kind: 'keywords', words: ['球赛', '夺冠'] },
      { kind: 'rules', rules: [{ id: 'r2', name: '规则 r2' }] },
    ])
  })
})

describe('R35 单条恢复', () => {
  it('只恢复这一条并回到原来的位置，规则不变', () => {
    const { visible, blocked } = project({ mutedKeywords: ['球赛'], restoredTopicIds: ['b'] })
    expect(ids(visible)).toEqual(['a', 'b', 'c', 'd'])
    expect(ids(blocked)).toEqual(['e'])
  })

  it('有提升词时提升的仍在前面；用户明确隐藏的不会被恢复', () => {
    expect(ids(project({ mutedKeywords: ['球赛'], boostKeywords: ['降雨'], restoredTopicIds: ['b'] }).visible)).toEqual(['d', 'a', 'b', 'c'])
    expect(ids(project({ hiddenTopicIds: ['b'], restoredTopicIds: ['b'] }).blocked)).toEqual(['b'])
  })

  it('按原因撤销对应的设置，恢复后不再被挡', () => {
    const settings = cloneDefaultSettings()
    settings.reading = { ...settings.reading, hiddenTopicIds: ['b', 'x'], categoryExclusions: { tech: ['c'], ai: ['c'] } }
    const both = restoreBlockedTopic(settings, 'b', [{ kind: 'hidden' }, { kind: 'keywords', words: ['球赛'] }])
    expect(both.reading.hiddenTopicIds).toEqual(['x'])
    expect(both.reading.restoredTopicIds).toEqual(['b'])
    const category = restoreBlockedTopic(settings, 'c', [{ kind: 'category', category: 'tech' }])
    expect(category.reading.categoryExclusions).toEqual({ ai: ['c'] })
    expect(category.reading.restoredTopicIds).toEqual([])
    expect(dropRestoredTopic(both, 'b').reading.restoredTopicIds).toEqual([])
  })

  it('恢复名单有上限，脏数据会被清理', () => {
    let settings = cloneDefaultSettings()
    for (let index = 0; index < MAX_RESTORED_TOPICS + 5; index += 1) settings = restoreBlockedTopic(settings, `t${index}`, [{ kind: 'unverified' }])
    expect(settings.reading.restoredTopicIds).toHaveLength(MAX_RESTORED_TOPICS)
    expect(settings.reading.restoredTopicIds!.at(-1)).toBe(`t${MAX_RESTORED_TOPICS + 4}`)
    const dirty = { ...settings, reading: { ...settings.reading, restoredTopicIds: ['a', 'a', '', 3, ' b '] } }
    expect(sanitizeSettings(dirty).reading.restoredTopicIds).toEqual(['a', 'b'])
  })
})

describe('R35 为什么在这里', () => {
  it('没有规则影响时不编造原因', () => {
    expect(explainVisible(topics[0]!, none)).toEqual([])
  })

  it('列出置顶、提升词、加亮规则、部分来源隐去与恢复', () => {
    const rules = { ...none, mutedSources: [keyOf('weibo')], boostKeywords: ['芯片'], automation: [rule('r3', '丙机构', 'pinBoost')] }
    expect(explainVisible(topics[2]!, rules, { pinned: true })).toEqual([
      { kind: 'pinned' }, { kind: 'keywords', words: ['芯片'] }, { kind: 'rules', rules: [{ id: 'r3', name: '规则 r3' }] },
      { kind: 'partial', sources: [{ key: keyOf('weibo'), label: '来源 weibo' }], hidden: 1, total: 2 },
    ])
    expect(explainVisible(topics[1]!, { ...rules, restoredTopicIds: ['b'] })).toEqual([{ kind: 'restored' }, { kind: 'hotboard', prefer: false }])
  })

  it('全部来源降权才说降权，置顶时不说', () => {
    const demotedSources = [keyOf('cls')]
    expect(explainVisible(topics[0]!, none, { demotedSources })).toEqual([{ kind: 'demoted', sources: [{ key: keyOf('cls'), label: '来源 cls' }] }])
    expect(explainVisible(topics[2]!, none, { demotedSources })).toEqual([])
    expect(explainVisible(topics[0]!, none, { demotedSources, pinned: true })).toEqual([{ kind: 'pinned' }])
  })
})
