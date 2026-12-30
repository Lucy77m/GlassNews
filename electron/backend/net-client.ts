import { redactSecretText } from '../secret-text'
import { retryProxyOnce } from './proxy-retry'
import * as electron from 'electron'
import type { RouteKind, RoutePlan, RouteTracker } from '../../src/contracts/source-routing'
import { assertResolvedPublicHost } from './dns-guard'
import { shouldFailoverRoute } from './source-routing'
import {
  DEFAULT_BROWSER_UA,
  NetHttpError,
  RSS_READER_UA,
  SOURCE_HEALTH_HINT,
  assertSafePublicUrl,
  classifyNetError,
  decodeBuffer,
  fetchResponseText as fetchResponseTextCore,
  safePublicHttpUrl,
  sanitizeChromiumRequestHeaders,
  type FetchLike,
  type NetRequestOptions,
  type NetTextResponse,
} from '../../src/core/http-fetch'

export {
  DEFAULT_BROWSER_UA,
  NetHttpError,
  RSS_READER_UA,
  SOURCE_HEALTH_HINT,
  assertSafePublicUrl,
  classifyNetError,
  decodeBuffer,
  safePublicHttpUrl,
  sanitizeChromiumRequestHeaders,
  type FetchLike,
  type NetRequestOptions,
  type NetTextResponse,
}

const BACKEND_NET_PARTITION = 'glassnews-net'
const BACKEND_DIRECT_PARTITION = 'glassnews-direct'

type SessionLike = {
  fetch?: FetchLike
  setProxy?: (config: {
    mode?: 'direct' | 'auto_detect' | 'pac_script' | 'fixed_servers' | 'system'
    proxyRules?: string
    proxyBypassRules?: string
  }) => Promise<void>
  closeAllConnections?: () => Promise<void>
}

let lastAppliedProxyUrl: string | undefined
let proxySessionApplied = false
let directSessionApplied = false

export function isValidProxyUrl(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  try {
    const parsed = new URL(trimmed)
    const allowed = ['http:', 'https:', 'socks5:', 'socks4:']
    return allowed.includes(parsed.protocol) && Boolean(parsed.hostname)
  } catch {
    return false
  }
}

function getBackendSession(route: RouteKind = 'proxy'): SessionLike | null {
  if (process.env.VITEST) return null
  const sessionMod = (
    electron as unknown as { session?: { fromPartition?: (partition: string) => SessionLike } }
  ).session
  if (!sessionMod || typeof sessionMod.fromPartition !== 'function') return null
  try {
    return sessionMod.fromPartition(route === 'direct' ? BACKEND_DIRECT_PARTITION : BACKEND_NET_PARTITION)
  } catch {
    return null
  }
}

async function onDirectSessionReady(): Promise<void> {
  if (directSessionApplied) return
  const ses = getBackendSession('direct')
  if (!ses || typeof ses.setProxy !== 'function') return
  try {
    await ses.setProxy({ mode: 'direct' })
    directSessionApplied = true
  } catch (error) {
    console.warn('初始化直连网络分区失败', redactSecretText(String(error)))
  }
}

export async function applyBackendProxyConfig(customProxyUrl?: string): Promise<void> {
  const normalized =
    typeof customProxyUrl === 'string' && isValidProxyUrl(customProxyUrl)
      ? customProxyUrl.trim()
      : ''
  if (proxySessionApplied && lastAppliedProxyUrl === normalized) {
    await onDirectSessionReady()
    return
  }

  const ses = getBackendSession('proxy')
  if (!ses || typeof ses.setProxy !== 'function') {
    await onDirectSessionReady()
    return
  }

  const configure = ses.setProxy.bind(ses)
  try {
    await retryProxyOnce(async () => {
      if (normalized) {
        await configure({
          mode: 'fixed_servers',
          proxyRules: normalized,
          proxyBypassRules: '<local>',
        })
      } else {
        await configure({ mode: 'system' })
      }
      // 仅在 setProxy 成功后才写入缓存，失败时下次调用会重试而非提前 return。
      lastAppliedProxyUrl = normalized
      proxySessionApplied = true
      if (typeof ses.closeAllConnections === 'function') {
        try {
          await ses.closeAllConnections()
        } catch {
          // 连接清理失败不影响已生效的代理
        }
      }
    })
  } catch (error) {
    console.warn('应用后端网络代理配置失败，将回退系统网络策略', redactSecretText(String(error)))
  }
  await onDirectSessionReady()
}

const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '::1', '[::1]', '0.0.0.0'])

/** 判断目标地址是否为本机回环（本机 Ollama / Loopback 仿真服务必须绕过代理）。 */
export function isLoopbackUrl(rawUrl?: string): boolean {
  if (!rawUrl) return false
  try {
    return LOOPBACK_HOSTNAMES.has(new URL(rawUrl).hostname.toLowerCase())
  } catch {
    return false
  }
}

export interface BackendFetchOptions {
  /** 显式放行回环目标（本机 Ollama / 本机 TTS 等）；普通公网抓取不得开启。 */
  allowLoopback?: boolean
}

function guardRouteFor(route: RouteKind): 'direct' | 'proxy' {
  // 仅在真正配置了自定义代理的 proxy 通路上跳过本地解析：代理侧负责域名解析，
  // 避免本机 DNS 对代理目标产生误判；直连或无自定义代理时始终执行解析后复核。
  return route === 'proxy' && Boolean(lastAppliedProxyUrl) ? 'proxy' : 'direct'
}

