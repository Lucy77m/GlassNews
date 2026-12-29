import type { NetworkMode, Platform, TopicCategory } from '../../src/contracts/glassnews'
import type {
  RouteTracker,
  SourceConnectivityItem,
  SourceConnectivityRequest,
  SourceConnectivityResult,
  SourceConnectivityTarget,
  SourceProxyMode,
} from '../../src/contracts/source-routing'
import { isSourceProxyMode } from '../../src/contracts/source-routing'
import { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS } from '../../src/contracts/desktop-rss-catalog'
import { guardRawItems } from './domain-guard'
import { classifyNetError, createRouteAwareFetch, SOURCE_HEALTH_HINT, type FetchLike } from './net-client'
import { isProxyConfigured, resolveSourceRoutePlan } from './source-routing'
import { requestAdapterItems, requestRssFeed } from './source-requests'
import { getAdapterById, listRegisteredAdapters } from './sources/desktop-registry'

export interface ConnectivityRssPreset {
  id?: string
  label: string
  url: string
  category?: Exclude<TopicCategory, 'all'>
  enabled: boolean
}

export interface ConnectivitySettingsSnapshot {
  networkMode?: NetworkMode
  customProxyUrl?: string
  sourceProxyModes?: Record<string, SourceProxyMode>
  enabledAdapters?: Record<string, boolean>
  cnRssPresets?: ConnectivityRssPreset[]
  globalRssPresets?: ConnectivityRssPreset[]
  customRssUrls?: string[]
  disabledCustomRssUrls?: string[]
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function readPresets(raw: unknown): ConnectivityRssPreset[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: ConnectivityRssPreset[] = []
  for (const item of raw) {
    const row = asRecord(item)
    const url = typeof row.url === 'string' ? row.url.trim() : ''
    const label = typeof row.label === 'string' && row.label.trim() ? row.label.trim() : url
    if (!url) continue
    out.push({
      id: typeof row.id === 'string' ? row.id : undefined,
      label,
      url,
      category: typeof row.category === 'string' ? (row.category as Exclude<TopicCategory, 'all'>) : undefined,
      enabled: row.enabled !== false,
    })
  }
  return out
}

function readModes(raw: unknown): Record<string, SourceProxyMode> {
  const out: Record<string, SourceProxyMode> = {}
  for (const [key, value] of Object.entries(asRecord(raw))) {
    const trimmed = key.trim()
    if (trimmed && isSourceProxyMode(value)) out[trimmed] = value
  }
  return out
}

/** 从持久化 settings 原始对象中提取连通性体检快照（纯函数，不读盘）。 */
export function extractConnectivitySettings(raw: unknown): ConnectivitySettingsSnapshot {
  const sources = asRecord(asRecord(raw).sources)
  const networkMode: NetworkMode = sources.networkMode === 'global' ? 'global' : 'cn-direct'
  return {
    networkMode,
    customProxyUrl: typeof sources.customProxyUrl === 'string' ? sources.customProxyUrl : '',
    sourceProxyModes: readModes(sources.sourceProxyModes),
    enabledAdapters: asRecord(sources.enabledAdapters) as Record<string, boolean>,
    cnRssPresets: readPresets(sources.cnRssPresets),
    globalRssPresets: readPresets(sources.globalRssPresets),
    customRssUrls: Array.isArray(sources.customRssUrls)
      ? sources.customRssUrls.filter((url): url is string => typeof url === 'string' && Boolean(url.trim()))
      : [],
    disabledCustomRssUrls: Array.isArray(sources.disabledCustomRssUrls)
      ? sources.disabledCustomRssUrls.filter((url): url is string => typeof url === 'string')
      : [],
  }
}

/** 清洗渲染进程传入的连通性体检请求（只读诊断入口）。 */
export function sanitizeConnectivityRequest(input: unknown): SourceConnectivityRequest {
  const raw = asRecord(input)
  const targetRaw = raw.target
  let target: SourceConnectivityTarget = 'all'
  if (targetRaw && typeof targetRaw === 'object' && !Array.isArray(targetRaw)) {
    const record = asRecord(targetRaw)
    const kind = record.kind === 'adapter' || record.kind === 'rss' ? record.kind : null
    const id = typeof record.id === 'string' ? record.id.trim().slice(0, 2048) : ''
    if (kind && id) {
      target = kind === 'rss'
        ? { kind, id, ...(typeof record.url === 'string' ? { url: record.url.trim().slice(0, 2048) } : {}) }
        : { kind, id }
    }
  }
  return {
    target,
    ...(raw.networkMode === 'global' || raw.networkMode === 'cn-direct' ? { networkMode: raw.networkMode } : {}),
    ...(typeof raw.customProxyUrl === 'string' ? { customProxyUrl: raw.customProxyUrl.slice(0, 2048) } : {}),
    ...(raw.sourceProxyModes ? { sourceProxyModes: readModes(raw.sourceProxyModes) } : {}),
  }
}

function normalizeRssUrl(raw: string): string {
  try {
    const parsed = new URL(raw.trim())
    parsed.hash = ''
    parsed.hostname = parsed.hostname.toLowerCase()
    return parsed.toString()
  } catch {
    return raw.trim()
  }
}

interface ProbeDescriptor {
  kind: 'adapter' | 'rss'
  id: string
  key: string
  label: string
  url?: string
  networkTier: NetworkMode
  enabled: boolean
  proxyMode: SourceProxyMode
}

const PROBE_TIMEOUT_MS = 10_000
const PROBE_CONCURRENCY = 6

async function runPool<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await worker(items[index])
    }
  })
  await Promise.all(runners)
  return results
}

