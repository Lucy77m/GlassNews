import { RailColumn } from '@/components/common/RailColumn'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { PredictionCapsule, SwarmCohortSnapshot, TopicCluster } from '@/contracts/glassnews'
import type { SwarmBacktestPoint } from '@/contracts/swarm'
import type { SwarmRunnerState } from '@/app/hooks/useSwarmRunner'
import { computeAverageSentiment } from '@/lib/swarm-engine'
import { cn } from '@/lib/utils'
import type { PaperThemeId } from '@/styles/palette'
import { CohortShiftBand } from './CohortShiftBand'
import { DualForkChart } from './DualForkChart'
import { SwarmEmptyState } from './SwarmEmptyState'
import { SwarmKpiStrip } from './SwarmKpiStrip'
import { SwarmRail } from './SwarmRail'
import { SwarmTimelineBar } from './SwarmTimelineBar'
import { SwarmActionStrip, useSwarmViewControls } from './SwarmActionStrip'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { useI18n } from '@/i18n/useI18n'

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
  backtest,
  paperTheme,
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
  const { t } = useI18n()
  const {
    mainScrollRef, hour, setHour, playing, setPlaying, railTab, setRailTab,
    checkedVarIds, setCheckedVarIds, notes, setNotes, customInput, setCustomInput,
    customError, setCustomError, shockHour, setShockHour,
    activeRun, running, slot, doc, baselineDoc, timeline, forkedTimeline, anchors, ticks,
    currentSnapshot, baselineSnapshot, isFork, polarization, gap, inflection, variables,
    hasConditions, accentHex, resetConditions, addNote, handleInterview,
    prediction, predictionSaved, handleSavePrediction,
  } = useSwarmViewControls({
    cluster, runner, capsules, playbackStep, paperTheme, onInterview, onSaveCapsule,
  })

  const header = (
    <div>
    <SwarmActionStrip
      clusters={clusters}
      cluster={cluster}
      runner={runner}
      running={running}
      activeRun={activeRun}
      slot={slot}
      tokensUsed={running ? runner.tokensUsed : (activeRun?.tokensUsed ?? runner.tokensUsed)}
      tokenBudget={running ? runner.tokenBudget : (activeRun?.tokenBudget ?? runner.tokenBudget)}
      usageEstimated={running ? runner.usageEstimated : (activeRun?.usageEstimated ?? runner.usageEstimated)}
      onSelectCluster={onSelectCluster}
      onApplySuggestedModel={onApplySuggestedModel}
      onOpenModelSettings={onOpenModelSettings}
    />
    <div className="flex justify-end px-4 pb-1">
      <AddToDossierButton itemKind="topic" entityId={cluster.id} title={cluster.headline} compact />
    </div>
    </div>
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
          <RailColumn ariaLabel={t('aiDesk.gameSettingsAndHistory')}>
            <div className="gn-panel p-3 gn-caption text-[var(--ink-subtle)]">{t('aiDesk.afterCompletingABenchmarkDeduction')}</div>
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

          <div className="relative flex min-h-0 flex-1 flex-col">
          <div ref={mainScrollRef} className="gn-section-py gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 pb-6">
            <div className={cn(rightRailCollapsed && 'mx-auto w-full max-w-[960px]')}>
              <div className="gn-caption flex flex-wrap items-center justify-between gap-2 text-[var(--ink-subtle)] tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className="rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-medium text-[var(--accent)]">{t('aiDesk.simulationDeductionUnrealSpeech')}</span>
                  <span>
                    {activeRun?.doc?.seed.cohorts.length ?? 0}{' '}{t('aiDesk.group')}{' '}{anchors.length}{' '}{t('aiDesk.anchorPoints')}{' '}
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
                  {isFork ? t('aiDesk.conditionalForkingSinceH', { v0: activeRun?.shockHour }) : t('aiDesk.baseTrend')}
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
                  backtest={backtest ?? []}
                />
              </div>

              <CohortShiftBand
                snapshot={currentSnapshot}
                baselineSnapshot={baselineSnapshot}
                isForked={isFork}
                onInterview={(cohort) => handleInterview(cohort.id)}
              />

              {gap.hasBoth && (
                <p className="gn-meta mt-2 text-[var(--ink-subtle)] tabular-nums">{t('aiDesk.predictedTemperatureDifferenceBetweenChina2')}{gap.gapScore}{t('aiDesk.100Domestic')}{' '}{gap.cnAvg.toFixed(2)}{' '}{t('aiDesk.overseas')}{' '}
                  {gap.enAvg.toFixed(2)}{' '}{t('aiDesk.comprehensiveEmotions2')}{' '}{computeAverageSentiment(currentSnapshot).toFixed(2)}{' '}{t('aiDesk.degreeOfPolarization')}{' '}{polarization}）
                </p>
              )}
            </div>
          </div>
          <ScrollToTopButton scrollRef={mainScrollRef} resetKey={activeRun?.id ?? cluster.id} />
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
        <RailColumn ariaLabel={t('aiDesk.assumptionsAndConclusions')}>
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
