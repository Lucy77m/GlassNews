import { useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useGuardedClose } from '@/lib/unsaved-guard'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { useI18n } from '@/i18n/useI18n'

/** A form above the settings page. Every way out asks first while `dirty` is true. */
export function SettingsDialog({ label, title, dirty, error, action, onClose, children }: {
  label: string
  title: string
  dirty: boolean
  /** A failure that belongs to no single field. */
  error?: string
  action: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const requestClose = useGuardedClose(title, dirty, onClose)
  useDialogFocus(dialogRef, requestClose)
  return (
    <dialog ref={dialogRef} open aria-modal="true" aria-label={label}
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-[var(--scrim)] p-4">
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={requestClose} className="absolute inset-0 cursor-default" />
      <div className="gn-modal-frame relative flex max-h-[86vh] w-full max-w-[640px] flex-col rounded-[var(--r-lg)] border border-[var(--rule)] bg-[var(--surface)] shadow-[var(--shadow-popover)]">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--rule)] px-6 py-4">
          <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{title}</h2>
          <EditorialButton variant="ghost" iconOnly aria-label={t('common.close')} icon={<X size={16} />} onClick={requestClose} />
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">{children}</div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--rule)] px-6 py-3">
          {error && <p role="alert" className="gn-field-error mr-auto">{error}</p>}
          <EditorialButton size="md" onClick={requestClose}>{t('common.cancel')}</EditorialButton>
          {action}
        </div>
      </div>
    </dialog>
  )
}

/** A group of on/off choices that wraps as a whole. */
export function CheckGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="gn-meta mb-1 text-[var(--ink-muted)]">{label}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">{children}</div>
    </fieldset>
  )
}

export function CheckField({ checked, disabled, onChange, children }: {
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <label className="gn-ui flex min-h-6 cursor-pointer items-center gap-2 text-[var(--ink)]">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="accent-[var(--accent)]" />
      {children}
    </label>
  )
}
