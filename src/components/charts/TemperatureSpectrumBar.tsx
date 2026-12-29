import { EditorialButton } from '@/components/common/EditorialButton'
import { formatShare } from '@/lib/cluster-metrics'
import { ChevronRight } from 'lucide-react'
import type { TopicCluster } from '@/contracts/glassnews'
import { computeRegionMetrics } from '@/lib/cluster-metrics'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'
import { hasBilingualTopic } from '@/core/state-honesty-pure'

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
  const { t } = useI18n()
  const metrics = computeRegionMetrics(cluster)
  const isLead = variant === 'lead'
  const compact = variant === 'compact'
  const bilingual = hasBilingualTopic(cluster)

  return (
    <EditorialButton
      type="button"
      onClick={(event) => {
        event.stopPropagation()
        onOpenContrast()
      }}
      aria-label={t('common.openSTemperatureDifferenceComparison', { headline: cluster.headline })}
      variant="plain" className={cn("group rounded-[var(--r-sm)] text-left hover:bg-[var(--surface-tint)]/75", compact ? "w-full px-1 py-0.5" : "-m-2 w-[calc(100%+1rem)] p-2")}
    >
      <div className={cn('gn-meta flex items-center justify-between gap-2 whitespace-nowrap tabular-nums', compact && 'flex-wrap')}>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[var(--ink-muted)]">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-[var(--accent)]" />
          {isLead ? t('common.chineseVolume') : t('common.chinese')}{' '}
          <strong className="font-semibold text-[var(--ink)]">{formatShare(metrics.cnSharePct)}</strong>
        </span>

        {bilingual && (
          <span className="shrink-0 font-semibold text-[var(--amber)]">
            {isLead ? t('common.temperatureDifferenceBetweenInsideAnd') : t('common.temperatureDifference')} {cluster.temperatureGapScore}/100
          </span>
        )}

        <span className="inline-flex shrink-0 items-center gap-1.5 text-[var(--ink-muted)]">
          {isLead ? t('common.englishVolume') : t('common.english')}{' '}
          <strong className="font-semibold text-[var(--ink)]">{formatShare(metrics.enSharePct)}</strong>
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-[var(--ink-subtle)]" />
        </span>
        {compact && <span className="shrink-0 font-medium text-[var(--accent)] group-hover:underline">{t('common.fullScreenComparison')}</span>}
      </div>

      <div
        className={cn(
          'mt-2 flex w-full overflow-hidden rounded-[var(--r-sm)] bg-[var(--track-well)]',
          compact ? 'h-1' : isLead ? 'h-2.5' : 'h-2',
        )}
      >
        <span
          className="block h-full bg-[var(--accent)] transition-[width,background-color] duration-200"
          style={{ width: `${metrics.cnSharePct ?? 0}%` }}
        />
        <span
          className="block h-full bg-[var(--ink-subtle)] transition-[width,background-color] duration-200"
          style={{ width: `${metrics.enSharePct ?? 0}%` }}
        />
      </div>

      {!compact && <div className="gn-caption mt-2 flex items-center justify-between gap-2">
        <span className="truncate text-[var(--ink-muted)]">{cluster.temperatureGapLabel}</span>
        <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-[var(--accent)] group-hover:underline">
          <span>{isLead ? t('common.details') : t('common.control')}</span>
          <ChevronRight size={14} />
        </span>
      </div>}
    </EditorialButton>
  )
}
