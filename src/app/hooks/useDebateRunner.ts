import { useCallback, useEffect, useRef, useState } from 'react'
import type { BackendDebateResult, BackendDebateRun } from '@/contracts/backend'
import type { DebateSession, TopicCluster } from '@/contracts/glassnews'
import { debateSessionFromResult, debateSessionFromRun, mergeDebateRunsForTopic } from '@/lib/debate-session'
import { getPlatformAdapter } from '@/platform'
import { useDesktopSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import { resolveModelSlotReadiness } from '@/core/model-slot-pure'

type DesktopSettings = ReturnType<typeof useDesktopSettings>['settings']
type CredentialMap = Record<string, { configured?: boolean } | undefined>

export function useDebateRunner({ settings, activeCluster, credentials }: {
  settings: DesktopSettings
  activeCluster: TopicCluster | null
  /** R29：传入凭据表时在发起前预检云端槽位密钥（省略时保持旧调用兼容）。 */
  credentials?: CredentialMap
}) {
  const { t } = useI18n()
  
  const [backendDebates, setBackendDebates] = useState<Record<string, DebateSession>>({})
  const [backendDebateRuns, setBackendDebateRuns] = useState<BackendDebateRun[]>([])
  const [states,setStates]=useState<Record<string,{busy?:boolean;error?:string}>>({})
  const topic=activeCluster?.id??''
  const debateRunning=!!states[topic]?.busy
  const debateError=states[topic]?.error
  const [historyFailed, setHistoryFailed] = useState(false)
  const debateInFlightRef=useRef(new Map<string,number>())
  const debateRequestSeqRef=useRef(0)
  const activeDebate = activeCluster ? backendDebates[activeCluster.id] : undefined

  const applyBackendDebate = useCallback((result: BackendDebateResult) => {
    const session = debateSessionFromResult(result)
    if (!session || !result.clusterId) return
    setBackendDebates((current) => ({ ...current, [result.clusterId!]: session }))
  }, [])

  /**
   * 按 topicId 增量合并运行历史：只替换该专题的记录再按时间倒序合并，
   * 绝不用单专题查询结果覆盖全局列表（否则切专题后其它专题历史会凭空消失）。
   */
  const mergeBackendDebateRuns = useCallback((topicId: string, runs: BackendDebateRun[]) => {
    setBackendDebateRuns((current) => mergeDebateRunsForTopic(current, topicId, runs))
  }, [])

  useEffect(()=>{
    const id=activeCluster?.id
    if(!id) return
    let active=true
    void getPlatformAdapter().backend.listDebateRuns(id).then(runs=>{
      if (!active) return
      setHistoryFailed(false)
      if (!debateInFlightRef.current.has(id)) mergeBackendDebateRuns(id,runs)
    }).catch(()=>{ if (active) setHistoryFailed(true) })
    return ()=>{active=false}
  }, [activeCluster?.id, mergeBackendDebateRuns])

  const runActiveDebate = useCallback(async () => {
    if (debateInFlightRef.current.has(topic)) return
    const patch=(values:{busy?:boolean;error?:string})=>setStates(s=>({...s,[topic]:{...s[topic],...values}}))
    const setDebateError=(error?:string)=>patch({error})
    const setDebateRunning=(busy:boolean)=>patch({busy})
    if (!activeCluster) {
      setDebateError(t('common.thereAreCurrentlyNoHot'))
      return
    }
    if (credentials) {
      const readiness = resolveModelSlotReadiness(settings.byok, credentials, 'fastDebateModel')
      if (!readiness.ready) {
        setDebateError(readiness.reason === 'credential_missing'
          ? t('aiDesk.modelCredentialMissingPrecheck')
          : t('aiDesk.modelProviderUnavailablePrecheck'))
        return
      }
    }
    const providerSlot = settings.byok.slots.fastDebateModel
    const provider = settings.byok.providers.find((item) => item.id === providerSlot.providerId)
    if (!provider || !provider.enabled) {
      setDebateError(t('common.pleaseFirstEnableTheMulti'))
      return
    }
    const clusterId = activeCluster.id
    const seq = debateRequestSeqRef.current + 1
    debateRequestSeqRef.current = seq
    debateInFlightRef.current.set(clusterId,seq)
    const isCurrent = () => debateInFlightRef.current.get(clusterId) === seq

    setDebateError(undefined)
    setDebateRunning(true)
    try {
      const result = await getPlatformAdapter().backend.runDebate({
        clusterId,
        providerId: provider.id,
        baseUrl: provider.baseUrl,
        model: providerSlot.model,
        kind: provider.kind,
        maxRounds: settings.byok.debateMaxRounds,
      })
      if (!isCurrent()) return
      if (!result.ok) {
        setDebateError(result.error ?? t('common.researchAndJudgmentRequestFailed'))
      } else {
        applyBackendDebate(result)
      }
      const runs = await getPlatformAdapter().backend.listDebateRuns(clusterId)
      if (isCurrent()) mergeBackendDebateRuns(clusterId, runs)
    } catch (error) {
      if (isCurrent()) {
        setDebateError(error instanceof Error ? error.message : t('common.researchAndJudgmentRequestFailed'))
      }
    } finally {
      if (isCurrent()) {
        debateInFlightRef.current.delete(clusterId)
        setDebateRunning(false)
      }
    }
  }, [
    activeCluster, topic,
    applyBackendDebate,
    mergeBackendDebateRuns,
    credentials,
    settings.byok,
    t,
  ])

  const readAllRuns = useCallback(async () => {
    try {
      const runs = await getPlatformAdapter().backend.listDebateRuns()
      setBackendDebateRuns(runs)
      setHistoryFailed(false)
      const restored: Record<string, DebateSession> = {}
      for (const run of runs) {
        if (restored[run.topicId]) continue
        const session = debateSessionFromRun(run)
        if (session) restored[run.topicId] = session
      }
      setBackendDebates((current) => ({ ...restored, ...current }))
    } catch {
      setHistoryFailed(true)
    }
  }, [])

  useEffect(() => { void readAllRuns() }, [readAllRuns])

  return {
    setBackendDebates, backendDebateRuns, setBackendDebateRuns, debateRunning, debateError, activeDebate, runActiveDebate,
    /** Set only while the saved runs could not be read. */
    retryDebateHistory: historyFailed ? () => void readAllRuns() : undefined,
  }
}
