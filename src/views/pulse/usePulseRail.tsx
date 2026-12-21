import { getProgressBridge } from '@/platform/progress-bridge'
import { useCallback, useEffectEvent } from 'react'
import { useEffect, useMemo } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { openReaderTabInDeck, replaceReaderTabInDeck } from '@/lib/reader-tabs'
import type { TopicCluster } from '@/contracts/glassnews'
import { countBroadAiClusters, isCustomCategoryKey } from '@/lib/workspace-filters'
import { customCategoryKey } from '@/lib/category-preferences'
import { getBuiltInSubtags, orderSubfilterItems, resolveCategorySubtags } from '@/lib/category-subtags'
import { updateSettings } from '@/settings/store'
import { getPlatformAdapter } from '@/platform'
import { markListReadWithUndo } from '@/lib/mark-list-read'
import { filterUnreadWithPinnedActive, getClusterReadKeys } from '@/lib/read-state-keys'
import { computeNextListIndex, useListKeyboardNav } from '@/lib/use-list-keyboard-nav'
import { useEditorialNavigationKeys } from '@/lib/use-editorial-navigation-keys'
import { getProvenanceBridge } from '@/platform/provenance-bridge'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { extractEntityCandidates } from '@/core/entity-extract-pure'
import { hasBilingualTopic, hasSurgingEvidence } from '@/core/state-honesty-pure'
import { rankPersonalCuratedClusters } from '@/core/personal-curation-pure'
import { isWindowsEditorialMenu } from '@/lib/editorial-context-menu'
import { usePulseRailKeyboard } from './usePulseRailKeyboard'
import { filterPulseWireTopics } from './pulse-wire-visibility'

import type { usePulseNavigation } from './usePulseNavigation'

