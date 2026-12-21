import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { TLSSocket } from 'node:tls'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SavedArticleItem, TopicTracking } from '@/contracts/workspace'
import type { WebdavFetchImpl } from '@/core/webdav-client-pure'
import { InMemoryMobileRepository } from '@/mobile/storage'
import { resolveConflictAndRetryWebdavSync, runMobileWebdavSync, testMobileWebdavConnection } from '@/mobile/engine/webdav-sync-service'

const electronFixture = vi.hoisted(() => ({ profile: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => electronFixture.profile, getVersion: () => '0.1.1' },
  safeStorage: { isEncryptionAvailable: () => false },
}))
import { closeDatabase, getDatabase } from '../../../electron/backend/database'
import { listLocalSyncRuns, syncLocalWebdav } from '../../../electron/backend/local-sync-engine'

// This logical configuration goes through both real app services. ONLY the
// injected test transport maps the agreed logical URL to the local fixture.
// Do not authorize loopback, change any OS CA or modify production routing.
const logical = new URL('https://dav.example.org/webdav')
const local = '127.0.0.1'
const directory = '/webdav/glassnews-sync'
const manifest = directory+'/manifest.json'
const desktopFile=directory+'/devices/w5-desktop.json'
const phoneFile=directory+'/devices/w5-phone.json'
const login = 'w5-synthetic-reader'
const password = 'w5-synthetic-login-secret'
const keyphrase = 'w5 synthetic sync passphrase'
const wrongPassword = 'w5 only incorrect fixture value'
const begin = new Date('2026-12-19T09:00:00.000Z')
const date = (step: number) => new Date(begin.getTime()+60_000*step)
const deskUrl='https://example.org/w5-dav-desktop', phoneUrl='https://example.org/w5-dav-phone'
const bytesMax=128*1024

type LoopbackScope = { port: number }

function temporaryTls() {
  const binary=process.env.GLASSNEWS_W5_TEST_OPENSSL
  if(!binary || !existsSync(binary)) throw Error('Use the explicit loopback verification runner with its fixed preinstalled TLS tool')
  const place=mkdtempSync(join(tmpdir(),'glassnews-w5-test-tls-'))
  const certPath=join(place,'fixture.pem'),keyPath=join(place,'fixture.key')
  try {
    // Short-lived synthetic TLS material. Never use a system or signing key. No
    // installation: the certificate is trusted only by the single fixture client.
    execFileSync(binary, ['req','-x509','-newkey','rsa:2048','-nodes','-sha256','-days','1','-subj','/CN=GlassNews-W5-Loopback',
      '-addext','subjectAltName=IP:127.0.0.1','-keyout',keyPath,'-out',certPath],{stdio:'ignore',windowsHide:true,timeout:15_000})
    return { cert:readFileSync(certPath),key:readFileSync(keyPath) }
  } finally {
    if(existsSync(keyPath)) unlinkSync(keyPath)
    if(existsSync(certPath)) unlinkSync(certPath)
  }
}

