import type {FeedSubscription,SourceAdapterStatus} from '@/contracts/backend'
import type {DesktopSettingsV1} from '@/settings/schema'
export function sidebarHealth(s:DesktopSettingsV1['sources'],adapters:SourceAdapterStatus[],feeds:FeedSubscription[]){
  const disabled=new Set(s.disabledCustomRssUrls)
  const urls=new Set([...s.customRssUrls.filter(url=>url&&!disabled.has(url)),
    ...[...s.cnRssPresets,...(s.networkMode==='global'?s.globalRssPresets:[])].filter(p=>p.enabled).map(p=>p.url)])
  const byUrl=new Map(feeds.map(f=>[f.url,f]))
  const rss=Array.from(urls,(url):SourceAdapterStatus=>{
    const f=byUrl.get(url)
    return {...f,adapterId:'rss',label:f?.title||url,networkTier:s.networkMode,defaultCategory:'hot',
      enabled:true,hasFullText:false,consecutiveFailures:f?.consecutiveFailures??0,itemCount:f?.itemCount??0}
  })
  return [...adapters.filter(a=>a.adapterId!=='rss' && (s.networkMode==='global'||a.networkTier==='cn-direct'))
    .map(a=>({...a,enabled:s.enabledAdapters[a.adapterId]??a.enabled})),...rss]
}
