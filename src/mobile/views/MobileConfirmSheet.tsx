import { MobileModalDialog } from './MobileModalDialog'
import { cn } from '@/lib/utils'
import type { MobileTranslateFn } from './time-format'

export interface MobileConfirmSheetProps {
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  busy?: boolean
  t: MobileTranslateFn
  onConfirm: () => void
  onCancel: () => void
}

/**
 * Stage A4 W1 — unified in-app confirmation sheet replacing browser native confirms
 * in the mobile shell. No glass hosts, touch targets >= 44px, fully localized.
 */
export function MobileConfirmSheet({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  danger = false,
  busy = false,
  t,
  onConfirm,
  onCancel,
}: MobileConfirmSheetProps) {
  if (!open) return null
  return (
    <MobileModalDialog
      onDismiss={() => { if (!busy) onCancel() }}
      className="gn-mobile-dialog fixed inset-0 z-50 flex h-full w-full items-end justify-center bg-black/30 p-3 sm:items-center"
      aria-label={title}
      data-testid="mobile-confirm-sheet"
    >
      <div className="gn-mobile-card w-full max-w-sm space-y-3 bg-[var(--sheet)] p-4">
        <h2 className="text-sm font-semibold text-[var(--ink)]">{title}</h2>
        <p className="text-xs leading-relaxed text-[var(--muted)]">{message}</p>
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="gn-mobile-touch rounded-xl border border-[var(--rule-strong)] bg-[var(--canvas)] text-sm font-medium text-[var(--ink)] disabled:opacity-50"
            data-testid="mobile-confirm-cancel"
          >
            {cancelLabel ?? t('mobile.a3.common.cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={cn(
              'gn-mobile-touch rounded-xl border text-sm font-medium disabled:opacity-50',
              danger
                ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                : 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]',
            )}
            data-testid="mobile-confirm-accept"
          >
            {confirmLabel ?? t('mobile.a3.common.confirm')}
          </button>
        </div>
      </div>
    </MobileModalDialog>
  )
}
