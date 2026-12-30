import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { BackendSyncStatus, SourceAdapterStatus } from '@/contracts/backend'
import type { SourceQualityMetric } from '@/contracts/provenance'
import { requestConfirm } from '@/lib/confirm-store'
import type { SourceErrorKind, SourceHealthLevel, SourceHealthProbeResult } from '@/contracts/r9'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { buildSyncAllOptionsFromSettings } from '@/contracts/sync-options'
import { getSettingsSnapshot, updateSettings } from '@/settings/store'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'
import { useRequestScope } from '@/lib/use-request-scope'
import { buildProbeRequest, singleProbeRequestFor, type ProbeAction } from './source-health-probe'
import {
  disableObservedRss, observedSourceRows, sourceCooldownAt, sourceHealthFeedLabel, sourceHealthLevel,
  staleRssKeys, summarizeObservedSources, type SourceHealthInsights,
} from './source-health-insights'

type Status = SourceAdapterStatus | BackendSyncStatus
type Sources = DesktopSettingsV1['sources']
type PanelHealth = {
  counts: Record<SourceHealthLevel, number>
  report?: SourceHealthProbeResult
  insights?: SourceHealthInsights
}

const HEALTH_LABELS: Record<SourceHealthLevel, string> = {
  get healthy() { return tr('settings.normal') },
  get slow() { return tr('settings.slower') },
  get cooldown() { return tr('settings.coolingDown') },
  get failing() { return tr('settings.abnormal') },
  get idle() { return tr('settings.notDetected') },
}

const ERROR_LABELS: Partial<Record<SourceErrorKind, string>> = {
  get timeout() { return tr('settings.connectionTimeout') },
  get http_403() { return tr('settings.accessRestricted403') },
  get http_429() { return tr('settings.originSiteCurrentLimit429') },
  get http_4xx() { return tr('settings.requestDenied') },
  get http_5xx() { return tr('settings.originSiteFailure') },
  get network() { return tr('settings.networkError') },
  get parse_empty() { return tr('settings.noEntriesRead') },
  get not_modified() { return tr('settings.theContentHasNotChanged') },
}

// One shared timer for this panel and the source badges. No interval remains
// once all mounted views have expired cooldowns, or once the section unmounts.
const clockListeners = new Set<() => void>()
let clockTimer: ReturnType<typeof setInterval> | undefined
const readHealthClock = () => Math.floor(Date.now() / 1000) * 1000
const ignoreHealthClock = () => () => {}
function subscribeHealthClock(listener: () => void) {
  clockListeners.add(listener)
  clockTimer ??= setInterval(() => clockListeners.forEach((notify) => notify()), 15_000)
  return () => {
    clockListeners.delete(listener)
    if (!clockListeners.size && clockTimer !== undefined) {
      clearInterval(clockTimer)
      clockTimer = undefined
    }
  }
}

function useHealthClock(lastDeadline: number) {
  const subscribe = lastDeadline > readHealthClock() ? subscribeHealthClock : ignoreHealthClock
  return useSyncExternalStore(subscribe, readHealthClock, readHealthClock)
}

export function SourceHealthDetails({ status }: { status?: Status }) {
  const { t } = useI18n()
  const deadline = sourceCooldownAt(status)
  const now = useHealthClock(deadline)
  const level = sourceHealthLevel(status, now)
  if (level === 'idle') return null
  const minutes = Math.ceil((deadline - now) / 60_000)
  const detail = level === 'cooldown' ? t('settings.minutesLeft', { minutes }) :
    status?.errorKind === 'http_429' && 'itemCount' in status && status.itemCount ? t('r24.limit') :
      ERROR_LABELS[status?.errorKind ?? 'ok']
  const latency = status?.lastLatencyMs
  return (
    <span className="gn-source-health-badge gn-meta" data-level={level} title={status?.lastError}>
      {[HEALTH_LABELS[level], detail, latency !== undefined && latency + ' ms'].filter(Boolean).join(' · ')}
    </span>
  )
}

