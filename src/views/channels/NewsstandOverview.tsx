import { memo } from 'react'
import { LayoutGrid, RefreshCw, Star, StarOff } from 'lucide-react'
import type { BackendChannelPreview } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import type { ChannelEntry, ChannelKind, NewsstandFilter, NewsstandRegion } from '@/lib/channel-directory'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { ListTitleText } from '@/components/common/BilingualText'
import { formatRelativeTimeZh } from '@/lib/format'
import { cn } from '@/lib/utils'

const KIND_LABELS: Record<ChannelKind, string> = {
  hotboard: '热榜',
  media: '媒体',
  custom_rss: '自订',
}

const FILTER_ORDER: NewsstandFilter[] = ['pinned', 'all', 'ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports']

function filterLabel(filter: NewsstandFilter): string {
  if (filter === 'pinned') return '常用置顶'
  if (filter === 'all') return '全部'
  if (filter === 'mine') return '我的订阅'
  return CATEGORY_LABELS[filter]
}

export type NewsstandOverviewProps = {
  entries: ChannelEntry[]
  previews: Record<string, BackendChannelPreview>
  loading: boolean
  settings: SettingsV1
  filter: NewsstandFilter
  onFilterChange: (filter: NewsstandFilter) => void
  region: NewsstandRegion
  onRegionChange: (region: NewsstandRegion) => void
  showRegionSwitch: boolean
  showMineFilter: boolean
  pinnedKeys: string[]
  syncingKey: string | null
  onTogglePin: (entry: ChannelEntry) => void
  onRefresh: (entry: ChannelEntry) => void
  onOpenChannel: (entry: ChannelEntry, sourceUrl?: string) => void
  onManageSources: () => void
}

