import { useEffect, useMemo, useState } from 'react'
import { RailColumn } from '@/components/common/RailColumn'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { PredictionCapsule, SwarmCohortSnapshot, TopicCluster } from '@/contracts/glassnews'
import { SWARM_DEPTH_ANCHORS, type SwarmBacktestPoint } from '@/contracts/swarm'
import type { SwarmRunnerState } from '@/app/hooks/useSwarmRunner'
import {
  buildSwarmCapsulePayload,
  computeAverageSentiment,
  computeBilingualGap,
  computePolarization,
  findInflectionPoint,
  resolveAnchorHour,
  resolveStepSnapshot,
} from '@/lib/swarm-engine'
import { cn } from '@/lib/utils'
import { getPaperPalette, type PaperThemeId } from '@/styles/palette'
import { CohortShiftBand } from './CohortShiftBand'
import { DualForkChart } from './DualForkChart'
import { SwarmEmptyState } from './SwarmEmptyState'
import { SwarmHeaderBar } from './SwarmHeaderBar'
import { SwarmKpiStrip } from './SwarmKpiStrip'
import { SwarmRail, type SwarmRailTab } from './SwarmRail'
import { SwarmTimelineBar } from './SwarmTimelineBar'

type SwarmViewProps = {
  clusters: TopicCluster[]
  cluster: TopicCluster
  runner: SwarmRunnerState
  backtest?: SwarmBacktestPoint[]
  paperTheme?: PaperThemeId
  rightRailCollapsed?: boolean
  playbackStep?: 6 | 12
  capsules?: PredictionCapsule[]
  onSelectCluster: (id: string) => void
  onResetDomain: () => void
  onInterview: (payload: {
    runId: string
    cohort: SwarmCohortSnapshot['cohorts'][number]
    stepHour: number
    activeVariables: string[]
  }) => void
  onSaveCapsule: (capsule: Omit<PredictionCapsule, 'id' | 'status' | 'createdAt'>) => void
  onOpenModelSettings: () => void
  onGoRealtime: () => void
  onApplySuggestedModel: () => void
}