function useSourceHealthProbe(sources: Sources, lists: ReturnType<typeof buildSyncAllOptionsFromSettings>,
  onToast: ToastFn, onRefresh?: () => Promise<unknown>,
) {
  const { t } = useI18n()
  const [last, setLast] = useState<{ mode: Sources['networkMode']; report: SourceHealthProbeResult }>()
  const [probing, setProbing] = useState(false)
  const inFlight = useRef(false)
  const latestMode = useRef(sources.networkMode)
  const life = useRequestScope()
  useLayoutEffect(() => { latestMode.current = sources.networkMode }, [sources.networkMode])
  const adapter = getPlatformAdapter()
  const canProbe = adapter.runtime === 'electron'

  async function runProbe(action: ProbeAction) {
    if (!canProbe || inFlight.current) return
    inFlight.current = true
    setProbing(true)
    const currentView = life.begin()
    const mode = sources.networkMode
    const canPublish = () => currentView() && latestMode.current === mode
    try {
      const report = await adapter.backend.probeSources(buildProbeRequest(action, sources, lists))
      if (!canPublish()) return
      setLast({ mode, report })
      await onRefresh?.()
      if (canPublish()) {
        const skipped = report.items.filter((item) => item.skipped).length
        const checked = report.summary.total - skipped
        onToast(report.error ?? (checked > 0
          ? t('settings.sourcesDetectedAnomalies', { total: checked, failing: report.summary.failing })
          : skipped ? t('r30.sourceHealth.allSkipped') : t('settings.thereIsNoSourceTo')),
        report.error ? 'error' : checked > 0 && !report.summary.failing ? 'success' : 'warning')
      }
    } catch {
      if (canPublish()) onToast(t('settings.theSourcePhysicalExaminationFailed'), 'error')
    } finally {
      inFlight.current = false
      life.finish(setProbing, currentView)
    }
  }
  const report = last?.mode === sources.networkMode ? last.report : undefined
  return { report, probing, canProbe, runProbe }
}

const NO_METRICS: SourceQualityMetric[] = []

export function useSourceHealth({
  sources, adapterStatuses, syncStatuses, quality = NO_METRICS, onToast, onRefresh,
}: {
  sources: Sources
  adapterStatuses: SourceAdapterStatus[]
  syncStatuses: BackendSyncStatus[]
  quality?: SourceQualityMetric[]
  onToast: ToastFn
  onRefresh?: () => Promise<unknown>
}) {
  const { t } = useI18n()
  const lists = useMemo(() => buildSyncAllOptionsFromSettings({ sources }), [sources])
  const rows = useMemo(() => observedSourceRows(lists, adapterStatuses, syncStatuses), [lists, adapterStatuses, syncStatuses])
  const now = useHealthClock(Math.max(0, ...rows.map((row) => sourceCooldownAt(row.status))))
  const insights = useMemo(() => summarizeObservedSources(rows, now), [rows, now])
  const { report, ...probe } = useSourceHealthProbe(sources, lists, onToast, onRefresh)
  const problems = useMemo(() => new Map([
    ...[...staleRssKeys(rows, quality, report?.items)].map((key) => [key, 'r41.issue.stale'] as const),
    ...[...insights.repeatedlyFailingRss].map((key) => [key, 'r41.issue.failures'] as const),
  ]), [rows, quality, report, insights])
  async function disableFailures() {
    const keys = new Set(problems.keys())
    const labels = rows.filter((row) => keys.has(row.key)).map((row) => `${row.label} (${t(problems.get(row.key)!)})`)
    const listed = labels.slice(0, 8).join(' · ') + (labels.length > 8 ? ' …' : '')
    if (!await requestConfirm({
      title: t('r41.quality.disableTitle', { count: keys.size }),
      body: `${listed} — ${t('r41.quality.disableHelp')}`,
      confirmLabel: t('r41.quality.disableConfirm'), danger: true,
    })) return
    const { changed } = disableObservedRss(getSettingsSnapshot().settings.sources, keys)
    if (!changed) return
    updateSettings((previous) => ({ ...previous, sources: disableObservedRss(previous.sources, keys).sources }))
    onToast(t('r30.sourceHealth.disabledRss', { count: changed }), 'success')
  }
  const health: PanelHealth = { counts: insights.counts, report, insights }
  return { health, ...probe, disableFailures, failedCount: problems.size }
}