function describeTargets(
  target: SourceConnectivityTarget,
  snapshot: ConnectivitySettingsSnapshot,
): ProbeDescriptor[] {
  const modes = snapshot.sourceProxyModes ?? {}
  const cnPresets = snapshot.cnRssPresets ?? DEFAULT_CN_RSS_PRESETS.map((feed) => ({ ...feed }))
  const globalPresets = snapshot.globalRssPresets ?? DEFAULT_GLOBAL_RSS_PRESETS.map((feed) => ({ ...feed }))
  const customUrls = snapshot.customRssUrls ?? []
  const disabledCustom = new Set(snapshot.disabledCustomRssUrls ?? [])

  const adapterDescriptor = (adapterId: Platform): ProbeDescriptor | null => {
    const adapter = getAdapterById(adapterId)
    if (!adapter) return null
    return {
      kind: 'adapter',
      id: adapter.id,
      key: adapter.id,
      label: adapter.label,
      networkTier: adapter.networkTier,
      enabled: snapshot.enabledAdapters?.[adapter.id] ?? adapter.defaultEnabled,
      proxyMode: modes[adapter.id] ?? 'auto',
    }
  }

  if (target !== 'all') {
    if (target.kind === 'adapter') {
      const adapter = getAdapterById(target.id as Platform)
      if (!adapter) {
        return [{
          kind: 'adapter', id: target.id, key: target.id, label: target.id, networkTier: 'cn-direct',
          enabled: false, proxyMode: modes[target.id] ?? 'auto',
        }]
      }
      return [adapterDescriptor(adapter.id)!]
    }
    const rawUrl = (target.url ?? target.id ?? '').trim()
    const url = normalizeRssUrl(rawUrl)
    const preset = [...cnPresets, ...globalPresets].find((feed) => normalizeRssUrl(feed.url) === url)
    const tier: NetworkMode = preset && globalPresets.some((feed) => normalizeRssUrl(feed.url) === url)
      ? 'global'
      : 'cn-direct'
    const enabled = preset
      ? preset.enabled
      : customUrls.includes(rawUrl) && !disabledCustom.has(rawUrl)
    return [{
      kind: 'rss',
      id: preset?.id ?? keyForRss(url),
      key: url,
      label: preset?.label ?? url,
      url,
      networkTier: tier,
      enabled,
      proxyMode: modes[url] ?? modes[rawUrl] ?? 'auto',
    }]
  }

  const descriptors: ProbeDescriptor[] = []
  const seenRss = new Set<string>()
  for (const adapter of listRegisteredAdapters()) {
    const descriptor = adapterDescriptor(adapter.id)
    if (descriptor) descriptors.push(descriptor)
  }
  const pushRss = (feed: { id?: string; label: string; url: string }, tier: NetworkMode, enabled: boolean) => {
    const url = normalizeRssUrl(feed.url)
    if (!url || seenRss.has(url)) return
    seenRss.add(url)
    descriptors.push({
      kind: 'rss',
      id: feed.id ?? keyForRss(url),
      key: url,
      label: feed.label,
      url,
      networkTier: tier,
      enabled,
      proxyMode: modes[url] ?? modes[feed.url] ?? 'auto',
    })
  }
  for (const feed of cnPresets) pushRss(feed, 'cn-direct', feed.enabled)
  for (const feed of globalPresets) pushRss(feed, 'global', feed.enabled)
  for (const rawUrl of customUrls) pushRss({ label: rawUrl, url: rawUrl }, 'cn-direct', !disabledCustom.has(rawUrl))
  return descriptors
}

function keyForRss(url: string): string {
  return `rss:${url}`
}

