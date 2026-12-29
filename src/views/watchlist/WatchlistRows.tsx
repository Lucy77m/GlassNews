import { ListRow } from '@/components/common/ListRow'
import { memo } from 'react'
import { ListTitleText } from '@/components/common/BilingualText'
import { ListRowActions } from '@/components/common/ListRowActions'
import { editorialTriggerProps } from '@/lib/editorial-context-menu'
import { editorialArticleSubject, useEditorialWorkspace } from '@/lib/editorial-workspace'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { SavedArticleItem } from '@/contracts/workspace'
import { savedToSourceItem } from './watchlist-rows-model'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { displaySourceName, formatRelativeTimeZh, PLATFORM_META } from '@/lib/format'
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
    <ListRow
      type="button"

      aria-current={active ? 'true' : undefined}
      onClick={() => onSelect(cluster.id)}
    >
      <ListTitleText text={cluster.headline} settings={settings} className="gn-wire-title" />
      <span className="gn-meta mt-1 block truncate font-normal text-[var(--ink-subtle)]">
        {getClusterCategoryTheme(cluster).label} · {pinned ? t('watchlist.highlights') : ''}
        {unread ? unread + t('watchlist.unreadItems') : formatRelativeTimeZh(cluster.updatedAt)}
      </span>
    </ListRow>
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
  const offlineHint = item.offlineStatus === 'ready' ? t('r31.watchlist.offlineReady')
    : item.offlineStatus === 'saving' ? t('r31.watchlist.offlineSaving')
      : item.offlineStatus === 'failed' && t('r31.watchlist.offlineFailed')
  const dot = PLATFORM_META[item.platform]?.dotVar
  // One line, so a two-line title still fits the fixed row height.
  const details = [
    displaySourceName(item), t('r31.watchlist.savedAt', { time: formatRelativeTimeZh(item.savedAt) }),
    !isRead && t('watchlist.unread'), offlineHint, item.tags?.slice(0, 3).map((tag) => '#' + tag).join(' '),
  ].filter(Boolean).join(' · ')

  return (
    <div className="group relative">
      <ListRow
        type="button"
        aria-current={active ? 'true' : undefined}
        {...contextMenu}
        className={cn( isRead && 'gn-feed-row-read')}
        onClick={() => onSelect(item.url)}
      >
        <ListTitleText text={item.title} settings={settings} className="gn-wire-title" />
        <span className="gn-meta mt-1 flex items-center gap-1.5 font-normal text-[var(--ink-muted)]" title={details}>
          {dot && <span data-source-dot="" aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: dot }} />}
          <span className="truncate">{details}</span>
        </span>
      </ListRow>
      <ListRowActions title={item.title} read={isRead} getEditorialSubject={getSubject} />
    </div>
  )
})
