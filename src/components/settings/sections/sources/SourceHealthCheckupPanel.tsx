import { useEffect, useMemo, useRef, useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { BackendSyncStatus, SourceAdapterStatus } from '@/contracts/backend'
import type { SourceErrorKind, SourceHealthLevel, SourceHealthProbeResult } from '@/contracts/r9'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { buildSyncAllOptionsFromSettings } from '@/contracts/sync-options'
import { updateSettings } from '@/settings/store'
import { sourceUrlKey } from '@/lib/source-url-key'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'
import { buildProbeRequest, singleProbeRequestFor, type ProbeAction } from './source-health-probe'

type Status = SourceAdapterStatus | BackendSyncStatus
type Sources = DesktopSettingsV1['sources']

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

function healthLevel(status: Status | undefined, now: number): SourceHealthLevel {
  if (status?.cooldownUntil && Date.parse(status.cooldownUntil) > now) return 'cooldown'
  if (status?.lastError) return 'failing'
  if (status?.lastLatencyMs === undefined) return 'idle'
  return status.lastLatencyMs > 2500 ? 'slow' : 'healthy'
}

function useHealthClock(active: boolean) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [active])
  return now
}

export function SourceHealthDetails({ status }: { status?: Status }) {
  const { t } = useI18n()
  const now = useHealthClock(Boolean(status?.cooldownUntil))
  const level = healthLevel(status, now)
  if (level === 'idle') return null
  const minutes = status?.cooldownUntil ? Math.ceil((Date.parse(status.cooldownUntil) - now) / 60_000) : 0
  const detail = status?.errorKind === 'http_429' && 'itemCount' in status && status.itemCount ? t('r24.limit') : level === 'cooldown' ? t('settings.minutesLeft', { minutes }) : ERROR_LABELS[status?.errorKind ?? 'ok']
  const latency = status?.lastLatencyMs
  return (
    <span className="gn-source-health-badge gn-meta" data-level={level} title={status?.lastError}>
      {[HEALTH_LABELS[level], detail, latency !== undefined && `${latency} ms`].filter(Boolean).join(' · ')}
    </span>
  )
}

export function useSourceHealth({
  sources, adapterStatuses, syncStatuses, onToast, onRefresh,
}: {
  sources: Sources
  adapterStatuses: SourceAdapterStatus[]
  syncStatuses: BackendSyncStatus[]
  onToast: (message: string) => void
  onRefresh?: () => Promise<unknown>
}) {
  const { t } = useI18n()
  const [report, setReport] = useState<SourceHealthProbeResult>()
  const [probing, setProbing] = useState(false)
  const inFlight = useRef(false)
  const adapter = getPlatformAdapter()
  const canProbe = adapter.runtime === 'electron'
  const { enabledAdapterIds = [], cnRssFeeds = [], globalRssFeeds = [], customRssUrls: enabledCustomUrls = [] } =
    buildSyncAllOptionsFromSettings({ sources })
  const adapterMap = new Map(adapterStatuses.map((status) => [status.adapterId, status]))
  const rssMap = new Map(syncStatuses.map((status) => [sourceUrlKey(status.url), status]))
  const feedKeys = new Set([...cnRssFeeds.map((feed) => feed.url), ...globalRssFeeds.map((feed) => feed.url),
    ...enabledCustomUrls].map(sourceUrlKey))
  const enabledStatuses = [
    ...enabledAdapterIds.map((id) => adapterMap.get(id)),
    ...Array.from(feedKeys, (url) => rssMap.get(url)),
  ]
  const now = useHealthClock(enabledStatuses.some((status) => status?.cooldownUntil))
  const counts: Record<SourceHealthLevel, number> = { healthy: 0, slow: 0, cooldown: 0, failing: 0, idle: 0 }
  for (const status of enabledStatuses) counts[healthLevel(status, now)] += 1
  const failedAdapters = enabledAdapterIds.filter((id) => (adapterMap.get(id)?.consecutiveFailures ?? 0) >= 3)
  const failedFeeds = new Set(Array.from(feedKeys).filter((url) => (rssMap.get(url)?.consecutiveFailures ?? 0) >= 3))

  async function runProbe(action: ProbeAction) {
    if (!canProbe || inFlight.current) return
    inFlight.current = true
    setProbing(true)
    try {
      const result = await adapter.backend.probeSources(buildProbeRequest(action, sources, {
        enabledAdapterIds, cnRssFeeds, globalRssFeeds, customRssUrls: enabledCustomUrls,
      }))
      setReport(result)
      await onRefresh?.()
      onToast(result.error ?? (result.summary.total
        ? t('settings.sourcesDetectedAnomalies', { total: result.summary.total, failing: result.summary.failing })
        : t('settings.thereIsNoSourceTo')))
    } catch {
      onToast(t('settings.theSourcePhysicalExaminationFailed'))
    } finally {
      setProbing(false)
      inFlight.current = false
    }
  }

  function disableFailures() {
    const disabled = Object.fromEntries(failedAdapters.map((id) => [id, false]))
    const mute = (feeds: Sources['cnRssPresets']) => feeds.map((feed) =>
      failedFeeds.has(sourceUrlKey(feed.url)) ? { ...feed, enabled: false } : feed)
    updateSettings((previous) => ({
      ...previous,
      sources: {
        ...previous.sources,
        enabledAdapters: { ...previous.sources.enabledAdapters, ...disabled },
        cnRssPresets: mute(previous.sources.cnRssPresets),
        globalRssPresets: sources.networkMode === 'global' ? mute(previous.sources.globalRssPresets) : previous.sources.globalRssPresets,
        disabledCustomRssUrls: previous.sources.customRssUrls.filter((url) =>
          new Set(previous.sources.disabledCustomRssUrls).has(url) || failedFeeds.has(sourceUrlKey(url))),
      },
    }))
    onToast(t('settings.sourcesThatHaveFailedContinuously'))
  }

  const failedCount = failedAdapters.length + failedFeeds.size
  return { health: { counts, report }, probing, runProbe, disableFailures, failedCount, canProbe }
}

