import { GlassTabs } from '@/components/liquid-glass'
import { memo, useRef, useState } from 'react'
import { EMPTY_VISIBLE_RANGE, RAIL_ROW_HEIGHT, VirtualList } from '@/components/common/VirtualList'
import { useVisibleTitleTranslation } from '@/lib/use-visible-title-translation'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { ListTitleText } from '@/components/common/BilingualText'
import { Check, CheckCheck, Circle, Eye, EyeOff, Filter } from 'lucide-react'
import { RailColumn } from '@/components/common/RailColumn'
import type { TopicCluster } from '@/contracts/glassnews'
import type { TopicTracking } from '@/contracts/workspace'
import { formatRelativeTimeZh, displaySourceName } from '@/lib/format'
import { cn } from '@/lib/utils'

export type PulseSortMode = 'heat' | 'latest' | 'gap'
export type PulseLifecycleFilter = 'all' | 'new' | 'surging' | 'cross'

const SORT_OPTIONS = [
  ['heat', '按热度'],
  ['latest', '按最新'],
  ['gap', '按温差'],
] as const

const getTitle = (item: TopicCluster) => item.headline
const getKey = (item: TopicCluster) => item.id

export const LiveWireRail = memo(function LiveWireRail({
  settings, regionFilter, onRegionChange, showRegions, clusters, selectedClusterId,
  sortMode, onSortChange, trackings, unreadCountByTopic, onToggleWatch, syncing,
  mutedCount = 0, onOpenSourcesSettings, onSelectCluster, collapsed = false, translationVisible = true,
  unreadOnly = false, onToggleUnreadOnly, unreadClusterCount = 0, onMarkAllRead,
  isClusterRead, onToggleClusterRead, hasMoreClusters = false, onLoadMoreClusters,
  lifecycleFilter = 'all', onLifecycleFilterChange,
}: {
  settings: SettingsV1
  collapsed?: boolean
  translationVisible?: boolean
  regionFilter: 'all' | 'cn' | 'en'
  onRegionChange: (region: 'all' | 'cn' | 'en') => void
  showRegions: boolean
  clusters: TopicCluster[]
  selectedClusterId: string
  sortMode: PulseSortMode
  onSortChange: (mode: PulseSortMode) => void
  trackings: Record<string, TopicTracking>
  unreadCountByTopic: Record<string, number>
  onToggleWatch: (clusterId: string) => void
  syncing?: boolean
  mutedCount?: number
  onOpenSourcesSettings: () => void
  onSelectCluster: (id: string) => void
  unreadOnly?: boolean
  onToggleUnreadOnly?: () => void
  unreadClusterCount?: number
  onMarkAllRead?: () => void
  isClusterRead?: (cluster: TopicCluster) => boolean
  onToggleClusterRead?: (cluster: TopicCluster) => void
  hasMoreClusters?: boolean
  onLoadMoreClusters?: () => Promise<boolean>
  lifecycleFilter?: PulseLifecycleFilter
  onLifecycleFilterChange?: (filter: PulseLifecycleFilter) => void
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState(EMPTY_VISIBLE_RANGE)
  const [loadingMore, setLoadingMore] = useState(false)
  useVisibleTitleTranslation(clusters, range, settings, getTitle, !collapsed && translationVisible)
  const { mutedKeywords, boostKeywords } = settings.sources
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
      {loadingMore ? '正在加载更多专题…' : '加载更多专题'}
    </button>
  ) : undefined
  return (
    <RailColumn scrollRef={scrollRef} ariaLabel="实时热点列表" footer={loadMoreFooter} header={
      <>
        <div className="gn-caption whitespace-nowrap font-semibold">
          热点 <span className="gn-meta font-normal text-[var(--ink-subtle)]">{clusters.length}</span>
        </div>
        <GlassTabs size="xs" aria-label="排序方式" value={sortMode} onValueChange={onSortChange}
          options={SORT_OPTIONS.map(([value, label]) => ({ value, label }))} />
      </>
    }>
      {showRegions && (
        <div role="group" aria-label="地区筛选" className="mb-2 flex gap-2">
          {(['all', 'cn', 'en'] as const).map((region, i) => (
            <button key={region} type="button" aria-pressed={regionFilter === region}
              className={cn('gn-meta cursor-pointer rounded-[var(--r-sm)] px-3 py-1',
                regionFilter === region ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--ink-muted)]')}
              onClick={() => onRegionChange(region)}>{['全部', '国内', '海外'][i]}</button>
          ))}
        </div>
      )}
      {onLifecycleFilterChange && (
        <div role="group" aria-label="热点状态筛选" className="mb-2 flex flex-wrap gap-1.5">
          {([
            ['all', '全部'],
            ['new', '新上榜'],
            ['surging', '飙升'],
            ['cross', '跨平台'],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={lifecycleFilter === value}
              onClick={() => onLifecycleFilterChange(value)}
              className={cn(
                'gn-meta cursor-pointer rounded-[var(--r-sm)] px-2 py-0.5 transition-colors',
                lifecycleFilter === value
                  ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {(onToggleUnreadOnly || onMarkAllRead) && (
        <div className="mb-2 flex items-center justify-between gap-2">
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
            >
              仅看未读{unreadClusterCount > 0 ? ` (${unreadClusterCount})` : ''}
            </button>
          )}
          {onMarkAllRead && (
            <button
              type="button"
              disabled={unreadClusterCount === 0}
              onClick={onMarkAllRead}
              className="gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-[var(--ink-muted)] hover:bg-[var(--surface-tint)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <CheckCheck size={13} aria-hidden />
              全部标已读
            </button>
          )}
        </div>
      )}
      {Boolean(mutedKeywords.length || boostKeywords.length || mutedCount) && (
        <button type="button" onClick={onOpenSourcesSettings}
          className="gn-meta mb-2 flex items-center gap-2 px-2 text-[var(--ink-muted)] hover:text-[var(--accent)]">
          <Filter size={13} aria-hidden />
          {mutedCount ? '已屏蔽 ' + mutedCount + ' 条' : '屏蔽词 ' + mutedKeywords.length}
          {boostKeywords.length > 0 && ' · 关心词 ' + boostKeywords.length}
        </button>
      )}
      {clusters.length === 0 && (
        <p className="gn-caption p-4 text-center text-[var(--ink-muted)]">
          {syncing ? '正在获取全网实时热点…' : unreadOnly ? '当前筛选下已全部阅读。' : '当前筛选条件下暂无热点。'}
        </p>
      )}
      <VirtualList items={clusters} getKey={getKey} scrollRef={scrollRef}
        estimateItemHeight={RAIL_ROW_HEIGHT} enabled={!collapsed} onVisibleRangeChange={setRange}
        selectedIndex={clusters.findIndex((item) => item.id === selectedClusterId)}
        renderRow={(cluster, index) => (
          <LiveWireRow cluster={cluster} index={index} settings={settings}
            active={cluster.id === selectedClusterId} tracking={trackings[cluster.id]}
            unread={unreadCountByTopic[cluster.id] ?? 0} onToggleWatch={onToggleWatch}
            onSelectCluster={onSelectCluster}
            read={isClusterRead ? isClusterRead(cluster) : false}
            onToggleRead={onToggleClusterRead} />
        )}
      />
    </RailColumn>
  )
})

const LiveWireRow = memo(function LiveWireRow({
  cluster, index, settings, active, tracking, unread, onToggleWatch, onSelectCluster,
  read = false, onToggleRead,
}: {
  cluster: TopicCluster
  index: number
  settings: SettingsV1
  active: boolean
  tracking?: TopicTracking
  unread: number
  onToggleWatch: (id: string) => void
  onSelectCluster: (id: string) => void
  read?: boolean
  onToggleRead?: (cluster: TopicCluster) => void
}) {
  const watching = tracking?.status === 'watching'
  const mixed = cluster.cnStances.length > 0 && cluster.enStances.length > 0
  const streak = Math.max(1, ...cluster.sources.map((source) => source.consecutiveRuns ?? 1))
  const maxRankDelta = cluster.maxRankDelta ?? Math.max(0, ...cluster.sources.map((source) => source.rankDelta ?? 0))
  const isNew = (cluster.lifecycleBadges ?? []).includes('new')
  const metadata = [
    String(index + 1).padStart(2, '0'),
    isNew && 'NEW',
    maxRankDelta > 0 && '↑' + maxRankDelta,
    streak >= 2 && '连榜 ' + streak + ' 轮',
    cluster.sources[0] && displaySourceName(cluster.sources[0]),
    formatRelativeTimeZh(cluster.updatedAt),
    cluster.sources.length > 1 && cluster.sources.length + ' 源',
    tracking?.pinned && '重点',
    cluster.boosted && '关心',
    unread > 0 && unread + ' 条更新',
  ].filter(Boolean).join(' · ')
  return (
    <article data-updated-at={cluster.updatedAt} data-source-count={cluster.sources.length}
      data-region={mixed ? 'mixed' : cluster.sources[0]?.region}
      data-read={read ? 'true' : undefined}
      className="group relative">
      <button type="button" aria-current={active ? 'true' : undefined}
        onClick={() => onSelectCluster(cluster.id)}
        className={cn('gn-feed-row', onToggleRead ? 'pr-16' : 'pr-10', read && 'gn-feed-row-read')}>
        <ListTitleText text={cluster.headline} settings={settings} />
        <span className="gn-meta mt-1 block truncate text-[var(--ink-subtle)]" title={metadata}>{metadata}</span>
      </button>
      <div className="absolute top-2 right-2 flex items-center gap-0.5">
        {onToggleRead && (
          <button type="button" aria-pressed={read}
            title={read ? '标为未读' : '标为已读'}
            aria-label={(read ? '标为未读 ' : '标为已读 ') + cluster.headline}
            className={cn('gn-icon-btn gn-row-action size-7', read && 'text-[var(--ink-muted)]')}
            onClick={() => onToggleRead(cluster)}>
            {read ? <Circle size={13} aria-hidden /> : <Check size={14} aria-hidden />}
          </button>
        )}
        <button type="button" aria-pressed={watching}
          aria-label={(watching ? '暂停关注 ' : '关注 ') + cluster.headline}
          className={cn('gn-icon-btn gn-row-action size-7',
            watching && 'opacity-100 text-[var(--accent)]')}
          onClick={() => onToggleWatch(cluster.id)}>
          {watching ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
        </button>
      </div>
    </article>
  )
})
