import { EditorialButton } from '@/components/common/EditorialButton'
import { PaneState } from '@/components/common/PaneState'
import type { LocalImportedDocMeta } from '@/contracts/r23'
import { useI18n } from '@/i18n/useI18n'
import { formatDateZh } from '@/lib/format'

/** 内容日期、文件日期与导入日期含义不同，分别标明。 */
export function localDocDate(doc: LocalImportedDocMeta, t: ReturnType<typeof useI18n>['t']): string {
  if (doc.publishedAt) return formatDateZh(doc.publishedAt)
  const fileDate = doc.sourceMeta?.fileDate
  return typeof fileDate === 'string'
    ? t('r35.localDocs.fileDate', { date: formatDateZh(fileDate) })
    : t('r35.localDocs.importedAt', { date: formatDateZh(doc.updatedAt) })
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${bytes} B`
}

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
