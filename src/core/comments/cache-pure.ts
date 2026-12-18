import { sha1Hex } from '../crypto-hash'

export const COMMENT_CACHE_TTL_MS = 20 * 60 * 1000
export const COMMENT_CACHE_MAX_ENTRIES = 1500

const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'spm',
  'from',
  'vd_source',
  'share_source',
  'share_medium',
  'share_plat',
])

/** 规范化评论缓存目标 URL：小写主机、去 hash/跟踪参数与尾斜杠。 */
export function normalizeCommentTargetUrl(rawUrl: string | URL): string {
  const url = rawUrl instanceof URL ? new URL(rawUrl.toString()) : new URL(String(rawUrl ?? '').trim())
  url.hash = ''
  url.hostname = url.hostname.toLowerCase()
  for (const key of [...url.searchParams.keys()]) {
    const lower = key.toLowerCase()
    if (lower.startsWith('utm_') || TRACKING_PARAMS.has(lower)) url.searchParams.delete(key)
  }
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '')
  return url.toString()
}

export function buildCommentCacheKey(scopeKind: 'article' | 'topic', targetId: string): string {
  return `${scopeKind}:${sha1Hex(targetId)}`
}

export interface CommentCacheEntry<T = unknown> {
  payload: T
  fetchedAt: string
  expiresAt: string
  commentCount: number
}

export interface WriteCommentCacheInput<T = unknown> {
  cacheKey: string
  scopeKind: 'article' | 'topic'
  targetId: string
  payload: T
  commentCount: number
  nowMs?: number
}

/** 跨平台评论缓存适配器（桌面 SQLite / 移动 IndexedDB 各自实现）。 */
export interface CommentCacheAdapter {
  read<T = unknown>(cacheKey: string, nowMs: number): Promise<CommentCacheEntry<T> | null> | CommentCacheEntry<T> | null
  write<T = unknown>(input: WriteCommentCacheInput<T>): Promise<boolean> | boolean
}

/** 同 key 在途请求去重（singleflight）。 */
export function createSingleFlight<T>() {
  const inFlight = new Map<string, Promise<T>>()
  return {
    run(key: string, task: () => Promise<T>): Promise<T> {
      const existing = inFlight.get(key)
      if (existing) return existing
      const promise = task().finally(() => {
        if (inFlight.get(key) === promise) inFlight.delete(key)
      })
      inFlight.set(key, promise)
      return promise
    },
    size(): number {
      return inFlight.size
    },
  }
}