export function SwarmView({
  clusters,
  cluster,
  runner,
  backtest = [],
  paperTheme = 'studio-white',
  rightRailCollapsed = false,
  playbackStep = 12,
  capsules = [],
  onSelectCluster,
  onInterview,
  onSaveCapsule,
  onOpenModelSettings,
  onGoRealtime,
  onApplySuggestedModel,
}: SwarmViewProps) {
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

  useEffect(() => {
    setCheckedVarIds([])
    setNotes([])
    setCustomInput('')
    setCustomError(null)
    setHour(24)
    setPlaying(false)
    setRailTab('assumptions')
  }, [cluster.id, activeRun?.id])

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
  const activeLabels = variables
    .filter((variable) => checkedVarIds.includes(variable.id))
    .map((variable) => variable.label)
  const hasConditions = checkedVarIds.length > 0 || notes.length > 0
  const accentHex = getPaperPalette(paperTheme).accent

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
      setCustomError('该自定义事件已添加')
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
          ...storedFork.notes.map((note) => `突发事件：${note}`),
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

  const header = (
    <SwarmHeaderBar
      clusters={clusters}
      cluster={cluster}
      onSelectCluster={onSelectCluster}
      depth={runner.depth}
      onDepthChange={runner.setDepth}
      running={running}
      stageLabel={runner.stageLabel}
      onRun={() => void runner.startBaseline()}
      onAbort={() => void runner.abort()}
      runs={runner.runs}
      activeRunId={runner.selectedRunId}
      onSelectRun={runner.selectRun}
      onDeleteRun={(runId) => {
        if (running) return
        if (!window.confirm('删除该推演记录及其全部分叉与访谈？此操作不可恢复。')) return
        void runner.removeRun(runId)
      }}
      tokensUsed={running ? runner.tokensUsed : (activeRun?.tokensUsed ?? runner.tokensUsed)}
      tokenBudget={running ? runner.tokenBudget : (activeRun?.tokenBudget ?? runner.tokenBudget)}
      usageEstimated={
        running ? runner.usageEstimated : (activeRun?.usageEstimated ?? runner.usageEstimated)
      }
      modelReady={slot.ready}
      modelReason={slot.reason}
      suggestionLabel={slot.suggestion?.label}
      onApplySuggestion={onApplySuggestedModel}
      onOpenModelSettings={onOpenModelSettings}
    />
  )

  if (!doc || timeline.length === 0) {
    return (
      <SplitWorkspace
        railPosition="right"
        collapsed={rightRailCollapsed}
        main={
          <section className="gn-sheet flex h-full flex-col">
            {header}
            <div className="min-h-0 flex-1">
              <SwarmEmptyState
                clusters={clusters}
                cluster={cluster}
                running={running}
                modelReady={slot.ready}
                modelReason={slot.reason}
                onRun={() => void runner.startBaseline()}
                onOpenModelSettings={onOpenModelSettings}
                onGoRealtime={onGoRealtime}
              />
            </div>
          </section>
        }
        rail={
          <RailColumn ariaLabel="推演设置与历史">
            <div className="gn-panel p-3 gn-caption text-[var(--ink-subtle)]">
              完成一次基准推演后，这里会显示假设条件、模拟发言、分叉记录与信源依据。
            </div>
          </RailColumn>
        }
      />
    )
  }

  return (
    <SplitWorkspace
      railPosition="right"
      collapsed={rightRailCollapsed}
      main={
        <section className="gn-sheet flex h-full flex-col overflow-hidden">
          {header}

          <div className="gn-section-py gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 pb-6">
            <div className={cn(rightRailCollapsed && 'mx-auto w-full max-w-[960px]')}>
              <div className="gn-caption flex flex-wrap items-center justify-between gap-2 text-[var(--ink-subtle)] tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className="rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-medium text-[var(--accent)]">
                    模拟推演 · 非真实发言
                  </span>
                  <span>
                    {activeRun?.doc?.seed.cohorts.length ?? 0} 个群体 · {anchors.length} 个锚点 ·{' '}
                    {activeRun?.model}
                  </span>
                </span>
                <span
                  className={cn(
                    'gn-meta rounded-[var(--r-xs)] px-2 py-0.5 font-medium',
                    isFork
                      ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                      : 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
                  )}
                >
                  {isFork ? `条件分叉 · 自 +${activeRun?.shockHour}h 起` : '基准趋势'}
                </span>
              </div>

              <h1 className="font-editorial gn-view-title mt-2 font-semibold tracking-[-0.025em] text-[var(--ink)]">
                {cluster.headline}
              </h1>

              <SwarmKpiStrip
                snapshot={currentSnapshot}
                baseline={baselineSnapshot}
                isForked={isFork}
                inflection={inflection}
                currentHour={currentSnapshot.stepHour}
              />

              <div className="mt-4">
                <DualForkChart
                  baseline={baselineDoc?.timeline ?? timeline}
                  forked={forkedTimeline}
                  currentHour={hour}
                  onSelectHour={setHour}
                  forkStartHour={isFork ? activeRun?.shockHour : undefined}
                  inflections={inflection ? [inflection.hour] : []}
                  backtest={backtest}
                />
              </div>

              <CohortShiftBand
                snapshot={currentSnapshot}
                baselineSnapshot={baselineSnapshot}
                isForked={isFork}
                onInterview={(cohort) => handleInterview(cohort.id)}
              />

              {gap.hasBoth && (
                <p className="gn-meta mt-2 text-[var(--ink-subtle)] tabular-nums">
                  中外预测温差：{gap.gapScore}/100（国内 {gap.cnAvg.toFixed(2)} · 海外{' '}
                  {gap.enAvg.toFixed(2)} · 综合情绪 {computeAverageSentiment(currentSnapshot).toFixed(2)}{' '}
                  · 极化度 {polarization}）
                </p>
              )}
            </div>
          </div>

          <SwarmTimelineBar
            currentHour={currentSnapshot.stepHour}
            hour={hour}
            stepHour={playbackStep}
            playing={playing}
            onTogglePlay={() => setPlaying((prev) => !prev)}
            onHourChange={setHour}
            ticks={ticks}
            accentColor={accentHex}
            hasConditions={hasConditions}
            conditionCount={checkedVarIds.length + notes.length}
            shockHour={shockHour}
            running={running}
            predictionReady={Boolean(prediction)}
            predictionSaved={predictionSaved}
            onResetConditions={resetConditions}
            onSavePrediction={handleSavePrediction}
            onFork={async () => {
              await runner.startFork({ variableIds: checkedVarIds, notes, shockHour })
            }}
            error={runner.error}
            compact={rightRailCollapsed}
          />
        </section>
      }
      rail={
        <RailColumn ariaLabel="假设条件与推演结论">
          <SwarmRail
            tab={railTab}
            onTabChange={setRailTab}
            cluster={cluster}
            snapshot={currentSnapshot}
            variables={variables}
            checkedVarIds={checkedVarIds}
            onToggleVariable={(id) =>
              setCheckedVarIds((prev) =>
                prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
              )
            }
            notes={notes}
            customInput={customInput}
            onCustomInputChange={setCustomInput}
            onAddNote={addNote}
            onRemoveNote={(note) => setNotes((prev) => prev.filter((item) => item !== note))}
            customError={customError}
            shockHour={shockHour}
            onShockHourChange={setShockHour}
            forkDisabled={running}
            onInterview={handleInterview}
            runs={runner.runs}
            activeRunId={activeRun?.id ?? ''}
            onSelectRun={runner.selectRun}
            brief={doc.brief}
            summaryWarning={doc.summaryWarning}
            predictions={doc.predictions}
            isFork={isFork}
          />
        </RailColumn>
      }
    />
  )
}
