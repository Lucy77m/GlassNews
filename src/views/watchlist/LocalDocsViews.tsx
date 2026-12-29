import { FileText, Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PaneState } from '@/components/common/PaneState'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import type { LocalImportedDocMeta } from '@/contracts/r23'
import { useI18n } from '@/i18n/useI18n'
import { formatDateZh } from '@/lib/format'

/** 内容日期、文件日期与导入日期含义不同，分别标明。 */
function localDocDate(doc: LocalImportedDocMeta, t: ReturnType<typeof useI18n>['t']): string {
  if (doc.publishedAt) return formatDateZh(doc.publishedAt)
  const fileDate = doc.sourceMeta?.fileDate
  return typeof fileDate === 'string'
    ? t('r35.localDocs.fileDate', { date: formatDateZh(fileDate) })
    : t('r35.localDocs.importedAt', { date: formatDateZh(doc.updatedAt) })
}

function formatBytes(bytes: number): string {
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

export function LocalDocsListContent({
  docs,
  listStatus,
  hasMore = false,
  loadingMore = false,
  filtered = false,
  onLoadMore,
  onClearFilters,
  onRetryList,
  onOpen,
  onRemove,
}: {
  docs: LocalImportedDocMeta[]
  listStatus: 'loading' | 'ready' | 'error'
  hasMore?: boolean
  loadingMore?: boolean
  filtered?: boolean
  onLoadMore?: () => void
  onClearFilters?: () => void
  onRetryList: () => void
  onOpen: (doc: LocalImportedDocMeta) => void
  onRemove: (doc: LocalImportedDocMeta) => void
}) {
  const { t } = useI18n()
  if (listStatus === 'loading') {
    return <PaneState kind="loading" title={t('common.loading')} />
  }
  if (listStatus === 'error') {
    return (
      <div data-local-doc-list-state="error">
        <PaneState
          kind="error"
          title={t('r36.localDoc.listFailedTitle')}
          action={
            <EditorialButton variant="primary" size="sm" onClick={onRetryList}>
              {t('common.retry')}
            </EditorialButton>
          }
        >
          {t('r36.localDoc.loadFailedHint')}
        </PaneState>
      </div>
    )
  }
  if (docs.length === 0) {
    return (
      <PaneState
        kind="empty"
        title={t(filtered ? 'r37.localDocs.railEmptyTitle' : 'r34.localDocs.emptyTitle')}
        action={filtered && onClearFilters
          ? <EditorialButton size="sm" onClick={onClearFilters} data-local-docs-clear-filters="">{t('r37.localDocs.clearFilters')}</EditorialButton>
          : undefined}
      >
        {t(filtered ? 'r37.localDocs.railEmptyHint' : 'r34.localDocs.emptyHint')}
      </PaneState>
    )
  }
  return (
    <div data-local-doc-list="">
    <ul className="divide-y divide-[var(--rule)] border-t border-[var(--rule)]">
      {docs.map((doc) => (
        <li key={doc.id} className="group flex items-start justify-between gap-3 py-3">
          <button
            type="button"
            data-local-doc-id={doc.id}
            onClick={() => onOpen(doc)}
            className="min-w-0 flex-1 cursor-pointer text-left"
          >
            <div className="flex items-center gap-2">
              <FileText size={14} className="shrink-0 text-[var(--accent)]" aria-hidden />
              <span className="gn-ui truncate font-semibold text-[var(--ink)] group-hover:text-[var(--accent)]">
                {doc.title}
              </span>
              <span className="gn-meta shrink-0 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-1.5 py-0.5 uppercase text-[var(--ink-muted)]">
                {doc.format}
              </span>
            </div>
            <div className="gn-meta mt-1 flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
              <span>{doc.fileName}</span>
              {doc.author && <span>· {doc.author}</span>}
              {doc.pageCount != null && <span>· {t('r34.localDocs.pages', { count: doc.pageCount })}</span>}
              <span>· {formatBytes(doc.byteSize)}</span>
              <span>· {localDocDate(doc, t)}</span>
            </div>
          </button>
          <div className="flex shrink-0 items-center gap-1">
            <AddToDossierButton
              itemKind="saved"
              entityId={doc.docUrl}
              url={doc.docUrl}
              title={doc.title}
              excerpt={doc.fileName}
              compact
            />
            <button
              type="button"
              aria-label={t('r34.localDocs.removeAria', { title: doc.title })}
              onClick={() => onRemove(doc)}
              className="gn-icon-btn size-7 shrink-0 text-[var(--ink-subtle)] hover:text-[var(--vermilion)]"
            >
              <Trash2 size={14} />
            </button>
          </div>
        </li>
      ))}
    </ul>
    {hasMore && onLoadMore && (
      <div className="flex justify-center border-t border-[var(--rule)] pt-3">
        <EditorialButton size="sm" disabled={loadingMore} onClick={onLoadMore} data-local-docs-pane-load-more="">
          {loadingMore ? t('r37.localDocs.loadingMore') : t('r37.localDocs.loadMore')}
        </EditorialButton>
      </div>
    )}
    </div>
  )
}
