import { describe, it, expect } from 'vitest'
import { InMemoryMobileRepository } from '@/mobile/storage'
import { runMobileWebdavSync } from '@/mobile/engine/webdav-sync-service'
import type { WebdavFetchImpl } from '@/core'

async function install(id:string) {
  const r=new InMemoryMobileRepository();await r.init();await r.setKv('device_id',id)
  await r.saveSettings({webdavEnabled:true,webdavUrl:'https://dav.example.org/box',webdavUsername:'fixture'})
  return r
}

describe('A5 N19 first-device registration',()=>{
  it('merges two simultaneous first registrations after a create conflict without losing either device',async()=>{
    const [a,b]=await Promise.all([install('alpha'),install('beta')])
    const files=new Map<string,{text:string,etag:string}>()
    let readers=0, release!:()=>void, rev=0
    const barrier=new Promise<void>(done=>release=done)
    const registryPuts:Record<string,string>[]=[]
    const fetchImpl:WebdavFetchImpl=async(url,req)=>{
      const hit=files.get(url),registry=url.endsWith('/manifest.json')
      if(req.method==='MKCOL')return {ok:true,status:201,text:''}
      if(req.method==='GET'){
        if(registry && !hit && readers<2){if(++readers===2)release();await barrier}
        return hit?{ok:true,status:200,...hit}:{ok:false,status:404,text:''}
      }
      if(req.method==='PUT'){
        if(registry)registryPuts.push({...req.headers})
        if((req.headers['If-None-Match']==='*' && hit) || (req.headers['If-Match'] && req.headers['If-Match']!==hit?.etag))return {ok:false,status:412,text:''}
        const etag='"v'+(++rev)+'"';files.set(url,{text:req.body??'',etag});return {ok:true,status:hit?204:201,text:'',etag}
      }
      throw Error('unexpected operation')
    }
    const res=await Promise.all([a,b].map(r=>runMobileWebdavSync(r,{password:'fixture',fetchImpl})))
    expect(res.map(r=>r.ok)).toEqual([true,true])
    const final=[...files.entries()].find(([url])=>url.endsWith('/manifest.json'))![1]
    expect(JSON.parse(final.text).devices.map((d:{deviceId:string})=>d.deviceId).sort()).toEqual(['alpha','beta'])
    expect(registryPuts.filter(r=>r['If-None-Match']==='*')).toHaveLength(2)
    expect(registryPuts.some(r=>r['If-Match'])).toBe(true)
  })
  for(const hazard of ['missing revision','returned 501','dropped write','corrupt manifest','412 every time'] as const) it('does not report a successful registration: '+hazard,async()=>{
    const r=await install('only'), old=JSON.stringify({schema:1,devices:[]})
    let puts=0,reads=0
    const fetchImpl:WebdavFetchImpl=async(url,req)=>{
      if(req.method==='GET' && url.endsWith('/manifest.json')){
        reads++
        if(hazard==='missing revision')return {ok:true,status:200,text:old}
        if(hazard==='corrupt manifest')return {ok:true,status:200,text:'broken',etag:'"v0"'}
        if(hazard==='412 every time' && reads>1)return {ok:true,status:200,text:old,etag:'"v'+reads+'"'}
        return {ok:false,status:404,text:''}
      }
      if(req.method==='GET')return {ok:false,status:404,text:''}
      if(req.method==='PUT' && url.endsWith('/manifest.json')){
        puts++
        if(hazard==='returned 501')return {ok:false,status:501,text:'not supported'}
        if(hazard==='412 every time')return {ok:false,status:412,text:''}
      }
      return {ok:true,status:201,text:''}
    }
    const res=await runMobileWebdavSync(r,{password:'fixture',fetchImpl})
    expect(res.ok).toBe(false);expect(res.uploaded).not.toBe(true)
    expect((await r.listLocalSyncRuns())[0]?.status).toBe('failed')
    if(hazard==='missing revision'||hazard==='corrupt manifest')expect(puts).toBe(0)
    if(hazard==='412 every time'){expect(puts).toBeGreaterThan(1);expect(puts).toBeLessThanOrEqual(4)}
  })
})
