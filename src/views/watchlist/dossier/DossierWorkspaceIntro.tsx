import type { MouseEvent, RefObject } from 'react'
import { Plus } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
import { DossierFailureNotice, type DossierFailure } from './DossierFeedback'
import { DossierCreateForm, type DossierCreateFormProps } from './DossierRail'

type NewButtonProps = {
  buttonRef: RefObject<HTMLButtonElement | null>
  onNew: (event: MouseEvent<HTMLButtonElement>) => void
}
function DossierNewButton({ buttonRef, onNew }: NewButtonProps) {
  const { t } = useI18n()
  return <EditorialButton ref={buttonRef} variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={onNew}>
    {t('dossier.newDossier')}
  </EditorialButton>
}

export function DossierCollapsedRailIntro({ form, failure, ...trigger }: NewButtonProps & {
  form: DossierCreateFormProps | null
  failure?: DossierFailure
}) {
  return (
    <>
      {form ? <DossierCreateForm {...form} /> : (
        <div className="mb-3 flex flex-wrap gap-2"><DossierNewButton {...trigger} /></div>
      )}
      {failure && <DossierFailureNotice failure={failure} />}
    </>
  )
}

export function DossierNoSelection({ collapsed, ...trigger }: NewButtonProps & { collapsed: boolean }) {
  const { t } = useI18n()
  return (
    <div className="flex min-h-[16rem] min-w-0 items-center justify-center text-center">
      <div className="w-full max-w-sm space-y-3">
        <p className="text-sm text-[var(--ink-muted)]">{t('dossier.selectPrompt')}</p>
        {!collapsed && <DossierNewButton {...trigger} />}
      </div>
    </div>
  )
}
