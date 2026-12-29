import type { NetworkMode, Platform, TopicCategory } from '../../src/contracts/glassnews'
import { computeSyncCooldownUntil as computeCooldownUntil, effectiveSyncCooldown, isSyncCooling as isSourceInCooldown } from '../../src/core/sync-backoff-pure'
import type { SourceErrorKind, SourceHealthProbeItem, SourceHealthProbeRequest, SourceHealthProbeResult } from '../../src/contracts/r9'
import { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS } from '../../src/contracts/desktop-rss-catalog'
import { isPackSourceDisabled, SOURCE_PACKS } from '../../src/contracts/desktop-source-packs'
import { classifyNetError, SOURCE_HEALTH_HINT } from './net-client'
import { adapterTimePolicy, resolveReportTime } from './time-provenance'
import { hash, normalizeFeedUrl, runWithConcurrency, safeUrl, db } from './source-utils'
import { requestAdapterItems, requestRssFeed } from './source-requests'
import { listRegisteredAdapters } from './sources/desktop-registry'
import { captureDatabaseCancellation, type DbRow } from './database'
import { createSourceSyncFetch } from './source-sync-fetch'
import type { SourceRoutingConfig } from '../../src/contracts/source-routing'
import type { FetchLike } from './net-client'

export { computeCooldownUntil, isSourceInCooldown }

const SLOW_SOURCE_MS = 2_500
const STALE_ITEM_AGE_DAYS = 30
const DAY_MS = 86_400_000

export type SourceFreshness = Pick<SourceHealthProbeItem, 'newestItemAgeDays' | 'stale' | 'missingTimeCount'>

/** R26：基于本次抽样条目的可证明发布时间估算新鲜度与缺时条目；仅榜单型源不参与缺时统计。 */
export function summarizePublishedTimes(
  platform: Platform,
  publishedTimes: Array<string | undefined>,
  nowMs = Date.now(),
): SourceFreshness {
  if (adapterTimePolicy(platform) === 'observation-only') return {}
  const capturedAt = new Date(nowMs).toISOString()
  let newestMs: number | undefined
  let missingTimeCount = 0
  for (const raw of publishedTimes) {
    const resolved = resolveReportTime({ platform, declaredPublishedAt: raw, capturedAt })
    if (resolved.timeBasis === 'source-published' || resolved.timeBasis === 'source-updated') {
      const ms = Date.parse(resolved.publishedAt)
      if (Number.isFinite(ms) && (newestMs === undefined || ms > newestMs)) newestMs = ms
    } else {
      missingTimeCount += 1
    }
  }
  if (newestMs === undefined) return { missingTimeCount }
  const ageDays = Math.max(0, (nowMs - newestMs) / DAY_MS)
  return {
    newestItemAgeDays: Math.round(ageDays * 10) / 10,
    stale: ageDays > STALE_ITEM_AGE_DAYS,
    missingTimeCount,
  }
}

export function computeAvgLatencyMs(previous: number | null, currentMs: number): number {
  return Math.round(previous === null ? currentMs : previous * 0.7 + currentMs * 0.3)
}

export function sourceTelemetry(row?: Record<string, unknown>) {
  return {
    lastLatencyMs: typeof row?.last_latency_ms === 'number' ? row.last_latency_ms : undefined,
    avgLatencyMs: typeof row?.avg_latency_ms === 'number' ? row.avg_latency_ms : undefined,
    lastHttpStatus: typeof row?.last_http_status === 'number' ? row.last_http_status : undefined,
    errorKind: typeof row?.error_kind === 'string' ? row.error_kind as SourceErrorKind : undefined,
    cooldownUntil: cooldownForRow(row) ?? undefined,
    lastSuccessAt: typeof row?.last_success_at === 'string' ? row.last_success_at : undefined,
    consecutiveFailures: Number(row?.consecutive_failures ?? 0),
  }
}

