import { EditorialButton } from '@/components/common/EditorialButton'
import type { TrendSeries } from '@/contracts/progress'
import { useI18n } from '@/i18n/useI18n'

export function ProgressTrendPicker({ trend, selectedDay: day, days, dateLabel, onDaysChange, onDayChange }: {
  trend?: TrendSeries
  selectedDay: string
  days: 7 | 30
  dateLabel: (time: string) => string
  onDaysChange: (days: 7 | 30) => void
  onDayChange: (day: string) => void
}) {
  const { t, locale } = useI18n()
  const trendMax = Math.max(1, ...(trend?.buckets.map(({ observed, active }) => observed ? active : 0) ?? []))
  return (
    <>
      <div className="mb-3 flex gap-1">
        {([7, 30] as const).map((count) => <EditorialButton size="sm" key={count} aria-pressed={count === days} onClick={() => onDaysChange(count)}
          className="aria-pressed:border-[var(--accent-border)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:font-semibold aria-pressed:text-[var(--accent)]">
          {t('pulse.r16.days', { days: count })}
        </EditorialButton>)}
      </div>
      {trend?.historyStart && <p className="gn-meta">{t('pulse.r16.history', { time: dateLabel(trend.historyStart) })}</p>}
      <div className="my-3 grid grid-cols-2 gap-1">
        {trend?.buckets.map((bucket) => {
          const label = bucket.observed
            ? t('pulse.r16.daily', { active: bucket.active, sources: bucket.sources, ok: bucket.successful, failed: bucket.failed })
            : t('pulse.r16.noCoverage')
          return <EditorialButton key={bucket.start} type="button" title={label} aria-label={`${dateLabel(bucket.start)} · ${label}`}
            aria-pressed={day === bucket.start} onClick={() => onDayChange(bucket.start)}
            variant="plain" className="min-w-0 border border-[var(--rule)] px-1 py-1 text-start aria-pressed:border-[var(--accent)]">
            <span className="gn-meta block">{new Date(bucket.start).toLocaleDateString(locale, { month: 'short', day: 'numeric' })}</span>
            <span className="gn-meta">{bucket.observed ? bucket.active : '—'}</span>
            {bucket.observed && <meter className="gn-trend-meter block w-full" aria-label={label} min={0} max={trendMax} value={bucket.active} />}
          </EditorialButton>
        })}
      </div>
    </>
  )
}
