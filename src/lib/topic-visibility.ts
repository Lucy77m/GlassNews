import { isSingleHotboard } from '@/contracts/editorial-weight'
import type { AutomationRule } from '@/contracts/automation'
import type { TopicCluster } from '@/contracts/glassnews'
import type { InterestRule } from '@/contracts/r35'
import {
  areCurationSourcesDemoted, filterPersonalCuratedClusters, getCurationSourceKeys, isCurationSourceItemMuted,
  prepareCurationKeywordMatch,
} from '@/core/personal-curation-pure'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { matchRuleConditionsClient } from './automation-channels'
import { interestTier, prepareInterestMatch } from './interests'
import { applyKeywordFilterToClustersClient } from './workspace-filters'

export const MAX_RESTORED_TOPICS = 200

export type NamedSource = { key: string; label: string }
export type NamedRule = { id: string; name: string }

/** 列表过滤用到的全部个人规则。列表和「为什么」都只从这里取。 */
export type VisibilityRules = {
  mutedSources?: readonly string[]
  hiddenTopicIds?: readonly string[]
  restoredTopicIds?: readonly string[]
  mutedKeywords: string[]
  boostKeywords: string[]
  automation: AutomationRule[]
}

export type BlockReason =
  | { kind: 'hidden' }
  | { kind: 'sources'; sources: NamedSource[] }
  | { kind: 'keywords'; words: string[] }
  | { kind: 'rules'; rules: NamedRule[] }
  | { kind: 'category'; category: string }
  | { kind: 'unverified' }

export type BoostReason =
  | { kind: 'pinned' }
  | { kind: 'restored' }
  | { kind: 'keywords'; words: string[] }
  | { kind: 'rules'; rules: NamedRule[] }
  | { kind: 'interest'; tier: 'more' | 'less' | 'offset'; more: InterestRule[]; less: InterestRule[] }
  | { kind: 'hotboard'; prefer: boolean }
  | { kind: 'demoted'; sources: NamedSource[] }
  | { kind: 'partial'; sources: NamedSource[]; hidden: number; total: number }

/** 当前列表的过滤前后数据。`blocked` 被规则挡掉，`excluded` 只从当前分类移除。 */
export type TopicVisibility = {
  rules: VisibilityRules
  scoped: TopicCluster[]
  blocked: TopicCluster[]
  excluded: TopicCluster[]
  /** 「隐藏未证实传闻」开启时被挡掉的话题。 */
  unverified: TopicCluster[]
  category: string
}

/** 筛选里显示的屏蔽数，等于清单条数。 */
export const blockedCount = (visibility?: TopicVisibility) =>
  visibility ? visibility.blocked.length + visibility.excluded.length + visibility.unverified.length : 0

/** 来源静音与隐藏只在实时热点生效，其余视图沿用原范围。 */
export function visibilityRules(
  { sources, reading, automation }: Pick<DesktopSettingsV1, 'sources' | 'reading' | 'automation'>, curatePulse: boolean,
): VisibilityRules {
  return {
    mutedSources: curatePulse ? sources.mutedSources : undefined,
    hiddenTopicIds: curatePulse ? reading.hiddenTopicIds : undefined,
    restoredTopicIds: reading.restoredTopicIds,
    mutedKeywords: sources.mutedKeywords,
    boostKeywords: sources.boostKeywords,
    automation: automation?.rules.filter((rule) => rule.enabled && (rule.actions.mute || rule.actions.pinBoost)) ?? [],
  }
}

function applyRules(clusters: TopicCluster[], rules: VisibilityRules, gapUnavailable: string): TopicCluster[] {
  const curated = filterPersonalCuratedClusters(clusters, rules.mutedSources, rules.hiddenTopicIds, gapUnavailable).visible
  return applyKeywordFilterToClustersClient(curated, rules.mutedKeywords, rules.boostKeywords).visible.flatMap((cluster) => {
    const matched = rules.automation.filter((rule) => matchRuleConditionsClient(rule.conditions, cluster))
    if (matched.some((rule) => rule.actions.mute)) return []
    return [{ ...cluster, ruleBoosted: matched.some((rule) => rule.actions.pinBoost) }]
  })
}

/** 只恢复这一条：来源、关键词与自动化静音不再挡住它；用户明确隐藏的仍然隐藏。 */
function liftMutes(rules: VisibilityRules): VisibilityRules {
  return { ...rules, mutedSources: undefined, mutedKeywords: [],
    automation: rules.automation.filter((rule) => rule.actions.pinBoost).map((rule) => ({ ...rule, actions: { ...rule.actions, mute: false } })) }
}

export function projectTopicVisibility(
  clusters: TopicCluster[], rules: VisibilityRules, gapUnavailable: string,
): { visible: TopicCluster[]; blocked: TopicCluster[] } {
  const restored = new Set(rules.restoredTopicIds)
  let visible = applyRules(clusters, rules, gapUnavailable)
  const shown = new Set(visible.map(({ id }) => id))
  const lifted = restored.size ? clusters.filter(({ id }) => restored.has(id)) : []
  if (lifted.length) {
    const back = new Map(applyRules(lifted, liftMutes(rules), gapUnavailable).map((cluster) => [cluster.id, cluster]))
    // 按原列表位置放回；有提升词时，提升的话题仍排在前面。
    const byId = new Map([...visible.map((cluster) => [cluster.id, cluster] as const), ...back])
    const merged = clusters.flatMap(({ id }) => byId.get(id) ?? [])
    visible = rules.boostKeywords.some((word) => word.trim()) || rules.mutedKeywords.some((word) => word.trim())
      ? [...merged.filter(({ boosted }) => boosted), ...merged.filter(({ boosted }) => !boosted)] : merged
    for (const id of back.keys()) shown.add(id)
  }
  return { visible, blocked: shown.size === clusters.length ? [] : clusters.filter(({ id }) => !shown.has(id)) }
}

