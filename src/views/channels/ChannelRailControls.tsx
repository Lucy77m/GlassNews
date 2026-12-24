import { TextField } from '@/components/common/Field'
import { FilterChip } from '@/components/common/FilterChip'
import { MoreActions } from '@/components/common/MoreActions'
import { OrganizeActionBar, useBatchRead } from '@/components/common/BatchTriageBar'
import type { useChannelFeed } from './useChannelFeed'
import type { useChannelOverview } from './useChannelOverview'

/** One row of list tools: search, unread, and every bulk action behind one button. */
export function ChannelRailControls({ model, feed }: {
  model: ReturnType<typeof useChannelOverview>
  feed: ReturnType<typeof useChannelFeed>
}) {
  const { t, query, setQuery, unreadOnly, organize, setOrganize, setSelectedUrls, setPinnedReadUrl, readState, onToast } = model
  const { unreadItemCount, handleToggleUnreadOnly, handleMarkAllRead, selectedKeys } = feed
  const markOlderRead = useBatchRead(onToast, () => {
    setPinnedReadUrl(null)
    void readState?.reload()
  })
  const switchOrganize = (next: boolean) => {
    setOrganize(next)
    setSelectedUrls(new Set())
  }
  return (
    <>
      <div className="flex items-center gap-2">
        <TextField type="search" labelHidden label={t('channels.quickFilterOfKeywordsIn')} className="min-w-0 flex-1"
          placeholder={t('channels.quickFilterWithinTheChannel')} value={query} onChange={setQuery} />
        {readState && (
          <FilterChip className="shrink-0 whitespace-nowrap" pressed={unreadOnly} onClick={handleToggleUnreadOnly}>
            {t('channels.viewOnlyUnread')}{unreadItemCount > 0 ? ` ${unreadItemCount}` : ''}
          </FilterChip>
        )}
        <MoreActions label={t('r31.channels.listActions')}>
          {readState && <button type="button" disabled={unreadItemCount === 0} onClick={handleMarkAllRead}>{t('channels.allMarkedAsRead')}</button>}
          <button type="button" onClick={() => void markOlderRead('older_than_24h')}>{t('r21.batch.markOlder24h')}</button>
          <button type="button" onClick={() => void markOlderRead('older_than_7d')}>{t('r21.batch.markOlder7d')}</button>
          <button type="button" aria-pressed={organize} onClick={() => switchOrganize(!organize)}>
            {organize ? t('r21.batch.exitOrganize') : t('r21.batch.organize')}
          </button>
        </MoreActions>
      </div>
      {organize && (
        <OrganizeActionBar selectedKeys={selectedKeys} onToast={onToast}
          onDone={() => {
            setSelectedUrls(new Set())
            void readState?.reload()
          }} onExit={() => switchOrganize(false)} />
      )}
    </>
  )
}
