import { Badge } from '@/components/common/Badge'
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
    <Badge
      className={cn(
        'gn-meta inline-flex shrink-0 items-center gap-1  border px-1.5 py-0.5 font-medium leading-none',
        style.pillClass,
      )}
    >
      <span aria-hidden>{style.glyph}</span>
      <span>{statusLabel(status)}</span>
    </Badge>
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
      <Badge tone="danger" className="shrink-0 font-semibold leading-none">
        <AlertCircle size={14} aria-hidden />
        <span>{t('aiDesk.overdue')}</span>
      </Badge>
    )
  }
  if (bucket === 'due_today') {
    return (
      <Badge tone="warning" className="shrink-0 font-semibold leading-none">
        <Clock size={14} aria-hidden />
        <span>{t('aiDesk.expiresToday')}</span>
      </Badge>
    )
  }
  if (bucket === 'snoozed') {
    return (
      <Badge className="shrink-0 border-[var(--rule)] bg-[var(--surface-subtle)] leading-none text-[var(--ink-muted)] tabular-nums">
        <PauseCircle size={14} aria-hidden />
        <span>{t('aiDesk.postponed')}{snoozedUntil ? t('aiDesk.to', { v0: formatMonthDayZh(snoozedUntil) }) : ''}</span>
      </Badge>
    )
  }
  return null
}
