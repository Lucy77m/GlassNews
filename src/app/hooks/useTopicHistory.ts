import {useEffect,useState} from 'react'
import type {BackendSnapshotRecord,BackendChangeRecord} from '@/contracts/backend'
import type {TopicCluster} from '@/contracts/glassnews'
import {getPlatformAdapter} from '@/platform'
import {showToast} from '@/lib/toast-store'

export function useTopicHistory(id:string|undefined,watchlist:boolean,clusters:TopicCluster[],watchedTopicIds:string[]=[]){
  const [backendSnapshots,setSnapshots]=useState<BackendSnapshotRecord[]>([])
  const [backendChanges,setChanges]=useState<BackendChangeRecord[]>([])
  const clusterCount=clusters.length
  const activeUpdatedAt=id ? (clusters.find((cluster)=>cluster.id===id)?.updatedAt ?? '') : ''
  const watchedIdsKey=[...watchedTopicIds].sort().join(',')
  const watchedSignal=watchedIdsKey
    ? `${watchedIdsKey}|${watchedIdsKey.split(',').map((topicId)=>clusters.find((cluster)=>cluster.id===topicId)?.updatedAt ?? '').join(',')}`
    : ''
  useEffect(()=>{
    if(!id && !watchlist)return
    let active=true
    const backend=getPlatformAdapter().backend
    const watchedIds=watchedIdsKey ? watchedIdsKey.split(',') : []
    const changesPromise=watchlist
      ? (watchedIds.length===0 ? Promise.resolve([]) : Promise.all(watchedIds.map((topicId)=>backend.listChanges(topicId))).then((lists)=>lists.flat()))
      : backend.listChanges(id)
    void Promise.all([id?backend.listSnapshots(id):Promise.resolve([]),changesPromise])
      .then(([snapshots,changes])=>{
        if(!active)return
        setSnapshots(snapshots)
        setChanges(changes)
      }).catch(()=>{if(active)showToast('未能载入专题历史，保留上次记录')})
    return ()=>{active=false}
  },[id,watchlist,clusterCount,activeUpdatedAt,watchedIdsKey,watchedSignal])
  return {backendSnapshots,backendChanges}
}