export function usePulseRail(model: ReturnType<typeof usePulseNavigation>) {
  const {
    clusters,
    domainFilter,
    customTopicMatches,
    webViewSuppressed,
    rightRailCollapsed,
    onExpandRightRail,
    settings,
    trackings,
    onEnsureTopic,
    onResetDomain,
    selectedClusterId,
    onSelectCluster,
    onSetTrackingStatus,
    onToggleSaveArticle,
    onToast,
    readState,
    t,
    sortMode,
    selection,
    setSelection,
    regionFilter,
    setRegionFilter,
    unreadOnly,
    setUnreadOnly,
    viewMode,
    setViewMode,
    setArchiveEntity,
    setArchiveCandidates,
    lifecycleFilter,
    setLifecycleFilter,
    pinnedReadId,
    setPinnedReadId,
    now,
    showRegions,
    readingSource,
    setReadingSource,
    setFrontMode,
    frontMode,
    backToOverview,
    frontPageBridge,
    setDifferenceTarget,
    leaveOverview,
  } = model
  const windowsFlow = isWindowsEditorialMenu()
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
    return windowsFlow ? rankPersonalCuratedClusters(
      sorted, settings.sources.demotedSources, settings.sources.mutedSources, (id) => trackings[id]?.pinned === true,
    ) : sorted
  }, [clusters, sortMode, trackings, canSortByGap, settings.sources.demotedSources, settings.sources.mutedSources, windowsFlow])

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
    ? filterPulseWireTopics(statusFilteredClusters, settings.reading.hiddenTopicIds, settings.reading.hideUnverifiedRumorsInWire === true)
    : statusFilteredClusters, [statusFilteredClusters, settings.reading.hiddenTopicIds, settings.reading.hideUnverifiedRumorsInWire, windowsFlow])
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

  const handleExplicitSelectCluster = useCallback(
    (id: string) => {
      leaveOverview()
      setFrontMode('reading')
      setDifferenceTarget(null)
      onSelectCluster(id)
      const target = railClusters.find((item) => item.id === id)
      if (target) {
        if (target.sources.length === 1 && target.sources[0]) replaceReaderTabInDeck(target.sources[0])
        readState?.markClusterRead(target)
        if (unreadOnly) setPinnedReadId(target.id)
      }
    },
    [setFrontMode, setDifferenceTarget, setPinnedReadId, leaveOverview, onSelectCluster, railClusters, readState, unreadOnly],
  )

  const openClusterInNewTab = useCallback(
    (id: string) => {
      const targetCluster = railClusters.find((item) => item.id === id)
      const targetSource = targetCluster?.sources[0]
      if (!targetCluster || !targetSource) return
      const result = openReaderTabInDeck(targetSource)
      if (result.replacedId) onToast?.(t('r20.tabs.maxReached'))
      leaveOverview()
      setFrontMode('reading')
      setDifferenceTarget(null)
      onSelectCluster(id)
      setReadingSource({ clusterId: id, source: targetSource })
      readState?.markClusterRead(targetCluster)
      if (unreadOnly) setPinnedReadId(id)
    },
    [setFrontMode, setDifferenceTarget, setReadingSource, setPinnedReadId, leaveOverview, onSelectCluster, railClusters, readState, unreadOnly, onToast, t],
  )

  const handleToggleUnreadOnly = useCallback(() => {
    const next = !unreadOnly
    const current = railClusters.find((item) => item.id === selectedClusterId) ?? railClusters[0]
    setPinnedReadId(next && current && isClusterRead(current) ? current.id : null)
    setUnreadOnly(next)
  }, [setPinnedReadId, setUnreadOnly, isClusterRead, railClusters, selectedClusterId, unreadOnly])

  const handleMarkAllRead = useCallback((list: TopicCluster[]) => {
    if (!readState?.hydrated) return
    markListReadWithUndo(list.flatMap(getClusterReadKeys), readState, t('pulse.markedCurrentListAsRead'), t('mobile.a4.swipe.undo'))
    setPinnedReadId(null)
  }, [setPinnedReadId, readState, t])

  const handleToggleClusterRead = useCallback(
    (cluster: TopicCluster) => {
      if (!readState) return
      const currentlyRead = readState.isClusterRead(cluster)
      if (currentlyRead) {
        readState.markClusterUnread(cluster)
        if (pinnedReadId === cluster.id) setPinnedReadId(null)
      } else {
        readState.markClusterRead(cluster)
        if (unreadOnly && cluster.id === selectedClusterId) {
          setPinnedReadId(cluster.id)
        }
      }
    },
    [setPinnedReadId, pinnedReadId, readState, selectedClusterId, unreadOnly],
  )

  const toggleRailWatch = useCallback((id: string) => {
    onSetTrackingStatus(id, trackings[id]?.status === 'watching' ? 'untracked' : 'watching')
  }, [onSetTrackingStatus, trackings])

  const visibleCluster = visibleRailClusters.find((cluster) => cluster.id === selectedClusterId) ?? visibleRailClusters[0]
  const selectClusterEvent = useEffectEvent((id: string) => onSelectCluster(id))

  useEffect(() => {
    if (visibleCluster && visibleCluster.id !== selectedClusterId) {
      const nextId = visibleCluster.id
      queueMicrotask(() => selectClusterEvent(nextId))
    }
  }, [selectedClusterId, visibleCluster])

  const selectedRailIndex = visibleCluster
    ? visibleRailClusters.findIndex((item) => item.id === visibleCluster.id)
    : -1

  useEditorialNavigationKeys({
    enabled: !windowsFlow && !webViewSuppressed && viewMode === 'front',
    actions: { moveNext: true, movePrev: true, toggleRead: true },
    onMove: (direction) => {
      const next = computeNextListIndex(selectedRailIndex, visibleRailClusters.length, direction)
      const target = visibleRailClusters[next]
      if (target && next !== selectedRailIndex) handleExplicitSelectCluster(target.id)
    },
    onToggleRead: () => {
      if (visibleCluster) handleToggleClusterRead(visibleCluster)
    },
  })

  const readerItemFor = (cluster: TopicCluster) => (readingSource?.clusterId === cluster.id
    ? cluster.sources.find(({ id }) => id === readingSource.source.id) : undefined) ?? cluster.sources[0]
  const openExternal = (cluster: TopicCluster) => {
    const target = readerItemFor(cluster)
    if (!target?.url) return
    readState?.markClusterRead(cluster)
    if (unreadOnly) setPinnedReadId(cluster.id)
    void getPlatformAdapter().external.openUrl(target.url)
  }
  const saveArticle = (cluster: TopicCluster) => {
    const target = readerItemFor(cluster)
    if (target) onToggleSaveArticle(target, cluster.id)
  }
  useListKeyboardNav({
    enabled: !windowsFlow && !webViewSuppressed,
    items: visibleRailClusters,
    selectedIndex: selectedRailIndex,
    onSelectItem: (cluster) => handleExplicitSelectCluster(cluster.id),
    onOpenExternal: openExternal,
    onToggleSave: saveArticle,
  })
  const keyboard = usePulseRailKeyboard({
    active: viewMode === 'front', blocked: webViewSuppressed, collapsed: rightRailCollapsed, items: visibleRailClusters,
    selectedId: visibleCluster?.id, canLeave: frontMode === 'reading' || frontMode === 'difference',
    selectionScope: domainFilter + ':' + subfilter + ':' + regionFilter + ':' + lifecycleFilter + ':' + Number(unreadOnly),
    expand: onExpandRightRail,
    open: (cluster) => {
      const source = cluster.sources[0]
      if (!source) return
      handleExplicitSelectCluster(cluster.id)
      if (cluster.sources.length > 1) {
        replaceReaderTabInDeck(source)
        readState?.markSourceRead(source)
        setReadingSource({ clusterId: cluster.id, source })
      }
    },
    leave: () => {
      setReadingSource(null)
      setDifferenceTarget(null)
      if (frontPageBridge) backToOverview()
      else setFrontMode('list')
    },
    external: openExternal, save: saveArticle, toggleRead: handleToggleClusterRead,
  })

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

  const viewToggle = (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--rule)] px-4 py-1.5">
      <SegmentedControl
        ariaLabel={t('pulse.liveHotspotViewSwitching')}
        compact
        value={viewMode === 'catch-up' || viewMode === 'rumors' || viewMode === 'entity-archive' ? 'front' : viewMode}
        onChange={setViewMode}
        options={[
          { value: 'front', label: t('pulse.intensiveReadingOfTheFront') },
          { value: 'radar', label: t('pulse.r16.trends') },
        ]}
      />
      <div className="flex items-center gap-1.5">
        {getProvenanceBridge() && (
          <EditorialButton size="sm" variant="ghost" data-testid="open-rumor-desk-btn" aria-pressed={viewMode === 'rumors'}
            onClick={() => setViewMode(viewMode === 'rumors' ? 'front' : 'rumors')}>
            {t('r18.rumor.deskButton')}
          </EditorialButton>
        )}
        <EditorialButton size="sm" variant="ghost" data-testid="open-entity-archive-btn" aria-pressed={viewMode === 'entity-archive'}
          onClick={() => {
            if (viewMode === 'entity-archive') { setViewMode('front'); return }
            const current = clusters.find((cluster) => cluster.id === selectedClusterId)
            const candidates = current
              ? extractEntityCandidates({
                  headline: current.headline,
                  summary: current.neutralSummary,
                  aiTags: current.aiTags,
                })
              : []
            setArchiveCandidates(candidates)
            setArchiveEntity(candidates[0] ?? '')
            setViewMode('entity-archive')
          }}>
          {t('r23.pulse.entityArchive')}
        </EditorialButton>
        {viewMode !== 'radar' && getProgressBridge() ? (
          <EditorialButton size="sm" variant="ghost" aria-pressed={viewMode === 'catch-up'}
            onClick={() => setViewMode(viewMode === 'catch-up' ? 'front' : 'catch-up')}>
            {t('pulse.r16.catchUp')}
          </EditorialButton>
        ) : <span className="gn-meta truncate text-[var(--ink-subtle)]">
          {viewMode === 'front' ? t('pulse.65FrontPageFeature35') : t('pulse.24HourPeriodByPeriod')}
        </span>}
      </div>
    </div>
  )

  const handleSelectFromRadar = useCallback(
    async (topicId: string) => {
      if (!clusters.some(({ id }) => id === topicId)) {
        const status = await onEnsureTopic?.(topicId)
        if (status !== 'already' && status !== 'added') { onToast?.(t('pulse.r16.missing')); return }
        onResetDomain()
      }
      setViewMode('front')
      setFrontMode('reading')
      setDifferenceTarget(null)
      setLifecycleFilter('all')
      setRegionFilter('all')
      setUnreadOnly(false)
      setPinnedReadId(null)
      setSelection({ category: domainFilter, id: 'all' })
      onSelectCluster(topicId)
      const target = clusters.find((item) => item.id === topicId)
      if (target) readState?.markClusterRead(target)
      window.requestAnimationFrame(() => {
        document.getElementById('topic-spread-timeline')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      })
    },
    [setViewMode, setFrontMode, setDifferenceTarget, setLifecycleFilter, setRegionFilter, setUnreadOnly, setPinnedReadId, setSelection, clusters, domainFilter, onEnsureTopic, onResetDomain, onSelectCluster, readState, onToast, t],
  )

  return {
    category,
    regionClusters,
    subfiltersModel,
    subfilter,
    selectSubfilter,
    railClusters,
    isClusterRead,
    includeBroadAi,
    broadAiCount,
    toggleIncludeBroadAi,
    unreadClusterCount,
    visibleRailClusters,
    handleExplicitSelectCluster: (id: string) => { keyboard.clearCursor(); handleExplicitSelectCluster(id) },
    openClusterInNewTab: (id: string) => { keyboard.clearCursor(); openClusterInNewTab(id) },
    keyboardCursorId: keyboard.cursorId,
    exitKeyboardReading: keyboard.exitReading,
    handleToggleUnreadOnly,
    handleMarkAllRead,
    handleToggleClusterRead,
    toggleRailWatch,
    visibleCluster,
    setHidden,
    viewToggle,
    handleSelectFromRadar,
    canSortByGap,
  }
}
