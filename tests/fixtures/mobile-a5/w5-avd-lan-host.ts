import { existsSync, mkdtempSync, unlinkSync, writeFileSync } from 'node:fs'
import type { RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Server, ServerOptions } from 'node:https'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, vi } from 'vitest'
import { exportMobileBackupV4 } from '@/mobile/engine/interop-service'
import { buildMobileSyncPlan } from '@/mobile/engine/sync-service'
import { InMemoryMobileRepository } from '@/mobile/storage'

const fixture=vi.hoisted(()=>({
  profile:'', server: undefined as Server|undefined, finishGuard: undefined as (()=>void)|undefined, completeReplies:0, refused:0,
}))
const loopback='127.0.0.1'
const emulatorHost='10.0.2.2'
const fromDesktop='https://example.org/w5-avd-from-desktop'
const fromMobile='https://example.org/w5-avd-from-mobile'

vi.mock('electron',()=>({
  app:{getPath:()=>fixture.profile,getVersion:()=>'0.1.1'},safeStorage:{isEncryptionAvailable:()=>false},
}))
vi.mock('node:https',async original=>{
  const actual=await original<typeof import('node:https')>()
  const {createRequire}=await import('node:module')
  const guard=createRequire(import.meta.url)('./w5-loopback-guard.cjs') as {
    begin(server:Server):{port:number};end(token:{port:number}):void
  }
  return {
    ...actual,
    createServer:(opts:ServerOptions, app:RequestListener)=>{
      if(fixture.server)throw Error('Only one fixture listener may be created')
      const server=actual.createServer(opts,(req,res)=>{
        if(req.socket.remoteAddress!==loopback || req.socket.localAddress!==loopback || req.method!=='POST' || req.url!=='/v1/sync'){
          fixture.refused++
          res.writeHead(404,{'Connection':'close'}).end()
          return
        }
        res.once('finish',()=>{if(res.statusCode===200)fixture.completeReplies++})
        app(req,res)
      })
      fixture.server=server
      const actualListen=server.listen.bind(server)
      // Leave every app check and the presented endpoint intact. The emulator's
      // 10.0.2.2 address maps to this host's 127.0.0.1. Only this fixture chooses
      // that physical bind; the app still uses its ordinary private-IP/pin checks.
      server.listen=((port:number,host:string,ready:()=>void)=>{
        if(port!==0||host!==emulatorHost||fixture.finishGuard)throw Error('Unexpected fixture bind request')
        const token=guard.begin(server)
        fixture.finishGuard=()=>guard.end(token)
        // Token port stays 0: this Node process cannot make any outgoing sockets.
        return actualListen({host:loopback,port:0,exclusive:true},ready)
      }) as typeof server.listen
      return server
    },
  }
})
import { closeDatabase,getDatabase } from '../../../electron/backend/database'
import { startLanTransferServer } from '../../../electron/backend/lan-transfer-server'

function outputRoot() {
  const run=process.env.GLASSNEWS_W5_AVD_LAN_OUT
  if(!run||dirname(resolve(run))!==resolve('artifacts/mobile-a5/w5') || !/^avd-lan-[a-z0-9-]+$/.test(resolve(run).split(/[\\/]/).at(-1)??'')){
    throw Error('Run with a newly isolated A5 W5 artefact directory.')
  }
  return resolve(run)
}

