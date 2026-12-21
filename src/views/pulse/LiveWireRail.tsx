import { GlassTabs } from '@/components/liquid-glass'
import { memo, useCallback, useRef, useState } from 'react'
import { VirtualList } from '@/components/common/VirtualList'
import { EMPTY_VISIBLE_RANGE, RAIL_ROW_HEIGHT } from '@/components/common/virtual-list-model'
import { useVisibleTitleTranslation } from '@/lib/use-visible-title-translation'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { ListTitleText } from '@/components/common/BilingualText'
import { Check, CheckCheck, Circle, ExternalLink, Eye, EyeOff, Filter } from 'lucide-react'
import { RailColumn } from '@/components/common/RailColumn'
import { EditorialCurationTrigger } from '@/components/common/EditorialCurationTrigger'
import { buildEditorialCurationTarget } from '@/lib/editorial-curation-subject'
import { editorialTriggerProps, type EditorialSubject } from '@/lib/editorial-context-menu'
import { useEditorialWorkspace } from '@/lib/editorial-workspace'
import type { TopicCluster } from '@/contracts/glassnews'
import type { TopicTracking } from '@/contracts/workspace'
import { formatRelativeTimeZh, displaySourceName } from '@/lib/format'
import { cn } from '@/lib/utils'
import { updateSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import { RankSparklinePopover } from '@/components/pulse/RankSparklinePopover'
import { filterPulseWireTopics, isWireUnverifiedRumor } from './pulse-wire-visibility'
import { hasBilingualTopic, hasSurgingEvidence } from '@/core/state-honesty-pure'

export type PulseSortMode = 'heat' | 'latest' | 'gap'
export type PulseLifecycleFilter = 'all' | 'new' | 'surging' | 'cross'

const SORT_OPTIONS = [
  ['heat', 'settings.pressHeat'],
  ['latest', 'settings.pressLatest'],
  ['gap', 'settings.accordingToTemperatureDifference'],
] as const

const getTitle = (item: TopicCluster) => item.headline
const getKey = (item: TopicCluster) => item.id

export const LiveWireRail = memo(function LiveWireRail({
  settings, regionFilter, onRegionChange, showRegions, clusters, selectedClusterId, keyboardCursorId,
  sortMode, onSortChange, trackings, unreadCountByTopic, onToggleWatch, syncing,
  mutedCount = 0, onOpenSourcesSettings, onSelectCluster, onOpenClusterInNewTab, collapsed = false, translationVisible = true,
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
  mutedCount?: number
  onOpenSourcesSettings: () => void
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
  const { t } = useI18n()

  const scrollRef = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState(EMPTY_VISIBLE_RANGE)
  const [loadingMore, setLoadingMore] = useState(false)
  useVisibleTitleTranslation(clusters, range, settings, getTitle, !collapsed && translationVisible)
  const { mutedKeywords, boostKeywords } = settings.sources
  const selectedCluster = clusters.find((cluster) => cluster.id === selectedClusterId) ?? null
  const hideUnverified = settings.reading.hideUnverifiedRumorsInWire === true
  const visibleClusters = filterPulseWireTopics(clusters, settings.reading.hiddenTopicIds, hideUnverified)
  const gapAvailable = canSortByGap ?? visibleClusters.some((cluster) => hasBilingualTopic(cluster))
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
  const hideSimilarTopic = useCallback((topicId: string) => {
    updateSettings((prev) => {
      const current = prev.reading.hiddenTopicIds ?? []
      if (current.includes(topicId)) return prev
      return {
        ...prev,
        reading: {
          ...prev.reading,
          hiddenTopicIds: [...current, topicId],
        },
      }
    })
  }, [])
  const loadMoreFooter = hasMoreClusters && onLoadMoreClusters ? (
    <button
      type="button"
      disabled={loadingMore}
      onClick={() => {
        if (loadingMore) return
        setLoadingMore(true)
        void onLoadMoreClusters().finally(() => setLoadingMore(false))
      }}
      className="gn-meta w-full cursor-pointer rounded-[var(--r-sm)] border border-[var(--rule)] px-3 py-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:cursor-wait disabled:opacity-50"
    >
      {loadingMore ? t('pulse.loadingMoreTopics') : t('pulse.loadMoreTopics')}
    </button>
  ) : undefined
  const renderLiveWireRow = useCallback((cluster: TopicCluster, index: number) => (
    <LiveWireRow cluster={cluster} index={index} settings={settings}
      active={cluster.id === selectedClusterId} keyboardCursor={cluster.id === keyboardCursorId} tracking={trackings[cluster.id]}
      unread={unreadCountByTopic[cluster.id] ?? 0} onToggleWatch={onToggleWatch}
      onSelectCluster={onSelectCluster}
      onOpenInNewTab={onOpenClusterInNewTab}
      onHideTopic={hideSimilarTopic}
      read={isClusterRead ? isClusterRead(cluster) : false}
      onToggleRead={onToggleClusterRead} />
  ), [settings, selectedClusterId, keyboardCursorId, trackings, unreadCountByTopic, onToggleWatch, onSelectCluster, onOpenClusterInNewTab, hideSimilarTopic, isClusterRead, onToggleClusterRead])

  const renderLifecycleFilter = () => (
    onLifecycleFilterChange && (
      <>
      <div role="group" aria-label={t('pulse.hotspotStatusFilter')} className="mb-2 flex flex-wrap gap-1.5">
        {([
          ['all', t('common.all')],
          ['new', t('settings.newToTheList')],
          ['surging', t('settings.soar')],
          ['cross', t('pulse.crossPlatform')],
        ] as const).map(([value, label]) => {
          const locked = value === 'surging' && !surgingAvailable
          return (
          <button
            key={value}
            type="button"
            aria-pressed={lifecycleFilter === value}
            aria-disabled={locked || undefined}
            disabled={locked}
            title={locked ? t('pulse.surgingLockedHint') : undefined}
            onClick={() => { if (!locked) onLifecycleFilterChange(value) }}
            className={cn(
              'gn-meta cursor-pointer rounded-[var(--r-sm)] px-2 py-0.5 transition-colors',
              locked && 'cursor-not-allowed opacity-45',
              lifecycleFilter === value
                ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]',
            )}
          >
            {label}
          </button>
          )
        })}
      </div>
      {!surgingAvailable && (
        <p className="gn-meta mb-2 text-[var(--ink-subtle)]">{t('pulse.surgingLockedHint')}</p>
      )}
      </>
    )
  )

  const renderReadControls = () => (
    (onToggleUnreadOnly || onMarkAllRead) && (
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {onToggleUnreadOnly && (
            <button
              type="button"
              aria-pressed={unreadOnly}
              onClick={onToggleUnreadOnly}
              className={cn(
                'gn-meta cursor-pointer rounded-[var(--r-sm)] border px-2.5 py-1 transition-colors',
                unreadOnly
                  ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                  : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
              )}
            >{t('channels.viewOnlyUnread')}{unreadClusterCount > 0 ? ` (${unreadClusterCount})` : ''}
            </button>
          )}
          <button
            type="button"
            aria-pressed={hideUnverified}
            onClick={toggleHideUnverified}
            className={cn(
              'gn-meta cursor-pointer rounded-[var(--r-sm)] border px-2 py-1 transition-colors',
              hideUnverified
                ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
            )}
          >{t('r18.rumor.hideUnverified')}</button>
        </div>
        {onMarkAllRead && (
          <button
            type="button"
            disabled={!visibleClusters.some(cluster => !isClusterRead?.(cluster))}
            onClick={() => onMarkAllRead(visibleClusters)}
            className="gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-[var(--ink-muted)] hover:bg-[var(--surface-tint)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <CheckCheck size={13} aria-hidden />{t('channels.allMarkedAsRead')}</button>
        )}
      </div>
    )
  )

  return (
    <RailColumn scrollRef={scrollRef} ariaLabel={t('pulse.realTimeHotspotList')} footer={loadMoreFooter}
      bodyStyle={{ paddingBottom: 'calc(2rem + var(--gn-audio-dock-offset, 0px))' }}
      footerStyle={{ paddingBottom: 'var(--gn-audio-dock-offset, 0px)' }}
      header={
      <div className="flex w-full min-w-0 flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="gn-caption whitespace-nowrap font-semibold">{t('modals.hotspot')}{' '}<span className="gn-meta font-normal text-[var(--ink-subtle)]">{clusters.length}</span>
          </div>
          {selectedCluster && selectedCluster.sparkline24h.length > 0 && (
            <RankSparklinePopover points={selectedCluster.sparkline24h.map((heat) => ({ heat }))} />
          )}
        </div>
        <GlassTabs size="xs" aria-label={t('pulse.sortBy')} value={gapAvailable ? sortMode : 'heat'}
          onValueChange={(next) => { if (next === 'gap' && !gapAvailable) return; onSortChange(next) }}
          options={SORT_OPTIONS.map(([value, label]) => ({
            value,
            label: value === 'gap' && !gapAvailable
              ? <span className="opacity-45" title={t('pulse.gapSortLockedHint')}>{t(label)}</span>
              : t(label),
          }))} />
      </div>
    }>
      {showRegions && (
        <div role="group" aria-label={t('pulse.regionFilter')} className="mb-2 flex gap-2">
          {(['all', 'cn', 'en'] as const).map((region, i) => (
            <button key={region} type="button" aria-pressed={regionFilter === region}
              className={cn('gn-meta cursor-pointer rounded-[var(--r-sm)] px-3 py-1',
                regionFilter === region ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--ink-muted)]')}
              onClick={() => onRegionChange(region)}>{[t('common.all'), t('channels.domestic'), t('channels.overseas')][i]}</button>
          ))}
        </div>
      )}
      {renderLifecycleFilter()}
      {renderReadControls()}
      {Boolean(mutedKeywords.length || boostKeywords.length || mutedCount) && (
        <button type="button" onClick={onOpenSourcesSettings}
          className="gn-meta mb-2 flex items-center gap-2 px-2 text-[var(--ink-muted)] hover:text-[var(--accent)]">
          <Filter size={13} aria-hidden />
          {mutedCount ? t('pulse.blocked') + mutedCount + t('pulse.strip') : t('pulse.blockWords') + mutedKeywords.length}
          {boostKeywords.length > 0 && t('pulse.wordsOfConcern') + boostKeywords.length}
        </button>
      )}
      {clusters.length === 0 && (
        <p className="gn-caption p-4 text-center text-[var(--ink-muted)]">
          {syncing ? t('pulse.obtainingRealTimeHotSpots') : unreadOnly ? t('pulse.allHaveBeenReadUnder') : t('pulse.thereAreCurrentlyNoHot')}
        </p>
      )}
      <div data-pulse-key-rail="" tabIndex={-1}>
        <VirtualList items={visibleClusters} getKey={getKey} scrollRef={scrollRef}
          estimateItemHeight={RAIL_ROW_HEIGHT} enabled={!collapsed} onVisibleRangeChange={setRange}
          selectedIndex={visibleClusters.findIndex((item) => item.id === (keyboardCursorId ?? selectedClusterId))}
          renderRow={renderLiveWireRow}
        />
      </div>
    </RailColumn>
  )
})

const LiveWireRow = memo(function LiveWireRow({
  cluster, index, settings, active, keyboardCursor, tracking, unread, onToggleWatch, onSelectCluster,
  onOpenInNewTab, onHideTopic, read = false, onToggleRead,
}: {
  cluster: TopicCluster
  index: number
  settings: SettingsV1
  active: boolean
  keyboardCursor?: boolean
  tracking?: TopicTracking
  unread: number
  onToggleWatch: (id: string) => void
  onSelectCluster: (id: string) => void
  onOpenInNewTab?: (id: string) => void
  onHideTopic?: (id: string) => void
  read?: boolean
  onToggleRead?: (cluster: TopicCluster) => void
}) {
  const { t } = useI18n()

  const watching = tracking?.status === 'watching'
  const editorial = useEditorialWorkspace()
  const getEditorialSubject = (): EditorialSubject => {
    const lead = cluster.sources[0]
    return {
      title: cluster.headline,
      url: lead?.url,
      curation: buildEditorialCurationTarget(editorial?.curation, cluster.headline, cluster.sources, cluster.id),
      openTab: lead && onOpenInNewTab ? () => onOpenInNewTab(cluster.id) : undefined,
      read: onToggleRead ? { value: read, set: () => onToggleRead(cluster) } : undefined,
      follow: { value: watching, set: () => onToggleWatch(cluster.id) },
      bookmark: lead && editorial ? {
        value: editorial.savedUrls.has(lead.url),
        set: () => editorial.toggleSave(lead, cluster.id),
      } : undefined,
      dossier: {
        itemKind: 'topic', entityId: cluster.id, title: cluster.headline, url: lead?.url, excerpt: cluster.neutralSummary,
      },
    }
  }
  const unverifiedRumor = isWireUnverifiedRumor(cluster)
  const mixed = cluster.cnStances.length > 0 && cluster.enStances.length > 0
  const streak = Math.max(1, ...cluster.sources.map((source) => source.consecutiveRuns ?? 1))
  const maxRankDelta = cluster.maxRankDelta ?? Math.max(0, ...cluster.sources.map((source) => source.rankDelta ?? 0))
  const isNew = (cluster.lifecycleBadges ?? []).includes('new')
  const metadata = [
    String(index + 1).padStart(2, '0'),
    unverifiedRumor && t('r18.rumor.wireBadge'),
    isNew && t('r29.pulse.newListing'),
    maxRankDelta > 0 && '↑' + maxRankDelta,
    streak >= 2 && t('pulse.continuousList') + streak + t('pulse.wheel'),
    cluster.sources[0] && displaySourceName(cluster.sources[0]),
    formatRelativeTimeZh(cluster.updatedAt),
    cluster.sources.length > 1 && cluster.sources.length + t('pulse.source'),
    tracking?.pinned && t('pulse.focus'),
    cluster.boosted && t('pulse.care'),
    unread > 0 && unread + t('pulse.updates'),
  ].filter(Boolean).join(' · ')
  const renderReadToggle = () => (
    onToggleRead && (
      <button type="button" aria-pressed={read}
        title={read ? t('channels.markAsUnread') : t('modals.markAsRead')}
        aria-label={(read ? t('channels.markAsUnread2') : t('channels.markAsRead')) + cluster.headline}
        className={cn('gn-icon-btn gn-row-action size-7', read && 'text-[var(--ink-muted)]')}
        onClick={() => onToggleRead(cluster)}>
        {read ? <Circle size={13} aria-hidden /> : <Check size={14} aria-hidden />}
      </button>
    )
  )

  const renderTopicButton = () => (
    <button type="button" aria-current={active ? 'true' : undefined}
      data-pulse-key-row={cluster.id} data-pulse-key-cursor={keyboardCursor ? 'true' : undefined}
      {...editorialTriggerProps('hotspot', getEditorialSubject)}
      onClick={(event) => {
        if (onOpenInNewTab && (event.ctrlKey || event.metaKey)) {
          event.preventDefault()
          onOpenInNewTab(cluster.id)
          return
        }
        onSelectCluster(cluster.id)
      }}
      onAuxClick={(event) => {
        if (event.button === 1 && onOpenInNewTab) {
          event.preventDefault()
          onOpenInNewTab(cluster.id)
        }
      }}
      className={cn('gn-feed-row', editorial?.curation ? 'pr-40' : onToggleRead ? 'pr-24' : 'pr-16',
        read && 'gn-feed-row-read', keyboardCursor && 'outline outline-1 -outline-offset-1 outline-[var(--accent)]')}>
      <ListTitleText text={cluster.headline} settings={settings} />
      <span className={cn('gn-meta mt-1 block truncate text-[var(--ink-subtle)]', read && 'opacity-75')} title={metadata}>{metadata}</span>
    </button>
  )

  return (
    <article data-updated-at={cluster.updatedAt} data-source-count={cluster.sources.length}
      data-region={mixed ? 'mixed' : cluster.sources[0]?.region}
      data-read={read ? 'true' : undefined}
      className="group relative">
      {renderTopicButton()}
      <div className="absolute top-2 right-2 flex items-center gap-0.5">
        {onOpenInNewTab && (
          <button type="button"
            title={t('r20.tabs.openNew')}
            aria-label={`${t('r20.tabs.openNew')} ${cluster.headline}`}
            className="gn-icon-btn gn-row-action size-7 text-[var(--ink-subtle)]"
            onClick={() => onOpenInNewTab(cluster.id)}>
            <ExternalLink size={13} aria-hidden />
          </button>
        )}
        {renderReadToggle()}
        <button type="button" aria-pressed={watching}
          aria-label={(watching ? t('pulse.pauseAttention') : t('pulse.focusOn')) + cluster.headline}
          className={cn('gn-icon-btn gn-row-action size-7',
            watching && 'opacity-100 text-[var(--accent)]')}
          onClick={() => onToggleWatch(cluster.id)}>
          {watching ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
        </button>
        {editorial?.curation && <EditorialCurationTrigger subject={getEditorialSubject} />}
        {onHideTopic && (
          <button type="button"
            title={t('r18.rumor.hideTopic')}
            aria-label={t('r18.rumor.hideTopic') + cluster.headline}
            className="gn-icon-btn gn-row-action size-7 text-[var(--ink-subtle)]"
            onClick={() => onHideTopic(cluster.id)}>
            <Filter size={13} aria-hidden />
          </button>
        )}
      </div>
    </article>
  )
})