function cooldownForRow(row?: Record<string, unknown>) {
  return effectiveSyncCooldown(row?.cooldown_until, Number(row?.consecutive_failures ?? 0), row?.last_synced_at)
}

type SourceTarget = { table: 'feeds'; key: string } | { table: 'source_adapters_state'; key: string }

export function readSourceHealth(target: SourceTarget): DbRow | undefined {
  const column = target.table === 'feeds' ? 'url' : 'adapter_id'
  const row = db().prepare(`SELECT * FROM ${target.table} WHERE ${column} = ?`).get(target.key)
  return row ? { ...row, cooldown_until: cooldownForRow(row) } : undefined
}

/** A manual request starts a fresh failure streak, not a fresh article/ETag history. */
export function resetSourceBackoff(target: SourceTarget) {
  const column = target.table === 'feeds' ? 'url' : 'adapter_id'
  db().prepare(`UPDATE ${target.table} SET consecutive_failures = 0, cooldown_until = NULL
    WHERE ${column} = ? AND (consecutive_failures <> 0 OR cooldown_until IS NOT NULL)`).run(target.key)
}

export function recordSourceHealth(target: SourceTarget, result: {
  ok: boolean
  latencyMs: number
  httpStatus?: number
  errorKind: SourceErrorKind
  error?: string
}) {
  const state = readSourceHealth(target)
  const column = target.table === 'feeds' ? 'url' : 'adapter_id'
  const now = new Date().toISOString()
  const failures = result.ok ? 0 : Number(state?.consecutive_failures ?? 0) + 1
  const average = computeAvgLatencyMs(typeof state?.avg_latency_ms === 'number' ? state.avg_latency_ms : null, result.latencyMs)
  db().prepare(`UPDATE ${target.table}
    SET last_synced_at = ?, last_success_at = COALESCE(?, last_success_at), last_error = ?,
        consecutive_failures = ?, last_latency_ms = ?, avg_latency_ms = ?, last_http_status = ?,
        error_kind = ?, cooldown_until = ?
    WHERE ${column} = ?`).run(
    now, result.ok ? now : null, result.error ?? null, failures, result.latencyMs,
    average, result.httpStatus ?? null, result.errorKind, computeCooldownUntil(failures), target.key,
  )
}

export function ensureFeedState(url: string, label?: string) {
  const id = `feed_${hash(url)}`
  db().prepare('INSERT OR IGNORE INTO feeds (id, url, title) VALUES (?, ?, ?)').run(id, url, label ?? null)
  return id
}

export function ensureAdapterState(id: string, enabled: boolean, networkTier: NetworkMode) {
  db().prepare('INSERT OR IGNORE INTO source_adapters_state (adapter_id, enabled, network_tier) VALUES (?, ?, ?)')
    .run(id, enabled ? 1 : 0, networkTier)
}

export function emptySourceProbe(error: string): SourceHealthProbeResult {
  return {
    probedAt: new Date().toISOString(), items: [], error,
    summary: { total: 0, healthy: 0, slow: 0, failing: 0, notModified: 0, avgLatencyMs: 0 },
  }
}