async function loopbackDav() {
  expect(process.env.NODE_OPTIONS).toContain('w5-loopback-guard.cjs')
  const credential=temporaryTls()
  const expectAuth='Basic '+Buffer.from(login+':'+password).toString('base64')
  const file = new Map<string,{text:string;etag:string}>()
  const events:Array<{method:string;path:string;status:number;match?:string;create?:string}> = []
  let version=0, forceRevisionFor:string|null=null, checkingRequests=0
  const negotiated = new Set<string>()
  const send = (req:IncomingMessage,res:ServerResponse,status:number,text?:string,etag?:string) => {
    events.push({method:req.method??'',path:req.url??'',status,
      match:typeof req.headers['if-match']==='string'?req.headers['if-match']:undefined,
      create:typeof req.headers['if-none-match']==='string'?req.headers['if-none-match']:undefined})
    res.setHeader('Cache-Control','no-store')
    if(etag)res.setHeader('ETag',etag)
    res.writeHead(status)
    res.end(text)
  }
  const allowed = new Set([manifest,desktopFile,phoneFile])
  const handle=async(req:IncomingMessage,res:ServerResponse)=>{
    const path=req.url??''
    if(req.headers.authorization!==expectAuth){res.setHeader('WWW-Authenticate','Basic realm="W5 fixture"');return send(req,res,401)}
    if(path===directory||path===directory+'/devices'){
      if(req.method==='MKCOL')return send(req,res,201)
      if(req.method==='PROPFIND'){checkingRequests++;return send(req,res,207,'<d:multistatus xmlns:d="DAV:"/>')}
    }
    if(!allowed.has(path))return send(req,res,404)
    const row=file.get(path)
    if(req.method==='GET')return row?send(req,res,200,row.text,row.etag):send(req,res,404)
    if(req.method!=='PUT')return send(req,res,405)
    const chunks:Buffer[]=[]
    let bytes=0
    for await(const chunk of req){
      const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk)
      bytes+=b.length
      if(bytes>bytesMax)return send(req,res,413)
      chunks.push(b)
    }
    // Stand in for a normal intervening same-content write from that device.
    if(row && path===forceRevisionFor){
      forceRevisionFor=null
      file.set(path,{...row,etag:'"w5-'+(++version)+'"'})
    }
    const current=file.get(path)
    if((current && req.headers['if-none-match']==='*') ||
      (req.headers['if-match'] && req.headers['if-match']!==current?.etag))return send(req,res,412)
    const etag='"w5-'+(++version)+'"'
    file.set(path,{text:Buffer.concat(chunks).toString('utf8'),etag})
    return send(req,res,current?204:201,undefined,etag)
  }
  const server=createServer({...credential,minVersion:'TLSv1.2'},(req,res)=>void handle(req,res).catch(()=>send(req,res,500)))
  const guard=createRequire(import.meta.url)('./w5-loopback-guard.cjs') as {
    begin(listener: typeof server): LoopbackScope; end(scope: LoopbackScope): void
  }
  const scope=guard.begin(server)
  try {
    await new Promise<void>((resolve,reject)=>{
      server.once('error',reject)
      server.listen({host:local,port:0,exclusive:true},()=>{server.removeListener('error',reject);resolve()})
    })
  } catch(e){
    guard.end(scope)
    throw e
  }
  expect((server.address() as AddressInfo|null)?.address).toBe(local)
  scope.port=(server.address() as AddressInfo).port
  expect(scope.port).toBeGreaterThan(1023)
  const fetchImpl:WebdavFetchImpl=(url,init)=>{
    const u=new URL(url)
    if(u.origin!==logical.origin || u.search || u.hash || init.redirect!=='error')throw Error('Unexpected logical WebDAV request')
    return new Promise((resolve,reject)=>{
      const req=request({protocol:'https:',host:local,port:scope.port,path:u.pathname,method:init.method,headers:init.headers,
        agent:false,signal:init.signal,ca:credential.cert,rejectUnauthorized:true,minVersion:'TLSv1.2'},res=>{
        if(!(res.socket instanceof TLSSocket) || !res.socket.authorized){
          req.destroy(Error('Fixture TLS peer was not verified'));return
        }
        negotiated.add(res.socket.getProtocol() ?? 'unknown')
        const parts:Buffer[]=[]
        let count=0
        res.on('data',(chunk:Buffer)=>{count+=chunk.length;if(count>bytesMax)req.destroy(Error('Fixture response limit'));else parts.push(chunk)})
        res.on('error',reject)
        res.on('end',()=>{
          const status=res.statusCode??500
          resolve({ok:status>=200&&status<300,status,text:Buffer.concat(parts).toString('utf8'),etag:res.headers.etag??null})
        })
      })
      req.setTimeout(3_000,()=>req.destroy(Error('Loopback fixture timeout')))
      req.once('error',reject)
      req.end(init.body)
    })
  }
  return {
    file,events,fetchImpl,
    evidence:()=>({ bind:local,port:scope.port,tls:[...negotiated],total:events.length,
      HTTP401:events.filter(e=>e.status===401).length,HTTP412:events.filter(e=>e.status===412).length }),
    collideOnNextPhoneCommit:()=>{forceRevisionFor=phoneFile},
    connectionChecks:()=>checkingRequests,
    close:async()=>{
      await new Promise<void>((resolve,reject)=>{server.close(err=>err?reject(err):resolve());server.closeAllConnections()})
      guard.end(scope)
    },
  }
}

