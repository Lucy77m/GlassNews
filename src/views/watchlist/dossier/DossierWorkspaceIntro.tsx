import { PaneState } from '@/components/common/PaneState'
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
  return <EditorialButton ref={buttonRef} variant="primary" icon={<Plus size={14} />} onClick={onNew}>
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

export function DossierNoSelection({ collapsed, pristine, ...trigger }: NewButtonProps & { collapsed: boolean; pristine?: boolean }) {
  const { t } = useI18n()
  if (pristine) return <PaneState kind="empty" art="dossier" title={t('r40.dossiers')}
    action={!collapsed && <DossierNewButton {...trigger} />}>{t('r40.dossierHint')}</PaneState>
  return (
    <div className="flex min-h-[16rem] min-w-0 items-center justify-center">
      <div className="w-full max-w-sm space-y-4">
        <p className="gn-lead text-[var(--ink-muted)]">{t('dossier.selectPrompt')}</p>
        {!collapsed && <DossierNewButton {...trigger} />}
      </div>
    </div>
  )
}
