import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SwarmCohortSnapshot, TopicCluster } from '@/contracts/glassnews'
import type {
  BackendSwarmInput,
  BackendSwarmRun,
  SwarmDepth,
  SwarmProgressEvent,
} from '@/contracts/swarm'
import { resolveSwarmSlot, type SwarmSlotResolution } from '@/lib/swarm-engine'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'

type CredentialMap = Record<string, { configured: boolean } | undefined>

export type SwarmRunnerState = {
  runs: BackendSwarmRun[]
  forks: BackendSwarmRun[]
  activeRun: BackendSwarmRun | null
  baselineRun: BackendSwarmRun | null
  selectedRunId: string
  running: boolean
  stageLabel: string
  error?: string
  depth: SwarmDepth
  slot: SwarmSlotResolution
  tokensUsed: number
  tokenBudget: number
  usageEstimated: boolean
  setDepth: (depth: SwarmDepth) => void
  selectRun: (runId: string) => void
  startBaseline: () => Promise<void>
  startFork: (options: {
    variableIds?: string[]
    notes?: string[]
    shockHour?: 0 | 12 | 24
  }) => Promise<void>
  abort: () => Promise<void>
  removeRun: (runId: string) => Promise<void>
  reload: () => Promise<void>
}

function sortRuns(runs: BackendSwarmRun[]): BackendSwarmRun[] {
  return [...runs].sort(
    (a, b) => (Date.parse(b.startedAt) || 0) - (Date.parse(a.startedAt) || 0),
  )
}