async function clients(fetchImpl:WebdavFetchImpl) {
  electronFixture.profile=mkdtempSync(join(tmpdir(),'glassnews-w5-dav-profile-'))
  const db=getDatabase()
  expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('24')
  const desktopBookmark:SavedArticleItem={id:'w5-desk',url:deskUrl,title:'Fixture desk subscription',excerpt:'',platform:'rss',
    publishedAt:begin.toISOString(),savedAt:begin.toISOString()}
  db.prepare('INSERT INTO workspace_state(id,payload,updated_at) VALUES(1,?,?)').run(JSON.stringify({
    version:1,savedArticles:[desktopBookmark],trackings:{},marker:'keep this desktop field',
  }),begin.toISOString())
  const desktop=()=>{
    const raw=db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()?.payload
    return JSON.parse(String(raw)) as {savedArticles:SavedArticleItem[];trackings:Record<string,TopicTracking>;marker:string}
  }
  const desk=(step:number)=>syncLocalWebdav(db,{
    webdav:{url:logical.href,username:login,password},deviceId:'w5-desktop',fetchImpl,passphrase:keyphrase,now:date(step),
    readWorkspace:desktop,writeWorkspace:next=>db.prepare('UPDATE workspace_state SET payload=?,updated_at=? WHERE id=1')
      .run(JSON.stringify({...desktop(),...next}),date(step).toISOString()),
  })
  const mobile=new InMemoryMobileRepository();await mobile.init()
  await mobile.setKv('device_id','w5-phone')
  await mobile.saveSettings({webdavEnabled:true,webdavUrl:logical.href,webdavUsername:login,webdavPassphraseProtected:true})
  await mobile.upsertBookmark({item_key:'w5-phone-story',url:phoneUrl,normalized_url:phoneUrl,title:'Fixture phone subscription',platform:'rss',
    topic_id:null,excerpt:'',created_at:begin.toISOString(),updated_at:begin.toISOString()})
  await mobile.upsertTopicTracking({topic_id:'w5-mobile-topic',headline:'Synthetic shared topic',status:'tracking',pinned:1,updated_at:begin.toISOString()})
  const opts={fetchImpl,password,passphrase:keyphrase}
  const phone=(step:number)=>runMobileWebdavSync(mobile,{...opts,now:date(step)})
  return {db,desk,desktop,mobile,opts,phone}
}

afterEach(()=>closeDatabase())

