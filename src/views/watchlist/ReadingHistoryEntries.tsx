import { BookOpen, Clock, RefreshCw, Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { ReadingHistoryEntry } from '@/contracts/r23'
import { useI18n } from '@/i18n/useI18n'
import { formatRelativeTimeZh } from '@/lib/format'

interface ReadingHistoryEntriesProps {
  items: ReadingHistoryEntry[]
  loading: boolean
  unavailable: boolean
  loadError: string
  onRetry: () => void
  onOpen: (entry: ReadingHistoryEntry) => void
  onRemove: (entry: ReadingHistoryEntry) => Promise<void>
}

export function ReadingHistoryEntries({
  items, loading, unavailable, loadError, onRetry, onOpen, onRemove,
}: ReadingHistoryEntriesProps) {
  const { t } = useI18n()
  return (
    unavailable ? (
      <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-5 text-center">
        <p className="gn-caption text-[var(--ink)]">{t('r23.history.unavailable')}</p>
      </div>
    ) : loading && items.length === 0 ? (
      <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-4 text-center text-[var(--ink-subtle)]">
        {t('common.loading')}
      </p>
    ) : loadError && items.length === 0 ? (
      <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-5 text-center">
        <p role="alert" className="gn-caption text-[var(--ink)]">{loadError}</p>
        <div className="mt-2 flex justify-center">
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<RefreshCw size={13} />}
            onClick={onRetry}
          >
            {t('common.retry')}
          </EditorialButton>
        </div>
      </div>
    ) : items.length === 0 ? (
      <div className="space-y-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-8 text-center">
        <p className="font-editorial gn-subtitle font-semibold text-[var(--ink)]">{t('r23.history.empty')}</p>
        <p className="gn-meta text-[var(--ink-muted)]">{t('r23.history.emptyDesc')}</p>
      </div>
    ) : (
      <ul className="space-y-1.5">
        {items.map((entry) => {
          const percent = Math.round(Math.max(0, Math.min(1, entry.progressRatio)) * 100)
          return (
            <li
              key={entry.normalizedUrl}
              className="flex items-start gap-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2.5"
            >
              <button
                type="button"
                aria-label={t('r23.history.openEntry')}
                onClick={() => onOpen(entry)}
                className="flex min-w-0 flex-1 flex-col items-start gap-1 text-left"
              >
                <span className="gn-ui line-clamp-2 font-semibold text-[var(--ink)]">{entry.title}</span>
                <span className="gn-meta flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[var(--ink-muted)]">
                  <span>{entry.sourceLabel || entry.platform}</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock size={11} aria-hidden />
                    {formatRelativeTimeZh(entry.lastReadAt)}
                  </span>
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
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  className="gn-icon-btn size-7"
                  aria-label={t('r23.history.openEntry')}
                  title={t('r23.history.openEntry')}
                  onClick={() => onOpen(entry)}
                >
                  <BookOpen size={14} aria-hidden />
                </button>
                <button
                  type="button"
                  className="gn-icon-btn size-7"
                  aria-label={t('r23.history.removeEntry')}
                  title={t('r23.history.removeEntry')}
                  onClick={() => void onRemove(entry)}
                >
                  <Trash2 size={14} aria-hidden />
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    )
  )
}
