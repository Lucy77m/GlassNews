import type {WorkspaceV1} from '../../src/contracts/workspace'
import {getDatabase} from './database'
import {normalizeUrl} from './source-utils'

function urlKey(raw:string){
  try{return normalizeUrl(raw)}catch{return ''}
}

export function resolveLegacyTopics(input:unknown,choice?:{legacy:string;topic:string}){
  const ws=structuredClone(input) as WorkspaceV1
  const conflicts:{legacy:string;title:string;candidates:{id:string;title:string}[]}[]=[]
  const links:{legacy:string;id:string}[]=[]
  let changed=false
  if(!Array.isArray(ws?.customClusters)) return {workspace:input,conflicts,changed,links}
  const db=getDatabase()
  const potential=db.prepare(`SELECT t.id,t.headline,s.id AS source_id,s.title,s.url,s.excerpt
    FROM sources s JOIN topic_sources l ON s.id=l.source_id JOIN topics t ON l.topic_id=t.id WHERE s.platform='manual'`)
  const maps=[ws.trackings,ws.appendedSourcesByCluster,ws.clusterOverrides,ws.demoRefreshStepByCluster]
  for(const cluster of [...ws.customClusters]){
    if(!cluster || typeof cluster.id!=='string') continue
    const legacy=cluster.id
    if(!legacy?.startsWith('custom-topic-') || cluster.sources?.length!==1) continue
    const src=cluster.sources[0]
    if(!src || !Array.isArray(ws.snapshots)||!Array.isArray(ws.changes)) continue
    const url=urlKey(src.url)
    const matches=potential.all().filter(r=>url ? url===urlKey(String(r.url)) :
      String(r.url).startsWith('manual:') && src.title===r.title && src.excerpt===r.excerpt)
    const candidates=matches.map(r=>({id:String(r.id),title:String(r.headline)}))
    const target=choice?.legacy===legacy ? matches.find(r=>r.id===choice.topic)
      : matches.length===1 && (!url || src.title===matches[0].title || (src.excerpt && src.excerpt===matches[0].excerpt)) ? matches[0] : undefined
    if(!target || maps.some(m=>m?.[legacy]!=null && m[String(target.id)]!=null)){
      conflicts.push({legacy,title:cluster.headline,candidates})
      continue
    }
    const id=String(target.id)
    for(const map of maps) if(map && legacy in map){
      map[id]=map[legacy]
      delete map[legacy]
    }
    if(ws.trackings?.[id]) ws.trackings[id].topicId=id
    for(const item of [...(ws.snapshots??[]),...(ws.changes??[])]) if(item.topicId===legacy){
      item.topicId=id
      item.sourceIds=(item.sourceIds??[]).map(key=>key===src.id ? String(target.source_id):key)
    }
    for(const item of [...(ws.capsules??[]),...(ws.savedArticles??[])]){
      if('clusterId' in item && item.clusterId===legacy) item.clusterId=id
      if('topicId' in item && item.topicId===legacy) item.topicId=id
    }
    ws.clusterOverrides??={}
    ws.clusterOverrides[id]={...ws.clusterOverrides[id],headline:cluster.headline,domainTheme:cluster.domainTheme}
    links.push({legacy,id})
    ws.customClusters=ws.customClusters.filter(c=>c.id!==legacy)
    changed=true
  }
  return {workspace:ws,conflicts,changed,links}
}
export function migrateLegacyTopics(input:unknown,choice?:{legacy:string;topic:string}){
  const {workspace,links,conflicts}=resolveLegacyTopics(input,choice)
  if(choice && !links.some(l=>l.legacy===choice.legacy && l.id===choice.topic)) throw Error('存在冲突，保留原专题')
  if(!links.length && !conflicts.length) return input
  const db=getDatabase()
  db.exec('SAVEPOINT capture_identity')
  try{
    const map=db.prepare('INSERT OR REPLACE INTO topic_identity_map VALUES(?,?,?)')
    for(const l of links) map.run(l.legacy,l.id,'linked')
    for(const l of conflicts) map.run(l.legacy,null,'conflict')
    if(links.length) db.prepare('INSERT OR REPLACE INTO workspace_state VALUES(1,?,?)').run(JSON.stringify(workspace),new Date().toISOString())
    db.exec('RELEASE capture_identity')
    return workspace
  }catch(error){
    db.exec('ROLLBACK TO capture_identity; RELEASE capture_identity')
    throw error
  }
}
