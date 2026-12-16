import type { SwarmCohortSnapshot } from '@/contracts/glassnews'
import { computeAverageSentiment, computeBilingualGap, computePolarization } from '@/lib/swarm-engine'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'

type SwarmKpiStripProps = {
  snapshot: SwarmCohortSnapshot
  baseline: SwarmCohortSnapshot
  isForked: boolean
  inflection: { hour: number; delta: number } | null
  currentHour: number
}

function signed(value: number): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}`
}

export function SwarmKpiStrip({
  snapshot,
  baseline,
  isForked,
  inflection,
  currentHour,
}: SwarmKpiStripProps) {
  const { t } = useI18n()
  const sentiment = computeAverageSentiment(snapshot)
  const baselineSentiment = computeAverageSentiment(baseline)
  const polarization = computePolarization(snapshot)
  const baselinePolarization = computePolarization(baseline)
  const gap = computeBilingualGap(snapshot.cohorts)
  const dominant = [...snapshot.cohorts].sort((a, b) => b.sharePercent - a.sharePercent)[0]
  const deviation = isForked ? sentiment - baselineSentiment : 0

  const cells = [
    {
      label: t('aiDesk.comprehensiveEmotions'),
      value: signed(sentiment),
      sub: isForked
        ? t('aiDesk.benchmark2', { v0: signed(baselineSentiment), v1: signed(deviation) })
        : t('aiDesk.hWeightedMean', { currentHour }),
      tone:
        sentiment >= 0.08
          ? 'text-[var(--pine)]'
          : sentiment <= -0.08
            ? 'text-[var(--vermilion)]'
            : 'text-[var(--ink)]',
    },
    {
      label: t('aiDesk.publicOpinionPolarization'),
      value: `${polarization}`,
      sub: `/ 100${isForked ? t('aiDesk.baseline', { baselinePolarization }) : t('aiDesk.groupEmotionalDispersion')}`,
      tone:
        polarization >= 66
          ? 'text-[var(--vermilion)]'
          : polarization <= 33
            ? 'text-[var(--pine)]'
            : 'text-[var(--ink)]',
    },
    {
      label: gap.hasBoth ? t('aiDesk.predictedTemperatureDifferenceBetweenChina') : t('aiDesk.dominantGroup'),
      value: gap.hasBoth ? `${gap.gapScore}` : (dominant?.name.slice(0, 6) ?? '—'),
      sub: gap.hasBoth
        ? t('aiDesk.domesticOverseas', { v0: signed(gap.cnAvg), v1: signed(gap.enAvg) })
        : dominant
          ? t('aiDesk.proportion', { v0: dominant.sharePercent.toFixed(1) })
          : t('aiDesk.noGroupDataYet'),
      tone: gap.hasBoth && gap.gapScore >= 25 ? 'text-[var(--vermilion)]' : 'text-[var(--ink)]',
    },
    {
      label: isForked ? t('aiDesk.bifurcationDeviation') : t('aiDesk.currentTurningPoint'),
      value: isForked ? signed(deviation) : inflection ? `+${inflection.hour}h` : '—',
      sub: isForked
        ? t('aiDesk.sentimentShiftRelativeToBaseline')
        : inflection
          ? t('aiDesk.moodChanges', { v0: signed(inflection.delta) })
          : t('aiDesk.insufficientTimeStepsNoTurning'),
      tone: 'text-[var(--ink)]',
    },
  ]

  return (
    <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--rule)] sm:grid-cols-4">
      {cells.map((cell) => (
        <div key={cell.label} className="bg-[var(--sheet)] px-3.5 py-2.5">
          <dt className="gn-meta text-[var(--ink-subtle)]">{cell.label}</dt>
          <dd className={cn('gn-ui mt-0.5 text-[18px] font-semibold tabular-nums', cell.tone)}>
            {cell.value}
          </dd>
          <dd className="gn-meta mt-0.5 truncate text-[var(--ink-subtle)] tabular-nums">{cell.sub}</dd>
        </div>
      ))}
    </dl>
  )
}
