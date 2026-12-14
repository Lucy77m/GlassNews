import { Flame } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { RailColumn } from '@/components/common/RailColumn'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { SwarmRunnerState } from '@/app/hooks/useSwarmRunner'
import type { BackendDebateRun } from '@/contracts/backend'
import type { DebateSession, PredictionCapsule, SwarmCohortSnapshot, TopicCluster } from '@/contracts/glassnews'
import type { SwarmBacktestPoint } from '@/contracts/swarm'
import type { AiDeskTab, VerificationPayload } from '@/lib/workspace-filters'
import { DebateView } from '@/views/debate/DebateView'
import { LedgerView, type LedgerQueueFilter } from '@/views/ledger/LedgerView'
import { SwarmView } from '@/views/swarm/SwarmView'

type AiDeskViewProps = {
  tab: AiDeskTab
  hasAiProvider: boolean
  onOpenModelSettings: () => void
  onGoRealtime: () => void
  clusters: TopicCluster[]
  activeCluster: TopicCluster | null
  activeDebate?: DebateSession
  rightRailCollapsed?: boolean
  onExpandRightRail: () => void
  onSelectCluster: (id: string) => void
  onResetDomain: () => void
  onSaveCapsule: (capsule: Omit<PredictionCapsule, 'id' | 'status' | 'createdAt'>) => void
  onRunDebate: () => void
  debateRunning: boolean
  debateError?: string
  debateRuns: BackendDebateRun[]
  debateMaxRounds?: 2 | 3
  onRestoreDebateRun: (run: BackendDebateRun) => void
  capsules: PredictionCapsule[]
  domainLabel?: string
  ledgerQueueFilter: LedgerQueueFilter
  ledgerQueueToken: number
  showDueBanner: boolean
  onMuteReminders7d: () => void
  onVerifyCapsule: (id: string, payload: VerificationPayload) => void
  onSnoozeCapsule: (id: string, days: number) => void
  onResumeCapsule: (id: string) => void
  onDeleteCapsule: (id: string) => void
  onCorrectDueDate: (id: string, dueAt: string) => void
  onToast: (message: string) => void
  /** 研判 → 推演接力：带着同一议题切到趋势推演。 */
  onOpenSwarm: (clusterId: string) => void
  swarmRunner: SwarmRunnerState
  swarmBacktest: SwarmBacktestPoint[]
  /** 设置 → 阅读与导出：趋势推演时间轴步进/自动播放跨度（6 或 12 小时）。 */
  swarmStepHour: 6 | 12
  onApplySuggestedSwarmModel: () => void
  onSwarmInterview: (payload: {
    runId: string
    cohort: SwarmCohortSnapshot['cohorts'][number]
    stepHour: number
    activeVariables: string[]
  }) => void
}

