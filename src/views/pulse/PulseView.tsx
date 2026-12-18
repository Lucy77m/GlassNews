import { getProgressBridge } from '@/platform/progress-bridge'
import { AI_TAG_LABELS } from '@/lib/ai-circle'
import { useCallback, useEffectEvent } from 'react'
import { displaySourceName } from '@/lib/format'
import { BilingualText } from '@/components/common/BilingualText'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Eye, Newspaper, Plus, RefreshCw } from 'lucide-react'
import { MoreActions } from '@/components/common/MoreActions'
import { resolveDistinctSummary } from '@/lib/editorial-display'
import { TemperatureSpectrumBar } from '@/components/charts/TemperatureSpectrumBar'
import { EditorialButton } from '@/components/common/EditorialButton'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import { ReaderTabDeck } from '@/components/reader/ReaderTabDeck'
import { CoverageBlindspotStrip } from '@/components/pulse/CoverageBlindspotStrip'
import { QuickSetupStrip } from '@/components/pulse/QuickSetupStrip'
import { isPulseViewModeIntent, PULSE_VIEW_MODE_EVENT, PULSE_VIEW_MODE_STORAGE } from '@/lib/pulse-view-intent'
import { openReaderTabInDeck } from '@/lib/reader-tabs'
import { GlassButton } from '@/components/liquid-glass'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { NetworkMode, Platform, SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { TopicTracking, TopicTrackingStatus } from '@/contracts/workspace'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { formatRelativeTimeZh } from '@/lib/format'
import { cn } from '@/lib/utils'
import { CATEGORY_LABELS, isCustomCategoryKey, resolveClusterAiTags, type ActiveCategoryKey, type CustomCategoryKey } from '@/lib/workspace-filters'
import { customCategoryKey } from '@/lib/category-preferences'
import { getBuiltInSubtags, orderSubfilterItems, resolveCategorySubtags } from '@/lib/category-subtags'
import { SubfilterBar } from '@/components/common/SubfilterBar'
import type { ContextAction } from '@/components/common/ContextActions'
import { updateSettings } from '@/settings/store'
import { getPlatformAdapter, type PlatformCredentialSummary } from '@/platform'
import { filterUnreadWithPinnedActive, getClusterReadKeys } from '@/lib/read-state-keys'
import { computeNextListIndex, useListKeyboardNav } from '@/lib/use-list-keyboard-nav'
import { useEditorialNavigationKeys } from '@/lib/use-editorial-navigation-keys'
import type { ReadStateController } from '@/lib/use-read-state'
import type { CustomTopicRule, DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { LiveWireRail, type PulseLifecycleFilter, type PulseSortMode } from './LiveWireRail'
import { OpticalPerspectiveLens, type LensMode } from './OpticalPerspectiveLens'
import { ProgressWorkspace } from './ProgressWorkspace'
import { inSafeMode } from '@/platform/stability'
import { RadarWorkspace } from './RadarWorkspace'
import { TopicSpreadTimeline } from './TopicSpreadTimeline'
import { FrontPageOverview } from './FrontPageOverview'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { DifferenceEvidence } from './DifferenceEvidence'
import { RumorDeskWorkspace } from './RumorDeskWorkspace'
import { EntityArchiveWorkspace } from './EntityArchiveWorkspace'
import { ExternalCommentsPanel } from '@/components/comments/ExternalCommentsPanel'
import { getFrontPageBridge } from '@/platform/front-page-bridge'
import { getProvenanceBridge } from '@/platform/provenance-bridge'
import type { ReportDifference } from '@/contracts/front-page'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { useI18n } from '@/i18n/useI18n'

type PulseViewProps = {
  revision?: number
  clusters: TopicCluster[]
  domainFilter: ActiveCategoryKey
  customTopic?: CustomTopicRule
  customTopicMatches: Map<CustomCategoryKey, TopicCluster[]>
  onEditTopic: (scope: CustomTopicRule['scope'], rule?: CustomTopicRule) => void
  getTopicActions: (id: string) => ContextAction[]
  onSubfilterMenuOpenChange: (open: boolean) => void
  defaultLens?: LensMode
  defaultSortMode?: PulseSortMode
  rightRailCollapsed?: boolean
  webViewSuppressed?: boolean
  settings: SettingsV1
  credentials?: Record<string, PlatformCredentialSummary>
  trackings: Record<string, TopicTracking>
  unreadCountByTopic: Record<string, number>
  savedUrls: Set<string>
  syncing?: boolean
  mutedCount?: number
  onResetDomain: () => void
  selectedClusterId: string
  onSelectCluster: (id: string) => void
  onSetTrackingStatus: (
    clusterId: string,
    status: TopicTrackingStatus,
    options?: { pauseDays?: number },
  ) => void
  onTogglePin: (clusterId: string) => void
  onSaveSnapshot: (clusterId: string) => void
  onToggleSaveArticle: (source: SourceItem, clusterId?: string) => void
  onSyncAll: () => void
  onOpenChangeLog: (clusterId: string) => void
  onContrast: (clusterId: string) => void
  onDebate: (clusterId: string) => void
  onOpenChannels: (platform: Platform, sourceUrl?: string, sourceLabel?: string) => void
  onOpenSourcesSettings: () => void
  onSwitchNetworkMode?: (mode: NetworkMode) => void
  onCapture: () => void
  onOpenTranslationSettings?: () => void
  onToast?: (message: string) => void
  onEnsureTopic?: (topicId: string) => Promise<string>
  onOpenBriefing?: () => void
  unreadAlertCount?: number
  readState?: ReadStateController
  hasMoreClusters?: boolean
  onLoadMoreClusters?: () => Promise<boolean>
}

export function PulseView({
  clusters,
  domainFilter,
  customTopic,
  customTopicMatches,
  onEditTopic,
  getTopicActions,
  onSubfilterMenuOpenChange,
  defaultLens = 'dual',
  defaultSortMode = 'heat',
  rightRailCollapsed = false,
  webViewSuppressed = false,
  settings,
  credentials,
  trackings,
  unreadCountByTopic,
  savedUrls,
  syncing = false,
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
  const domainSyncKey = `${domainFilter}\n${settings.sources.networkMode}`
  const [prevDomainSyncKey, setPrevDomainSyncKey] = useState(domainSyncKey)
  if (prevDomainSyncKey !== domainSyncKey) {
    setPrevDomainSyncKey(domainSyncKey)
    setSelection({ category: domainFilter, id: 'all' })
    setRegionFilter('all')
    setPinnedReadId(null)
  }
  useEffect(() => {
    if (domainFilter !== 'hot') return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [domainFilter])
  const [readingSource, setReadingSource] = useState<{ clusterId: string; source: SourceItem } | null>(null)
  const frontPageBridge = getFrontPageBridge()
  const overviewDefault = Boolean(frontPageBridge) && (settings.reading.frontPageDefault ?? 'overview') === 'overview'
  const [frontMode, setFrontMode] = useState<'overview' | 'reading' | 'difference'>(overviewDefault ? 'overview' : 'reading')
  const [differenceTarget, setDifferenceTarget] = useState<{ topicId: string; difference: ReportDifference } | null>(null)
  const [frontPageTick, setFrontPageTick] = useState(0)
  const overviewScrollRef = useRef<HTMLDivElement | null>(null)
  const detailScrollRef = useRef<HTMLDivElement | null>(null)
  const savedOverviewScroll = useRef(0)
  const [prevSelectedClusterId, setPrevSelectedClusterId] = useState(selectedClusterId)
  if (prevSelectedClusterId !== selectedClusterId) {
    const previous = prevSelectedClusterId
    setPrevSelectedClusterId(selectedClusterId)
    if (previous && selectedClusterId) {
      setFrontMode('reading')
      setDifferenceTarget(null)
    }
    setReadingSource(null)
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
  const handleOpenTopicFromFrontPage = useCallback(async (topicId: string) => {
    leaveOverview()
    if (!clusters.some(({ id }) => id === topicId)) {
      const status = await onEnsureTopic?.(topicId)
      if (status !== 'already' && status !== 'added') { onToast?.(t('pulse.r16.missing')); return }
      onResetDomain()
    }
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
  }, [clusters, domainFilter, leaveOverview, onEnsureTopic, onResetDomain, onSelectCluster, onToast, readState, t])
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

  const baseCategoryClusters = useMemo(() => {
    return [...clusters].sort((a, b) => {
      const pinnedOrder = Number(Boolean(trackings[b.id]?.pinned)) - Number(Boolean(trackings[a.id]?.pinned))
      if (pinnedOrder) return pinnedOrder
      const ruleOrder = Number(Boolean(b.ruleBoosted)) - Number(Boolean(a.ruleBoosted))
      if (ruleOrder) return ruleOrder
      if (sortMode === 'latest') return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
      if (Boolean(a.boosted) !== Boolean(b.boosted)) {
        return a.boosted ? -1 : 1
      }
      return sortMode === 'gap'
        ? b.temperatureGapScore - a.temperatureGapScore
        : b.heatIndex - a.heatIndex
    })
  }, [clusters, sortMode, trackings])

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
      if (lifecycleFilter === 'surging') return badges.includes('surging') || (cluster.maxRankDelta ?? 0) >= 5
      const platformCount = cluster.platformCount ?? new Set(cluster.sources.map((source) => source.platform)).size
      return platformCount >= 2
    })
  }, [railClusters, lifecycleFilter])

  const isClusterRead = useCallback(
    (cluster: TopicCluster) => (readState ? readState.isClusterRead(cluster) : false),
    [readState],
  )
  const unreadClusterCount = useMemo(
    () => statusFilteredClusters.reduce((count, cluster) => count + (isClusterRead(cluster) ? 0 : 1), 0),
    [statusFilteredClusters, isClusterRead],
  )
  const visibleRailClusters = useMemo(
    () =>
      filterUnreadWithPinnedActive(
        statusFilteredClusters,
        unreadOnly,
        isClusterRead,
        (cluster) => cluster.id,
        pinnedReadId,
      ),
    [statusFilteredClusters, unreadOnly, isClusterRead, pinnedReadId],
  )

  const handleExplicitSelectCluster = useCallback(
    (id: string) => {
      leaveOverview()
      setFrontMode('reading')
      setDifferenceTarget(null)
      onSelectCluster(id)
      const target = railClusters.find((item) => item.id === id)
      if (target) {
        readState?.markClusterRead(target)
        if (unreadOnly) setPinnedReadId(target.id)
      }
    },
    [leaveOverview, onSelectCluster, railClusters, readState, unreadOnly],
  )

  const openClusterInNewTab = useCallback(
    (id: string) => {
      const targetCluster = railClusters.find((item) => item.id === id)
      const targetSource = targetCluster?.sources[0]
      if (!targetCluster || !targetSource) return
      openReaderTabInDeck(targetSource)
      leaveOverview()
      setFrontMode('reading')
      setDifferenceTarget(null)
      onSelectCluster(id)
      setReadingSource({ clusterId: id, source: targetSource })
      readState?.markClusterRead(targetCluster)
      if (unreadOnly) setPinnedReadId(id)
    },
    [leaveOverview, onSelectCluster, railClusters, readState, unreadOnly],
  )

  const handleToggleUnreadOnly = useCallback(() => {
    const next = !unreadOnly
    const current = railClusters.find((item) => item.id === selectedClusterId) ?? railClusters[0]
    setPinnedReadId(next && current && isClusterRead(current) ? current.id : null)
    setUnreadOnly(next)
  }, [isClusterRead, railClusters, selectedClusterId, unreadOnly])

  const handleMarkAllRead = useCallback(() => {
    if (!readState) return
    const keys = statusFilteredClusters.flatMap((cluster) => getClusterReadKeys(cluster))
    readState.markManyRead(keys)
    setPinnedReadId(null)
    onToast?.(t('pulse.markedCurrentListAsRead'))
  }, [onToast, statusFilteredClusters, readState, t])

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
    [pinnedReadId, readState, selectedClusterId, unreadOnly],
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
    enabled: !webViewSuppressed && viewMode === 'front',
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

  useListKeyboardNav({
    enabled: !webViewSuppressed,
    items: visibleRailClusters,
    selectedIndex: selectedRailIndex,
    onSelectItem: (cluster) => handleExplicitSelectCluster(cluster.id),
    onOpenExternal: (cluster) => {
      const target = (readingSource?.clusterId === cluster.id ? readingSource.source : null) ?? cluster.sources[0]
      if (!target?.url) return
      readState?.markClusterRead(cluster)
      if (unreadOnly) setPinnedReadId(cluster.id)
      void getPlatformAdapter().external.openUrl(target.url)
    },
    onToggleSave: (cluster) => {
      const target = (readingSource?.clusterId === cluster.id ? readingSource.source : null) ?? cluster.sources[0]
      if (target) onToggleSaveArticle(target, cluster.id)
    },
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
            setArchiveEntity(current?.headline ?? '')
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
    [clusters, domainFilter, onEnsureTopic, onResetDomain, onSelectCluster, readState, onToast, t],
  )

  if (inSafeMode && (viewMode === 'radar'||viewMode === 'entity-archive')) {
    return <EditorialButton onClick={()=>setViewMode('front')}>{t('r24.safe')} · {t('r24.home')}</EditorialButton>
  }
  if (viewMode === 'rumors') {
    return <section className="gn-sheet flex h-full min-h-0 flex-col">
      {viewToggle}
      <RumorDeskWorkspace revision={revision} onSelectTopic={handleSelectFromRadar} onToast={onToast} />
    </section>
  }

  if (viewMode === 'entity-archive') {
    return <section className="gn-sheet flex h-full min-h-0 flex-col">
      {viewToggle}
      <EntityArchiveWorkspace
        initialEntity={archiveEntity}
        revision={revision}
        rightRailCollapsed={rightRailCollapsed}
        onSelectTopic={handleSelectFromRadar}
        onToast={onToast}
      />
    </section>
  }

  if (viewMode === 'catch-up') {
    return <section className="gn-sheet flex h-full min-h-0 flex-col">
      {viewToggle}
      <ProgressWorkspace settings={settings} mode="catch-up" category={category ?? 'all'} revision={revision}
        savedUrls={savedUrls} onSave={onToggleSaveArticle} webViewSuppressed={webViewSuppressed} />
    </section>
  }

  if (viewMode === 'radar') {
    return (
      <section aria-label={t('pulse.24HourHotList')} className="gn-sheet flex h-full flex-col overflow-hidden">
        {viewToggle}
        <RadarWorkspace settings={settings} category={category ?? 'all'} revision={revision}
          savedUrls={savedUrls} onSave={onToggleSaveArticle} onSelectTopic={handleSelectFromRadar}
          webViewSuppressed={webViewSuppressed} />
      </section>
    )
  }
  const subfilters = customTopic ? (
    <div className="gn-caption flex shrink-0 items-center gap-2 border-b border-[var(--rule)] px-4 py-1.5"
      aria-label={t('pulse.topicRules')}>
      <strong className="max-w-[35%] shrink-0 truncate">{customTopic.label}</strong>
      <span className="min-w-0 flex-1 truncate text-[var(--ink-muted)]"
        title={customTopic.keywords.join('、')}>
        {CATEGORY_LABELS[customTopic.scope]} · {customTopic.keywords.join('、')}
        {customTopic.excludeKeywords?.length ? t('pulse.exclude') + customTopic.excludeKeywords.join('、') : ''}
      </span>
      <EditorialButton variant="ghost" size="sm" onClick={() => onEditTopic(customTopic.scope, customTopic)}>{t('pulse.editRules')}</EditorialButton>
    </div>
  ) : category && (category !== 'all' || subfiltersModel.topics.length > 0) ? (
    <SubfilterBar category={category} items={subfiltersModel.items} hidden={subfiltersModel.hidden}
      topics={subfiltersModel.topics} active={subfilter} total={regionClusters.length}
      onSelect={selectSubfilter} onCreate={() => onEditTopic(category)} onHide={(id) => setHidden(id, true)}
      onRestore={(id) => setHidden(id, false)} getTopicActions={getTopicActions}
      onMenuOpenChange={onSubfilterMenuOpenChange} />
  ) : null

  if (!visibleCluster) {
    const isFilteredEmpty = domainFilter !== 'all' || clusters.length > 0
    return (
      <SplitWorkspace
        collapsed={rightRailCollapsed}
        main={
          <section
            aria-label={t('pulse.realTimeHotspotMainColumn')}
            className="gn-sheet flex h-full flex-col overflow-hidden"
          >
            {viewToggle}
            {subfilters}
            <QuickSetupStrip settings={settings} onSwitchNetworkMode={onSwitchNetworkMode} />
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-8">
            {syncing && clusters.length === 0 ? (
              <div className="mx-auto w-full max-w-[680px] space-y-5" aria-busy="true">
                <div className="gn-caption inline-flex items-center gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-1.5 text-[var(--ink-muted)]">
                  <RefreshCw size={13} className="animate-spin text-[var(--accent)]" aria-hidden />
                  <span>
                    {settings.sources.networkMode === 'global'
                      ? t('pulse.synchronizingGlobalAllSourceAnd')
                      : t('pulse.directlyConnectingToObtainDomestic')}
                  </span>
                </div>
                <div className="h-9 w-4/5 animate-pulse rounded bg-[var(--surface-subtle)]" />
                <div className="h-4 w-full animate-pulse rounded bg-[var(--surface-subtle)]" />
                <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--surface-subtle)]" />
                <div className="grid grid-cols-2 gap-4 pt-4">
                  <div className="h-24 animate-pulse rounded-[var(--r-md)] bg-[var(--surface-tint)]" />
                  <div className="h-24 animate-pulse rounded-[var(--r-md)] bg-[var(--surface-tint)]" />
                </div>
              </div>
            ) : isFilteredEmpty ? (
              <div className="max-w-md text-center">
                <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('pulse.thereAreCurrentlyNoHot2')}</h1>
                <p className="gn-body mt-2 text-[var(--ink-muted)]">{t('pulse.youCanSwitchFilterConditions')}</p>
                <div className="mt-5 flex items-center justify-center gap-3">
                  <EditorialButton variant="secondary" size="md" onClick={() => {
                    if (unreadOnly) { setUnreadOnly(false); setPinnedReadId(null) }
                    else if (subfilter !== 'all') selectSubfilter('all')
                    else if (regionFilter !== 'all') setRegionFilter('all')
                    else onResetDomain()
                  }}>{unreadOnly ? t('pulse.viewAllHotSpots') : subfilter !== 'all' || regionFilter !== 'all' ? t('pulse.clearFilters') : t('pulse.returnToAllContent')}</EditorialButton>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    pull={false}
                    icon={<Plus size={14} />}
                    iconPosition="start"
                    onClick={onCapture}
                    className="bg-[var(--accent)] text-[var(--surface)]"
                  >{t('modals.importMaterial')}</GlassButton>
                </div>
              </div>
            ) : (
              <div className="max-w-md text-center">
                <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('pulse.currentlyOfflineAndNoLocal')}</h1>
                <p className="gn-body mt-2 text-[var(--ink-muted)]">{t('pulse.pleaseCheckTheNetworkConnection')}</p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <GlassButton
                    size="sm"
                    material="tinted"
                    pull={false}
                    icon={<RefreshCw size={14} />}
                    iconPosition="start"
                    onClick={onSyncAll}
                    className="bg-[var(--accent)] text-[var(--surface)]"
                  >{t('pulse.reacquireHotspot')}</GlassButton>
                  <EditorialButton variant="secondary" size="md" onClick={onCapture}>{t('modals.importMaterial')}</EditorialButton>
                </div>
              </div>
            )}
            </div>
          </section>
        }
        rail={
          <LiveWireRail collapsed={rightRailCollapsed} translationVisible={!webViewSuppressed} settings={settings} regionFilter={regionFilter} onRegionChange={(value) => { setRegionFilter(value); setPinnedReadId(null) }} showRegions={showRegions}
            clusters={[]}
            lifecycleFilter={lifecycleFilter}
            onLifecycleFilterChange={setLifecycleFilter}
            selectedClusterId=""
            sortMode={sortMode}
            onSortChange={setSortMode}
            trackings={trackings}
            unreadCountByTopic={unreadCountByTopic}
            onToggleWatch={toggleRailWatch}
            syncing={syncing}
            mutedCount={mutedCount}
            onOpenSourcesSettings={onOpenSourcesSettings}
            onSelectCluster={handleExplicitSelectCluster}
            onOpenClusterInNewTab={openClusterInNewTab}
            unreadOnly={unreadOnly}
            onToggleUnreadOnly={readState ? handleToggleUnreadOnly : undefined}
            unreadClusterCount={unreadClusterCount}
            onMarkAllRead={readState ? handleMarkAllRead : undefined}
            isClusterRead={readState ? isClusterRead : undefined}
            onToggleClusterRead={readState ? handleToggleClusterRead : undefined}
            hasMoreClusters={hasMoreClusters}
            onLoadMoreClusters={onLoadMoreClusters}
          />
        }
      />
    )
  }

  const leadCluster = visibleCluster
  const leadTracking = trackings[leadCluster.id]
  const leadStatus = leadTracking?.status ?? 'untracked'
  const leadPinned = Boolean(leadTracking?.pinned)
  const leadUnread = unreadCountByTopic[leadCluster.id] ?? 0
  const hasBilingual = leadCluster.cnStances.length > 0 && leadCluster.enStances.length > 0
  const leadPlatforms = Array.from(new Map(leadCluster.sources.map((source) => [displaySourceName(source), source])).values())
  const article = leadCluster.sources.length === 1 ? leadCluster.sources[0]
    : readingSource?.clusterId === leadCluster.id ? readingSource.source : null
  const distinctSummary = resolveDistinctSummary(leadCluster.headline, leadCluster.neutralSummary)
  const ranks = leadCluster.sources.flatMap(({ sourceRank }) => sourceRank && sourceRank > 0 ? [sourceRank] : [])
  const bestRank = ranks.length ? Math.min(...ranks) : null
  const toggleWatch = () => onSetTrackingStatus(
    leadCluster.id, leadStatus === 'watching' ? 'untracked' : 'watching',
  )
  const trackingActions = (
    <>
      <button type="button" onClick={() => onTogglePin(leadCluster.id)}>{leadPinned ? t('pulse.unemphasis') : t('pulse.setAsFocus')}</button>
      <button type="button" onClick={() => onSaveSnapshot(leadCluster.id)}>{t('pulse.saveSnapshot')}</button>
      {leadStatus === 'paused' || leadStatus === 'closed' || leadStatus === 'resolved' ? (
        <button type="button" onClick={() => onSetTrackingStatus(leadCluster.id, 'watching')}>{t('pulse.restoreAttention')}</button>
      ) : [1, 3, 7].map((days) => (
        <button key={days} type="button" onClick={() => onSetTrackingStatus(leadCluster.id, 'paused', { pauseDays: days })}>{t('pulse.pause')}{' '}{days}{' '}{t('aiDesk.sky')}</button>
      ))}
      {leadStatus !== 'resolved' && <button type="button" onClick={() => onSetTrackingStatus(leadCluster.id, 'resolved')}>{t('pulse.flagProcessed')}</button>}
      {leadStatus !== 'closed' && <button type="button" onClick={() => onSetTrackingStatus(leadCluster.id, 'closed')}>{t('pulse.turnOffHotspot')}</button>}
      <button type="button" onClick={() => onOpenChangeLog(leadCluster.id)}>{t('pulse.viewChangeHistory')}</button>
    </>
  )

  return (
    <SplitWorkspace
      collapsed={rightRailCollapsed}
      peekItems={railClusters.slice(0, 8).map((cluster) => ({
        id: cluster.id,
        title: cluster.headline,
        ...(cluster.category ? { subtitle: cluster.category } : {}),
      }))}
      onPeekOpen={(item) => handleExplicitSelectCluster(item.id)}
      onPeekOpenInNewTab={(item) => openClusterInNewTab(item.id)}
      main={
        <section aria-label={t('pulse.realTimeHotspotMainColumn')} className="gn-sheet flex h-full flex-col overflow-hidden">
          {viewToggle}
          {subfilters}
          <QuickSetupStrip settings={settings} onSwitchNetworkMode={onSwitchNetworkMode} />
          <div className="px-4 pt-2">
            <CoverageBlindspotStrip topicId={leadCluster.id} compact />
          </div>
          {frontPageBridge ? (
            <div className={frontMode === 'overview' ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'hidden'}>
              <FrontPageOverview
                settings={settings}
                category={category ?? undefined}
                revision={revision}
                refreshToken={frontPageTick}
                scrollRef={overviewScrollRef}
                onOpenTopic={(topicId) => void handleOpenTopicFromFrontPage(topicId)}
                onOpenDifference={handleOpenDifference}
                coverageTopicId={leadCluster.id}
                onToast={onToast}
              />
            </div>
          ) : null}
          {frontPageBridge ? frontMode !== 'overview' && (
            <div className="flex shrink-0 items-center border-b border-[var(--rule)] px-4 py-1.5">
              <EditorialButton size="sm" variant="ghost" onClick={backToOverview}>{t('pulse.r17.backToOverview')}</EditorialButton>
            </div>
          ) : null}
          {frontMode === 'overview' && frontPageBridge ? null : frontMode === 'difference' && differenceTarget ? (
            <DifferenceEvidence
              key={differenceTarget.difference.id}
              settings={settings}
              topicId={differenceTarget.topicId}
              differenceId={differenceTarget.difference.id}
              fallback={differenceTarget.difference}
              savedUrls={savedUrls}
              onToggleSave={onToggleSaveArticle}
              webViewSuppressed={webViewSuppressed}
              onChanged={() => setFrontPageTick((value) => value + 1)}
            />
          ) : article ? (
            <ReaderTabDeck
              source={article}
              startInPureMode={leadCluster.sources.length === 1}
              settings={settings}
              webViewSuppressed={webViewSuppressed}
              onBack={leadCluster.sources.length > 1 ? () => setReadingSource(null) : undefined}
              backLabel={t('pulse.returnToHotTopics')}
              isSaved={savedUrls.has(article.url)}
              savedUrls={savedUrls}
              onToggleSave={(source) => onToggleSaveArticle(source, leadCluster.id)}
              onOpenAiDesk={() => onDebate(leadCluster.id)}
              onOpenTranslationSettings={onOpenTranslationSettings}
              onToast={onToast}
              extraActions={leadCluster.sources.length === 1 ? (
                <>
                  <button type="button" onClick={toggleWatch}>{leadStatus === 'watching' ? t('pulse.unfollow') : t('pulse.payAttentionToHotSpots')}</button>
                  {trackingActions}
                  <button type="button" onClick={() => onOpenChannels(article.platform, article.url, article.sourceLabel)}>{t('pulse.goToChannelBrowsing')}</button>
                </>
              ) : undefined}
            />
          ) : (
            <div className="relative flex min-h-0 flex-1 flex-col">
              <div ref={detailScrollRef} className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-6 py-5 lg:px-10">
                <div key={leadCluster.id} className="animate-content-fade mx-auto max-w-[760px]">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--rule)] pb-2">
                  <div className="gn-meta truncate text-[var(--ink-muted)] tabular-nums">
                    {getClusterCategoryTheme(leadCluster).label} · {leadCluster.sources.length}{' '}{t('pulse.articleSource')}{' '}{formatRelativeTimeZh(leadCluster.updatedAt)}{t('github.renew')}{resolveClusterAiTags(leadCluster).slice(0, 2).map((tag) => ' · ' + AI_TAG_LABELS[tag])}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {onOpenBriefing && (
                      <EditorialButton
                        variant="ghost"
                        size="sm"
                        icon={<Newspaper size={13} />}
                        onClick={onOpenBriefing}
                      >{t('modals.todaySQuickFacts2')}{unreadAlertCount > 0 ? ` (${unreadAlertCount})` : ''}
                      </EditorialButton>
                    )}
                    <AddToDossierButton
                      itemKind="topic"
                      entityId={leadCluster.id}
                      title={leadCluster.headline}
                      excerpt={leadCluster.neutralSummary}
                      compact
                    />
                    <EditorialButton variant="ghost" size="sm" icon={<Eye size={13} />}
                      aria-pressed={leadStatus === 'watching'} onClick={toggleWatch}>
                      {leadStatus === 'watching' ? t('pulse.following') : t('pulse.focusOn2')}
                    </EditorialButton>
                    <MoreActions label={t('pulse.moreHotSpots')}>{trackingActions}</MoreActions>
                  </div>
                </div>
                <h1 className="font-editorial gn-headline mt-5 font-semibold tracking-[-0.025em] text-[var(--ink)]">
                  <BilingualText inline text={leadCluster.headline} unitId={leadCluster.id + ':headline'} fieldKind="title" settings={settings} />
                </h1>
                {distinctSummary && <p className="gn-lead mt-3 text-[var(--ink-muted)]">
                  <BilingualText inline text={distinctSummary} unitId={leadCluster.id + ':neutralSummary'} fieldKind="excerpt" settings={settings} />
                </p>}
                {(leadStatus === 'watching' || leadPinned) && leadUnread > 0 && (
                  <button type="button" onClick={() => onOpenChangeLog(leadCluster.id)}
                    className="gn-meta mt-3 text-left text-[var(--accent)] hover:underline">{t('pulse.newFromLastSnapshot')}{' '}{leadUnread}{' '}{t('pulse.articleUpdatesView')}</button>
                )}
                <div className="mt-4 border-y border-[var(--rule)] py-2">
                  {hasBilingual ? (
                    <TemperatureSpectrumBar cluster={leadCluster} variant="compact" onOpenContrast={() => onContrast(leadCluster.id)} />
                  ) : (
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="gn-meta shrink-0 text-[var(--ink-muted)] tabular-nums">{t('modals.heat')}{' '}{leadCluster.heatIndex}{bestRank !== null && t('pulse.highest') + bestRank}
                      </span>
                      <div className="gn-no-scrollbar flex min-w-0 gap-1 overflow-x-auto">
                        {leadPlatforms.map((source) => (
                          <button key={displaySourceName(source)} type="button" title={t('pulse.viewChannel')}
                            onClick={() => onOpenChannels(source.platform, source.url, source.sourceLabel)}
                            className="shrink-0 cursor-pointer hover:opacity-75">
                            <PlatformBadge platform={source.platform} label={displaySourceName(source)} size="sm" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <TopicSpreadTimeline topicId={leadCluster.id} revision={revision} />
                <OpticalPerspectiveLens
                  cluster={leadCluster}
                  defaultLens={defaultLens}
                  settings={settings}
                  credentials={credentials}
                  savedUrls={savedUrls}
                  onReadSource={(source) => {
                    readState?.markClusterRead(leadCluster)
                    readState?.markSourceRead(source)
                    if (unreadOnly) setPinnedReadId(leadCluster.id)
                    setReadingSource({ clusterId: leadCluster.id, source })
                  }}
                  onToggleSaveSource={(source) => onToggleSaveArticle(source, leadCluster.id)}
                  onOpenTranslationSettings={onOpenTranslationSettings}
                  onToast={onToast}
                  onDebate={() => onDebate(leadCluster.id)}
                />
                <ExternalCommentsPanel scope="topic" topicId={leadCluster.id} headline={leadCluster.headline} onToast={onToast} />
              </div>
            </div>
            <ScrollToTopButton scrollRef={detailScrollRef} resetKey={leadCluster.id} />
            </div>
          )}
        </section>
      }
      rail={
        <LiveWireRail collapsed={rightRailCollapsed} translationVisible={!webViewSuppressed} settings={settings} regionFilter={regionFilter} onRegionChange={(value) => { setRegionFilter(value); setPinnedReadId(null) }} showRegions={showRegions}
          clusters={visibleRailClusters}
          lifecycleFilter={lifecycleFilter}
          onLifecycleFilterChange={setLifecycleFilter}
          selectedClusterId={leadCluster.id}
          sortMode={sortMode}
          onSortChange={setSortMode}
          trackings={trackings}
          unreadCountByTopic={unreadCountByTopic}
          onToggleWatch={toggleRailWatch}
          syncing={syncing}
          mutedCount={mutedCount}
          onOpenSourcesSettings={onOpenSourcesSettings}
          onSelectCluster={handleExplicitSelectCluster}
          onOpenClusterInNewTab={openClusterInNewTab}
          unreadOnly={unreadOnly}
          onToggleUnreadOnly={readState ? handleToggleUnreadOnly : undefined}
          unreadClusterCount={unreadClusterCount}
          onMarkAllRead={readState ? handleMarkAllRead : undefined}
          isClusterRead={readState ? isClusterRead : undefined}
          onToggleClusterRead={readState ? handleToggleClusterRead : undefined}
          hasMoreClusters={hasMoreClusters}
          onLoadMoreClusters={onLoadMoreClusters}
        />
      }
    />
  )
}
