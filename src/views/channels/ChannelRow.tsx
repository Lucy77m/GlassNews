import { ListTitleText } from '@/components/common/BilingualText'
import { memo } from 'react'
import { Bookmark, BookmarkCheck, Check, Circle, ExternalLink } from 'lucide-react'
import { EditorialCurationTrigger } from '@/components/common/EditorialCurationTrigger'
import { editorialTriggerProps } from '@/lib/editorial-context-menu'
import { editorialArticleSubject, useEditorialWorkspace } from '@/lib/editorial-workspace'
import type { SourceItem } from '@/contracts/glassnews'
import { formatRelativeTimeZh } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { PodcastListenButton } from '@/components/audio/PodcastListenButton'
import { useI18n } from '@/i18n/useI18n'
import { heatLabel } from './channel-labels'

type ChannelRowProps = {
  item: SourceItem
  index: number
  settings: SettingsV1
  active: boolean
  saved: boolean
  read?: boolean
  organize?: boolean
  selected?: boolean
  onToggleSelect?: () => void
  onSelect: (item: SourceItem) => void
  onOpenInNewTab?: (item: SourceItem) => void
  onToggleSave: (item: SourceItem) => void
  onToggleRead?: (item: SourceItem) => void
}

type ChannelRowActionsProps = Pick<ChannelRowProps, 'item' | 'saved' | 'organize' | 'selected' | 'onToggleSelect' | 'onOpenInNewTab' | 'onToggleSave' | 'onToggleRead'> & {
  read: boolean
  curation: boolean
  getSubject: () => ReturnType<typeof editorialArticleSubject>
}

function ChannelRowActions({
  item, saved, read, organize, selected, onToggleSelect, onOpenInNewTab, onToggleSave, onToggleRead, curation, getSubject,
}: ChannelRowActionsProps) {
  const { t } = useI18n()
  const renderReadToggle = () => (
    onToggleRead && (
      <button type="button" aria-pressed={read}
        title={read ? t('channels.markAsUnread') : t('modals.markAsRead')}
        aria-label={(read ? t('channels.markAsUnread2') : t('channels.markAsRead')) + item.title}
        className={cn('gn-icon-btn gn-row-action size-7', read && 'text-[var(--ink-muted)]')}
        onClick={() => onToggleRead(item)}>
        {read ? <Circle size={13} aria-hidden /> : <Check size={14} aria-hidden />}
      </button>
    )
  )

  return (
    <div className="absolute top-2 right-2 flex items-center gap-0.5">
      {organize && (
        <input
          type="checkbox"
          checked={selected}
          aria-label={`${t('r21.batch.selected', { count: 1 })} ${item.title}`}
          onChange={() => onToggleSelect?.()}
          className="mr-0.5 cursor-pointer"
        />
      )}
      {item.audioUrl && !organize && (
        <PodcastListenButton
          audioUrl={item.audioUrl}
          title={item.title}
          durationSec={item.audioDurationSec}
          iconOnly
          className="size-7 justify-center px-0"
        />
      )}
      {onOpenInNewTab && (
        <button type="button"
          title={t('r20.tabs.openNew')}
          aria-label={`${t('r20.tabs.openNew')} ${item.title}`}
          className="gn-icon-btn gn-row-action size-7 text-[var(--ink-subtle)]"
          onClick={() => onOpenInNewTab(item)}>
          <ExternalLink size={13} aria-hidden />
        </button>
      )}
      {renderReadToggle()}
      <button type="button" aria-label={(saved ? t('channels.cancelFavorites') : t('channels.collect')) + item.title}
        className={cn('gn-icon-btn gn-row-action size-7',
          saved && 'opacity-100 text-[var(--accent)]')}
        onClick={() => onToggleSave(item)}>
        {saved ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
      </button>
      {curation && <EditorialCurationTrigger subject={getSubject} />}
    </div>
  )
}

export const ChannelRow = memo(function ChannelRow({
  item, index, settings, active, saved, read = false, organize = false, selected = false, onToggleSelect, onSelect, onOpenInNewTab, onToggleSave, onToggleRead,
}: ChannelRowProps) {
  const { t } = useI18n()
  const editorial = useEditorialWorkspace()
  const getSubject = () => editorialArticleSubject(item, editorial, {
    openTab: onOpenInNewTab ? () => onOpenInNewTab(item) : undefined,
    read: onToggleRead ? { value: read, set: () => onToggleRead(item) } : undefined,
    bookmark: { value: saved, set: () => onToggleSave(item) },
  })
  const curation = !organize && Boolean(editorial?.curation)
  const contextMenu = !organize ? editorialTriggerProps('channel', getSubject) : undefined

  const rank = item.sourceRank && item.sourceRank > 0 ? item.sourceRank : index + 1
  const heat = heatLabel(item)
  const markers = [
    item.region === 'en' ? t('common.foreignLanguage') : '',
    item.articleCached ? t('channels.fullText') : '',
  ].filter(Boolean).join(' · ')
  const renderItemButton = () => (
    <button type="button" aria-current={active ? 'true' : undefined} {...contextMenu}
      className={cn('gn-feed-row', curation ? (item.audioUrl ? 'pr-40' : 'pr-32') : onToggleRead ? 'pr-24' : 'pr-16', read && 'gn-feed-row-read')}
      onClick={(event) => {
        if (onOpenInNewTab && (event.ctrlKey || event.metaKey)) {
          event.preventDefault()
          onOpenInNewTab(item)
          return
        }
        onSelect(item)
      }}
      onAuxClick={(event) => {
        if (event.button === 1 && onOpenInNewTab) {
          event.preventDefault()
          onOpenInNewTab(item)
        }
      }}>
      <ListTitleText text={item.title} settings={settings} />
      <span className="gn-meta mt-1 block truncate text-[var(--ink-subtle)]">
        {String(rank).padStart(2, '0')} · {formatRelativeTimeZh(item.publishedAt)}
        {heat ? ` · ${heat}` : ''}
        {markers ? ` · ${markers}` : ''}
      </span>
    </button>
  )

  return (
    <div className="group relative" data-read={read ? 'true' : undefined}>
      {renderItemButton()}
      <ChannelRowActions item={item} saved={saved} read={read} organize={organize} selected={selected}
        onToggleSelect={onToggleSelect} onOpenInNewTab={onOpenInNewTab} onToggleSave={onToggleSave}
        onToggleRead={onToggleRead} curation={curation} getSubject={getSubject} />
    </div>
  )
})
