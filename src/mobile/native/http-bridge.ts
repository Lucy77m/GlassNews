import { Capacitor, type HttpOptions, type HttpResponse } from '@capacitor/core'
import { requestBoundMobileHttp, type BoundHttpPolicy, type BoundMobileHttpRequester } from './bound-http-bridge'
import { assertSafePublicUrl, type FetchLike } from '@/core/http-fetch'
import { isPrivateLanIpv4 } from '@/core/lan-transfer-protocol-pure'
import { requireMobileLocalNetworkAccess } from './lan-transfer-bridge'
import { assertSafeSelfHostedUrl, isLoopbackHost } from '@/core/url-safety'
import type { WebdavFetchImpl } from '@/core/webdav-client-pure'
import type { FeedSyncFetchImpl, FeedSyncHttpResponse } from '@/core/feed-sync-protocols-pure'

declare global {
  interface Window {
    __GN_MOBILE_TEST_FETCH_BASE__?: string
  }
}

declare const __GN_MOBILE_DEV_PROXY__: boolean | undefined

const DEFAULT_TIMEOUT_MS = 12_000
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024
const IMAGE_MAX_BYTES = 3 * 1024 * 1024
const MAX_REDIRECTS = 3
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const ALLOWED_IMAGE_MIMES = new Set([
  'image/avif',
  'image/webp',
  'image/png',
  'image/jpeg',
  'image/gif',
])

export type CapacitorHttpRequester = (options: HttpOptions) => Promise<HttpResponse>

interface TransportOptions {
  /** Unit fixtures only. App entry points never provide an unchecked requester. */
  nativeRequest?: CapacitorHttpRequester
  boundRequest?: BoundMobileHttpRequester
}
function sendNative(options: TransportOptions, request: HttpOptions, policy: BoundHttpPolicy, signal?: AbortSignal) {
  if (options.boundRequest) return options.boundRequest(request, policy, signal)
  if (options.nativeRequest) return runWithTimeout(options.nativeRequest(request), request.readTimeout ?? DEFAULT_TIMEOUT_MS, signal)
  return requestBoundMobileHttp(request, policy, signal)
}

export interface MobileFetchOptions extends TransportOptions {
  signal?: AbortSignal
  /** Override native detection (for unit tests). */
  isNative?: boolean
  /** Override web fetch (for unit tests). */
  webFetch?: FetchLike
  /** Require https:// only (default false; built-in feeds use https). */
  requireHttps?: boolean
  /** Hard byte ceiling (default 4 MB). */
  maxBytes?: number
  /** Hard timeout ceiling in ms (default 12s). */
  timeoutMs?: number
  /** Max manual redirect hops (default 3). */
  maxRedirects?: number
  /** Override dev proxy flag (for unit tests). */
  devProxyEnabled?: boolean
}

function normalizeHeaders(input?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {}
  if (!input) return out
  if (input instanceof Headers) {
    input.forEach((value, key) => {
      out[key] = value
    })
    return out
  }
  if (Array.isArray(input)) {
    for (const [k, v] of input) {
      out[k] = v
    }
    return out
  }
  for (const [k, v] of Object.entries(input)) {
    if (v !== undefined) out[k] = String(v)
  }
  return out
}

function getHeaderCaseInsensitive(headers: Record<string, string> | undefined, target: string): string | undefined {
  if (!headers) return undefined
  const lower = target.toLowerCase()
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v
  }
  return undefined
}

function stripSensitiveRequestHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase()
    if (lower === 'cookie' || lower === 'authorization' || lower === 'proxy-authorization') {
      continue
    }
    out[k] = v
  }
  return out
}

function getValidTestFetchBase(): string | null {
  if (typeof window === 'undefined') return null
  const raw = window.__GN_MOBILE_TEST_FETCH_BASE__
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') return null
    return parsed.origin
  } catch {
    return null
  }
}

function isDevProxyActive(override?: boolean): boolean {
  if (typeof override === 'boolean') return override
  try {
    return typeof __GN_MOBILE_DEV_PROXY__ !== 'undefined' && __GN_MOBILE_DEV_PROXY__ === true
  } catch {
    return false
  }
}

function encodeBodyToString(data: unknown): string {
  if (typeof data === 'string') return data
  if (data === null || data === undefined) return ''
  try {
    return JSON.stringify(data)
  } catch {
    return String(data)
  }
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength
}

