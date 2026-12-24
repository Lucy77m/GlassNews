import { useId, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileText, Save, ShieldCheck } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import type { DossierEvidencePacket, DossierPlatform, SelfCheckReport, TopicDossier } from '@/contracts/dossier'
import { buildCreatorBrief } from '@/lib/creator-briefs'
import { runDossierSelfCheck } from '@/lib/dossier-self-check'
import { useI18n } from '@/i18n/useI18n'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useUnsavedDraft } from '@/lib/unsaved-drafts'
import { DossierAiReview } from './DossierAiReview'
import { DossierEmpty, DossierFailureNotice, DossierProgress, type DossierFailure } from './DossierFeedback'
import { expectDossierValue, requireDossierBridge, useDossierAction } from './use-dossier-action'
import { useDossierReviewAi } from './use-dossier-review-ai'

interface DossierCheckPanelProps {
  packet: DossierEvidencePacket
  platform: DossierPlatform
  onSavedDraft: (saved: TopicDossier) => void
  onToast?: ToastFn
  onMaterials: () => void
}

interface DraftEditorProps {
  draft: string
  hasMaterial: boolean
  canCheck: boolean
  readOnly: boolean
  saving: boolean
  canSave: boolean
  failure?: DossierFailure
  onRevise: (text: string) => void
  onFill: () => void
  onCheck: () => void
  onSave: () => void
  onMaterials: () => void
}

function DraftEditor({
  draft, hasMaterial, canCheck, readOnly, saving, canSave, failure, onRevise, onFill, onCheck, onSave, onMaterials,
}: DraftEditorProps) {
  const { t } = useI18n()
  const id = useId()
  return (
    <div className="min-w-0 space-y-2" aria-busy={saving}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="min-w-0 text-xs font-medium text-[var(--ink-muted)] [overflow-wrap:anywhere]">
          {t('dossier.draftEditorLabel')}{canSave && ' · ' + t('r31.watchlist.unsaved')}
        </label>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <EditorialButton icon={<FileText className="h-3.5 w-3.5" />} disabled={!hasMaterial || saving || readOnly}
            onClick={onFill}>{t('dossier.fillFromBrief')}</EditorialButton>
          <EditorialButton icon={<Save className="h-3.5 w-3.5" />} disabled={!canSave}
            onClick={onSave}>{t('dossier.saveDraft')}</EditorialButton>
          <EditorialButton variant="primary" icon={<ShieldCheck className="h-3.5 w-3.5" />} disabled={!canCheck}
            onClick={onCheck}>{t('dossier.runSelfCheck')}</EditorialButton>
        </div>
      </div>
      <textarea
        id={id} value={draft} readOnly={readOnly} maxLength={100000}
        onChange={(event) => onRevise(event.target.value)} rows={10}
        placeholder={t('dossier.draftPlaceholder')}
        className="gn-field-control gn-field-area"
      />
      {saving && <DossierProgress>{t('common.loading')}</DossierProgress>}
      {failure && <DossierFailureNotice failure={failure} />}
      {!canCheck && <DossierEmpty testId="dossier-empty-check" action={!hasMaterial ? <EditorialButton onClick={onMaterials}>{t('dossier.materialsTab')}</EditorialButton> : undefined}>
        {t('dossier.emptyCheck')}
      </DossierEmpty>}
    </div>
  )
}

function CheckReport({ report }: { report: SelfCheckReport }) {
  const { t } = useI18n()
  return (
    <div role="status" className="min-w-0 rounded-[var(--radius-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-3">
      <div className="flex items-start gap-2 text-xs font-medium text-[var(--ink)]">
        {report.passed ? <CheckCircle2 aria-hidden className="h-4 w-4 shrink-0 text-[var(--pine)]" />
          : <AlertTriangle aria-hidden className="h-4 w-4 shrink-0 text-[var(--amber)]" />}
        <span className="min-w-0 [overflow-wrap:anywhere]">{t(report.passed ? 'dossier.selfCheckPassed' : 'dossier.selfCheckFailed')}{' (' + report.errorCount + 'E / ' + report.warnCount + 'W)'}</span>
      </div>
      {report.issues.length > 0 && (
        <ul className="mt-2 space-y-1.5 text-xs text-[var(--ink-muted)]">
          {report.issues.map((issue) => (
            <li key={issue.id} className="min-w-0 rounded-[var(--radius-sm)] border border-[var(--rule)] bg-[var(--paper)] px-2.5 py-1.5 [overflow-wrap:anywhere]">
              <span className="mr-1.5 font-mono text-xs uppercase text-[var(--ink-muted)]">[{issue.severity}]{issue.lineNumber ? ' L' + issue.lineNumber : ''}</span>
              <span>{issue.message}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function DossierCheckPanel({ packet, platform, onSavedDraft, onToast, onMaterials }: DossierCheckPanelProps) {
  const { t } = useI18n()
  const [check, setCheck] = useState<{ draft: string; packet: DossierEvidencePacket; report: SelfCheckReport } | null>(null)
  const { id, draftMarkdown } = packet.dossier
  // Switching tab or dossier unmounts this editor; the text waits for the reader to come back.
  const unsaved = useUnsavedDraft('dossier:' + id, draftMarkdown)
  const draft = unsaved.value
  const report = check?.draft === draft && check.packet === packet ? check.report : null
  const canCheck = Boolean(draft.trim())
  const hasMaterial = packet.items.length > 0
  const save = useDossierAction(id, t('dossier.draftFailed'))
  const review = useDossierReviewAi(id, platform, draft, hasMaterial)

  function revise(text: string) {
    unsaved.set(text)
    save.clear()
    review.clear()
  }
  function handleSaveDraft() {
    void save.run(async () => expectDossierValue(await requireDossierBridge().update(id, { draftMarkdown: draft })), () => {
      unsaved.settle(draft)
      onToast?.(t('dossier.savedSuccess'), 'success')
    }, onSavedDraft)
  }

  return (
    <div className="min-w-0 space-y-4">
      <DraftEditor draft={draft} canCheck={canCheck} hasMaterial={hasMaterial} readOnly={review.busy}
        saving={save.busy} canSave={!save.busy && draft !== draftMarkdown} failure={save.failure}
        onRevise={revise} onFill={() => revise(buildCreatorBrief(packet, platform).content)}
        onCheck={() => setCheck({ draft, packet, report: runDossierSelfCheck(draft, packet) })}
        onSave={handleSaveDraft} onMaterials={onMaterials} />
      {report && <CheckReport report={report} />}
      <DossierAiReview review={review} canCheck={canCheck} hasMaterial={hasMaterial} onApply={revise} />
    </div>
  )
}