function resolveFetchInputUrl(input: string | URL | Request): URL | null {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    return new URL(raw)
  } catch {
    return null
  }
}

function withResolvedHostGuard(
  fetcher: FetchLike,
  route: RouteKind,
  allowLoopback = false,
): FetchLike {
  return async (input, init) => {
    const url = resolveFetchInputUrl(input)
    if (url && (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname) {
      await assertResolvedPublicHost(url.hostname, {
        route: guardRouteFor(route),
        allowLoopback,
      })
    }
    return fetcher(input, init)
  }
}

export function getBackendFetch(
  targetUrl?: string,
  route: RouteKind = 'proxy',
  options: BackendFetchOptions = {},
): FetchLike {
  if (isLoopbackUrl(targetUrl)) return globalThis.fetch

  let base: FetchLike
  if (process.env.VITEST) {
    base = globalThis.fetch
  } else {
    const ses = getBackendSession(route)
    if (ses && typeof ses.fetch === 'function') {
      base = ses.fetch.bind(ses)
    } else if (route === 'direct') {
      base = globalThis.fetch
    } else {
      const netMod = (electron as unknown as { net?: { fetch?: FetchLike } }).net
      base = netMod && typeof netMod.fetch === 'function' ? netMod.fetch.bind(netMod) : globalThis.fetch
    }
  }
  return withResolvedHostGuard(base, route, options.allowLoopback === true)
}

export interface RouteFetchOptions {
  tracker?: RouteTracker
  fetchers?: Partial<Record<RouteKind, FetchLike>>
  isAborted?: () => boolean
  targetUrl?: string
}

export function createRouteAwareFetch(plan: RoutePlan, options: RouteFetchOptions = {}): FetchLike {
  let active: RouteKind = plan.preferred
  const { tracker } = options
  if (tracker && !tracker.routeUsed) tracker.routeUsed = active
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const fetcherFor = (route: RouteKind): FetchLike =>
      options.fetchers?.[route] ?? getBackendFetch(options.targetUrl ?? url, route)
    try {
      const response = await fetcherFor(active)(input, init)
      if (tracker) {
        tracker.routeUsed = active
        if (active !== plan.preferred) tracker.switchedFrom = plan.preferred
      }
      return response
    } catch (error) {
      const aborted = Boolean(init?.signal?.aborted) || Boolean(options.isAborted?.())
      if (
        active === plan.preferred &&
        plan.fallback &&
        plan.fallback !== active &&
        !aborted &&
        shouldFailoverRoute(error)
      ) {
        active = plan.fallback
        if (tracker) tracker.switchedFrom = plan.preferred
        try {
          const response = await fetcherFor(active)(input, init)
          if (tracker) tracker.routeUsed = active
          return response
        } catch (fallbackError) {
          if (tracker) tracker.routeUsed = active
          throw fallbackError
        }
      }
      throw error
    }
  }
}

export interface RouteFailoverOptions extends NetRequestOptions {
  routePlan?: RoutePlan
  routeTracker?: RouteTracker
  routeFetchers?: Partial<Record<RouteKind, FetchLike>>
  isAborted?: () => boolean
}

export interface RouteFailoverResult {
  response: NetTextResponse
  routeUsed: RouteKind
  switchedFrom?: RouteKind
}

export async function fetchWithRouteFailover(
  rawUrl: string,
  options: RouteFailoverOptions = {},
): Promise<RouteFailoverResult> {
  const plan: RoutePlan = options.routePlan ?? { preferred: 'direct' }
  const tracker: RouteTracker = options.routeTracker ?? {}
  const {
    routePlan: _routePlan,
    routeTracker: _routeTracker,
    routeFetchers,
    isAborted,
    fetchImpl,
    ...rest
  } = options
  const fetchImplToUse =
    fetchImpl ??
    createRouteAwareFetch(plan, {
      tracker,
      fetchers: routeFetchers,
      isAborted: isAborted ?? (() => Boolean(options.signal?.aborted)),
      targetUrl: rawUrl,
    })
  if (fetchImpl) tracker.routeUsed = tracker.routeUsed ?? plan.preferred
  const response = await fetchResponseText(rawUrl, {
    ...rest,
    fetchImpl: fetchImplToUse,
    retries: options.retries ?? 0,
  })
  return {
    response,
    routeUsed: tracker.routeUsed ?? plan.preferred,
    switchedFrom: tracker.switchedFrom,
  }
}

export async function fetchResponseText(
  rawUrl: string,
  options: NetRequestOptions = {},
): Promise<NetTextResponse> {
  const fetchImpl = options.fetchImpl ?? getBackendFetch(rawUrl)
  const resolveHostGuard =
    options.resolveHostGuard ??
    (async (url: URL) => {
      await assertResolvedPublicHost(url.hostname, { route: guardRouteFor('proxy') })
    })
  return fetchResponseTextCore(rawUrl, {
    manualRedirectGuard: options.manualRedirectGuard ?? true,
    ...options,
    fetchImpl,
    resolveHostGuard,
  })
}

export async function fetchText(rawUrl: string, options?: NetRequestOptions): Promise<string> {
  const result = await fetchResponseText(rawUrl, options)
  return result.text
}

export async function fetchJson<T = unknown>(
  rawUrl: string,
  options?: NetRequestOptions,
): Promise<T> {
  const text = await fetchText(rawUrl, options)
  return JSON.parse(text.trim()) as T
}
