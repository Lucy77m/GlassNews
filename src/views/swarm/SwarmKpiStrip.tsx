import type { SwarmCohortSnapshot } from '@/contracts/glassnews'
import { computeAverageSentiment, computeBilingualGap, computePolarization } from '@/lib/swarm-engine'
import { useI18n } from '@/i18n/useI18n'

type SwarmKpiStripProps = {
  snapshot: SwarmCohortSnapshot
  baseline: SwarmCohortSnapshot
  isForked: boolean
  inflection: { hour: number; delta: number } | null
  currentHour: number
}

type Translate = ReturnType<typeof useI18n>['t']

function signed(value: number): string {
  return (value > 0 ? '+' : '') + value.toFixed(2)
}

function sentimentCell(t: Translate, sentiment: number, reference: number, deviation: number, isForked: boolean, currentHour: number) {
  return {
    label: t('aiDesk.comprehensiveEmotions'),
    value: signed(sentiment),
    sub: isForked
      ? t('aiDesk.benchmark2', { v0: signed(reference), v1: signed(deviation) })
      : t('aiDesk.hWeightedMean', { currentHour }),
  }
}

function polarizationCell(t: Translate, snapshot: SwarmCohortSnapshot, baseline: SwarmCohortSnapshot, isForked: boolean) {
  const value = computePolarization(snapshot)
  const baselinePolarization = computePolarization(baseline)
  return {
    label: t('aiDesk.publicOpinionPolarization'),
    value: String(value),
    sub: '/ 100' + (isForked ? t('aiDesk.baseline', { baselinePolarization }) : t('aiDesk.groupEmotionalDispersion')),
  }
}

function cohortCell(t: Translate, cohorts: SwarmCohortSnapshot['cohorts']) {
  const gap = computeBilingualGap(cohorts)
  if (gap.hasBoth) {
    return {
      label: t('aiDesk.predictedTemperatureDifferenceBetweenChina'),
      value: String(gap.gapScore),
      sub: t('aiDesk.domesticOverseas', { v0: signed(gap.cnAvg), v1: signed(gap.enAvg) }),
    }
  }
  const dominant = cohorts.reduce<(typeof cohorts)[number] | undefined>(
    (top, next) => !top || next.sharePercent > top.sharePercent ? next : top, undefined,
  )
  return {
    label: t('aiDesk.dominantGroup'),
    value: dominant?.name.slice(0, 6) ?? '—',
    sub: dominant ? t('aiDesk.proportion', { v0: dominant.sharePercent.toFixed(1) }) : t('aiDesk.noGroupDataYet'),
  }
}

function shiftCell(t: Translate, deviation: number, isForked: boolean, inflection: SwarmKpiStripProps['inflection']) {
  if (isForked) return {
    label: t('aiDesk.bifurcationDeviation'),
    value: signed(deviation),
    sub: t('aiDesk.sentimentShiftRelativeToBaseline'),
  }
  return {
    label: t('aiDesk.currentTurningPoint'),
    value: inflection ? '+' + inflection.hour + 'h' : '—',
    sub: inflection ? t('aiDesk.moodChanges', { v0: signed(inflection.delta) }) : t('aiDesk.insufficientTimeStepsNoTurning'),
  }
}

export function SwarmKpiStrip({ snapshot, baseline, isForked, inflection, currentHour }: SwarmKpiStripProps) {
  const { t } = useI18n()
  const sentiment = computeAverageSentiment(snapshot)
  const baselineSentiment = computeAverageSentiment(baseline)
  const deviation = isForked ? sentiment - baselineSentiment : 0
  const cells = [
    sentimentCell(t, sentiment, baselineSentiment, deviation, isForked, currentHour),
    polarizationCell(t, snapshot, baseline, isForked),
    cohortCell(t, snapshot.cohorts),
    shiftCell(t, deviation, isForked, inflection),
  ]

  return (
    <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--rule)] sm:grid-cols-4">
      {cells.map((cell) => (
        <div key={cell.label} className="bg-[var(--sheet)] px-3.5 py-2.5">
          <dt className="gn-meta text-[var(--ink-subtle)]">{cell.label}</dt>
          <dd className="gn-lead mt-0.5 font-semibold text-[var(--ink)] tabular-nums">{cell.value}</dd>
          <dd className="gn-meta mt-0.5 truncate text-[var(--ink-subtle)] tabular-nums">{cell.sub}</dd>
        </div>
      ))}
    </dl>
  )
}