const wordsHit = (cluster: TopicCluster, words: readonly string[]) =>
  words.filter((word) => word.trim() && prepareCurationKeywordMatch([word])(cluster).muted)

const rulesHit = (cluster: TopicCluster, rules: readonly AutomationRule[], action: 'mute' | 'pinBoost'): NamedRule[] =>
  rules.filter((rule) => rule.actions[action] && matchRuleConditionsClient(rule.conditions, cluster)).map(({ id, name }) => ({ id, name }))

function namedSources(cluster: TopicCluster, keys: ReadonlySet<string>): NamedSource[] {
  const found = new Map<string, NamedSource>()
  for (const source of cluster.sources) {
    for (const key of getCurationSourceKeys(source)) {
      if (keys.has(key) && !found.has(key)) found.set(key, { key, label: source.sourceLabel ?? source.platform })
    }
  }
  return [...found.values()]
}

/** 去掉静音来源后的话题；关键词与自动化规则看到的就是它。全部来源都静音时返回原话题。 */
function evidenceSeenByRules(cluster: TopicCluster, rules: VisibilityRules): TopicCluster {
  return filterPersonalCuratedClusters([cluster], rules.mutedSources, undefined, cluster.temperatureGapLabel).visible[0] ?? cluster
}

/** 列出挡住这个话题的全部规则。只对被挡掉的话题调用。 */
export function explainBlocked(cluster: TopicCluster, rules: VisibilityRules, scope: { category?: string; unverified?: boolean } = {}): BlockReason[] {
  const reasons: BlockReason[] = []
  if (rules.hiddenTopicIds?.includes(cluster.id)) reasons.push({ kind: 'hidden' })
  if (!rules.restoredTopicIds?.includes(cluster.id)) {
    const muted = new Set(rules.mutedSources)
    if (muted.size && cluster.sources.every((source) => isCurationSourceItemMuted(source, muted))) {
      reasons.push({ kind: 'sources', sources: namedSources(cluster, muted) })
    }
    const seen = evidenceSeenByRules(cluster, rules)
    const words = wordsHit(seen, rules.mutedKeywords)
    if (words.length) reasons.push({ kind: 'keywords', words })
    const automation = rulesHit(seen, rules.automation, 'mute')
    if (automation.length) reasons.push({ kind: 'rules', rules: automation })
  }
  if (scope.category) reasons.push({ kind: 'category', category: scope.category })
  if (scope.unverified) reasons.push({ kind: 'unverified' })
  return reasons
}

/** 列出影响这个可见话题位置或内容的规则。`original` 是过滤前的话题。 */
export function explainVisible(
  original: TopicCluster, rules: VisibilityRules, context: { pinned?: boolean; preferEditorial?: boolean; demotedSources?: readonly string[]; interests?: readonly InterestRule[] } = {},
): BoostReason[] {
  const reasons: BoostReason[] = []
  if (context.pinned) reasons.push({ kind: 'pinned' })
  const restored = Boolean(rules.restoredTopicIds?.includes(original.id))
  if (restored) reasons.push({ kind: 'restored' })
  const active = restored ? liftMutes(rules) : rules
  const seen = evidenceSeenByRules(original, active)
  const words = wordsHit(seen, rules.boostKeywords)
  if (words.length) reasons.push({ kind: 'keywords', words })
  const automation = rulesHit(seen, rules.automation, 'pinBoost')
  if (automation.length) reasons.push({ kind: 'rules', rules: automation })
  if (!context.pinned && context.interests?.length) {
    const hits = prepareInterestMatch(context.interests)(seen)
    const tier = interestTier(hits)
    if (tier !== 'normal') reasons.push({ kind: 'interest', tier, ...hits })
  }
  if (isSingleHotboard(seen.sources)) reasons.push({ kind: 'hotboard', prefer: !!context.preferEditorial })
  const demoted = new Set(context.demotedSources)
  if (!context.pinned && areCurationSourcesDemoted(seen.sources, demoted, new Set(active.mutedSources))) {
    reasons.push({ kind: 'demoted', sources: namedSources(seen, demoted) })
  }
  if (seen.sources.length < original.sources.length) {
    const muted = new Set(active.mutedSources)
    const gone = original.sources.filter((source) => isCurationSourceItemMuted(source, muted))
    reasons.push({ kind: 'partial', sources: namedSources({ ...original, sources: gone }, muted), hidden: gone.length, total: original.sources.length })
  }
  return reasons
}

const without = (values: readonly string[] | undefined, id: string) => (values ?? []).filter((value) => value !== id)

/** 只恢复这一条，不改动规则本身。 */
export function restoreBlockedTopic(settings: DesktopSettingsV1, id: string, reasons: readonly BlockReason[]): DesktopSettingsV1 {
  const reading = { ...settings.reading }
  for (const reason of reasons) {
    if (reason.kind === 'hidden') reading.hiddenTopicIds = without(reading.hiddenTopicIds, id)
    else if (reason.kind === 'category') {
      const rest = without(reading.categoryExclusions?.[reason.category], id)
      const exclusions = { ...reading.categoryExclusions }
      if (rest.length) exclusions[reason.category] = rest
      else delete exclusions[reason.category]
      reading.categoryExclusions = exclusions
    } else reading.restoredTopicIds = [...without(reading.restoredTopicIds, id), id].slice(-MAX_RESTORED_TOPICS)
  }
  return { ...settings, reading }
}

export function dropRestoredTopic(settings: DesktopSettingsV1, id: string): DesktopSettingsV1 {
  return { ...settings, reading: { ...settings.reading, restoredTopicIds: without(settings.reading.restoredTopicIds, id) } }
}