export function useSwarmRunner({
  settings,
  cluster,
  credentials,
}: {
  settings: SettingsV1
  cluster: TopicCluster | null
  credentials: CredentialMap
}): SwarmRunnerState {
  const [runs, setRuns] = useState<BackendSwarmRun[]>([])
  const [selectedRunId, setSelectedRunId] = useState('')
  const [running, setRunning] = useState(false)
  const [stageLabel, setStageLabel] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [depth, setDepth] = useState<SwarmDepth>('standard')
  const [liveRunId, setLiveRunId] = useState('')
  const [liveTimeline, setLiveTimeline] = useState<SwarmCohortSnapshot[]>([])
  const [liveBrief, setLiveBrief] = useState('')
  const [tokensUsed, setTokensUsed] = useState(0)
  const [tokenBudget, setTokenBudget] = useState(settings.byok.swarmTokenBudget)
  const [usageEstimated, setUsageEstimated] = useState(false)
  const clusterId = cluster?.id ?? ''
  const requestSeqRef = useRef(0)

  const slot = useMemo(
    () => resolveSwarmSlot(settings, credentials),
    [settings, credentials],
  )

  const reload = useCallback(async () => {
    if (!clusterId) {
      setRuns([])
      return
    }
    try {
      const list = await getPlatformAdapter().swarm.listRuns(clusterId)
      setRuns(sortRuns(list))
    } catch {
      setRuns([])
    }
  }, [clusterId])

  useEffect(() => {
    setRunning(false)
    setError(undefined)
    setStageLabel('')
    setLiveRunId('')
    setLiveTimeline([])
    setLiveBrief('')
    setSelectedRunId('')
    void reload()
  }, [clusterId, reload])

  // 实时进度流：只接受本专题正在运行的推演事件。
  useEffect(() => {
    return getPlatformAdapter().swarm.onEvent((event: SwarmProgressEvent) => {
      setLiveRunId(event.runId)
      setTokensUsed(event.tokensUsed)
      setTokenBudget(event.tokenBudget)
      setUsageEstimated(event.usageEstimated)
      if (event.label) setStageLabel(event.label)
      if (event.timeline && event.timeline.length > 0) setLiveTimeline(event.timeline)
      if (event.brief) setLiveBrief(event.brief)
      if (event.kind === 'done' || event.kind === 'aborted' || event.kind === 'failed') {
        setRunning(false)
        if (event.kind === 'failed') setError(event.error ?? '推演失败')
        void reload()
      }
    })
  }, [reload])

  const execute = useCallback(
    async (options: {
      parentRunId?: string
      variableIds?: string[]
      notes?: string[]
      shockHour?: 0 | 12 | 24
    }) => {
      if (!cluster) {
        setError('当前暂无可推演的议题')
        return
      }
      if (!slot.ready) {
        setError(slot.reason ?? '推演模型未就绪，请先在「设置 → 模型配置」启用模型')
        return
      }
      if (running) return
      const seq = requestSeqRef.current + 1
      requestSeqRef.current = seq
      setRunning(true)
      setError(undefined)
      setStageLabel('正在建立群体底座…')
      setLiveTimeline([])
      setLiveBrief('')
      setTokensUsed(0)
      setTokenBudget(settings.byok.swarmTokenBudget)
      setUsageEstimated(false)

      const input: BackendSwarmInput = {
        clusterId: cluster.id,
        providerId: slot.providerId,
        baseUrl: slot.baseUrl,
        model: slot.model,
        kind: slot.kind,
        depth,
        variableIds: options.variableIds,
        customNotes: options.notes,
        parentRunId: options.parentRunId,
        shockHour: options.shockHour ?? 0,
      }
      try {
        const result = await getPlatformAdapter().swarm.run(input)
        if (requestSeqRef.current !== seq) return
        if (result.runId) setSelectedRunId(result.runId)
        if (!result.ok) setError(result.error ?? '推演未完成')
        await reload()
      } catch (caught) {
        if (requestSeqRef.current !== seq) return
        setError(caught instanceof Error ? caught.message : '推演请求失败')
      } finally {
        if (requestSeqRef.current === seq) {
          setRunning(false)
          setStageLabel('')
        }
      }
    },
    [cluster, depth, reload, running, settings.byok.swarmTokenBudget, slot],
  )

  const startBaseline = useCallback(async () => {
    await execute({})
  }, [execute])

  const startFork = useCallback(
    async (options: { variableIds?: string[]; notes?: string[]; shockHour?: 0 | 12 | 24 }) => {
      const parent =
        runs.find((run) => run.status === 'completed' && !run.parentRunId) ??
        runs.find((run) => run.status === 'completed') ??
        null
      if (!parent) {
        setError('请先完成一次基准推演，再尝试条件分叉')
        return
      }
      await execute({
        parentRunId: parent.id,
        variableIds: options.variableIds,
        notes: options.notes,
        shockHour: options.shockHour ?? 0,
      })
    },
    [execute, runs],
  )

  const abort = useCallback(async () => {
    const target = runs.find((run) => run.status === 'running')
    await getPlatformAdapter().swarm.abort(target?.id)
    setRunning(false)
    setStageLabel('')
  }, [runs])

  const removeRun = useCallback(
    async (runId: string) => {
      await getPlatformAdapter().swarm.deleteRun(runId)
      if (selectedRunId === runId) setSelectedRunId('')
      await reload()
    },
    [reload, selectedRunId],
  )

  const activeRun = useMemo(() => {
    const target =
      runs.find((run) => run.id === selectedRunId) ?? runs[0] ?? null
    if (!target) return null
    if (liveRunId !== target.id || liveTimeline.length === 0) return target
    if (target.status !== 'running' && !running) return target
    return {
      ...target,
      doc: target.doc
        ? {
            ...target.doc,
            timeline: liveTimeline,
            brief: liveBrief || target.doc.brief,
          }
        : target.doc,
    }
  }, [liveBrief, liveRunId, liveTimeline, running, runs, selectedRunId])

  const baselineRun = useMemo(
    () =>
      runs.find((run) => run.status === 'completed' && !run.parentRunId) ??
      runs.find((run) => run.status === 'completed') ??
      null,
    [runs],
  )

  return {
    runs,
    forks: runs.filter((run) => Boolean(run.parentRunId)),
    activeRun,
    baselineRun,
    selectedRunId: selectedRunId || (runs[0]?.id ?? ''),
    running,
    stageLabel,
    error,
    depth,
    slot,
    tokensUsed,
    tokenBudget,
    usageEstimated,
    setDepth,
    selectRun: setSelectedRunId,
    startBaseline,
    startFork,
    abort,
    removeRun,
    reload,
  }
}
