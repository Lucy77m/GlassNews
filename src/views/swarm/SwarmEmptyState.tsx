import { Play, Sparkles } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { TopicCluster } from '@/contracts/glassnews'
import { useI18n } from '@/i18n/useI18n'

type SwarmEmptyStateProps = {
  clusters: TopicCluster[]
  cluster: TopicCluster | null
  running: boolean
  modelReady: boolean
  modelReason?: string
  onRun: () => void
  onOpenModelSettings: () => void
  onGoRealtime: () => void
}

export function SwarmEmptyState({
  clusters,
  cluster,
  running,
  modelReady,
  modelReason,
  onRun,
  onOpenModelSettings,
  onGoRealtime,
}: SwarmEmptyStateProps) {
  const { t } = useI18n()
  if (!cluster) {
    return (
      <section className="gn-sheet flex h-full items-center justify-center p-8 text-center">
        <div className="max-w-md">
          <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('aiDesk.thereAreNoTopicsThat')}</h2>
          <p className="gn-body mt-2 text-[var(--ink-muted)]">{t('aiDesk.firstRefreshOrImportA')}</p>
          <div className="mt-5 flex justify-center">
            <EditorialButton variant="primary" size="md" onClick={onGoRealtime}>{t('aiDesk.goToLiveHotspots')}</EditorialButton>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section className="gn-sheet flex h-full items-center justify-center overflow-y-auto p-8">
      <div className="w-full max-w-[560px]">
        <div className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-[var(--r-sm)] bg-[var(--accent-soft)] text-[var(--accent)]">
            <Sparkles size={15} />
          </span>
          <div>
            <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('aiDesk.thereIsNoDerivationRecord')}</h2>
            <p className="gn-caption text-[var(--ink-subtle)]">{t('aiDesk.deductionIsACompletelyOptional')}</p>
          </div>
        </div>

        <div className="gn-panel mt-4 p-4">
          <h3 className="gn-caption font-semibold text-[var(--ink)]">{cluster.headline}</h3>
          <p className="gn-caption mt-1.5 leading-[1.65] text-[var(--ink-muted)]">
            {cluster.neutralSummary}
          </p>
          <dl className="gn-meta mt-3 grid grid-cols-3 gap-2 border-t border-[var(--rule)] pt-2.5 tabular-nums">
            <div>
              <dt className="text-[var(--ink-subtle)]">{t('aiDesk.authenticSource')}</dt>
              <dd className="font-semibold text-[var(--ink)]">{cluster.sources.length}{' '}{t('common.strip')}</dd>
            </div>
            <div>
              <dt className="text-[var(--ink-subtle)]">{t('aiDesk.chineseAndForeignPositions')}</dt>
              <dd className="font-semibold text-[var(--ink)]">
                {cluster.cnStances.length} / {cluster.enStances.length}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--ink-subtle)]">{t('aiDesk.switchableTopics')}</dt>
              <dd className="font-semibold text-[var(--ink)]">{clusters.length}{' '}{t('settings.indivual')}</dd>
            </div>
          </dl>
        </div>

        {!modelReady && (
          <div
            role="alert"
            className="gn-meta mt-3 rounded-[var(--r-sm)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-3 py-2 text-[var(--amber)]"
          >
            {modelReason ?? t('aiDesk.theDeductionModelIsNot')}
            <button
              type="button"
              onClick={onOpenModelSettings}
              className="ml-2 cursor-pointer font-semibold underline decoration-dotted underline-offset-2"
            >{t('common.goToSettingsModelConfiguration')}</button>
          </div>
        )}

        <div className="mt-4 flex items-center gap-2.5">
          <EditorialButton
            variant="primary"
            size="md"
            icon={<Play size={13} />}
            onClick={onRun}
            disabled={!modelReady || running}
          >
            {running ? t('common.groupBaseIsBeingEstablished') : t('aiDesk.startBenchmarking')}
          </EditorialButton>
          <span className="gn-meta text-[var(--ink-subtle)]">{t('aiDesk.standardDepth12k16kTokens')}</span>
        </div>
      </div>
    </section>
  )
}
