import { useReadingTopic } from '@/lib/reading-topic'
import { useMemo } from 'react'
import { customCategoryKey } from '@/lib/category-preferences'
import { buildCustomTopicIndex, matchCustomTopic } from '@/lib/custom-topic-matcher'
import { matchRuleConditionsClient } from '@/lib/automation-channels'
import { projectTopicVisibility, visibilityRules, type TopicVisibility } from '@/lib/topic-visibility'
import type { DesktopSettingsV1, CustomTopicRule } from '@/settings/schema'
import { filterCurationCategory, isCurationTopicExcluded, rankPersonalCuratedClusters, restrictCurationSourceToDirect } from '@/core/personal-curation-pure'
import { isWindowsEditorialMenu } from '@/lib/editorial-context-menu'
import type { TopicCluster } from '@/contracts/glassnews'
import { isWireUnverifiedRumor } from '@/views/pulse/pulse-wire-visibility'
import { useTranslationCacheRevision } from '@/lib/translation-store'
import { filterClustersByCategory, resolveClusterCategory, type ActiveCategoryKey, isCustomCategoryKey } from '@/lib/workspace-filters'
import { rankByInterests } from '@/lib/interests'
import { getEffectiveClusters, type useWorkspace } from '@/lib/workspace-store'
import type { useNavigationState } from './useNavigationState'
import type { useI18n } from '@/i18n/useI18n'

interface ProjectionInput {
  backendClusters: TopicCluster[]
  workspace: ReturnType<typeof useWorkspace>['workspace']
  hasTopicEditor: boolean
  isCaptureWindow: boolean
  view: ReturnType<typeof useNavigationState>['view']
  settings: DesktopSettingsV1
  t: ReturnType<typeof useI18n>['t']
  customTopics: CustomTopicRule[]
  domainFilter: ActiveCategoryKey
  selectedClusterId: string
}

