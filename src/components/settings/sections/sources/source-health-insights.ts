import type { BackendSyncStatus, SourceAdapterStatus } from '@/contracts/backend'
import type { SourceQualityMetric } from '@/contracts/provenance'
import type { SourceErrorKind, SourceHealthLevel, SourceHealthProbeResult } from '@/contracts/r9'
import { ALL_ADAPTER_CATALOG } from '@/contracts/desktop-adapter-catalog'
import { SOURCE_PACKS, isPackSourceDisabled } from '@/contracts/desktop-source-packs'
import { sourceUrlKey } from '@/lib/source-url-key'
import type { DesktopSettingsV1 } from '@/settings/schema'
import type { ProbeSourceLists } from './source-health-probe'

type Status = BackendSyncStatus | SourceAdapterStatus
type Sources = DesktopSettingsV1['sources']
type FailureKind = Exclude<SourceErrorKind, 'ok' | 'not_modified'> | 'unknown'
type Observed = { key: string; label: string; kind: 'rss' | 'adapter'; status?: Status }

export function sourceCooldownAt(status?: Status): number {
  const at = Date.parse(status?.cooldownUntil ?? '')
  return Number.isFinite(at) ? at : 0
}

export function hasObservedFailure(status?: Status): boolean {
  return Boolean(status?.lastError) || (status?.consecutiveFailures ?? 0) > 0
}

export function sourceHealthLevel(status: Status | undefined, now: number): SourceHealthLevel {
  if (sourceCooldownAt(status) > now) return 'cooldown'
  if (hasObservedFailure(status)) return 'failing'
  if (status?.lastLatencyMs === undefined) return 'idle'
  return status.lastLatencyMs > 2500 ? 'slow' : 'healthy'
}

function observedLatency(status?: Status): { latencyMs: number; averaged: boolean } | undefined {
  if (typeof status?.avgLatencyMs === 'number' && Number.isFinite(status.avgLatencyMs) && status.avgLatencyMs > 0) {
    return { latencyMs: status.avgLatencyMs, averaged: true }
  }
  if (typeof status?.lastLatencyMs === 'number' && Number.isFinite(status.lastLatencyMs) && status.lastLatencyMs > 0) {
    return { latencyMs: status.lastLatencyMs, averaged: false }
  }
  return undefined
}

function observedFailureKind(status?: Status): FailureKind {
  const kind = status?.errorKind
  return kind && kind !== 'ok' && kind !== 'not_modified' ? kind : 'unknown'
}

const knownAdapterLabels = new Map(ALL_ADAPTER_CATALOG.map((entry) => [entry.id, entry.label]))

