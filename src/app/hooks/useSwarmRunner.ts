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
import { useI18n } from '@/i18n/useI18n'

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
  /** The saved runs could not be read, so an empty list says nothing. */
  historyFailed?: boolean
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
  const { t } = useI18n()
  const [runs, setRuns] = useState<BackendSwarmRun[]>([])
  const [detailDocs, setDetailDocs] = useState<Record<string, BackendSwarmRun>>({})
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
  const [historyFailed, setHistoryFailed] = useState(false)
  const clusterId = cluster?.id ?? ''
  const requestSeqRef = useRef(0)
  const reloadSeqRef = useRef(0)
  const activeTopicRef = useRef('')
  const runningRef = useRef(false)
  const liveRunIdRef = useRef('')
  const pendingMetaRef = useRef<PendingMeta | null>(null)
  const pendingAbortRef = useRef(false)
  const selectedRunIdRef = useRef('')
  const detailDocsRef = useRef<Record<string, BackendSwarmRun>>({})

  // 详情按需读取：列表接口只回摘要，避免每次刷新传输全部运行的时间轴 payload。
  const fetchDetails = useCallback(async (ids: string[]): Promise<BackendSwarmRun[]> => {
    const topic = activeTopicRef.current
    const unique = [...new Set(ids.filter(Boolean))]
    const results = await Promise.all(
      unique.map(async (id) => {
        try {
          const detail = await getPlatformAdapter().swarm.getRun(id)
          return detail && detail.topicId === topic ? detail : null
        } catch {
          return null
        }
      }),
    )
    return results.filter((run): run is BackendSwarmRun => Boolean(run))
  }, [])

  const storeDetails = useCallback((items: BackendSwarmRun[]) => {
    if (items.length === 0) return
    const next = { ...detailDocsRef.current }
    for (const item of items) next[item.id] = item
    detailDocsRef.current = next
    setDetailDocs(next)
  }, [])

  const slot = useMemo(
    () => resolveSwarmSlot(settings, credentials),
    [settings, credentials],
  )

  const reload = useCallback(async () => {
    const seq = reloadSeqRef.current + 1
    reloadSeqRef.current = seq
    if (!clusterId) {
      detailDocsRef.current = {}
      setDetailDocs({})
      setRuns([])
      return
    }
    try {
      const list = sortRuns(await getPlatformAdapter().swarm.listRuns(clusterId))
      if (reloadSeqRef.current !== seq || activeTopicRef.current !== clusterId) return
      // 只拉取当前选中/默认最新、基准以及分叉父链的完整详情。
      const byId = new Map(list.map((run) => [run.id, run]))
      const focusId =
        selectedRunIdRef.current && byId.has(selectedRunIdRef.current)
          ? selectedRunIdRef.current
          : (list[0]?.id ?? '')
      const wanted = new Set<string>()
      if (focusId) wanted.add(focusId)
      const baseline =
        list.find((run) => run.status === 'completed' && !run.parentRunId) ??
        list.find((run) => run.status === 'completed')
      if (baseline) wanted.add(baseline.id)
      let cursor = focusId ? byId.get(focusId) : undefined
      while (cursor?.parentRunId && byId.has(cursor.parentRunId)) {
        wanted.add(cursor.parentRunId)
        cursor = byId.get(cursor.parentRunId)
      }
      const fetched = await fetchDetails([...wanted])
      if (reloadSeqRef.current !== seq || activeTopicRef.current !== clusterId) return
      if (fetched.length > 0) {
        const next = { ...detailDocsRef.current }
        for (const detail of fetched) next[detail.id] = detail
        detailDocsRef.current = next
        setDetailDocs(next)
      }
      setRuns(list)
      setHistoryFailed(false)
    } catch {
      if (reloadSeqRef.current !== seq) return
      setRuns([])
      setHistoryFailed(true)
    }
  }, [clusterId, fetchDetails])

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
    selectedRunIdRef.current = ''
    detailDocsRef.current = {}
    setDetailDocs({})
    setSelectedRunId('')
    setHistoryFailed(false)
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
        selectedRunIdRef.current = event.runId
        setSelectedRunId(event.runId)
        setRunning(false)
        setStageLabel('')
        setLiveStatus(
          event.kind === 'done' ? 'completed' : event.kind === 'aborted' ? 'aborted' : 'failed',
        )
        if (event.kind === 'failed') setError(event.error ?? t('common.deductionFailed'))
        void reload()
      }
    })
  }, [clusterId, reload, t])

  const execute = useCallback(
    async (options: {
      parentRunId?: string
      variableIds?: string[]
      notes?: string[]
      shockHour?: 0 | 12 | 24
      depthOverride?: SwarmDepth
    }) => {
      if (!cluster) {
        setError(t('common.thereAreCurrentlyNoTopics'))
        return
      }
      if (!slot.ready) {
        setError(slot.reason ?? t('common.theDeductionModelIsNot'))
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
      setStageLabel(t('common.groupBaseIsBeingEstablished'))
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
          selectedRunIdRef.current = result.runId
          setSelectedRunId(result.runId)
          if (result.status) setLiveStatus(result.status)
        }
        if (!result.ok) {
          const raw = result.error ?? t('common.deductionNotCompleted')
          setError(
            slot.kind === 'ollama' && result.errorCode === 'provider_request'
              ? t('common.theLocalOllamaMayNot', { raw })
              : raw,
          )
        }
        await reload()
      } catch (caught) {
        if (requestSeqRef.current !== seq) return
        setError(caught instanceof Error ? caught.message : t('common.deductionRequestFailed'))
      } finally {
        if (requestSeqRef.current === seq) {
          runningRef.current = false
          pendingMetaRef.current = null
          setRunning(false)
          setStageLabel('')
        }
      }
    },
    [cluster, depth, reload, running, settings.byok.swarmTokenBudget, slot, t],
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
        setError(t('common.pleaseCompleteABaselineDeduction'))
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
    [execute, runs, t],
  )

  const abort = useCallback(async () => {
    const target =
      liveRunIdRef.current || runs.find((run) => run.status === 'running')?.id || undefined
    if (!target) {
      if (runningRef.current) {
        pendingAbortRef.current = true
        setStageLabel(t('common.deductionInProgress'))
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
  }, [runs, t])

  const selectRun = useCallback(
    (runId: string) => {
      if (!runId) return
      const cached = detailDocsRef.current[runId]
      if (cached?.doc) {
        selectedRunIdRef.current = runId
        setSelectedRunId(runId)
        return
      }
      const topic = activeTopicRef.current
      void getPlatformAdapter()
        .swarm.getRun(runId)
        .then((detail) => {
          if (activeTopicRef.current !== topic) return
          if (detail && detail.topicId === topic) storeDetails([detail])
          selectedRunIdRef.current = runId
          setSelectedRunId(runId)
        })
        .catch(() => {
          if (activeTopicRef.current !== topic) return
          selectedRunIdRef.current = runId
          setSelectedRunId(runId)
        })
    },
    [storeDetails],
  )

  const removeRun = useCallback(
    async (runId: string) => {
      const ok = await getPlatformAdapter().swarm.deleteRun(runId)
      if (!ok) {
        setError(t('common.theDeductionIsInProgress'))
        return
      }
      setError(undefined)
      if (selectedRunIdRef.current === runId) {
        selectedRunIdRef.current = ''
        setSelectedRunId('')
      }
      const next = { ...detailDocsRef.current }
      delete next[runId]
      detailDocsRef.current = next
      setDetailDocs(next)
      await reload()
    },
    [reload, t],
  )

  const runsWithDocs = useMemo(
    () =>
      runs.map((run) => {
        const detail = detailDocs[run.id]
        return detail ? { ...run, doc: detail.doc, fork: detail.fork ?? run.fork } : run
      }),
    [detailDocs, runs],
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
    () => selectActiveSwarmRun({ running, runs: runsWithDocs, selectedRunId, liveRun }),
    [liveRun, running, runsWithDocs, selectedRunId],
  )

  const baselineRun = useMemo(
    () =>
      runsWithDocs.find((run) => run.status === 'completed' && !run.parentRunId) ??
      runsWithDocs.find((run) => run.status === 'completed') ??
      null,
    [runsWithDocs],
  )

  const selectedId = selectedRunId || (runsWithDocs[0]?.id ?? '')

  return {
    runs: runsWithDocs,
    forks: runsWithDocs.filter((run) => Boolean(run.parentRunId)),
    activeRun,
    baselineRun,
    selectedRunId: selectedId,
    running,
    stageLabel,
    error,
    historyFailed,
    depth,
    slot,
    tokensUsed,
    tokenBudget,
    usageEstimated,
    setDepth,
    selectRun,
    startBaseline,
    startFork,
    abort,
    removeRun,
    reload,
  }
}
