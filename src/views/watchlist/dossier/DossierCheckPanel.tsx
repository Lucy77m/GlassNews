import { useId, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileText, Save, ShieldCheck, Sparkles, Square } from 'lucide-react'
import type {
  DossierAiFactCheckPayload, DossierAiOutlinePayload, DossierEvidencePacket, DossierPlatform,
  SelfCheckReport, TopicDossier,
} from '@/contracts/dossier'
import { buildCreatorBrief } from '@/lib/creator-briefs'
import { runDossierSelfCheck } from '@/lib/dossier-self-check'
import { useI18n } from '@/i18n/useI18n'
import { EditorialButton } from '@/components/common/EditorialButton'
import { DossierEmpty, DossierFailureNotice, DossierProgress } from './DossierFeedback'
import { expectDossierOk, expectDossierValue, requireDossierBridge, useDossierAction } from './use-dossier-action'

interface DossierCheckPanelProps {
  packet: DossierEvidencePacket
  platform: DossierPlatform
  onSavedDraft: (saved: TopicDossier) => void
  onToast?: (message: string) => void
  onMaterials: () => void
}

export function DossierCheckPanel({ packet, platform, onSavedDraft, onToast, onMaterials }: DossierCheckPanelProps) {
  const { t } = useI18n()
  const draftId = useId()
  const [edited, setEdited] = useState<string | null>(null)
  const draft = edited ?? packet.dossier.draftMarkdown
  const [check, setCheck] = useState<{ draft: string; packet: DossierEvidencePacket; report: SelfCheckReport } | null>(null)
  const [outline, setOutline] = useState<{ platform: DossierPlatform; data: DossierAiOutlinePayload } | null>(null)
  const [facts, setFacts] = useState<{ draft: string; data: DossierAiFactCheckPayload } | null>(null)
  const dossierId = packet.dossier.id
  const report = check?.draft === draft && check.packet === packet ? check.report : null
  const aiOutline = outline?.platform === platform ? outline.data : null
  const aiFactCheck = facts?.draft === draft ? facts.data : null
  const save = useDossierAction(dossierId, t('dossier.draftFailed'))
  const ai = useDossierAction(dossierId + '/' + platform, t('dossier.aiFailed'))
  const stop = useDossierAction(dossierId + '/' + platform, t('dossier.aiAbortFailed'))
  const canCheck = Boolean(draft.trim())
  const hasMaterial = packet.items.length > 0

  const revise = (text: string) => {
    setEdited(text)
    save.clear()
    ai.clear()
  }
  const handleSaveDraft = () => {
    void save.run(async () => expectDossierValue(await requireDossierBridge().update(dossierId, { draftMarkdown: draft })), () => {
      setEdited((previous) => previous === draft ? null : previous)
      onToast?.(t('dossier.savedSuccess'))
    }, onSavedDraft)
  }
  const handleRunAiOutline = () => {
    if (!hasMaterial) return
    stop.clear()
    setOutline(null)
    void ai.run(async () => {
      const result = await requireDossierBridge().runAiOutline(dossierId, platform)
      if (result.status === 'aborted') return null
      expectDossierOk(result)
      return expectDossierValue(result.payload)
    }, (data) => { if (data) setOutline({ platform, data }) })
  }
  const handleRunAiFactCheck = () => {
    if (!canCheck) return
    stop.clear()
    setFacts(null)
    void ai.run(async () => {
      const result = await requireDossierBridge().runAiFactCheck(dossierId, draft)
      if (result.status === 'aborted') return null
      expectDossierOk(result)
      return expectDossierValue(result.payload)
    }, (data) => { if (data) setFacts({ draft, data }) })
  }
  const handleAbortAi = () => {
    if (ai.busy) void stop.run(async () => expectDossierOk(await requireDossierBridge().abortAi(dossierId)))
  }

  return (
    <div className="min-w-0 space-y-4">
      <div className="min-w-0 space-y-2" aria-busy={save.busy}>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <label htmlFor={draftId} className="min-w-0 text-xs font-medium text-[var(--ink-secondary)] [overflow-wrap:anywhere]">
            {t('dossier.draftEditorLabel')}
          </label>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <EditorialButton icon={<FileText className="h-3.5 w-3.5" />} disabled={!hasMaterial || save.busy || ai.busy}
              onClick={() => revise(buildCreatorBrief(packet, platform).content)}>{t('dossier.fillFromBrief')}</EditorialButton>
            <EditorialButton icon={<Save className="h-3.5 w-3.5" />} disabled={save.busy || draft === packet.dossier.draftMarkdown}
              onClick={handleSaveDraft}>{t('dossier.saveDraft')}</EditorialButton>
            <EditorialButton variant="primary" icon={<ShieldCheck className="h-3.5 w-3.5" />} disabled={!canCheck}
              onClick={() => setCheck({ draft, packet, report: runDossierSelfCheck(draft, packet) })}>{t('dossier.runSelfCheck')}</EditorialButton>
          </div>
        </div>
        <textarea
          id={draftId} value={draft} readOnly={ai.busy} maxLength={100000}
          onChange={(event) => revise(event.target.value)} rows={10}
          placeholder={t('dossier.draftPlaceholder')}
          className="w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper-soft)] p-3 font-mono text-xs leading-relaxed text-[var(--ink)]"
        />
        {save.busy && <DossierProgress>{t('common.loading')}</DossierProgress>}
        {save.failure && <DossierFailureNotice failure={save.failure} />}
        {!canCheck && <DossierEmpty testId="dossier-empty-check" action={!hasMaterial ? <EditorialButton onClick={onMaterials}>{t('dossier.materialsTab')}</EditorialButton> : undefined}>
          {t('dossier.emptyCheck')}
        </DossierEmpty>}
      </div>
      {report && (
        <div role="status" className="min-w-0 rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper-soft)] p-3">
          <div className="flex items-start gap-2 text-xs font-medium text-[var(--ink)]">
            {report.passed ? <CheckCircle2 aria-hidden className="h-4 w-4 shrink-0 text-[var(--tone-positive)]" />
              : <AlertTriangle aria-hidden className="h-4 w-4 shrink-0 text-[var(--tone-warning)]" />}
            <span className="min-w-0 [overflow-wrap:anywhere]">{t(report.passed ? 'dossier.selfCheckPassed' : 'dossier.selfCheckFailed')}{' (' + report.errorCount + 'E / ' + report.warnCount + 'W)'}</span>
          </div>
          {report.issues.length > 0 && (
            <ul className="mt-2 space-y-1.5 text-xs text-[var(--ink-secondary)]">
              {report.issues.map((issue) => (
                <li key={issue.id} className="min-w-0 rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-1.5 [overflow-wrap:anywhere]">
                  <span className="mr-1.5 font-mono text-xs uppercase text-[var(--ink-muted)]">[{issue.severity}]{issue.lineNumber ? ' L' + issue.lineNumber : ''}</span>
                  <span>{issue.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="min-w-0 rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper-soft)] p-3.5">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-[1_1_14rem]">
            <div className="text-xs font-medium text-[var(--ink)]">{t('dossier.aiAssistTitle')}</div>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)] [overflow-wrap:anywhere]">{t('dossier.aiAssistNotice')}</p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {ai.busy ? (
              <EditorialButton disabled={stop.busy} icon={<Square className="h-3.5 w-3.5" />} onClick={handleAbortAi}>{t('dossier.abortAi')}</EditorialButton>
            ) : (
              <>
                <EditorialButton disabled={!hasMaterial || stop.busy} icon={<Sparkles className="h-3.5 w-3.5" />} onClick={handleRunAiOutline}>{t('dossier.runAiOutline')}</EditorialButton>
                <EditorialButton disabled={!canCheck || stop.busy} icon={<ShieldCheck className="h-3.5 w-3.5" />} onClick={handleRunAiFactCheck}>{t('dossier.runAiFactCheck')}</EditorialButton>
              </>
            )}
          </div>
        </div>
        {ai.busy && <DossierProgress>{t('dossier.aiRunning')}</DossierProgress>}
        {ai.failure && <div className="mt-2"><DossierFailureNotice failure={ai.failure} /></div>}
        {ai.busy && stop.failure && <div className="mt-2"><DossierFailureNotice failure={stop.failure} /></div>}
        {aiOutline && (
          <div className="mt-3 min-w-0 space-y-2 border-t border-[var(--hairline)] pt-2.5">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 text-xs font-medium text-[var(--ink-muted)] [overflow-wrap:anywhere]">{aiOutline.aiNotice}</span>
              <EditorialButton disabled={ai.busy} onClick={() => revise(aiOutline.markdown)}>{t('dossier.applyAiOutline')}</EditorialButton>
            </div>
            <pre className="max-h-56 max-w-full overflow-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper)] p-2.5 font-mono text-xs text-[var(--ink)] [overflow-wrap:anywhere]">
              {aiOutline.markdown}
            </pre>
          </div>
        )}
        {aiFactCheck && (
          <div className="mt-3 min-w-0 space-y-2 border-t border-[var(--hairline)] pt-2.5 [overflow-wrap:anywhere]">
            <div className="text-xs font-medium text-[var(--ink-muted)]">{aiFactCheck.aiNotice} · {aiFactCheck.summary}</div>
            <div className="space-y-1.5">
              {aiFactCheck.claims.map((claim) => (
                <div key={claim.claim + '-' + claim.verdict + '-' + claim.reason} className="rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper)] p-2 text-xs">
                  <div className="font-medium text-[var(--ink)]">
                    <span className="mr-1.5 font-mono text-xs uppercase text-[var(--accent)]">[{claim.verdict}]</span>{claim.claim}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--ink-muted)]">{claim.reason}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
