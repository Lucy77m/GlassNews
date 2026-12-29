import type { ChannelMode } from '@/views/channels/channel-types'
import type { ChannelEntry, ChannelEntryStatus } from '@/lib/channel-directory'
import { ArrowLeft, RefreshCw, Star, StarOff } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PaneState } from '@/components/common/PaneState'
import { useI18n } from '@/i18n/useI18n'
import { useOnline } from '@/lib/use-online'
import { cn } from '@/lib/utils'

export function ChannelHeader({ activeChannel, count, pinned, syncing, onModeChange, onTogglePin, onRefresh }: {
  activeChannel?: ChannelEntry
  count: number
  pinned: boolean
  syncing: boolean
  onModeChange: (mode: ChannelMode) => void
  onTogglePin: (entry: ChannelEntry) => void
  onRefresh: () => void
}) {
  const { t } = useI18n()
  return (
    <div className="flex items-center gap-1">
      <EditorialButton type="button" aria-label={t('channels.returnToNewsstandOverview')} title={t('channels.returnToNewsstandOverview')}
        onClick={() => onModeChange('overview')} variant="icon" className="size-6 shrink-0">
        <ArrowLeft size={14} aria-hidden />
      </EditorialButton>
      <span className="gn-ui min-w-0 truncate font-semibold text-[var(--ink)]" title={activeChannel?.label}>
        {activeChannel?.label ?? t('common.channel')}
      </span>
      <span className="gn-meta shrink-0 tabular-nums text-[var(--ink-subtle)]">{count}</span>
      {activeChannel && (
        <span className="ml-auto flex shrink-0 items-center gap-1">
          <EditorialButton type="button" aria-pressed={pinned}
            aria-label={pinned ? t('common.unpin2', { label: activeChannel.label }) : t('channels.pin', { label: activeChannel.label })}
            title={pinned ? t('common.unpin') : t('channels.pinToFrequentlyUsed')}
            onClick={() => onTogglePin(activeChannel)}
            variant="icon" className={cn(' size-6', pinned && 'text-[var(--accent)]')}>
            {pinned ? <Star size={14} aria-hidden /> : <StarOff size={14} aria-hidden />}
          </EditorialButton>
          <EditorialButton type="button" aria-label={t('channels.refresh', { label: activeChannel.label })}
            title={activeChannel.feedUrl ? t('channels.refreshThisRssFeed') : t('channels.refreshTheSource')}
            disabled={syncing} onClick={onRefresh} variant="icon" className="size-6">
            <RefreshCw size={14} aria-hidden className={syncing ? 'animate-spin' : undefined} />
          </EditorialButton>
        </span>
      )}
    </div>
  )
}

export type ChannelStatusProps = {
  activeChannel: ChannelEntry
  status?: ChannelEntryStatus
  loading: boolean
  syncing: boolean
  /** The requested article is not in this channel. */
  missingTarget: boolean
  loadError: string
  /** What the reader typed into the list search, if that is what emptied the list. */
  keyword: string
  unreadOnly: boolean
  hasItems: boolean
  onBack: () => void
  onRefresh: () => void
  onRetryRead?: () => void
  onClearKeyword: () => void
  onShowAll: () => void
}

/** The reading pane while no article is open: why, and what to do next. */
export function ChannelStatus({
  activeChannel, status, loading, syncing, missingTarget, loadError, keyword, unreadOnly, hasItems,
  onBack, onRefresh, onRetryRead, onClearKeyword, onShowAll,
}: ChannelStatusProps) {
  const { t } = useI18n()
  const online = useOnline()
  const label = activeChannel.label
  const back = <EditorialButton size="md" onClick={onBack}>{t('channels.backToNewsstand')}</EditorialButton>
  const refresh = (text: string) => (
    <EditorialButton variant="primary" size="md" disabled={syncing} onClick={onRefresh}>
      {syncing ? t('channels.refreshing') : text}
    </EditorialButton>
  )
  const refreshSource = refresh(activeChannel.feedUrl ? t('channels.refreshThisSubscription') : t('channels.refreshTheSource'))

  if (loading) return <PaneState kind="loading" title={t('channels.loading', { label })} />
  if (loadError) {
    return <PaneState kind="error" title={loadError} action={<>
      <EditorialButton variant="primary" size="md" onClick={onRetryRead ?? onRefresh}>{t('common.retry')}</EditorialButton>{back}
    </>}>{t('r31.state.localReadHint')}</PaneState>
  }
  if (missingTarget) {
    return <PaneState kind="empty" title={t('channels.thisEntryIsNotIn')} action={<>{refreshSource}{back}</>}>
      {t('channels.mayHaveBeenRemovedFrom')}
    </PaneState>
  }
  if (hasItems && keyword) {
    return <PaneState kind="empty" title={t('channels.hasNoMatchingEntriesFor', { label, v1: keyword })}
      action={<EditorialButton variant="primary" size="md" onClick={onClearKeyword}>{t('pulse.clearFilters')}</EditorialButton>} />
  }
  if (hasItems && unreadOnly) {
    return <PaneState kind="empty" title={t('channels.allMessagesInTheCurrent')}
      action={<EditorialButton variant="primary" size="md" onClick={onShowAll}>{t('r31.channels.showAll')}</EditorialButton>} />
  }
  if (!online) {
    return <PaneState kind="offline" title={t('r31.state.offlineTitle')} action={<>{refresh(t('common.retry'))}{back}</>}>
      {t('r31.state.offlineEmpty')}
    </PaneState>
  }
  if (status?.lastError) {
    return <PaneState kind="error" title={t('channels.theLatestSyncFailed2')} action={<>{refresh(t('common.retry'))}{back}</>}>
      {status.lastError}
    </PaneState>
  }
  return <PaneState kind="empty" title={t('channels.thereIsNoLocalCache', { label })} action={<>{refreshSource}{back}</>}>
    {t('channels.youCanRefreshTheSource')}
  </PaneState>
}
