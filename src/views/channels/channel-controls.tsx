import type { ReadStateController } from '@/lib/use-read-state'
import type { useI18n } from '@/i18n/useI18n'
import type { ChannelMode } from '@/views/channels/channel-types'
import type { ChannelEntry } from '@/lib/channel-directory'
import type { SourceItem } from '@/contracts/glassnews'
import type { ChannelEntryStatus } from '@/lib/channel-directory'
import { ArrowLeft, CheckCheck, RefreshCw, Star, StarOff } from 'lucide-react'
import { cn } from '@/lib/utils'

export function renderReadFilter({
  readState,
  unreadOnly,
  handleToggleUnreadOnly,
  t,
  unreadItemCount,
  handleMarkAllRead,
}: {
  readState: ReadStateController | undefined
  unreadOnly: boolean
  handleToggleUnreadOnly: () => void
  t: ReturnType<typeof useI18n>['t']
  unreadItemCount: number
  handleMarkAllRead: () => void
}) {
  return (
    readState && (
      <div className="flex items-center justify-between gap-1.5">
        <button
          type="button"
          aria-pressed={unreadOnly}
          onClick={handleToggleUnreadOnly}
          className={cn(
            'gn-meta cursor-pointer rounded-[var(--r-sm)] border px-2 py-0.5 transition-colors',
            unreadOnly
              ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
              : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
          )}
        >{t('channels.viewOnlyUnread')}{unreadItemCount > 0 ? ` (${unreadItemCount})` : ''}
        </button>
        <button
          type="button"
          disabled={unreadItemCount === 0}
          onClick={handleMarkAllRead}
          className="gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] px-2 py-0.5 text-[var(--ink-muted)] hover:bg-[var(--surface-tint)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <CheckCheck size={13} aria-hidden />{t('channels.allMarkedAsRead')}</button>
      </div>
    )
  )
}

export function renderChannelHeader({
  t,
  onModeChange,
  activeChannel,
  visibleItems,
  pinned,
  onTogglePinChannel,
  syncingThis,
  onRefreshChannel,
}: {
  t: ReturnType<typeof useI18n>['t']
  onModeChange: (mode: ChannelMode) => void
  activeChannel: ChannelEntry | undefined
  visibleItems: SourceItem[]
  pinned: boolean
  onTogglePinChannel: (entry: ChannelEntry) => void
  syncingThis: boolean
  onRefreshChannel: (entry: ChannelEntry) => Promise<void> | void
}) {
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" aria-label={t('channels.returnToNewsstandOverview')} title={t('channels.returnToNewsstandOverview')}
        onClick={() => onModeChange('overview')} className="gn-icon-btn size-6 shrink-0">
        <ArrowLeft size={13} aria-hidden />
      </button>
      <span className="gn-caption min-w-0 truncate font-semibold text-[var(--ink)]">
        {activeChannel?.label ?? t('common.channel')}
      </span>
      <span className="gn-meta shrink-0 font-medium tabular-nums text-[var(--ink-subtle)]">
        ({visibleItems.length})
      </span>
      {activeChannel && (
        <span className="ml-auto flex shrink-0 items-center gap-0.5">
          <button type="button" aria-pressed={pinned}
            aria-label={pinned ? t('common.unpin2', { label: activeChannel.label }) : t('channels.pin', { label: activeChannel.label })}
            title={pinned ? t('common.unpin') : t('channels.pinToFrequentlyUsed')}
            onClick={() => onTogglePinChannel(activeChannel)}
            className={cn('gn-icon-btn size-6', pinned && 'text-[var(--accent)]')}>
            {pinned ? <Star size={13} /> : <StarOff size={13} />}
          </button>
          <button type="button" aria-label={t('channels.refresh', { label: activeChannel.label })}
            title={activeChannel.feedUrl ? t('channels.refreshThisRssFeed') : t('channels.refreshTheSource')}
            disabled={syncingThis} onClick={() => void onRefreshChannel(activeChannel)}
            className="gn-icon-btn size-6">
            <RefreshCw size={13} className={syncingThis ? 'animate-spin' : undefined} />
          </button>
        </span>
      )}
    </div>
  )
}

export function renderChannelStatus({
  loadingItems,
  t,
  activeChannel,
  missingTarget,
  loadError,
  keyword,
  query,
  activeStatus,
  onModeChange,
  syncingThis,
  onRefreshChannel,
}: {
  loadingItems: boolean
  t: ReturnType<typeof useI18n>['t']
  activeChannel: ChannelEntry
  missingTarget: boolean
  loadError: string
  keyword: string
  query: string
  activeStatus: ChannelEntryStatus | undefined
  onModeChange: (mode: ChannelMode) => void
  syncingThis: boolean
  onRefreshChannel: (entry: ChannelEntry) => Promise<void> | void
}) {
  return (
    <div className="flex h-full items-center justify-center p-8 text-center">
      <div className="max-w-md space-y-3">
        <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
          {loadingItems
            ? t('channels.loading', { label: activeChannel.label })
            : missingTarget
              ? loadError || t('channels.thisEntryIsNotIn')
              : keyword
                ? t('channels.hasNoMatchingEntriesFor', { label: activeChannel.label, v1: query.trim() })
                : t('channels.thereIsNoLocalCache', { label: activeChannel.label })}
        </h1>
        <p className="gn-body text-[var(--ink-muted)]">
          {missingTarget && !loadingItems && !loadError
            ? t('channels.mayHaveBeenRemovedFrom')
            : activeStatus?.lastError
              ? t('channels.theLatestSyncFailed', { lastError: activeStatus.lastError })
              : t('channels.youCanRefreshTheSource')}
        </p>
        <div className="flex items-center justify-center gap-2 pt-2">
          <button type="button" onClick={() => onModeChange('overview')}
            className="gn-caption cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2.5 py-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)]">{t('channels.backToNewsstand')}</button>
          <button type="button" disabled={syncingThis} onClick={() => void onRefreshChannel(activeChannel)}
            className="gn-caption cursor-pointer rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5 font-medium text-[var(--accent)] disabled:opacity-60">
            {syncingThis ? t('channels.refreshing') : activeChannel.feedUrl ? t('channels.refreshThisSubscription') : t('channels.refreshTheSource')}
          </button>
        </div>
      </div>
    </div>
  )
}
