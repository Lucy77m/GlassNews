import { HeatChartCard } from './HeatChartCard'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { TrendSeries } from '@/contracts/progress'
import { useI18n } from '@/i18n/useI18n'

export function ProgressTrendPicker({ trend, selectedDay: day, compact = true, dateLabel, onDayChange }: {
  trend?: TrendSeries
  selectedDay: string
  compact?: boolean
  dateLabel: (time: string) => string
  onDayChange: (day: string) => void
}) {
  const { t, locale } = useI18n()
  const trendMax = Math.max(1, ...(trend?.buckets.map(({ observed, active }) => observed ? active : 0) ?? []))
  if (!compact && trend) {
    const peak = trend.buckets.filter(b => b.observed && b.active > 0).sort((a, b) => b.active - a.active)[0]
    const date = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })
    const note = [trend.buckets.some(b => !b.observed) && t('r42.trend.empty'),
      trend.historyStart && t('pulse.r16.history', { time: dateLabel(trend.historyStart) })].filter(Boolean).join(' · ')
    return <HeatChartCard peak={peak?.start} selected={day} onSelect={onDayChange} note={note}
      label={t('r40.trend')} heading={peak ? t('r40.daily', {
        date: date.format(new Date(peak.start)), n: peak.active,
      }) : t('r40.trend')}
      bars={trend.buckets.map((b, index) => ({
        id: b.start, missing: !b.observed, value: b.observed ? b.active : 0,
        tick: trend.buckets.length <= 7 ? date.format(new Date(b.start))
          : index % 3 === 0 ? String(new Date(b.start).getDate()) : '',
        label: dateLabel(b.start) + ' · ' + (b.observed
          ? t('pulse.r16.daily', { active: b.active, sources: b.sources, ok: b.successful, failed: b.failed })
          : t('pulse.r16.noCoverage')),
      }))} />
  }
  return (
    <>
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
