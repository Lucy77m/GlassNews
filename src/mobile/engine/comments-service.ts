import {
  fetchArticleCommentsPure,
  fetchTopicDiscussionsPure,
  normalizeArticleUrl,
  runFreeDirectTranslation,
  sha256Hex,
  type ArticleCommentsRequest,
  type ArticleCommentsResult,
  type CommentCacheAdapter,
  type CommentSourceRecord,
  type CommentSourceStoreAdapter,
  type FetchLike,
  type TopicDiscussionsRequest,
  type TopicDiscussionsResult,
  type WriteCommentCacheInput,
} from '@/core'
import type { TranslationTargetLang } from '@/contracts/translation'
import { createMobileFetch } from '@/mobile/native/http-bridge'
import {
  MAX_EXTERNAL_COMMENT_CACHE_ENTRIES,
  MOBILE_COMMENT_CACHE_TTL_MS,
  type MobileRepository,
  type MobileSourceRow,
} from '@/mobile/storage'

export interface MobileCommentsServiceOptions {
  fetchImpl?: FetchLike
  now?: () => number
  minDomainIntervalMs?: number
}

function sourceRowToCommentRecord(row: MobileSourceRow): CommentSourceRecord {
  return {
    id: row.id,
    url: row.url,
    platform: row.platform,
    sourceLabel: row.source_label,
    externalItemId: row.external_item_id ?? '',
    commentRssUrl: row.comment_rss_url ?? '',
    title: row.title,
  }
}

/**
 * Create a SQLite/IndexedDB-backed CommentCacheAdapter for GlassNews Mobile:
 * - 15-minute TTL (`MOBILE_COMMENT_CACHE_TTL_MS`)
 * - LRU cap <= 500 entries (`MAX_EXTERNAL_COMMENT_CACHE_ENTRIES`)
 * - Strictly never exported to Backup v4 or WebDAV sync.
 */
export function createMobileCommentCacheAdapter(
  repo: MobileRepository,
  ttlMs: number = MOBILE_COMMENT_CACHE_TTL_MS,
  maxEntries: number = MAX_EXTERNAL_COMMENT_CACHE_ENTRIES,
): CommentCacheAdapter {
  return {
    async read<T = unknown>(cacheKey: string, nowMs: number) {
      const row = await repo.getExternalCommentCache(cacheKey)
      if (!row) return null
      const expiresAtMs = Date.parse(row.expires_at)
      if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) {
        await repo.deleteExternalCommentCacheByKeys([cacheKey])
        return null
      }
      try {
        const payload = JSON.parse(row.payload_json) as T
        return {
          payload,
          fetchedAt: row.fetched_at,
          expiresAt: row.expires_at,
          commentCount: row.comment_count,
        }
      } catch {
        await repo.deleteExternalCommentCacheByKeys([cacheKey])
        return null
      }
    },

    async write<T = unknown>(input: WriteCommentCacheInput<T>) {
      const nowMs = input.nowMs ?? Date.now()
      const fetchedAt = new Date(nowMs).toISOString()
      const expiresAt = new Date(nowMs + ttlMs).toISOString()
      await repo.upsertExternalCommentCache({
        cache_key: input.cacheKey,
        scope_kind: input.scopeKind,
        target_id: input.targetId,
        payload_json: JSON.stringify(input.payload),
        comment_count: Math.max(0, Math.floor(input.commentCount ?? 0)),
        fetched_at: fetchedAt,
        expires_at: expiresAt,
      })

      // Enforce LRU <= 500 cap and prune expired entries
      const allRows = await repo.listExternalCommentCache()
      const nowIso = fetchedAt
      const toDelete = new Set<string>()
      const validRows = []
      for (const row of allRows) {
        if (!row.expires_at || row.expires_at <= nowIso) {
          toDelete.add(row.cache_key)
        } else {
          validRows.push(row)
        }
      }
      if (validRows.length > maxEntries) {
        validRows.sort((a, b) => b.fetched_at.localeCompare(a.fetched_at))
        for (const extra of validRows.slice(maxEntries)) {
          toDelete.add(extra.cache_key)
        }
      }
      if (toDelete.size > 0) {
        await repo.deleteExternalCommentCacheByKeys(Array.from(toDelete))
      }
      return true
    },
  }
}

