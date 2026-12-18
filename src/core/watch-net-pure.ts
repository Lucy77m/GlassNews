import type { FetchLike } from './http-fetch'
import { isPrivateOrReservedHost } from './url-safety'

export { isPrivateOrReservedHost }

const DEFAULT_TIMEOUT_MS = 8000
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024
const MAX_REDIRECTS = 3

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder('utf-8')

function utf8ByteLength(text: string): number {
  return textEncoder.encode(text).byteLength
}

function concatUint8Arrays(chunks: Uint8Array[], totalBytes: number): Uint8Array {
  const merged = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

/**
 * 纯 TS 统一公网 SSRF 护栏：仅允许 http/https、无内嵌凭据，
 * 并硬拒绝回环、私网、链路本地、云元数据、IPv6 字面量与非标准端口（80/443）。
 */
export function assertSafeWatchUrl(raw: string): URL {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) throw new Error('地址不能为空')
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('地址格式无效')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅允许 http/https 公网地址')
  }
  if (parsed.username || parsed.password) {
    throw new Error('不允许在地址中携带凭据')
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!host) throw new Error('缺少主机名')
  if (host.includes(':')) throw new Error('禁止访问 IPv6 字面量地址')
  if (
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host === '0.0.0.0' ||
    isPrivateOrReservedHost(host)
  ) {
    throw new Error('为保护本机安全，不能访问回环、私网或云元数据地址')
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new Error('公网抓取仅允许标准 HTTP(S) 端口（80/443）')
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
    if (utf8ByteLength(text) > maxBytes) {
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
  return textDecoder.decode(concatUint8Arrays(chunks, total))
}

export interface SafeFetchTextOptions {
  fetchImpl?: FetchLike
  timeoutMs?: number
  maxBytes?: number
  headers?: Record<string, string>
  method?: 'GET' | 'POST'
  body?: string
  requireHttps?: boolean
  /** 自定义逐跳 URL 校验器（初始地址与每一跳重定向均调用），供评论等更严格的 SSRF 护栏使用。 */
  validateUrl?: (raw: string) => URL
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
  const validator = options.validateUrl ?? (options.requireHttps ? assertSafeHttpsPublicUrl : assertSafeWatchUrl)
  let current = validator(rawUrl)
  const fetchImpl: FetchLike = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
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
    bytes: utf8ByteLength(text),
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
