import { CheckCheck, MessageSquareWarning } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { MobileHotSort } from './MobileHotTab'
import type { MobileTranslateFn } from './time-format'

interface MobileHotControlsProps {
  hideUnverifiedRumorsInFeed: boolean
  itemCount: number
  mutedCount: number
  sortBy: MobileHotSort
  unreadOnly: boolean
  t: MobileTranslateFn
  onOpenRumorDesk: () => void
  onToggleHideRumors: () => void
  onSetSortBy: (sort: MobileHotSort) => void
  onToggleUnreadOnly: () => void
  onMarkReadByScope: (scope: 'older-24h' | 'all') => void
}

const SORTS: Array<{ id: MobileHotSort; key: Parameters<MobileTranslateFn>[0] }> = [
  { id: 'heat', key: 'mobile.hot.sortHeat' },
  { id: 'latest', key: 'mobile.hot.sortLatest' },
  { id: 'gap', key: 'mobile.hot.sortGap' },
]

/** Stage A4 W6 — rumor desk entry, count/sort switcher and read-scope bulk actions. */
export function MobileHotControls({
  hideUnverifiedRumorsInFeed,
  itemCount,
  mutedCount,
  sortBy,
  unreadOnly,
  t,
  onOpenRumorDesk,
  onToggleHideRumors,
  onSetSortBy,
  onToggleUnreadOnly,
  onMarkReadByScope,
}: MobileHotControlsProps) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenRumorDesk}
          className="gn-mobile-touch gn-mobile-capsule gap-1.5"
          data-testid="mobile-open-rumor-desk"
        >
          <MessageSquareWarning className="h-3.5 w-3.5" />
          {t('mobile.a3.rumorDesk.title')}
        </button>
        <button
          type="button"
          onClick={onToggleHideRumors}
          className="gn-mobile-touch gn-mobile-capsule gap-1.5"
          data-testid="mobile-toggle-hide-rumors"
        >
          {hideUnverifiedRumorsInFeed ? t('mobile.a3.rumor.show') : t('mobile.a3.rumor.hide')}
        </button>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
            <span>{t('mobile.channels.itemsCount', { count: itemCount })}</span>
            {mutedCount > 0 ? (
              <span data-testid="mobile-muted-count">
                · {t('mobile.a2.hot.mutedCount', { count: mutedCount })}
              </span>
            ) : null}
          </div>
          <div className="flex gap-1">
            {SORTS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onSetSortBy(s.id)}
                className={cn(
                  'gn-mobile-touch rounded-full border px-3 text-xs',
                  sortBy === s.id
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                    : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--muted)]',
                )}
              >
                {t(s.key)}
              </button>
            ))}
          </div>
        </div>

        <div className="gn-mobile-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            aria-pressed={unreadOnly}
            onClick={onToggleUnreadOnly}
            className={cn(
              'gn-mobile-touch shrink-0 rounded-full border px-3 text-xs font-medium',
              unreadOnly
                ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--ink)]',
            )}
            data-testid="mobile-unread-only-btn"
          >
            {t('mobile.a2.hot.unreadOnly')}
          </button>
          <button
            type="button"
            onClick={() => onMarkReadByScope('older-24h')}
            className="gn-mobile-touch inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--rule)] bg-[var(--sheet)] px-3 text-xs text-[var(--muted)]"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>{t('mobile.a2.hot.markOlder24h')}</span>
          </button>
          <button
            type="button"
            onClick={() => onMarkReadByScope('all')}
            className="gn-mobile-touch inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--rule)] bg-[var(--sheet)] px-3 text-xs text-[var(--muted)]"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>{t('mobile.a2.hot.markAllRead')}</span>
          </button>
        </div>
      </div>
    </>
  )
}
