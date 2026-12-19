import type { NetworkMode, Platform, TopicCategory } from '../../src/contracts/glassnews'
import type { SourceErrorKind, SourceHealthProbeItem, SourceHealthProbeRequest, SourceHealthProbeResult } from '../../src/contracts/r9'
import { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS } from '../../src/contracts/rss-catalog'
import { isPackSourceDisabled, SOURCE_PACKS } from '../../src/contracts/source-packs'
import { classifyNetError, SOURCE_HEALTH_HINT } from './net-client'
import { adapterTimePolicy, resolveReportTime } from './time-provenance'
import { hash, normalizeUrl, runWithConcurrency, safeUrl, db } from './source-utils'
import { requestAdapterItems, requestRssFeed } from './source-requests'
import { listRegisteredAdapters } from './sources/registry'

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

export function computeCooldownUntil(failures: number, nowMs = Date.now()): string | null {
  if (failures < 3) return null
  const minutes = failures >= 7 ? 360 : failures >= 5 ? 120 : 30
  return new Date(nowMs + minutes * 60_000).toISOString()
}

export function computeAvgLatencyMs(previous: number | null, currentMs: number): number {
  return Math.round(previous === null ? currentMs : previous * 0.7 + currentMs * 0.3)
}

export function isSourceInCooldown(until?: unknown, nowMs = Date.now()): boolean {
  return typeof until === 'string' && Date.parse(until) > nowMs
}

export function sourceTelemetry(row?: Record<string, unknown>) {
  return {
    lastLatencyMs: typeof row?.last_latency_ms === 'number' ? row.last_latency_ms : undefined,
    avgLatencyMs: typeof row?.avg_latency_ms === 'number' ? row.avg_latency_ms : undefined,
    lastHttpStatus: typeof row?.last_http_status === 'number' ? row.last_http_status : undefined,
    errorKind: typeof row?.error_kind === 'string' ? row.error_kind as SourceErrorKind : undefined,
    cooldownUntil: typeof row?.cooldown_until === 'string' ? row.cooldown_until : undefined,
    lastSuccessAt: typeof row?.last_success_at === 'string' ? row.last_success_at : undefined,
    consecutiveFailures: Number(row?.consecutive_failures ?? 0),
  }
}

type SourceTarget = { table: 'feeds'; key: string } | { table: 'source_adapters_state'; key: string }

export function readSourceHealth(target: SourceTarget) {
  const column = target.table === 'feeds' ? 'url' : 'adapter_id'
  return db().prepare(`SELECT * FROM ${target.table} WHERE ${column} = ?`).get(target.key)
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

export async function probeBackendSources(request: SourceHealthProbeRequest = {}): Promise<SourceHealthProbeResult> {
  const scope = request.scope ?? 'enabled'
  const networkMode = request.networkMode ?? 'cn-direct'
  const adapterIds = request.enabledAdapterIds ? new Set(request.enabledAdapterIds) : undefined
  const enabledPacks = request.enabledSourcePacks ?? {}
  const disabledPackSources = request.disabledPackSources ?? []
  const packAdapterIds = new Set<Platform>()
  const packFeeds: Array<{ id: string; url: string; label: string; category: Exclude<TopicCategory, 'all'>; networkTier: NetworkMode }> = []
  if (scope !== 'single') {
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
  }
  const jobs: Array<() => Promise<SourceHealthProbeItem>> = []
  const include = (target: SourceTarget) => {
    const state = readSourceHealth(target)
    return scope !== 'failed-only' || Number(state?.consecutive_failures ?? 0) > 0 ||
      Boolean(state?.last_error) || isSourceInCooldown(state?.cooldown_until)
  }

  type ProbeOutcome =
    | { notModified: true }
    | { notModified?: false; itemCount: number; freshness: SourceFreshness }

  async function runProbe(
    target: SourceTarget,
    item: Pick<SourceHealthProbeItem, 'targetType' | 'id' | 'label' | 'url' | 'networkTier' | 'category'>,
    load: (observe: (status: number) => void) => Promise<ProbeOutcome>,
  ): Promise<SourceHealthProbeItem> {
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
    jobs.push(() => {
      ensureAdapterState(adapter.id, adapter.defaultEnabled, adapter.networkTier)
      return runProbe(target, {
        id: adapter.id, targetType: 'adapter', label: adapter.label,
        networkTier: adapter.networkTier, category: adapter.defaultCategory,
      }, async (observe) => {
        const rawItems = await requestAdapterItems(adapter, { timeoutMs: 10_000, retries: 0 },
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
  if (scope === 'single' && request.targetType === 'rss' && request.feedUrl &&
      !feeds.some((feed) => feed.url === request.feedUrl)) {
    feeds.push({ url: request.feedUrl, label: request.feedUrl, networkTier: 'cn-direct' })
  }
  const seen = new Set<string>()
  for (const feed of feeds) {
    if (scope === 'single' && (request.targetType !== 'rss' || request.feedUrl !== feed.url)) continue
    let url: string
    try {
      url = normalizeUrl(safeUrl(feed.url).toString())
    } catch {
      continue
    }
    if (seen.has(url)) continue
    seen.add(url)
    const target = { table: 'feeds', key: url } as const
    if (!include(target)) continue
    jobs.push(() => {
      const id = ensureFeedState(url, feed.label)
      const state = readSourceHealth(target)
      const etag = typeof state?.etag === 'string' ? state.etag : undefined
      const lastModified = typeof state?.last_modified === 'string' ? state.last_modified : undefined
      return runProbe(target, {
        id: 'id' in feed ? feed.id ?? id : id, targetType: 'rss', label: feed.label ?? url, url,
        networkTier: feed.networkTier, category: 'category' in feed ? feed.category : undefined,
      }, async (observe) => {
        const { response, entries } = await requestRssFeed(url, { etag, lastModified }, 30)
        observe(response.status)
        if (response.notModified) return { notModified: true }
        return {
          itemCount: entries.length,
          freshness: summarizePublishedTimes('rss', entries.map((entry) => entry.publishedAt), Date.now()),
        }
      })
    })
  }

  const items = await runWithConcurrency(jobs, 6, (job) => job())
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