function buildResponseFromCapacitor(res: HttpResponse, finalUrl: string, maxBytes: number): Response {
  const headers = new Headers()
  for (const [k, v] of Object.entries(res.headers ?? {})) {
    if (v !== undefined) headers.set(k, String(v))
  }
  const bodyStr = encodeBodyToString(res.data)
  if (utf8ByteLength(bodyStr) > maxBytes) {
    throw new Error(`Response body exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit`)
  }
  const status = typeof res.status === 'number' && res.status >= 100 && res.status <= 599 ? res.status : 500
  const response = new Response(status === 204 || status === 304 ? null : bodyStr, {
    status,
    headers,
  })
  Object.defineProperty(response, 'url', { value: finalUrl, configurable: true })
  return response
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) {
    throw new Error('Request aborted')
  }
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Request timed out (${timeoutMs}ms)`))
    }, timeoutMs)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error('Request aborted'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (val) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        resolve(val)
      },
      (err) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        reject(err)
      },
    )
  })
}

/**
 * Create a strict hop-by-hop SSRF-guarded FetchLike for GlassNews Mobile.
 * - Android native: asks the checked transport to connect to an approved address for each hop.
 * - Dev browser: forwards to /__gn_dev_fetch (dev-only loopback middleware).
 * - E2E test browser: forwards to window.__GN_MOBILE_TEST_FETCH_BASE__ (127.0.0.1 only).
 * - Static non-native browser: refuses silently faking network and returns a controlled error.
 */
export function createMobileFetch(options: MobileFetchOptions = {}): FetchLike {
  const maxBytes = Math.min(options.maxBytes ?? DEFAULT_MAX_BYTES, DEFAULT_MAX_BYTES)
  const timeoutMs = Math.min(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, DEFAULT_TIMEOUT_MS)
  const maxRedirects = Math.min(options.maxRedirects ?? MAX_REDIRECTS, MAX_REDIRECTS)
  const native = options.isNative ?? Capacitor.isNativePlatform()
  const webFetch: FetchLike =
    options.webFetch ?? ((fetchInput, fetchInit) => globalThis.fetch(fetchInput, fetchInit))

  return async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    let currentUrl = assertSafePublicUrl(rawUrl, { requireHttps: options.requireHttps })
    const method = (init?.method ?? 'GET').toUpperCase()
    const cleanHeaders = stripSensitiveRequestHeaders(normalizeHeaders(init?.headers))
    const body = typeof init?.body === 'string' ? init.body : undefined

    if (native) {
      let hops = 0
      while (true) {
        if (init?.signal?.aborted) {
          throw new Error('Request aborted')
        }
        const httpOpts: HttpOptions = {
          url: currentUrl.toString(),
          method: hops === 0 ? method : 'GET',
          headers: cleanHeaders,
          ...(hops === 0 && body !== undefined ? { data: body } : {}),
          connectTimeout: timeoutMs,
          readTimeout: timeoutMs,
          disableRedirects: true,
          responseType: 'text',
        }
        const res = await sendNative(options, httpOpts, { scope: 'public', allowLan: false, userInitiated: false, maxBytes }, init?.signal ?? undefined)
        if (REDIRECT_STATUSES.has(res.status)) {
          const location = getHeaderCaseInsensitive(res.headers, 'location')
          if (!location) {
            return buildResponseFromCapacitor(res, currentUrl.toString(), maxBytes)
          }
          if (hops >= maxRedirects) {
            throw new Error(`Exceeded max redirect limit (${maxRedirects} hops)`)
          }
          currentUrl = assertSafePublicUrl(new URL(location, currentUrl).toString(), {
            requireHttps: options.requireHttps,
          })
          hops += 1
          continue
        }
        return buildResponseFromCapacitor(res, res.url || currentUrl.toString(), maxBytes)
      }
    }

    if (
      ((typeof __GN_MOBILE_DEV_PROXY__ !== 'undefined' && __GN_MOBILE_DEV_PROXY__ === true) ||
        import.meta.env.MODE === 'test') &&
      isDevProxyActive(options.devProxyEnabled)
    ) {
      const testBase = getValidTestFetchBase()
      const proxyUrl = testBase
        ? `${testBase}/__gn_test_fetch?url=${encodeURIComponent(currentUrl.toString())}`
        : `/__gn_dev_fetch?url=${encodeURIComponent(currentUrl.toString())}`
      const res = await webFetch(proxyUrl, {
        method,
        headers: cleanHeaders,
        body,
        signal: init?.signal,
      })
      const contentLength = Number(res.headers.get('content-length'))
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        throw new Error(`Response body exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit`)
      }
      if (testBase) {
        const bodyText = await res.text()
        if (utf8ByteLength(bodyText) > maxBytes) {
          throw new Error(`Response body exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit`)
        }
        const effectiveUrl = res.headers.get('x-gn-final-url') || currentUrl.toString()
        const wrapped = new Response(res.status === 204 || res.status === 304 ? null : bodyText, {
          status: res.status,
          headers: res.headers,
        })
        Object.defineProperty(wrapped, 'url', { value: effectiveUrl, configurable: true })
        return wrapped
      }
      const effectiveUrl = res.headers.get('x-gn-final-url') || currentUrl.toString()
      Object.defineProperty(res, 'url', { value: effectiveUrl, configurable: true })
      return res
    }

    throw new Error('Static browser preview cannot fetch remote feeds directly. Run in Android App or pnpm dev:mobile.')
  }
}

/**
 * Fallback image fetcher for hotlink-protected article images on mobile.
 * Enforces hop-by-hop SSRF, image MIME allowlist, and 3 MB cap.
 */
export async function fetchSafeMobileImage(
  rawUrl: string,
  options: MobileFetchOptions = {},
): Promise<string | null> {
  try {
    let currentUrl = assertSafePublicUrl(rawUrl, { requireHttps: true })
    const native = options.isNative ?? Capacitor.isNativePlatform()
    if (!native) return null

    const timeoutMs = Math.min(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, DEFAULT_TIMEOUT_MS)
    const maxRedirects = Math.min(options.maxRedirects ?? MAX_REDIRECTS, MAX_REDIRECTS)

    let hops = 0
    while (true) {
      if (options.signal?.aborted) return null
      const res = await sendNative(options, {
          url: currentUrl.toString(),
          method: 'GET',
          headers: {
            Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.1',
          },
          connectTimeout: timeoutMs,
          readTimeout: timeoutMs,
          disableRedirects: true,
          responseType: 'blob',
        }, { scope: 'public', allowLan: false, userInitiated: false, maxBytes: IMAGE_MAX_BYTES }, options.signal)
      if (REDIRECT_STATUSES.has(res.status)) {
        const location = getHeaderCaseInsensitive(res.headers, 'location')
        if (!location || hops >= maxRedirects) return null
        currentUrl = assertSafePublicUrl(new URL(location, currentUrl).toString(), { requireHttps: true })
        hops += 1
        continue
      }
      if (res.status < 200 || res.status >= 300) return null
      const contentType = (getHeaderCaseInsensitive(res.headers, 'content-type') ?? '')
        .split(';')[0]
        ?.trim()
        .toLowerCase() ?? ''
      if (!ALLOWED_IMAGE_MIMES.has(contentType)) return null
      if (typeof res.data !== 'string' || !res.data.trim()) return null
      // Base64 size estimation: 3/4 of base64 length
      const estimatedBytes = Math.floor((res.data.length * 3) / 4) - (res.data.endsWith('==') ? 2 : res.data.endsWith('=') ? 1 : 0)
      if (estimatedBytes > IMAGE_MAX_BYTES) return null
      return `data:${contentType};base64,${res.data}`
    }
  } catch {
    return null
  }
}

export interface SelfHostedMobileFetchOptions extends TransportOptions {
  /** Explicitly allow https:// RFC1918 LAN self-hosted endpoints (default false). */
  allowLanSelfHosted?: boolean
  /** Set only by explicit WebDAV UI actions, never foreground-return or startup sync. */
  userInitiatedLocalNetwork?: boolean
  /** Transport fixture for verifying permission-before-request behavior. */
  localNetworkAccess?: typeof requireMobileLocalNetworkAccess
  /** Override native detection (for unit tests). */
  isNative?: boolean
  /** Override web fetch (for unit tests). */
  webFetch?: FetchLike
  /** Hard byte ceiling (default 4 MB). */
  maxBytes?: number
  /** Hard timeout ceiling in ms (default 15s). */
  timeoutMs?: number
}

const SELF_HOSTED_MAX_BYTES = 4 * 1024 * 1024
const SELF_HOSTED_TIMEOUT_MS = 15_000

/**
 * Dedicated self-hosted WebDAV FetchLike for GlassNews Mobile (Stage A2 D3):
 * - Validates every request URL with `assertSafeSelfHostedUrl({ allowLan: allowLanSelfHosted })`.
 * - Preserves `Authorization` header (Basic Auth) for WebDAV servers.
 * - Strictly sets `disableRedirects: true` / `redirect: 'error'` and hard-throws on ANY HTTP 3xx
 *   response so credentials can never leak across redirected hosts.
 */
export function createSelfHostedMobileFetch(options: SelfHostedMobileFetchOptions = {}): FetchLike {
  const allowLan = options.allowLanSelfHosted === true
  const localNetworkAccess = options.localNetworkAccess ??
    (options.nativeRequest ? undefined : requireMobileLocalNetworkAccess)
  const maxBytes = Math.min(options.maxBytes ?? SELF_HOSTED_MAX_BYTES, SELF_HOSTED_MAX_BYTES)
  const timeoutMs = Math.min(options.timeoutMs ?? SELF_HOSTED_TIMEOUT_MS, SELF_HOSTED_TIMEOUT_MS)
  const native = options.isNative ?? Capacitor.isNativePlatform()
  const webFetch: FetchLike =
    options.webFetch ?? ((fetchInput, fetchInit) => globalThis.fetch(fetchInput, fetchInit))

  return async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const safeUrl = assertSafeSelfHostedUrl(rawUrl, { allowLan })
    if (isLoopbackHost(safeUrl.hostname)) {
      throw new Error('Mobile WebDAV rejects loopback addresses; use a public or opted-in LAN https:// endpoint')
    }
    const method = (init?.method ?? 'GET').toUpperCase()
    const headers = normalizeHeaders(init?.headers)
    const body = typeof init?.body === 'string' ? init.body : undefined

    if (native) {
      if (init?.signal?.aborted) {
        throw new Error('Request aborted')
      }
      if (localNetworkAccess && isPrivateLanIpv4(safeUrl.hostname)) {
        await localNetworkAccess(safeUrl.hostname, 'webdav', options.userInitiatedLocalNetwork === true)
      }
      const httpOpts: HttpOptions = {
        url: safeUrl.toString(),
        method,
        headers,
        ...(body !== undefined ? { data: body } : {}),
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        disableRedirects: true,
        responseType: 'text',
      }
      const res = await sendNative(options, httpOpts, {
        scope: 'webdav', allowLan, userInitiated: options.userInitiatedLocalNetwork === true, maxBytes,
      }, init?.signal ?? undefined)
      if (res.status >= 300 && res.status < 400) {
        throw new Error(`WebDAV request rejected HTTP ${res.status} redirect to protect credentials`)
      }
      return buildResponseFromCapacitor(res, safeUrl.toString(), maxBytes)
    }

    const res = await runWithTimeout(
      webFetch(safeUrl.toString(), {
        method,
        headers,
        ...(body !== undefined ? { body } : {}),
        redirect: 'error',
        signal: init?.signal,
      }),
      timeoutMs,
      init?.signal ?? undefined,
    )
    if (res.status >= 300 && res.status < 400) {
      throw new Error(`WebDAV request rejected HTTP ${res.status} redirect to protect credentials`)
    }
    const contentLength = Number(res.headers.get('content-length'))
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new Error(`Response body exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit`)
    }
    return res
  }
}

/**
 * Adapter turning `createSelfHostedMobileFetch` into a `WebdavFetchImpl` for `WebdavClient`.
 */
export function createMobileWebdavFetchImpl(options: SelfHostedMobileFetchOptions = {}): WebdavFetchImpl {
  const selfHostedFetch = createSelfHostedMobileFetch(options)
  return async (url, init) => {
    const res = await selfHostedFetch(url, {
      method: init.method,
      headers: init.headers,
      ...(init.body !== undefined ? { body: init.body } : {}),
      redirect: 'error',
      signal: init.signal,
    })
    return {
      ok: res.ok,
      status: res.status,
      text: await res.text(),
      etag: res.headers.get('etag'),
    }
  }
}

export interface StrictHttpsFetchOptions extends TransportOptions {
  /** Explicitly allow https:// RFC1918 LAN self-hosted endpoints (default false). */
  allowLanSelfHosted?: boolean
  localNetworkAccess?: typeof requireMobileLocalNetworkAccess
  isNative?: boolean
  webFetch?: FetchLike
  maxBytes?: number
  timeoutMs?: number
}

const BYOK_MAX_BYTES = 4 * 1024 * 1024
const BYOK_TIMEOUT_MS = 45_000
const FEED_SYNC_MAX_BYTES = 4 * 1024 * 1024
const FEED_SYNC_TIMEOUT_MS = 15_000

/**
 * Strict HTTPS-only SelfHosted FetchLike for BYOK / Ollama / FreshRSS / Miniflux (Stage A3 D5):
 * - Validates every URL with `assertSafeSelfHostedUrl({ allowLan })` (https-only, rejects loopback,
 *   cloud metadata and IPv6 literals; RFC1918 LAN only when `allowLanSelfHosted`).
 * - `disableRedirects: true` / `redirect: 'error'`; hard-throws on ANY HTTP 3xx so credentials never leak.
 * - BYOK uses a 45s ceiling; feed-sync uses 15s.
 */
function createStrictHttpsFetch(options: StrictHttpsFetchOptions = {}): FetchLike {
  const allowLan = options.allowLanSelfHosted === true
  const localNetworkAccess = options.localNetworkAccess ??
    (options.nativeRequest ? undefined : requireMobileLocalNetworkAccess)
  const maxBytes = Math.min(options.maxBytes ?? BYOK_MAX_BYTES, BYOK_MAX_BYTES)
  const timeoutMs = Math.min(options.timeoutMs ?? BYOK_TIMEOUT_MS, BYOK_TIMEOUT_MS)
  const native = options.isNative ?? Capacitor.isNativePlatform()
  const webFetch: FetchLike = options.webFetch ?? ((input, init) => globalThis.fetch(input, init))

  return async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const safeUrl = assertSafeSelfHostedUrl(rawUrl, { allowLan })
    if (isLoopbackHost(safeUrl.hostname)) {
      throw new Error('Mobile own-key / feed-sync rejects loopback addresses; use a public or opted-in LAN https:// endpoint')
    }
    const method = (init?.method ?? 'GET').toUpperCase()
    const headers = normalizeHeaders(init?.headers)
    const body = typeof init?.body === 'string' ? init.body : undefined

    if (native) {
      if (init?.signal?.aborted) throw new Error('Request aborted')
      if (localNetworkAccess && isPrivateLanIpv4(safeUrl.hostname)) {
        // No Android 17 local-network permission prompt is authorized for BYOK or feed sync.
        await localNetworkAccess(safeUrl.hostname, 'other', false)
      }
      const httpOpts: HttpOptions = {
        url: safeUrl.toString(),
        method,
        headers,
        ...(body !== undefined ? { data: body } : {}),
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        disableRedirects: true,
        responseType: 'text',
      }
      const res = await sendNative(options, httpOpts, { scope: 'other', allowLan, userInitiated: false, maxBytes }, init?.signal ?? undefined)
      if (res.status >= 300 && res.status < 400) {
        throw new Error(`Request rejected HTTP ${res.status} redirect to protect credentials`)
      }
      return buildResponseFromCapacitor(res, safeUrl.toString(), maxBytes)
    }

    const res = await runWithTimeout(
      webFetch(safeUrl.toString(), {
        method,
        headers,
        ...(body !== undefined ? { body } : {}),
        redirect: 'error',
        signal: init?.signal,
      }),
      timeoutMs,
      init?.signal ?? undefined,
    )
    if (res.status >= 300 && res.status < 400) {
      throw new Error(`Request rejected HTTP ${res.status} redirect to protect credentials`)
    }
    return res
  }
}

/** BYOK / Ollama FetchLike for structured provider calls (45s ceiling, https-only, zero redirects). */
export function createMobileByokFetch(options: StrictHttpsFetchOptions = {}): FetchLike {
  return createStrictHttpsFetch({ ...options, timeoutMs: Math.min(options.timeoutMs ?? BYOK_TIMEOUT_MS, BYOK_TIMEOUT_MS) })
}

/** FreshRSS / Miniflux FetchLike adapter for `FeedSyncFetchImpl` (15s ceiling, https-only, zero redirects). */
export function createMobileFeedSyncFetchImpl(options: StrictHttpsFetchOptions = {}): FeedSyncFetchImpl {
  const fetchImpl = createStrictHttpsFetch({
    ...options,
    maxBytes: Math.min(options.maxBytes ?? FEED_SYNC_MAX_BYTES, FEED_SYNC_MAX_BYTES),
    timeoutMs: Math.min(options.timeoutMs ?? FEED_SYNC_TIMEOUT_MS, FEED_SYNC_TIMEOUT_MS),
  })
  return async (url, init): Promise<FeedSyncHttpResponse> => {
    const res = await fetchImpl(url, {
      method: init.method,
      headers: init.headers,
      ...(init.body !== undefined ? { body: init.body } : {}),
      redirect: 'error',
      signal: init.signal,
    })
    const text = await res.text()
    return {
      ok: res.ok,
      status: res.status,
      text,
      headers: { get: (name: string) => res.headers.get(name) },
    }
  }
}
