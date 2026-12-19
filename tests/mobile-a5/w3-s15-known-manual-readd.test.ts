import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LocalSyncEnvelope, LocalSyncTombstone } from '@/contracts/r21'
import { InMemoryMobileRepository } from '@/mobile/storage'
import { toggleBookmark,toggleTopicTracking } from '@/mobile/engine/library-service'
import { exportMobileBackupV4, importMobileBackupV4 } from '@/mobile/engine/interop-service'
import { applyMobileSyncEnvelope, buildMobileSyncEnvelope, runMobileWebdavSync } from '@/mobile/engine/webdav-sync-service'
import type { WebdavFetchImpl } from '@/core'

const url='https://example.org/article', start='2026-04-02T11:00:00Z', gone='2026-04-02T11:02:00Z', again='2026-04-02T11:04:00Z'
const env=(t:LocalSyncTombstone):LocalSyncEnvelope=>({schema:1,deviceId:'remote',exportedAt:again,entities:[],tombstones:[t]})
async function prepared(kind:'bookmark'|'tracking'){
  vi.useFakeTimers();vi.setSystemTime(new Date(start));const r=new InMemoryMobileRepository();await r.init();await r.setKv('device_id','fixture-device')
  const flip=()=>kind==='bookmark'?toggleBookmark(r,{itemKey:url,url,title:'Article',platform:'rss'}):toggleTopicTracking(r,'topic','Story')
  await flip();vi.setSystemTime(new Date(gone));await flip();const old=(await buildMobileSyncEnvelope(r)).tombstones[0]!
  vi.setSystemTime(new Date(again));await flip();return { r, old, list:()=>kind==='bookmark'?r.listBookmarks():r.listTopicTrackings() }
}
afterEach(()=>vi.useRealTimers())

describe('A5 S15 allow only an evidenced manual recreation on its originating installation',()=>{
  for(const kind of ['bookmark','tracking'] as const) it(`keeps local ${kind} on receipt of the exact older deletion observed before the user re-added it`,async()=>{
    const {r,old,list}=await prepared(kind);await applyMobileSyncEnvelope(r,env(old));expect(await list()).toHaveLength(1)
    expect(await r.listTombstones()).toHaveLength(0)
    expect(JSON.stringify(await buildMobileSyncEnvelope(r))).not.toContain('manual-readd')
    expect(JSON.stringify(await exportMobileBackupV4(r))).not.toContain('manual-readd')
  })
  for(const scenario of ['different-device','newer','equal','unknown','missing-proof','import-without-proof','replace-from-backup'] as const) it(`keeps deletion authoritative: ${scenario}`,async()=>{
    const {r,old}=await prepared('bookmark');let target=r;let t={...old}
    if(scenario==='different-device')await r.setKv('device_id','different')
    if(scenario==='newer')t.deletedAt='2026-04-02T11:05:00.000Z'
    if(scenario==='equal')t.deletedAt=new Date(again).toISOString()
    if(scenario==='unknown')t={...t,deviceId:'unknown'}
    if(scenario==='missing-proof')vi.spyOn(r,'getKv').mockImplementation(async key=>key==='device_id'?'fixture-device':null)
    if(scenario==='import-without-proof'){target=new InMemoryMobileRepository();await target.init();await importMobileBackupV4(target,JSON.stringify(await exportMobileBackupV4(r)))}
    if(scenario==='replace-from-backup')await importMobileBackupV4(r,JSON.stringify(await exportMobileBackupV4(r)))
    await applyMobileSyncEnvelope(target,env(t));expect(await target.listBookmarks()).toHaveLength(0);expect(await target.listTombstones()).toHaveLength(1)
  })
  it('replays a peer snapshot from the WebDAV entry point without dropping the later local manual bookmark or publishing a receipt',async()=>{
    const {r,old}=await prepared('bookmark')
    await r.saveSettings({webdavEnabled:true,webdavUrl:'https://dav.example.com/box',webdavUsername:'fixture'})
    let uploaded='',registry=JSON.stringify({schema:1,devices:[{deviceId:'peer',file:'devices/peer.json',updatedAt:start}]})
    const fetchImpl:WebdavFetchImpl=async(address,request)=>{
      if(request.method==='GET' && address.endsWith('/manifest.json'))return {ok:true,status:200,etag:'"v1"',text:registry}
      if(request.method==='PUT' && address.endsWith('/manifest.json'))registry=request.body??''
      if(request.method==='GET' && address.endsWith('/peer.json'))return {ok:true,status:200,text:JSON.stringify(env(old))}
      if(request.method==='GET')return {ok:false,status:404,text:''}
      if(request.method==='PUT' && address.includes('/devices/'))uploaded=request.body ?? ''
      return {ok:true,status:201,text:''}
    }
    const outcome=await runMobileWebdavSync(r,{password:'fixture',fetchImpl})
    expect(outcome.ok).toBe(true);expect(await r.listBookmarks()).toHaveLength(1)
    expect(JSON.parse(uploaded).entities).toEqual(expect.arrayContaining([expect.objectContaining({kind:'bookmark',id:url})]));expect(uploaded).not.toContain('manual-readd')
  })
})
