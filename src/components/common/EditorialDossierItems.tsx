import { useEffect, useRef, useState } from 'react'
import type { AddDossierItemInput, DossierSummary } from '@/contracts/dossier'
import { useI18n } from '@/i18n/useI18n'
import { showToast } from '@/lib/toast-store'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { EditorialMenuItem } from './EditorialMenuItem'

type ListState = { status: 'loading' | 'failed' } | { status: 'ready'; items: DossierSummary[] }

export function EditorialDossierItems({
  input, onBack, onDone,
}: { input: AddDossierItemInput; onBack: () => void; onDone: () => void }) {
  const { t } = useI18n()
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<ListState>({ status: 'loading' })
  const pending = useRef(false)
  /** Created by an attempt whose item write failed; a retry fills it instead of making another. */
  const createdRef = useRef<Pick<DossierSummary, 'id' | 'title'> | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const bridge = getDossierBridge()
    let active = true
    const fail = () => { if (active) setState({ status: 'failed' }) }
    if (!bridge) fail()
    else void bridge.list({ limit: 30 }).then((items) => {
      if (active) setState({ status: 'ready', items })
    }, fail)
    return () => { active = false }
  }, [attempt])

  const add = async (target?: Pick<DossierSummary, 'id' | 'title'>) => {
    const bridge = getDossierBridge()
    if (!bridge || pending.current) return
    pending.current = true
    setBusy(true)
    let created = !target && createdRef.current !== null
    try {
      const dossier = target ?? createdRef.current ?? await bridge.create({ title: input.title.trim().slice(0, 48) || t('dossier.addToDossier'), targetPlatform: 'wechat' })
      created = !target
      if (created) createdRef.current = dossier
      const result = await bridge.addItem(dossier.id, input)
      if (!result) {
        showToast(t(created ? 'r30.editorial.dossierPartial' : 'r30.editorial.dossierFailed'), 'error')
        return
      }
      showToast(t('dossier.addedToDossier') + ' · ' + dossier.title, 'success')
      onDone()
    } catch {
      showToast(t(created ? 'r30.editorial.dossierPartial' : 'r30.editorial.dossierFailed'), 'error')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return <div role="group" aria-label={t('dossier.addToDossier')}>
    <EditorialMenuItem id="back" onSelect={onBack}>{t('common.return')}</EditorialMenuItem>
    {state.status === 'loading' && <p role="status">{t('common.loading')}</p>}
    {state.status === 'failed' && <EditorialMenuItem id="retry" onSelect={() => {
      setState({ status: 'loading' })
      setAttempt((previous) => previous + 1)
    }}>{t('r30.editorial.dossierRetry')}</EditorialMenuItem>}
    {state.status === 'ready' && (
      <>
        {state.items.map((target) => (
          <EditorialMenuItem key={target.id} id="dossier-choice" disabled={busy}
            onSelect={() => void add(target)}>{target.title}</EditorialMenuItem>
        ))}
        <EditorialMenuItem id="dossier-create" disabled={busy} onSelect={() => void add()}>
          {t('dossier.quickCreateAndAdd')}
        </EditorialMenuItem>
      </>
    )}
  </div>
}