export function SourceHealthCheckupPanel({
  health, probing, canProbe, failedCount, onDisableFailures, onProbe,
}: {
  health: PanelHealth
  probing: boolean
  canProbe: boolean
  failedCount: number
  onDisableFailures: () => void
  onProbe: (request: ProbeAction) => Promise<void>
}) {
  const { t } = useI18n()
  const { counts, report, insights } = health
  const retryCount = insights?.retryCount ?? counts.cooldown + counts.failing
  return (
    <section className="gn-source-health-panel" aria-labelledby="gn-source-health-title" aria-busy={probing}>
      <h2 id="gn-source-health-title" className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.xinyuanPhysicalExaminationCenter')}</h2>
      <SourceHealthTotals counts={counts} report={report} />
      {insights && <ObservedSourceSections insights={insights} />}
      <div className="flex flex-wrap gap-2">
        <EditorialButton variant="secondary" size="sm" disabled={!canProbe || probing}
          onClick={() => void onProbe({ scope: 'enabled' })}>{t('settings.oneClickPhysicalExaminationHas')}</EditorialButton>
        <EditorialButton variant="ghost" size="sm" disabled={!canProbe || probing || retryCount === 0}
          onClick={() => void onProbe({ scope: 'failed-only' })}>{t('r30.sourceHealth.retryAll')}</EditorialButton>
        {failedCount > 0 && <EditorialButton variant="ghost" size="sm" disabled={!canProbe || probing}
          onClick={onDisableFailures}>{t('r41.quality.disable', { count: failedCount })}</EditorialButton>}
      </div>
      {failedCount > 0 && <p className="gn-meta text-[var(--ink-muted)]">{t('r41.quality.disableHelp')}</p>}
      <p role="status" className="gn-meta text-[var(--ink-muted)]">
        {probing ? t('settings.detectingSource') : report?.error ?? (!canProbe ? t('settings.sourcePhysicalExaminationIsAvailable') : '')}
      </p>
      {report && <ReportIssues report={report} canProbe={canProbe} probing={probing} onProbe={onProbe} />}
    </section>
  )
}

function SourceHealthTotals({ counts, report }: Pick<PanelHealth, 'counts' | 'report'>) {
  const { t } = useI18n()
  const skipped = report?.items.filter((item) => item.skipped).length ?? 0
  return <dl className="gn-source-health-summary gn-meta">
    {Object.entries(HEALTH_LABELS).map(([key, label]) => (
      <div key={key} className="gn-source-health-badge" data-level={key}>
        <dt>{label}</dt><dd>{counts[key as SourceHealthLevel]}</dd>
      </div>
    ))}
    {report && report.summary.total > 0 && <>
      <div data-health-metric="stale"><dt>{t('settings.staleOver30Days')}</dt><dd>{report.items.filter((item) => item.stale).length}</dd></div>
      <div data-health-metric="missing-time"><dt>{t('settings.missingPublishTime')}</dt><dd>{report.items.filter((item) => (item.missingTimeCount ?? 0) > 0).length}</dd></div>
      <div data-health-metric="not-modified"><dt>{t('settings.notModified304')}</dt><dd>{report.summary.notModified}</dd></div>
      {report.summary.total > skipped && <div><dt>{t('settings.averageTimeTaken')}</dt><dd>{report.summary.avgLatencyMs} ms</dd></div>}
      {skipped > 0 && <div data-health-metric="skipped"><dt>{t('r30.sourceHealth.skipped')}</dt><dd>{skipped}</dd></div>}
    </>}
  </dl>
}

