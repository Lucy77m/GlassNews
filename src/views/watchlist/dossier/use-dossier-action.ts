import { useCallback, useRef, useState } from 'react'
import type { DossierBridge } from '@/contracts/dossier'
import { useRequestScope } from '@/lib/use-request-scope'
import { getDossierBridge } from '@/platform/dossier-bridge'
import type { DossierFailure } from './DossierFeedback'

type Scope = ReturnType<typeof useRequestScope>
type Current = () => boolean
type Outcome = { scope: Scope; busy: boolean; failure?: DossierFailure }

export function requireDossierBridge(): DossierBridge {
  const bridge = getDossierBridge()
  if (!bridge) throw new Error('Dossier bridge unavailable')
  return bridge
}

export function expectDossierValue<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('No dossier result')
  return value
}

export function expectDossierOk(value: { ok: boolean }) {
  if (!value.ok) throw new Error('Dossier operation not confirmed')
}

// Lock before React renders, and only release/present outcomes in their originating scope.
export function useDossierAction(key: unknown, errorMessage: string) {
  const scope = useRequestScope(key)
  const pending = useRef<Scope | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const run = useCallback(async function perform<T>(
    work: (current: Current) => Promise<T>,
    committed?: (result: T) => void,
    refreshOwner?: (result: T) => void,
  ) {
    if (!scope.active() || pending.current === scope) return
    pending.current = scope
    const current = scope.begin()
    setOutcome({ scope, busy: true })
    let result: T
    try {
      result = await work(current)
    } catch {
      if (current()) setOutcome({
        scope, busy: false,
        failure: { message: errorMessage, retry: () => void perform(work, committed, refreshOwner) },
      })
      return
    } finally {
      if (pending.current === scope) pending.current = null
    }
    if (current()) {
      setOutcome({ scope, busy: false })
      // A follow-up read has its own retry. Never repeat a confirmed write for a read error.
      committed?.(result)
    }
    // An owning workspace can refresh a confirmed mutation after a child unmounts.
    // The caller must bind this callback to the origin record's independently checked scope.
    refreshOwner?.(result)
  }, [scope, errorMessage])
  const clear = useCallback(() => setOutcome((value) =>
    value?.scope === scope && value.failure ? { scope, busy: false } : value,
  ), [scope])
  return {
    run,
    clear,
    busy: outcome?.scope === scope && outcome.busy,
    failure: outcome?.scope === scope ? outcome.failure : undefined,
  }
}

export async function copyDossierText(text: string, current: Current) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    if (current()) expectDossierOk(await requireDossierBridge().writeRichClipboard({ html: '', text }))
  }
}