export function SourceHealthCheckupPanel({
  health, probing, canProbe, failedCount, onDisableFailures, onProbe,
}: {
  health: ReturnType<typeof useSourceHealth>['health']
  probing: boolean
  canProbe: boolean
  failedCount: number
  onDisableFailures: () => void
  onProbe: (request: ProbeAction) => Promise<void>
}) {
  const { t } = useI18n()
  const { counts, report } = health
  const issues = useMemo(
    () => report?.items.filter((item) => !item.ok || item.latencyMs > 2500 || item.stale) ?? [],
    [report],
  )
  const freshness = useMemo(() => {
    const items = report?.items ?? []
    return {
      stale: items.filter((item) => item.stale).length,
      missingTime: items.filter((item) => (item.missingTimeCount ?? 0) > 0).length,
      notModified: report?.summary.notModified ?? 0,
    }
  }, [report])
  return (
    <section className="gn-source-health-panel" aria-labelledby="gn-source-health-title" aria-busy={probing}>
      <h2 id="gn-source-health-title" className="gn-caption font-semibold">{t('settings.xinyuanPhysicalExaminationCenter')}</h2>
      <dl className="gn-source-health-summary gn-meta">
        {Object.entries(HEALTH_LABELS).map(([key, label]) => (
          <div key={key} className="gn-source-health-badge" data-level={key}>
            <dt>{label}</dt><dd>{counts[key as SourceHealthLevel]}</dd>
          </div>
        ))}
        {report && report.summary.total > 0 && (
          <>
            <div data-health-metric="stale"><dt>{t('settings.staleOver30Days')}</dt><dd>{freshness.stale}</dd></div>
            <div data-health-metric="missing-time"><dt>{t('settings.missingPublishTime')}</dt><dd>{freshness.missingTime}</dd></div>
            <div data-health-metric="not-modified"><dt>{t('settings.notModified304')}</dt><dd>{freshness.notModified}</dd></div>
            <div><dt>{t('settings.averageTimeTaken')}</dt><dd>{report.summary.avgLatencyMs} ms</dd></div>
          </>
        )}
      </dl>
      <div className="flex flex-wrap gap-2">
        <EditorialButton variant="secondary" size="sm" disabled={!canProbe || probing}
          onClick={() => void onProbe({ scope: 'enabled' })}>{t('settings.oneClickPhysicalExaminationHas')}</EditorialButton>
        <EditorialButton variant="ghost" size="sm" disabled={!canProbe || probing || counts.failing + counts.cooldown === 0}
          onClick={() => void onProbe({ scope: 'failed-only' })}>{t('settings.retryExceptionSourceOnly')}</EditorialButton>
        {failedCount > 0 && <EditorialButton variant="ghost" size="sm" disabled={probing}
          onClick={onDisableFailures}>{t('settings.disableContinuousFailureSources3')}</EditorialButton>}
      </div>
      <p role="status" className="gn-meta text-[var(--ink-muted)]">
        {probing ? t('settings.detectingSource') : report?.error ?? (!canProbe ? t('settings.sourcePhysicalExaminationIsAvailable') : '')}
      </p>
      {issues.length > 0 && (
        <ul className="gn-source-health-issues gn-meta">
          {issues.map((item) => {
            const retest = singleProbeRequestFor(item)
            const detail = !item.ok
              ? (ERROR_LABELS[item.errorKind] ?? HEALTH_LABELS.failing)
              : item.stale ? t('settings.staleOver30Days') : HEALTH_LABELS.slow
            return (
              <li key={item.targetType + item.id}>
                <strong>{item.label}</strong> · {detail}
                {item.ok && item.stale && item.newestItemAgeDays !== undefined && ` (${t('settings.staleDaysUnupdated', { days: item.newestItemAgeDays })})`}
                {' · '}{item.latencyMs} ms
                {' · '}{item.hint}
                {canProbe && retest && (
                  <button
                    type="button"
                    disabled={probing}
                    onClick={() => void onProbe(retest)}
                    className="gn-meta ml-2 cursor-pointer rounded border border-[var(--rule)] px-1.5 py-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:cursor-default disabled:opacity-60"
                  >
                    {t('settings.retestSingleSource')}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
