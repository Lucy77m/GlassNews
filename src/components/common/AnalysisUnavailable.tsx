import { Scale } from 'lucide-react'
import { topicHeatScore } from '@/core/r29-source-metrics'
import type { BackendDebateRun } from '@/contracts/backend'
import type { TopicCluster } from '@/contracts/glassnews'
import { DebateRunHistory } from './DebateRunHistory'
import { EditorialButton } from './EditorialButton'
import { StateLine } from './PaneState'
import { ReportRow } from './ReportRow'
import { TopicEyebrow } from './TopicEyebrow'
import { TopicSelect } from './TopicSelect'
import { TopicTabStrip } from './TopicTabStrip'
import { resolveDistinctSummary } from '@/lib/editorial-display'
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
  /** Given when the saved runs could not be read. */
  onReloadDebateRuns?: () => void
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
  debateRuns,
  onRestoreDebateRun,
  onReloadDebateRuns,
}: AnalysisUnavailableProps) {
  const { t } = useI18n()
  const score = kind === 'debate' ? topicHeatScore(cluster.heatIndex) : undefined

  const openSettings = onOpenModelSettings && (
    <EditorialButton size="sm" onClick={onOpenModelSettings}>{t('common.goToSettingsModelConfiguration')}</EditorialButton>
  )

  const renderNotices = () => (
    <>
      {error && (
        <StateLine kind="error" title={t('r31.aiDesk.runFailed')} action={<>
          {onAction && <EditorialButton size="sm" onClick={onAction} disabled={actionDisabled && !modelBlocked} blockedReason={modelBlocked ? t('r31.aiDesk.modelNotReady') : undefined}>{t('common.retry')}</EditorialButton>}
          {!modelBlocked && openSettings}
        </>}>{error}</StateLine>
      )}
      {(modelBlocked || needsModelSetup) && (
        <StateLine kind="stale" title={t('r31.aiDesk.modelNotReady')} action={openSettings}>
          {t('r42.desk.optional')}{' '}
          {modelBlockedReason === 'credential_missing'
            ? t('aiDesk.modelCredentialMissingPrecheck')
            : t('aiDesk.modelProviderUnavailablePrecheck')}
        </StateLine>
      )}
    </>
  )

  const renderTopicCard = () => (
    <section className="gn-content-state gn-feature gn-desk-topic" data-kind="empty" role="status">
      <TopicEyebrow source={cluster.sources[0]} category={cluster.category}>
        <span>{[t('pulse.reportCount', { count: cluster.sources.length }), score !== undefined && t('r29.heat.topic', { score })].filter(Boolean).join(' · ')}</span>
      </TopicEyebrow>
      {kind === 'debate'
        ? <TopicSelect headline clusters={clusters} cluster={cluster} onSelect={onSelectCluster} />
        : <strong className="gn-lead">{cluster.headline}</strong>}
      {resolveDistinctSummary(cluster.headline, cluster.neutralSummary) && <p className="gn-ui mt-2 line-clamp-2 text-[var(--ink-muted)]">{cluster.neutralSummary}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {onAction && (
          <EditorialButton variant="primary" size="md" icon={<Scale size={14} />} onClick={onAction} disabled={actionDisabled && !modelBlocked} blockedReason={modelBlocked ? t('r31.aiDesk.modelNotReady') : undefined}>
            {actionLabel ?? t('common.startStudyingAndJudging')}
          </EditorialButton>
        )}
        <h2 className="gn-meta text-[var(--ink-subtle)]">{onReloadDebateRuns ? t('common.theCollectedMaterialsCanBe') : kind === 'debate' ? t('common.thereIsCurrentlyNoResearch') : t('common.thereIsCurrentlyNoDeduction')}</h2>
      </div>
    </section>
  )

  return (
    <div className="gn-sheet gn-desk-column h-full overflow-y-auto p-6">
      {kind === 'swarm' && <TopicTabStrip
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
        <div className="space-y-2">{renderNotices()}{onReloadDebateRuns && <DebateRunHistory onReload={onReloadDebateRuns} />}</div>
        {renderTopicCard()}

        {!onReloadDebateRuns && <DebateRunHistory runs={debateRuns} onRestore={onRestoreDebateRun} className="mt-4 border-t pt-3" />}

        <h2 className="gn-caption mt-6 pb-2.5 font-semibold text-[var(--ink)]">{t('r42.desk.sources')}</h2>
        {cluster.sources.map((source) => (
          <ReportRow key={source.id} source={source} hint={t('common.viewSource')}
            onOpen={/^https?:\/\//i.test(source.url) ? () => void openExternalUrl(source.url) : undefined} />
        ))}
      </div>
    </div>
  )
}
