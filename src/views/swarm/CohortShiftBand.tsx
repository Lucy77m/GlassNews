import { MessageSquare } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { SwarmCohortSnapshot } from '@/contracts/glassnews'
import { cn } from '@/lib/utils'
import { COHORT_PALETTE } from '@/styles/palette'
import { useI18n } from '@/i18n/useI18n'

type CohortShiftBandProps = {
  snapshot: SwarmCohortSnapshot
  baselineSnapshot: SwarmCohortSnapshot
  isForked: boolean
  onInterview: (cohort: SwarmCohortSnapshot['cohorts'][number]) => void
}

export function CohortShiftBand({
  snapshot,
  baselineSnapshot,
  isForked,
  onInterview,
}: CohortShiftBandProps) {
  const { t } = useI18n()
  const baselineMap = new Map(baselineSnapshot.cohorts.map((c) => [c.id, c]))
  const totalShare = snapshot.cohorts.reduce((sum, c) => sum + c.sharePercent, 0)

  return (
    <section aria-label={t('aiDesk.discussGroupProportionDistribution')} className="mt-6">
      <div className="gn-caption flex items-center justify-between">
        <h2 className="font-semibold text-[var(--ink)]">{t('aiDesk.discussionProportionAndAttitudeOf')}</h2>
        <span className="text-[var(--ink-subtle)] tabular-nums">{t('aiDesk.totalProportion')}<strong className="font-semibold text-[var(--ink)]">{totalShare.toFixed(1)}%</strong>
        </span>
      </div>

      <div
        className="mt-2.5 flex h-3 w-full overflow-hidden rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--canvas)]"
        role="img"
        aria-label={t('aiDesk.groupProportionDistributionBars', { length: snapshot.cohorts.length })}
      >
        {snapshot.cohorts.map((cohort, idx) => (
          <div
            key={cohort.id}
            title={`${cohort.name} ${cohort.sharePercent.toFixed(1)}%`}
            style={{
              width: `${cohort.sharePercent}%`,
              backgroundColor: COHORT_PALETTE[idx % COHORT_PALETTE.length],
            }}
            className="h-full border-r border-[var(--sheet)] transition-[width] duration-300 last:border-r-0"
          />
        ))}
      </div>

      <div className="mt-3 divide-y divide-[var(--rule)] border-y border-[var(--rule)]">
        {snapshot.cohorts.map((cohort, idx) => {
          const base = baselineMap.get(cohort.id)
          const deltaShare = base ? Math.round((cohort.sharePercent - base.sharePercent) * 10) / 10 : 0
          const color = COHORT_PALETTE[idx % COHORT_PALETTE.length]

          return (
            <div
              key={cohort.id}
              className="group gn-caption -mx-2 grid grid-cols-[minmax(124px,1.2fr)_68px_68px_minmax(0,1.6fr)_72px] items-center gap-3 rounded-[var(--r-xs)] px-2 py-2.5 transition-colors hover:bg-[var(--surface-tint)]/75"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
                <span className="truncate font-semibold text-[var(--ink)]">{cohort.name}</span>
              </div>

              <div className="text-right font-semibold text-[var(--ink)] tabular-nums">
                {cohort.sharePercent.toFixed(1)}%
                {isForked && deltaShare !== 0 && (
                  <span
                    className={cn(
                      'gn-meta ml-1 font-medium',
                      deltaShare > 0 ? 'text-[var(--accent)]' : 'text-[var(--vermilion)]',
                    )}
                  >
                    {deltaShare > 0 ? '+' : ''}
                    {deltaShare}
                  </span>
                )}
              </div>

              <div
                className={cn(
                  'text-right font-medium tabular-nums',
                  cohort.avgSentiment >= 0.08
                    ? 'text-[var(--pine)]'
                    : cohort.avgSentiment <= -0.08
                      ? 'text-[var(--vermilion)]'
                      : 'text-[var(--ink-muted)]',
                )}
              >
                {cohort.avgSentiment > 0 ? '+' : ''}
                {cohort.avgSentiment.toFixed(2)}
              </div>

              <div className="truncate text-[var(--ink-muted)]" title={cohort.dominantNarrative}>
                {cohort.dominantNarrative}
              </div>

              <div className="flex justify-end">
                <EditorialButton
                  variant="ghost"
                  size="sm"
                  icon={<MessageSquare size={12} />}
                  onClick={() => onInterview(cohort)}
                  className="opacity-55 transition-[opacity,background-color,border-color,color] group-hover:border-[var(--rule)] group-hover:bg-[var(--surface)] group-hover:text-[var(--accent)] group-hover:opacity-100 group-focus-within:border-[var(--rule)] group-focus-within:bg-[var(--surface)] group-focus-within:text-[var(--accent)] group-focus-within:opacity-100 focus-visible:opacity-100"
                >{t('aiDesk.interview')}</EditorialButton>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
