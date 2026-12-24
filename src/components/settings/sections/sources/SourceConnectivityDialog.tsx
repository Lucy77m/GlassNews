import type { ToastFn } from '@/lib/toast-store'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { useMemo, useRef, useState } from 'react'
import { Activity, Wifi, X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { SourceConnectivityItem, SourceConnectivityResult, SourceProxyMode } from '@/contracts/source-routing'
import { isSourceProxyMode } from '@/contracts/source-routing'
import { getPlatformAdapter } from '@/platform'
import { updateSettings } from '@/settings/store'
import { CN_ADAPTER_CATALOG, GLOBAL_ADAPTER_CATALOG, type DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'
import { tr } from '@/i18n/runtime'

interface ConnectivityRow {
  key: string
  kind: 'adapter' | 'rss'
  id: string
  label: string
  url?: string
  enabled: boolean
  routeKey: string
}

const ROUTE_KEYS: Array<{ value: SourceProxyMode; key: 'connectivity.route.auto' | 'connectivity.route.direct' | 'connectivity.route.proxy' }> = [
  { value: 'auto', key: 'connectivity.route.auto' },
  { value: 'direct', key: 'connectivity.route.direct' },
  { value: 'proxy', key: 'connectivity.route.proxy' },
]

const ROUTE_LABELS: Record<string, string> = { get direct() { return tr('settings.directConnection') }, get proxy() { return tr('settings.acting') } }

function buildRows(s: SettingsV1['sources']): ConnectivityRow[] {
  const rows: ConnectivityRow[] = []
  for (const item of [...CN_ADAPTER_CATALOG, ...GLOBAL_ADAPTER_CATALOG]) {
    rows.push({
      key: `adapter:${item.id}`,
      kind: 'adapter',
      id: item.id,
      label: item.label,
      enabled: s.enabledAdapters[item.id] ?? item.defaultEnabled,
      routeKey: item.id,
    })
  }
  for (const preset of [...s.cnRssPresets, ...s.globalRssPresets]) {
    rows.push({
      key: `rss:${preset.url}`,
      kind: 'rss',
      id: preset.url,
      label: preset.label,
      url: preset.url,
      enabled: preset.enabled,
      routeKey: preset.url,
    })
  }
  const disabledCustom = new Set(s.disabledCustomRssUrls)
  for (const url of s.customRssUrls) {
    if (rows.some((row) => row.key === `rss:${url}`)) continue
    rows.push({
      key: `rss:${url}`,
      kind: 'rss',
      id: url,
      label: url,
      url,
      enabled: !disabledCustom.has(url),
      routeKey: url,
    })
  }
  return rows
}

export function SourceConnectivityDialog({
  settings,
  onClose,
  onToast,
}: {
  settings: SettingsV1
  onClose: () => void
  onToast: ToastFn
}) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  useDialogFocus(dialogRef, onClose)
  const s = settings.sources
  const adapter = getPlatformAdapter()
  const rows = useMemo(() => buildRows(s), [s])
  const [results, setResults] = useState<Record<string, SourceConnectivityItem>>({})
  const [testing, setTesting] = useState<Set<string>>(new Set())
  const [busyAll, setBusyAll] = useState(false)
  const [summary, setSummary] = useState<SourceConnectivityResult['summary'] | null>(null)
  const modes = s.sourceProxyModes ?? {}

  const mergeResults = (incoming: SourceConnectivityResult) => {
    setResults((prev) => {
      const next = { ...prev }
      for (const item of incoming.items) {
        const key = item.kind === 'adapter' ? `adapter:${item.id}` : `rss:${item.key}`
        next[key] = item
        next[`rss:${item.url ?? ''}`] = item
      }
      return next
    })
  }

  async function testAll() {
    if (busyAll) return
    setBusyAll(true)
    try {
      const result = await adapter.backend.testConnectivity({
        target: 'all', customProxyUrl: s.customProxyUrl, sourceProxyModes: modes,
      })
      mergeResults(result)
      setSummary(result.summary)
      const failed = result.summary.failed + result.summary.empty
      onToast(failed
        ? t('settings.sourcesDetectedNormalNeedTo', { total: result.summary.total, ok: result.summary.ok, failed, v3: result.summary.switched ? t('settings.automaticSwitchingChannels', { switched: result.summary.switched }) : '' })
        : t('settings.sourcesHaveBeenDetectedAnd', { total: result.summary.total }), failed ? 'warning' : 'success')
    } catch {
      onToast(t('settings.connectivityCheckFailedPleaseTry'), 'error')
    } finally {
      setBusyAll(false)
    }
  }

  async function testOne(row: ConnectivityRow) {
    if (testing.has(row.key)) return
    setTesting((prev) => new Set(prev).add(row.key))
    try {
      const result = await adapter.backend.testConnectivity({
        target: row.kind === 'adapter'
          ? { kind: 'adapter', id: row.id }
          : { kind: 'rss', id: row.id, url: row.url },
        customProxyUrl: s.customProxyUrl,
        sourceProxyModes: modes,
      })
      const item = result.items[0]
      if (item) {
        setResults((prev) => ({ ...prev, [row.key]: item }))
        onToast(item.status === 'ok'
          ? t('settings.normalMsItems', { label: row.label, elapsedMs: item.elapsedMs, itemCount: item.itemCount })
          : `${row.label} ${item.status === 'empty' ? t('settings.noEntriesRead') : t('settings.connectionFailed')}${item.error ? `：${item.error}` : ''}`, item.status === 'ok' ? 'success' : item.status === 'empty' ? 'warning' : 'error')
      }
    } catch {
      onToast(t('settings.singleTestFailed', { label: row.label }), 'error')
    } finally {
      setTesting((prev) => {
        const next = new Set(prev)
        next.delete(row.key)
        return next
      })
    }
  }

  function setRoute(key: string, mode: SourceProxyMode) {
    if (!isSourceProxyMode(mode)) return
    updateSettings((prev) => {
      const nextModes = { ...(prev.sources.sourceProxyModes ?? {}) }
      if (mode === 'auto') delete nextModes[key]
      else nextModes[key] = mode
      return { ...prev, sources: { ...prev.sources, sourceProxyModes: nextModes } }
    })
  }

  const routeValue = (row: ConnectivityRow): SourceProxyMode => {
    const value = modes[row.routeKey]
    return isSourceProxyMode(value) ? value : 'auto'
  }

  return (
    <dialog ref={dialogRef} open
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-[var(--scrim)] px-4 py-6 backdrop-blur-[3px]"
      aria-modal="true"
      aria-labelledby="source-connectivity-heading"
    >
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={onClose} className="absolute inset-0 cursor-default" />
      <div className="relative flex max-h-[86vh] w-full max-w-3xl flex-col rounded-[var(--r-lg)] border border-[var(--rule)] bg-[var(--sheet)] shadow-[var(--shadow-card)]">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--rule)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Activity size={16} className="text-[var(--accent)]" aria-hidden />
            <h2 id="source-connectivity-heading" className="gn-section-title font-semibold">
              {t('connectivity.title')}
            </h2>
          </div>
          <button type="button" className="gn-icon-btn size-8" aria-label={t('settings.turnOffConnectivityCheck')} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] px-5 py-2.5">
          <p className="gn-caption text-[var(--ink-muted)]">
            {t('connectivity.desc')}
          </p>
          <EditorialButton
            variant="primary"
            size="sm"
            icon={<Wifi size={13} />}
            onClick={() => void testAll()}
            disabled={busyAll || adapter.runtime !== 'electron'}
          >
            {busyAll ? t('connectivity.testingAll') : t('connectivity.testAll')}
          </EditorialButton>
        </div>

        {summary && (
          <div className="gn-caption flex flex-wrap gap-x-4 gap-y-1 border-b border-[var(--rule)] bg-[var(--surface-tint)] px-5 py-2 text-[var(--ink-muted)]">
            <span>{t('modals.common')}{' '}{summary.total}{' '}{t('settings.indivual')}</span>
            <span className="text-[var(--pine)]">{t('settings.normal')}{' '}{summary.ok}</span>
            <span>{t('settings.emptyContent')}{' '}{summary.empty}</span>
            <span className="text-[var(--vermilion)]">{t('common.fail')}{' '}{summary.failed}</span>
            <span>{t('settings.automaticSwitching')}{' '}{summary.switched}</span>
            <span>{t('settings.domainNameBlocking')}{' '}{summary.blockedDomains}</span>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          <ul className="gn-ui divide-y divide-[var(--rule)] text-[13px]">
            {rows.map((row) => {
              const result = results[row.key]
              const isTesting = testing.has(row.key)
              const route = routeValue(row)
              return (
                <li key={row.key} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2">
                  <div className="min-w-0 flex-1 basis-[220px]">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-medium text-[var(--ink)]">{row.label}</span>
                      {!row.enabled && <span className="gn-meta rounded border border-[var(--rule)] px-1 text-[var(--ink-muted)]">{t('settings.deactivated')}</span>}
                    </div>
                    <div className="gn-meta truncate text-[var(--ink-muted)]">
                      {row.kind === 'adapter' ? t('settings.publicHotListAdapter') : row.url ?? row.label}
                    </div>
                  </div>
                  <select
                    aria-label={t('settings.routingPolicy', { label: row.label })}
                    className="gn-select h-8 rounded border border-[var(--rule)] bg-[var(--sheet)] px-1.5 text-[12px]"
                    value={route}
                    onChange={(event) => setRoute(row.routeKey, event.target.value as SourceProxyMode)}
                  >
                    {ROUTE_KEYS.map((option) => (
                      <option key={option.value} value={option.value}>{t(option.key)}</option>
                    ))}
                  </select>
                  <EditorialButton
                    variant="secondary"
                    size="sm"
                    onClick={() => void testOne(row)}
                    disabled={isTesting || busyAll || adapter.runtime !== 'electron'}
                  >
                    {isTesting ? t('settings.underDetection') : t('settings.test')}
                  </EditorialButton>
                  <div className="w-full basis-full sm:w-auto sm:basis-[210px]">
                    {result ? (
                      <div className="gn-meta flex flex-wrap items-center gap-x-2 gap-y-0.5" data-status={result.status}>
                        <span className={
                          result.status === 'ok'
                            ? 'font-semibold text-[var(--pine)]'
                            : result.status === 'empty'
                              ? 'font-semibold text-[var(--accent)]'
                              : 'font-semibold text-[var(--vermilion)]'
                        }>
                          {result.status === 'ok' ? t('settings.normal') : result.status === 'empty' ? t('settings.emptyContent') : t('common.fail')}
                        </span>
                        <span>{result.elapsedMs} ms</span>
                        <span>{result.itemCount}{' '}{t('common.strip')}</span>
                        {result.routeUsed && <span>{ROUTE_LABELS[result.routeUsed]}</span>}
                        {result.switchedFrom && (
                          <span className="rounded bg-[var(--accent-soft)] px-1 text-[var(--accent)]">{t('settings.automaticallySwitch')}{ROUTE_LABELS[result.switchedFrom]}→{ROUTE_LABELS[result.routeUsed ?? 'direct']}）
                          </span>
                        )}
                        {result.blockedDomainCount > 0 && (
                          <span className="text-[var(--vermilion)]">{t('settings.blockDomainName')}{' '}{result.blockedDomainCount}</span>
                        )}
                        {result.error && <span className="text-[var(--ink-muted)]">{result.error}</span>}
                      </div>
                    ) : (
                      <span className="gn-meta text-[var(--ink-muted)]">{route === 'auto' ? t('settings.automaticPathSelection') : route === 'direct' ? t('settings.prioritizeDirectConnectionAndSwitch') : t('settings.priorityProxyDirectConnectionIf')}</span>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>

        <div className="flex justify-end border-t border-[var(--rule)] px-5 py-3">
          <EditorialButton variant="secondary" size="sm" onClick={onClose}>{t('common.close')}</EditorialButton>
        </div>
      </div>
    </dialog>
  )
}
