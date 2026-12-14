import { GlassTabs } from '@/components/liquid-glass'
import { memo, useRef, useState } from 'react'
import { EMPTY_VISIBLE_RANGE, RAIL_ROW_HEIGHT, VirtualList } from '@/components/common/VirtualList'
import { useVisibleTitleTranslation } from '@/lib/use-visible-title-translation'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { ListTitleText } from '@/components/common/BilingualText'
import { Eye, EyeOff, Filter } from 'lucide-react'
import { RailColumn } from '@/components/common/RailColumn'
import type { TopicCluster } from '@/contracts/glassnews'
import type { TopicTracking } from '@/contracts/workspace'
import { formatRelativeTimeZh, displaySourceName } from '@/lib/format'
import { cn } from '@/lib/utils'

export type PulseSortMode = 'heat' | 'latest' | 'gap'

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
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState(EMPTY_VISIBLE_RANGE)
  useVisibleTitleTranslation(clusters, range, settings, getTitle, !collapsed && translationVisible)
  const { mutedKeywords, boostKeywords } = settings.sources
  return (
    <RailColumn scrollRef={scrollRef} ariaLabel="实时热点列表" header={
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
          {syncing ? '正在获取全网实时热点…' : '当前筛选条件下暂无热点。'}
        </p>
      )}
      <VirtualList items={clusters} getKey={getKey} scrollRef={scrollRef}
        estimateItemHeight={RAIL_ROW_HEIGHT} enabled={!collapsed} onVisibleRangeChange={setRange}
        selectedIndex={clusters.findIndex((item) => item.id === selectedClusterId)}
        renderRow={(cluster, index) => (
          <LiveWireRow cluster={cluster} index={index} settings={settings}
            active={cluster.id === selectedClusterId} tracking={trackings[cluster.id]}
            unread={unreadCountByTopic[cluster.id] ?? 0} onToggleWatch={onToggleWatch}
            onSelectCluster={onSelectCluster} />
        )}
      />
    </RailColumn>
  )
})

const LiveWireRow = memo(function LiveWireRow({
  cluster, index, settings, active, tracking, unread, onToggleWatch, onSelectCluster,
}: {
  cluster: TopicCluster
  index: number
  settings: SettingsV1
  active: boolean
  tracking?: TopicTracking
  unread: number
  onToggleWatch: (id: string) => void
  onSelectCluster: (id: string) => void
}) {
  const watching = tracking?.status === 'watching'
  const mixed = cluster.cnStances.length > 0 && cluster.enStances.length > 0
  const metadata = [
    String(index + 1).padStart(2, '0'),
    cluster.sources[0] && displaySourceName(cluster.sources[0]),
    formatRelativeTimeZh(cluster.updatedAt),
    cluster.sources.length > 1 && cluster.sources.length + ' 源',
    tracking?.pinned && '重点',
    cluster.boosted && '关心',
    unread > 0 && unread + ' 条更新',
  ].filter(Boolean).join(' · ')
  return (
    <article data-updated-at={cluster.updatedAt} data-source-count={cluster.sources.length}
      data-region={mixed ? 'mixed' : cluster.sources[0]?.region} className="group relative">
      <button type="button" aria-current={active ? 'true' : undefined}
        onClick={() => onSelectCluster(cluster.id)} className="gn-feed-row pr-10">
        <ListTitleText text={cluster.headline} settings={settings} />
        <span className="gn-meta mt-1 block truncate text-[var(--ink-subtle)]" title={metadata}>{metadata}</span>
      </button>
      <button type="button" aria-pressed={watching}
        aria-label={(watching ? '暂停关注 ' : '关注 ') + cluster.headline}
        className={cn('gn-icon-btn gn-row-action absolute top-2 right-2 size-7',
          watching && 'opacity-100 text-[var(--accent)]')}
        onClick={() => onToggleWatch(cluster.id)}>
        {watching ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
      </button>
    </article>
  )
})
