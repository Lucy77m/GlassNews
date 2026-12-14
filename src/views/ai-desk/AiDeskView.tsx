import { Flame } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { RailColumn } from '@/components/common/RailColumn'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { BackendDebateRun } from '@/contracts/backend'
import type { DebateSession, PredictionCapsule, TopicCluster } from '@/contracts/glassnews'
import type { AiDeskTab, VerificationPayload } from '@/lib/workspace-filters'
import { DebateView } from '@/views/debate/DebateView'
import { LedgerView, type LedgerQueueFilter } from '@/views/ledger/LedgerView'

type AiDeskViewProps = {
  tab: Exclude<AiDeskTab, 'swarm'>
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
