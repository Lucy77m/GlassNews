import { useState } from 'react'
import type { DossierAiFactCheckPayload, DossierAiOutlinePayload, DossierAiRunResult, DossierPlatform } from '@/contracts/dossier'
import { useI18n } from '@/i18n/useI18n'
import { expectDossierOk, expectDossierValue, requireDossierBridge, useDossierAction } from './use-dossier-action'

function confirmedAiResult<T>(result: DossierAiRunResult<T>): T | null {
  if (result.status === 'aborted') return null
  expectDossierOk(result)
  return expectDossierValue(result.payload)
}

export function useDossierReviewAi(dossierId: string, platform: DossierPlatform, draft: string, hasMaterial: boolean) {
  const { t } = useI18n()
  const [outline, setOutline] = useState<{ platform: DossierPlatform; data: DossierAiOutlinePayload } | null>(null)
  const [facts, setFacts] = useState<{ draft: string; data: DossierAiFactCheckPayload } | null>(null)
  const key = dossierId + '/' + platform
  const ai = useDossierAction(key, t('dossier.aiFailed'))
  const stop = useDossierAction(key, t('dossier.aiAbortFailed'))

  function runOutline() {
    if (!hasMaterial) return
    stop.clear()
    setOutline(null)
    void ai.run(async () => confirmedAiResult(await requireDossierBridge().runAiOutline(dossierId, platform)),
      (data) => { if (data) setOutline({ platform, data }) })
  }
  function runFactCheck() {
    if (!draft.trim()) return
    stop.clear()
    setFacts(null)
    void ai.run(async () => confirmedAiResult(await requireDossierBridge().runAiFactCheck(dossierId, draft)),
      (data) => { if (data) setFacts({ draft, data }) })
  }
  function abort() {
    if (ai.busy) void stop.run(async () => expectDossierOk(await requireDossierBridge().abortAi(dossierId)))
  }
  return {
    busy: ai.busy, failure: ai.failure, stop, clear: ai.clear, runOutline, runFactCheck, abort,
    outline: outline?.platform === platform ? outline.data : null,
    factCheck: facts?.draft === draft ? facts.data : null,
  }
}
