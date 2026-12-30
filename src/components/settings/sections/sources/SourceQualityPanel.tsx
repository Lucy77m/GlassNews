import { StateLine } from '@/components/common/PaneState'
import type { ToastFn } from '@/lib/toast-store'
import { useRequestScope } from '@/lib/use-request-scope'
import { useCallback, useEffect, useState } from 'react'
import { BarChart3, RefreshCw, RotateCcw, Search } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { SourceQualityReport } from '@/contracts/provenance'
import { getProvenanceBridge } from '@/platform/provenance-bridge'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { restoreDemotedSource } from '@/settings/source-demotion'
import { updateSettings } from '@/settings/store'
import { applyEditorialCurationRule } from '@/lib/editorial-curation'
import { LegacyDownweightNotice } from './LegacyDownweightNotice'
import { averageQualityRates } from './source-health-insights'
import { useI18n } from '@/i18n/useI18n'

const COLLAPSED_ROWS = 6
const GRADE_LEVEL = { A: 'healthy', B: 'slow', C: 'failing' } as const

function QualitySummary({ report }: { report: SourceQualityReport }) {
  const { t } = useI18n()
  const { readability, wall } = averageQualityRates(report.sources)
  const percent = (value: number | null) => value === null ? '—' : `${Math.round(value * 100)}%`
  return (
    <dl className="gn-source-health-summary gn-meta" data-quality-summary="">
      {(['A', 'B', 'C'] as const).map((grade) => (
        <div key={grade} className="gn-source-health-badge" data-level={GRADE_LEVEL[grade]} data-quality-grade={grade}>
          <dt>{t('r41.quality.gradeOf', { grade })}</dt><dd>{report.summary?.[grade] ?? '—'}</dd>
        </div>
      ))}
      <div><dt>{t('r41.quality.readability')}</dt><dd>{percent(readability)}</dd></div>
      <div><dt>{t('r41.quality.wall')}</dt><dd>{percent(wall)}</dd></div>
    </dl>
  )
}

