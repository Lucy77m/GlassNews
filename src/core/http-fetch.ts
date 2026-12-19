import type { SourceErrorKind } from '../contracts/r9'
import { assertSafePublicUrl, safePublicHttpUrl } from './url-safety'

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
  /** 开启后以 redirect:'manual' 最多追 3 跳，每一跳强制执行 assertSafePublicUrl 防 SSRF。 */
  manualRedirectGuard?: boolean
  maxRedirects?: number
  etag?: string
  lastModified?: string
  /** 可选：解析后主机地址守卫（桌面由 dns-guard 注入；核心层保持零 Node 依赖）。每一跳重定向都会调用。 */
  resolveHostGuard?: (url: URL) => Promise<void>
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
const DEFAULT_MAX_REDIRECTS = 3
const RETRY_BACKOFF_MS = [0, 300, 900]
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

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

export function decodeBuffer(buffer: ArrayBuffer, contentType: string): string {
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
    return /仅支持 http|仅支持 https|私有网络|IPv6|凭据|仅允许标准|重定向超过|超过 .* 限制/.test(error.message)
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

export { assertSafePublicUrl, safePublicHttpUrl }

export async function fetchResponseText(
  rawUrl: string,
  options: NetRequestOptions = {},
): Promise<NetTextResponse> {
  const guardUrl = (u: string): URL =>
    options.manualRedirectGuard === false ? safePublicHttpUrl(u) : assertSafePublicUrl(u)

  const initialParsed = guardUrl(rawUrl)
  const fetcher: FetchLike = options.fetchImpl ?? globalThis.fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS
  const schedule = buildRetrySchedule(options.retries)
  const useManualRedirect = options.manualRedirectGuard !== false && options.redirect !== 'error'

  let lastError: unknown = null

  for (const delay of schedule) {
    if (delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay))
    }

    const { signal, cleanup } = combineSignals(timeoutMs, options.signal)
    try {
      let currentUrl = initialParsed
      let response: Response

      if (useManualRedirect) {
        let hops = 0
        while (true) {
          await options.resolveHostGuard?.(currentUrl)
          const requestHeaders = sanitizeChromiumRequestHeaders(currentUrl, {
            'User-Agent': DEFAULT_BROWSER_UA,
            Accept: 'application/json, application/xml, text/xml, text/html, */*;q=0.8',
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
            ...(options.etag ? { 'If-None-Match': options.etag } : {}),
            ...(options.lastModified ? { 'If-Modified-Since': options.lastModified } : {}),
            ...options.headers,
          })
          response = await fetcher(currentUrl.toString(), {
            method: hops === 0 ? (options.method ?? 'GET') : 'GET',
            redirect: 'manual',
            signal,
            headers: requestHeaders,
            ...(hops === 0 && options.body !== undefined ? { body: options.body } : {}),
          })
          if (REDIRECT_STATUSES.has(response.status)) {
            const location = response.headers.get('location')
            if (!location) break
            if (hops >= maxRedirects) {
              throw new Error(`重定向超过 ${maxRedirects} 跳限制`)
            }
            await response.body?.cancel().catch(() => undefined)
            currentUrl = assertSafePublicUrl(new URL(location, currentUrl).toString())
            hops += 1
            continue
          }
          break
        }
      } else {
        await options.resolveHostGuard?.(currentUrl)
        const requestHeaders = sanitizeChromiumRequestHeaders(currentUrl, {
          'User-Agent': DEFAULT_BROWSER_UA,
          Accept: 'application/json, application/xml, text/xml, text/html, */*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          ...(options.etag ? { 'If-None-Match': options.etag } : {}),
          ...(options.lastModified ? { 'If-Modified-Since': options.lastModified } : {}),
          ...options.headers,
        })
        response = await fetcher(currentUrl.toString(), {
          method: options.method ?? 'GET',
          redirect: options.redirect ?? 'follow',
          signal,
          headers: requestHeaders,
          ...(options.body !== undefined ? { body: options.body } : {}),
        })
      }

      const finalUrl = response.url || currentUrl.toString()
      guardUrl(finalUrl)
      if (!useManualRedirect && finalUrl !== currentUrl.toString()) {
        await options.resolveHostGuard?.(new URL(finalUrl))
      }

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
