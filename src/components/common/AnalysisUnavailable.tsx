import { topicHeatScore } from '@/core/r29-source-metrics'
import type { BackendDebateRun } from '@/contracts/backend'
import type { TopicCluster } from '@/contracts/glassnews'
import { ContentState } from './ContentState'
import { EditorialButton } from './EditorialButton'
import { TopicSelect } from './TopicSelect'
import { TopicTabStrip } from './TopicTabStrip'
import { openExternalUrl } from '@/lib/format'
import { useI18n } from '@/i18n/useI18n'

type AnalysisUnavailableProps = {
  clusters: TopicCluster[]
  cluster: TopicCluster
  kind: 'debate' | 'swarm'
  needsModelSetup?: boolean
  /** R29：当前槽位指向非 Ollama 云端服务商但未配置密钥时的研判前预检阻断。 */
  modelBlocked?: boolean
  modelBlockedReason?: string
  onSelectCluster: (id: string) => void
  onAction?: () => void
  actionLabel?: string
  /** 研判进行中时禁用主行动按钮，避免重复发起付费调用。 */
  actionDisabled?: boolean
  /** 上一次研判的真实错误（`role="alert"` 必须可见，不能静默吞掉）。 */
  error?: string
  /** 未配置模型或凭据缺失时，提供直达「设置 → 模型配置」的入口。 */
  onOpenModelSettings?: () => void
  /** 当前专题的历史研判运行记录：失败可看错误，成功可一键恢复结果。 */
  debateRuns?: BackendDebateRun[]
  onRestoreDebateRun?: (run: BackendDebateRun) => void
}

export function AnalysisUnavailable({
  clusters,
  cluster,
  kind,
  needsModelSetup = false,
  modelBlocked = false,
  modelBlockedReason,
  onSelectCluster,
  onAction,
  actionLabel,
  actionDisabled = false,
  error,
  onOpenModelSettings,
  debateRuns = [],
  onRestoreDebateRun,
}: AnalysisUnavailableProps) {
  const { t } = useI18n()
  const score = kind === 'debate' ? topicHeatScore(cluster.heatIndex) : undefined

  const renderUnavailableState = () => (
    <ContentState kind="empty" title={kind === 'debate' ? t('common.thereIsCurrentlyNoResearch') : t('common.thereIsCurrentlyNoDeduction')}>
      <p className="font-semibold text-[var(--ink)]">{cluster.headline}</p>
      {score !== undefined && <p className="gn-meta">{t('r29.heat.topic', { score })}</p>}
      <p className="mt-2">{t('common.theCollectedMaterialsCanBe')}</p>
      {error && (
        <p
          role="alert"
          className="gn-caption mt-3 rounded-[var(--r-sm)] border border-[var(--vermilion-border)] bg-[var(--vermilion-soft)] px-3 py-2 text-[var(--vermilion)]"
        >
          {error}
        </p>
      )}
      {modelBlocked && (
        <p
          role="alert"
          className="gn-caption mt-3 rounded-[var(--r-sm)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-3 py-2 text-[var(--amber)]"
        >
          {modelBlockedReason === 'credential_missing'
            ? t('aiDesk.modelCredentialMissingPrecheck')
            : t('aiDesk.modelProviderUnavailablePrecheck')}
        </p>
      )}
      {(onAction || (onOpenModelSettings && (kind === 'swarm' || needsModelSetup || error || modelBlocked))) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {onAction && (
            <EditorialButton variant="primary" onClick={onAction} disabled={actionDisabled || modelBlocked}>
              {actionLabel ?? t('common.startStudyingAndJudging')}
            </EditorialButton>
          )}
          {onOpenModelSettings && (kind === 'swarm' || needsModelSetup || error || modelBlocked) && (
            <EditorialButton variant={modelBlocked ? 'primary' : 'secondary'} onClick={onOpenModelSettings}>
              {t('common.goToSettingsModelConfiguration')}
            </EditorialButton>
          )}
        </div>
      )}
    </ContentState>
  )

  const renderPastDebates = () => (
    debateRuns.length > 0 && (
      <section className="mt-4 border-t border-[var(--rule)] pt-3" aria-label={t('common.studyAndJudgeOperationHistory')}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('common.recentlyRun')}</h2>
          <span className="gn-meta tabular-nums text-[var(--ink-subtle)]">
            {debateRuns.length}{' '}{t('common.strip')}</span>
        </div>
        <div className="mt-2 space-y-1.5">
          {debateRuns.slice(0, 6).map((run) => {
            const completed = run.status === 'completed'
            return (
              <div
                key={run.id}
                className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="gn-meta truncate font-medium text-[var(--ink)]">
                    {run.model}
                  </span>
                  <span
                    className={
                      completed
                        ? 'gn-meta shrink-0 text-[var(--pine)]'
                        : run.status === 'failed'
                          ? 'gn-meta shrink-0 text-[var(--vermilion)]'
                          : 'gn-meta shrink-0 text-[var(--ink-subtle)]'
                    }
                  >
                    {completed ? t('common.completed') : run.status === 'failed' ? t('common.fail') : t('common.inProgress')}
                  </span>
                </div>
                <div className="gn-meta mt-1 flex items-center justify-between gap-2 text-[var(--ink-subtle)]">
                  <span>
                    {new Date(run.completedAt ?? run.startedAt).toLocaleString('zh-CN', {
                      month: 'numeric',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  <span>{run.durationMs == null ? '—' : `${(run.durationMs / 1000).toFixed(1)}s`}</span>
                </div>
                {run.status === 'failed' && (
                  <p className="gn-meta mt-1 line-clamp-2 text-[var(--vermilion)]">
                    {run.errorCode ?? 'provider_request'} · {run.errorMessage ?? t('common.researchAndJudgmentFailed')}
                  </p>
                )}
                {completed && onRestoreDebateRun && (
                  <EditorialButton
                    variant="ghost"
                    size="sm"
                    className="mt-1.5 px-1.5"
                    onClick={() => onRestoreDebateRun(run)}
                  >{t('common.restoreThisResult')}</EditorialButton>
                )}
              </div>
            )
          })}
        </div>
      </section>
    )
  )

  return (
    <div className="gn-sheet h-full overflow-y-auto p-6">
      {kind === 'debate' ? <TopicSelect clusters={clusters} cluster={cluster} onSelect={onSelectCluster} /> : <TopicTabStrip
        clusters={clusters}
        selectedId={cluster.id}
        onSelect={onSelectCluster}
        ariaLabel={t('common.switchTopic')}
        panelId="unavailable-topic-panel"
      />}
      <div
        id="unavailable-topic-panel"
        role={kind === 'swarm' ? 'tabpanel' : undefined}
        aria-labelledby={kind === 'swarm' ? 'unavailable-topic-panel-tab-' + cluster.id : undefined}
        tabIndex={0}
      >
        {renderUnavailableState()}

        {renderPastDebates()}

        <div className="divide-y divide-[var(--rule)]">
          {cluster.sources.map((source) => (
            <div key={source.id} className="gn-row-py flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="gn-ui font-semibold">{source.title}</p>
                <p className="gn-body mt-2 text-[var(--ink-muted)]">{source.excerpt}</p>
              </div>
              {/^https?:\/\//i.test(source.url) && (
                <EditorialButton onClick={() => void openExternalUrl(source.url)}>{t('common.viewSource')}</EditorialButton>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
