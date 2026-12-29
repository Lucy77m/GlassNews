import { EditorialButton } from '@/components/common/EditorialButton'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { VirtualList } from '@/components/common/VirtualList'
import { EMPTY_VISIBLE_RANGE, RAIL_ROW_HEIGHT } from '@/components/common/virtual-list-model'
import { useVisibleTitleTranslation } from '@/lib/use-visible-title-translation'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { RailColumn } from '@/components/common/RailColumn'
import type { TopicCluster } from '@/contracts/glassnews'
import type { TopicTracking } from '@/contracts/workspace'
import { hideTopicWithUndo } from '@/lib/hide-topic'
import { updateSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import { filterPulseWireTopics } from './pulse-wire-visibility'
import { railScroll } from './pulse-session'
import { LiveWireEmptyNotice, LiveWireMarkAllRead, LiveWireUnreadChip } from './LiveWireControls'
import { LiveWireFilterPanel } from './LiveWireFilterPanel'
import { LiveWireHeader } from './LiveWireHeader'
import { LiveWireRow } from './LiveWireRow'
import { TopicVisibilityDialogs, type RuleSettingsTarget, type VisibilityRequest } from './TopicVisibilityDialog'
import { blockedCount, type TopicVisibility } from '@/lib/topic-visibility'
import { hasBilingualTopic, hasSurgingEvidence } from '@/core/state-honesty-pure'

export type PulseSortMode = 'heat' | 'latest' | 'gap'
export type PulseLifecycleFilter = 'all' | 'new' | 'surging' | 'cross'

const getTitle = (item: TopicCluster) => item.headline
const getKey = (item: TopicCluster) => item.id

const togglePreferEditorial = () => updateSettings((prev) => ({
  ...prev, reading: { ...prev.reading, preferEditorialOverHotboard: !prev.reading.preferEditorialOverHotboard },
}))

export const LiveWireRail = memo(function LiveWireRail({
  settings, regionFilter, onRegionChange, showRegions, clusters, selectedClusterId, keyboardCursorId,
  sortMode, onSortChange, trackings, unreadCountByTopic, onToggleWatch, syncing,
  topicVisibility, onOpenRuleSettings, onSelectCluster, onOpenClusterInNewTab, collapsed = false, translationVisible = true,
  unreadOnly = false, onToggleUnreadOnly, unreadClusterCount = 0, onMarkAllRead,
  isClusterRead, onToggleClusterRead, hasMoreClusters = false, onLoadMoreClusters,
  lifecycleFilter = 'all', onLifecycleFilterChange, canSortByGap,
}: {
  settings: SettingsV1
  collapsed?: boolean
  translationVisible?: boolean
  regionFilter: 'all' | 'cn' | 'en'
  onRegionChange: (region: 'all' | 'cn' | 'en') => void
  showRegions: boolean
  clusters: TopicCluster[]
  selectedClusterId: string
  keyboardCursorId?: string
  sortMode: PulseSortMode
  onSortChange: (mode: PulseSortMode) => void
  trackings: Record<string, TopicTracking>
  unreadCountByTopic: Record<string, number>
  onToggleWatch: (clusterId: string) => void
  syncing?: boolean
  topicVisibility?: TopicVisibility
  onOpenRuleSettings?: (target: RuleSettingsTarget) => void
  onSelectCluster: (id: string) => void
  onOpenClusterInNewTab?: (id: string) => void
  unreadOnly?: boolean
  onToggleUnreadOnly?: () => void
  unreadClusterCount?: number
  onMarkAllRead?: (list: TopicCluster[]) => void
  isClusterRead?: (cluster: TopicCluster) => boolean
  onToggleClusterRead?: (cluster: TopicCluster) => void
  hasMoreClusters?: boolean
  onLoadMoreClusters?: () => Promise<boolean>
  lifecycleFilter?: PulseLifecycleFilter
  onLifecycleFilterChange?: (filter: PulseLifecycleFilter) => void
  canSortByGap?: boolean
}) {
  const { t, locale } = useI18n()

  const scrollRef = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState(EMPTY_VISIBLE_RANGE)
  const [loadingMore, setLoadingMore] = useState(false)
  const [explain, setExplain] = useState<VisibilityRequest | null>(null)
  const explainTopic = useCallback((topicId: string) => setExplain({ topicId }), [])
  const mutedCount = blockedCount(topicVisibility)
  const { mutedKeywords, boostKeywords } = settings.sources
  const rowHeight = Math.ceil(RAIL_ROW_HEIGHT * Math.max(1, settings.appearance.fontScale))
  const hideUnverified = settings.reading.hideUnverifiedRumorsInWire === true
  const visibleClusters = filterPulseWireTopics(clusters, settings.reading.hiddenTopicIds, hideUnverified, settings.reading.restoredTopicIds)
  useVisibleTitleTranslation(visibleClusters, range, settings, getTitle, !collapsed && translationVisible)
  const showNew = visibleClusters.some(cluster => !cluster.lifecycleBadges?.includes('new'))
  const gapAvailable = canSortByGap !== false && visibleClusters.some((cluster) => hasBilingualTopic(cluster))
  const surgingAvailable = visibleClusters.some((cluster) => hasSurgingEvidence(cluster))
  const toggleHideUnverified = () => {
    updateSettings((prev) => ({
      ...prev,
      reading: {
        ...prev.reading,
        hideUnverifiedRumorsInWire: !prev.reading.hideUnverifiedRumorsInWire,
      },
    }))
  }
  const hideTopic = useCallback((topicId: string) => {
    hideTopicWithUndo(topicId)
    // The row is gone; keep the keyboard in the list instead of dropping it at the page start.
    scrollRef.current?.querySelector<HTMLElement>('[data-pulse-key-rail]')?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return
    // Runs after the list has moved its selection into view, so the kept position wins.
    scroll.scrollTop = railScroll.current
    const remember = () => { railScroll.current = scroll.scrollTop }
    scroll.addEventListener('scroll', remember, { passive: true })
    return () => scroll.removeEventListener('scroll', remember)
  }, [])
  const loadMoreFooter = hasMoreClusters && onLoadMoreClusters ? (
    <EditorialButton
      type="button"
      disabled={loadingMore}
      onClick={() => {
        if (loadingMore) return
        setLoadingMore(true)
        void onLoadMoreClusters().finally(() => setLoadingMore(false))
      }}
      variant="plain" className="gn-meta w-full rounded-[var(--r-sm)] border border-[var(--rule)] px-3 py-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:cursor-wait disabled:opacity-50"
    >
      {loadingMore ? t('pulse.loadingMoreTopics') : t('pulse.loadMoreTopics')}
    </EditorialButton>
  ) : undefined
  const renderLiveWireRow = useCallback((cluster: TopicCluster, index: number) => (
    <LiveWireRow showNew={showNew} cluster={cluster} index={index} settings={settings}
      active={cluster.id === selectedClusterId} keyboardCursor={cluster.id === keyboardCursorId} tracking={trackings[cluster.id]}
      unread={unreadCountByTopic[cluster.id] ?? 0} onToggleWatch={onToggleWatch}
      onSelectCluster={onSelectCluster}
      onOpenInNewTab={onOpenClusterInNewTab}
      onHideTopic={hideTopic}
      onExplainTopic={topicVisibility && explainTopic}
      read={isClusterRead ? isClusterRead(cluster) : false}
      onToggleRead={onToggleClusterRead} />
  ), [showNew, settings, selectedClusterId, keyboardCursorId, trackings, unreadCountByTopic, onToggleWatch, onSelectCluster, onOpenClusterInNewTab, hideTopic, topicVisibility, explainTopic, isClusterRead, onToggleClusterRead])

  return (
    <RailColumn scrollRef={scrollRef} ariaLabel={t('pulse.realTimeHotspotList')} footer={loadMoreFooter}
      bodyStyle={{ paddingBottom: 'calc(2rem + var(--gn-audio-dock-offset, 0px))' }}
      footerStyle={{ paddingBottom: 'var(--gn-audio-dock-offset, 0px)' }}
      header={<LiveWireHeader calmMode={settings.reading.calmMode} clusters={clusters} selectedClusterId={selectedClusterId} gapAvailable={gapAvailable}
        sortMode={sortMode} onSortChange={onSortChange}>
        {onToggleUnreadOnly && <LiveWireUnreadChip unreadOnly={unreadOnly} unreadCount={unreadClusterCount} onToggle={onToggleUnreadOnly} />}
        <LiveWireFilterPanel filters={{
          region: showRegions ? { value: regionFilter, onChange: onRegionChange } : undefined,
          status: onLifecycleFilterChange ? { value: lifecycleFilter, onChange: onLifecycleFilterChange, surgingAvailable } : undefined,
          gapAvailable, hideUnverified, onToggleHideUnverified: toggleHideUnverified, mutedKeywords, boostKeywords, mutedCount,
          preferEditorial: settings.reading.preferEditorialOverHotboard === true, onTogglePreferEditorial: togglePreferEditorial,
          onOpenBlocked: () => setExplain('blocked'),
        }} />
        {onMarkAllRead && <LiveWireMarkAllRead visibleClusters={visibleClusters} isClusterRead={isClusterRead} onMarkAllRead={onMarkAllRead} />}
      </LiveWireHeader>}
    >
      {clusters.length === 0 && <LiveWireEmptyNotice syncing={syncing} unreadOnly={unreadOnly} />}
      <div data-pulse-key-rail="" tabIndex={-1}>
        <VirtualList measurementSession={railScroll} measureIdentity={getTitle} measurementKey={locale + settings.appearance.fontScale} items={visibleClusters} getKey={getKey} scrollRef={scrollRef}
          estimateItemHeight={rowHeight} enabled={!collapsed} onVisibleRangeChange={setRange}
          selectedIndex={visibleClusters.findIndex((item) => item.id === (keyboardCursorId ?? selectedClusterId))}
          renderRow={renderLiveWireRow}
        />
      </div>
      <TopicVisibilityDialogs request={explain} visibility={topicVisibility} settings={settings} trackings={trackings} sortMode={sortMode}
        onClose={() => setExplain(null)} onOpenRules={onOpenRuleSettings} />
    </RailColumn>
  )
})
