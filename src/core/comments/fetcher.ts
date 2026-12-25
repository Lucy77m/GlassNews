import type { FetchLike } from '../http-fetch'
import { fetchWatchText, type SafeFetchTextOptions, type SafeFetchTextResult } from '../watch-net-pure'
import { createSingleFlight } from './cache-pure'
import { assertSafePublicCommentUrl } from './sanitize'
import type { CommentFetchRequestOptions, CommentFetchResponse, CommentHttpClient } from './types'

export const COMMENT_FETCH_TIMEOUT_MS = 8000
export const COMMENT_FETCH_MAX_BYTES = 1_572_864 // 1.5 MB
export const COMMENT_DOMAIN_MIN_INTERVAL_MS = 800

export class CommentHttpError extends Error {
  readonly status: number

  constructor(status: number, message = `评论接口返回状态 ${status}`) {
    super(message)
    this.name = 'CommentHttpError'
    this.status = status
  }
}

export type CommentFetchTextImpl = (
  rawUrl: string,
  options?: SafeFetchTextOptions,
) => Promise<SafeFetchTextResult>

export interface CommentHttpClientOptions {
  fetchImpl?: FetchLike
  /** 可选底层安全文本抓取实现（桌面端可注入带系统代理的 watch-net 实现）。 */
  fetchTextImpl?: CommentFetchTextImpl
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  minDomainIntervalMs?: number
  defaultTimeoutMs?: number
  defaultMaxBytes?: number
}

/**
 * R22 评论抓取统一出口（纯 TS）：
 * - 所有请求（含每一跳重定向）经 SSRF 公网护栏，`redirect: 'manual'` ≤ 3 跳，≤ 1.5 MB / ≤ 8s；
 * - 单域 800ms 限流（同域请求排队，避免瞬时刷接口）；
 * - 同 URL/方法/请求体在途请求 singleflight 去重；
 * - 跨域重定向由 fetchWatchText 自动剥离 Authorization/Cookie 等鉴权头。
 */
export function createCommentHttpClient(options: CommentHttpClientOptions = {}): CommentHttpClient {
  const now = options.now ?? (() => Date.now())
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const fetchText = options.fetchTextImpl ?? fetchWatchText
  const minInterval = Math.max(0, options.minDomainIntervalMs ?? COMMENT_DOMAIN_MIN_INTERVAL_MS)
  const timeoutMs = Math.min(COMMENT_FETCH_TIMEOUT_MS, Math.max(1000, options.defaultTimeoutMs ?? COMMENT_FETCH_TIMEOUT_MS))
  const maxBytes = Math.min(COMMENT_FETCH_MAX_BYTES, Math.max(1024, options.defaultMaxBytes ?? COMMENT_FETCH_MAX_BYTES))
  const lastRequestAt = new Map<string, number>()
  const domainQueues = new Map<string, Promise<void>>()
  const flights = createSingleFlight<CommentFetchResponse>()

  const waitForDomain = async (host: string): Promise<void> => {
    const previous = domainQueues.get(host) ?? Promise.resolve()
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const tail = previous.then(() => gate)
    domainQueues.set(host, tail)
    await previous
    try {
      const current = now()
      const last = lastRequestAt.get(host)
      if (last !== undefined) {
        const wait = minInterval - (current - last)
        if (wait > 0) {
          await sleep(wait)
          lastRequestAt.set(host, Math.max(now(), last + minInterval))
        } else {
          lastRequestAt.set(host, current)
        }
      } else {
        lastRequestAt.set(host, current)
      }
    } finally {
      release()
      if (domainQueues.get(host) === tail) domainQueues.delete(host)
    }
  }

  const requestText = (
    rawUrl: string,
    requestOptions: CommentFetchRequestOptions = {},
  ): Promise<CommentFetchResponse> => {
    const target = assertSafePublicCommentUrl(rawUrl)
    const method = requestOptions.method ?? 'GET'
    const headerKey = Object.keys(requestOptions.headers ?? {})
      .sort()
      .map((key) => `${key.toLowerCase()}=${requestOptions.headers?.[key] ?? ''}`)
      .join('&')
    const flightKey = `${method}|${target.toString()}|${requestOptions.body ?? ''}|${headerKey}`
    return flights.run(flightKey, async () => {
      await waitForDomain(target.hostname.toLowerCase())
      const limitTimeout = Math.min(
        timeoutMs,
        Math.max(1000, requestOptions.timeoutMs ?? timeoutMs),
      )
      const limitBytes = Math.min(
        maxBytes,
        Math.max(1024, requestOptions.maxBytes ?? maxBytes),
      )
      const response = await fetchText(target.toString(), {
        fetchImpl: options.fetchImpl,
        timeoutMs: limitTimeout,
        maxBytes: limitBytes,
        method,
        validateUrl: assertSafePublicCommentUrl,
        ...(requestOptions.body !== undefined ? { body: requestOptions.body } : {}),
        headers: {
          accept: 'application/json, application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.8',
          'user-agent': 'GlassNews/0.1.2 (+comments)',
          ...(requestOptions.headers ?? {}),
        },
      })
      if (response.status >= 400) {
        throw new CommentHttpError(response.status)
      }
      return {
        finalUrl: response.finalUrl,
        status: response.status,
        contentType: response.contentType,
        text: response.text,
        bytes: response.bytes,
      }
    })
  }

  const requestJson = async <T = unknown>(
    rawUrl: string,
    requestOptions: CommentFetchRequestOptions = {},
  ): Promise<T> => {
    const response = await requestText(rawUrl, requestOptions)
    try {
      return JSON.parse(response.text.trim()) as T
    } catch {
      throw new Error('评论接口响应无法解析为 JSON')
    }
  }

  return { requestText, requestJson }
}
