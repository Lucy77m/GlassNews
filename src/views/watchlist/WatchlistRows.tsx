import { memo } from 'react'
import { Trash2 } from 'lucide-react'
import { ListTitleText } from '@/components/common/BilingualText'
import { EditorialCurationTrigger } from '@/components/common/EditorialCurationTrigger'
import { editorialTriggerProps } from '@/lib/editorial-context-menu'
import { editorialArticleSubject, useEditorialWorkspace } from '@/lib/editorial-workspace'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { SavedArticleItem } from '@/contracts/workspace'
import { savedToSourceItem } from './watchlist-rows-model'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { displaySourceName, formatRelativeTimeZh } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'

export const TrackedRow = memo(function TrackedRow({
  cluster,
  active,
  settings,
  pinned,
  unread,
  onSelect,
}: {
  cluster: TopicCluster
  active: boolean
  settings?: SettingsV1
  pinned: boolean
  unread: number
  onSelect: (id: string) => void
}) {
  const { t } = useI18n()
  return (
    <button
      type="button"
      className="gn-feed-row"
      aria-current={active ? 'true' : undefined}
      onClick={() => onSelect(cluster.id)}
    >
      <ListTitleText text={cluster.headline} settings={settings} />
      <span className="gn-meta mt-1 block truncate text-[var(--ink-subtle)]">
        {getClusterCategoryTheme(cluster).label} · {pinned ? t('watchlist.highlights') : ''}
        {unread ? unread + t('watchlist.unreadItems') : formatRelativeTimeZh(cluster.updatedAt)}
      </span>
    </button>
  )
})

export const SavedRow = memo(function SavedRow({
  item,
  active,
  isRead,
  settings,
  onSelect,
  onRemove,
  onOpenInNewTab,
}: {
  item: SavedArticleItem
  active: boolean
  isRead: boolean
  settings?: SettingsV1
  onSelect: (url: string) => void
  onRemove: (item: SourceItem, clusterId?: string) => void
  onOpenInNewTab?: (item: SourceItem) => void
}) {
  const { t } = useI18n()
  const editorial = useEditorialWorkspace()
  const getSubject = () => {
    const source = savedToSourceItem(item)
    return editorialArticleSubject(source, editorial, {
      saved: item,
      openTab: onOpenInNewTab ? () => onOpenInNewTab(source) : undefined,
      bookmark: { value: true, set: () => onRemove(source, item.clusterId) },
    })
  }
  const contextMenu = editorialTriggerProps('saved', getSubject)
  const offlineHint =
    item.offlineStatus === 'ready'
      ? t('watchlist.offline')
      : item.offlineStatus === 'saving'
        ? t('watchlist.caching')
        : item.offlineStatus === 'failed'
          ? t('watchlist.offlineFailure')
          : ''

  return (
    <div className="group relative">
      <button
        type="button"
        aria-current={active ? 'true' : undefined}
        {...contextMenu}
        className={cn('gn-feed-row', editorial?.curation ? 'pr-20' : 'pr-10', isRead && 'gn-feed-row-read')}
        onClick={() => onSelect(item.url)}
      >
        <ListTitleText text={item.title} settings={settings} />
        <span className="gn-meta mt-1 block truncate text-[var(--ink-subtle)]">
          {displaySourceName(item)} · {formatRelativeTimeZh(item.savedAt)}{t('modals.collect')}{!isRead && t('watchlist.unread2')}
          {offlineHint}
        </span>
        {item.tags && item.tags.length > 0 && (
          <span className="gn-meta mt-0.5 block truncate text-[var(--accent)]">
            {item.tags.slice(0, 3).map((t) => `#${t}`).join(' ')}
          </span>
        )}
      </button>
      <div className="absolute top-2 right-2 flex items-center gap-0.5">
        <button
          type="button"
          aria-label={t('channels.cancelFavorites') + item.title}
          className="gn-icon-btn gn-row-action size-7"
          onClick={() => onRemove(savedToSourceItem(item), item.clusterId)}
        >
          <Trash2 size={14} />
        </button>
        {editorial?.curation && <EditorialCurationTrigger subject={getSubject} />}
      </div>
    </div>
  )
})
