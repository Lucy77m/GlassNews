import { FilterChip } from '@/components/common/FilterChip'
import { useRef, useState, type FocusEvent, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { onRovingKeyDown } from '@/lib/roving-keys'
import { usePopoverLayer } from '@/lib/use-popover-layer'

export function BriefingExportMenu({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDetailsElement>(null)
  const trigger = useRef<HTMLElement>(null)
  usePopoverLayer({ open, root, trigger, onClose: () => setOpen(false) })
  function leave(event: FocusEvent<HTMLDetailsElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false)
  }
  return (
    <details ref={root} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}
      onKeyDown={(event) => { if (open) onRovingKeyDown(event, { items: 'button' }) }} className="relative" onBlur={leave}>
      <FilterChip as="summary" ref={trigger} tabIndex={0} className="flex cursor-pointer list-none items-center gap-1"
        onClick={(event) => { event.preventDefault(); setOpen((prev) => !prev) }}>{t('modals.briefingMoreExports')}<ChevronDown size={14} aria-hidden="true" /></FilterChip>
      {/* Native buttons retain individual accessible names and tab order. */}
      <div className="absolute right-0 z-20 mt-1 grid min-w-40 gap-1 rounded-[var(--r-md)] border border-[var(--rule-strong)] bg-[var(--surface)] p-2 shadow-lg"
        role="group" aria-label={t('modals.briefingMoreExports')}>
        {children}
      </div>
    </details>
  )
}
