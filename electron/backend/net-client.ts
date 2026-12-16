import * as electron from 'electron'
import { safeImageUrl } from './image-proxy'
import type { SourceErrorKind } from '../../src/contracts/r9'
import type { RouteKind, RoutePlan, RouteTracker } from '../../src/contracts/source-routing'
import { shouldFailoverRoute } from './source-routing'

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export interface NetRequestOptions {
  method?: 'GET' | 'POST'
  body?: string
  timeoutMs?: number
  maxBytes?: number
  retries?: number
  headers?: Record<string, string>
  fetchImpl?: FetchLike
  signal?: AbortSignal
  redirect?: RequestRedirect
  etag?: string
  lastModified?: string
}

export interface NetTextResponse {
  text: string
  status: number
  finalUrl: string
  contentType: string
  bytes: number
  notModified?: true
  etag?: string
  lastModified?: string
}

export class NetHttpError extends Error {
  readonly status: number
  readonly finalUrl: string
  readonly bodySnippet: string

  constructor(message: string, status: number, finalUrl: string, bodySnippet = '') {
    super(message)
    this.name = 'NetHttpError'
    this.status = status
    this.finalUrl = finalUrl
    this.bodySnippet = bodySnippet
  }
}

export const DEFAULT_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
export const RSS_READER_UA = 'GlassNews/0.1.0 (+https://github.com/glassnews; RSS Reader)'

export const SOURCE_HEALTH_HINT: Record<SourceErrorKind, string> = {
  ok: '响应正常',
  not_modified: '内容未变更',
  timeout: '连接超时。海外源可检查代理配置。',
  http_403: '源站拒绝访问。可稍后重试或检查代理。',
  http_429: '源站限流。请降低刷新频率。',
  http_4xx: '源站拒绝请求。请检查订阅地址。',
  http_5xx: '源站暂时不可用。请稍后重试。',
  network: '连接失败。请检查网络与代理配置。',
  parse_empty: '公开源返回空内容或格式变化。请检查订阅地址。',
}

export function classifyNetError(error: unknown, observedStatus?: number): {
  errorKind: SourceErrorKind
  httpStatus?: number
  hint: string
} {
  const message = error instanceof Error ? error.message : String(error)
  const httpStatus = error instanceof NetHttpError ? error.status : observedStatus
  let errorKind: SourceErrorKind = 'network'
  if (httpStatus === 403) errorKind = 'http_403'
  else if (httpStatus === 429) errorKind = 'http_429'
  else if (httpStatus && httpStatus >= 500) errorKind = 'http_5xx'
  else if (httpStatus && httpStatus >= 400) errorKind = 'http_4xx'
  else if (/timeout|timed out|超时/i.test(message) || (error instanceof Error && error.name === 'TimeoutError')) errorKind = 'timeout'
  else if (/未解析到|返回\s*0\s*条|Unexpected token|JSON|未提取/i.test(message)) errorKind = 'parse_empty'
  return { errorKind, httpStatus, hint: SOURCE_HEALTH_HINT[errorKind] }
}

const DEFAULT_TIMEOUT_MS = 12_000
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024
const RETRY_BACKOFF_MS = [0, 300, 900]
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

/**
 * 双分区会话：
 * - `glassnews-net`：配置代理或系统策略（proxy 通路）；
 * - `glassnews-direct`：显式 direct、忽略系统与自定义代理（direct 通路与直连回退）。
 */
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
  const normalized = typeof customProxyUrl === 'string' && isValidProxyUrl(customProxyUrl)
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

/**
 * 后端统一出口：Electron 运行时对公网走 `glassnews-net` 分区 session 的 fetch，
 * 从而继承系统代理与用户在设置里填写的 `customProxyUrl`；
 * 对 127.0.0.1 / localhost / ::1 本机地址走 Node 直连（不经 Chromium 代理栈），
 * 保证本机 Ollama 与本地 Loopback 仿真端点不会被系统代理劫持；
 * Vitest 或非 Electron 运行时回退 `globalThis.fetch`。
 */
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

/**
 * 为单源构造路由感知 FetchLike：先用首选通路；仅当抛传输层故障且未中止、存在备选通路时，
 * 改用备选通路重试一次，并在 tracker 中记录实际 routeUsed / switchedFrom。
 * 一旦切到备选通路，同一实例的后续重试固定走备选通路，避免来回震荡。
 */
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

/** 按 RoutePlan 抓取文本，返回实际使用通路与是否发生自动切换。 */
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

export function sanitizeChromiumRequestHeaders(
  targetUrl: URL,
  headers: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = { ...headers }
  for (const key of Object.keys(out)) {
    if (key.toLowerCase() !== 'referer') continue
    const rawRef = out[key]?.trim()
    if (!rawRef) continue
    try {
      const refUrl = new URL(rawRef)
      if (
        refUrl.origin !== targetUrl.origin &&
        (refUrl.pathname !== '/' || refUrl.search || refUrl.hash)
      ) {
        out[key] = `${refUrl.origin}/`
      }
    } catch {
      delete out[key]
    }
  }
  return out
}

