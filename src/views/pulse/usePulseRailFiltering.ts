import { useCallback, useMemo } from 'react'
import type { TopicCluster } from '@/contracts/glassnews'
import { countBroadAiClusters, isCustomCategoryKey } from '@/lib/workspace-filters'
import { customCategoryKey } from '@/lib/category-preferences'
import { getBuiltInSubtags, orderSubfilterItems, resolveCategorySubtags } from '@/lib/category-subtags'
import { updateSettings } from '@/settings/store'
import { filterUnreadWithPinnedActive } from '@/lib/read-state-keys'
import { hasBilingualTopic, hasSurgingEvidence } from '@/core/state-honesty-pure'
import { rankPersonalCuratedClusters } from '@/core/personal-curation-pure'
import { rankByInterests } from '@/lib/interests'
import { filterPulseWireTopics } from './pulse-wire-visibility'
import type { PulseWorkspaceModel } from './pulse-workspace-model'

/** Keep scoped topic projection separate from navigation, persistence and keyboard effects. */
export function usePulseRailFiltering(model: PulseWorkspaceModel, windowsFlow: boolean) {
  const {
    clusters, customTopicMatches, domainFilter, lifecycleFilter, now, pinnedReadId, readState,
    regionFilter, selection, setPinnedReadId, setSelection, settings, showRegions, sortMode, trackings, unreadOnly,
  } = model
  const canSortByGap = useMemo(() => clusters.some((cluster) => hasBilingualTopic(cluster)), [clusters])
  const baseCategoryClusters = useMemo(() => {
    const sorted = [...clusters].sort((a, b) => {
      const pinnedOrder = Number(Boolean(trackings[b.id]?.pinned)) - Number(Boolean(trackings[a.id]?.pinned))
      if (pinnedOrder) return pinnedOrder
      const ruleOrder = Number(Boolean(b.ruleBoosted)) - Number(Boolean(a.ruleBoosted))
      if (ruleOrder) return ruleOrder
      if (sortMode === 'latest') return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
      if (Boolean(a.boosted) !== Boolean(b.boosted)) {
        return a.boosted ? -1 : 1
      }
      return sortMode === 'gap' && canSortByGap
        ? b.temperatureGapScore - a.temperatureGapScore
        : b.heatIndex - a.heatIndex
    })
    if (!windowsFlow) return sorted
    const isPinned = (id: string) => trackings[id]?.pinned === true
    const demoted = rankPersonalCuratedClusters(sorted, settings.sources.demotedSources, settings.sources.mutedSources, isPinned)
    return rankByInterests(demoted, settings.reading.interests, settings.reading.interestsPaused, isPinned)
  }, [clusters, sortMode, trackings, canSortByGap, settings.sources.demotedSources, settings.sources.mutedSources,
    settings.reading.interests, settings.reading.interestsPaused, windowsFlow])

  const category = isCustomCategoryKey(domainFilter) ? null : domainFilter
  const regionClusters = useMemo(() => !showRegions || regionFilter === 'all' ? baseCategoryClusters :
    baseCategoryClusters.filter((item) => item.sources.some((source) => source.region === regionFilter)),
  [baseCategoryClusters, regionFilter, showRegions])
  const subfiltersModel = useMemo(() => {
    const builtIns = category && category !== 'all' ? getBuiltInSubtags(category) : []
    const matches = new Map<string, Set<string>>(builtIns.map(({ id }) => [id, new Set()]))
    if (category && category !== 'all') {
      for (const cluster of regionClusters) {
        for (const id of resolveCategorySubtags(category, cluster, now)) matches.get(id)?.add(cluster.id)
      }
    }
    const visibleIds = new Set(regionClusters.map(({ id }) => id))
    const topics = settings.navigation.customTopics.filter((rule) => rule.scope === category).map((rule) => {
      const id = customCategoryKey(rule.id)
      const hits = new Set((customTopicMatches.get(id) ?? []).map((item) => item.id).filter((key) => visibleIds.has(key)))
      matches.set(id, hits)
      return { rule, count: hits.size }
    })
    const hiddenIds = category ? settings.navigation.hiddenBuiltInSubtags[category] ?? [] : []
    const items = orderSubfilterItems(builtIns.map((item) => ({ ...item, count: matches.get(item.id)?.size ?? 0 })), hiddenIds)
    const hiddenIdSet = new Set(hiddenIds)
    return { matches, items, topics, hidden: builtIns.filter(({ id }) => hiddenIdSet.has(id)) }
  }, [category, settings.navigation, customTopicMatches, regionClusters, now])
  const selectedId = selection.category === domainFilter ? selection.id : 'all'
  const subfilter = subfiltersModel.hidden.some(({ id }) => id === selectedId) ||
    !subfiltersModel.matches.has(selectedId) ? 'all' : selectedId
  const selectSubfilter = (id: string) => {
    setSelection({ category: domainFilter, id })
    setPinnedReadId(null)
  }
  const railClusters = useMemo(() => subfilter === 'all' ? regionClusters :
    regionClusters.filter(({ id }) => subfiltersModel.matches.get(subfilter)?.has(id)),
  [regionClusters, subfilter, subfiltersModel])
  const statusFilteredClusters = useMemo(() => {
    if (lifecycleFilter === 'all') return railClusters
    return railClusters.filter((cluster) => {
      const badges = cluster.lifecycleBadges ?? []
      if (lifecycleFilter === 'new') return badges.includes('new')
      if (lifecycleFilter === 'surging') return hasSurgingEvidence(cluster)
      const platformCount = cluster.platformCount ?? new Set(cluster.sources.map((source) => source.platform)).size
      return platformCount >= 2
    })
  }, [railClusters, lifecycleFilter])

  const isClusterRead = useCallback(
    (cluster: TopicCluster) => (readState ? readState.isClusterRead(cluster) : false),
    [readState],
  )
  const includeBroadAi = settings.reading.aiCircleIncludeBroadMentions === true
  const broadAiCount = useMemo(
    () => countBroadAiClusters(model.allClusters ?? clusters),
    [model.allClusters, clusters],
  )
  const toggleIncludeBroadAi = useCallback(() => {
    updateSettings((prev) => ({
      ...prev,
      reading: {
        ...prev.reading,
        aiCircleIncludeBroadMentions: !(prev.reading.aiCircleIncludeBroadMentions === true),
      },
    }))
  }, [])
  const wireTopics = useMemo(() => windowsFlow
    ? filterPulseWireTopics(statusFilteredClusters, settings.reading.hiddenTopicIds, settings.reading.hideUnverifiedRumorsInWire === true,
      settings.reading.restoredTopicIds)
    : statusFilteredClusters, [statusFilteredClusters, settings.reading.hiddenTopicIds, settings.reading.hideUnverifiedRumorsInWire,
    settings.reading.restoredTopicIds, windowsFlow])
  const unreadClusterCount = useMemo(
    () => wireTopics.reduce((count, cluster) => count + (isClusterRead(cluster) ? 0 : 1), 0),
    [wireTopics, isClusterRead],
  )
  const visibleRailClusters = useMemo(
    () =>
      filterUnreadWithPinnedActive(
        wireTopics,
        unreadOnly,
        isClusterRead,
        (cluster) => cluster.id,
        pinnedReadId,
      ),
    [wireTopics, unreadOnly, isClusterRead, pinnedReadId],
  )

  const setHidden = (id: string, hide: boolean) => {
    if (!category || category === 'all') return
    if (hide && id === subfilter) selectSubfilter('all')
    updateSettings((current) => {
      const old = current.navigation.hiddenBuiltInSubtags
      const ids = old[category] ?? []
      return { ...current, navigation: { ...current.navigation,
        hiddenBuiltInSubtags: { ...old, [category]: hide ? [...ids, id] : ids.filter((item) => item !== id) } } }
    })
  }

  return {
    category, regionClusters, subfiltersModel, subfilter, selectSubfilter, railClusters, isClusterRead,
    includeBroadAi, broadAiCount, toggleIncludeBroadAi, unreadClusterCount, visibleRailClusters,
    setHidden, canSortByGap,
  }
}