export function AiDeskView({
  tab,
  hasAiProvider,
  onOpenModelSettings,
  onGoRealtime,
  clusters,
  activeCluster,
  activeDebate,
  rightRailCollapsed = false,
  onExpandRightRail,
  onSelectCluster,
  onResetDomain,
  onSaveCapsule,
  onRunDebate,
  debateRunning,
  debateError,
  debateRuns,
  debateMaxRounds = 2,
  onRestoreDebateRun,
  capsules,
  domainLabel,
  ledgerQueueFilter,
  ledgerQueueToken,
  showDueBanner,
  onMuteReminders7d,
  onVerifyCapsule,
  onSnoozeCapsule,
  onResumeCapsule,
  onDeleteCapsule,
  onCorrectDueDate,
  onToast,
  onOpenSwarm,
  swarmRunner,
  swarmBacktest,
  swarmStepHour,
  onApplySuggestedSwarmModel,
  onSwarmInterview,
}: AiDeskViewProps) {
  return (
    <>
      {tab === 'debate' && activeCluster && (
        <DebateView
          clusters={clusters}
          cluster={activeCluster}
          debate={activeDebate}
          rightRailCollapsed={rightRailCollapsed}
          onExpandRightRail={onExpandRightRail}
          onSelectCluster={onSelectCluster}
          onResetDomain={onResetDomain}
          onSaveCapsule={onSaveCapsule}
          onRunDebate={onRunDebate}
          debateRunning={debateRunning}
          debateError={debateError}
          debateRuns={debateRuns.filter((run) => run.topicId === activeCluster.id)}
          onRestoreDebateRun={onRestoreDebateRun}
          onOpenModelSettings={onOpenModelSettings}
          needsModelSetup={!hasAiProvider}
          maxRounds={debateMaxRounds}
          onOpenSwarm={() => onOpenSwarm(activeCluster.id)}
        />
      )}

      {tab === 'debate' && !activeCluster && (
        <SplitWorkspace
          railPosition="right"
          collapsed={rightRailCollapsed}
          main={
            <section className="gn-sheet flex h-full items-center justify-center p-8 text-center">
              <div className="max-w-md space-y-3">
                <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
                  暂无可研判的热点专题
                </h1>
                <p className="gn-body text-[var(--ink-muted)]">
                  请先在「实时热点」刷新或导入一则热点新闻，再点击「AI 深入研判」发起五方交叉分析。
                </p>
                <div className="pt-2">
                  <EditorialButton
                    variant="primary"
                    size="md"
                    icon={<Flame size={14} />}
                    onClick={onGoRealtime}
                  >
                    前往实时热点
                  </EditorialButton>
                </div>
              </div>
            </section>
          }
          rail={
            <RailColumn ariaLabel="研判列表">
              <div className="gn-panel p-4 gn-caption text-[var(--ink-subtle)]">
                同步真实信源后，此处可对任意专题发起多方研判与历史回溯。
              </div>
            </RailColumn>
          }
        />
      )}

      {tab === 'swarm' &&
        (activeCluster ? (
          <SwarmView
            clusters={clusters}
            cluster={activeCluster}
            runner={swarmRunner}
            backtest={swarmBacktest}
            rightRailCollapsed={rightRailCollapsed}
            playbackStep={swarmStepHour}
            capsules={capsules}
            onSelectCluster={onSelectCluster}
            onResetDomain={onResetDomain}
            onInterview={onSwarmInterview}
            onSaveCapsule={onSaveCapsule}
            onOpenModelSettings={onOpenModelSettings}
            onGoRealtime={onGoRealtime}
            onApplySuggestedModel={onApplySuggestedSwarmModel}
          />
        ) : (
          <SplitWorkspace
            railPosition="right"
            collapsed={rightRailCollapsed}
            main={
              <section className="gn-sheet flex h-full items-center justify-center p-8 text-center">
                <div className="max-w-md space-y-3">
                  <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
                    暂无可推演的议题
                  </h1>
                  <p className="gn-body text-[var(--ink-muted)]">
                    推演需要一条真实入库的热点议题作为群体底座，请先刷新实时热点。
                  </p>
                  <div className="pt-2">
                    <EditorialButton
                      variant="primary"
                      size="md"
                      icon={<Flame size={14} />}
                      onClick={onGoRealtime}
                    >
                      前往实时热点
                    </EditorialButton>
                  </div>
                </div>
              </section>
            }
            rail={
              <RailColumn ariaLabel="推演设置">
                <div className="gn-panel p-4 gn-caption text-[var(--ink-subtle)]">
                  选定议题后即可建立群体画像并推演未来 72 小时。
                </div>
              </RailColumn>
            }
          />
        ))}

      {tab === 'ledger' && (
        <LedgerView
          capsules={capsules}
          domainLabel={domainLabel}
          rightRailCollapsed={rightRailCollapsed}
          initialQueueFilter={ledgerQueueFilter}
          queueFilterToken={ledgerQueueToken}
          showDueBanner={showDueBanner}
          onMuteReminders7d={onMuteReminders7d}
          onResetDomain={onResetDomain}
          onVerify={onVerifyCapsule}
          onSnooze={onSnoozeCapsule}
          onResumeSnooze={onResumeCapsule}
          onDelete={onDeleteCapsule}
          onCorrectDueDate={onCorrectDueDate}
          onToast={onToast}
        />
      )}
    </>
  )
}
