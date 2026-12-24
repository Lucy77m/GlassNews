import { useReadingTopic } from '@/lib/reading-topic'
import { useMemo } from 'react'
import { customCategoryKey } from '@/lib/category-preferences'
import { buildCustomTopicIndex, matchCustomTopic } from '@/lib/custom-topic-matcher'
import { matchRuleConditionsClient } from '@/lib/automation-channels'
import type { DesktopSettingsV1, CustomTopicRule } from '@/settings/schema'
import { filterCurationCategory, filterPersonalCuratedClusters, isCurationTopicExcluded, rankPersonalCuratedClusters, restrictCurationSourceToDirect } from '@/core/personal-curation-pure'
import { isWindowsEditorialMenu } from '@/lib/editorial-context-menu'
import type { TopicCluster } from '@/contracts/glassnews'
import { useTranslationCacheRevision } from '@/lib/translation-store'
import { applyKeywordFilterToClustersClient, filterClustersByCategory, resolveClusterCategory, type ActiveCategoryKey, isCustomCategoryKey } from '@/lib/workspace-filters'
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
  const curated = useMemo(() => filterPersonalCuratedClusters(
    networkScopedClusters,
    curatePulse ? settings.sources.mutedSources : undefined,
    curatePulse ? settings.reading.hiddenTopicIds : undefined,
    t('common.waitingForMoreSignalsIn'),
  ), [curatePulse, networkScopedClusters, settings.sources.mutedSources, settings.reading.hiddenTopicIds, t])

  const keywordFiltered = useMemo(() => {
    const filtered = applyKeywordFilterToClustersClient(
      curated.visible, settings.sources.mutedKeywords, settings.sources.boostKeywords,
    )
    const rules = settings.automation?.rules.filter((rule) => rule.enabled && (rule.actions.mute || rule.actions.pinBoost)) ?? []
    let muted = 0
    const visible = filtered.visible.flatMap((cluster) => {
      const matched = rules.filter((rule) => matchRuleConditionsClient(rule.conditions, cluster))
      if (matched.some((rule) => rule.actions.mute)) { muted++; return [] }
      return [{ ...cluster, ruleBoosted: matched.some((rule) => rule.actions.pinBoost) }]
    })
    return { visible, mutedCount: curated.mutedCount + filtered.mutedCount + muted }
  }, [curated, settings.sources.boostKeywords, settings.sources.mutedKeywords, settings.automation?.rules])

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
  const filteredClusters = useMemo(() => {
    const matching = isCustomCategoryKey(domainFilter) ? customTopicMatches.get(domainFilter) ?? []
      : filterClustersByCategory(keywordFiltered.visible, domainFilter, { includeBroad: includeBroadAi })
    const eligible = filterCurationCategory(matching, domainFilter, categoryExclusions)
    return curatePulse ? rankPersonalCuratedClusters(
      eligible, settings.sources.demotedSources, settings.sources.mutedSources, (id) => workspace.trackings[id]?.pinned === true,
    ) : eligible
  }, [customTopicMatches, domainFilter, keywordFiltered.visible, includeBroadAi, categoryExclusions,
    curatePulse, settings.sources.demotedSources, settings.sources.mutedSources, workspace.trackings])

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

  return { effectiveClusters, categoryExclusions, keywordFiltered, customTopicIndex, customTopicMatches, includeBroadAi, filteredClusters, activeCluster, categoryCounts }
}
