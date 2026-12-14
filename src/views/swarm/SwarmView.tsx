import { useEffect, useRef, useState } from 'react'
import { Pause, Play, Plus, RotateCcw, Square, X } from 'lucide-react'
import {
  DuePresetPicker,
  defaultCustomDueLocalValue,
  resolveDueAt,
  isDuePresetValid,
} from '@/components/common/DuePresetPicker'
import { EditorialButton } from '@/components/common/EditorialButton'
import { RailColumn } from '@/components/common/RailColumn'
import { TopicTabStrip } from '@/components/common/TopicTabStrip'
import { GlassButton, GlassCounter, GlassSlideToConfirm } from '@/components/liquid-glass'
import Checkbox from '@/components/liquid-glass/controls/Checkbox'
import RangeSlider from '@/components/liquid-glass/controls/RangeSlider'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { PredictionCapsule, SwarmCohortSnapshot, SwarmSimulation, TopicCluster } from '@/contracts/glassnews'
import { AnalysisUnavailable } from '@/components/common/AnalysisUnavailable'
import { getSwarm } from '@/data/mock'
import type { ReviewDuePresetId } from '@/lib/review-queue'
import { computeForkedSwarm, resolveStepSnapshot } from '@/lib/swarm-engine'
import { cn } from '@/lib/utils'
import { getPaperPalette, type PaperThemeId } from '@/styles/palette'
import { CohortShiftBand } from './CohortShiftBand'
import { DualForkChart } from './DualForkChart'

type SwarmViewProps = {
  clusters: TopicCluster[]
  cluster: TopicCluster
  stepHour?: 6 | 12
  paperTheme?: PaperThemeId
  rightRailCollapsed?: boolean
  onSelectCluster: (id: string) => void
  onResetDomain: () => void
  onInterview: (
    cohort: SwarmCohortSnapshot['cohorts'][number],
    context: { hour: number; activeVariables: string[] },
  ) => void
  onSaveCapsule: (capsule: Omit<PredictionCapsule, 'id' | 'status' | 'createdAt'>) => void
}

type ClusterForkState = {
  checkedVarIds: string[]
  customNotes: string[]
  appliedVarIds: string[]
  appliedNotes: string[]
  forkedTimeline?: SwarmCohortSnapshot[]
  forkedBrief?: string
}

const TIMELINE_TICKS = [0, 12, 24, 48, 72]

export function SwarmView(props: SwarmViewProps) {
  const swarm = getSwarm(props.cluster.id)
  if (!swarm) return <AnalysisUnavailable clusters={props.clusters} cluster={props.cluster} kind="swarm" onSelectCluster={props.onSelectCluster} />
  return <SwarmContent {...props} swarm={swarm} />
}

