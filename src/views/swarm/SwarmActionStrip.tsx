import { useEffect, useMemo, useRef, useState } from 'react'
import type { PredictionCapsule, SwarmCohortSnapshot, TopicCluster } from '@/contracts/glassnews'
import { SWARM_DEPTH_ANCHORS } from '@/contracts/swarm'
import type { SwarmRunnerState } from '@/app/hooks/useSwarmRunner'
import { requestConfirm } from '@/lib/confirm-store'
import {
  buildSwarmCapsulePayload,
  computeAverageSentiment,
  computeBilingualGap,
  computePolarization,
  findInflectionPoint,
  resolveAnchorHour,
  resolveStepSnapshot,
} from '@/lib/swarm-engine'
import { getPaperPalette, type PaperThemeId } from '@/styles/palette'
import { SwarmHeaderBar } from './SwarmHeaderBar'
import type { SwarmRailTab } from './SwarmRail'
import { useI18n } from '@/i18n/useI18n'

export type SwarmInterviewPayload = {
  runId: string
  cohort: SwarmCohortSnapshot['cohorts'][number]
  stepHour: number
  activeVariables: string[]
}

/**
 * 推演视图控件与顶部动作条（由 SwarmView.tsx 抽离以控制行数上限）：
 * 统一承载时间轴/播放/变量/备注/分叉状态与 SwarmHeaderBar 渲染，不改变既有行为。
 */
export function useSwarmViewControls(options: {
  cluster: TopicCluster
  runner: SwarmRunnerState
  capsules: PredictionCapsule[]
  playbackStep: 6 | 12
  paperTheme?: PaperThemeId
  onInterview: (payload: SwarmInterviewPayload) => void
  onSaveCapsule: (capsule: Omit<PredictionCapsule, 'id' | 'status' | 'createdAt'>) => void
}) {
  const { cluster, runner, capsules, playbackStep, paperTheme, onInterview, onSaveCapsule } = options
  const { t } = useI18n()
  const mainScrollRef = useRef<HTMLDivElement | null>(null)
  const [hour, setHour] = useState(24)
  const [playing, setPlaying] = useState(false)
  const [railTab, setRailTab] = useState<SwarmRailTab>('assumptions')
  const [checkedVarIds, setCheckedVarIds] = useState<string[]>([])
  const [notes, setNotes] = useState<string[]>([])
  const [customInput, setCustomInput] = useState('')
  const [customError, setCustomError] = useState<string | null>(null)
  const [shockHour, setShockHour] = useState<0 | 12 | 24>(0)

  const { activeRun, baselineRun, running, slot } = runner
  const doc = activeRun?.doc
  const baselineDoc = activeRun?.parentRunId ? (baselineRun?.doc ?? doc) : doc
  const timeline = useMemo(() => doc?.timeline ?? [], [doc])
  const forkedTimeline = activeRun?.parentRunId ? timeline : undefined
  const anchors = doc?.anchors?.length ? doc.anchors : SWARM_DEPTH_ANCHORS.standard
  const ticks = useMemo(() => [...anchors].sort((a, b) => a - b), [anchors])

  const runResetKey = `${cluster.id}\n${activeRun?.id ?? ''}`
  const [prevRunResetKey, setPrevRunResetKey] = useState(runResetKey)
  if (prevRunResetKey !== runResetKey) {
    setPrevRunResetKey(runResetKey)
    setCheckedVarIds([])
    setNotes([])
    setCustomInput('')
    setCustomError(null)
    setHour(24)
    setPlaying(false)
    setRailTab('assumptions')
  }

  useEffect(() => {
    if (!playing) return
    const id = window.setInterval(() => {
      setHour((prev) => (prev >= 72 ? 0 : Math.min(72, prev + playbackStep)))
    }, 950)
    return () => window.clearInterval(id)
  }, [playing, playbackStep])

  const currentSnapshot = useMemo(
    () =>
      timeline.length > 0
        ? resolveStepSnapshot(timeline, hour)
        : { stepHour: hour, cohorts: [], syntheticPosts: [] },
    [hour, timeline],
  )
  const baselineSnapshot = useMemo(
    () =>
      baselineDoc && baselineDoc.timeline.length > 0
        ? resolveStepSnapshot(baselineDoc.timeline, hour)
        : currentSnapshot,
    [baselineDoc, currentSnapshot, hour],
  )

  const isFork = Boolean(activeRun?.parentRunId)
  const polarization = computePolarization(currentSnapshot)
  const gap = computeBilingualGap(currentSnapshot.cohorts)
  const inflection = findInflectionPoint(timeline)
  const variables = doc?.seed.variables ?? []
  const checkedVarIdSet = new Set(checkedVarIds)
  const activeLabels = variables
    .filter((variable) => checkedVarIdSet.has(variable.id))
    .map((variable) => variable.label)
  const hasConditions = checkedVarIds.length > 0 || notes.length > 0
  const accentHex = getPaperPalette(paperTheme ?? 'studio-white').accent

  const resetConditions = () => {
    setCheckedVarIds([])
    setNotes([])
    setCustomInput('')
    setCustomError(null)
    setShockHour(0)
  }

  const addNote = () => {
    const trimmed = customInput.trim()
    if (!trimmed) return
    if (notes.includes(trimmed)) {
      setCustomError(t('aiDesk.theCustomEventHasBeen'))
      return
    }
    setCustomError(null)
    setNotes((prev) => [...prev, trimmed])
    setCustomInput('')
  }

  const handleInterview = (cohortId: string) => {
    if (!activeRun) return
    const cohort = currentSnapshot.cohorts.find((item) => item.id === cohortId)
    if (!cohort) return
    const storedFork = activeRun.doc?.fork
    const runConditions = storedFork
      ? [
          ...storedFork.conditions,
          ...storedFork.notes.map((note) => t('common.breakingEvents', { note })),
        ]
      : []
    onInterview({
      runId: activeRun.id,
      cohort,
      stepHour: resolveAnchorHour(timeline, currentSnapshot.stepHour),
      activeVariables: runConditions,
    })
  }

  const prediction = activeRun?.doc?.predictions[0] ?? null
  const predictionSaved = Boolean(
    prediction && capsules.some((c) => c.clusterId === cluster.id && c.claim === prediction.claim && c.modelUsed === activeRun?.model),
  )

  const handleSavePrediction = () => {
    if (!activeRun?.doc || !prediction || predictionSaved) return
    onSaveCapsule(buildSwarmCapsulePayload({ clusterId: cluster.id, clusterHeadline: cluster.headline, modelUsed: activeRun.model, prediction }))
  }

  return {
    mainScrollRef, hour, setHour, playing, setPlaying, railTab, setRailTab,
    checkedVarIds, setCheckedVarIds, notes, setNotes, customInput, setCustomInput,
    customError, setCustomError, shockHour, setShockHour,
    activeRun, running, slot, doc, baselineDoc, timeline, forkedTimeline, anchors, ticks,
    currentSnapshot, baselineSnapshot, isFork, polarization, gap, inflection, variables,
    activeLabels, hasConditions, accentHex, resetConditions, addNote, handleInterview,
    prediction, predictionSaved, handleSavePrediction,
  }
}

