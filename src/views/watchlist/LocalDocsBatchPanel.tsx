import { Ban, CheckCircle2, FileText, X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import {
  isLocalDocBatchSuccess,
  type LocalDocBatchEntry,
  type LocalDocBatchStatus,
} from '@/lib/local-doc-batch-import'
import { cn } from '@/lib/utils'

const STATUS_KEYS: Record<LocalDocBatchStatus, I18nKey> = {
  pending: 'r37.batch.status.pending',
  importing: 'r37.batch.status.importing',
  imported: 'r37.batch.status.imported',
  updated: 'r37.batch.status.updated',
  too_large: 'r37.batch.status.too_large',
  scanned_pdf: 'r37.batch.status.scanned_pdf',
  unsupported: 'r37.batch.status.unsupported',
  failed: 'r37.batch.status.failed',
  cancelled: 'r37.batch.status.cancelled',
}

export interface LocalDocsBatchPanelProps {
  entries: LocalDocBatchEntry[]
  running: boolean
  truncated?: number
  compact?: boolean
  onCancel?: () => void
  onDismiss?: () => void
  onOpenDoc?: (docId: string, title: string) => void
}

/**
 * R37 W4：受控批量导入队列面板（无玻璃）。逐条展示真实结果，
 * 成功条目可点击直达精读；运行中可随时取消尚未开始的条目。
 */
export function LocalDocsBatchPanel({
  entries,
  running,
  truncated = 0,
  compact = false,
  onCancel,
  onDismiss,
  onOpenDoc,
}: LocalDocsBatchPanelProps) {
  const { t } = useI18n()
  if (entries.length === 0) return null
  const done = entries.filter((entry) => entry.status !== 'pending' && entry.status !== 'importing').length
  const hasActive = entries.some((entry) => entry.status === 'pending' || entry.status === 'importing')
  const hasSuccess = entries.some((entry) => isLocalDocBatchSuccess(entry.status))

  const detailOf = (entry: LocalDocBatchEntry): string => {
    if (entry.status === 'failed') {
      if (entry.error === 'empty') return t('r37.batch.errorEmpty')
      if (entry.error && entry.error !== 'failed') return entry.error
      return ''
    }
    if (entry.status === 'scanned_pdf') return t('r37.batch.errorScannedPdf')
    return ''
  }

  return (
    <section
      className={cn('gn-batch-panel rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3', compact ? 'mt-2' : 'mt-1')}
      aria-label={t('r37.batch.title')}
      data-local-doc-batch=""
      data-batch-running={running ? 'true' : 'false'}
      aria-live="polite"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <FileText size={14} className="shrink-0 text-[var(--accent)]" aria-hidden />
          <p className="gn-caption font-semibold text-[var(--ink)]">{t('r37.batch.title')}</p>
          <span className="gn-meta text-[var(--ink-muted)]" data-batch-progress="">
            {t('r37.batch.progress', { done, total: entries.length })}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {running && hasActive && onCancel && (
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<Ban size={14} />}
              onClick={onCancel}
              data-batch-cancel=""
            >
              {t('r37.batch.cancel')}
            </EditorialButton>
          )}
          {running && !hasActive && (
            <span className="gn-meta text-[var(--ink-muted)]" role="status">{t('r37.batch.cancelling')}</span>
          )}
          {!running && onDismiss && (
            <EditorialButton
              variant="ghost"
              size="sm"
              icon={<X size={14} />}
              onClick={onDismiss}
              data-batch-dismiss=""
            >
              {t('r37.batch.dismiss')}
            </EditorialButton>
          )}
        </div>
      </header>

      {truncated > 0 && (
        <p className="gn-meta mt-2 text-[var(--vermilion)]" role="status" data-batch-truncated="">
          {t('r37.batch.truncated', { count: truncated })}
        </p>
      )}

      <ul className="gn-batch-list mt-2.5 space-y-1" data-batch-list="">
        {entries.map((entry) => {
          const success = isLocalDocBatchSuccess(entry.status)
          const detail = detailOf(entry)
          const statusLabel = t(STATUS_KEYS[entry.status])
          const row = (
            <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
              <span className="min-w-0 flex-1">
                <span className="gn-caption block truncate font-medium text-[var(--ink)]">{entry.fileName}</span>
                {detail && <span className="gn-meta block text-[var(--ink-subtle)]" data-batch-detail="">{detail}</span>}
              </span>
              <span className="gn-batch-status gn-meta shrink-0" data-batch-status={entry.status}>
                {success && <CheckCircle2 size={14} aria-hidden />}
                <span>{statusLabel}</span>
              </span>
            </div>
          )
          return (
            <li
              key={entry.id}
              className="gn-batch-entry rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5"
              data-batch-entry={entry.id}
              data-batch-file={entry.fileName}
              data-batch-status={entry.status}
            >
              {success && entry.docId && onOpenDoc ? (
                <button
                  type="button"
                  className="gn-batch-open flex w-full cursor-pointer items-center text-left"
                  data-batch-open={entry.docId}
                  aria-label={t('r37.batch.entryAria', { title: entry.title || entry.fileName })}
                  onClick={() => onOpenDoc(entry.docId!, entry.title || entry.fileName)}
                >
                  {row}
                </button>
              ) : row}
            </li>
          )
        })}
      </ul>

      {hasSuccess && onOpenDoc && (
        <p className="gn-meta mt-2 text-[var(--ink-subtle)]">{t('r37.batch.openHint')}</p>
      )}
    </section>
  )
}
