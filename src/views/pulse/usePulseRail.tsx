import { useCallback, useEffect, useEffectEvent } from 'react'
import { openReaderTabInDeck, replaceReaderTabInDeck } from '@/lib/reader-tabs'
import type { TopicCluster } from '@/contracts/glassnews'
import { getPlatformAdapter } from '@/platform'
import { markListReadWithUndo } from '@/lib/mark-list-read'
import { getClusterReadKeys } from '@/lib/read-state-keys'
import { computeNextListIndex, useListKeyboardNav } from '@/lib/use-list-keyboard-nav'
import { useEditorialNavigationKeys } from '@/lib/use-editorial-navigation-keys'
import { isWindowsEditorialMenu } from '@/lib/editorial-context-menu'
import { usePulseRailKeyboard } from './usePulseRailKeyboard'
import { usePulseRailFiltering } from './usePulseRailFiltering'
import { PulseViewToggle } from './PulseViewToggle'
import type { PulseWorkspaceModel } from './pulse-workspace-model'

export function usePulseRail(model: PulseWorkspaceModel) {
  const {
    clusters,
    domainFilter,
    webViewSuppressed,
    rightRailCollapsed,
    onExpandRightRail,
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
    setSelection,
    regionFilter,
    setRegionFilter,
    unreadOnly,
    setUnreadOnly,
    viewMode,
    setViewMode,
    lifecycleFilter,
    setLifecycleFilter,
    pinnedReadId,
    setPinnedReadId,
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
  const filtering = usePulseRailFiltering(model, windowsFlow)
  const { railClusters, isClusterRead, visibleRailClusters, subfilter } = filtering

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
      if (result.replacedId) onToast?.(t('r20.tabs.maxReached'), 'warning')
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

  const handleSelectFromRadar = useCallback(
    async (topicId: string) => {
      if (!clusters.some(({ id }) => id === topicId)) {
        const status = await onEnsureTopic?.(topicId)
        if (status !== 'already' && status !== 'added') { onToast?.(t('pulse.r16.missing'), 'error'); return }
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
    ...filtering,
    handleExplicitSelectCluster: (id: string) => { keyboard.clearCursor(); handleExplicitSelectCluster(id) },
    openClusterInNewTab: (id: string) => { keyboard.clearCursor(); openClusterInNewTab(id) },
    keyboardCursorId: keyboard.cursorId,
    exitKeyboardReading: keyboard.exitReading,
    handleToggleUnreadOnly,
    handleMarkAllRead,
    handleToggleClusterRead,
    toggleRailWatch,
    visibleCluster,
    viewToggle: <PulseViewToggle model={model} />,

    handleSelectFromRadar,
  }
}
