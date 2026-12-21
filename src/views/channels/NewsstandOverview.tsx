import { memo, useMemo, useRef } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { LayoutGrid, RefreshCw, Star, StarOff } from 'lucide-react'
import type { BackendChannelPreview } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import type { FeedGroupNode } from '@/contracts/r22'
import type { SourceCapability } from '@/contracts/source-directory'
import type { ChannelEntry, ChannelKind, NewsstandFilter, NewsstandRegion } from '@/lib/channel-directory'
import { groupNewsstandEntries, newsstandUpdatedAt } from '@/lib/newsstand-sections'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { ListTitleText } from '@/components/common/BilingualText'
import { formatRelativeTimeZh } from '@/lib/format'
import { cn } from '@/lib/utils'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

const KIND_LABELS: Record<ChannelKind, string> = {
  get hotboard() { return tr('channels.hotList') },
  get media() { return tr('channels.media') },
  get custom_rss() { return tr('channels.customize') },
}

const FILTER_ORDER: NewsstandFilter[] = ['pinned', 'all', 'ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports']

function filterLabel(filter: NewsstandFilter): string {
  if (filter === 'pinned') return tr('common.commonlyUsedPinned')
  if (filter === 'all') return tr('common.all')
  if (filter === 'mine') return tr('common.mySubscription')
  return CATEGORY_LABELS[filter]
}

export type NewsstandOverviewProps = {
  totalSources: number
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
  folders?: FeedGroupNode[]
  selectedFolderId?: string | null
  onSelectFolder?: (folderId: string | null) => void
  syncingFolder?: boolean
  onSyncFolder?: () => void
  markingFolderRead?: boolean
  onMarkFolderRead?: () => void
  directoryOpen?: boolean
  onToggleDirectory?: () => void
}