/** Reading filters never change the stored topic or evidence, only the workspace projection. */
export function useWorkspaceTopicProjection(input: ProjectionInput) {
  const { backendClusters, workspace, hasTopicEditor, isCaptureWindow, view, settings, t, customTopics,
    domainFilter, selectedClusterId } = input
  const readingTopic = useReadingTopic()
  const effectiveClusters = useMemo(
    () => getEffectiveClusters(workspace, backendClusters),
    [backendClusters, workspace],
  )

  const curatePulse = !isCaptureWindow && view === 'realtime' && isWindowsEditorialMenu()
  const networkScopedClusters = useMemo(() => {
    if (settings.sources.networkMode === 'global') return effectiveClusters
    return effectiveClusters.flatMap(cluster => {
      const direct = cluster.sources.filter(src => src.networkTier !== 'global' || src.platform === 'manual')
      if (!direct.length) return []
      const sources = curatePulse ? direct.map(restrictCurationSourceToDirect) : direct
      if (sources.length === cluster.sources.length) return sources.some((source, index) => source !== cluster.sources[index])
        ? [{ ...cluster, sources }] : [cluster]
      // Do not auto-translate overseas items from an earlier global session in direct mode.
      const ids = new Set(sources.map(s => s.id))
      const localStances = (stances: TopicCluster['cnStances']) => stances.flatMap(stance => {
        const quotes = stance.representativeQuotes.filter(q => ids.has(q.sourceId))
        return quotes.length ? [{ ...stance, representativeQuotes: quotes, stanceSummary: quotes[0].text }] : []
      })
      return [{ ...cluster, sources, headline: sources[0].title, neutralSummary: sources[0].excerpt,
        cnStances: localStances(cluster.cnStances), enStances: localStances(cluster.enStances),
        temperatureGapScore: 0, temperatureGapLabel: t('common.waitingForMoreSignalsIn') }]
    })
  }, [curatePulse, effectiveClusters, settings.sources.networkMode, t])
  const categoryExclusions = curatePulse ? settings.reading.categoryExclusions : undefined
  const { sources, reading, automation } = settings
  const rules = useMemo(() => visibilityRules({ sources, reading, automation }, curatePulse), [sources, reading, automation, curatePulse])
  const projection = useMemo(
    () => projectTopicVisibility(networkScopedClusters, rules, t('common.waitingForMoreSignalsIn')),
    [networkScopedClusters, rules, t],
  )
  const keywordFiltered = useMemo(() => ({ visible: projection.visible, mutedCount: projection.blocked.length }), [projection])

  const shouldIndexTopics = customTopics.length > 0 || hasTopicEditor
  const translationCacheRevision = useTranslationCacheRevision(shouldIndexTopics)
  const customTopicIndex = useMemo(() => shouldIndexTopics ? buildCustomTopicIndex(keywordFiltered.visible, settings) : [],
    [keywordFiltered.visible, settings, shouldIndexTopics, translationCacheRevision])
  const customTopicMatches = useMemo(() => new Map(customTopics.map((rule) => {
    const automationRule = settings.automation?.rules.find((item) => `rule-${item.id}` === rule.id)
    return [
      customCategoryKey(rule.id),
      automationRule
        ? keywordFiltered.visible.filter((cluster) => matchRuleConditionsClient(automationRule.conditions, cluster))
        : matchCustomTopic(rule, customTopicIndex),
    ]
  })), [customTopics, customTopicIndex, keywordFiltered.visible, settings.automation?.rules])

  const includeBroadAi = settings.reading.aiCircleIncludeBroadMentions === true
  const categoryMatches = useMemo(() => isCustomCategoryKey(domainFilter) ? customTopicMatches.get(domainFilter) ?? []
    : filterClustersByCategory(keywordFiltered.visible, domainFilter, { includeBroad: includeBroadAi }),
  [customTopicMatches, domainFilter, keywordFiltered.visible, includeBroadAi])
  const filteredClusters = useMemo(() => {
    const eligible = filterCurationCategory(categoryMatches, domainFilter, categoryExclusions)
    if (!curatePulse) return eligible
    const isPinned = (id: string) => workspace.trackings[id]?.pinned === true
    const demoted = rankPersonalCuratedClusters(eligible, settings.sources.demotedSources, settings.sources.mutedSources, isPinned)
    return rankByInterests(demoted, reading.interests, reading.interestsPaused, isPinned)
  }, [categoryMatches, domainFilter, categoryExclusions, curatePulse, settings.sources.demotedSources,
    settings.sources.mutedSources, reading.interests, reading.interestsPaused, workspace.trackings])

  const restoredTopics = useMemo(() => new Set(reading.restoredTopicIds), [reading.restoredTopicIds])
  /** 实时热点里「为什么看到 / 为什么没看到」需要的原始数据；原因在打开时才计算。 */
  const topicVisibility = useMemo<TopicVisibility>(() => ({
    rules,
    scoped: networkScopedClusters,
    blocked: projection.blocked,
    excluded: filteredClusters.length === categoryMatches.length ? []
      : categoryMatches.filter(({ id }) => isCurationTopicExcluded(id, domainFilter, categoryExclusions)),
    unverified: reading.hideUnverifiedRumorsInWire === true
      ? filteredClusters.filter((cluster) => !restoredTopics.has(cluster.id) && isWireUnverifiedRumor(cluster)) : [],
    category: domainFilter,
  }), [rules, networkScopedClusters, projection.blocked, filteredClusters, categoryMatches, domainFilter, categoryExclusions,
    reading.hideUnverifiedRumorsInWire, restoredTopics])

  const activeCluster = useMemo<TopicCluster | null>(
    () =>
      filteredClusters.find((c) => c.id === selectedClusterId) ??
      (readingTopic?.id === selectedClusterId ? readingTopic : undefined) ??
      filteredClusters[0] ??
      (curatePulse || isCustomCategoryKey(domainFilter) ? null : keywordFiltered.visible[0]) ??
      null,
    [curatePulse, domainFilter, filteredClusters, keywordFiltered.visible, readingTopic, selectedClusterId],
  )

  const categoryCounts = useMemo<Record<ActiveCategoryKey, number>>(() => {
    const counts: Record<ActiveCategoryKey, number> = {
      all: keywordFiltered.visible.length,
      ai: filterCurationCategory(filterClustersByCategory(keywordFiltered.visible, 'ai', { includeBroad: includeBroadAi }), 'ai', categoryExclusions).length,
      hot: 0,
      tech: 0,
      finance: 0,
      society: 0,
      culture: 0,
      sports: 0,
    }
    for (const c of keywordFiltered.visible) {
      const cat = resolveClusterCategory(c)
      if (cat !== 'ai' && !isCurationTopicExcluded(c.id, cat, categoryExclusions)) counts[cat] += 1
    }
    for (const [id, matches] of customTopicMatches) counts[id] = filterCurationCategory(matches, id, categoryExclusions).length
    return counts
  }, [customTopicMatches, keywordFiltered.visible, includeBroadAi, categoryExclusions])

  return { topicVisibility, effectiveClusters, categoryExclusions, keywordFiltered, customTopicIndex, customTopicMatches, includeBroadAi, filteredClusters, activeCluster, categoryCounts }
}
