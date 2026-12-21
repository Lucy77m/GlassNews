import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { LocalSyncEnvelope } from '@/contracts/r21'

// Use the real user-facing service and default provider; the transport never opens a socket.
const scratch=vi.hoisted(()=>({directory:'', receive:null as ((req:unknown,res:unknown)=>void)|null}))
vi.mock('electron',()=>({app:{getPath:()=>scratch.directory,getVersion:()=>'0.1.1'},safeStorage:{isEncryptionAvailable:()=>false}}))
vi.mock('node:https',()=>({createServer: (_opts:unknown, receive:(req:unknown,res:unknown)=>void)=>{
  scratch.receive=receive
  return Object.assign(new EventEmitter(),{listen:(_p:number,_h:string,cb:()=>void)=>cb(),address:()=>({port:40404}),close:(cb:()=>void)=>cb?.()})
}}))
import { getDatabase, closeDatabase } from '../../electron/backend/database'
import { startLanTransferServer, type LanTransferSession } from '../../electron/backend/lan-transfer-server'
import { encryptLanSessionBody } from '@/core/lan-transfer-protocol-pure'

const at='2026-04-02T11:00:00.000Z', uri='https://example.org/article'
const envelope: LocalSyncEnvelope={schema:1,deviceId:'mobile-fixture',exportedAt:at,tombstones:[],entities:[
  {kind:'bookmark',id:'phone-book',deviceId:'mobile-fixture',updatedAt:at,payload:{id:'phone-book',url:uri,title:'Test bookmark',platform:'rss',savedAt:at}},
  {kind:'tracking',id:'phone-topic',deviceId:'mobile-fixture',updatedAt:at,payload:{topicId:'phone-topic',status:'watching',pinned:true,createdAt:at}},
]}
let session:LanTransferSession
let nextRequestId:number
beforeEach(async()=>{nextRequestId=0;scratch.directory=mkdtempSync(join(tmpdir(),'glassnews-s03-'));session=await startLanTransferServer({host:'192.168.12.34',now:()=>new Date(at),autoCloseOnFirstSync:false})})
afterEach(async()=>{await session.stop();closeDatabase();rmSync(scratch.directory,{recursive:true,force:true})})

async function sync() {
  const body=await encryptLanSessionBody(JSON.stringify({v:1,requestId:'lan-fixture-normal-'+(++nextRequestId),sentAt:at,envelope}),{code:session.code,certFp:session.certFp})
  const req=Object.assign(Readable.from([JSON.stringify(body)]),{url:'/v1/sync',method:'POST',headers:{'content-type':'application/json'}})
  return new Promise<number>(resolve=>{const res={statusCode:0,setHeader:()=>{},end:()=>resolve(res.statusCode)};scratch.receive!(req,res)})
}

it('persists bookmarks and trackings sent through the default migration path and preserves the rest of the desktop workspace',async()=>{
  const db=getDatabase(); const seed={version:1,customField:'desktop-only',savedArticles:[],trackings:{}}
  db.prepare('INSERT INTO workspace_state(id,payload,updated_at) VALUES(1,?,?)').run(JSON.stringify(seed),at)
  const read=()=>JSON.parse(String(db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()?.payload))
  expect(await sync()).toBe(200); expect(read()).toMatchObject({customField:'desktop-only',savedArticles:[{id:'phone-book'}],trackings:{'phone-topic':{pinned:true}}})
  expect(await sync()).toBe(200);expect(read().savedArticles).toHaveLength(1)
})

it('does not report successful receipt when the workspace write fails',async()=>{
  const db=getDatabase();db.exec("CREATE TRIGGER reject_write BEFORE INSERT ON workspace_state BEGIN SELECT RAISE(ABORT,'synthetic rejection'); END")
  expect(await sync()).toBe(500);expect(session.getSyncCount()).toBe(0)
  expect(db.prepare('SELECT COUNT(*) n FROM workspace_state').get()?.n).toBe(0)
})
