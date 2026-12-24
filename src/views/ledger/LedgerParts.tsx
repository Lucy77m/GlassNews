import { AlertCircle, Clock, PauseCircle } from 'lucide-react'
import type { CapsuleStatus } from '@/contracts/glassnews'
import { statusLabel } from '@/lib/format'
import { resolveReviewBucket } from '@/lib/review-queue'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'
import { formatMonthDayZh } from './LedgerModel'

const STATUS_BADGE_STYLE: Record<
  CapsuleStatus,
  { glyph: string; pillClass: string }
> = {
  verified_true: {
    glyph: '✓',
    pillClass:
      'border-[var(--pine-border)] bg-[var(--pine-soft)] text-[var(--pine)]',
  },
  verified_partial: {
    glyph: '~',
    pillClass:
      'border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]',
  },
  verified_reversed: {
    glyph: '✕',
    pillClass:
      'border-[var(--vermilion-border)] bg-[var(--vermilion-soft)] text-[var(--vermilion)]',
  },
  verified_unclear: {
    glyph: '?',
    pillClass:
      'border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]',
  },
  pending: {
    glyph: '•',
    pillClass:
      'border-[var(--rule)] bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
  },
}

export function StatusBadge({ status }: { status: CapsuleStatus }) {
  const style = STATUS_BADGE_STYLE[status]
  return (
    <span
      className={cn(
        'gn-meta inline-flex shrink-0 items-center gap-1 rounded-[var(--r-xs)] border px-1.5 py-0.5 font-medium leading-none',
        style.pillClass,
      )}
    >
      <span aria-hidden>{style.glyph}</span>
      <span>{statusLabel(status)}</span>
    </span>
  )
}
export function QueueUrgencyPill({
  bucket,
  snoozedUntil,
}: {
  bucket: ReturnType<typeof resolveReviewBucket>
  snoozedUntil?: string
}) {
  const { t } = useI18n()
  if (bucket === 'invalid_date') return <span className="gn-meta text-[var(--vermilion)]">{t('aiDesk.dateAnomaly')}</span>
  if (bucket === 'overdue') {
    return (
      <span className="gn-meta inline-flex shrink-0 items-center gap-1 rounded-[var(--r-xs)] border border-[var(--vermilion-border)] bg-[var(--vermilion-soft)] px-1.5 py-0.5 font-semibold leading-none text-[var(--vermilion)]">
        <AlertCircle size={14} aria-hidden />
        <span>{t('aiDesk.overdue')}</span>
      </span>
    )
  }
  if (bucket === 'due_today') {
    return (
      <span className="gn-meta inline-flex shrink-0 items-center gap-1 rounded-[var(--r-xs)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-1.5 py-0.5 font-semibold leading-none text-[var(--amber)]">
        <Clock size={14} aria-hidden />
        <span>{t('aiDesk.expiresToday')}</span>
      </span>
    )
  }
  if (bucket === 'snoozed') {
    return (
      <span className="gn-meta inline-flex shrink-0 items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-medium leading-none text-[var(--ink-muted)] tabular-nums">
        <PauseCircle size={14} aria-hidden />
        <span>{t('aiDesk.postponed')}{snoozedUntil ? t('aiDesk.to', { v0: formatMonthDayZh(snoozedUntil) }) : ''}</span>
      </span>
    )
  }
  return null
}
