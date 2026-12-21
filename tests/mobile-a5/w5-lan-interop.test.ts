import { EventEmitter } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SavedArticleItem } from '@/contracts/workspace'
import type { MobileLanNativeRequest, MobileLanNativeResponse } from '@/mobile/native/lan-transfer-bridge'

const fixture = vi.hoisted(() => ({
  profile: '', processRequest: null as ((req: IncomingMessage, res: ServerResponse) => void) | null,
}))
vi.mock('electron', () => ({
  app: { getPath: () => fixture.profile, getVersion: () => '0.1.1' }, safeStorage: { isEncryptionAvailable: () => false },
}))
// Preserve both application endpoints and the normal approved pairing flow; only
// exchange in-process HTTP message streams. No socket, TLS trust or device claim.
vi.mock('node:https', () => ({
  createServer: (_options: unknown, receive: typeof fixture.processRequest) => {
    fixture.processRequest=receive
    return Object.assign(new EventEmitter(), {
      listen: (_port: number,_host: string,done:()=>void)=>done(),
      address: ()=>({port:45051}), close:(done:()=>void)=>done(),
    })
  },
}))

import { closeDatabase, getDatabase } from '../../electron/backend/database'
import { startLanTransferServer } from '../../electron/backend/lan-transfer-server'
import { syncMobileWithDesktopLan } from '@/mobile/engine/lan-transfer-client-service'
import { InMemoryMobileRepository } from '@/mobile/storage'
import { formatPairingUri, generatePairingCode } from '@/core'

const at = '2026-12-19T09:05:00.000Z'
const deskUrl = 'https://example.org/w5-lan-desktop'
const phoneUrl = 'https://example.org/w5-lan-mobile'

afterEach(() => closeDatabase())
function receive(req:MobileLanNativeRequest):Promise<MobileLanNativeResponse> {
  const stream = Object.assign(Readable.from([Buffer.from(req.body)]), {
    url:req.path,method:req.method,headers:req.headers ?? {},
  })
  return new Promise(resolve=>{
    const reply={statusCode:0,setHeader:()=>{},end:(body:string)=>resolve({status:reply.statusCode,body})}
    fixture.processRequest!(stream as unknown as IncomingMessage,reply as unknown as ServerResponse)
  })
}

describe('A5 W5 LAN host message-stream interoperability, not device transport',()=>{
  it('rejects a different synthetic pairing code without merging either workspace', async () => {
    fixture.profile = mkdtempSync(join(tmpdir(), 'glassnews-w5-lan-reject-'))
    const db = getDatabase()
    const snapshot = () => db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()
    const before = snapshot()
    const phone = new InMemoryMobileRepository()
    await phone.init()
    await phone.setKv('device_id', 'w5-phone')
    const session = await startLanTransferServer({ host: '192.168.44.25', now: () => new Date(at) })
    try {
      const code = generatePairingCode()
      expect(code !== session.code).toBe(true)
      const uri = formatPairingUri({ host: session.host, port: session.port, certFp: session.certFp, code })
      const statuses: number[] = []
      const result = await syncMobileWithDesktopLan(phone, uri, {
        now: new Date(at), userInitiatedLocalNetwork: true,
        requestImpl: async req => {
          const reply = await receive(req)
          statuses.push(reply.status)
          return reply
        },
      })
      expect(statuses).toEqual([403])
      expect(result.ok).toBe(false)
      expect(session.getSyncCount()).toBe(0)
      expect(snapshot()).toEqual(before)
      expect(await phone.listBookmarks()).toEqual([])
      expect((await phone.listLanTransferRuns(1))[0]?.status).toBe('failed')
    } finally { await session.stop() }
  })

  it('automatically closes an unused pairing session at its configured deadline', async () => {
    fixture.profile = mkdtempSync(join(tmpdir(), 'glassnews-w5-lan-expire-'))
    const session = await startLanTransferServer({ host: '192.168.44.25', ttlMs: 1000 })
    try {
      expect(session.isClosed()).toBe(false)
      expect(await session.waitForClose(3000)).toBe(true)
      expect(session.isClosed()).toBe(true)
      expect(session.getSyncCount()).toBe(0)
    } finally { await session.stop() }
  })

  it('uses genuine paired client and the desktop default provider in both directions, then re-pairs without duplicates',async()=>{
    fixture.profile=mkdtempSync(join(tmpdir(),'glassnews-w5-lan-'))
    const db=getDatabase()
    expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('24')
    const deskSaved:SavedArticleItem={id:'w5-desk',url:deskUrl,title:'Desk note',excerpt:'',platform:'rss',publishedAt:at,savedAt:at}
    db.prepare('INSERT INTO workspace_state(id,payload,updated_at) VALUES(1,?,?)').run(JSON.stringify({
      version:1,savedArticles:[deskSaved],trackings:{},reminderLastNotifiedDate:'2026-12-19',
    }),at)
    const phone=new InMemoryMobileRepository();await phone.init()
    await phone.setKv('device_id','w5-phone')
    await phone.upsertBookmark({item_key:'w5-phone-article',url:phoneUrl,normalized_url:phoneUrl,title:'Phone note',platform:'rss',
      topic_id:null,excerpt:'',created_at:at,updated_at:at})
    await phone.upsertTopicTracking({topic_id:'w5-watch',headline:'Phone tracking',status:'tracking',pinned:1,updated_at:at})
    for(let round=0;round<2;round++){
      // Synthetic address is never opened; the production provider still issues an ordinary one-time pairing URI.
      const session=await startLanTransferServer({host:'192.168.44.25',now:()=>new Date(at)})
      try {
        const result=await syncMobileWithDesktopLan(phone,session.pairingUri,{
          now:new Date(at),userInitiatedLocalNetwork:true,
          requestImpl:async req=>{
            expect(req).toMatchObject({ host:session.host,port:session.port,certFp:session.certFp,path:'/v1/sync',userInitiated:true })
            expect(req.body).not.toContain(phoneUrl)
            const reply=await receive(req)
            expect(reply.status).toBe(200);expect(reply.body).not.toContain(deskUrl)
            return reply
          },
        })
        expect(result).toMatchObject({ok:true})
        expect(result.itemCount).toBeGreaterThanOrEqual(3)
        expect(session.getSyncCount()).toBe(1)
        const stored=JSON.parse(String(db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()?.payload))
        expect(stored.savedArticles.map((item:SavedArticleItem)=>item.url).sort()).toEqual([deskUrl,phoneUrl])
        expect(stored.trackings['w5-watch']).toMatchObject({pinned:true,status:'watching'})
        expect(stored.reminderLastNotifiedDate).toBe('2026-12-19')
        expect((await phone.listBookmarks()).map(row=>row.url).sort()).toEqual([deskUrl,phoneUrl])
        expect((await phone.listTopicTrackings()).map(row=>row.topic_id)).toEqual(['w5-watch'])
        expect((await phone.listLanTransferRuns(20)).every(row=>row.status==='completed')).toBe(true)
        expect(await session.waitForClose(800)).toBe(true)
      } finally {await session.stop()}
    }
  })
})