export async function probeBackendSources(
  request: SourceHealthProbeRequest = {},
  options: { sourceRouting?: SourceRoutingConfig; shouldCancel?: () => boolean; fetchImpl?: FetchLike } = {},
): Promise<SourceHealthProbeResult> {
  const shouldCancel = captureDatabaseCancellation(options.shouldCancel)
  if (shouldCancel()) return emptySourceProbe('工作台正在恢复或关闭，本次体检已取消。')
  const scope = request.scope ?? 'enabled'
  const networkMode = request.networkMode ?? 'cn-direct'
  const adapterIds = request.enabledAdapterIds ? new Set(request.enabledAdapterIds) : undefined
  const bypass = request.bypassCooldown === true
  const enabledPacks = request.enabledSourcePacks ?? {}
  const disabledPackSources = request.disabledPackSources ?? []
  const packAdapterIds = new Set<Platform>()
  const packFeeds: Array<{ id: string; url: string; label: string; category: Exclude<TopicCategory, 'all'>; networkTier: NetworkMode }> = []
  for (const pack of SOURCE_PACKS) {
    if (enabledPacks[pack.id] !== true) continue
    if (pack.networkMode === 'global' && networkMode !== 'global') continue
    for (const adapter of pack.adapters) {
      if (!isPackSourceDisabled(disabledPackSources, adapter.id)) packAdapterIds.add(adapter.id)
    }
    for (const feed of pack.feeds) {
      if (isPackSourceDisabled(disabledPackSources, feed.id)) continue
      packFeeds.push({
        id: feed.id, url: feed.url, label: feed.label, category: feed.category,
        networkTier: pack.networkMode,
      })
    }
  }
  const jobs: Array<() => Promise<SourceHealthProbeItem | null>> = []
  const include = (target: SourceTarget) => {
    const state = readSourceHealth(target)
    const cooling = isSourceInCooldown(state?.cooldown_until)
    if (cooling && !bypass) return false
    return scope !== 'failed-only' || Number(state?.consecutive_failures ?? 0) > 0 || Boolean(state?.last_error) || cooling
  }

  type ProbeOutcome =
    | { notModified: true }
    | { notModified?: false; itemCount: number; freshness: SourceFreshness }

  async function runProbe(
    target: SourceTarget,
    item: Pick<SourceHealthProbeItem, 'targetType' | 'id' | 'label' | 'url' | 'networkTier' | 'category'>,
    load: (observe: (status: number) => void) => Promise<ProbeOutcome>,
  ): Promise<SourceHealthProbeItem | null> {
    if (shouldCancel()) return null
    if (bypass) resetSourceBackoff(target)
    const started = Date.now()
    let httpStatus: number | undefined
    let result: SourceHealthProbeItem
    try {
      const outcome = await load((status) => { httpStatus = status })
      if (outcome.notModified) {
        result = {
          ...item, ok: true, errorKind: 'not_modified', hint: SOURCE_HEALTH_HINT.not_modified,
          httpStatus: httpStatus ?? 304, notModified: true, itemCount: 0, latencyMs: Date.now() - started,
        }
      } else {
        if (!outcome.itemCount) throw new Error('未解析到条目')
        result = {
          ...item, ok: true, errorKind: 'ok', hint: SOURCE_HEALTH_HINT.ok, httpStatus,
          itemCount: outcome.itemCount, latencyMs: Date.now() - started, ...outcome.freshness,
        }
      }
    } catch (error) {
      result = {
        ...item, ok: false, ...classifyNetError(error, httpStatus),
        error: error instanceof Error ? error.message : '体检失败', itemCount: 0, latencyMs: Date.now() - started,
      }
    }
    if (shouldCancel()) return null
    recordSourceHealth(target, result)
    return result
  }

  for (const adapter of listRegisteredAdapters(scope === 'single' ? undefined : networkMode)) {
    const enabled = adapterIds ? adapterIds.has(adapter.id) : adapter.defaultEnabled
    if (scope === 'single'
      ? request.targetType !== 'adapter' || request.adapterId !== adapter.id
      : !enabled && !packAdapterIds.has(adapter.id)) continue
    const target = { table: 'source_adapters_state', key: adapter.id } as const
    if (!include(target)) continue
    jobs.push(async () => {
      if (shouldCancel()) return null
      ensureAdapterState(adapter.id, adapter.defaultEnabled, adapter.networkTier)
      const fetchImpl = options.fetchImpl ?? createSourceSyncFetch(
        { id: adapter.id, networkTier: adapter.networkTier }, options.sourceRouting,
        { keys: [adapter.id], isAborted: shouldCancel },
      )
      return runProbe(target, {
        id: adapter.id, targetType: 'adapter', label: adapter.label,
        networkTier: adapter.networkTier, category: adapter.defaultCategory,
      }, async (observe) => {
        const rawItems = await requestAdapterItems(adapter, { fetchImpl, retries: 0 },
          (response) => observe(response.status))
        return {
          itemCount: rawItems.length,
          freshness: summarizePublishedTimes(adapter.id, rawItems.map((raw) => raw.publishedAt), Date.now()),
        }
      })
    })
  }

  const cn = request.cnRssFeeds ?? DEFAULT_CN_RSS_PRESETS.filter((feed) => feed.enabled)
  const global = request.globalRssFeeds ?? DEFAULT_GLOBAL_RSS_PRESETS.filter((feed) => feed.enabled)
  const feeds = [
    ...cn.map((feed) => ({ ...feed, networkTier: 'cn-direct' as const })),
    ...(networkMode === 'global' || scope === 'single' ? global.map((feed) => ({ ...feed, networkTier: 'global' as const })) : []),
    ...packFeeds.map((feed) => ({ ...feed })),
    ...(request.customRssUrls ?? []).map((url) => ({ url, label: url, networkTier: 'cn-direct' as const })),
  ]
  const canonical = (raw?: string) => {
    if (!raw) return undefined
    try { return normalizeFeedUrl(safeUrl(raw).toString()) } catch { return undefined }
  }
  const singleUrl = scope === 'single' && request.targetType === 'rss' ? canonical(request.feedUrl) : undefined
  if (singleUrl && request.feedUrl && !feeds.some((feed) => canonical(feed.url) === singleUrl)) {
    feeds.push({ url: request.feedUrl, label: request.feedUrl, networkTier: 'cn-direct' })
  }
  const seen = new Set<string>()
  for (const feed of feeds) {
    const url = canonical(feed.url)
    if (!url || (scope === 'single' && singleUrl !== url)) continue
    if (seen.has(url)) continue
    seen.add(url)
    const target = { table: 'feeds', key: url } as const
    if (!include(target)) continue
    jobs.push(async () => {
      if (shouldCancel()) return null
      const id = ensureFeedState(url, feed.label)
      const fetchImpl = options.fetchImpl ?? createSourceSyncFetch(
        { url, networkTier: feed.networkTier }, options.sourceRouting,
        { keys: [url, feed.url], isAborted: shouldCancel },
      )
      const state = readSourceHealth(target)
      const etag = typeof state?.etag === 'string' ? state.etag : undefined
      const lastModified = typeof state?.last_modified === 'string' ? state.last_modified : undefined
      return runProbe(target, {
        id: 'id' in feed ? feed.id ?? id : id, targetType: 'rss', label: feed.label ?? url, url,
        networkTier: feed.networkTier, category: 'category' in feed ? feed.category : undefined,
      }, async (observe) => {
        const { response, entries } = await requestRssFeed(url, { fetchImpl, etag, lastModified }, 30)
        observe(response.status)
        if (response.notModified) return { notModified: true }
        return {
          itemCount: entries.length,
          freshness: summarizePublishedTimes('rss', entries.map((entry) => entry.publishedAt), Date.now()),
        }
      })
    })
  }

  const rows = await runWithConcurrency(jobs, 6, (job) => job())
  if (shouldCancel()) return emptySourceProbe('工作台正在恢复或关闭，本次体检已取消。')
  const items = rows.filter((item): item is SourceHealthProbeItem => item !== null)
  const notModified = items.filter((item) => item.notModified || item.errorKind === 'not_modified').length
  const slow = items.filter((item) => item.ok && !item.notModified && item.latencyMs > SLOW_SOURCE_MS).length
  const failing = items.filter((item) => !item.ok).length
  return {
    probedAt: new Date().toISOString(),
    items,
    summary: {
      total: items.length, healthy: items.length - slow - failing - notModified, slow, failing, notModified,
      avgLatencyMs: items.length ? Math.round(items.reduce((sum, item) => sum + item.latencyMs, 0) / items.length) : 0,
    },
  }
}
