import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { AlertTriangle, Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { DossierEvidencePacket, DossierStatus } from '@/contracts/dossier'
import { useI18n } from '@/i18n/useI18n'
import { DOSSIER_STATUSES, dossierStatusLabel } from './dossier-labels'

interface DossierHeaderBarProps {
  packet: DossierEvidencePacket
  headingRef: RefObject<HTMLHeadingElement | null>
  busy: boolean
  onStatus: (status: DossierStatus) => void
  onDelete: () => void
  onCancelDelete: () => void
}

export function DossierHeaderBar({ packet, headingRef, busy, onStatus, onDelete, onCancelDelete }: DossierHeaderBarProps) {
  const { t } = useI18n()
  const [confirming, setConfirming] = useState(false)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  useLayoutEffect(() => {
    if (confirming) cancelRef.current?.focus()
    else if (returnFocus.current) triggerRef.current?.focus()
    returnFocus.current = false
  }, [confirming])

  const cancel = () => {
    onCancelDelete()
    returnFocus.current = true
    setConfirming(false)
  }
  return (
    <>
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3 border-b border-[var(--hairline)] pb-4">
        <div className="min-w-0 flex-[1_1_12rem]">
          <h2 ref={headingRef} tabIndex={-1} className="font-serif text-xl font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">
            {packet.dossier.title}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]" aria-label={t('dossier.evidenceSummary')}>
            <span>{t('dossier.sourceCount')} {packet.sources.length}</span>
            <span>{t('dossier.highlightCount')} {packet.highlights.length}</span>
            <span>{t('dossier.noteCount')} {packet.notes.length}</span>
            {packet.reprintCollapsedCount > 0 && (
              <span>{t('dossier.reprintCollapsed')} {packet.reprintCollapsedCount}</span>
            )}
          </div>
        </div>
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <select
            aria-label={t('dossier.editStatus')}
            value={packet.dossier.status}
            disabled={busy}
            onChange={(event) => onStatus(event.target.value as DossierStatus)}
            className="max-w-full rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper-soft)] px-2 py-1 text-xs text-[var(--ink)]"
          >
            {DOSSIER_STATUSES.map((status) =>
              <option key={status} value={status}>{dossierStatusLabel(t, status)}</option>,
            )}
          </select>
          {confirming ? (
            <div className="flex min-w-0 flex-wrap items-center gap-1" onKeyDown={(event) => {
              if (event.key === 'Escape' && !busy && !event.nativeEvent.isComposing) {
                event.preventDefault()
                event.stopPropagation()
                cancel()
              }
            }}>
              <EditorialButton size="sm" variant="danger" disabled={busy} onClick={onDelete}>{t('dossier.deleteConfirm')}</EditorialButton>
              <EditorialButton ref={cancelRef} size="sm" variant="ghost" disabled={busy} onClick={cancel}>{t('dossier.cancel')}</EditorialButton>
            </div>
          ) : (
            <EditorialButton ref={triggerRef} size="sm" variant="ghost" iconOnly disabled={busy}
              aria-label={t('dossier.delete')} title={t('dossier.delete')}
              icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setConfirming(true)} />
          )}
        </div>
      </div>
      {packet.hasUnverifiedOrDebunked && (
        <div className="mt-3 flex min-w-0 items-start gap-2 rounded-[var(--radius-md)] border border-[var(--tone-warning)]/40 bg-[var(--tone-warning)]/10 px-3 py-2 text-xs text-[var(--ink)]">
          <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-[var(--tone-warning)]" />
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <div className="font-medium">{t('dossier.rumorWarningTitle')}</div>
            <div className="mt-0.5 text-[var(--ink-secondary)]">{packet.disclaimer}</div>
          </div>
        </div>
      )}
    </>
  )
}