export function NewsstandOverview({
  entries, totalSources, previews, loading, settings, filter, onFilterChange, region, onRegionChange,
  showRegionSwitch, showMineFilter, pinnedKeys, syncingKey, onTogglePin, onRefresh,
  onOpenChannel, onManageSources,
  folders = [], selectedFolderId = null, onSelectFolder, syncingFolder = false,
  onSyncFolder, markingFolderRead = false, onMarkFolderRead, directoryOpen = false,
  onToggleDirectory,
}: NewsstandOverviewProps) {
  const { t } = useI18n()
  const filters = showMineFilter ? [...FILTER_ORDER, 'mine' as NewsstandFilter] : FILTER_ORDER
  const enabledPackEntryCount = entries.filter((entry) => Boolean(entry.packId)).length
  const groups = useMemo(() => groupNewsstandEntries(entries, pinnedKeys, previews), [entries, pinnedKeys, previews])
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const selectedFolder = selectedFolderId ? folders.find((folder) => folder.id === selectedFolderId) ?? null : null
  const folderActive = Boolean(selectedFolderId)
  const renderNewsstandContent = () => (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      {loading && entries.length > 0 ? (
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
          {entries.slice(0, 6).map((entry) => (
            <div key={entry.key} className="h-44 animate-pulse rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/70" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="flex h-full items-center justify-center p-8 text-center">
          <div className="max-w-md space-y-2">
            <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
              {folderActive ? t('r22.newsstand.folderEmpty') : t('channels.thereAreCurrentlyNoActivated')}
            </h1>
            {!folderActive && (
              <p className="gn-body text-[var(--ink-muted)]">{t('channels.youCanTurnOnPublic')}</p>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {(['pinned', 'latest'] as const).map(group => groups[group].length > 0 && (
            <section key={group} aria-labelledby={`newsstand-heading-${group}`}>
              <h2 id={`newsstand-heading-${group}`} className="gn-caption mb-2 font-semibold">
                {group === 'pinned' ? t('common.commonlyUsedPinned') : t('r29.newsstand.latest')}
              </h2>
              <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))' }}>
                {groups[group].map(entry => (
                  <NewsstandCard key={entry.key} entry={entry} preview={previews[entry.key]}
                    settings={settings} pinned={group === 'pinned'}
                    syncing={syncingKey === entry.key} onTogglePin={onTogglePin}
                    onRefresh={onRefresh} onOpenChannel={onOpenChannel} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
    <ScrollToTopButton scrollRef={scrollRef} resetKey={filter + ':' + region + ':' + (selectedFolderId ?? '')} />
    </div>
  )

  const renderNewsstandHeader = () => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="gn-caption flex items-center gap-1.5 font-semibold text-[var(--ink)]">
        <LayoutGrid size={14} aria-hidden className="text-[var(--accent)]" />{t('common.newsstandOverview')}</span>
      <span className="gn-meta tabular-nums text-[var(--ink-subtle)]">{totalSources}{' '}{t('channels.sources')}</span>
      {entries.length !== totalSources && <span className="gn-meta text-[var(--ink-muted)]">{t('r29.newsstand.shown', { count: entries.length })}</span>}
      {enabledPackEntryCount > 0 && (
        <span className="gn-meta rounded-[var(--r-xs)] border border-[var(--rule)] px-1.5 py-0.5 text-[var(--ink-muted)]">{t('channels.professionalSourcePackage')}{' '}{enabledPackEntryCount}{' '}{t('channels.source')}</span>
      )}
      <span className="ml-auto flex items-center gap-2">
        {showRegionSwitch && (
          <div role="group" aria-label={t('channels.filterSourcesByRegion')} className="flex items-center gap-0.5 rounded-[var(--r-xs)] border border-[var(--rule)] p-0.5">
            {(['all', 'cn', 'global'] as NewsstandRegion[]).map((item) => (
              <button key={item} type="button" aria-pressed={region === item}
                onClick={() => onRegionChange(item)}
                className={cn('gn-meta cursor-pointer rounded-[var(--r-xs)] px-1.5 py-0.5',
                  region === item ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]')}>
                {item === 'all' ? t('common.all') : item === 'cn' ? t('channels.domestic') : t('channels.overseas')}
              </button>
            ))}
          </div>
        )}
        {onToggleDirectory && (
          <button type="button" aria-pressed={directoryOpen} onClick={onToggleDirectory}
            className={cn('gn-meta cursor-pointer rounded-[var(--r-xs)] border px-1.5 py-0.5 transition-colors',
              directoryOpen
                ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]')}>
            {t('r22.newsstand.openDirectory')}
          </button>
        )}
        <button type="button" onClick={onManageSources}
          className="gn-meta cursor-pointer text-[var(--accent)] hover:underline">{t('channels.manageSources')}</button>
      </span>
    </div>
  )

  return (
    <section aria-label={t('common.newsstandOverview')} className="gn-sheet flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-col gap-2 border-b border-[var(--rule)] px-4 py-2.5">
        {renderNewsstandHeader()}
        {folders.length > 0 && onSelectFolder && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('r22.newsstand.folderFilterAria')}>
            <span className="gn-meta shrink-0 text-[var(--ink-subtle)]">{t('r22.newsstand.folders')}</span>
            <div className="gn-no-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto pb-0.5">
              <button type="button" aria-pressed={!folderActive} data-feed-folder="all"
                onClick={() => onSelectFolder(null)}
                className={cn('gn-meta shrink-0 cursor-pointer whitespace-nowrap rounded-[var(--r-xs)] border px-1.5 py-0.5 transition-colors',
                  !folderActive
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                    : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]')}>
                {t('r22.newsstand.allFolders')}
              </button>
              {folders.map((folder) => (
                <button key={folder.id} type="button" aria-pressed={selectedFolderId === folder.id}
                  data-feed-folder={folder.id} data-feed-folder-path={folder.path} title={folder.path}
                  onClick={() => onSelectFolder(selectedFolderId === folder.id ? null : folder.id)}
                  className={cn('gn-meta max-w-[220px] shrink-0 cursor-pointer truncate whitespace-nowrap rounded-[var(--r-xs)] border px-1.5 py-0.5 transition-colors',
                    selectedFolderId === folder.id
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                      : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]')}>
                  {folder.path}
                </button>
              ))}
            </div>
          </div>
        )}
        {folderActive && (
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedFolder && <span className="gn-meta truncate text-[var(--ink-muted)]">{selectedFolder.path}</span>}
            {onSyncFolder && (
              <button type="button" disabled={syncingFolder} onClick={onSyncFolder}
                className="gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] px-1.5 py-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-50">
                <RefreshCw size={11} aria-hidden className={syncingFolder ? 'animate-spin' : undefined} />
                {syncingFolder ? t('r22.newsstand.syncing') : t('r22.newsstand.syncFolder')}
              </button>
            )}
            {onMarkFolderRead && (
              <button type="button" disabled={markingFolderRead} onClick={onMarkFolderRead}
                className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-1.5 py-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-50">
                {t('r22.newsstand.markFolderRead')}
              </button>
            )}
            {onSelectFolder && (
              <button type="button" onClick={() => onSelectFolder(null)}
                className="gn-meta cursor-pointer text-[var(--accent)] hover:underline">
                {t('r22.newsstand.clearFolder')}
              </button>
            )}
          </div>
        )}
        <div role="tablist" aria-label={t('channels.newsstandClassification')} className="gn-no-scrollbar flex gap-1 overflow-x-auto pb-0.5">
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

      {renderNewsstandContent()}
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
  const { t } = useI18n()
  const items: SourceItem[] = preview?.items ?? []
  const error = preview?.error ?? (entry.hasError ? entry.status?.lastError ?? t('channels.theLatestSyncFailed2') : undefined)
  const updatedAt = newsstandUpdatedAt(entry, preview)
  const capLabel = (cap: SourceCapability) => {
    if (cap === 'comments') return t('r22.newsstand.capComments')
    if (cap === 'podcast') return t('r22.newsstand.capPodcast')
    if (cap === 'fulltext') return t('r22.newsstand.capFulltext')
    return t('r22.newsstand.capOfficial')
  }
  const renderPreviewItems = () => (
    items.length > 0 ? (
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
        {error ? t('channels.synchronizationException', { error }) : t('channels.thereAreCurrentlyNoCached')}
      </p>
    )
  )

  const renderSourceInfo = () => (
    <div className="min-w-0 flex-1">
      <button type="button" onClick={() => onOpenChannel(entry)}
        className="gn-caption block w-full cursor-pointer truncate text-left font-semibold text-[var(--ink)] hover:text-[var(--accent)]">
        {entry.label}{entry.kind==='custom_rss' && entry.feedUrl ? entry.feedUrl.replace(/^https?:\/\/[^/]+/,'').split('?')[0] : ''}
      </button>
      <p className="gn-meta truncate text-[var(--ink-subtle)]">
        {KIND_LABELS[entry.kind]}
        {entry.region === 'global' ? t('channels.overseas2') : ''}
        {entry.kind === 'custom_rss' ? t('channels.mySubscription') : ''}
        {updatedAt ? ` · ${formatRelativeTimeZh(updatedAt)}` : ''}
      </p>
      {entry.capabilities && entry.capabilities.length > 0 && (
        <div className="mt-0.5 flex flex-wrap gap-1">
          {entry.capabilities.map((cap) => (
            <span key={cap} data-source-capability={cap}
              className="gn-meta rounded-[var(--r-xs)] border border-[var(--rule)] px-1 py-0.5 text-[var(--ink-subtle)]">
              {capLabel(cap)}
            </span>
          ))}
        </div>
      )}
    </div>
  )

  return (
    <article className="flex h-full min-h-[11rem] flex-col gap-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3">
      <header className="flex items-start gap-2">
        <button type="button" onClick={() => onOpenChannel(entry)}
          className="gn-badge flex size-7 shrink-0 cursor-pointer items-center justify-center" aria-hidden tabIndex={-1}>
          {entry.badgeText}
        </button>
        {renderSourceInfo()}
        <button type="button" aria-pressed={pinned}
          aria-label={pinned ? t('common.unpin2', { label: entry.label }) : t('channels.pin', { label: entry.label })}
          title={pinned ? t('common.unpin') : t('channels.pinToFrequentlyUsed')}
          onClick={() => onTogglePin(entry)}
          className={cn('gn-icon-btn size-6 shrink-0', pinned && 'text-[var(--accent)]')}>
          {pinned ? <Star size={13} /> : <StarOff size={13} />}
        </button>
        <button type="button" aria-label={t('channels.refresh', { label: entry.label })} title={entry.feedUrl ? t('channels.refreshThisRssFeed') : t('channels.refreshThisSource')}
          disabled={syncing} onClick={() => onRefresh(entry)} className="gn-icon-btn size-6 shrink-0">
          <RefreshCw size={13} className={syncing ? 'animate-spin' : undefined} />
        </button>
      </header>

      {renderPreviewItems()}

      <footer className="flex items-center justify-between border-t border-[var(--rule)] pt-1.5">
        <button type="button" onClick={() => onOpenChannel(entry)}
          className="gn-meta cursor-pointer text-[var(--accent)] hover:underline">{t('channels.viewAll')}{preview?.itemCount ? ` (${preview.itemCount})` : ''} →
        </button>
        {error && items.length > 0 && <span className="gn-meta truncate text-[var(--vermilion)]" title={error}>{t('common.synchronizationException')}</span>}
      </footer>
    </article>
  )
})
