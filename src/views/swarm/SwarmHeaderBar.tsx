import { Play, Square, Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField } from '@/components/common/Field'
import { StateLine } from '@/components/common/PaneState'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { TopicSelect } from '@/components/common/TopicSelect'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import type { TopicCluster } from '@/contracts/glassnews'
import type { BackendSwarmRun, SwarmDepth } from '@/contracts/swarm'
import { SWARM_DEPTH_LABELS } from '@/contracts/swarm'
import { cn } from '@/lib/utils'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

type SwarmHeaderBarProps = {
  clusters: TopicCluster[]
  cluster: TopicCluster
  onSelectCluster: (id: string) => void
  depth: SwarmDepth
  onDepthChange: (depth: SwarmDepth) => void
  running: boolean
  stageLabel: string
  onRun: () => void
  onAbort: () => void
  runs: BackendSwarmRun[]
  activeRunId: string
  onSelectRun: (runId: string) => void
  onDeleteRun: (runId: string) => void
  tokensUsed: number
  tokenBudget: number
  usageEstimated: boolean
  modelReady: boolean
  modelReason?: string
  suggestionLabel?: string
  onApplySuggestion: () => void
  onOpenModelSettings: () => void
}

const DEPTHS: SwarmDepth[] = ['quick', 'standard', 'deep']
const DEPTH_SHORT: Record<SwarmDepth, string> = {
  get quick() { return tr('aiDesk.fast') },
  get standard() { return tr('settings.standard') },
  get deep() { return tr('aiDesk.depth') },
}

export function SwarmHeaderBar({
  clusters,
  cluster,
  onSelectCluster,
  depth,
  onDepthChange,
  running,
  stageLabel,
  onRun,
  onAbort,
  runs,
  activeRunId,
  onSelectRun,
  onDeleteRun,
  tokensUsed,
  tokenBudget,
  usageEstimated,
  modelReady,
  modelReason,
  suggestionLabel,
  onApplySuggestion,
  onOpenModelSettings,
}: SwarmHeaderBarProps) {
  const { t, locale } = useI18n()
  const percent = tokenBudget > 0 ? Math.min(100, Math.round((tokensUsed / tokenBudget) * 100)) : 0

  const renderModelStatus = () => (
    (!modelReady || Boolean(suggestionLabel)) && (
      <div className="mt-2">
        <StateLine kind="stale" title={modelReady ? t('r31.aiDesk.modelCheck') : t('r31.aiDesk.modelNotReady')} action={<>
          {suggestionLabel && (
            <EditorialButton size="sm" onClick={onApplySuggestion}>{t('aiDesk.useTheReadyModelInstead')}{suggestionLabel}</EditorialButton>
          )}
          <EditorialButton size="sm" onClick={onOpenModelSettings}>{t('common.goToSettingsModelConfiguration')}</EditorialButton>
        </>}>
          {modelReason ?? t('aiDesk.theDeductionModelIsNot')}
        </StateLine>
      </div>
    )
  )

  const renderSimulationControls = () => (
    <div className="flex flex-wrap items-center gap-2">
      <SegmentedControl compact ariaLabel={t('aiDesk.depthOfDeduction')} value={depth} onChange={onDepthChange} disabled={running}
        options={DEPTHS.map((item) => ({ value: item, label: DEPTH_SHORT[item], hint: SWARM_DEPTH_LABELS[item] }))} />

      {running ? (
        <EditorialButton
          variant="danger"
          size="sm"
          icon={<Square size={14} />}
          onClick={onAbort}
        >{t('aiDesk.abortTheGame')}</EditorialButton>
      ) : runs.length > 0 && (
        <EditorialButton size="sm" icon={<Play size={14} />} onClick={onRun} disabled={!modelReady}>
          {t('aiDesk.rerunTheBaselineGame')}
        </EditorialButton>
      )}

      {runs.length > 0 && (
        <div className="flex items-center gap-1.5">
          <SelectField size="sm" labelHidden label={t('aiDesk.switchDeductionRecord')} className="max-w-[260px]"
            value={activeRunId} onChange={onSelectRun}
            options={runs.map((run) => ({ value: run.id, label: [
              run.parentRunId ? t('aiDesk.bifurcation') : t('aiDesk.benchmark'), `+${run.shockHour}h`,
              new Date(run.startedAt).toLocaleString(locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
              run.status === 'completed' ? t('common.completed') : run.status === 'aborted' ? t('aiDesk.aborted') : run.status === 'running' ? t('common.inProgress') : t('common.fail'),
            ].join(' · ') }))} />
          <button
            type="button"
            aria-label={t('aiDesk.deleteCurrentDeductionRecord')}
            disabled={!activeRunId}
            aria-disabled={running || undefined}
            title={running ? t('aiDesk.theDeductionIsInProgress') : t('aiDesk.deleteTheCurrentDeductionRecord')}
            onClick={() => { if (!running) onDeleteRun(activeRunId) }}
            className="gn-icon-btn size-7 text-[var(--ink-subtle)] hover:text-[var(--vermilion)] aria-disabled:cursor-not-allowed aria-disabled:opacity-40 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 size={14} />
          </button>
        </div>
      )}
    </div>
  )

  return (
    <div className="shrink-0 border-b border-[var(--rule)] px-6 py-2.5">
      <TopicSelect clusters={clusters} cluster={cluster} onSelect={onSelectCluster}
        action={<AddToDossierButton itemKind="topic" entityId={cluster.id} title={cluster.headline} compact />} />

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2.5">
        {renderSimulationControls()}

        <div className="gn-meta flex min-w-[180px] flex-1 items-center justify-end gap-2 tabular-nums text-[var(--ink-subtle)]">
          <span>
            {tokensUsed.toLocaleString()} / {tokenBudget.toLocaleString()} tokens
            {usageEstimated ? t('modals.includingEstimate') : ''}
          </span>
          <span className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--track-well)]">
            <span
              className={cn(
                'block h-full rounded-full transition-[width] duration-200',
                percent >= 100 ? 'bg-[var(--vermilion)]' : 'bg-[var(--accent)]',
              )}
              style={{ width: `${percent}%` }}
            />
          </span>
        </div>
      </div>

      {running && stageLabel && (
        <p className="gn-meta mt-1.5 text-[var(--accent)]" role="status">
          {stageLabel}
        </p>
      )}

      {renderModelStatus()}
    </div>
  )
}
