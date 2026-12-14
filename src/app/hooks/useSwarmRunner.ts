import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SwarmCohortSnapshot, TopicCluster } from '@/contracts/glassnews'
import type {
  BackendSwarmInput,
  BackendSwarmRun,
  SwarmDepth,
  SwarmProgressEvent,
  SwarmRunDoc,
  SwarmRunStatus,
  SwarmSeed,
} from '@/contracts/swarm'
import { SWARM_DEPTH_ANCHORS } from '@/contracts/swarm'
import {
  resolveSwarmSlot,
  selectActiveSwarmRun,
  shouldAcceptSwarmEvent,
  type SwarmSlotResolution,
} from '@/lib/swarm-engine'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'

type CredentialMap = Record<string, { configured: boolean } | undefined>
type RunKind = BackendSwarmInput['kind']
type LiveMeta = {
  runId: string
  depth: SwarmDepth
  model: string
  providerId: string
  kind: RunKind
  startedAt: string
  parentRunId?: string
  shockHour: number
}
type PendingMeta = Omit<LiveMeta, 'runId'>

const EMPTY_SEED: SwarmSeed = {
  cohorts: [],
  variables: [],
  anchorSummary: '',
  anchorPolarization: 0,
  bilingual: { hasBoth: false, cnAvg: 0, enAvg: 0, gapScore: 0 },
}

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
  const [liveMeta, setLiveMeta] = useState<LiveMeta | null>(null)
  const [liveStatus, setLiveStatus] = useState<SwarmRunStatus>('running')
  const [liveSeed, setLiveSeed] = useState<SwarmSeed | null>(null)
  const [liveAnchors, setLiveAnchors] = useState<number[] | null>(null)
  const [liveFork, setLiveFork] = useState<SwarmRunDoc['fork'] | null>(null)
  const [liveTimeline, setLiveTimeline] = useState<SwarmCohortSnapshot[]>([])
  const [liveBrief, setLiveBrief] = useState('')
  const [tokensUsed, setTokensUsed] = useState(0)
  const [tokenBudget, setTokenBudget] = useState(settings.byok.swarmTokenBudget)
  const [usageEstimated, setUsageEstimated] = useState(false)
  const clusterId = cluster?.id ?? ''
  const requestSeqRef = useRef(0)
  const reloadSeqRef = useRef(0)
  const activeTopicRef = useRef('')
  const runningRef = useRef(false)
  const liveRunIdRef = useRef('')
  const pendingMetaRef = useRef<PendingMeta | null>(null)
  const pendingAbortRef = useRef(false)

  const slot = useMemo(
    () => resolveSwarmSlot(settings, credentials),
    [settings, credentials],
  )

  const reload = useCallback(async () => {
    const seq = reloadSeqRef.current + 1
    reloadSeqRef.current = seq
    if (!clusterId) {
      setRuns([])
      return
    }
    try {
      const list = await getPlatformAdapter().swarm.listRuns(clusterId)
      if (reloadSeqRef.current !== seq) return
      setRuns(sortRuns(list))
    } catch {
      if (reloadSeqRef.current !== seq) return
      setRuns([])
    }
  }, [clusterId])

  // 切换专题：作废在飞请求和过期列表响应，并中止上一个专题仍在消耗额度的推演。
  useEffect(() => {
    const previousTopic = activeTopicRef.current
    if (previousTopic && previousTopic !== clusterId) {
      const previousRun = liveRunIdRef.current
      if (runningRef.current && previousRun) {
        void getPlatformAdapter().swarm.abort(previousRun).catch(() => {})
      }
    }
    activeTopicRef.current = clusterId
    requestSeqRef.current += 1
    reloadSeqRef.current += 1
    runningRef.current = false
    liveRunIdRef.current = ''
    pendingMetaRef.current = null
    pendingAbortRef.current = false
    setRunning(false)
    setError(undefined)
    setStageLabel('')
    setLiveRunId('')
    setLiveMeta(null)
    setLiveStatus('running')
    setLiveSeed(null)
    setLiveAnchors(null)
    setLiveFork(null)
    setLiveTimeline([])
    setLiveBrief('')
    setTokensUsed(0)
    setSelectedRunId('')
    void reload()
  }, [clusterId, reload])

  // 实时进度流：只接受本 hook 发起且归属当前专题的运行事件。
  useEffect(() => {
    if (!clusterId) return
    return getPlatformAdapter().swarm.onEvent((event: SwarmProgressEvent) => {
      if (
        !shouldAcceptSwarmEvent({
          eventTopicId: event.topicId,
          eventRunId: event.runId,
          clusterId,
          running: runningRef.current,
          liveRunId: liveRunIdRef.current,
        })
      ) {
        return
      }
      if (liveRunIdRef.current !== event.runId) liveRunIdRef.current = event.runId
      if (pendingAbortRef.current) {
        pendingAbortRef.current = false
        void getPlatformAdapter().swarm.abort(event.runId).catch(() => {})
      }
      setLiveRunId(event.runId)
      const pending = pendingMetaRef.current
      setLiveMeta((prev) =>
        prev && prev.runId === event.runId
          ? prev
          : pending
            ? { runId: event.runId, ...pending }
            : prev,
      )
      setTokensUsed(event.tokensUsed)
      setTokenBudget(event.tokenBudget)
      setUsageEstimated(event.usageEstimated)
      if (event.label) setStageLabel(event.label)
      if (event.seed) setLiveSeed((prev) => prev ?? event.seed ?? null)
      if (event.anchors) setLiveAnchors((prev) => prev ?? event.anchors ?? null)
      if (event.fork) setLiveFork((prev) => prev ?? event.fork ?? null)
      if (event.timeline && event.timeline.length > 0) setLiveTimeline(event.timeline)
      if (event.brief) setLiveBrief(event.brief)
      if (event.kind === 'done' || event.kind === 'aborted' || event.kind === 'failed') {
        runningRef.current = false
        pendingMetaRef.current = null
        setRunning(false)
        setStageLabel('')
        setLiveStatus(
          event.kind === 'done' ? 'completed' : event.kind === 'aborted' ? 'aborted' : 'failed',
        )
        if (event.kind === 'failed') setError(event.error ?? '推演失败')
        void reload()
      }
    })
  }, [clusterId, reload])

  const execute = useCallback(
    async (options: {
      parentRunId?: string
      variableIds?: string[]
      notes?: string[]
      shockHour?: 0 | 12 | 24
      depthOverride?: SwarmDepth
    }) => {
      if (!cluster) {
        setError('当前暂无可推演的议题')
        return
      }
      if (!slot.ready) {
        setError(slot.reason ?? '推演模型未就绪，请先在「设置 → 模型配置」启用模型')
        return
      }
      if (running || runningRef.current) return
      const seq = requestSeqRef.current + 1
      requestSeqRef.current = seq
      const runDepth = options.depthOverride ?? depth
      pendingMetaRef.current = {
        depth: runDepth,
        model: slot.model,
        providerId: slot.providerId,
        kind: slot.kind,
        startedAt: new Date().toISOString(),
        parentRunId: options.parentRunId,
        shockHour: options.shockHour ?? 0,
      }
      runningRef.current = true
      liveRunIdRef.current = ''
      pendingAbortRef.current = false
      setRunning(true)
      setError(undefined)
      setStageLabel('正在建立群体底座…')
      setLiveRunId('')
      setLiveMeta(null)
      setLiveStatus('running')
      setLiveSeed(null)
      setLiveAnchors(null)
      setLiveFork(null)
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
        depth: runDepth,
        variableIds: options.variableIds,
        customNotes: options.notes,
        parentRunId: options.parentRunId,
        shockHour: options.shockHour ?? 0,
      }
      try {
        const result = await getPlatformAdapter().swarm.run(input)
        if (requestSeqRef.current !== seq) return
        if (result.runId) {
          if (!liveRunIdRef.current) liveRunIdRef.current = result.runId
          setLiveRunId((prev) => prev || result.runId || '')
          setSelectedRunId(result.runId)
          if (result.status) setLiveStatus(result.status)
        }
        if (!result.ok) {
          const raw = result.error ?? '推演未完成'
          setError(
            slot.kind === 'ollama' && result.errorCode === 'provider_request'
              ? `${raw}（本地 Ollama 可能未启动，可在顶部一键改用已就绪模型）`
              : raw,
          )
        }
        await reload()
      } catch (caught) {
        if (requestSeqRef.current !== seq) return
        setError(caught instanceof Error ? caught.message : '推演请求失败')
      } finally {
        if (requestSeqRef.current === seq) {
          runningRef.current = false
          pendingMetaRef.current = null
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
        depthOverride: parent.depth,
      })
    },
    [execute, runs],
  )

  const abort = useCallback(async () => {
    const target =
      liveRunIdRef.current || runs.find((run) => run.status === 'running')?.id || undefined
    if (!target) {
      if (runningRef.current) {
        pendingAbortRef.current = true
        setStageLabel('正在中止推演…')
      }
      return
    }
    try {
      await getPlatformAdapter().swarm.abort(target)
    } catch {
      // 中止请求失败时仍复位本地忙碌态，后端可能在完成事件里给出终态
    }
    runningRef.current = false
    pendingMetaRef.current = null
    setRunning(false)
    setStageLabel('')
  }, [runs])

  const removeRun = useCallback(
    async (runId: string) => {
      const ok = await getPlatformAdapter().swarm.deleteRun(runId)
      if (!ok) {
        setError('推演进行中或记录不存在，无法删除；请先中止推演后再删除')
        return
      }
      setError(undefined)
      if (selectedRunId === runId) setSelectedRunId('')
      await reload()
    },
    [reload, selectedRunId],
  )

  const liveRun = useMemo<BackendSwarmRun | null>(() => {
    if (!clusterId || !liveRunId || !liveMeta || liveMeta.runId !== liveRunId) return null
    if (liveTimeline.length === 0) return null
    const doc: SwarmRunDoc = {
      seed: liveSeed ?? EMPTY_SEED,
      anchors:
        liveAnchors && liveAnchors.length > 0
          ? liveAnchors
          : [...SWARM_DEPTH_ANCHORS[liveMeta.depth]],
      timeline: liveTimeline,
      steps: [],
      brief: liveBrief,
      predictions: [],
      fork: liveFork ?? undefined,
    }
    return {
      id: liveRunId,
      topicId: clusterId,
      providerId: liveMeta.providerId,
      providerKind: liveMeta.kind,
      model: liveMeta.model,
      status: liveStatus,
      depth: liveMeta.depth,
      parentRunId: liveMeta.parentRunId,
      shockHour: liveMeta.shockHour,
      tokenBudget,
      tokensUsed,
      usageEstimated,
      startedAt: liveMeta.startedAt,
      doc,
    }
  }, [
    clusterId,
    liveAnchors,
    liveBrief,
    liveFork,
    liveMeta,
    liveRunId,
    liveSeed,
    liveStatus,
    liveTimeline,
    tokenBudget,
    tokensUsed,
    usageEstimated,
  ])

  const activeRun = useMemo(
    () => selectActiveSwarmRun({ running, runs, selectedRunId, liveRun }),
    [liveRun, running, runs, selectedRunId],
  )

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
