import { formatShare } from '@/lib/cluster-metrics'
import { ChevronRight } from 'lucide-react'
import type { TopicCluster } from '@/contracts/glassnews'
import { computeRegionMetrics } from '@/lib/cluster-metrics'
import { cn } from '@/lib/utils'

type TemperatureSpectrumBarProps = {
  cluster: TopicCluster
  onOpenContrast: () => void
  variant?: 'lead' | 'card' | 'compact'
}

export function TemperatureSpectrumBar({
  cluster,
  onOpenContrast,
  variant = 'card',
}: TemperatureSpectrumBarProps) {
  const metrics = computeRegionMetrics(cluster)
  const isLead = variant === 'lead'
  const compact = variant === 'compact'

  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation()
        onOpenContrast()
      }}
      aria-label={`打开 ${cluster.headline} 的中外温差对照`}
      className={cn("group cursor-pointer rounded-[var(--r-sm)] text-left transition-colors hover:bg-[var(--surface-tint)]/75", compact ? "w-full px-1 py-0.5" : "-m-2 w-[calc(100%+1rem)] p-2")}
    >
      <div className="gn-meta flex items-center justify-between gap-2 whitespace-nowrap tabular-nums">
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[var(--ink-muted)]">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-[var(--accent)]" />
          {isLead ? '中文声量' : '中文'}{' '}
          <strong className="font-semibold text-[var(--ink)]">{formatShare(metrics.cnSharePct)}</strong>
        </span>

        <span className="shrink-0 font-semibold text-[var(--amber)]">
          {isLead ? '中外温差' : '温差'} {cluster.temperatureGapScore}/100
        </span>

        <span className="inline-flex shrink-0 items-center gap-1.5 text-[var(--ink-muted)]">
          {isLead ? '英文声量' : '英文'}{' '}
          <strong className="font-semibold text-[var(--ink)]">{formatShare(metrics.enSharePct)}</strong>
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-[var(--ink-subtle)]" />
        </span>
        {compact && <span className="shrink-0 font-medium text-[var(--accent)] group-hover:underline">全屏对照</span>}
      </div>

      {!compact && <>
      <div
        className={cn(
          'mt-2 flex w-full overflow-hidden rounded-full bg-[var(--track-well)]',
          isLead ? 'h-2.5' : 'h-2',
        )}
      >
        <span
          className="block h-full bg-[var(--accent)] transition-[width,background-color] duration-300"
          style={{ width: `${metrics.cnSharePct ?? 0}%` }}
        />
        <span
          className="block h-full bg-[var(--ink-subtle)] transition-[width,background-color] duration-300"
          style={{ width: `${metrics.enSharePct ?? 0}%` }}
        />
      </div>

      <div className="gn-caption mt-2 flex items-center justify-between gap-2">
        <span className="truncate text-[var(--ink-muted)]">{cluster.temperatureGapLabel}</span>
        <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-[var(--accent)] group-hover:underline">
          <span>{isLead ? '详情' : '对照'}</span>
          <ChevronRight size={13} />
        </span>
      </div>
      </>}
    </button>
  )
}
