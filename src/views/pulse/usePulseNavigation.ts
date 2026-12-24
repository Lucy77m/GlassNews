import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  consumePulseTopicReading,
  isPulseViewModeIntent,
  PULSE_VIEW_MODE_EVENT,
  PULSE_VIEW_MODE_STORAGE,
  subscribePulseTopicReading,
} from '@/lib/pulse-view-intent'
import type { SourceItem } from '@/contracts/glassnews'
import { type PulseLifecycleFilter, type PulseSortMode } from './LiveWireRail'
import { getFrontPageBridge } from '@/platform/front-page-bridge'
import type { ReportDifference } from '@/contracts/front-page'
import { useI18n } from '@/i18n/useI18n'
import { type PulseViewProps } from './pulse-types'

export function usePulseNavigation({
  clusters,
  allClusters,
  domainFilter,
  customTopic,
  customTopicMatches,
  onEditTopic,
  getTopicActions,
  onSubfilterMenuOpenChange,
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
  mutedCount = 0,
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

  const [sortMode, setSortMode] = useState<PulseSortMode>(defaultSortMode)
  const [selection, setSelection] = useState({ category: domainFilter, id: 'all' })
  const [regionFilter, setRegionFilter] = useState<'all' | 'cn' | 'en'>('all')
  const [unreadOnly, setUnreadOnly] = useState(false)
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
  const [lifecycleFilter, setLifecycleFilter] = useState<PulseLifecycleFilter>('all')
  const [pinnedReadId, setPinnedReadId] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now)
  const showRegions = settings.sources.networkMode === 'global' || clusters.some(c => c.sources.some(s => s.region === 'en'))
  const frontPageBridge = getFrontPageBridge()
  const overviewDefault = Boolean(frontPageBridge) && (settings.reading.frontPageDefault ?? 'overview') === 'overview'
  const [frontMode, setFrontMode] = useState<'overview' | 'reading' | 'difference' | 'list'>(overviewDefault ? 'overview' : 'reading')
  const [differenceTarget, setDifferenceTarget] = useState<{ topicId: string; difference: ReportDifference } | null>(null)
  const domainSyncKey = `${domainFilter}\n${settings.sources.networkMode}`
  const [prevDomainSyncKey, setPrevDomainSyncKey] = useState(domainSyncKey)
  if (prevDomainSyncKey !== domainSyncKey) {
    setPrevDomainSyncKey(domainSyncKey)
    setSelection({ category: domainFilter, id: 'all' })
    setRegionFilter('all')
    setPinnedReadId(null)
    // A comparison belongs to the previous category; the front page itself stays open.
    if (frontMode === 'difference') {
      setFrontMode('reading')
      setDifferenceTarget(null)
    }
  }
  useEffect(() => {
    if (domainFilter !== 'hot') return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [domainFilter])
  const [readingSource, setReadingSource] = useState<{ clusterId: string; source: SourceItem } | null>(null)
  const [frontPageTick, setFrontPageTick] = useState(0)
  const overviewScrollRef = useRef<HTMLDivElement | null>(null)
  const detailScrollRef = useRef<HTMLDivElement | null>(null)
  const savedOverviewScroll = useRef(0)
  const [prevSelectedClusterId, setPrevSelectedClusterId] = useState(selectedClusterId)
  if (prevSelectedClusterId !== selectedClusterId) {
    // The list also reselects after a category, filter or refresh; only an explicit opening may enter reading.
    setPrevSelectedClusterId(selectedClusterId)
    if (readingSource?.clusterId !== selectedClusterId) setReadingSource(null)
  }
  const leaveOverview = useCallback(() => {
    if (frontMode === 'overview') savedOverviewScroll.current = overviewScrollRef.current?.scrollTop ?? 0
  }, [frontMode])
  const backToOverview = useCallback(() => {
    setFrontMode('overview')
    setDifferenceTarget(null)
    window.requestAnimationFrame(() => {
      const el = overviewScrollRef.current
      if (el) el.scrollTop = savedOverviewScroll.current
    })
  }, [])
  const openTopicForReading = useCallback((topicId: string) => {
    leaveOverview()
    setViewMode('front')
    setLifecycleFilter('all')
    setRegionFilter('all')
    setUnreadOnly(false)
    setPinnedReadId(null)
    setSelection({ category: domainFilter, id: 'all' })
    onSelectCluster(topicId)
    const target = clusters.find((item) => item.id === topicId)
    if (target) readState?.markClusterRead(target)
    setDifferenceTarget(null)
    setFrontMode('reading')
  }, [clusters, domainFilter, leaveOverview, onSelectCluster, readState])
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
    leaveOverview()
    setDifferenceTarget({ topicId, difference })
    setFrontMode('difference')
  }, [leaveOverview])

  const [prevDefaultSortMode, setPrevDefaultSortMode] = useState(defaultSortMode)
  if (prevDefaultSortMode !== defaultSortMode) {
    setPrevDefaultSortMode(defaultSortMode)
    setSortMode(defaultSortMode)
  }

  return {
    clusters,
    allClusters,
    domainFilter,
    customTopic,
    customTopicMatches,
    onEditTopic,
    getTopicActions,
    onSubfilterMenuOpenChange,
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
    mutedCount,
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
    leaveOverview,
    backToOverview,
    handleOpenTopicFromFrontPage,
    handleOpenDifference,
  }
}
