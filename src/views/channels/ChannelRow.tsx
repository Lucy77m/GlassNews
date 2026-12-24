import { ListTitleText } from '@/components/common/BilingualText'
import { memo } from 'react'
import { ListRowActions } from '@/components/common/ListRowActions'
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
  const contextMenu = !organize ? editorialTriggerProps('channel', getSubject) : undefined

  const rank = item.sourceRank && item.sourceRank > 0 ? item.sourceRank : index + 1
  const heat = heatLabel(item)
  const markers = [
    item.region === 'en' ? t('common.foreignLanguage') : '',
    item.articleCached ? t('channels.fullText') : '',
    item.audioUrl ? t('r31.channels.podcast') : '',
    saved ? t('r31.channels.saved') : '',
  ].filter(Boolean).join(' · ')
  const renderItemButton = () => (
    <button type="button" aria-current={active ? 'true' : undefined} {...contextMenu}
      className={cn('gn-feed-row', organize && 'pl-9', read && 'gn-feed-row-read')}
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
      <ListTitleText text={item.title} settings={settings} className="gn-lead leading-[1.35]" />
      <span className="gn-meta mt-1 block truncate text-[var(--ink-subtle)]">
        {String(rank).padStart(2, '0')} · {formatRelativeTimeZh(item.publishedAt)}
        {heat ? ` · ${heat}` : ''}
        {markers ? ` · ${markers}` : ''}
      </span>
      {read && <span className="sr-only">{t('modals.read')}</span>}
    </button>
  )

  return (
    <div className="group relative" data-read={read ? 'true' : undefined}>
      {renderItemButton()}
      {organize ? (
        <input type="checkbox" checked={selected} onChange={() => onToggleSelect?.()}
          aria-label={`${t('r21.batch.selected', { count: 1 })} ${item.title}`}
          className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 cursor-pointer" />
      ) : (
        <ListRowActions title={item.title} read={read} getEditorialSubject={getSubject}
          onToggleRead={onToggleRead && (() => onToggleRead(item))}>
          <PodcastListenButton iconOnly audioUrl={item.audioUrl} title={item.title} durationSec={item.audioDurationSec}
            className="size-6 justify-center px-0" />
        </ListRowActions>
      )}
    </div>
  )
})
