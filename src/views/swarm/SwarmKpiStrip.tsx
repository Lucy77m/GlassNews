import type { SwarmCohortSnapshot } from '@/contracts/glassnews'
import { computeAverageSentiment, computeBilingualGap, computePolarization } from '@/lib/swarm-engine'
import { cn } from '@/lib/utils'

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
  const sentiment = computeAverageSentiment(snapshot)
  const baselineSentiment = computeAverageSentiment(baseline)
  const polarization = computePolarization(snapshot)
  const baselinePolarization = computePolarization(baseline)
  const gap = computeBilingualGap(snapshot.cohorts)
  const dominant = [...snapshot.cohorts].sort((a, b) => b.sharePercent - a.sharePercent)[0]
  const deviation = isForked ? sentiment - baselineSentiment : 0

  const cells = [
    {
      label: '综合情绪',
      value: signed(sentiment),
      sub: isForked
        ? `基准 ${signed(baselineSentiment)} · Δ ${signed(deviation)}`
        : `+${currentHour}h 加权均值`,
      tone:
        sentiment >= 0.08
          ? 'text-[var(--pine)]'
          : sentiment <= -0.08
            ? 'text-[var(--vermilion)]'
            : 'text-[var(--ink)]',
    },
    {
      label: '舆论极化度',
      value: `${polarization}`,
      sub: `/ 100${isForked ? ` · 基准 ${baselinePolarization}` : ' · 群体情绪离散度'}`,
      tone:
        polarization >= 66
          ? 'text-[var(--vermilion)]'
          : polarization <= 33
            ? 'text-[var(--pine)]'
            : 'text-[var(--ink)]',
    },
    {
      label: gap.hasBoth ? '中外预测温差' : '主导群体',
      value: gap.hasBoth ? `${gap.gapScore}` : (dominant?.name.slice(0, 6) ?? '—'),
      sub: gap.hasBoth
        ? `国内 ${signed(gap.cnAvg)} · 海外 ${signed(gap.enAvg)}`
        : dominant
          ? `占比 ${dominant.sharePercent.toFixed(1)}%`
          : '暂无群体数据',
      tone: gap.hasBoth && gap.gapScore >= 25 ? 'text-[var(--vermilion)]' : 'text-[var(--ink)]',
    },
    {
      label: isForked ? '分叉偏离' : '当前拐点',
      value: isForked ? signed(deviation) : inflection ? `+${inflection.hour}h` : '—',
      sub: isForked
        ? '相对基准趋势的情绪偏移'
        : inflection
          ? `情绪变动 ${signed(inflection.delta)}`
          : '时间步不足，尚未出现拐点',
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
