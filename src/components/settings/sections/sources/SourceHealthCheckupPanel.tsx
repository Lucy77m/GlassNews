import { useEffect, useMemo, useRef, useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { BackendSyncStatus, SourceAdapterStatus } from '@/contracts/backend'
import type { SourceErrorKind, SourceHealthLevel, SourceHealthProbeRequest, SourceHealthProbeResult } from '@/contracts/r9'
import { getPlatformAdapter } from '@/platform'
import { ALL_ADAPTER_CATALOG, type DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'

type Status = SourceAdapterStatus | BackendSyncStatus
type Sources = DesktopSettingsV1['sources']

const HEALTH_LABELS: Record<SourceHealthLevel, string> = {
  healthy: '正常',
  slow: '较慢',
  cooldown: '冷却中',
  failing: '异常',
  idle: '未检测',
}

const ERROR_LABELS: Partial<Record<SourceErrorKind, string>> = {
  timeout: '连接超时',
  http_403: '访问受限 403',
  http_429: '源站限流 429',
  http_4xx: '请求被拒',
  http_5xx: '源站故障',
  network: '网络错误',
  parse_empty: '未读到条目',
  not_modified: '内容未变化',
}

export function sourceUrlKey(value: string): string {
  const url = URL.parse(value)
  if (!url) return value.trim()
  url.hash = ''
  return url.href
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
  const now = useHealthClock(Boolean(status?.cooldownUntil))
  const level = healthLevel(status, now)
  if (level === 'idle') return null
  const minutes = status?.cooldownUntil ? Math.ceil((Date.parse(status.cooldownUntil) - now) / 60_000) : 0
  const detail = level === 'cooldown' ? `剩 ${minutes} 分钟` : ERROR_LABELS[status?.errorKind ?? 'ok']
  const latency = status?.lastLatencyMs
  return (
    <span className="gn-source-health-badge gn-meta" data-level={level} title={status?.lastError}>
      {[HEALTH_LABELS[level], detail, latency !== undefined && `${latency} ms`].filter(Boolean).join(' · ')}
    </span>
  )
}

type ProbeAction = Pick<SourceHealthProbeRequest, 'scope' | 'targetType' | 'adapterId' | 'feedUrl'>

export function useSourceHealth({
  sources, adapterStatuses, syncStatuses, onToast, onRefresh,
}: {
  sources: Sources
  adapterStatuses: SourceAdapterStatus[]
  syncStatuses: BackendSyncStatus[]
  onToast: (message: string) => void
  onRefresh?: () => Promise<unknown>
}) {
  const [report, setReport] = useState<SourceHealthProbeResult>()
  const [probing, setProbing] = useState(false)
  const inFlight = useRef(false)
  const adapter = getPlatformAdapter()
  const canProbe = adapter.runtime === 'electron'
  const global = sources.networkMode === 'global'
  const enabledAdapterIds = ALL_ADAPTER_CATALOG.filter((item) =>
    (global || item.networkTier === 'cn-direct') && (sources.enabledAdapters[item.id] ?? item.defaultEnabled),
  ).map((item) => item.id)
  const cnRssFeeds = sources.cnRssPresets.filter((feed) => feed.enabled)
  const globalRssFeeds = global ? sources.globalRssPresets.filter((feed) => feed.enabled) : []
  const adapterMap = new Map(adapterStatuses.map((status) => [status.adapterId, status]))
  const rssMap = new Map(syncStatuses.map((status) => [sourceUrlKey(status.url), status]))
  const enabledCustomUrls = sources.customRssUrls.filter((url) => !sources.disabledCustomRssUrls.includes(url))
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
      const retrievingSingle = action.scope === 'single'
      const result = await adapter.backend.probeSources({
        ...action, networkMode: sources.networkMode, enabledAdapterIds,
        cnRssFeeds: retrievingSingle ? sources.cnRssPresets : cnRssFeeds,
        globalRssFeeds: retrievingSingle ? sources.globalRssPresets : globalRssFeeds,
        customRssUrls: retrievingSingle ? sources.customRssUrls : enabledCustomUrls,
      })
      setReport(result)
      await onRefresh?.()
      onToast(result.error ?? (result.summary.total
        ? `已检测 ${result.summary.total} 个信源，${result.summary.failing} 个异常`
        : '当前范围没有待检测的信源'))
    } catch {
      onToast('信源体检失败，请稍后重试')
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
        globalRssPresets: global ? mute(previous.sources.globalRssPresets) : previous.sources.globalRssPresets,
        disabledCustomRssUrls: previous.sources.customRssUrls.filter((url) =>
          previous.sources.disabledCustomRssUrls.includes(url) || failedFeeds.has(sourceUrlKey(url))),
      },
    }))
    onToast('已禁用连续失败的信源，可在下方重新启用')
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
  const { counts, report } = health
  const issues = useMemo(() => report?.items.filter((item) => !item.ok || item.latencyMs > 2500) ?? [], [report])
  return (
    <section className="gn-source-health-panel" aria-labelledby="gn-source-health-title" aria-busy={probing}>
      <h2 id="gn-source-health-title" className="gn-caption font-semibold">信源体检中心</h2>
      <dl className="gn-source-health-summary gn-meta">
        {Object.entries(HEALTH_LABELS).map(([key, label]) => (
          <div key={key} className="gn-source-health-badge" data-level={key}>
            <dt>{label}</dt><dd>{counts[key as SourceHealthLevel]}</dd>
          </div>
        ))}
        {report && report.summary.total > 0 && <div><dt>平均耗时</dt><dd>{report.summary.avgLatencyMs} ms</dd></div>}
      </dl>
      <div className="flex flex-wrap gap-2">
        <EditorialButton variant="secondary" size="sm" disabled={!canProbe || probing}
          onClick={() => void onProbe({ scope: 'enabled' })}>一键体检已启用源</EditorialButton>
        <EditorialButton variant="ghost" size="sm" disabled={!canProbe || probing || counts.failing + counts.cooldown === 0}
          onClick={() => void onProbe({ scope: 'failed-only' })}>仅重试异常源</EditorialButton>
        {failedCount > 0 && <EditorialButton variant="ghost" size="sm" disabled={probing}
          onClick={onDisableFailures}>禁用连续失败源（≥3次）</EditorialButton>}
      </div>
      <p role="status" className="gn-meta text-[var(--ink-muted)]">
        {probing ? '正在检测信源…' : report?.error ?? (!canProbe ? '在桌面版中可进行信源体检。' : '')}
      </p>
      {issues.length > 0 && (
        <ul className="gn-source-health-issues gn-meta">
          {issues.map((item) => (
            <li key={item.targetType + item.id}>
              <strong>{item.label}</strong> · {ERROR_LABELS[item.errorKind] ?? HEALTH_LABELS.slow} · {item.latencyMs} ms
              {' · '}{item.hint}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
