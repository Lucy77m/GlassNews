import type { WebdavClient } from '@/core'
import { statusDiagnostic } from '@/mobile/native/sync-diagnostic'

type ListedDevice = {deviceId:string; file:string; updatedAt:string}
type Registry = {schema:1; updatedAt:string; devices:ListedDevice[]}
type Observed = {registry: Registry | null; etag:string | null}
const path = '/manifest.json'
const verifiedTag = (t:string|null): boolean => Boolean(t && /^"[^"\r\n]*"$/.test(t))

/** Never convert a malformed *existing* registry to an empty one. */
export async function readDeviceRegistry(client:WebdavClient):Promise<Observed> {
  const response=await client.getText(path)
  if (!response) return {registry:null,etag:null}
  let data: unknown
  try { data=JSON.parse(response.text) } catch { throw Error('WEBDAV_REMOTE_DOCUMENT_INVALID') }
  const m=data as Partial<Registry> | null
  if (!m || m.schema!==1 || !Array.isArray(m.devices) || !m.devices.every(d=>
    d && typeof d.deviceId==='string' && d.deviceId && typeof d.file==='string' && d.file)) {
    throw Error('WEBDAV_REMOTE_DOCUMENT_INVALID')
  }
  if(!verifiedTag(response.etag)) throw Error('WEBDAV_MANIFEST_REVISION_REQUIRED')
  return {registry:{schema:1,updatedAt:m.updatedAt??'',devices:m.devices},etag:response.etag}
}

type Outcome = {ok:true} | {ok:false; diagnostic:string; conflict?:boolean}
/** Change only the registry. On 412 the winning peer's current membership is the next
 * base; never re-upload the device payload or assume conditional support on failure. */
export async function registerSyncDevice(client:WebdavClient, observed:Observed, own:ListedDevice):Promise<Outcome> {
  let base=observed
  const firstRegistration=!observed.registry?.devices.some(d=>d.deviceId===own.deviceId && d.file===own.file)
  for(let attempt=0;attempt<3;attempt++) {
    const devices=Array.from(new Map([...(base.registry?.devices??[]),own].map(d=>[d.file,d])).values())
    const body:Registry={schema:1,updatedAt:own.updatedAt,devices}
    const result=await client.putText(path,JSON.stringify(body,null,2),base.registry?{ifMatch:base.etag}:{ifNoneMatch:'*'})
    if(result.conflict) {
      if(attempt===2) return {ok:false,diagnostic:'HTTP_412',conflict:true}
      base=await readDeviceRegistry(client);continue
    }
    if(!result.ok) return {ok:false,diagnostic:statusDiagnostic(result.status,'WEBDAV_REQUEST_FAILED')}
    if(!base.registry && result.status!==201) return {ok:false,diagnostic:'WEBDAV_MANIFEST_CREATE_UNVERIFIED'}
    if(firstRegistration) {
      const confirmed=await readDeviceRegistry(client)
      const membership=new Map((confirmed.registry?.devices??[]).map(d=>[d.file,d.deviceId]))
      if(!confirmed.registry || !devices.every(d=>membership.get(d.file)===d.deviceId)) {
        return {ok:false,diagnostic:'WEBDAV_MANIFEST_CREATE_UNVERIFIED'}
      }
    }
    return {ok:true}
  }
  return {ok:false,diagnostic:'HTTP_412',conflict:true}
}