function resolveFetch(fetchImpl?: FetchLike, targetUrl?: string): FetchLike {
  if (fetchImpl) return fetchImpl
  return getBackendFetch(targetUrl)
}

function decodeBuffer(buffer: ArrayBuffer, contentType: string): string {
  const charsetMatch = contentType.match(/charset=([^;\s]+)/i)
  const rawCharset = (charsetMatch?.[1] ?? 'utf-8').toLowerCase()
  const encoding =
    rawCharset.includes('gbk') || rawCharset.includes('gb2312') || rawCharset.includes('gb18030')
      ? 'gbk'
      : 'utf-8'

  let text: string
  try {
    text = new TextDecoder(encoding).decode(buffer)
    if (encoding === 'utf-8' && /<\?xml[^>]+encoding=["'](?:gbk|gb2312|gb18030)["']/i.test(text.slice(0, 200))) {
      text = new TextDecoder('gbk').decode(buffer)
    }
  } catch {
    text = new TextDecoder('utf-8').decode(buffer)
  }
  return text.replace(/^\uFEFF/, '')
}

function buildRetrySchedule(retries?: number): number[] {
  if (typeof retries !== 'number') return RETRY_BACKOFF_MS
  const clamped = Math.max(0, Math.min(4, Math.floor(retries)))
  return RETRY_BACKOFF_MS.slice(0, clamped + 1)
}

function isNonRetryableError(error: unknown): boolean {
  if (error instanceof NetHttpError) {
    return error.status >= 400 && error.status < 500
  }
  if (error instanceof Error) {
    return /仅支持 http|私有网络|超过 .* 限制/.test(error.message)
  }
  return false
}

function combineSignals(timeoutMs: number, externalSignal?: AbortSignal): {
  signal: AbortSignal
  cleanup: () => void
} {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error(`请求超时 (${timeoutMs}ms)`)), timeoutMs)
  const onAbort = () => controller.abort(externalSignal?.reason)
  if (externalSignal) {
    if (externalSignal.aborted) {
      onAbort()
    } else {
      externalSignal.addEventListener('abort', onAbort, { once: true })
    }
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer)
      externalSignal?.removeEventListener('abort', onAbort)
    },
  }
}

export async function fetchResponseText(
  rawUrl: string,
  options: NetRequestOptions = {},
): Promise<NetTextResponse> {
  const parsed = safeImageUrl(rawUrl)
  const fetcher = resolveFetch(options.fetchImpl, parsed.toString())
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  const schedule = buildRetrySchedule(options.retries)

  let lastError: unknown = null

  for (const delay of schedule) {
    if (delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay))
    }

    const { signal, cleanup } = combineSignals(timeoutMs, options.signal)
    try {
      const requestHeaders = sanitizeChromiumRequestHeaders(parsed, {
        'User-Agent': DEFAULT_BROWSER_UA,
        Accept: 'application/json, application/xml, text/xml, text/html, */*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        ...(options.etag ? { 'If-None-Match': options.etag } : {}),
        ...(options.lastModified ? { 'If-Modified-Since': options.lastModified } : {}),
        ...options.headers,
      })
      const response = await fetcher(parsed.toString(), {
        method: options.method ?? 'GET',
        redirect: options.redirect ?? 'follow',
        signal,
        headers: requestHeaders,
        ...(options.body !== undefined ? { body: options.body } : {}),
      })

      const finalUrl = response.url || parsed.toString()
      safeImageUrl(finalUrl)

      const contentType = response.headers.get('content-type') ?? ''
      const etag = response.headers.get('etag') ?? undefined
      const lastModified = response.headers.get('last-modified') ?? undefined
      if (response.status === 304) {
        return { text: '', status: 304, finalUrl, contentType, bytes: 0, notModified: true, etag, lastModified }
      }
      const contentLength = Number(response.headers.get('content-length') ?? 0)
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        throw new Error(`响应内容超过 ${Math.round(maxBytes / (1024 * 1024))} MB 限制`)
      }

      const buffer = await response.arrayBuffer()
      if (buffer.byteLength > maxBytes) {
        throw new Error(`响应内容超过 ${Math.round(maxBytes / (1024 * 1024))} MB 限制`)
      }

      const text = decodeBuffer(buffer, contentType)

      if (!response.ok) {
        throw new NetHttpError(
          `请求返回状态 ${response.status}`,
          response.status,
          finalUrl,
          text.slice(0, 500),
        )
      }

      return {
        text,
        status: response.status,
        finalUrl,
        contentType,
        bytes: buffer.byteLength,
        etag,
        lastModified,
      }
    } catch (error) {
      lastError = error
      if (options.signal?.aborted || isNonRetryableError(error)) {
        break
      }
    } finally {
      cleanup()
    }
  }

  throw lastError instanceof Error ? lastError : new Error('网络请求失败')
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
