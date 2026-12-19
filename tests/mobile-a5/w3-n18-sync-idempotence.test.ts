import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LocalSyncEnvelope, LocalSyncEntityRecord } from '@/contracts/r21'
import { InMemoryMobileRepository } from '@/mobile/storage'
import { buildMobileSyncEnvelope, applyMobileSyncEnvelope } from '@/mobile/engine/webdav-sync-service'
import { mergeManyLocalSyncEnvelopes } from '@/core'

const ts=(n:number)=>new Date(Date.UTC(2026,4,1,n)).toISOString()
const env=(e:LocalSyncEntityRecord):LocalSyncEnvelope=>({schema:1,deviceId:'peer',exportedAt:ts(5),entities:[e],tombstones:[]})
const settings=(e:LocalSyncEnvelope)=>e.entities.find(x=>x.kind==='settings_subset')!
afterEach(()=>vi.useRealTimers())

describe('A5 N18 stable sync revisions and device-local watch runtime',()=>{
  it('versions the actual setting modification, not exports, uptime, or local-only changes; honors later peer updates',async()=>{
    vi.useFakeTimers();vi.setSystemTime(new Date(ts(1)));const r=new InMemoryMobileRepository();await r.init();await r.setKv('device_id','here')
    await r.saveSettings({locale:'en-US'})
    const change=settings(await buildMobileSyncEnvelope(r,{nowIso:ts(4)}))
    expect(change.updatedAt).toBe(ts(1))
    vi.setSystemTime(new Date(ts(4)));await r.saveSettings({locale:'en-US',onboardingCompleted:true})
    const local=await buildMobileSyncEnvelope(r,{nowIso:ts(5)});expect(settings(local)).toEqual(change)
    const remote=env({...change,updatedAt:ts(2),deviceId:'peer',payload:{...change.payload,locale:'ja-JP'}})
    const {merged}=mergeManyLocalSyncEnvelopes(local,[remote])
    await applyMobileSyncEnvelope(r,merged,ts(6));expect((await r.getSettings()).locale).toBe('ja-JP')
    const saved=settings(await buildMobileSyncEnvelope(r,{nowIso:ts(7)}))
    expect(saved).toMatchObject({updatedAt:ts(2),deviceId:'peer',payload:{locale:'ja-JP'}})
    await applyMobileSyncEnvelope(r,env(change));expect((await r.getSettings()).locale).toBe('ja-JP')
    vi.setSystemTime(new Date(ts(8)));await r.saveSettings({locale:'en-US'});expect(settings(await buildMobileSyncEnvelope(r))).toMatchObject({updatedAt:ts(8),deviceId:'here'})
  })
  it('does not represent an unversioned database as a brand-new setting modification',async()=>{
    const r=new InMemoryMobileRepository();await r.init();await r.setKv('mobile_settings',JSON.stringify({locale:'en-US'}))
    expect(settings(await buildMobileSyncEnvelope(r,{nowIso:ts(4)})).updatedAt).toBe('1970-01-01T00:00:00.000Z')
  })
  for(const kind of ['search_watch','web_watch'] as const) it('keeps local runtime on repeated '+kind+' configuration',async()=>{
    const r=new InMemoryMobileRepository();await r.init()
    const e:LocalSyncEntityRecord={kind,id:'watch',deviceId:'peer',updatedAt:ts(2),payload:{name:'Title',query:'alpha',pageUrl:'https://example.org/feed',createdAt:ts(1),enabled:true}}
    await applyMobileSyncEnvelope(r,env(e))
    const runtime={last_synced_at:ts(4),last_success_at:ts(3),last_error:'fixture failed',consecutive_failures:2,item_count:33,created_at:ts(1)}
    if(kind==='search_watch')await r.upsertSearchWatchFeed({...((await r.listSearchWatchFeeds())[0]!),...runtime,daily_requests_used:15,quota_date:'2026-05-01'})
    else await r.upsertWebWatchSource({...((await r.listWebWatchSources())[0]!),...runtime})
    const changed=env({...e,payload:{...e.payload,name:'Updated',createdAt:ts(5)},updatedAt:ts(6)})
    await applyMobileSyncEnvelope(r,changed);await applyMobileSyncEnvelope(r,changed)
    expect(kind==='search_watch'?(await r.listSearchWatchFeeds())[0]:(await r.listWebWatchSources())[0]).toMatchObject({
      ...runtime,name:'Updated',updated_at:ts(6),...(kind==='search_watch'?{daily_requests_used:15,quota_date:'2026-05-01'}:{})})
  })
})