export function SourceQualityPanel({
  settings,
  onDiscoverDomain,
  onToast,
  onLoaded,
}: {
  settings: SettingsV1
  onDiscoverDomain?: (url: string) => void
  onToast?: ToastFn
  onLoaded?: (sources: SourceQualityReport['sources']) => void
}) {
  const { t } = useI18n()
  const bridge = getProvenanceBridge()
  const [report, setReport] = useState<SourceQualityReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [showAll, setShowAll] = useState(false)

  const requests = useRequestScope(bridge)
  const load = useCallback(async () => {
    const current = requests.begin()
    if (!bridge) return
    setLoading(true)
    try {
      const result = await bridge.getSourceQuality(30)
      if (!current()) return
      setReport(result)
      setFailed(false)
      onLoaded?.(result.sources)
    } catch {
      // The last good report stays on screen.
      if (current()) setFailed(true)
    } finally {
      requests.finish(setLoading, current)
    }
  }, [requests, bridge, onLoaded])

  useEffect(() => {
    void load()
  }, [load])

  if (!bridge) return null

  const labelKeys = report?.labelKeys ?? {}
  const rows = [...(report?.sources ?? [])].sort((a, b) => (a.qualityScore ?? 101) - (b.qualityScore ?? 101))
  const demoted = new Set(settings.sources.demotedSources ?? [])
  const hiddenTopics = settings.reading.hiddenTopicIds ?? []

  const toggleDemoted = (key: string) => {
    if (!demoted.has(key)) {
      applyEditorialCurationRule({ kind: 'demote', sourceKey: key })
      return
    }
    updateSettings((prev) => restoreDemotedSource(prev, key))
    onToast?.(t('r18.quality.downweightUpdated'), 'success')
  }

  const restoreHiddenTopic = (topicId: string) => {
    updateSettings((prev) => ({
      ...prev,
      reading: {
        ...prev.reading,
        hiddenTopicIds: (prev.reading.hiddenTopicIds ?? []).filter((id) => id !== topicId),
      },
    }))
    onToast?.(t('r18.quality.hiddenRestored'), 'success')
  }

  return (
    <section aria-label={t('r18.quality.panelTitle')} className="space-y-4" data-testid="source-quality-panel">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--rule-strong)] pb-1.5">
        <div className="flex items-center gap-2">
          <BarChart3 size={14} className="text-[var(--accent)]" />
          <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('r18.quality.panelTitle')}</h2>
        </div>
        <EditorialButton size="sm" variant="ghost" icon={<RefreshCw size={14} className={loading ? 'animate-spin' : ''} />} onClick={() => void load()}>
          {t('r18.common.refresh')}
        </EditorialButton>
      </div>

      {failed && (
        <StateLine kind="error" title={t('r43.quality.failed')} action={
          <EditorialButton size="sm" disabled={loading} onClick={() => void load()}>{t('common.retry')}</EditorialButton>
        }>{t(report ? 'r43.quality.showingLast' : 'r43.quality.failedHint')}</StateLine>
      )}
      {!!report?.unavailable?.length && (
        <StateLine kind="stale" title={t('r43.quality.partial')}>
          {t(report.summary ? 'r43.quality.partialHint' : 'r43.quality.ungraded')}
        </StateLine>
      )}

      {report && <LegacyDownweightNotice settings={settings} labelKeys={labelKeys} />}

      {report && report.sources.length > 0 && <QualitySummary report={report} />}

      {report && report.sources.length > 0 ? (
        <div className="gn-quality-table overflow-x-auto">
          <table className="w-full text-left gn-meta">
            <thead className="border-b border-[var(--rule)] text-[var(--ink-subtle)]">
              <tr>
                <th className="px-2.5 py-1.5 font-medium">{t('r18.quality.colSource')}</th>
                <th className="px-2.5 py-1.5 font-medium tabular-nums">{t('r41.quality.grade')}</th>
                <th className="px-2.5 py-1.5 font-medium tabular-nums">{t('r18.quality.colItems')}</th>
                <th className="px-2.5 py-1.5 font-medium tabular-nums">{t('r18.quality.colReprint')}</th>
                <th className="px-2.5 py-1.5 font-medium tabular-nums">{t('r18.quality.colPrimary')}</th>
                <th className="px-2.5 py-1.5 font-medium tabular-nums">{t('r18.quality.colRumor')}</th>
                <th className="px-2.5 py-1.5 font-medium">{t('r18.quality.colAction')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {rows.slice(0, showAll ? undefined : COLLAPSED_ROWS).map((row) => {
                const label = row.sourceLabel || row.platform
                const key = Object.hasOwn(labelKeys, label) ? labelKeys[label] : undefined
                const isDown = key !== undefined && demoted.has(key)
                return (
                  <tr key={`${row.platform}:${row.sourceLabel}`}>
                    <td className="px-2.5 py-1.5 font-medium text-[var(--ink)]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{row.sourceLabel}</span>
                        {row.stale && row.newestItemAgeDays !== undefined && (
                          <span className="gn-source-health-badge" data-level="slow"
                            title={t('settings.staleDaysUnupdated', { days: row.newestItemAgeDays })}>
                            {t('settings.staleOver30Days')}
                          </span>
                        )}
                        {(row.missingTimeCount ?? 0) > 0 && (
                          <span className="gn-source-health-badge">
                            {t('settings.missingPublishTime')} {row.missingTimeCount}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-2.5 py-1.5 tabular-nums">
                      {row.qualityGrade ? (
                        <span className="gn-source-health-badge" data-level={GRADE_LEVEL[row.qualityGrade]}>
                          {row.qualityGrade}{row.qualityScore !== undefined && ` ${Math.round(row.qualityScore)}`}
                        </span>
                      ) : '—'}
                    </td>
                    <td className="px-2.5 py-1.5 tabular-nums text-[var(--ink-muted)]">{row.totalItems}</td>
                    <td className="px-2.5 py-1.5 tabular-nums text-[var(--ink-muted)]">{Math.round(row.reprintRatio * 100)}%</td>
                    <td className="px-2.5 py-1.5 tabular-nums text-[var(--ink-muted)]">{Math.round(row.primaryClueRatio * 100)}%</td>
                    <td className="px-2.5 py-1.5 tabular-nums text-[var(--ink-muted)]">{row.rumorItems}/{row.debunkedCount}</td>
                    <td className="px-2.5 py-1.5">
                      <EditorialButton
                        type="button"
                        disabled={!key}
                        title={key ? undefined : t('r35.demote.noKey')}
                        onClick={() => { if (key) toggleDemoted(key) }}
                        variant="link" className={isDown ? 'min-h-6' : 'gn-row-action min-h-6'}
                      >
                        {isDown ? t('r18.quality.restoreWeight') : t('r18.quality.downweight')}
                      </EditorialButton>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {rows.length > COLLAPSED_ROWS && (
            <EditorialButton variant="plain" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}
              className="gn-meta w-full border-t border-[var(--rule)] py-1.5 text-center text-[var(--accent)] hover:bg-[var(--surface-tint)]">
              {showAll ? t('r41.quality.showLess') : t('r41.quality.showAll', { count: rows.length })}
            </EditorialButton>
          )}
        </div>
      ) : report ? (
        <StateLine kind="empty" title={t('r18.quality.empty')} />
      ) : !failed && <StateLine kind="loading" title={t('common.loading')} />}

      {report && report.suggestedPrimaryDomains.length > 0 && (
        <div className="space-y-2">
          <div className="gn-caption font-medium text-[var(--ink-muted)]">{t('r18.quality.suggestedDomainsTitle')}</div>
          <div className="flex flex-wrap gap-2">
            {report.suggestedPrimaryDomains.map((d) => (
              <div key={d.domain} className="gn-meta inline-flex items-center gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2.5 py-1">
                <span className="font-medium text-[var(--ink)]">{d.domain}</span>
                <span className="text-[var(--ink-subtle)]">×{d.citedCount}</span>
                {onDiscoverDomain && (
                  <EditorialButton
                    type="button"
                    onClick={() => onDiscoverDomain(`https://${d.domain}`)}
                    variant="link" className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                  >
                    <Search size={14} />
                    <span>{t('r18.discovery.discoverAction')}</span>
                  </EditorialButton>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {hiddenTopics.length > 0 && (
        <div className="space-y-1.5">
          <div className="gn-caption font-medium text-[var(--ink-muted)]">
            {t('r18.quality.hiddenTopicsTitle')} ({hiddenTopics.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {hiddenTopics.map((id) => (
              <EditorialButton
                key={id}
                type="button"
                onClick={() => restoreHiddenTopic(id)}
                variant="plain" className="gn-meta inline-flex items-center gap-1 border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                <RotateCcw size={14} />
                <span className="max-w-[140px] truncate">{id}</span>
              </EditorialButton>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
