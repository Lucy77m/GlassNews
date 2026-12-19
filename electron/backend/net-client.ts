import * as electron from 'electron'
import type { RouteKind, RoutePlan, RouteTracker } from '../../src/contracts/source-routing'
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
    console.warn('初始化直连网络分区失败', error)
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
  lastAppliedProxyUrl = normalized
  if (!ses || typeof ses.setProxy !== 'function') {
    await onDirectSessionReady()
    return
  }
  proxySessionApplied = true

  try {
    if (normalized) {
      await ses.setProxy({
        mode: 'fixed_servers',
        proxyRules: normalized,
        proxyBypassRules: '<local>',
      })
    } else {
      await ses.setProxy({ mode: 'system' })
    }
    if (typeof ses.closeAllConnections === 'function') {
      await ses.closeAllConnections()
    }
  } catch (error) {
    console.warn('应用后端网络代理配置失败，将回退系统网络策略', error)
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

export function getBackendFetch(targetUrl?: string, route: RouteKind = 'proxy'): FetchLike {
  if (process.env.VITEST) return globalThis.fetch
  if (isLoopbackUrl(targetUrl)) return globalThis.fetch

  const ses = getBackendSession(route)
  if (ses && typeof ses.fetch === 'function') {
    return ses.fetch.bind(ses)
  }
  if (route === 'direct') return globalThis.fetch
  const netMod = (electron as unknown as { net?: { fetch?: FetchLike } }).net
  if (netMod && typeof netMod.fetch === 'function') {
    return netMod.fetch.bind(netMod)
  }
  return globalThis.fetch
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
  return fetchResponseTextCore(rawUrl, {
    ...options,
    fetchImpl,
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
