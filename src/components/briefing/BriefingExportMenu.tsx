import type { FocusEvent, KeyboardEvent, ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'

export function BriefingExportMenu({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  function leave(event: FocusEvent<HTMLDetailsElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) event.currentTarget.open = false
  }
  function escape(event: KeyboardEvent<HTMLDetailsElement>) {
    if (event.key !== 'Escape' || !event.currentTarget.open) return
    event.stopPropagation()
    event.currentTarget.open = false
    event.currentTarget.querySelector('summary')?.focus()
  }
  return (
    <details className="relative" onBlur={leave} onKeyDown={escape}>
      <summary tabIndex={0} className="gn-filter-pill flex cursor-pointer list-none items-center gap-1">{t('modals.briefingMoreExports')}<ChevronDown size={12} aria-hidden="true" /></summary>
      {/* Native buttons retain individual accessible names and tab order. */}
      <div className="absolute right-0 z-20 mt-1 grid min-w-40 gap-1 rounded-[var(--r-md)] border border-[var(--rule-strong)] bg-[var(--surface)] p-2 shadow-lg"
        role="group" aria-label={t('modals.briefingMoreExports')}>
        {children}
      </div>
    </details>
  )
}