function ObservedSourceSections({ insights }: { insights: SourceHealthInsights }) {
  const { t } = useI18n()
  const { cooling, slowest, failures } = insights
  return <div className="gn-health-groups gn-meta">
    <section aria-label={t('r30.sourceHealth.cooling')} data-health-group="cooling">
      <h3 className="mb-0.5 font-semibold">{t('r30.sourceHealth.cooling')}</h3>
      {cooling.length ? <ul className="gn-source-health-issues">
        {cooling.map(({ key, label, minutes }) => <li key={key} className="break-words">
          {label}{' · '}{t('settings.minutesLeft', { minutes })}
        </li>)}
      </ul> : <p className="text-[var(--ink-muted)]">{t('r30.sourceHealth.noneCooling')}</p>}
    </section>
    <section aria-label={t('r30.sourceHealth.slowest')} data-health-group="slowest">
      <h3 className="mb-0.5 font-semibold">{t('r30.sourceHealth.slowest')}</h3>
      {slowest.length ? <ol className="gn-source-health-issues list-decimal">
        {slowest.map(({ key, label, latencyMs, averaged }) => <li key={key} className="break-words">
          {label}{' · '}{t(averaged ? 'r30.sourceHealth.average' : 'r30.sourceHealth.recent', { latencyMs })}
        </li>)}
      </ol> : <p className="text-[var(--ink-muted)]">{t('r30.sourceHealth.noneMeasured')}</p>}
    </section>
    <section aria-label={t('r30.sourceHealth.failures')} data-health-group="failures">
      <h3 className="mb-0.5 font-semibold">{t('r30.sourceHealth.failures')}</h3>
      {failures.length ? <dl className="gn-source-health-summary">
        {failures.map(([kind, count]) => <div key={kind} className="gn-source-health-badge" data-level="failing">
          <dt>{kind === 'unknown' ? t('r30.sourceHealth.unknownFailure') : ERROR_LABELS[kind] ?? t('r30.sourceHealth.unknownFailure')}</dt><dd>{count}</dd>
        </div>)}
      </dl> : <p className="text-[var(--ink-muted)]">{t('r30.sourceHealth.noneFailed')}</p>}
    </section>
  </div>
}

function ReportIssues({ report, canProbe, probing, onProbe }: {
  report: SourceHealthProbeResult; canProbe: boolean; probing: boolean; onProbe: (request: ProbeAction) => Promise<void>
}) {
  const { t } = useI18n()
  const issues = report.items.filter((item) => !item.skipped && (!item.ok || item.latencyMs > 2500 || item.stale))
  if (!issues.length) return null
  return <ul className="gn-source-health-issues gn-meta">
    {issues.map((item) => {
      const retest = singleProbeRequestFor(item)
      const label = item.targetType === 'rss' ? sourceHealthFeedLabel(item.url ?? '', item.label) ?? 'RSS' : item.label
      const detail = !item.ok ? ERROR_LABELS[item.errorKind] ?? HEALTH_LABELS.failing :
        item.stale ? t('settings.staleOver30Days') : HEALTH_LABELS.slow
      return <li key={item.targetType + item.id} className="break-words">
        <strong>{label}</strong>{' · '}{detail}
        {item.ok && item.stale && item.newestItemAgeDays !== undefined && ' (' +
          t('settings.staleDaysUnupdated', { days: item.newestItemAgeDays }) + ')'}
        {' · '}{item.latencyMs} ms{' · '}{item.hint}
        {canProbe && retest && <EditorialButton type="button" disabled={probing} onClick={() => void onProbe(retest)}
          variant="plain" className="gn-meta ml-2 rounded border border-[var(--rule)] px-1.5 py-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:cursor-default disabled:opacity-60">
          {t('settings.retestSingleSource')}
        </EditorialButton>}
      </li>
    })}
  </ul>
}
