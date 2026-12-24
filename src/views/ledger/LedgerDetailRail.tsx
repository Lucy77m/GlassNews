import {
  CalendarClock,
  ExternalLink,
  FileText,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { RailColumn } from '@/components/common/RailColumn'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { GlassButton } from '@/components/liquid-glass'
import type { PredictionCapsule } from '@/contracts/glassnews'
import { formatDateZh, formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import type { resolveReviewBucket } from '@/lib/review-queue'
import { useI18n } from '@/i18n/useI18n'
import { StatusBadge, QueueUrgencyPill } from './LedgerParts'
import type { VerifyDraft } from './LedgerModel'
import { LedgerVerifyForm } from './LedgerVerifyForm'

export function LedgerDetailRail({
  selected,
  selectedOrdinal,
  selectedBucket,
  form,
  onFormChange,
  onCancelVerify,
  onSubmitVerify,
  onDelete,
  exportSingleCapsule,
  openVerifyForm,
  onSnooze,
  onResumeSnooze,
}: {
  selected: PredictionCapsule | null
  selectedOrdinal: number
  selectedBucket: ReturnType<typeof resolveReviewBucket> | null
  /** The open verification form of this record, if there is one. */
  form?: VerifyDraft
  onFormChange: (form: VerifyDraft) => void
  onCancelVerify: () => void
  onSubmitVerify: () => void
  onDelete: (capsule: PredictionCapsule) => void
  exportSingleCapsule: (capsule: PredictionCapsule) => Promise<void>
  openVerifyForm: (capsule: PredictionCapsule) => void
  onSnooze: (id: string, days: number) => void
  onResumeSnooze: (id: string) => void
}) {
  const { t } = useI18n()
  const renderRecordHeader = (selected: PredictionCapsule) => (
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex items-center gap-2">
        <AddToDossierButton itemKind="note" entityId={selected.id} title={selected.clusterHeadline} compact />
        <EditorialButton
          variant="secondary"
          size="md"
          icon={<FileText size={14} />}
          onClick={() => void exportSingleCapsule(selected)}
        >{t('aiDesk.exportMd')}</EditorialButton>
        <EditorialButton
          variant="danger"
          size="md"
          aria-label={t('aiDesk.deletePredictionRecords')}
          icon={<Trash2 size={14} />}
          onClick={() => onDelete(selected)}
        >{t('settings.delete')}</EditorialButton>
      </div>

      {selected.status === 'pending' ? (
        <GlassButton
          size="sm"
          material="tinted"
          pull={false}
          onClick={() => openVerifyForm(selected)}
          className="bg-[var(--accent)] text-[var(--surface)]"
        >{t('aiDesk.verificationResults')}</GlassButton>
      ) : (
        <EditorialButton
          variant="secondary"
          size="md"
          onClick={() => openVerifyForm(selected)}
        >{t('aiDesk.modificationVerification')}</EditorialButton>
      )}
    </div>
  )

  const renderVerificationDetails = (selected: PredictionCapsule) => (
    <div className="divide-y divide-[var(--rule)]">
      <section className="py-3.5 first:pt-1">
        <div className="gn-meta font-medium text-[var(--ink-subtle)]">{t('aiDesk.predictContent')}</div>
        <p className="gn-lead mt-1.5 font-semibold text-[var(--ink)]">
          {selected.claim}
        </p>
      </section>

      <section className="py-3.5">
        <div className="gn-meta font-medium text-[var(--ink-subtle)]">{t('aiDesk.verificationStandards2')}</div>
        <p className="gn-ui mt-1.5 leading-[1.6] text-[var(--ink-muted)]">
          {selected.checkCriteria}
        </p>
      </section>

      <section className="gn-caption grid grid-cols-2 gap-3 py-3.5 tabular-nums">
        <div>
          <div className="text-[var(--ink-subtle)]">{t('aiDesk.useModel')}</div>
          <div className="mt-1 font-medium text-[var(--ink)]">
            {selected.modelUsed ?? t('common.localWorkbench')}
          </div>
        </div>
        <div>
          <div className="text-[var(--ink-subtle)]">{t('aiDesk.confidenceAssessment')}</div>
          <div className="mt-1 font-medium text-[var(--ink)]">
            {selected.confidenceLabel}
          </div>
        </div>
        <div>
          <div className="text-[var(--ink-subtle)]">{t('aiDesk.expirationTime')}</div>
          <div className="mt-1 font-medium text-[var(--ink)]">
            {formatDateZh(selected.dueAt)}
          </div>
        </div>
        <div>
          <div className="text-[var(--ink-subtle)]">
            {selected.snoozedUntil
              ? t('aiDesk.postponedTo')
              : selected.verifiedAt
                ? t('aiDesk.verificationTime')
                : t('aiDesk.createdIn')}
          </div>
          <div className="mt-1 font-medium text-[var(--ink)]">
            {selected.snoozedUntil
              ? formatDateZh(selected.snoozedUntil)
              : selected.verifiedAt
                ? formatDateZh(selected.verifiedAt)
                : formatRelativeTimeZh(selected.createdAt)}
          </div>
        </div>
      </section>

      {selected.status === 'pending' && !form && (
        <section className="py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="gn-meta flex items-center gap-1.5 font-medium text-[var(--ink-muted)]">
              <CalendarClock size={14} aria-hidden />
              <span>{t('aiDesk.postponeReview')}</span>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {[1, 3, 7].map((days) => (
                <EditorialButton
                  key={days}
                  variant="secondary"
                  size="sm"
                  onClick={() => onSnooze(selected.id, days)}
                >{t('aiDesk.postpone')}{' '}{days}{' '}{t('aiDesk.sky')}</EditorialButton>
              ))}
              {selectedBucket === 'snoozed' && (
                <EditorialButton
                  variant="primary"
                  size="sm"
                  icon={<RotateCcw size={14} />}
                  onClick={() => onResumeSnooze(selected.id)}
                >{t('aiDesk.recoveryQueue')}</EditorialButton>
              )}
            </div>
          </div>
        </section>
      )}

      {selected.verificationNote && (
        <section className="py-3.5">
          <div className="gn-meta font-medium text-[var(--ink-subtle)]">{t('aiDesk.reviewResults')}</div>
          <p className="gn-prose mt-1.5 text-[var(--ink)]">
            {selected.verificationNote}
          </p>
        </section>
      )}

      {selected.missedVariables && selected.missedVariables.length > 0 && (
        <section className="py-3.5">
          <div className="gn-meta font-medium text-[var(--vermilion)]">{t('aiDesk.factorsNotConsidered')}</div>
          <ul className="gn-caption mt-1.5 space-y-1 text-[var(--ink-muted)]">
            {selected.missedVariables.map((item) => (
              <li key={item}>• {item}</li>
            ))}
          </ul>
        </section>
      )}

      {selected.evidenceUrls && selected.evidenceUrls.length > 0 && (
        <section className="py-3.5">
          <div className="gn-meta font-medium text-[var(--ink-subtle)]">{t('aiDesk.referenceEvidence')}</div>
          <div className="mt-1.5 space-y-1">
            {selected.evidenceUrls.map((url) => (
              <button
                key={url}
                type="button"
                onClick={() => void openExternalUrl(url)}
                className="gn-caption flex min-h-6 cursor-pointer items-center gap-1.5 text-[var(--accent)] hover:underline"
              >
                <span className="truncate">{url}</span>
                <ExternalLink size={14} />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  )

  return (
          <RailColumn
            ariaLabel={t('aiDesk.forecastReviewDetails')}
            header={
              selected ? (
                <div className="flex w-full items-center justify-between gap-2">
                  <h2 className="gn-ui font-semibold text-[var(--ink)] tabular-nums">{t('aiDesk.forecastRecord')}{String(selectedOrdinal).padStart(2, '0')}
                  </h2>
                  <div className="flex items-center gap-1.5">
                    {selectedBucket && (
                      <QueueUrgencyPill
                        bucket={selectedBucket}
                        snoozedUntil={selected.snoozedUntil}
                      />
                    )}
                    <StatusBadge status={selected.status} />
                  </div>
                </div>
              ) : undefined
            }
            footer={
              selected && !form ? (
                renderRecordHeader(selected)
              ) : undefined
            }
          >
            {!selected ? (
              <p className="gn-ui py-3 text-[var(--ink-muted)]">{t('aiDesk.selectAnyPredictionRecordOn')}</p>
            ) : (
              <div className="space-y-3">
                {form && <LedgerVerifyForm form={form} onChange={onFormChange} onCancel={onCancelVerify} onSubmit={onSubmitVerify} />}

                {renderVerificationDetails(selected)}
              </div>
            )}
          </RailColumn>
  )
}
