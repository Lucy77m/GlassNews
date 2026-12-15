import {useEffect,useState} from 'react'
import type {BackendSnapshotRecord,BackendChangeRecord} from '@/contracts/backend'
import type {TopicCluster} from '@/contracts/glassnews'
import {getPlatformAdapter} from '@/platform'
import {showToast} from '@/lib/toast-store'

export function useTopicHistory(id:string|undefined,watchlist:boolean,clusters:TopicCluster[]){
  const [backendSnapshots,setSnapshots]=useState<BackendSnapshotRecord[]>([])
  const [backendChanges,setChanges]=useState<BackendChangeRecord[]>([])
  useEffect(()=>{
    if(!id && !watchlist)return
    let active=true
    const backend=getPlatformAdapter().backend
    void Promise.all([id?backend.listSnapshots(id):[],backend.listChanges(watchlist?undefined:id)])
      .then(([snapshots,changes])=>{
        if(!active)return
        setSnapshots(snapshots)
        setChanges(changes)
      }).catch(()=>{if(active)showToast('未能载入专题历史，保留上次记录')})
    return ()=>{active=false}
  },[id,watchlist,clusters])
  return {backendSnapshots,backendChanges}
}