if(process.env.GLASSNEWS_W5_AVD_LAN_MODE==='seed'){
  it('creates a genuine harmless mobile backup export for isolated AVD import',async()=>{
    const out=outputRoot()
    const now=new Date().toISOString()
    const phone=new InMemoryMobileRepository();await phone.init()
    const defaults=await phone.getSettings()
    const plans=[...buildMobileSyncPlan({...defaults,networkMode:'cn-direct'},[]),...buildMobileSyncPlan({...defaults,networkMode:'global'},[])]
    await phone.saveSettings({wifiAutoRefreshOnLaunch:false,enabledSourcePacks:[],disabledAdapters:[...new Set(plans.map(x=>x.id))],
      webdavEnabled:false,webdavUrl:'',webdavAutoSync:false,backgroundSyncEnabled:false,byokEnabled:false})
    await phone.upsertBookmark({item_key:fromMobile,url:fromMobile,normalized_url:fromMobile,title:'W5 AVD sent from mobile',
      platform:'rss',topic_id:null,excerpt:'Synthetic local acceptance',created_at:now,updated_at:now})
    await phone.upsertTopicTracking({topic_id:'w5-avd-mobile-topic',headline:'W5 AVD synthetic tracking',status:'tracking',pinned:1,updated_at:now})
    const backup=await exportMobileBackupV4(phone)
    const raw=JSON.stringify(backup)
    expect(backup).toMatchObject({schemaVersion:4,data:{
      settings:{wifiAutoRefreshOnLaunch:false,webdavEnabled:false,webdavUrl:'',enabledSourcePacks:[]},
      bookmarks:[expect.objectContaining({item_key:fromMobile})],
    }})
    expect(buildMobileSyncPlan(await phone.getSettings(),[])).toHaveLength(0)
    writeFileSync(join(out,'mobile-seed-v4.json'),raw,{flag:'wx',encoding:'utf8'})
  })
}else if(process.env.GLASSNEWS_W5_AVD_LAN_MODE==='preflight'){
  it('binds only the AVD fixture on loopback, then stops without issuing any pairing URI',async()=>{
    const out=outputRoot()
    fixture.profile=mkdtempSync(join(tmpdir(),'glassnews-w5-desk-preflight-'))
    let session:Awaited<ReturnType<typeof startLanTransferServer>>|undefined
    try{
      session=await startLanTransferServer({host:emulatorHost,ttlMs:10_000})
      // The production server preloads its desktop provider asynchronously.
      // Complete the real import graph before this short preflight tears down.
      await vi.dynamicImportSettled()
      const bound=fixture.server?.address() as AddressInfo
      expect(bound.address).toBe(loopback)
      expect(bound.port).toBe(session.port)
      expect(session.host).toBe(emulatorHost)
      expect(session.certFp.length).toBe(64)
      expect(session.getSyncCount()).toBe(0)
      await session.stop()
      expect(session.isClosed()).toBe(true)
      expect(fixture.server?.listening).toBe(false)
      writeFileSync(join(out,'preflight.json'),JSON.stringify({bound:loopback,ephemeralPort:bound.port,emulatorAlias:emulatorHost,
        closed:true,accepted:0,pairingPublished:false}),{flag:'wx',encoding:'utf8'})
    }finally{
      await session?.stop()
      if(fixture.server?.listening)await new Promise<void>(resolveClose=>fixture.server?.close(()=>resolveClose()))
      fixture.finishGuard?.()
      closeDatabase()
    }
  })
}else if(process.env.GLASSNEWS_W5_AVD_LAN_MODE==='serve'){
  it('accepts one ordinary AVD pairing and saves the synthetic phone data through the default desktop provider',async()=>{
    const out=outputRoot()
    fixture.profile=mkdtempSync(join(tmpdir(),'glassnews-w5-desk-avd-'))
    const db=getDatabase()
    const now=new Date().toISOString()
    const workspace={
      version:1, savedArticles:[{id:'w5-avd-desk-bookmark',url:fromDesktop,title:'W5 AVD sent from desktop',
        excerpt:'Synthetic local acceptance',platform:'rss',savedAt:now,publishedAt:now}],
      trackings:{},fixtureMarker:'preserve desktop context',
    }
    db.prepare('INSERT INTO workspace_state(id,payload,updated_at) VALUES(1,?,?)').run(JSON.stringify(workspace),now)
    const uriPath=join(out,'pairing.once')
    let session:Awaited<ReturnType<typeof startLanTransferServer>>|undefined
    try{
      // Existing one-time scheme, current time and untouched pin/SAN for the AVD alias.
      session=await startLanTransferServer({host:emulatorHost,ttlMs:180_000})
      await vi.dynamicImportSettled()
      const bound=fixture.server?.address() as AddressInfo
      expect(bound.address).toBe(loopback)
      expect(bound.port).toBe(session.port)
      writeFileSync(uriPath,session.pairingUri,{flag:'wx',mode:0o600,encoding:'utf8'})
      writeFileSync(join(out,'ready.json'),JSON.stringify({bound:loopback,port:bound.port,emulatorAlias:emulatorHost,
        expiresAt:session.expiresAt}),{flag:'wx',encoding:'utf8'})
      expect(await session.waitForClose(184_000)).toBe(true)
      expect(session.getSyncCount()).toBe(1)
      expect(fixture.completeReplies).toBe(1)
      const saved=JSON.parse(String(db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()?.payload))
      expect(saved.savedArticles.map((x:{url:string})=>x.url).sort()).toEqual([fromDesktop,fromMobile])
      expect(saved.trackings['w5-avd-mobile-topic']).toMatchObject({status:'watching',pinned:true})
      expect(saved.fixtureMarker).toBe('preserve desktop context')
      expect(db.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
      writeFileSync(join(out,'accepted.json'),JSON.stringify({completed:1,closed:session.isClosed(),rejectedNonTarget:fixture.refused,
        bothBookmarks:true,trackingPreserved:true,desktopContextPreserved:true,dbIntegrity:'ok'}),{flag:'wx',encoding:'utf8'})
    }finally{
      if(existsSync(uriPath))unlinkSync(uriPath)
      await session?.stop()
      if(fixture.server?.listening)await new Promise<void>(resolveClose=>fixture.server?.close(()=>resolveClose()))
      fixture.finishGuard?.()
      closeDatabase()
    }
  })
}else{
  throw Error('Select the test seed or explicit single-device host session through the dedicated runner.')
}
