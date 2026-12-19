import { useRequestScope } from '@/lib/use-request-scope'
import { useCallback, useEffect, useState } from 'react'
import { BarChart3 } from 'lucide-react'
import type { ReadingStats } from '@/contracts/r21'
import { getR21Bridge } from '@/platform/r21-bridge'
import { useSettings, updateSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'

const CHART_WIDTH = 280
const CHART_HEIGHT = 64

/** R21：本地阅读统计卡片（纯 SVG 柱状图 + 零点击高噪源一键降权，零玻璃宿主）。 */
export function ReadingStatsCard() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const [days, setDays] = useState<7 | 30>(7)
  const [stats, setStats] = useState<ReadingStats | null>(null)
  const [loading, setLoading] = useState(true)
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
    } catch {
      if (current()) setStats(null)
    } finally {
      requests.finish(setLoading, current)
    }
  }, [requests])

  useEffect(() => {
    void load(days)
  }, [days, load])

  const downweight = (sourceLabel: string) => {
    updateSettings((prev) => {
      const current = prev.sources.downweightedSources ?? []
      if (current.includes(sourceLabel)) return prev
      return {
        ...prev,
        sources: { ...prev.sources, downweightedSources: [...current, sourceLabel].slice(0, 200) },
      }
    })
    setNotice(t('r21.stats.downweighted', { source: sourceLabel }))
  }

  const maxDaily = stats ? Math.max(1, ...stats.daily.map((d) => d.count)) : 1
  const downweighted = new Set(settings.sources.downweightedSources ?? [])

  return (
    <section
      aria-label={t('r21.stats.title')}
      data-reading-stats-card=""
      className="space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <BarChart3 size={14} className="text-[var(--accent)]" aria-hidden />
          <div>
            <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('r21.stats.title')}</h3>
            <p className="gn-meta text-[var(--ink-muted)]">{t('r21.stats.subtitle')}</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-pressed={days === 7}
            className={`gn-meta cursor-pointer rounded-[var(--r-sm)] border px-2 py-0.5 ${days === 7 ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--rule)] text-[var(--ink-muted)]'}`}
            onClick={() => setDays(7)}
          >{t('r21.stats.days7')}</button>
          <button
            type="button"
            aria-pressed={days === 30}
            className={`gn-meta cursor-pointer rounded-[var(--r-sm)] border px-2 py-0.5 ${days === 30 ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--rule)] text-[var(--ink-muted)]'}`}
            onClick={() => setDays(30)}
          >{t('r21.stats.days30')}</button>
        </div>
      </div>

      {loading ? (
        <p className="gn-caption text-[var(--ink-subtle)]">{t('r21.stats.loading')}</p>
      ) : !stats || stats.totalRead === 0 ? (
        <p className="gn-caption text-[var(--ink-subtle)]">{t('r21.stats.empty')}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5">
              <div className="gn-meta text-[var(--ink-muted)]">{t('r21.stats.totalRead')}</div>
              <div className="gn-caption font-semibold text-[var(--ink)]">{stats.totalRead}</div>
            </div>
            <div className="rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5">
              <div className="gn-meta text-[var(--ink-muted)]">{t('r21.stats.read7d')}</div>
              <div className="gn-caption font-semibold text-[var(--ink)]">{stats.readLast7d}</div>
            </div>
            <div className="rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5">
              <div className="gn-meta text-[var(--ink-muted)]">{t('r21.stats.read30d')}</div>
              <div className="gn-caption font-semibold text-[var(--ink)]">{stats.readLast30d}</div>
            </div>
            <div className="rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5">
              <div className="gn-meta text-[var(--ink-muted)]">{t('r21.stats.streak')}</div>
              <div className="gn-caption font-semibold text-[var(--ink)]">{stats.streakDays}</div>
            </div>
          </div>

          <svg
            role="img"
            aria-label={t('r21.stats.dailyChart')}
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
            className="h-16 w-full"
          >
            {stats.daily.map((day, index) => {
              const barWidth = CHART_WIDTH / Math.max(1, stats.daily.length)
              const height = (day.count / maxDaily) * (CHART_HEIGHT - 8)
              return (
                <rect
                  key={day.date}
                  x={index * barWidth + 1}
                  y={CHART_HEIGHT - height}
                  width={Math.max(1, barWidth - 2)}
                  height={Math.max(day.count > 0 ? 2 : 0, height)}
                  rx={1}
                  fill="var(--accent)"
                  opacity={day.count > 0 ? 0.85 : 0.2}
                />
              )
            })}
          </svg>

          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <div className="gn-meta mb-1 font-semibold text-[var(--ink-muted)]">{t('r21.stats.byCategory')}</div>
              <div className="flex flex-wrap gap-1.5">
                {stats.byCategory.map((row) => (
                  <span key={row.category} className="gn-meta rounded-[var(--r-sm)] border border-[var(--rule)] px-1.5 py-0.5 text-[var(--ink-muted)]">
                    {row.category} · {row.count}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <div className="gn-meta mb-1 font-semibold text-[var(--ink-muted)]">{t('r21.stats.byDomain')}</div>
              <div className="flex flex-wrap gap-1.5">
                {stats.byDomain.map((row) => (
                  <span key={row.domain} className="gn-meta rounded-[var(--r-sm)] border border-[var(--rule)] px-1.5 py-0.5 text-[var(--ink-muted)]">
                    {row.domain} · {row.count}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="gn-meta mb-1 font-semibold text-[var(--ink-muted)]">{t('r21.stats.noisySources')}</div>
            {stats.noisySources.length === 0 ? (
              <p className="gn-meta text-[var(--ink-subtle)]">{t('r21.stats.noisyEmpty')}</p>
            ) : (
              <ul className="space-y-1">
                {stats.noisySources.map((source) => (
                  <li key={source.sourceLabel} className="flex items-center justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] px-2 py-1">
                    <span className="gn-meta min-w-0 truncate text-[var(--ink)]">{source.sourceLabel} · {source.total}</span>
                    <button
                      type="button"
                      className="gn-meta shrink-0 cursor-pointer rounded-[var(--r-sm)] border border-[var(--rule)] px-2 py-0.5 text-[var(--ink-muted)] hover:text-[var(--accent)]"
                      disabled={downweighted.has(source.sourceLabel)}
                      onClick={() => downweight(source.sourceLabel)}
                    >{t('r21.stats.downweight')}</button>
                  </li>
                ))}
              </ul>
            )}
            {notice && <p className="gn-meta mt-1 text-[var(--ink-muted)]" role="status">{notice}</p>}
          </div>
        </>
      )}
    </section>
  )
}
