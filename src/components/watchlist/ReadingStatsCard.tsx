import { StateLine } from '@/components/common/PaneState'
import { useRequestScope } from '@/lib/use-request-scope'
import { useCallback, useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { cn } from '@/lib/utils'
import type { ReadingStats } from '@/contracts/r21'
import { getR21Bridge } from '@/platform/r21-bridge'
import { applyEditorialCurationRule } from '@/lib/editorial-curation'
import { useSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'

const CHART_WIDTH = 280
const CHART_HEIGHT = 64

/** R21：本地阅读统计。平时只占一行，展开后才有柱状图、分布与高噪源降权。 */
export function ReadingStatsCard() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const [days, setDays] = useState<7 | 30>(7)
  const [stats, setStats] = useState<ReadingStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(() => globalThis.sessionStorage?.getItem('gn-reading-stats-expanded') === '1')
  const [notice, setNotice] = useState('')

  const requests = useRequestScope(days)
  const load = useCallback(async (windowDays: 7 | 30) => {
    const current = requests.begin()
    const bridge = getR21Bridge()
    if (!bridge) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const result = await bridge.stats.getReadingStats(windowDays)
      if (!current()) return
      setStats(result)
      setFailed(false)
    } catch {
      if (current()) setFailed(true)
    } finally {
      requests.finish(setLoading, current)
    }
  }, [requests])

  useEffect(() => {
    void load(days)
  }, [days, load])

  const downweight = (sourceLabel: string, sourceKey: string) => {
    if (applyEditorialCurationRule({ kind: 'demote', sourceKey })) setNotice(t('r21.stats.downweighted', { source: sourceLabel }))
  }

  const maxDaily = stats ? Math.max(1, ...stats.daily.map((d) => d.count)) : 1
  const demoted = new Set(settings.sources.demotedSources ?? [])
  const hasRead = Boolean(stats && stats.totalRead > 0)

  const renderSummary = () => {
    if (loading && !stats) return <span className="gn-meta text-[var(--ink-muted)]">{t('r21.stats.loading')}</span>
    if (failed) {
      return <>
        <span role="alert" className="gn-meta min-w-0 text-[var(--ink-muted)]">{t('r31.watchlist.statsFailed')}</span>
        <EditorialButton className="ml-auto" onClick={() => void load(days)}>{t('common.retry')}</EditorialButton>
      </>
    }
    if (!stats || !hasRead) return <span className="gn-meta text-[var(--ink-muted)]">{t('r21.stats.empty')}</span>
    return (
      <button type="button" aria-expanded={open} aria-label={t('r21.stats.title')} onClick={() => {
        globalThis.sessionStorage?.setItem('gn-reading-stats-expanded', open ? '0' : '1')
        setOpen(!open)
      }}
        className="gn-stats-line gn-meta">
        <span className="gn-stats-figures">
          <span>{t('r21.stats.totalRead')} <b>{stats.totalRead}</b></span>
          <span>{t('r21.stats.read7d')} <b>{stats.readLast7d}</b></span>
          <span>{t('r21.stats.streak')} <b>{stats.streakDays}</b></span>
        </span>
        <ChevronDown size={14} aria-hidden className={cn('ml-auto shrink-0', open && 'rotate-180')} />
      </button>
    )
  }

  const renderDetails = (shown: ReadingStats) => (
    <div className="space-y-3 border-t border-[var(--rule)] py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="gn-meta text-[var(--ink-muted)]">{t('r21.stats.dailyChart')}</span>
        <SegmentedControl compact ariaLabel={t('r21.stats.dailyChart')} value={days} onChange={setDays}
          options={[{ value: 7, label: t('r21.stats.days7') }, { value: 30, label: t('r21.stats.days30') }]} />
      </div>
      <svg role="img" aria-label={t('r21.stats.dailyChart')} viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} className="h-16 w-full">
        {shown.daily.map((day, index) => {
          const barWidth = CHART_WIDTH / Math.max(1, shown.daily.length)
          const height = (day.count / maxDaily) * (CHART_HEIGHT - 8)
          return (
            <rect key={day.date} x={index * barWidth + 1} y={CHART_HEIGHT - height} width={Math.max(1, barWidth - 2)}
              height={Math.max(day.count > 0 ? 2 : 0, height)} rx={1} fill="var(--ink-muted)" opacity={day.count > 0 ? 0.85 : 0.2} />
          )
        })}
      </svg>
      <p className="gn-meta text-[var(--ink-muted)]">{t('r21.stats.read30d')} {shown.readLast30d} · {t('r21.stats.streak')} {shown.streakDays}</p>
      <StatsBreakdown title={t('r21.stats.byCategory')} rows={shown.byCategory.map(({ category, count }) => [category, count])} />
      <StatsBreakdown title={t('r21.stats.byDomain')} rows={shown.byDomain.map(({ domain, count }) => [domain, count])} />
      <div>
        <div className="gn-meta mb-1 font-semibold text-[var(--ink-muted)]">{t('r21.stats.noisySources')}</div>
        {shown.noisySources.length === 0 ? (
          <StateLine kind="empty" title={t('r21.stats.noisyEmpty')} />
        ) : (
          <ul className="divide-y divide-[var(--rule)]">
            {shown.noisySources.map((source) => {
              const key = shown.labelKeys && Object.hasOwn(shown.labelKeys, source.sourceLabel) ? shown.labelKeys[source.sourceLabel] : undefined
              return <li key={source.sourceLabel} className="flex items-center justify-between gap-2 py-1">
                <span className="gn-meta min-w-0 truncate text-[var(--ink)]" title={source.sourceLabel}>{source.sourceLabel} · {source.total}</span>
                <EditorialButton className="shrink-0" disabled={!key || demoted.has(key)} title={key ? undefined : t('r35.demote.noKey')}
                  onClick={() => { if (key) downweight(source.sourceLabel, key) }}>{t('r21.stats.downweight')}</EditorialButton>
              </li>
            })}
          </ul>
        )}
        {notice && <p className="gn-meta mt-1 text-[var(--ink-muted)]" role="status">{notice}</p>}
      </div>
    </div>
  )

  return (
    <section aria-label={t('r21.stats.title')} data-reading-stats-card=""
      className="border-b border-[var(--rule)]">
      <div className="flex min-h-8 flex-wrap items-center gap-2 py-1">{renderSummary()}</div>
      {open && stats && hasRead && !failed && renderDetails(stats)}
    </section>
  )
}

function StatsBreakdown({ title, rows }: { title: string; rows: Array<[string, number]> }) {
  if (!rows.length) return null
  return (
    <div>
      <div className="gn-meta mb-1 font-semibold text-[var(--ink-muted)]">{title}</div>
      <p className="gn-meta text-[var(--ink-muted)] [overflow-wrap:anywhere]">{rows.map(([name, count]) => `${name} ${count}`).join(' · ')}</p>
    </div>
  )
}
