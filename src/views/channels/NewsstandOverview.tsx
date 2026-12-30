import { SourceMark } from '@/components/common/SourceMark'
import { memo, useMemo, useRef } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { LayoutGrid, RefreshCw, Star } from 'lucide-react'
import type { BackendChannelPreview } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import type { FeedGroupNode } from '@/contracts/r22'
import type { SourceCapability } from '@/contracts/desktop-source-directory'
import type { ChannelEntry, ChannelKind, NewsstandFilter, NewsstandRegion } from '@/lib/channel-directory'
import { groupNewsstandEntries, newsstandUpdatedAt } from '@/lib/newsstand-sections'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { ListTitleText } from '@/components/common/BilingualText'
import { EditorialButton } from '@/components/common/EditorialButton'
import { FilterChip } from '@/components/common/FilterChip'
import { PaneState, StateLine } from '@/components/common/PaneState'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { useOnline } from '@/lib/use-online'
import { formatRelativeTimeZh } from '@/lib/format'
import { cn } from '@/lib/utils'
import { newsstandIssues } from '@/lib/newsstand-issues'
import type { I18nKey } from '@/i18n'
import { useSourceQualityMetrics } from './useSourceQualityMetrics'
import { tr } from '@/i18n/runtime'
import { onRovingKeyDown, rovingTabIndex } from '@/lib/roving-keys'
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
  error?: string | null
  onRetry: () => void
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
  entries, totalSources, previews, loading, error, onRetry, settings, filter, onFilterChange, region, onRegionChange,
  showRegionSwitch, showMineFilter, pinnedKeys, syncingKey, onTogglePin, onRefresh,
  onOpenChannel, onManageSources,
  folders = [], selectedFolderId = null, onSelectFolder, syncingFolder = false,
  onSyncFolder, markingFolderRead = false, onMarkFolderRead, directoryOpen = false,
  onToggleDirectory,
}: NewsstandOverviewProps) {
  const { t } = useI18n()
  const online = useOnline()
  const metrics = useSourceQualityMetrics()
  const filters = showMineFilter ? [...FILTER_ORDER, 'mine' as NewsstandFilter] : FILTER_ORDER
  const enabledPackEntryCount = entries.filter((entry) => Boolean(entry.packId)).length
  const groups = useMemo(() => groupNewsstandEntries(entries, pinnedKeys, previews), [entries, pinnedKeys, previews])
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const selectedFolder = selectedFolderId ? folders.find((folder) => folder.id === selectedFolderId) ?? null : null
  const folderActive = Boolean(selectedFolderId)
  const hasPreviews = Object.keys(previews).length > 0
  const retry = <EditorialButton size="md" variant="primary" onClick={onRetry}>{t('common.retry')}</EditorialButton>
  const renderNewsstandContent = () => (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      {entries.length === 0 ? (
        folderActive
          ? <PaneState kind="empty" title={t('r22.newsstand.folderEmpty')}
            action={<EditorialButton size="md" variant="primary" onClick={() => onSelectFolder?.(null)}>{t('r22.newsstand.allFolders')}</EditorialButton>} />
          : <PaneState kind="empty" title={t('channels.thereAreCurrentlyNoActivated')}
            action={<EditorialButton size="md" variant="primary" onClick={onManageSources}>{t('channels.openSourceManagement')}</EditorialButton>}>
            {t('channels.youCanTurnOnPublic')}
          </PaneState>
      ) : error && !hasPreviews ? (
        <PaneState kind="error" title={t('r31.channels.previewsFailed')} action={retry}>{error}</PaneState>
      ) : loading && !hasPreviews ? (
        <PaneState kind="loading" title={t('common.loading')} />
      ) : (
        <div className="space-y-6">
          {error ? <StateLine kind="stale" title={t('r31.channels.previewsFailed')}
            action={<EditorialButton onClick={onRetry}>{t('common.retry')}</EditorialButton>}>{error}</StateLine>
            : !online && <StateLine kind="offline" title={t('r31.state.offlineTitle')}
              action={<EditorialButton onClick={onRetry}>{t('common.retry')}</EditorialButton>}>{t('r31.state.offlineCached')}</StateLine>}
          {(['pinned', 'latest'] as const).map(group => groups[group].length > 0 && (
            <section key={group} aria-labelledby={`newsstand-heading-${group}`}>
              <h2 id={`newsstand-heading-${group}`} className="gn-ui mb-2 font-semibold text-[var(--ink)]">
                {group === 'pinned' ? t('common.commonlyUsedPinned') : t('r29.newsstand.latest')}
              </h2>
              <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))' }}>
                {groups[group].map(entry => (
                  <NewsstandCard key={entry.key} entry={entry} preview={previews[entry.key]} issues={newsstandIssues(entry, metrics).join(' ')}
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
      <span className="gn-lead flex items-center gap-2 font-semibold text-[var(--ink)]">
        <LayoutGrid size={16} aria-hidden />{t('common.newsstandOverview')}</span>
      <span className="gn-meta tabular-nums text-[var(--ink-subtle)]">{totalSources}{' '}{t('channels.sources')}</span>
      {entries.length !== totalSources && <span className="gn-meta text-[var(--ink-muted)]">{t('r29.newsstand.shown', { count: entries.length })}</span>}
      {enabledPackEntryCount > 0 && (
        <span className="gn-meta text-[var(--ink-muted)]">{t('channels.professionalSourcePackage')}{' '}{enabledPackEntryCount}{' '}{t('channels.source')}</span>
      )}
      <span className="gn-pill-actions ml-auto flex items-center gap-2">
        {showRegionSwitch && (
          <SegmentedControl compact ariaLabel={t('channels.filterSourcesByRegion')} value={region} onChange={onRegionChange}
            options={[
              { value: 'all', label: t('common.all') },
              { value: 'cn', label: t('channels.domestic') },
              { value: 'global', label: t('channels.overseas') },
            ]} />
        )}
        {onToggleDirectory && (
          <EditorialButton aria-pressed={directoryOpen} onClick={onToggleDirectory}>{t('r22.newsstand.openDirectory')}</EditorialButton>
        )}
        <EditorialButton onClick={onManageSources}>{t('channels.manageSources')}</EditorialButton>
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
            <div className="flex min-w-0 flex-1 flex-wrap gap-1">
              <FilterChip pressed={!folderActive} data-feed-folder="all" onClick={() => onSelectFolder(null)}>
                {t('r22.newsstand.allFolders')}
              </FilterChip>
              {folders.map((folder) => (
                <FilterChip key={folder.id} pressed={selectedFolderId === folder.id}
                  data-feed-folder={folder.id} data-feed-folder-path={folder.path} title={folder.path}
                  onClick={() => onSelectFolder(selectedFolderId === folder.id ? null : folder.id)}>
                  <span className="max-w-[220px] truncate">{folder.path}</span>
                </FilterChip>
              ))}
            </div>
          </div>
        )}
        {folderActive && (
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedFolder && <span className="gn-meta truncate text-[var(--ink-muted)]">{selectedFolder.path}</span>}
            {onSyncFolder && (
              <EditorialButton disabled={syncingFolder} onClick={onSyncFolder}
                icon={<RefreshCw size={14} className={syncingFolder ? 'animate-spin' : undefined} />}>
                {syncingFolder ? t('r22.newsstand.syncing') : t('r22.newsstand.syncFolder')}
              </EditorialButton>
            )}
            {onMarkFolderRead && (
              <EditorialButton disabled={markingFolderRead} onClick={onMarkFolderRead}>{t('r22.newsstand.markFolderRead')}</EditorialButton>
            )}
            {onSelectFolder && (
              <EditorialButton variant="ghost" onClick={() => onSelectFolder(null)}>{t('r22.newsstand.clearFolder')}</EditorialButton>
            )}
          </div>
        )}
        <div role="tablist" aria-label={t('channels.newsstandClassification')} onKeyDown={onRovingKeyDown} className="flex min-w-0 gap-1 overflow-x-auto whitespace-nowrap">
          {filters.map((item, index) => (
            <FilterChip key={item} data-cat={['pinned', 'all', 'mine'].includes(item) ? undefined : item} role="tab" aria-selected={filter === item} tabIndex={rovingTabIndex(index, filters.indexOf(filter))}
              onClick={() => onFilterChange(item)}
              >
              {filterLabel(item)}
            </FilterChip>
          ))}
        </div>
      </div>

      {renderNewsstandContent()}
    </section>
  )
}

function capabilityLabel(cap: SourceCapability) {
  if (cap === 'comments') return tr('r22.newsstand.capComments')
  if (cap === 'podcast') return tr('r22.newsstand.capPodcast')
  if (cap === 'fulltext') return tr('r22.newsstand.capFulltext')
  return tr('r22.newsstand.capOfficial')
}

function cardError(entry: ChannelEntry, preview?: BackendChannelPreview) {
  return preview?.error ?? (entry.hasError ? entry.status?.lastError ?? tr('channels.theLatestSyncFailed2') : undefined)
}

function NewsstandCardItems({ entry, items, error, settings, syncing, onRefresh, onOpenChannel }: {
  entry: ChannelEntry
  items: SourceItem[]
  error?: string
  settings: SettingsV1
  syncing: boolean
  onRefresh: (entry: ChannelEntry) => void
  onOpenChannel: (entry: ChannelEntry, sourceUrl?: string) => void
}) {
  const { t } = useI18n()
  return (
    items.length > 0 ? (
      <ol className="min-h-0">
        {items.map((item, index) => (
          <li key={item.id}>
            <button type="button" title={item.title} onClick={() => onOpenChannel(entry, item.url)}
              className="group flex w-full cursor-pointer items-start gap-1.5 text-left">
              <span className="gn-meta shrink-0 pt-0.5 tabular-nums text-[var(--gn-k)]">
                {String(item.sourceRank && item.sourceRank > 0 ? item.sourceRank : index + 1).padStart(2, '0')}
              </span>
              <span className="gn-ui min-w-0 flex-1 text-[var(--ink)] group-hover:underline">
                <ListTitleText text={item.title} settings={settings}
                  className={index === 0 ? 'font-editorial gn-lead font-semibold leading-[1.4]' : 'gn-ui'} />
              </span>
            </button>
          </li>
        ))}
      </ol>
    ) : (
      <div className="gn-meta row-span-5 space-y-2 text-[var(--ink-muted)]">
        <p className="break-words">{error ? t('channels.synchronizationException', { error }) : t('channels.thereAreCurrentlyNoCached')}</p>
        {error && <EditorialButton disabled={syncing} onClick={() => onRefresh(entry)}>{t('common.retry')}</EditorialButton>}
      </div>
    )
  )
}

function NewsstandCardSource({ entry, updatedAt, issues, onOpenChannel }: {
  entry: ChannelEntry
  issues: string
  updatedAt: ReturnType<typeof newsstandUpdatedAt>
  onOpenChannel: (entry: ChannelEntry, sourceUrl?: string) => void
}) {
  const { t } = useI18n()
  return (
    <div className="min-w-0 flex-1">
      <EditorialButton type="button" onClick={() => onOpenChannel(entry)}
        variant="link" className="gn-ui block w-full truncate text-left font-semibold text-[var(--ink)] hover:underline">
        {entry.label}{entry.kind==='custom_rss' && entry.feedUrl ? entry.feedUrl.replace(/^https?:\/\/[^/]+/,'').split('?')[0] : ''}
      </EditorialButton>
      <p className="gn-meta text-[var(--ink-subtle)]">
        {KIND_LABELS[entry.kind]}
        {entry.region === 'global' ? t('channels.overseas2') : ''}
        {entry.kind === 'custom_rss' ? t('channels.mySubscription') : ''}
        {updatedAt ? ` · ${formatRelativeTimeZh(updatedAt)}` : ''}
        {entry.capabilities?.map(cap => (
          <span key={cap} data-source-capability={cap}> · {capabilityLabel(cap)}</span>
        ))}
        {issues && issues.split(' ').map(issue => (
          <span key={issue} data-source-issue={issue.split('.').at(-1)} className="text-[var(--vermilion)]"> · {t(issue as I18nKey)}</span>
        ))}
      </p>
    </div>
  )
}

const NewsstandCard = memo(function NewsstandCard({
  entry, preview, issues, settings, pinned, syncing, onTogglePin, onRefresh, onOpenChannel,
}: {
  entry: ChannelEntry
  /** 问题标签键，空格分隔。用字符串好让未变的卡片跳过重绘。 */
  issues: string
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
  const error = cardError(entry, preview)
  return (
    <article data-cat={entry.category} className="gn-newsstand-card min-h-[11rem] rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3">
      <header className="flex items-start gap-2">
        <button type="button" onClick={() => onOpenChannel(entry)}
          className="shrink-0 cursor-pointer" aria-hidden tabIndex={-1}>
          <SourceMark size="lg" platform={entry.id} label={entry.label} category={entry.category} />
        </button>
        <NewsstandCardSource entry={entry} issues={issues} updatedAt={newsstandUpdatedAt(entry, preview)} onOpenChannel={onOpenChannel} />
        <EditorialButton type="button" aria-label={t('channels.refresh', { label: entry.label })} title={entry.feedUrl ? t('channels.refreshThisRssFeed') : t('channels.refreshThisSource')}
          data-reveal-refresh={!error && !syncing || undefined}
          disabled={syncing} onClick={() => onRefresh(entry)} variant="icon" className="size-6 shrink-0">
          <RefreshCw size={14} aria-hidden className={syncing ? 'animate-spin' : undefined} />
        </EditorialButton>
        <EditorialButton type="button" aria-pressed={pinned}
          aria-label={pinned ? t('common.unpin2', { label: entry.label }) : t('channels.pin', { label: entry.label })}
          title={pinned ? t('common.unpin') : t('channels.pinToFrequentlyUsed')}
          onClick={() => onTogglePin(entry)}
          variant="icon" className={cn('size-6 shrink-0', pinned && 'text-[var(--ink-subtle)]')}>
          <Star size={14} aria-hidden fill={pinned ? 'currentColor' : 'none'} />
        </EditorialButton>
      </header>

      <NewsstandCardItems entry={entry} items={items} error={error} settings={settings} syncing={syncing} onRefresh={onRefresh} onOpenChannel={onOpenChannel} />

      <footer className="flex items-center justify-between border-t border-[var(--rule)] pt-1.5">
        <EditorialButton type="button" onClick={() => onOpenChannel(entry)}
          variant="link" className="gn-meta text-[var(--ink-muted)] hover:text-[var(--ink)] hover:underline">{t('channels.viewAll')}{preview?.itemCount ? ` (${preview.itemCount})` : ''} →
        </EditorialButton>
        {error && items.length > 0 && <span className="gn-meta truncate text-[var(--vermilion)]" title={error}>{t('common.synchronizationException')}</span>}
      </footer>
    </article>
  )
})
