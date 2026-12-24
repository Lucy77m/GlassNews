import { EditorialButton } from '@/components/common/EditorialButton'
import { ContentState } from '@/components/common/ContentState'
import { retryWorkspaceSave } from '@/lib/workspace-store'
import { retrySettingsSave, useSettingsSaveStatus } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'

export function PersistenceAlert({ workspaceError }: { workspaceError?: string }) {
  const { t } = useI18n()
  const { saveStatus, saveError } = useSettingsSaveStatus()
  if (!workspaceError && saveStatus !== 'error') return null
  return (
    <div role="alert" className="gn-persistence-alert">
      <span>{workspaceError || saveError || t('common.localSaveFailedCurrentModifications')}</span>
      <button type="button" onClick={() => {
        retryWorkspaceSave()
        retrySettingsSave()
      }}>{t('common.retrySaving')}</button>
    </div>
  )
}

export function WorkspaceRecoveryView({ reason, onExport, onReset }: {
  reason: string
  onExport: () => void
  onReset: () => void
}) {
  const { t } = useI18n()
  return (
    <ContentState
      title={t('common.theWorkbenchNeedsToBe')}
      kind="error"
      action={
        <>
          <EditorialButton variant="primary" onClick={onExport}>{t('common.exportDiagnosticReport')}</EditorialButton>
          <EditorialButton variant="secondary" onClick={onReset}>{t('common.backupAndReset')}</EditorialButton>
          <EditorialButton variant="ghost" onClick={() => window.location.reload()}>{t('common.reload')}</EditorialButton>
        </>
      }
    >
      <p>{reason}</p>
      <p className="mt-2">{t('common.theOriginalArchiveRemainsPreserved')}</p>
    </ContentState>
  )
}
