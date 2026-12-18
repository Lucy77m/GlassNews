import { hashUrl, normalizeArticleUrl, type FetchLike } from '@/core'
import type { MobileRepository } from '@/mobile/storage'
import { readMobileArticle, type ReadMobileArticleInput } from './reader-service'

/** Strict concurrency cap for offline pre-cache packs (Stage A2 D7). */
export const OFFLINE_PACK_MAX_CONCURRENCY = 3

export interface OfflinePackProgress {
  completed: number
  total: number
  cached: number
  skippedCached: number
  loginWall: number
  failed: number
  currentTitle: string
}

export interface OfflinePackResult {
  total: number
  cached: number
  skippedCached: number
  loginWall: number
  failed: number
  aborted: boolean
}

export interface OfflinePackOptions {
  concurrency?: number
  fetchImpl?: FetchLike
  signal?: AbortSignal
  onProgress?: (progress: OfflinePackProgress) => void
}

/**
 * Pre-cache a batch of articles for offline reading with concurrency strictly <= 3.
 * Successfully fetched articles are automatically marked `pinned_offline = 1`
 * so retention cleanup will not evict them.
 */
export async function runMobileOfflinePack(
  repo: MobileRepository,
  items: ReadMobileArticleInput[],
  options: OfflinePackOptions = {},
): Promise<OfflinePackResult> {
  // Deduplicate by normalized URL
  const deduped: ReadMobileArticleInput[] = []
  const seen = new Set<string>()
  for (const item of items) {
    if (!item?.url) continue
    let norm = item.url.trim()
    try {
      norm = normalizeArticleUrl(item.url)
    } catch {
      // keep trimmed
    }
    if (!norm || seen.has(norm)) continue
    seen.add(norm)
    deduped.push(item)
  }

  const total = deduped.length
  if (total === 0) {
    return { total: 0, cached: 0, skippedCached: 0, loginWall: 0, failed: 0, aborted: false }
  }

  const concurrency = Math.max(
    1,
    Math.min(OFFLINE_PACK_MAX_CONCURRENCY, Math.floor(options.concurrency ?? OFFLINE_PACK_MAX_CONCURRENCY)),
  )

  let cursor = 0
  let completed = 0
  let cached = 0
  let skippedCached = 0
  let loginWall = 0
  let failed = 0
  let aborted = false

  const emitProgress = (currentTitle: string) => {
    options.onProgress?.({
      completed,
      total,
      cached,
      skippedCached,
      loginWall,
      failed,
      currentTitle,
    })
  }

  const worker = async () => {
    while (cursor < total) {
      if (options.signal?.aborted) {
        aborted = true
        return
      }
      const index = cursor
      cursor += 1
      const item = deduped[index]!
      const label = item.title || item.url

      try {
        let norm = item.url.trim()
        try {
          norm = normalizeArticleUrl(item.url)
        } catch {
          // keep trimmed
        }
        const urlHash = hashUrl(norm)
        const existing = await repo.getArticleCache(urlHash)
        if (existing && existing.status === 'ready') {
          if (existing.pinned_offline !== 1) {
            await repo.setArticlePinnedOffline(urlHash, true)
          }
          skippedCached += 1
        } else {
          const result = await readMobileArticle(repo, item, {
            fetchImpl: options.fetchImpl,
            signal: options.signal,
          })
          if (result.status === 'ready') {
            await repo.setArticlePinnedOffline(result.urlHash, true)
            cached += 1
          } else if (result.status === 'login_wall') {
            loginWall += 1
          } else {
            failed += 1
          }
        }
      } catch {
        if (options.signal?.aborted) {
          aborted = true
          return
        }
        failed += 1
      } finally {
        completed += 1
        emitProgress(label)
      }
    }
  }

  const runners = Array.from({ length: Math.min(concurrency, total) }, () => worker())
  await Promise.all(runners)

  return {
    total,
    cached,
    skippedCached,
    loginWall,
    failed,
    aborted,
  }
}
