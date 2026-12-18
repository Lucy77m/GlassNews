import type { MobileRepository } from './driver'

export const DEFAULT_RETENTION_DAYS = 14
export const MAX_TRANSLATION_CACHE_ENTRIES = 1_000
export const MAX_EXTERNAL_COMMENT_CACHE_ENTRIES = 500
export const MOBILE_COMMENT_CACHE_TTL_MS = 15 * 60 * 1000

export interface MobileRetentionReport {
  deletedSources: number
  deletedTopics: number
  deletedArticles: number
  deletedTranslations: number
  deletedCommentCaches: number
  deletedOfflineImages: number
  deletedRuleLogs: number
}

/**
 * Clean up expired mobile records while strictly protecting:
 * - bookmarked articles & their source rows
 * - tracked topics & their linked source rows
 * - articles marked pinned_offline = 1
 * - articles that have user highlights/annotations
 * Also prunes expired external_comment_cache entries (15m TTL, LRU <= 500).
 */
export async function runMobileRetentionCleanup(
  repo: MobileRepository,
  retentionDays: number = DEFAULT_RETENTION_DAYS,
  nowMs: number = Date.now(),
): Promise<MobileRetentionReport> {
  const safeDays = Math.max(1, Math.floor(retentionDays))
  const cutoffIso = new Date(nowMs - safeDays * 86_400_000).toISOString()
  const nowIso = new Date(nowMs).toISOString()

  const [
    bookmarks,
    trackings,
    topicLinks,
    sources,
    topics,
    articles,
    translations,
    highlights,
    commentCaches,
    dossierItems,
    offlineImages,
    ruleLogs,
  ] = await Promise.all([
    repo.listBookmarks(),
    repo.listTopicTrackings(),
    repo.listTopicSources(),
    repo.listSources(),
    repo.listTopics(),
    repo.listArticleCache(),
    repo.listTranslationCache(),
    repo.listHighlights(),
    repo.listExternalCommentCache(),
    repo.listDossierItems(),
    repo.listOfflineImageCache(),
    repo.listRuleMatchLogs(),
  ])

  const protectedUrls = new Set<string>()
  const protectedItemKeys = new Set<string>()
  for (const b of bookmarks) {
    protectedUrls.add(b.normalized_url)
    protectedUrls.add(b.url)
    protectedItemKeys.add(b.item_key)
  }
  for (const h of highlights) {
    if (h.normalized_url) protectedUrls.add(h.normalized_url)
    if (h.article_url) protectedUrls.add(h.article_url)
  }
  // Stage A4: pinned offline articles protect their source rows and offline images.
  for (const art of articles) {
    if (art.pinned_offline === 1) {
      protectedUrls.add(art.normalized_url)
      protectedUrls.add(art.url)
    }
  }

  const protectedTopicIds = new Set<string>(trackings.map((t) => t.topic_id))
  for (const b of bookmarks) {
    if (b.topic_id) protectedTopicIds.add(b.topic_id)
  }
  // Stage A3: dossier items reference articles (url/saved) and topics — never expire their素材.
  for (const item of dossierItems) {
    if (item.url) {
      protectedUrls.add(item.url)
      try {
        protectedUrls.add(new URL(item.url).toString())
      } catch {
        // ignore malformed dossier item url
      }
    }
    if (item.item_kind === 'topic' && item.entity_id) {
      protectedTopicIds.add(item.entity_id)
    }
  }

  const protectedSourceIds = new Set<string>()
  for (const link of topicLinks) {
    if (protectedTopicIds.has(link.topic_id)) {
      protectedSourceIds.add(link.source_id)
    }
  }

  const expiredSourceIds: string[] = []
  for (const src of sources) {
    if (src.captured_at >= cutoffIso) continue
    if (protectedSourceIds.has(src.id)) continue
    if (protectedUrls.has(src.normalized_url) || protectedUrls.has(src.url) || protectedItemKeys.has(src.id)) {
      continue
    }
    expiredSourceIds.push(src.id)
  }

  const expiredTopicIds: string[] = []
  for (const topic of topics) {
    if (topic.updated_at >= cutoffIso) continue
    if (protectedTopicIds.has(topic.id)) continue
    expiredTopicIds.push(topic.id)
  }

  const expiredArticleHashes: string[] = []
  for (const art of articles) {
    if (art.pinned_offline === 1) continue
    if (art.fetched_at >= cutoffIso) continue
    if (protectedUrls.has(art.normalized_url) || protectedUrls.has(art.url)) continue
    expiredArticleHashes.push(art.url_hash)
  }

  const expiredTranslationKeys: string[] = []
  if (translations.length > MAX_TRANSLATION_CACHE_ENTRIES) {
    const sorted = [...translations].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    for (const row of sorted.slice(MAX_TRANSLATION_CACHE_ENTRIES)) {
      expiredTranslationKeys.push(row.cache_key)
    }
  }

  const expiredCommentKeys = new Set<string>()
  const survivingComments = []
  for (const row of commentCaches) {
    if (!row.expires_at || row.expires_at <= nowIso) {
      expiredCommentKeys.add(row.cache_key)
    } else {
      survivingComments.push(row)
    }
  }
  if (survivingComments.length > MAX_EXTERNAL_COMMENT_CACHE_ENTRIES) {
    survivingComments.sort((a, b) => b.fetched_at.localeCompare(a.fetched_at))
    for (const row of survivingComments.slice(MAX_EXTERNAL_COMMENT_CACHE_ENTRIES)) {
      expiredCommentKeys.add(row.cache_key)
    }
  }

  // Stage A4: expire unpinned offline images by LRU timestamp unless their article is protected.
  const expiredImageKeys: string[] = []
  for (const image of offlineImages) {
    if (image.pinned === 1) continue
    if (image.article_url && protectedUrls.has(image.article_url)) continue
    const touchedAt = image.last_accessed_at || image.cached_at
    if (!touchedAt || touchedAt < cutoffIso) expiredImageKeys.push(image.cache_key)
  }

  // Stage A4: prune rule match logs older than the retention window.
  const expiredRuleLogCount = ruleLogs.filter((log) => log.matched_at < cutoffIso).length
  const deletedRuleLogs =
    expiredRuleLogCount > 0 ? await repo.deleteRuleMatchLogsBefore(cutoffIso) : 0

  if (expiredSourceIds.length > 0) {
    await repo.deleteSourcesByIds(expiredSourceIds)
  }
  if (expiredTopicIds.length > 0) {
    await repo.deleteTopicsByIds(expiredTopicIds)
  }
  if (expiredArticleHashes.length > 0) {
    await repo.deleteArticleCacheByHashes(expiredArticleHashes)
  }
  if (expiredTranslationKeys.length > 0) {
    await repo.deleteTranslationCacheByKeys(expiredTranslationKeys)
  }
  if (expiredCommentKeys.size > 0) {
    await repo.deleteExternalCommentCacheByKeys(Array.from(expiredCommentKeys))
  }
  if (expiredImageKeys.length > 0) {
    await repo.deleteOfflineImageCacheByKeys(expiredImageKeys)
  }

  return {
    deletedSources: expiredSourceIds.length,
    deletedTopics: expiredTopicIds.length,
    deletedArticles: expiredArticleHashes.length,
    deletedTranslations: expiredTranslationKeys.length,
    deletedCommentCaches: expiredCommentKeys.size,
    deletedOfflineImages: expiredImageKeys.length,
    deletedRuleLogs,
  }
}