export function NewsstandOverview({
  entries, previews, loading, settings, filter, onFilterChange, region, onRegionChange,
  showRegionSwitch, showMineFilter, pinnedKeys, syncingKey, onTogglePin, onRefresh,
  onOpenChannel, onManageSources,
}: NewsstandOverviewProps) {
  const filters = showMineFilter ? [...FILTER_ORDER, 'mine' as NewsstandFilter] : FILTER_ORDER
  const enabledPackEntryCount = entries.filter((entry) => Boolean(entry.packId)).length
  return (
    <section aria-label="报摊总览" className="gn-sheet flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-col gap-2 border-b border-[var(--rule)] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="gn-caption flex items-center gap-1.5 font-semibold text-[var(--ink)]">
            <LayoutGrid size={14} aria-hidden className="text-[var(--accent)]" />
            报摊总览
          </span>
          <span className="gn-meta tabular-nums text-[var(--ink-subtle)]">{entries.length} 个信源</span>
          {enabledPackEntryCount > 0 && (
            <span className="gn-meta rounded-[var(--r-xs)] border border-[var(--rule)] px-1.5 py-0.5 text-[var(--ink-muted)]">
              专业源包 {enabledPackEntryCount} 源
            </span>
          )}
          <span className="ml-auto flex items-center gap-2">
            {showRegionSwitch && (
              <div role="group" aria-label="按区域筛选信源" className="flex items-center gap-0.5 rounded-[var(--r-xs)] border border-[var(--rule)] p-0.5">
                {(['all', 'cn', 'global'] as NewsstandRegion[]).map((item) => (
                  <button key={item} type="button" aria-pressed={region === item}
                    onClick={() => onRegionChange(item)}
                    className={cn('gn-meta cursor-pointer rounded-[var(--r-xs)] px-1.5 py-0.5',
                      region === item ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]')}>
                    {item === 'all' ? '全部' : item === 'cn' ? '国内' : '海外'}
                  </button>
                ))}
              </div>
            )}
            <button type="button" onClick={onManageSources}
              className="gn-meta cursor-pointer text-[var(--accent)] hover:underline">管理信源</button>
          </span>
        </div>
        <div role="tablist" aria-label="报摊分类" className="gn-no-scrollbar flex gap-1 overflow-x-auto pb-0.5">
          {filters.map((item) => (
            <button key={item} type="button" role="tab" aria-selected={filter === item}
              onClick={() => onFilterChange(item)}
              className={cn('gn-caption shrink-0 cursor-pointer whitespace-nowrap rounded-[var(--r-xs)] px-2 py-1',
                filter === item ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]')}>
              {filterLabel(item)}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {loading && entries.length > 0 ? (
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
            {entries.slice(0, 6).map((entry) => (
              <div key={entry.key} className="h-44 animate-pulse rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/70" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="flex h-full items-center justify-center p-8 text-center">
            <div className="max-w-md space-y-2">
              <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">该分类下暂无已启用信源</h1>
              <p className="gn-body text-[var(--ink-muted)]">可在「设置 → 信源管理」中开启公开源或添加自定义 RSS 订阅。</p>
            </div>
          </div>
        ) : (
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
            {entries.map((entry) => (
              <NewsstandCard key={entry.key} entry={entry} preview={previews[entry.key]}
                settings={settings} pinned={pinnedKeys.includes(entry.key)}
                syncing={syncingKey === entry.key} onTogglePin={onTogglePin}
                onRefresh={onRefresh} onOpenChannel={onOpenChannel} />
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

const NewsstandCard = memo(function NewsstandCard({
  entry, preview, settings, pinned, syncing, onTogglePin, onRefresh, onOpenChannel,
}: {
  entry: ChannelEntry
  preview?: BackendChannelPreview
  settings: SettingsV1
  pinned: boolean
  syncing: boolean
  onTogglePin: (entry: ChannelEntry) => void
  onRefresh: (entry: ChannelEntry) => void
  onOpenChannel: (entry: ChannelEntry, sourceUrl?: string) => void
}) {
  const items: SourceItem[] = preview?.items ?? []
  const error = preview?.error ?? (entry.hasError ? entry.status?.lastError ?? '最近一次同步失败' : undefined)
  const updatedAt = preview?.lastUpdatedAt ?? entry.lastUpdatedAt
  return (
    <article className="flex h-full min-h-[11rem] flex-col gap-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3">
      <header className="flex items-start gap-2">
        <button type="button" onClick={() => onOpenChannel(entry)}
          className="gn-badge flex size-7 shrink-0 cursor-pointer items-center justify-center" aria-hidden tabIndex={-1}>
          {entry.badgeText}
        </button>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => onOpenChannel(entry)}
            className="gn-caption block w-full cursor-pointer truncate text-left font-semibold text-[var(--ink)] hover:text-[var(--accent)]">
            {entry.label}{entry.kind==='custom_rss' && entry.feedUrl ? entry.feedUrl.replace(/^https?:\/\/[^/]+/,'').split('?')[0] : ''}
          </button>
          <p className="gn-meta truncate text-[var(--ink-subtle)]">
            {KIND_LABELS[entry.kind]}
            {entry.region === 'global' ? ' · 海外' : ''}
            {entry.kind === 'custom_rss' ? ' · 我的订阅' : ''}
            {updatedAt ? ` · ${formatRelativeTimeZh(updatedAt)}` : ''}
          </p>
        </div>
        <button type="button" aria-pressed={pinned}
          aria-label={pinned ? `取消置顶 ${entry.label}` : `置顶 ${entry.label}`}
          title={pinned ? '取消置顶' : '置顶到常用'}
          onClick={() => onTogglePin(entry)}
          className={cn('gn-icon-btn size-6 shrink-0', pinned && 'text-[var(--accent)]')}>
          {pinned ? <Star size={13} /> : <StarOff size={13} />}
        </button>
        <button type="button" aria-label={`刷新 ${entry.label}`} title={entry.feedUrl ? '刷新该 RSS 订阅' : '刷新该信源'}
          disabled={syncing} onClick={() => onRefresh(entry)} className="gn-icon-btn size-6 shrink-0">
          <RefreshCw size={13} className={syncing ? 'animate-spin' : undefined} />
        </button>
      </header>

      {items.length > 0 ? (
        <ol className="min-h-0 flex-1 space-y-1">
          {items.map((item, index) => (
            <li key={item.id}>
              <button type="button" onClick={() => onOpenChannel(entry, item.url)}
                className="group flex w-full cursor-pointer items-start gap-1.5 text-left">
                <span className="gn-meta shrink-0 pt-0.5 tabular-nums text-[var(--ink-subtle)]">
                  {String(item.sourceRank && item.sourceRank > 0 ? item.sourceRank : index + 1).padStart(2, '0')}
                </span>
                <span className="gn-ui min-w-0 flex-1 text-[var(--ink)] group-hover:text-[var(--accent)]">
                  <ListTitleText text={item.title} settings={settings} />
                </span>
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="gn-meta flex-1 text-[var(--ink-muted)]">
          {error ? `同步异常：${error}` : '本地暂无缓存条目，可点右上角刷新。'}
        </p>
      )}

      <footer className="flex items-center justify-between border-t border-[var(--rule)] pt-1.5">
        <button type="button" onClick={() => onOpenChannel(entry)}
          className="gn-meta cursor-pointer text-[var(--accent)] hover:underline">
          查看全部{preview?.itemCount ? ` (${preview.itemCount})` : ''} →
        </button>
        {error && items.length > 0 && <span className="gn-meta truncate text-[var(--vermilion)]" title={error}>同步异常</span>}
      </footer>
    </article>
  )
})