describe('A5 W5 host TLS WebDAV with explicit test transport (not Android TLS)',()=>{
  it('publishes, imports and replays encrypted envelopes in both directions; survives an explicit 412 on the device file',async()=>{
    const fixture=await loopbackDav()
    try{
      const c=await clients(fixture.fetchImpl)
      expect(await testMobileWebdavConnection(c.mobile,c.opts)).toMatchObject({ok:true})
      expect(fixture.connectionChecks()).toBe(1)
      expect(await c.desk(0)).toMatchObject({ok:true,uploaded:true,downloaded:false})
      expect(await c.phone(1)).toMatchObject({ok:true,uploaded:true,downloaded:true})
      expect(fixture.events).toContainEqual(expect.objectContaining({method:'GET',path:manifest,status:404}))
      expect(fixture.events).toContainEqual(expect.objectContaining({method:'PUT',path:manifest,status:201}))
      expect(fixture.events).toContainEqual(expect.objectContaining({method:'PUT',path:manifest,status:204,match:expect.any(String)}))
      expect(await c.desk(2)).toMatchObject({ok:true,uploaded:true,downloaded:true})
      expect(await c.phone(3)).toMatchObject({ok:true,uploaded:true,downloaded:true})
      const phoneBefore=await c.mobile.listBookmarks(),deskBefore=c.desktop()
      expect(phoneBefore.map(r=>r.url).sort()).toEqual([deskUrl,phoneUrl])
      expect(deskBefore.savedArticles.map(r=>r.url).sort()).toEqual([deskUrl,phoneUrl])
      expect(deskBefore).toMatchObject({marker:'keep this desktop field',trackings:{'w5-mobile-topic':{pinned:true}}})
      for(const devicePath of [desktopFile,phoneFile]){
        const bytes=fixture.file.get(devicePath)?.text
        expect(bytes).toBeTruthy()
        expect(JSON.parse(String(bytes))).toMatchObject({encrypted:true})
        expect(bytes).not.toContain(deskUrl);expect(bytes).not.toContain(phoneUrl)
      }
      expect(JSON.parse(fixture.file.get(manifest)!.text).devices.map((d:{deviceId:string})=>d.deviceId).sort())
        .toEqual(['w5-desktop','w5-phone'])

      const old=fixture.file.get(phoneFile)!
      fixture.collideOnNextPhoneCommit()
      expect(await c.phone(4)).toMatchObject({ok:false,skippedReason:'conflict',error:'HTTP_412'})
      expect(fixture.file.get(phoneFile)).toMatchObject({text:old.text})
      expect(fixture.file.get(phoneFile)?.etag).not.toBe(old.etag)
      expect(fixture.events).toContainEqual(expect.objectContaining({method:'PUT',path:phoneFile,status:412,match:old.etag}))
      expect(await resolveConflictAndRetryWebdavSync(c.mobile,{...c.opts,now:date(5)})).toMatchObject({ok:true,uploaded:true,downloaded:true})
      expect((await c.mobile.listBookmarks()).map(r=>r.url).sort()).toEqual([deskUrl,phoneUrl])
      expect(c.desktop()).toEqual(deskBefore)
      expect((await c.mobile.listLocalSyncRuns()).map(r=>r.status)).toContain('failed')
      expect(listLocalSyncRuns(c.db).every(row=>row.status==='completed')).toBe(true)
      expect(c.db.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
      const evidence=fixture.evidence()
      expect(evidence.HTTP412).toBe(1)
      expect(evidence.tls).toEqual(expect.arrayContaining([expect.stringMatching(/^TLSv1\.[23]$/)]))
      writeFileSync(join(tmpdir(),'w5-webdav-roundtrip.json'),JSON.stringify(evidence),'utf8')
    }finally{await fixture.close()}
  })

  it('does not import or upload when ordinary service login or the selected sync passphrase is incorrect',async()=>{
    const fixture=await loopbackDav()
    try{
      const c=await clients(fixture.fetchImpl)
      expect(await c.desk(0)).toMatchObject({ok:true})
      const beforeFiles=[...fixture.file], beforeBook=await c.mobile.listBookmarks()
      const puts=fixture.events.filter(e=>e.method==='PUT').length
      expect(await runMobileWebdavSync(c.mobile,{...c.opts,password:wrongPassword,now:date(1)})).toMatchObject({ok:false,error:'HTTP_401'})
      expect(fixture.events.some(e=>e.status===401)).toBe(true)
      const wrongSync=await runMobileWebdavSync(c.mobile,{...c.opts,passphrase:wrongPassword,now:date(2)})
      expect(wrongSync).toMatchObject({ok:false,error:'WEBDAV_REMOTE_DOCUMENT_INVALID'})
      expect(wrongSync.uploaded).not.toBe(true)
      expect(fixture.events.filter(e=>e.method==='PUT')).toHaveLength(puts)
      expect([...fixture.file]).toEqual(beforeFiles)
      expect(await c.mobile.listBookmarks()).toEqual(beforeBook)
      expect((await c.mobile.listLocalSyncRuns()).every(r=>r.status==='failed')).toBe(true)
      expect(await c.phone(3)).toMatchObject({ok:true,uploaded:true,downloaded:true})
      expect((await c.mobile.listBookmarks()).map(r=>r.url).sort()).toEqual([deskUrl,phoneUrl])
      const evidence=fixture.evidence()
      expect(evidence.HTTP401).toBe(1)
      expect(evidence.tls).toEqual(expect.arrayContaining([expect.stringMatching(/^TLSv1\.[23]$/)]))
      writeFileSync(join(tmpdir(),'w5-webdav-rejection.json'),JSON.stringify(evidence),'utf8')
    }finally{await fixture.close()}
  })
})
