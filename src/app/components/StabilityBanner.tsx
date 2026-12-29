import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useState, type ReactNode } from 'react'
import { stability } from '@/platform/stability'
import { getR23Bridge } from '@/platform/r23-bridge'
import { getBroadsheetAudio } from '@/lib/broadsheet-audio'
import { useI18n } from '@/i18n/useI18n'
import { showToast } from '@/lib/toast-store'

export function StabilityBanner({ fallback = null }: { fallback?: ReactNode }) {
  const {t}=useI18n()
  const [state,setState]=useState(()=>stability?.state())
  const [checking, setChecking] = useState(false)
  const [hidden,setHidden]=useState(()=>sessionStorage.getItem('gn-dismissed-exit')?'unclean':'')
  useEffect(()=>stability?.subscribe(()=>{
    const next=stability?.state()
    if (next?.suspended) getBroadsheetAudio().pause()
    setState(next)
    if (next?.fault) setHidden('')
  }),[])
  const reason=state?.fault || (state?.safe?'safe':state?.unclean?'unclean':'')
  if (!state || !reason || hidden===reason) return fallback
  const retryStorage = async () => {
    if (!stability || checking) return
    setChecking(true)
    try {
      if (!await stability.probeStorage()) showToast(t('r24.failed'), 'error')
      setState(stability.state())
    } catch {
      showToast(t('r24.failed'), 'error')
    } finally {
      setChecking(false)
    }
  }
  return <aside role="alert" data-stability-banner="" className="flex flex-wrap items-center gap-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--sheet)] p-3 gn-ui text-[var(--ink)]">
    {state.safe && <strong>{t('r24.safe')}</strong>}
    {state.unclean && <span>{t('r24.unclean')}</span>}
    {state.fault && <span>{t('r24.fault')} ({state.fault})</span>}
    <EditorialButton size="sm" onClick={()=>void getR23Bridge()?.diagnostics.exportBundle().catch(()=>showToast(t('r24.failed'), 'error'))}>{t('r24.export')}</EditorialButton>
    {state.fault && !state.safe && <EditorialButton size="sm" disabled={checking} onClick={() => void retryStorage()}>{t('r24.retry')}</EditorialButton>}
    <EditorialButton size="sm" onClick={()=>void stability?.restart()}>{t('r24.restart')}</EditorialButton>
    <EditorialButton size="sm" onClick={()=>{
      if (state.unclean) sessionStorage.setItem('gn-dismissed-exit','1')
      setHidden(reason)
    }}>{t('r24.close')}</EditorialButton>
  </aside>
}
