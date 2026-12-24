import { useEffect, useState } from 'react'
import { useI18n } from '@/i18n/useI18n'
import { stability, inSafeMode } from '@/platform/stability'
import type { HealthSummary, StabilityBridge } from '@/contracts/r24'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { EditorialButton } from '@/components/common/EditorialButton'
import { StateLine } from '@/components/common/PaneState'
import { requestConfirm } from '@/lib/confirm-store'
import { CheckField } from '../../SettingsDialog'

const size=(n:number)=>(n/1048576).toFixed(2)+' MiB'

export function HealthPanel({settings,bridge}:{settings:DesktopSettingsV1;bridge:StabilityBridge}) {
  const {t,locale}=useI18n()
  const [health,setHealth]=useState<HealthSummary>()
  const [snapshots,setSnapshots]=useState<string[]>([])
  const [preview,setPreview]=useState<Awaited<ReturnType<StabilityBridge['preview']>>>()
  const [failed,setFailed]=useState(false)
  const [revision,refresh]=useState(0)
  const auto=settings.maintenance?.autoRetention ?? {enabled:false,keepDays:90}
  const patch=(next:Partial<typeof auto>)=>{
    setPreview(undefined)
    updateSettings(prev=>({...prev,maintenance:{autoRetention:{...auto,...next}}}))
  }
  useEffect(()=>{
    let active=true
    void Promise.all([bridge.getHealth(),bridge.list()]).then(([summary,names])=>{
      if (active) {setHealth(summary);setSnapshots(names);setFailed(false)}
    }).catch(()=>{if(active)setFailed(true)})
    return ()=>{active=false}
  },[revision,bridge])
  const restore=async(name:string)=>{
    if (await requestConfirm({title:t('r31.confirm.restoreTitle',{name}),body:t('r31.confirm.restoreBody'),confirmLabel:t('r24.restore')})) await bridge.restore(name)
  }
  const trend=health?.trend ?? []
  const max=Math.max(...trend,1)
  return <section className="my-4 grid gap-3 gn-ui border-y border-[var(--rule)] py-4" aria-label={t('r24.health')}>
    <h3 className="font-semibold">{t('r24.health')}</h3>
    {failed && <StateLine kind="error" title={t('r24.failed')} action={<EditorialButton onClick={()=>{setFailed(false);refresh(v=>v+1)}}>{t('r24.retry')}</EditorialButton>}>{t('r31.state.retryHint')}</StateLine>}
    {health && <>
      <p>DB {size(health.dbBytes)} · WAL {size(health.walBytes)} · RSS {health.rssMb} MiB</p>
      <svg role="img" aria-label={t('r24.trend')} viewBox="0 0 320 40" className="h-12 w-full text-[var(--accent)]">
        {trend.map((value,i)=><rect key={i} x={i*8} y={40-38*value/max} width="6" height={38*value/max} fill="currentColor"/>)}
      </svg>
      <details><summary>{t('r24.events')}</summary>
        {health.events.map((e)=><p key={`${e.time}-${e.kind}-${e.severity}`}>{new Date(e.time).toLocaleString(locale)} · {t(`r24.${e.kind}` as import('@/i18n').I18nKey)}</p>)}
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 break-all">{Object.entries(health.counts).map(([name,n])=>
          <div key={name} className="contents"><dt>{name}</dt><dd>{n}</dd></div>)}</dl>
      </details>
    </>}
    <CheckField checked={settings.stability?.crashRecovery!==false} onChange={crashRecovery=>updateSettings(prev=>({...prev,stability:{crashRecovery}}))}>{t('r24.reload')}</CheckField>
    <CheckField disabled={inSafeMode} checked={auto.enabled} onChange={enabled=>patch({enabled})}>{t('r24.auto')}</CheckField>
    <label>{t('r24.days')} <input type="number" className="w-24 rounded border border-[var(--rule)] px-2" min={1} max={3650} value={auto.keepDays}
      onChange={e=>{if(e.target.validity.valid && e.target.value)patch({keepDays:e.target.valueAsNumber})}}/></label>
    <div className="flex flex-wrap gap-2">
      <EditorialButton onClick={()=>refresh(v=>v+1)}>{t('r24.health')}</EditorialButton>
      <EditorialButton onClick={()=>void bridge.preview(auto.keepDays).then(setPreview).catch(()=>setFailed(true))}>{t('r24.preview')}</EditorialButton>
    </div>
    {preview && <div className="grid gap-2">
      <p>{t('r24.estimate')} ≈ {size(preview.bytes)}</p>
      {Object.entries(preview.rows).filter(([,n])=>n).map(([key,n])=><p key={key}>{t(`r24.${key}` as import('@/i18n').I18nKey)} · {n}</p>)}
      <EditorialButton disabled={inSafeMode || !Object.values(preview.rows).some(Boolean)} onClick={()=>void bridge.run(auto.keepDays).then(ok=>{
        if (ok) {setPreview(undefined);refresh(v=>v+1)}
      }).catch(()=>setFailed(true))}>{t('r24.clean')}</EditorialButton>
    </div>}
    {snapshots.map(name=><div key={name} className="break-all">
      <p>{name}</p><EditorialButton onClick={()=>void restore(name).catch(()=>setFailed(true))}>{t('r24.restore')}</EditorialButton>
    </div>)}
  </section>
}

export function StabilitySettings({settings}:{settings:DesktopSettingsV1}) {
  return stability ? <HealthPanel settings={settings} bridge={stability}/> : null
}