export function createMobileCommentSourceStore(repo: MobileRepository): CommentSourceStoreAdapter {
  return {
    async loadArticleSource(request: ArticleCommentsRequest): Promise<CommentSourceRecord | null> {
      const allSources = await repo.listSources()
      if (request.sourceId) {
        const byId = allSources.find((s) => s.id === request.sourceId)
        if (byId) return sourceRowToCommentRecord(byId)
      }
      if (request.url) {
        let norm = request.url.trim()
        try {
          norm = normalizeArticleUrl(request.url)
        } catch {
          // keep raw
        }
        const byUrl = allSources.find((s) => s.normalized_url === norm || s.url === request.url)
        if (byUrl) return sourceRowToCommentRecord(byUrl)
      }
      return null
    },

    async loadSiblingSources(sourceId: string, primaryUrl: string, limit: number): Promise<CommentSourceRecord[]> {
      const allLinks = await repo.listTopicSources()
      const topicIds = new Set(allLinks.filter((l) => l.source_id === sourceId).map((l) => l.topic_id))
      if (topicIds.size === 0) return []
      const siblingIds = new Set(
        allLinks
          .filter((l) => topicIds.has(l.topic_id) && l.source_id !== sourceId)
          .map((l) => l.source_id),
      )
      if (siblingIds.size === 0) return []
      const allSources = await repo.listSources()
      return allSources
        .filter((s) => siblingIds.has(s.id) && s.url !== primaryUrl)
        .slice(0, Math.max(1, limit))
        .map(sourceRowToCommentRecord)
    },

    async loadTopicInfo(topicId: string): Promise<{ exists: boolean; headline: string }> {
      const topics = await repo.listTopics()
      const found = topics.find((t) => t.id === topicId)
      if (!found) return { exists: false, headline: '' }
      return { exists: true, headline: found.headline }
    },

    async loadTopicSources(topicId: string): Promise<CommentSourceRecord[]> {
      const links = await repo.listTopicSources(topicId)
      if (links.length === 0) return []
      const idSet = new Set(links.map((l) => l.source_id))
      const allSources = await repo.listSources()
      return allSources.filter((s) => idSet.has(s.id)).map(sourceRowToCommentRecord)
    },
  }
}

/**
 * On-demand article comments fetch (triggered ONLY when user explicitly expands comments).
 */
export async function fetchMobileArticleComments(
  repo: MobileRepository,
  request: ArticleCommentsRequest,
  options: MobileCommentsServiceOptions = {},
): Promise<ArticleCommentsResult> {
  const fetchImpl = options.fetchImpl ?? createMobileFetch()
  return fetchArticleCommentsPure(request, {
    fetchImpl,
    cache: createMobileCommentCacheAdapter(repo),
    sourceStore: createMobileCommentSourceStore(repo),
    ...(options.now ? { now: options.now } : {}),
    ...(options.minDomainIntervalMs !== undefined
      ? { minDomainIntervalMs: options.minDomainIntervalMs }
      : {}),
  })
}

/**
 * On-demand topic discussions fetch (triggered ONLY when user explicitly expands discussions).
 */
export async function fetchMobileTopicDiscussions(
  repo: MobileRepository,
  request: TopicDiscussionsRequest,
  options: MobileCommentsServiceOptions = {},
): Promise<TopicDiscussionsResult> {
  const fetchImpl = options.fetchImpl ?? createMobileFetch()
  return fetchTopicDiscussionsPure(request, {
    fetchImpl,
    cache: createMobileCommentCacheAdapter(repo),
    sourceStore: createMobileCommentSourceStore(repo),
    ...(options.now ? { now: options.now } : {}),
    ...(options.minDomainIntervalMs !== undefined
      ? { minDomainIntervalMs: options.minDomainIntervalMs }
      : {}),
  })
}

export interface TranslateCommentResult {
  ok: boolean
  translatedText: string
  engine: string
  fromCache: boolean
  error?: string
}

/**
 * Key-free direct comment translation with local translation_cache reuse.
 */
export async function translateMobileCommentText(
  repo: MobileRepository,
  text: string,
  targetLang: TranslationTargetLang,
  options: { fetchImpl?: FetchLike } = {},
): Promise<TranslateCommentResult> {
  const clean = text.trim()
  if (!clean) {
    return { ok: true, translatedText: '', engine: 'none', fromCache: false }
  }
  const cacheKey = `cmt:${targetLang}:${sha256Hex(clean).slice(0, 24)}`
  const cached = await repo.getTranslationCache(cacheKey)
  if (cached && cached.translated_text) {
    return {
      ok: true,
      translatedText: cached.translated_text,
      engine: 'cache',
      fromCache: true,
    }
  }

  const settings = await repo.getSettings()
  const fetchImpl = options.fetchImpl ?? createMobileFetch()
  const res = await runFreeDirectTranslation(
    {
      targetLang,
      glossary: [],
      networkMode: settings.networkMode,
      units: [{ unitId: 'comment-0', text: clean, fieldKind: 'paragraph' }],
    },
    { fetchImpl },
  )
  if (res.ok) {
    const translated = res.items[0]?.translatedText?.trim() ?? ''
    if (translated) {
      await repo.upsertTranslationCache({
        cache_key: cacheKey,
        target_lang: targetLang,
        engine: res.engineLabel,
        translated_text: translated,
        updated_at: new Date().toISOString(),
      })
      return {
        ok: true,
        translatedText: translated,
        engine: res.engineLabel,
        fromCache: false,
      }
    }
    return {
      ok: false,
      translatedText: '',
      engine: 'none',
      fromCache: false,
      error: 'Comment translation returned empty result',
    }
  }

  return {
    ok: false,
    translatedText: '',
    engine: 'none',
    fromCache: false,
    error: res.message || 'Comment translation failed',
  }
}
