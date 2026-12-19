import { hashUrl, normalizeArticleUrl } from '@/core'
import { queueFeedSyncOutboxForLocalUrl } from './feed-sync-service'
import { forgetManualAdd, rememberManualAdd } from './manual-readd-proof'
import type {
  MobileArticleCacheRow,
  MobileBookmarkRow,
  MobileRepository,
  MobileSourceRow,
  MobileTopicRow,
  MobileTopicTrackingRow,
} from '@/mobile/storage'

export interface ToggleBookmarkInput {
  itemKey: string
  url: string
  title: string
  platform: string
  topicId?: string | null
  excerpt?: string
}

export interface MobileSearchResults {
  topics: MobileTopicRow[]
  sources: MobileSourceRow[]
  articles: MobileArticleCacheRow[]
}

export async function toggleBookmark(
  repo: MobileRepository,
  input: ToggleBookmarkInput,
): Promise<{ bookmarked: boolean }> {
  let normalizedUrl = input.url
  try {
    normalizedUrl = normalizeArticleUrl(input.url)
  } catch {
    normalizedUrl = input.url.trim()
  }
  const existing = (await repo.listBookmarks()).find(
    (b) => b.item_key === input.itemKey || (normalizedUrl && b.normalized_url === normalizedUrl),
  )
  const nowIso = new Date().toISOString()
  if (existing) {
    const deviceId = await repo.getOrCreateDeviceId()
    await repo.withAtomicWrite(async tx => {
      await forgetManualAdd(tx, 'bookmark', existing.item_key)
      await tx.deleteBookmark(existing.item_key)
      await tx.recordTombstone({ entity_kind: 'bookmark', entity_id: existing.item_key, deleted_at: nowIso, device_id: deviceId })
    })
    await queueFeedSyncOutboxForLocalUrl(repo, existing.normalized_url || normalizedUrl, 'star', false).catch(() => {})
    return { bookmarked: false }
  }

  const canonicalKey = input.itemKey || normalizedUrl
  const row: MobileBookmarkRow = {
    item_key: canonicalKey,
    url: input.url,
    normalized_url: normalizedUrl,
    title: input.title,
    platform: input.platform,
    topic_id: input.topicId ?? null,
    excerpt: input.excerpt ?? '',
    created_at: nowIso,
    updated_at: nowIso,
  }
  const removed = (await repo.listTombstones()).find(t => t.entity_kind === 'bookmark' && t.entity_id === canonicalKey)
  if (removed && (!removed.device_id || removed.device_id === 'unknown' || !(Date.parse(nowIso) > Date.parse(removed.deleted_at)))) return { bookmarked: false }
  if (removed) await repo.getOrCreateDeviceId()
  await repo.withAtomicWrite(async tx => {
    await rememberManualAdd(tx, 'bookmark', canonicalKey, removed, nowIso)
    await tx.upsertBookmark(row)
    await tx.clearTombstone('bookmark', canonicalKey)
  })
  await queueFeedSyncOutboxForLocalUrl(repo, normalizedUrl, 'star', true).catch(() => {})
  return { bookmarked: true }
}

export async function toggleTopicTracking(
  repo: MobileRepository,
  topicId: string,
  headline: string,
): Promise<{ tracked: boolean }> {
  const existing = (await repo.listTopicTrackings()).find((t) => t.topic_id === topicId)
  const nowIso = new Date().toISOString()
  if (existing) {
    const deviceId = await repo.getOrCreateDeviceId()
    await repo.withAtomicWrite(async tx => {
      await forgetManualAdd(tx, 'tracking', topicId)
      await tx.deleteTopicTracking(topicId)
      await tx.recordTombstone({ entity_kind: 'tracking', entity_id: topicId, deleted_at: nowIso, device_id: deviceId })
    })
    return { tracked: false }
  }

  const row: MobileTopicTrackingRow = {
    topic_id: topicId,
    headline,
    status: 'tracking',
    pinned: 0,
    updated_at: nowIso,
  }
  const removed = (await repo.listTombstones()).find(t => t.entity_kind === 'tracking' && t.entity_id === topicId)
  if (removed && (!removed.device_id || removed.device_id === 'unknown' || !(Date.parse(nowIso) > Date.parse(removed.deleted_at)))) return { tracked: false }
  if (removed) await repo.getOrCreateDeviceId()
  await repo.withAtomicWrite(async tx => {
    await rememberManualAdd(tx, 'tracking', topicId, removed, nowIso)
    await tx.upsertTopicTracking(row)
    await tx.clearTombstone('tracking', topicId)
  })
  return { tracked: true }
}

export async function toggleTopicPin(
  repo: MobileRepository,
  topicId: string,
): Promise<{ pinned: boolean }> {
  const existing = (await repo.listTopicTrackings()).find((t) => t.topic_id === topicId)
  if (!existing) return { pinned: false }
  const nextPinned = existing.pinned === 1 ? 0 : 1
  await repo.upsertTopicTracking({
    ...existing,
    pinned: nextPinned,
    updated_at: new Date().toISOString(),
  })
  return { pinned: nextPinned === 1 }
}

export async function markItemRead(repo: MobileRepository, itemKey: string): Promise<void> {
  await repo.markRead(itemKey, new Date().toISOString())
  await repo.clearTombstone('read_item', itemKey)
  await queueFeedSyncOutboxForLocalUrl(repo, itemKey, 'read', true).catch(() => {})
}

export async function unmarkItemRead(repo: MobileRepository, itemKey: string): Promise<void> {
  const deviceId = await repo.getOrCreateDeviceId()
  await repo.unmarkRead(itemKey)
  await queueFeedSyncOutboxForLocalUrl(repo, itemKey, 'read', false).catch(() => {})
  await repo.recordTombstone({
    entity_kind: 'read_item',
    entity_id: itemKey,
    deleted_at: new Date().toISOString(),
    device_id: deviceId,
  })
}

export async function toggleOfflinePin(repo: MobileRepository, url: string): Promise<{ pinned: boolean }> {
  const urlHash = hashUrl(normalizeArticleUrl(url))
  const existing = await repo.getArticleCache(urlHash)
  if (!existing) return { pinned: false }
  const nextPinned = existing.pinned_offline !== 1
  await repo.setArticlePinnedOffline(urlHash, nextPinned)
  return { pinned: nextPinned }
}

export async function searchMobileLocal(
  repo: MobileRepository,
  rawQuery: string,
  limit = 30,
): Promise<MobileSearchResults> {
  const query = rawQuery.trim().toLowerCase()
  if (!query) {
    return { topics: [], sources: [], articles: [] }
  }

  const [allTopics, allSources, allArticles] = await Promise.all([
    repo.listTopics(),
    repo.listSources(),
    repo.listArticleCache(),
  ])

  const topics = allTopics
    .filter((t) => `${t.headline} ${t.neutral_summary}`.toLowerCase().includes(query))
    .slice(0, limit)

  const sources = allSources
    .filter((s) => `${s.title} ${s.excerpt} ${s.source_label}`.toLowerCase().includes(query))
    .slice(0, limit)

  const articles = allArticles
    .filter((a) => `${a.title} ${a.plain_text} ${a.excerpt}`.toLowerCase().includes(query))
    .slice(0, limit)

  return { topics, sources, articles }
}
