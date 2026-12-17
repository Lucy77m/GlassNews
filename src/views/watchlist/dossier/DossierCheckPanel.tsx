import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileText, Save, ShieldCheck, Sparkles, Square } from 'lucide-react'
import type {
  DossierAiFactCheckPayload,
  DossierAiOutlinePayload,
  DossierEvidencePacket,
  DossierPlatform,
  SelfCheckReport,
} from '@/contracts/dossier'
import { buildCreatorBrief } from '@/lib/creator-briefs'
import { runDossierSelfCheck } from '@/lib/dossier-self-check'
import { useI18n } from '@/i18n/useI18n'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { EditorialButton } from '@/components/common/EditorialButton'

interface DossierCheckPanelProps {
  packet: DossierEvidencePacket
  platform: DossierPlatform
  onSavedDraft: () => void
  onToast?: (message: string) => void
}

export function DossierCheckPanel({
  packet,
  platform,
  onSavedDraft,
  onToast,
}: DossierCheckPanelProps) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(packet.dossier.draftMarkdown)
  const [report, setReport] = useState<SelfCheckReport | null>(null)
  const [aiRunning, setAiRunning] = useState(false)
  const [aiOutline, setAiOutline] = useState<DossierAiOutlinePayload | null>(null)
  const [aiFactCheck, setAiFactCheck] = useState<DossierAiFactCheckPayload | null>(null)
  const [aiError, setAiError] = useState('')

  const dossierResetKey = `${packet.dossier.id}\n${packet.dossier.draftMarkdown}`
  const [prevDossierResetKey, setPrevDossierResetKey] = useState(dossierResetKey)
  if (prevDossierResetKey !== dossierResetKey) {
    setPrevDossierResetKey(dossierResetKey)
    setDraft(packet.dossier.draftMarkdown)
    setReport(null)
    setAiOutline(null)
    setAiFactCheck(null)
    setAiError('')
  }

  const handleFillFromBrief = () => {
    const brief = buildCreatorBrief(packet, platform)
    setDraft(brief.content)
  }

  const handleSaveDraft = async () => {
    const bridge = getDossierBridge()
    if (!bridge) return
    await bridge.update(packet.dossier.id, { draftMarkdown: draft })
    onSavedDraft()
    onToast?.(t('dossier.savedSuccess'))
  }

  const handleRunSelfCheck = () => {
    setReport(runDossierSelfCheck(draft, packet))
  }

  const handleRunAiOutline = async () => {
    const bridge = getDossierBridge()
    if (!bridge || aiRunning) return
    setAiRunning(true)
    setAiError('')
    try {
      const res = await bridge.runAiOutline(packet.dossier.id, platform)
      if (res.ok && res.payload) {
        setAiOutline(res.payload)
      } else {
        setAiError(res.errorMessage || t('dossier.actionFailed'))
      }
    } finally {
      setAiRunning(false)
    }
  }

  const handleRunAiFactCheck = async () => {
    const bridge = getDossierBridge()
    if (!bridge || aiRunning) return
    setAiRunning(true)
    setAiError('')
    try {
      const res = await bridge.runAiFactCheck(packet.dossier.id, draft)
      if (res.ok && res.payload) {
        setAiFactCheck(res.payload)
      } else {
        setAiError(res.errorMessage || t('dossier.actionFailed'))
      }
    } finally {
      setAiRunning(false)
    }
  }

  const handleAbortAi = async () => {
    const bridge = getDossierBridge()
    if (!bridge) return
    await bridge.abortAi(packet.dossier.id)
    setAiRunning(false)
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--ink-secondary)]">
            {t('dossier.draftEditorLabel')}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <EditorialButton size="sm" onClick={handleFillFromBrief}>
              <FileText className="h-3.5 w-3.5" />
              <span>{t('dossier.fillFromBrief')}</span>
            </EditorialButton>
            <EditorialButton size="sm" onClick={() => void handleSaveDraft()}>
              <Save className="h-3.5 w-3.5" />
              <span>{t('dossier.saveDraft')}</span>
            </EditorialButton>
            <EditorialButton size="sm" variant="primary" onClick={handleRunSelfCheck}>
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{t('dossier.runSelfCheck')}</span>
            </EditorialButton>
          </div>
        </div>

        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={10}
          placeholder={t('dossier.draftPlaceholder')}
          className="w-full rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper-soft)] p-3 font-mono text-xs leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--accent)]"
        />
      </div>

      {report && (
        <div className="rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper-soft)] p-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--ink)]">
            {report.passed ? (
              <CheckCircle2 className="h-4 w-4 text-[var(--tone-positive)]" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-[var(--tone-warning)]" />
            )}
            <span>
              {report.passed ? t('dossier.selfCheckPassed') : t('dossier.selfCheckFailed')}
              {` (${report.errorCount}E / ${report.warnCount}W)`}
            </span>
          </div>
          {report.issues.length > 0 && (
            <ul className="mt-2 space-y-1.5 text-xs text-[var(--ink-secondary)]">
              {report.issues.map((issue) => (
                <li
                  key={issue.id}
                  className="rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-1.5"
                >
                  <span className="mr-1.5 font-mono text-xs uppercase text-[var(--ink-muted)]">
                    [{issue.severity}]
                    {issue.lineNumber ? ` L${issue.lineNumber}` : ''}
                  </span>
                  <span>{issue.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper-soft)] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-medium text-[var(--ink)]">{t('dossier.aiAssistTitle')}</div>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              {t('dossier.aiAssistNotice')}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {aiRunning ? (
              <EditorialButton size="sm" onClick={() => void handleAbortAi()}>
                <Square className="h-3.5 w-3.5" />
                <span>{t('dossier.abortAi')}</span>
              </EditorialButton>
            ) : (
              <>
                <EditorialButton size="sm" onClick={() => void handleRunAiOutline()}>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{t('dossier.runAiOutline')}</span>
                </EditorialButton>
                <EditorialButton size="sm" onClick={() => void handleRunAiFactCheck()}>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{t('dossier.runAiFactCheck')}</span>
                </EditorialButton>
              </>
            )}
          </div>
        </div>

        {aiError && (
          <p className="mt-2 text-xs text-[var(--tone-danger)]">{aiError}</p>
        )}

        {aiOutline && (
          <div className="mt-3 space-y-2 border-t border-[var(--hairline)] pt-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                {aiOutline.aiNotice}
              </span>
              <EditorialButton
                size="sm"
                onClick={() => setDraft(aiOutline.markdown)}
              >
                <span>{t('dossier.applyAiOutline')}</span>
              </EditorialButton>
            </div>
            <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper)] p-2.5 font-mono text-xs text-[var(--ink)]">
              {aiOutline.markdown}
            </pre>
          </div>
        )}

        {aiFactCheck && (
          <div className="mt-3 space-y-2 border-t border-[var(--hairline)] pt-2.5">
            <div className="text-xs font-medium text-[var(--ink-muted)]">
              {aiFactCheck.aiNotice} · {aiFactCheck.summary}
            </div>
            <div className="space-y-1.5">
              {aiFactCheck.claims.map((c) => (
                <div
                  key={`${c.claim}-${c.verdict}-${c.reason}`}
                  className="rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper)] p-2 text-xs"
                >
                  <div className="font-medium text-[var(--ink)]">
                    <span className="mr-1.5 font-mono text-xs uppercase text-[var(--accent)]">
                      [{c.verdict}]
                    </span>
                    {c.claim}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--ink-muted)]">{c.reason}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
