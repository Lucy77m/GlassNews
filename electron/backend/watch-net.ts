import type { FetchLike } from './net-client'
import { assertSafeDiscoveryUrl } from './feed-discovery'

const DEFAULT_TIMEOUT_MS = 8000
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024
const MAX_REDIRECTS = 3

export function isPrivateOrReservedHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!host) return true
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    host.endsWith('.local')
  ) {
    return true
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)) return true
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) return true
  if (/^(?:::ffff:)?(?:127\.|10\.|192\.168\.|169\.254\.)/.test(host)) return true
  return false
}

/**
 * 第三数据源统一 SSRF 护栏：复用 assertSafeDiscoveryUrl（仅 http/https、无凭据），
 * 并额外硬拒绝回环、私网、链路本地、云元数据与保留网段。
 */
export function assertSafeWatchUrl(raw: string): URL {
  const parsed = assertSafeDiscoveryUrl(raw)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅允许 http/https 公网地址')
  }
  if (isPrivateOrReservedHost(parsed.hostname)) {
    throw new Error('为保护本机安全，不能访问回环、私网或云元数据地址')
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    // 明确拒绝常见内网管理端口，避免 DNS rebinding 之外的明显滥用
    const blockedPorts = new Set(['22', '23', '25', '3306', '5432', '6379', '11211', '27017'])
    if (blockedPorts.has(parsed.port)) throw new Error('不允许访问该网络端口')
  }
  return parsed
}

export function assertSafeHttpsPublicUrl(raw: string): URL {
  const parsed = assertSafeWatchUrl(raw)
  if (parsed.protocol !== 'https:') throw new Error('该提供方仅允许 https 公网地址')
  return parsed
}

export async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const lenHeader = response.headers.get('content-length')
  if (lenHeader && Number(lenHeader) > maxBytes) {
    await response.body?.cancel().catch(() => {})
    throw new Error(`响应体超过 ${Math.round(maxBytes / (1024 * 1024))} MB 限制`)
  }
  if (!response.body) {
    const text = await response.text()
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error(`响应体超过 ${Math.round(maxBytes / (1024 * 1024))} MB 限制`)
    }
    return text
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new Error(`响应体超过 ${Math.round(maxBytes / (1024 * 1024))} MB 限制`)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8')
}

export interface SafeFetchTextOptions {
  fetchImpl?: FetchLike
  timeoutMs?: number
  maxBytes?: number
  headers?: Record<string, string>
  method?: 'GET' | 'POST'
  body?: string
  requireHttps?: boolean
}

export interface SafeFetchTextResult {
  finalUrl: string
  status: number
  contentType: string
  text: string
  bytes: number
}

export async function fetchWatchText(
  rawUrl: string,
  options: SafeFetchTextOptions = {},
): Promise<SafeFetchTextResult> {
  const validator = options.requireHttps ? assertSafeHttpsPublicUrl : assertSafeWatchUrl
  let current = validator(rawUrl)
  let fetchImpl = options.fetchImpl
  if (!fetchImpl) {
    const net = await import('./net-client')
    fetchImpl = net.getBackendFetch(current.toString())
  }
  const timeoutMs = Math.min(30_000, Math.max(1000, options.timeoutMs ?? DEFAULT_TIMEOUT_MS))
  const maxBytes = Math.min(5 * 1024 * 1024, Math.max(1024, options.maxBytes ?? DEFAULT_MAX_BYTES))
  const signal = AbortSignal.timeout(timeoutMs)
  let method = options.method ?? 'GET'
  let body = options.body
  let headers: Record<string, string> = {
    accept: 'application/json, application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.1',
    'user-agent': 'GlassNews/0.1.1 (+watch)',
    ...(options.headers ?? {}),
  }

  let response = await fetchImpl(current.toString(), {
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
    redirect: 'manual',
    signal,
  })

  for (let hop = 0; hop < MAX_REDIRECTS; hop += 1) {
    if (response.status < 300 || response.status >= 400) break
    const location = response.headers.get('location')
    if (!location) break
    await response.body?.cancel().catch(() => {})
    if (method === 'POST') {
      throw new Error('POST 请求不允许跟随重定向')
    }
    const next = validator(new URL(location, current).toString())
    if (next.origin !== current.origin) {
      // 跨域跳转后绝不携带任何鉴权 Header
      const sanitized: Record<string, string> = {}
      for (const [key, value] of Object.entries(headers)) {
        if (/^authorization$|^x-subscription-token$|^cookie$|^proxy-authorization$/i.test(key)) continue
        sanitized[key] = value
      }
      headers = sanitized
    }
    current = next
    method = 'GET'
    body = undefined
    response = await fetchImpl(current.toString(), {
      method,
      headers,
      redirect: 'manual',
      signal,
    })
  }

  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => {})
    throw new Error('重定向次数超过限制')
  }
  const text = await readBoundedText(response, maxBytes)
  return {
    finalUrl: current.toString(),
    status: response.status,
    contentType: response.headers.get('content-type') ?? '',
    text,
    bytes: Buffer.byteLength(text, 'utf8'),
  }
}

/** R17 时间诚实：仅接受可解析、非异常未来（>24h）且不早于 1995 年的时间。 */
export function parseSafePublishedDate(raw: unknown, nowMs = Date.now()): string | undefined {
  if (typeof raw !== 'string') return undefined
  const value = raw.trim()
  if (!value) return undefined
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return undefined
  if (ms > nowMs + 24 * 3_600_000) return undefined
  if (ms < Date.UTC(1995, 0, 1)) return undefined
  return new Date(ms).toISOString()
}