export function sourceHealthFeedLabel(url: string, label?: string): string | undefined {
  const safeLabel = label?.trim()
  if (safeLabel && !/^https?:\/\//i.test(safeLabel)) return safeLabel
  return URL.parse(url)?.hostname || undefined
}

export function observedSourceRows(
  lists: ProbeSourceLists, adapterStatuses: readonly SourceAdapterStatus[], syncStatuses: readonly BackendSyncStatus[],
): Observed[] {
  const byAdapter = new Map(adapterStatuses.map((status) => [status.adapterId, status]))
  const byFeed = new Map(syncStatuses.map((status) => [sourceUrlKey(status.url), status]))
  const adapters = [...new Set(lists.enabledAdapterIds ?? [])].map((id): Observed => {
    const status = byAdapter.get(id)
    return { key: 'adapter:' + id, label: status?.label || knownAdapterLabels.get(id) || id, status, kind: 'adapter' }
  })
  const addFeeds = new Map<string, Observed>()
  const sources = [
    ...(lists.cnRssFeeds ?? []), ...(lists.globalRssFeeds ?? []),
    ...(lists.customRssUrls ?? []).map((url) => ({ url, label: undefined })),
  ]
  for (const feed of sources) {
    const key = sourceUrlKey(feed.url)
    if (!addFeeds.has(key)) addFeeds.set(key, {
      key, label: sourceHealthFeedLabel(feed.url, feed.label) ?? 'RSS', kind: 'rss', status: byFeed.get(key),
    })
  }
  return [...adapters, ...addFeeds.values()]
}

export function summarizeObservedSources(rows: readonly Observed[], now: number) {
  const counts: Record<SourceHealthLevel, number> = { healthy: 0, slow: 0, cooldown: 0, failing: 0, idle: 0 }
  const failures = new Map<FailureKind, number>()
  const cooling: Array<{ key: string; label: string; minutes: number }> = []
  const measured: Array<{ key: string; label: string; latencyMs: number; averaged: boolean }> = []
  const repeatedlyFailingRss = new Set<string>()
  let retryCount = 0
  for (const row of rows) {
    const { key, label, status } = row
    const level = sourceHealthLevel(status, now)
    const failing = hasObservedFailure(status)
    counts[level] += 1
    if (failing || level === 'cooldown') retryCount += 1
    if (failing) {
      const kind = observedFailureKind(status)
      failures.set(kind, (failures.get(kind) ?? 0) + 1)
    }
    if (level === 'cooldown') {
      cooling.push({ key, label, minutes: Math.ceil((sourceCooldownAt(status) - now) / 60_000) })
    }
    const measurement = observedLatency(status)
    if (measurement) measured.push({ key, label, ...measurement })
    if (row.kind === 'rss' && (status?.consecutiveFailures ?? 0) >= 3) repeatedlyFailingRss.add(key)
  }
  return {
    counts, retryCount, repeatedlyFailingRss, cooling,
    slowest: measured.sort((a, b) => b.latencyMs - a.latencyMs || a.key.localeCompare(b.key)).slice(0, 3),
    failures: [...failures.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
  }
}

/** 停更的 RSS：近期入库记录按来源名对得上，或本次体检直接测出停更。 */
export function staleRssKeys(
  rows: readonly Observed[],
  metrics: readonly Pick<SourceQualityMetric, 'platform' | 'sourceLabel' | 'stale'>[],
  probed: SourceHealthProbeResult['items'] = [],
): Set<string> {
  const labels = new Set(metrics.filter((row) => row.stale && row.platform === 'rss').map((row) => row.sourceLabel))
  const urls = new Set(probed.filter((item) => item.stale && item.targetType === 'rss' && item.url)
    .map((item) => sourceUrlKey(item.url!)))
  return new Set(rows.filter((row) => row.kind === 'rss' && (labels.has(row.label) || urls.has(row.key))).map((row) => row.key))
}

/** 按已打开过的正文数加权；没有样本时如实给空值，不写 0%。 */
export function averageQualityRates(
  metrics: readonly Pick<SourceQualityMetric, 'readabilityRate' | 'readabilitySamples' | 'wallRate'>[],
): { readability: number | null; wall: number | null } {
  const average = (key: 'readabilityRate' | 'wallRate') => {
    let total = 0
    let samples = 0
    for (const row of metrics) {
      const rate = row[key]
      const weight = row.readabilitySamples ?? 0
      if (rate === undefined || weight <= 0) continue
      total += rate * weight
      samples += weight
    }
    return samples ? total / samples : null
  }
  return { readability: average('readabilityRate'), wall: average('wallRate') }
}

export type SourceHealthInsights = ReturnType<typeof summarizeObservedSources>

export function disableObservedRss(
  sources: Sources, failingKeys: ReadonlySet<string>,
): { sources: Sources; changed: number } {
  const changed = new Set<string>()
  const picked = (url: string) => {
    const key = sourceUrlKey(url)
    if (!failingKeys.has(key)) return false
    changed.add(key)
    return true
  }
  const updatePresets = (list: Sources['cnRssPresets']) => list.map((feed) =>
    feed.enabled && picked(feed.url) ? { ...feed, enabled: false } : feed)
  const cnRssPresets = updatePresets(sources.cnRssPresets)
  const globalRssPresets = sources.networkMode === 'global' ? updatePresets(sources.globalRssPresets) : sources.globalRssPresets
  const custom = new Set(sources.disabledCustomRssUrls)
  for (const url of sources.customRssUrls) {
    if (!custom.has(url) && picked(url)) custom.add(url)
  }
  const packs = new Set(sources.disabledPackSources)
  for (const pack of SOURCE_PACKS) {
    if (sources.enabledSourcePacks?.[pack.id] !== true) continue
    if (pack.networkMode === 'global' && sources.networkMode !== 'global') continue
    for (const feed of pack.feeds) {
      if (!isPackSourceDisabled(sources.disabledPackSources, feed.id) && picked(feed.url)) packs.add(feed.id)
    }
  }
  if (!changed.size) return { sources, changed: 0 }
  return {
    sources: { ...sources, cnRssPresets, globalRssPresets, disabledCustomRssUrls: [...custom], disabledPackSources: [...packs] },
    changed: changed.size,
  }
}
