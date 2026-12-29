import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import {
  consumePulseTopicReading,
  isPulseViewModeIntent,
  PULSE_VIEW_MODE_EVENT,
  PULSE_VIEW_MODE_STORAGE,
  subscribePulseTopicReading,
} from '@/lib/pulse-view-intent'
import type { TopicCluster } from '@/contracts/glassnews'
import { getFrontPageBridge } from '@/platform/front-page-bridge'
import type { ReportDifference } from '@/contracts/front-page'
import { useI18n } from '@/i18n/useI18n'
import { setReadingTopic } from '@/lib/reading-topic'
import { restorePulseSession, savePulseSession } from './pulse-session'
import { usePulseReadingPosition } from './usePulseReadingPosition'
import { type PulseViewProps } from './pulse-types'

/** The freshest copy of the open story, or the one last seen when it is no longer loaded. */
function resolveOpenedTopic(topicId: string, lists: TopicCluster[][], lastSeen: TopicCluster | null): TopicCluster | null {
  for (const list of lists) {
    const found = list.find(({ id }) => id === topicId)
    if (found) return found
  }
  return lastSeen?.id === topicId ? lastSeen : null
}

export function usePulseNavigation({
  clusters,
  allClusters,
  domainFilter,
  customTopic,
  customTopicMatches,
  onEditTopic,
  getTopicActions,
  defaultLens = 'dual',
  defaultSortMode = 'heat',
  rightRailCollapsed = false,
  onExpandRightRail,
  webViewSuppressed = false,
  settings,
  credentials,
  trackings,
  unreadCountByTopic,
  savedUrls,
  syncing = false,
  syncProgress = null,
  adapterStatuses = [],
  revision,
  onEnsureTopic,
  topicVisibility,
  onOpenRuleSettings,
  onSelectCategory,
  onResetDomain,
  selectedClusterId,
  onSelectCluster,
  onSetTrackingStatus,
  onTogglePin,
  onSaveSnapshot,
  onToggleSaveArticle,
  onSyncAll,
  onOpenChangeLog,
  onContrast,
  onDebate,
  onOpenChannels,
  onOpenSourcesSettings,
  onSwitchNetworkMode,
  onCapture,
  onOpenTranslationSettings,
  onToast,
  onOpenBriefing,
  unreadAlertCount = 0,
  readState,
  hasMoreClusters = false,
  onLoadMoreClusters,
}: PulseViewProps) {
  const { t } = useI18n()

  const frontPageBridge = getFrontPageBridge()
  const overviewDefault = Boolean(frontPageBridge) && (settings.reading.frontPageDefault ?? 'overview') === 'overview'
  const scope = `${domainFilter}\n${settings.sources.networkMode}`
  const [initial] = useState(() => restorePulseSession({ scope, defaultSortMode, overviewDefault }))
  const [sortMode, setSortMode] = useState(initial.sortMode)
  const [selection, setSelection] = useState({ category: domainFilter, id: initial.subfilterId })
  const [regionFilter, setRegionFilter] = useState(initial.regionFilter)
  const [unreadOnly, setUnreadOnly] = useState(initial.unreadOnly)
  const [viewMode, setViewMode] = useState<'front' | 'radar' | 'catch-up' | 'rumors' | 'entity-archive'>('front')
  const [archiveEntity, setArchiveEntity] = useState('')
  const [archiveCandidates, setArchiveCandidates] = useState<string[]>([])
  useEffect(() => {
    const applyMode = (raw: unknown) => {
      if (isPulseViewModeIntent(raw)) setViewMode(raw)
    }
    const onModeEvent = (event: Event) => {
      applyMode((event as CustomEvent<unknown>).detail)
      try {
        sessionStorage.removeItem(PULSE_VIEW_MODE_STORAGE)
      } catch { /* storage unavailable */ }
    }
    window.addEventListener(PULSE_VIEW_MODE_EVENT, onModeEvent)
    try {
      const pending = sessionStorage.getItem(PULSE_VIEW_MODE_STORAGE)
      if (pending) {
        applyMode(pending)
        sessionStorage.removeItem(PULSE_VIEW_MODE_STORAGE)
      }
    } catch { /* storage unavailable */ }
    return () => window.removeEventListener(PULSE_VIEW_MODE_EVENT, onModeEvent)
  }, [])
  const [lifecycleFilter, setLifecycleFilter] = useState(initial.lifecycleFilter)
  const [pinnedReadId, setPinnedReadId] = useState(initial.pinnedReadId)
  const [now, setNow] = useState(Date.now)
  const showRegions = settings.sources.networkMode === 'global' || clusters.some(c => c.sources.some(s => s.region === 'en'))
  const [frontMode, setFrontMode] = useState(initial.frontMode)
  const [differenceTarget, setDifferenceTarget] = useState(initial.differenceTarget)
  /** Each explicit opening is a new object, so it can be told apart from a story opened earlier. */
  const [opened, setOpened] = useState<{ id: string } | null>(() => initial.openedTopic && { id: initial.openedTopic.id })
  const [openedTopic, setOpenedTopic] = useState<TopicCluster | null>(initial.openedTopic)
  const { overviewScrollRef, detailScrollRef, readerResume, rememberScroll, restoreOverviewScroll, startAtTop } =
    usePulseReadingPosition(initial.frontMode === 'reading')
  const [prevScope, setPrevScope] = useState(scope)
  const [prevOpened, setPrevOpened] = useState(opened)
  if (prevScope !== scope) {
    setPrevScope(scope)
    setSelection({ category: domainFilter, id: 'all' })
    setRegionFilter('all')
    setPinnedReadId(null)
    // The open story and any comparison belong to the previous category, unless this jump opened the story.
    if (opened === prevOpened) {
      setOpened(null)
      setDifferenceTarget(null)
      if (frontMode === 'reading' || frontMode === 'difference') setFrontMode(overviewDefault ? 'overview' : 'reading')
    }
  }
  if (prevOpened !== opened) setPrevOpened(opened)
  const liveTopic = opened && resolveOpenedTopic(opened.id, [clusters, allClusters ?? []], openedTopic)
  if (liveTopic !== openedTopic) setOpenedTopic(liveTopic)
  useEffect(() => { setReadingTopic(openedTopic) }, [openedTopic])
  useEffect(() => {
    if (domainFilter !== 'hot') return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [domainFilter])
  const [readingSource, setReadingSource] = useState(initial.readingSource)
  const [frontPageTick, setFrontPageTick] = useState(0)
  const [prevSelectedClusterId, setPrevSelectedClusterId] = useState(selectedClusterId)
  if (prevSelectedClusterId !== selectedClusterId) {
    // The list also reselects after a category, filter or refresh; only an explicit opening may enter reading.
    setPrevSelectedClusterId(selectedClusterId)
    if (readingSource?.clusterId !== selectedClusterId) setReadingSource(null)
  }
  /** The only way into a story: a click, a key, a link or a search result. */
  const enterReading = useCallback((topicId: string) => {
    startAtTop()
    setDifferenceTarget(null)
    setFrontMode('reading')
    setOpened({ id: topicId })
    onSelectCluster(topicId)
  }, [onSelectCluster, startAtTop])
  const leaveReading = useCallback(() => {
    setOpened(null)
    setDifferenceTarget(null)
  }, [])
  const backToOverview = useCallback(() => {
    setFrontMode('overview')
    leaveReading()
    window.requestAnimationFrame(restoreOverviewScroll)
  }, [leaveReading, restoreOverviewScroll])
  const openTopicForReading = useCallback((topicId: string) => {
    setViewMode('front')
    setLifecycleFilter('all')
    setRegionFilter('all')
    setUnreadOnly(false)
    setPinnedReadId(null)
    setSelection({ category: domainFilter, id: 'all' })
    enterReading(topicId)
    const target = clusters.find((item) => item.id === topicId)
    if (target) readState?.markClusterRead(target)
  }, [clusters, domainFilter, enterReading, readState])
  const handleOpenTopicFromFrontPage = useCallback(async (topicId: string) => {
    if (!clusters.some(({ id }) => id === topicId)) {
      const status = await onEnsureTopic?.(topicId)
      if (status !== 'already' && status !== 'added') { onToast?.(t('pulse.r16.missing'), 'error'); return }
      onResetDomain()
    }
    openTopicForReading(topicId)
  }, [clusters, onEnsureTopic, onResetDomain, onToast, openTopicForReading, t])

  const openRequestedTopic = useEffectEvent(openTopicForReading)
  useEffect(() => {
    const applyPendingReading = () => {
      const topicId = consumePulseTopicReading()
      if (topicId) openRequestedTopic(topicId)
    }
    const unsubscribe = subscribePulseTopicReading(applyPendingReading)
    applyPendingReading()
    return unsubscribe
  }, [])

  const handleOpenDifference = useCallback((topicId: string, difference: ReportDifference) => {
    setDifferenceTarget({ topicId, difference })
    setFrontMode('difference')
  }, [])

  const [prevDefaultSortMode, setPrevDefaultSortMode] = useState(defaultSortMode)
  if (prevDefaultSortMode !== defaultSortMode) {
    setPrevDefaultSortMode(defaultSortMode)
    setSortMode(defaultSortMode)
  }

  useEffect(() => {
    savePulseSession({
      scope, defaultSortMode, overviewDefault, sortMode, regionFilter, lifecycleFilter, unreadOnly, pinnedReadId,
      subfilterId: selection.id, frontMode, differenceTarget, openedTopic, readingSource,
    })
  }, [scope, defaultSortMode, overviewDefault, sortMode, regionFilter, lifecycleFilter, unreadOnly, pinnedReadId,
    selection.id, frontMode, differenceTarget, openedTopic, readingSource])

  return {
    clusters,
    allClusters,
    domainFilter,
    customTopic,
    customTopicMatches,
    onEditTopic,
    getTopicActions,
    defaultLens,
    rightRailCollapsed,
    onExpandRightRail,
    webViewSuppressed,
    settings,
    credentials,
    trackings,
    unreadCountByTopic,
    savedUrls,
    syncing,
    syncProgress,
    adapterStatuses,
    revision,
    onEnsureTopic,
    topicVisibility,
    onOpenRuleSettings,
    onSelectCategory,
    onResetDomain,
    selectedClusterId,
    onSelectCluster,
    onSetTrackingStatus,
    onTogglePin,
    onSaveSnapshot,
    onToggleSaveArticle,
    onSyncAll,
    onOpenChangeLog,
    onContrast,
    onDebate,
    onOpenChannels,
    onOpenSourcesSettings,
    onSwitchNetworkMode,
    onCapture,
    onOpenTranslationSettings,
    onToast,
    onOpenBriefing,
    unreadAlertCount,
    readState,
    hasMoreClusters,
    onLoadMoreClusters,
    t,
    sortMode,
    setSortMode,
    selection,
    setSelection,
    regionFilter,
    setRegionFilter,
    unreadOnly,
    setUnreadOnly,
    viewMode,
    setViewMode,
    archiveEntity,
    setArchiveEntity,
    archiveCandidates,
    setArchiveCandidates,
    lifecycleFilter,
    setLifecycleFilter,
    pinnedReadId,
    setPinnedReadId,
    now,
    showRegions,
    readingSource,
    setReadingSource,
    frontPageBridge,
    frontMode,
    setFrontMode,
    differenceTarget,
    setDifferenceTarget,
    frontPageTick,
    setFrontPageTick,
    overviewScrollRef,
    detailScrollRef,
    openedTopic,
    readerResume,
    rememberScroll,
    restoreOverviewScroll,
    enterReading,
    leaveReading,
    backToOverview,
    handleOpenTopicFromFrontPage,
    handleOpenDifference,
  }
}
