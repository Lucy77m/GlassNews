import { Trash2 } from 'lucide-react'
import { ListState, PaneState } from '@/components/common/PaneState'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { ReadingHistoryEntry } from '@/contracts/r23'
import { useI18n } from '@/i18n/useI18n'
import { formatRelativeTimeZh } from '@/lib/format'

interface ReadingHistoryEntriesProps {
  onGoRealtime?: () => void
  items: ReadingHistoryEntry[]
  loading: boolean
  unavailable: boolean
  loadError: string
  /** The search box holds text, so an empty list does not mean an empty history. */
  filtered: boolean
  onClearFilter: () => void
  onRetry: () => void
  onOpen: (entry: ReadingHistoryEntry) => void
  onRemove: (entry: ReadingHistoryEntry) => Promise<void>
}

export function ReadingHistoryEntries({
  onGoRealtime,
  items, loading, unavailable, loadError, filtered, onClearFilter, onRetry, onOpen, onRemove,
}: ReadingHistoryEntriesProps) {
  const { t } = useI18n()
  return (
    unavailable ? (
      <ListState kind="empty" title={t('r23.history.unavailable')} />
    ) : loading && items.length === 0 ? (
      <ListState kind="loading" title={t('common.loading')} />
    ) : loadError && items.length === 0 ? (
      <ListState kind="error" title={t('r31.watchlist.historyFailed')}
        action={<EditorialButton onClick={onRetry}>{t('common.retry')}</EditorialButton>}>{loadError}</ListState>
    ) : items.length === 0 && filtered ? (
      <ListState kind="empty" title={t('r31.watchlist.historyNoMatch')}
        action={<EditorialButton onClick={onClearFilter}>{t('pulse.clearFilters')}</EditorialButton>} />
    ) : items.length === 0 ? (
      <PaneState kind="empty" art="history" title={t('r23.history.empty')}
        action={onGoRealtime && <EditorialButton variant="primary" onClick={onGoRealtime}>{t('watchlist.goToRealTimeHot')}</EditorialButton>}>
        {t('r23.history.emptyDesc')}
      </PaneState>
    ) : (
      <HistoryRows items={items} onOpen={onOpen} onRemove={onRemove} />
    )
  )
}

function HistoryRows({ items, onOpen, onRemove }: Pick<ReadingHistoryEntriesProps, 'items' | 'onOpen' | 'onRemove'>) {
  const { t } = useI18n()
  return (
    <ul className="divide-y divide-[var(--rule)]">
      {items.map((entry) => {
        const percent = Math.round(Math.max(0, Math.min(1, entry.progressRatio)) * 100)
        return (
          <li
            key={entry.normalizedUrl}
            className="flex items-start gap-2 py-2.5"
          >
            <button
              type="button"
              title={t('r23.history.openEntry')}
              onClick={() => onOpen(entry)}
              className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-1 text-left"
            >
              <span className="gn-lead line-clamp-2 font-semibold text-[var(--ink)]">{entry.title}</span>
              <span className="gn-meta flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[var(--ink-muted)]">
                <span>{entry.sourceLabel || entry.platform}</span>
                <span>{formatRelativeTimeZh(entry.lastReadAt)}</span>
                <span>{t('r23.history.visitCount', { count: entry.visitCount })}</span>
                <span>{t('r23.history.progressLabel', { percent })}</span>
              </span>
              <span className="gn-reading-progress-track mt-1 w-full" aria-hidden="true">
                <span
                  className="gn-reading-progress-fill block"
                  style={{ transform: `scaleX(${Math.max(0, Math.min(1, entry.progressRatio))})` }}
                />
              </span>
            </button>
            <EditorialButton
              type="button"
              variant="icon" className="size-7 shrink-0"
              aria-label={t('r23.history.removeEntry') + ' ' + entry.title}
              title={t('r23.history.removeEntry')}
              onClick={() => void onRemove(entry)}
            >
              <Trash2 size={14} aria-hidden />
            </EditorialButton>
          </li>
        )
      })}
    </ul>
  )
}
