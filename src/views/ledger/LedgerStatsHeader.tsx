import { GlassCounter } from '@/components/liquid-glass'
import type { PredictionCapsule } from '@/contracts/glassnews'
import { computeAccuracyStats, computeModelAccuracyStats } from '@/lib/review-queue'
import { CalibrationDiagram } from './CalibrationDiagram'
import { useI18n } from '@/i18n/useI18n'

export function LedgerStatsLeft({
  capsules,
  bucketCounts,
  pendingTotal,
  verifiedTotal,
  accuracyStats,
}: {
  capsules: PredictionCapsule[]
  bucketCounts: { dueCombined: number; overdue: number }
  pendingTotal: number
  verifiedTotal: number
  accuracyStats: ReturnType<typeof computeAccuracyStats>
}) {
  const { t } = useI18n()
  return (
          <section
            aria-label={t('aiDesk.forecastReviewStatisticsAndModel')}
            className="gn-sheet grid grid-cols-1 divide-y divide-[var(--rule)] md:grid-cols-2 md:divide-x md:divide-y-0"
          >
            <div className="flex flex-col justify-between px-6 py-3.5">
              <h2 className="gn-meta font-semibold text-[var(--ink)]">{t('aiDesk.historicalForecastStatistics')}</h2>
              <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 tabular-nums">
                <div>
                  <div className="gn-meta text-[var(--ink-subtle)]">{t('aiDesk.totalNumberOfRecords')}</div>
                  <div className="mt-0.5 text-[22px] font-bold leading-tight tracking-[-0.02em] text-[var(--ink)]">
                    <GlassCounter value={capsules.length} follow />
                  </div>
                </div>
                <div>
                  <div className="gn-meta flex items-center gap-1.5 text-[var(--ink-subtle)]">
                    <span>{t('aiDesk.toBeVerified')}</span>
                    {bucketCounts.dueCombined > 0 && (
                      <span className="rounded-[var(--r-xs)] bg-[var(--amber-soft)] px-1.5 py-0.5 font-semibold text-[var(--amber)]">
                        {bucketCounts.dueCombined}{' '}{t('aiDesk.maturity')}</span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[22px] font-bold leading-tight tracking-[-0.02em] text-[var(--ink)]">
                    <GlassCounter value={pendingTotal} follow />
                  </div>
                </div>
                <div>
                  <div className="gn-meta text-[var(--ink-subtle)]">{t('aiDesk.verified')}</div>
                  <div className="mt-0.5 text-[22px] font-bold leading-tight tracking-[-0.02em] text-[var(--ink)]">
                    <GlassCounter value={verifiedTotal} follow />
                  </div>
                </div>
                <div>
                  <div className="gn-meta text-[var(--ink-subtle)]">{t('aiDesk.overallAccuracy')}</div>
                  <div className="mt-0.5 text-[22px] font-bold leading-tight tracking-[-0.02em] text-[var(--accent)]">
                    {accuracyStats.hitRatePct !== null ? (
                      <>
                        <GlassCounter value={accuracyStats.hitRatePct} follow />%
                      </>
                    ) : (
                      '—'
                    )}
                  </div>
                </div>
              </div>
              <div className="gn-meta mt-2 text-[var(--ink-subtle)] tabular-nums">{t('aiDesk.complianceWithExpectationsWillBe')}{' '}{accuracyStats.scorableCount}{' '}{t('aiDesk.articleUnableToDetermine')}{' '}
                {accuracyStats.unclearCount}{' '}{t('aiDesk.barNotIncludedInThe')}</div>
            </div>

            <CalibrationDiagram capsules={capsules} />
          </section>
  )
}

export function LedgerStatsRight({ modelStats }: { modelStats: ReturnType<typeof computeModelAccuracyStats> }) {
  const { t } = useI18n()
  return (
          <div className="gn-panel h-full px-5 py-3.5">
            <div className="gn-meta flex items-center justify-between gap-2">
              <h2 className="font-semibold text-[var(--ink)]">{t('aiDesk.accuracyOfEachModel')}</h2>
              <span className="text-[var(--ink-subtle)] tabular-nums">{t('aiDesk.doesNotContainCannotBe')}</span>
            </div>
            {modelStats.length === 0 ? (
              <p className="gn-caption mt-3 text-[var(--ink-subtle)]">{t('aiDesk.thereIsCurrentlyNoModel')}</p>
            ) : (
              <div className="mt-2.5 space-y-2">
                {modelStats.map((row) => (
                  <div key={row.modelUsed} className="gn-caption tabular-nums">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-[var(--ink)]">
                        {row.modelUsed}
                      </span>
                      <span className="shrink-0 text-[var(--ink-muted)]">
                        {row.hitRatePct !== null
                          ? t('aiDesk.itemsCanBeScored', { hitRatePct: row.hitRatePct, scorableCount: row.scorableCount })
                          : t('aiDesk.toBeVerified2')}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--track-well)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
                        style={{ width: `${row.hitRatePct ?? 0}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
  )
}
