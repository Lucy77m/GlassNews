import { Play } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { TopicEyebrow } from '@/components/common/TopicEyebrow'
import { PaneState, StateLine } from '@/components/common/PaneState'
import type { TopicCluster } from '@/contracts/glassnews'
import { useI18n } from '@/i18n/useI18n'

/** Before the first result: what a run works from, and why the last attempt left nothing. */
export function SwarmEmptyState({ cluster, topicCount, running, modelReady, error, onRun, onReload }: {
  cluster: TopicCluster
  topicCount: number
  running: boolean
  modelReady: boolean
  error?: string
  onRun: () => void
  /** Given when the saved runs could not be read, so an empty page would be wrong. */
  onReload?: () => void
}) {
  const { t } = useI18n()
  const facts = [
    [t('aiDesk.authenticSource'), `${cluster.sources.length} ${t('common.strip')}`],
    [t('aiDesk.chineseAndForeignPositions'), `${cluster.cnStances.length} / ${cluster.enStances.length}`],
    [t('aiDesk.switchableTopics'), `${topicCount} ${t('settings.indivual')}`],
  ]
  return (
    <div className="flex h-full min-h-0 flex-col">
      {error && !running && (
        <div className="px-6 pt-3">
          <StateLine kind="error" title={t('r31.aiDesk.simulationFailed')}
            action={<EditorialButton size="sm" onClick={onRun} disabled={!modelReady}>{t('common.retry')}</EditorialButton>}>
            {error}
          </StateLine>
        </div>
      )}
      {onReload && !running && (
        <div className="px-6 pt-3">
          <StateLine kind="error" title={t('r31.aiDesk.swarmHistoryFailed')} action={<EditorialButton size="sm" onClick={onReload}>{t('common.retry')}</EditorialButton>}>
            {t('r31.state.localReadHint')}
          </StateLine>
        </div>
      )}
      <div className="gn-desk-column min-h-0 flex-1">
        <PaneState kind={running ? 'loading' : 'empty'}
          title={running ? t('common.groupBaseIsBeingEstablished') : onReload ? cluster.headline : t('aiDesk.thereIsNoDerivationRecord')}
          action={!running && <>
            <EditorialButton variant="primary" icon={<Play size={14} />} onClick={onRun} disabled={!modelReady}>
              {t('aiDesk.startBenchmarking')}
            </EditorialButton>
            <span className="gn-meta self-center text-[var(--ink-subtle)]">{t('aiDesk.standardDepth12k16kTokens')}</span>
          </>}>
          <p>{t('aiDesk.deductionIsACompletelyOptional')}</p>
          <div className="mt-5 border-t border-[var(--rule)] pt-4"><TopicEyebrow source={cluster.sources[0]} category={cluster.category} /></div>
          {!onReload && <p className="gn-lead font-semibold text-[var(--ink)]">{cluster.headline}</p>}
          <p className="gn-ui mt-1">{cluster.neutralSummary}</p>
          <dl className="gn-meta mt-3 flex flex-wrap gap-x-6 gap-y-1 tabular-nums">
            {facts.map(([label, value]) => (
              <div key={label} className="flex gap-2">
                <dt className="text-[var(--ink-subtle)]">{label}</dt>
                <dd className="font-semibold text-[var(--ink)]">{value}</dd>
              </div>
            ))}
          </dl>
        </PaneState>
      </div>
    </div>
  )
}