export function SwarmActionStrip(props: {
  clusters: TopicCluster[]
  cluster: TopicCluster
  runner: SwarmRunnerState
  running: boolean
  activeRun: SwarmRunnerState['activeRun']
  slot: SwarmRunnerState['slot']
  tokensUsed: number
  tokenBudget: number
  usageEstimated: boolean
  onSelectCluster: (id: string) => void
  onApplySuggestedModel: () => void
  onOpenModelSettings: () => void
}) {
  const { t } = useI18n()
  const { clusters, cluster, runner, running, slot } = props
  return (
    <SwarmHeaderBar
      clusters={clusters}
      cluster={cluster}
      onSelectCluster={props.onSelectCluster}
      depth={runner.depth}
      onDepthChange={runner.setDepth}
      running={running}
      stageLabel={runner.stageLabel}
      onRun={() => void runner.startBaseline()}
      onAbort={() => void runner.abort()}
      runs={runner.runs}
      activeRunId={runner.selectedRunId}
      onSelectRun={runner.selectRun}
      onDeleteRun={async (runId) => {
        if (running) return
        const confirmed = await requestConfirm({
          title: t('r31.confirm.deleteRunTitle', { title: cluster.headline }),
          body: t('aiDesk.deleteThisSimulationRunAnd'),
          confirmLabel: t('settings.delete'),
          danger: true,
        })
        if (confirmed) void runner.removeRun(runId)
      }}
      tokensUsed={props.tokensUsed}
      tokenBudget={props.tokenBudget}
      usageEstimated={props.usageEstimated}
      modelReady={slot.ready}
      modelReason={slot.reason}
      suggestionLabel={slot.suggestion?.label}
      onApplySuggestion={props.onApplySuggestedModel}
      onOpenModelSettings={props.onOpenModelSettings}
    />
  )
}
