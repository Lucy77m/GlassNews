import { useCallback, useEffect, useRef, useState } from 'react'
import type { BackendDebateResult, BackendDebateRun } from '@/contracts/backend'
import type { DebateSession, TopicCluster } from '@/contracts/glassnews'
import { debateSessionFromResult, debateSessionFromRun } from '@/lib/debate-session'
import { getPlatformAdapter } from '@/platform'
import { useDesktopSettings } from '@/settings/store'

type DesktopSettings = ReturnType<typeof useDesktopSettings>['settings']

export function useDebateRunner({ settings, activeCluster }: {
  settings: DesktopSettings
  activeCluster: TopicCluster | null
}) {
  const [backendDebates, setBackendDebates] = useState<Record<string, DebateSession>>({})
  const [backendDebateRuns, setBackendDebateRuns] = useState<BackendDebateRun[]>([])
  const [debateRunning, setDebateRunning] = useState(false)
  const [debateError, setDebateError] = useState<string | undefined>()
  /** 防重入锁：同一时刻只允许一个研判请求在飞。 */
  const debateInFlightRef = useRef(false)
  /** 请求序号：切换专题或重新发起时自增，用于丢弃过期响应。 */
  const debateRequestSeqRef = useRef(0)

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
    setBackendDebateRuns((current) => {
      const others = current.filter((run) => run.topicId !== topicId)
      return [...runs, ...others].sort(
        (a, b) => (Date.parse(b.startedAt) || 0) - (Date.parse(a.startedAt) || 0),
      )
    })
  }, [])

  // 切换专题时立刻作废在飞请求并清空过期错误 / 忙碌态。
  useEffect(() => {
    debateRequestSeqRef.current += 1
    debateInFlightRef.current = false
    setDebateRunning(false)
    setDebateError(undefined)
  }, [activeCluster?.id])

  const runActiveDebate = useCallback(async () => {
    if (debateInFlightRef.current) return
    if (!activeCluster) {
      setDebateError('当前暂无可研判的热点专题')
      return
    }
    const providerSlot = settings.byok.slots.fastDebateModel
    const provider = settings.byok.providers.find((item) => item.id === providerSlot.providerId)
    if (!provider || !provider.enabled) {
      setDebateError('请先在「设置 → 模型配置」启用多方研判模型')
      return
    }
    const clusterId = activeCluster.id
    const seq = debateRequestSeqRef.current + 1
    debateRequestSeqRef.current = seq
    debateInFlightRef.current = true
    const isCurrent = () => debateRequestSeqRef.current === seq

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
        setDebateError(result.error ?? '研判请求失败')
      } else {
        applyBackendDebate(result)
      }
      const runs = await getPlatformAdapter().backend.listDebateRuns(clusterId)
      if (isCurrent()) mergeBackendDebateRuns(clusterId, runs)
    } catch (error) {
      if (isCurrent()) {
        setDebateError(error instanceof Error ? error.message : '研判请求失败')
      }
    } finally {
      if (isCurrent()) {
        debateInFlightRef.current = false
        setDebateRunning(false)
      }
    }
  }, [
    activeCluster,
    applyBackendDebate,
    mergeBackendDebateRuns,
    settings.byok.debateMaxRounds,
    settings.byok.providers,
    settings.byok.slots.fastDebateModel,
  ])

  useEffect(() => {
    let active = true
    void getPlatformAdapter().backend.listDebateRuns().then((runs) => {
      if (!active) return
      setBackendDebateRuns(runs)
      const restored: Record<string, DebateSession> = {}
      for (const run of runs) {
        if (restored[run.topicId]) continue
        const session = debateSessionFromRun(run)
        if (session) restored[run.topicId] = session
      }
      setBackendDebates(restored)
    }).catch(() => {})
    return () => { active = false }
  }, [])

  return {
    setBackendDebates, backendDebateRuns, setBackendDebateRuns, debateRunning, debateError, activeDebate, runActiveDebate,
  }
}