async function probeDescriptor(
  descriptor: ProbeDescriptor,
  proxyConfigured: boolean,
  fetchImpl?: FetchLike,
): Promise<SourceConnectivityItem> {
  const started = Date.now()
  const tracker: RouteTracker = {}
  const plan = resolveSourceRoutePlan(
    { id: descriptor.id, url: descriptor.url, networkTier: descriptor.networkTier, proxyMode: descriptor.proxyMode },
    proxyConfigured,
  )
  const routeFetch = fetchImpl
    ? fetchImpl
    : createRouteAwareFetch(plan, { tracker, fetchers: undefined })

  const base = {
    id: descriptor.id,
    key: descriptor.key,
    kind: descriptor.kind,
    label: descriptor.label,
    url: descriptor.url,
    enabled: descriptor.enabled,
    networkTier: descriptor.networkTier,
    proxyMode: descriptor.proxyMode,
  }

  let httpStatus: number | undefined
  let blockedDomainCount = 0
  try {
    if (descriptor.kind === 'adapter') {
      const adapter = getAdapterById(descriptor.id as Platform)
      if (!adapter) {
        return {
          ...base, status: 'failed', elapsedMs: Date.now() - started, itemCount: 0,
          blockedDomainCount, errorKind: 'parse_empty', error: `未找到适配器 ${descriptor.id}`,
          hint: SOURCE_HEALTH_HINT.parse_empty,
        }
      }
      const rawItems = await requestAdapterItems(adapter, {
        timeoutMs: PROBE_TIMEOUT_MS, retries: 0, fetchImpl: routeFetch,
      }, (response) => { httpStatus = response.status })
      const guarded = guardRawItems(adapter.id === 'googletrends' ? 'rss' : adapter.id, rawItems)
      blockedDomainCount = guarded.blockedDomainCount
      if (guarded.items.length === 0) {
        return {
          ...base, status: 'empty', elapsedMs: Date.now() - started, itemCount: 0,
          blockedDomainCount, httpStatus, routeUsed: tracker.routeUsed, switchedFrom: tracker.switchedFrom,
          errorKind: 'parse_empty',
          error: rawItems.length > 0
            ? `域名白名单拦截 ${blockedDomainCount} 条异常链接`
            : '未解析到条目',
          hint: SOURCE_HEALTH_HINT.parse_empty,
        }
      }
      return {
        ...base, status: 'ok', elapsedMs: Date.now() - started, itemCount: guarded.items.length,
        blockedDomainCount, httpStatus, routeUsed: tracker.routeUsed, switchedFrom: tracker.switchedFrom,
        errorKind: 'ok', hint: SOURCE_HEALTH_HINT.ok,
      }
    }
    const url = descriptor.url ?? ''
    const { response, entries } = await requestRssFeed(url, {
      timeoutMs: PROBE_TIMEOUT_MS, retries: 0, fetchImpl: routeFetch,
    }, 30)
    httpStatus = response.status
    if (entries.length === 0) {
      return {
        ...base, status: 'empty', elapsedMs: Date.now() - started, itemCount: 0,
        blockedDomainCount, httpStatus, routeUsed: tracker.routeUsed, switchedFrom: tracker.switchedFrom,
        errorKind: 'parse_empty', error: '未解析到条目', hint: SOURCE_HEALTH_HINT.parse_empty,
      }
    }
    return {
      ...base, status: 'ok', elapsedMs: Date.now() - started, itemCount: entries.length,
      blockedDomainCount, httpStatus, routeUsed: tracker.routeUsed, switchedFrom: tracker.switchedFrom,
      errorKind: 'ok', hint: SOURCE_HEALTH_HINT.ok,
    }
  } catch (error) {
    const classified = classifyNetError(error, httpStatus)
    return {
      ...base, status: 'failed', elapsedMs: Date.now() - started, itemCount: 0,
      blockedDomainCount, httpStatus, routeUsed: tracker.routeUsed, switchedFrom: tracker.switchedFrom,
      errorKind: classified.errorKind,
      error: error instanceof Error ? error.message : '连通性测试失败',
      hint: classified.hint,
    }
  }
}

/**
 * 非破坏性连通性体检：纯只读诊断，不写 SQLite、不修改 source_adapters_state / sources，
 * 也不改写用户已保存的代理或单源路由设置。
 */
export async function testSourceConnectivity(
  request: SourceConnectivityRequest = {},
  snapshot: ConnectivitySettingsSnapshot = {},
  options: { fetchImpl?: FetchLike } = {},
): Promise<SourceConnectivityResult> {
  const target: SourceConnectivityTarget = request.target ?? 'all'
  const merged: ConnectivitySettingsSnapshot = {
    ...snapshot,
    ...(request.networkMode ? { networkMode: request.networkMode } : {}),
    ...(request.customProxyUrl !== undefined ? { customProxyUrl: request.customProxyUrl } : {}),
    ...(request.sourceProxyModes ? { sourceProxyModes: request.sourceProxyModes } : {}),
  }
  const proxyConfigured = isProxyConfigured(merged.customProxyUrl)
  const descriptors = describeTargets(target, merged)
  const items = await runPool(descriptors, PROBE_CONCURRENCY, (descriptor) =>
    probeDescriptor(descriptor, proxyConfigured, options.fetchImpl),
  )
  const summary = {
    total: items.length,
    ok: items.filter((item) => item.status === 'ok').length,
    empty: items.filter((item) => item.status === 'empty').length,
    failed: items.filter((item) => item.status === 'failed').length,
    switched: items.filter((item) => Boolean(item.switchedFrom)).length,
    blockedDomains: items.reduce((sum, item) => sum + item.blockedDomainCount, 0),
  }
  return { probedAt: new Date().toISOString(), target, items, summary }
}