function SwarmContent({
  swarm,
  clusters,
  cluster,
  stepHour = 6,
  paperTheme = 'studio-white',
  rightRailCollapsed = false,
  onSelectCluster,
  onResetDomain,
  onInterview,
  onSaveCapsule,
}: SwarmViewProps & { swarm: SwarmSimulation }) {
  const accentHex = getPaperPalette(paperTheme).accent
  const [hour, setHour] = useState(24)
  const [playing, setPlaying] = useState(false)
  const [customInput, setCustomInput] = useState('')
  const [customError, setCustomError] = useState<string | null>(null)
  const [duePreset, setDuePreset] = useState<ReviewDuePresetId>('72h')
  const [customDueAt, setCustomDueAt] = useState(() => defaultCustomDueLocalValue(3))
  const [forkStates, setForkStates] = useState<Record<string, ClusterForkState>>({})
  const [isRunning, setIsRunning] = useState(false)
  const [runProgress, setRunProgress] = useState(0)
  const runTimerRef = useRef<number | null>(null)
  const runResolveRef = useRef<(() => void) | null>(null)

  const currentFork: ClusterForkState = forkStates[cluster.id] ?? {
    checkedVarIds: [],
    customNotes: [],
    appliedVarIds: [],
    appliedNotes: [],
  }

  const clearRunTimers = () => {
    if (runTimerRef.current !== null) {
      window.clearInterval(runTimerRef.current)
      runTimerRef.current = null
    }
    runResolveRef.current?.()
    runResolveRef.current = null
  }

  useEffect(() => {
    setPlaying(false)
    clearRunTimers()
    setIsRunning(false)
    setRunProgress(0)
    setCustomError(null)
  }, [cluster.id])

  useEffect(() => {
    if (!playing) return
    const id = window.setInterval(() => {
      setHour((prev) => (prev >= 72 ? 0 : Math.min(72, prev + stepHour)))
    }, 950)
    return () => window.clearInterval(id)
  }, [playing, stepHour])

  useEffect(() => () => clearRunTimers(), [])

  if (clusters.length === 0) {
    return (
      <SplitWorkspace
        collapsed={rightRailCollapsed}
        main={
          <section
            aria-label="趋势推演主图与时间轴"
            className="gn-sheet flex h-full items-center justify-center p-8 text-center"
          >
            <div className="max-w-md">
              <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
                当前筛选领域下暂无推演议题
              </h1>
              <p className="gn-body mt-2 text-[var(--ink-muted)]">
                切换回全部领域即可继续查看趋势推演与模拟群体分析。
              </p>
              <div className="mt-5 flex justify-center">
                <EditorialButton variant="primary" size="md" onClick={onResetDomain}>
                  返回全部领域
                </EditorialButton>
              </div>
            </div>
          </section>
        }
        rail={
          <RailColumn ariaLabel="假设条件与模拟群体发言">
            <div className="gn-panel p-4 text-center gn-caption text-[var(--ink-subtle)]">
              清除领域筛选后恢复假设条件配置。
            </div>
          </RailColumn>
        }
      />
    )
  }

  const isDirty = (() => {
    const a = [...currentFork.checkedVarIds].sort().join('|')
    const b = [...currentFork.appliedVarIds].sort().join('|')
    const c = currentFork.customNotes.join('|')
    const d = currentFork.appliedNotes.join('|')
    return a !== b || c !== d
  })()

  const hasAppliedFork = Boolean(currentFork.forkedTimeline)
  const activeTimeline = currentFork.forkedTimeline ?? swarm.timeline

  const currentSnapshot = resolveStepSnapshot(activeTimeline, hour)
  const baselineSnapshot = resolveStepSnapshot(swarm.timeline, hour)

  const toggleVariable = (varId: string) => {
    setForkStates((prev) => {
      const existing = prev[cluster.id] ?? {
        checkedVarIds: [],
        customNotes: [],
        appliedVarIds: [],
        appliedNotes: [],
      }
      const nextChecked = existing.checkedVarIds.includes(varId)
        ? existing.checkedVarIds.filter((id) => id !== varId)
        : [...existing.checkedVarIds, varId]
      return {
        ...prev,
        [cluster.id]: { ...existing, checkedVarIds: nextChecked },
      }
    })
  }

  const addCustomVariable = () => {
    const trimmed = customInput.trim()
    if (!trimmed) return
    if (currentFork.customNotes.some((n) => n === trimmed)) {
      setCustomError('该自定义事件已添加')
      return
    }
    setCustomError(null)
    setForkStates((prev) => {
      const existing = prev[cluster.id] ?? {
        checkedVarIds: [],
        customNotes: [],
        appliedVarIds: [],
        appliedNotes: [],
      }
      return {
        ...prev,
        [cluster.id]: {
          ...existing,
          customNotes: [...existing.customNotes, trimmed],
        },
      }
    })
    setCustomInput('')
  }

  const removeCustomVariable = (noteToRemove: string) => {
    setCustomError(null)
    setForkStates((prev) => {
      const existing = prev[cluster.id]
      if (!existing) return prev
      return {
        ...prev,
        [cluster.id]: {
          ...existing,
          customNotes: existing.customNotes.filter((n) => n !== noteToRemove),
        },
      }
    })
  }

  const executeFork = () => {
    const { checkedVarIds, customNotes } = currentFork
    if (checkedVarIds.length === 0 && customNotes.length === 0) {
      setForkStates((prev) => ({
        ...prev,
        [cluster.id]: {
          checkedVarIds: [],
          customNotes: [],
          appliedVarIds: [],
          appliedNotes: [],
          forkedTimeline: undefined,
          forkedBrief: undefined,
        },
      }))
      return
    }

    const result = computeForkedSwarm(
      swarm,
      checkedVarIds,
      customNotes,
    )

    setForkStates((prev) => ({
      ...prev,
      [cluster.id]: {
        ...currentFork,
        appliedVarIds: [...checkedVarIds],
        appliedNotes: [...customNotes],
        forkedTimeline: result.forkedTimeline,
        forkedBrief: result.executiveBrief,
      },
    }))
  }

  const handleConfirmFork = () =>
    new Promise<void>((resolve) => {
      clearRunTimers()
      runResolveRef.current = resolve
      setIsRunning(true)
      setRunProgress(20)
      let pct = 20
      runTimerRef.current = window.setInterval(() => {
        pct += 25
        if (pct >= 100) {
          clearRunTimers()
          setIsRunning(false)
          setRunProgress(100)
          executeFork()
          resolve()
        } else {
          setRunProgress(pct)
        }
      }, 150)
    })

  const abortForkRun = () => {
    clearRunTimers()
    setIsRunning(false)
    setRunProgress(0)
  }

  const resetToBaseline = () => {
    setForkStates((prev) => ({
      ...prev,
      [cluster.id]: {
        checkedVarIds: [],
        customNotes: [],
        appliedVarIds: [],
        appliedNotes: [],
        forkedTimeline: undefined,
        forkedBrief: undefined,
      },
    }))
  }

  const pendingVarLabels = [
    ...swarm.variables
      .filter((v) => currentFork.checkedVarIds.includes(v.id))
      .map((v) => v.label),
    ...currentFork.customNotes,
  ]

  const activeVarLabels = [
    ...swarm.variables
      .filter((v) => currentFork.appliedVarIds.includes(v.id))
      .map((v) => v.label),
    ...currentFork.appliedNotes,
  ]

  const pendingSelectionCount = currentFork.checkedVarIds.length + currentFork.customNotes.length

  return (
    <SplitWorkspace
      collapsed={rightRailCollapsed}
      mainOverflowVisible
      main={
        <section
          aria-label="趋势推演主图与时间轴"
          className="gn-sheet flex h-full flex-col overflow-visible"
        >
          <div className="shrink-0 rounded-t-[var(--r-lg)] border-b border-[var(--rule)] px-6 py-2.5">
            <TopicTabStrip
              clusters={clusters}
              selectedId={cluster.id}
              onSelect={onSelectCluster}
              ariaLabel="推演议题切换"
              panelId="swarm-topic-panel"
            />
          </div>

          <div id="swarm-topic-panel" role="tabpanel" aria-labelledby={`swarm-topic-panel-tab-${cluster.id}`} tabIndex={0} className="gn-section-py gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 pb-8">
            <div className={cn(rightRailCollapsed && 'mx-auto w-full max-w-[960px]')}>
              <div className="gn-caption flex flex-wrap items-center justify-between gap-2 text-[var(--ink-subtle)] tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className="rounded-[var(--r-xs)] bg-[var(--amber-soft)] px-1.5 py-0.5 font-medium text-[var(--amber)]">
                    本地演示推演 · 未调用模型
                  </span>
                  <span className="text-[var(--ink-subtle)]">
                    {swarm.agentCount} 组样本 · {swarm.estimatedTokens.toLocaleString()} tokens 为演示参数，不产生真实消耗
                  </span>
                </span>
                <span
                  className={cn(
                    'gn-meta rounded-[var(--r-xs)] px-2 py-0.5 font-medium',
                    hasAppliedFork
                      ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                      : 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
                  )}
                >
                  {hasAppliedFork ? '当前显示：假设条件推演' : '当前显示：基准趋势'}
                </span>
              </div>

              <h1 className="font-editorial gn-view-title mt-3 font-semibold tracking-[-0.025em] text-[var(--ink)]">
                {cluster.headline}
              </h1>

              <div className="mt-4">
                <DualForkChart
                  baseline={swarm.timeline}
                  forked={currentFork.forkedTimeline}
                  currentHour={hour}
                  onSelectHour={setHour}
                />
              </div>

              <CohortShiftBand
                snapshot={currentSnapshot}
                baselineSnapshot={baselineSnapshot}
                isForked={hasAppliedFork}
                onInterview={(cohort) =>
                  onInterview(cohort, { hour, activeVariables: activeVarLabels })
                }
              />
            </div>
          </div>

          <div className="shrink-0 overflow-visible rounded-b-[var(--r-lg)] border-t border-[var(--rule)] bg-[var(--surface-tint)]/75 px-7 py-3">
            <div className={cn(rightRailCollapsed && 'mx-auto w-full max-w-[960px]')}>
              <div className="flex flex-wrap items-center gap-3 overflow-visible">
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  iconOnly
                  aria-label={playing ? '暂停时间轴播放' : '自动播放 72 小时演化'}
                  icon={playing ? <Pause size={14} /> : <Play size={14} />}
                  onClick={() => setPlaying((p) => !p)}
                />

                <div className="gn-ui w-[68px] shrink-0 font-semibold text-[var(--ink)] tabular-nums">
                  +<GlassCounter value={hour} follow />h
                </div>

                <div className="min-w-[160px] flex-1 overflow-visible">
                  <RangeSlider
                    theme="light"
                    label=""
                    showValue={false}
                    color={accentHex}
                    size="sm"
                    min={0}
                    max={72}
                    step={stepHour}
                    value={hour}
                    onChange={setHour}
                  />
                </div>

                <div
                  role="group"
                  aria-label="时间节点快捷切换"
                  className="gn-meta flex shrink-0 items-center gap-0.5 rounded-[var(--r-sm)] bg-[var(--segment-track)] p-0.5 text-[var(--ink-subtle)] tabular-nums"
                >
                  {TIMELINE_TICKS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={hour === t}
                      onClick={() => setHour(t)}
                      className={cn(
                        'inline-flex min-h-6 cursor-pointer items-center rounded-[6px] px-2 py-0.5 transition-[background-color,color,box-shadow] duration-150',
                        hour === t
                          ? 'bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-[var(--segment-shadow)]'
                          : 'hover:text-[var(--ink)]',
                      )}
                    >
                      {t}h
                    </button>
                  ))}
                </div>
              </div>

              {isRunning && (
                <div className="mt-3 flex items-center justify-between gap-4 border-t border-[var(--rule)] pt-3">
                  <div className="flex-1">
                    <div className="gn-meta mb-1 flex justify-between text-[var(--ink-muted)] tabular-nums">
                      <span>正在本地演示推演（{swarm.agentCount} 组样本，未调用模型）…</span>
                      <span>{runProgress}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--track-well)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent)] transition-[width,background-color] duration-150"
                        style={{ width: `${runProgress}%` }}
                      />
                    </div>
                  </div>
                  <EditorialButton
                    variant="danger"
                    size="sm"
                    icon={<Square size={12} />}
                    onClick={abortForkRun}
                  >
                    停止推演
                  </EditorialButton>
                </div>
              )}

              {!isRunning && isDirty && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--rule)] pt-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="gn-caption text-[var(--ink-muted)] tabular-nums">
                      {pendingVarLabels.length > 0
                        ? `已选 ${pendingVarLabels.length} 项假设条件 · 本地演示推演，不产生真实 token 消耗`
                        : '已清空假设条件 · 滑动确认可恢复基准趋势'}
                    </div>
                    {pendingVarLabels.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {pendingVarLabels.slice(0, 3).map((label) => (
                          <span
                            key={label}
                            className="gn-meta max-w-[180px] truncate rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)]"
                          >
                            {label}
                          </span>
                        ))}
                        {pendingVarLabels.length > 3 && (
                          <span className="gn-meta text-[var(--ink-subtle)]">
                            +{pendingVarLabels.length - 3}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="w-[300px] max-w-full shrink-0">
                    <GlassSlideToConfirm
                      size="sm"
                      fillClassName="bg-[var(--accent)] text-[var(--surface)]"
                      pendingLabel="推演中…"
                      successLabel="推演已更新"
                      resetAfter={900}
                      onConfirm={handleConfirmFork}
                    >
                      滑动确认 · 按新条件推演
                    </GlassSlideToConfirm>
                  </div>
                </div>
              )}

              {!isRunning && !isDirty && hasAppliedFork && (
                <div className="gn-caption mt-3 space-y-2.5 overflow-visible border-t border-[var(--rule)] pt-3">
                  <DuePresetPicker
                    compact
                    preset={duePreset}
                    customValue={customDueAt}
                    onPresetChange={setDuePreset}
                    onCustomValueChange={setCustomDueAt}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-[var(--accent)]">
                        已应用 {activeVarLabels.length} 项假设条件：
                      </span>
                      {activeVarLabels.slice(0, 2).map((label) => (
                        <span
                          key={label}
                          className="gn-meta max-w-[170px] truncate rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)]"
                        >
                          {label}
                        </span>
                      ))}
                      {activeVarLabels.length > 2 && (
                        <span className="gn-meta text-[var(--ink-subtle)]">
                          等 {activeVarLabels.length} 项
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5">
                      <EditorialButton
                        variant="secondary"
                        size="sm"
                        icon={<RotateCcw size={12} />}
                        onClick={resetToBaseline}
                      >
                        恢复基准
                      </EditorialButton>
                      <GlassButton
                        size="sm"
                        material="tinted"
                        pull={false}
                        disabled={!isDuePresetValid(duePreset, customDueAt)}
                        onClick={() =>
                          onSaveCapsule({
                            clusterId: cluster.id,
                            clusterHeadline: cluster.headline,
                            originMode: 'swarm',
                            claim:
                              currentFork.forkedBrief ??
                              '群体情绪将在 +48 小时后朝假设条件方向变化。',
                            checkCriteria: `核验假设条件：${activeVarLabels.join('、') || '基准趋势'}`,
                            confidenceLabel: '条件模拟 · 置信度未评估',
                            modelUsed: '本地条件模拟',
                            dueAt: resolveDueAt(duePreset, customDueAt),
                          })
                        }
                        className="bg-[var(--accent)] text-[var(--surface)]"
                      >
                        记入预测复盘
                      </GlassButton>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      }
      rail={
        <RailColumn ariaLabel="假设条件与模拟群体发言">
          <div className="divide-y divide-[var(--rule)] overflow-visible">
            <section className="overflow-visible pt-1 pb-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="gn-caption font-semibold text-[var(--ink)]">假设条件设置</h2>
                {pendingSelectionCount > 0 && (
                  <span className="gn-meta rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-semibold text-[var(--accent)] tabular-nums">
                    已选 {pendingSelectionCount} 项
                  </span>
                )}
              </div>
              <p className="gn-caption mt-1 text-[var(--ink-subtle)]">
                勾选可能发生的变化或补充自定义事件，然后在左下确认推演。
              </p>

              <div className="mt-3 space-y-3 overflow-visible border-y border-[var(--rule)] py-3">
                {swarm.variables.map((variable) => {
                  const checked = currentFork.checkedVarIds.includes(variable.id)
                  return (
                    <div key={variable.id} className="overflow-visible">
                      <Checkbox
                        theme="light"
                        size="sm"
                        color={accentHex}
                        checked={checked}
                        onChange={() => toggleVariable(variable.id)}
                        label={variable.label}
                        description={
                          variable.impactSummary
                            ? `预期影响：${variable.impactSummary}`
                            : undefined
                        }
                      />
                    </div>
                  )
                })}
              </div>

              <div className="mt-3 flex items-center gap-2">
                <input
                  type="text"
                  aria-label="输入自定义假设事件"
                  value={customInput}
                  onChange={(e) => {
                    setCustomInput(e.target.value)
                    if (customError) setCustomError(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return
                    if (e.key === 'Enter') addCustomVariable()
                  }}
                  placeholder="输入自定义事件（回车添加）"
                  className="gn-input gn-caption h-8 flex-1"
                />
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={13} />}
                  onClick={addCustomVariable}
                  disabled={!customInput.trim()}
                >
                  添加
                </EditorialButton>
              </div>
              {customError && (
                <div className="gn-meta mt-1.5 text-[var(--vermilion)]">{customError}</div>
              )}

              {currentFork.customNotes.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {currentFork.customNotes.map((note) => (
                    <span
                      key={note}
                      className="gn-meta inline-flex items-center gap-1 rounded-[var(--r-xs)] bg-[var(--accent-soft)] py-0.5 pr-1 pl-2 font-medium text-[var(--accent)]"
                    >
                      <span>+ {note}</span>
                      <button
                        type="button"
                        aria-label={`移除自定义条件：${note}`}
                        onClick={() => removeCustomVariable(note)}
                        className="grid size-4 cursor-pointer place-items-center rounded-[4px] hover:bg-[var(--surface)]/80"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </section>

            <section className="py-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="gn-caption font-semibold text-[var(--ink)]">模拟群体发言</h2>
                <span className="gn-meta rounded-[var(--r-xs)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-2 py-0.5 font-semibold text-[var(--amber)]">
                  [模拟推演 · 非真实发言]
                </span>
              </div>

              <div className="mt-3 space-y-3.5">
                {currentSnapshot.syntheticPosts.map((post) => {
                  const matchedCohort =
                    currentSnapshot.cohorts.find((c) => c.name === post.cohortName) ??
                    currentSnapshot.cohorts[0]
                  return (
                    <div
                      key={post.id}
                      className="border-l-2 border-[var(--rule-strong)] pl-3"
                    >
                      <div className="gn-caption flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="gn-meta grid size-6 place-items-center rounded-[var(--r-xs)] bg-[var(--surface-subtle)] font-semibold text-[var(--ink)]">
                            {post.personaName.slice(0, 1)}
                          </span>
                          <span className="font-semibold text-[var(--ink)]">{post.personaName}</span>
                        </div>
                        <span className="gn-meta text-[var(--ink-subtle)] tabular-nums">+{hour}h</span>
                      </div>
                      <p className="gn-prose mt-1.5 text-[var(--ink)]">{post.content}</p>
                      {matchedCohort && (
                        <button
                          type="button"
                          onClick={() =>
                            onInterview(matchedCohort, { hour, activeVariables: activeVarLabels })
                          }
                          className="gn-meta mt-1.5 inline-flex min-h-6 cursor-pointer items-center font-medium text-[var(--accent)] hover:underline"
                        >
                          访谈该群体 →
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>

            <section className="py-4">
              <h3 className="gn-caption font-semibold text-[var(--ink-muted)]">推演小结</h3>
              <p className="gn-ui mt-1.5 leading-[1.65] text-[var(--ink)]">
                {currentFork.forkedBrief ?? swarm.executiveBrief}
              </p>
            </section>
          </div>
        </RailColumn>
      }
    />
  )
}
