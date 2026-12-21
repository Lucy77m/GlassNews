import type { ReactNode, RefObject } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'

export type DossierFailure = { message: string; retry: () => void }

export function DossierFailureNotice({ failure, retryRef }: {
  failure: DossierFailure
  retryRef?: RefObject<HTMLButtonElement | null>
}) {
  const { t } = useI18n()
  return (
    <div role="alert" className="flex min-w-0 flex-wrap items-center gap-2 rounded-[var(--radius-md)] border border-[var(--tone-danger)]/35 p-2.5 text-xs text-[var(--tone-danger)]">
      <span className="min-w-0 flex-auto [overflow-wrap:anywhere]">{failure.message}</span>
      <EditorialButton ref={retryRef} size="sm" onClick={failure.retry}>{t('common.retry')}</EditorialButton>
    </div>
  )
}

export function DossierProgress({ children }: { children: ReactNode }) {
  return <p role="status" className="min-w-0 py-2 text-xs text-[var(--ink-muted)]">{children}</p>
}

export function DossierEmpty({ testId, children, action }: { testId: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div data-testid={testId} className="min-w-0 space-y-2 rounded-[var(--radius-md)] border border-dashed border-[var(--hairline)] p-4 text-sm leading-relaxed text-[var(--ink-muted)]">
      <p className="[overflow-wrap:anywhere]">{children}</p>
      {action}
    </div>
  )
}
