import { EditorialButton } from '@/components/common/EditorialButton'
import { PaneState } from '@/components/common/PaneState'
import { useI18n } from '@/i18n/useI18n'

export function LocalDocStatusView({
  status,
  onRetry,
  onBack,
}: {
  status: 'loading' | 'missing' | 'error'
  onRetry: () => void
  onBack: () => void
}) {
  const { t } = useI18n()
  if (status === 'loading') {
    return (
      <div className="min-h-0 flex-1" data-local-doc-state="loading">
        <PaneState kind="loading" title={t('common.loading')} />
      </div>
    )
  }
  if (status === 'missing') {
    return (
      <div className="min-h-0 flex-1" data-local-doc-state="missing">
        <PaneState
          kind="error"
          title={t('r36.localDoc.missingTitle')}
          action={
            <EditorialButton variant="primary" size="sm" onClick={onBack}>
              {t('r36.localDoc.backToList')}
            </EditorialButton>
          }
        >
          {t('r36.localDoc.missingHint')}
        </PaneState>
      </div>
    )
  }
  return (
    <div className="min-h-0 flex-1" data-local-doc-state="error">
      <PaneState
        kind="error"
        title={t('r36.localDoc.loadFailedTitle')}
        action={
          <>
            <EditorialButton variant="primary" size="sm" onClick={onRetry}>
              {t('common.retry')}
            </EditorialButton>
            <EditorialButton size="sm" onClick={onBack}>
              {t('r36.localDoc.backToList')}
            </EditorialButton>
          </>
        }
      >
        {t('r36.localDoc.loadFailedHint')}
      </PaneState>
    </div>
  )
}

export function LocalDocsEmpty({ onImport }: { onImport: () => void }) {
  const { t } = useI18n()
  return <PaneState kind="empty" art="documents" title={t('r34.localDocs.emptyTitle')}
    action={<EditorialButton variant="primary" onClick={onImport}>{t('r23.capture.importLocalDoc')}</EditorialButton>}>
    {t('r34.localDocs.emptyHint')}
  </PaneState>
}
