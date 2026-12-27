import type { DatabaseSync } from 'node:sqlite'
import { emptyRuleConditions, type AutomationRule, type AutomationRuleConditions } from '../../src/contracts/automation'
import { matchRuleConditions } from '../../src/contracts/automation-match'
import type { TopicCluster } from '../../src/contracts/glassnews'
import type { BacktestConditionKind, InterestImpact, InterestRule, RuleBacktestInput, RuleBacktestResult, RuleBacktestSample } from '../../src/contracts/r35'
import { prepareInterestMatch } from '../../src/lib/interests'
import { listBackendClusters } from './topic-store'

const DAY_MS = 86_400_000
const MAX_SAMPLES = 8
const ESTIMATED = new Set<BacktestConditionKind>(['heat', 'platformCount', 'tempGap', 'lifecycle'])

/** 把一条规则拆成只含单个条件的规则，用同一个匹配函数逐个检验。 */
function singleConditions(conditions: AutomationRuleConditions): (readonly [BacktestConditionKind, AutomationRuleConditions])[] {
  const only = (part: Partial<AutomationRuleConditions>): AutomationRuleConditions => ({ ...emptyRuleConditions(), ...part })
  const { keywords, platforms, categories, lifecycleStates, minHeatIndex, minPlatformCount, minTempGap } = conditions
  return [
    ...(keywords.length ? [['keywords', only({ keywords })] as const] : []),
    ...(platforms.length ? [['platforms', only({ platforms })] as const] : []),
    ...(categories.length ? [['categories', only({ categories })] as const] : []),
    ...(minHeatIndex !== undefined ? [['heat', only({ minHeatIndex })] as const] : []),
    ...(minPlatformCount !== undefined ? [['platformCount', only({ minPlatformCount })] as const] : []),
    ...(minTempGap !== undefined ? [['tempGap', only({ minTempGap })] as const] : []),
    ...(lifecycleStates.length ? [['lifecycle', only({ lifecycleStates })] as const] : []),
  ]
}

function sampleOf(cluster: TopicCluster, singles: ReturnType<typeof singleConditions>): RuleBacktestSample {
  return {
    id: cluster.id,
    headline: cluster.headline,
    updatedAt: cluster.updatedAt,
    hits: singles.filter(([, single]) => matchRuleConditions(single, cluster)).map(([kind, single]) => kind === 'keywords'
      ? { kind, words: single.keywords.filter((word) => matchRuleConditions({ ...single, keywords: [word] }, cluster)) }
      : { kind }),
  }
}

/** 本机时区的日期，用于按天分布。 */
export function localDay(value: number): string {
  const date = new Date(value)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
}

/**
 * 用本机保留的话题试跑一条规则。只读：不写 rule_matches，不触发收藏、离线、通知或 Webhook，也不联网。
 */
export function backtestRule(
  db: DatabaseSync, input: RuleBacktestInput, rules: readonly AutomationRule[], nowMs = Date.now(),
): RuleBacktestResult {
  const since = nowMs - input.days * DAY_MS
  const clusters = listBackendClusters(undefined, db, new Date(since).toISOString())
  const matched = clusters.filter((cluster) => matchRuleConditions(input.conditions, cluster))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const others = rules.filter((rule) => rule.enabled && rule.id !== input.ruleId)
  const muted = (cluster: TopicCluster) => others.some((rule) => rule.actions.mute && matchRuleConditions(rule.conditions, cluster))
  const fresh = input.actions.mute ? matched.filter((cluster) => !muted(cluster)) : matched

  const counts = new Map<string, number>()
  // 逐个本地日期向前走，夏令时切换日也不会漏或重复。
  for (const day = new Date(since); day.getTime() <= nowMs; day.setDate(day.getDate() + 1)) counts.set(localDay(day.getTime()), 0)
  counts.set(localDay(nowMs), 0)
  for (const { updatedAt } of matched) {
    const time = Date.parse(updatedAt)
    const date = localDay(Number.isFinite(time) ? Math.min(time, nowMs) : nowMs)
    counts.set(date, (counts.get(date) ?? 0) + 1)
  }

  const singles = singleConditions(input.conditions)
  const oldest = db.prepare('SELECT MIN(updated_at) AS at FROM topics').get()?.at
  return {
    days: input.days,
    total: clusters.length,
    matched: matched.length,
    ...(input.actions.mute ? { newlyMuted: fresh.length } : {}),
    daily: [...counts].map(([date, count]) => ({ date, count })),
    samples: fresh.slice(0, MAX_SAMPLES).map((cluster) => sampleOf(cluster, singles)),
    overlaps: others.map((rule) => ({
      id: rule.id, name: rule.name, count: matched.filter((cluster) => matchRuleConditions(rule.conditions, cluster)).length,
    })).filter(({ count }) => count > 0).sort((a, b) => b.count - a.count),
    estimated: singles.map(([kind]) => kind).filter((kind) => ESTIMATED.has(kind)),
    ...(typeof oldest === 'string' && oldest ? { oldestKept: oldest } : {}),
  }
}

/** 每条偏好最近 7 天各命中多少话题。同样只读。 */
export function countInterestImpact(db: DatabaseSync, interests: readonly InterestRule[], nowMs = Date.now()): InterestImpact {
  const clusters = listBackendClusters(undefined, db, new Date(nowMs - 7 * DAY_MS).toISOString())
  const match = prepareInterestMatch(interests)
  const counts = new Map(interests.map((rule) => [rule, 0]))
  for (const cluster of clusters) {
    const { more, less } = match(cluster)
    for (const rule of [...more, ...less]) counts.set(rule, counts.get(rule)! + 1)
  }
  return { days: 7, total: clusters.length, counts: interests.map((rule) => counts.get(rule)!) }
}
