import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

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
  return `${scopeKind}:${createHash('sha1').update(targetId).digest('hex')}`
}

export interface CommentCacheEntry<T = unknown> {
  payload: T
  fetchedAt: string
  expiresAt: string
  commentCount: number
}

export function readCommentCache<T = unknown>(
  db: DatabaseSync,
  cacheKey: string,
  nowMs = Date.now(),
): CommentCacheEntry<T> | null {
  try {
    const row = db
      .prepare(
        `SELECT cache_key, scope_kind, target_id, payload_json, comment_count, fetched_at, expires_at
         FROM external_comment_cache WHERE cache_key = ?`,
      )
      .get(cacheKey) as Record<string, unknown> | undefined
    if (!row) return null
    const expiresAt = String(row.expires_at ?? '')
    const expiresMs = Date.parse(expiresAt)
    if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
      try {
        db.prepare('DELETE FROM external_comment_cache WHERE cache_key = ?').run(cacheKey)
      } catch {
        /* ignore */
      }
      return null
    }
    const payloadJson = String(row.payload_json ?? '')
    if (!payloadJson) return null
    const payload = JSON.parse(payloadJson) as T
    return {
      payload,
      fetchedAt: String(row.fetched_at ?? ''),
      expiresAt,
      commentCount: Number(row.comment_count ?? 0),
    }
  } catch {
    return null
  }
}

export interface WriteCommentCacheInput<T = unknown> {
  cacheKey: string
  scopeKind: 'article' | 'topic'
  targetId: string
  payload: T
  commentCount: number
  nowMs?: number
}

import { storage, reportFault } from '../../stability/storage-fault'
export function writeCommentCache<T = unknown>(db: DatabaseSync, input: WriteCommentCacheInput<T>): boolean {
  if (storage.fault) return false
  const nowMs = input.nowMs ?? Date.now()
  try {
    const fetchedAt = new Date(nowMs).toISOString()
    const expiresAt = new Date(nowMs + COMMENT_CACHE_TTL_MS).toISOString()
    db.prepare(
      `INSERT INTO external_comment_cache (
        cache_key, scope_kind, target_id, payload_json, comment_count, fetched_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(cache_key) DO UPDATE SET
        scope_kind = excluded.scope_kind,
        target_id = excluded.target_id,
        payload_json = excluded.payload_json,
        comment_count = excluded.comment_count,
        fetched_at = excluded.fetched_at,
        expires_at = excluded.expires_at`,
    ).run(
      input.cacheKey,
      input.scopeKind,
      input.targetId,
      JSON.stringify(input.payload),
      Math.max(0, Math.round(input.commentCount)),
      fetchedAt,
      expiresAt,
    )
    pruneCommentCache(db, nowMs)
    return true
  } catch (error) {
    reportFault(error)
    return false
  }
}

/** 清理过期缓存并执行 LRU ≤ 1,500 上限（按 fetched_at 最新保留）。 */
export function pruneCommentCache(db: DatabaseSync, nowMs = Date.now()): number {
  let deleted = 0
  try {
    deleted += Number(
      db
        .prepare('DELETE FROM external_comment_cache WHERE expires_at <= ?')
        .run(new Date(nowMs).toISOString()).changes,
    )
    deleted += Number(
      db
        .prepare(
          `DELETE FROM external_comment_cache WHERE cache_key NOT IN (
             SELECT cache_key FROM external_comment_cache
             ORDER BY fetched_at DESC, cache_key DESC LIMIT ${COMMENT_CACHE_MAX_ENTRIES}
           )`,
        )
        .run().changes,
    )
  } catch {
    /* ignore */
  }
  return deleted
}

export function countCommentCache(db: DatabaseSync): number {
  try {
    const row = db.prepare('SELECT COUNT(*) AS n FROM external_comment_cache').get() as
      | Record<string, unknown>
      | undefined
    return Number(row?.n ?? 0)
  } catch {
    return 0
  }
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
