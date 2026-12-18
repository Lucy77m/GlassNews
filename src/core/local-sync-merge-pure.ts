import type {
  LocalSyncEncryptedEnvelope,
  LocalSyncEntityKind,
  LocalSyncEntityRecord,
  LocalSyncEnvelope,
  LocalSyncMergeStats,
  LocalSyncTombstone,
} from '../contracts/r21'
import type { SavedArticleItem, TopicTracking, TopicTrackingStatus } from '../contracts/workspace'
import { decryptSyncPayloadAsync, isEncryptedSyncEnvelope } from './sync-crypto-pure'

export const SYNCABLE_ENTITY_KINDS: readonly LocalSyncEntityKind[] = [
  'bookmark',
  'tracking',
  'highlight',
  'read_state',
  'dossier',
  'dossier_item',
  'dossier_draft',
  'web_watch',
  'search_watch',
  'feed_group',
  'feed_group_member',
  'audio_state',
  'smart_channel',
  'automation_rule',
  'settings_subset',
]

export const SYNCABLE_KIND_SET = new Set<string>(SYNCABLE_ENTITY_KINDS)

const FORBIDDEN_PAYLOAD_KEY = /(api[-_]?key|secret|token|password|passwd|passphrase|cookie|credential|authorization)/i

function entityKey(kind: string, id: string): string {
  return `${kind}\u0000${id}`
}

function timeValue(iso: string | undefined): number {
  const parsed = Date.parse(String(iso ?? ''))
  return Number.isFinite(parsed) ? parsed : 0
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const rec = value as Record<string, unknown>
  const keys = Object.keys(rec).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(rec[k])}`).join(',')}}`
}

export function sanitizeSyncPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(payload ?? {})) {
    if (FORBIDDEN_PAYLOAD_KEY.test(key)) continue
    if (typeof value === 'string' && /^(Bearer\s+|Basic\s+|GoogleLogin\s+auth=|sk-|tvly-|ghp_)/i.test(value.trim())) continue
    out[key] = value
  }
  return out
}

export function normalizeSyncEntity(raw: LocalSyncEntityRecord): LocalSyncEntityRecord | null {
  if (!raw || typeof raw !== 'object') return null
  if (!SYNCABLE_KIND_SET.has(String(raw.kind))) return null
  const id = String(raw.id ?? '').trim()
  if (!id) return null
  return {
    kind: raw.kind,
    id,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : '1970-01-01T00:00:00.000Z',
    ...(raw.deletedAt ? { deletedAt: raw.deletedAt } : {}),
    deviceId: typeof raw.deviceId === 'string' && raw.deviceId ? raw.deviceId : 'unknown',
    payload: sanitizeSyncPayload(raw.payload && typeof raw.payload === 'object' ? raw.payload : {}),
  }
}

export function normalizeSyncTombstone(raw: LocalSyncTombstone): LocalSyncTombstone | null {
  if (!raw || typeof raw !== 'object') return null
  if (!SYNCABLE_KIND_SET.has(String(raw.kind))) return null
  const id = String(raw.id ?? '').trim()
  if (!id) return null
  return {
    kind: raw.kind,
    id,
    deletedAt: typeof raw.deletedAt === 'string' && raw.deletedAt ? raw.deletedAt : '1970-01-01T00:00:00.000Z',
    deviceId: typeof raw.deviceId === 'string' && raw.deviceId ? raw.deviceId : 'unknown',
  }
}

function compareVersions(a: { updatedAt: string; deviceId: string }, b: { updatedAt: string; deviceId: string }): number {
  const ta = timeValue(a.updatedAt)
  const tb = timeValue(b.updatedAt)
  if (ta !== tb) return ta - tb
  if (a.deviceId !== b.deviceId) return a.deviceId < b.deviceId ? -1 : 1
  return 0
}

/**
 * 确定性 Local-First 合并：字段级 LWW + 删除墓碑（删除不可复活），同时间戳按 deviceId 决胜。
 * 纯函数，无 IO，桌面端与移动端共享。
 */
export function mergeLocalSyncEnvelope(
  local: LocalSyncEnvelope,
  remote: LocalSyncEnvelope,
): { merged: LocalSyncEnvelope; stats: LocalSyncMergeStats } {
  const localEntities = Array.isArray(local.entities) ? local.entities : []
  const remoteEntities = Array.isArray(remote.entities) ? remote.entities : []
  const localTombstones = Array.isArray(local.tombstones) ? local.tombstones : []
  const remoteTombstones = Array.isArray(remote.tombstones) ? remote.tombstones : []

  const tombstones = new Map<string, LocalSyncTombstone>()
  for (const raw of [...localTombstones, ...remoteTombstones]) {
    const t = normalizeSyncTombstone(raw)
    if (!t) continue
    const key = entityKey(t.kind, t.id)
    const existing = tombstones.get(key)
    if (!existing) {
      tombstones.set(key, t)
      continue
    }
    const ta = timeValue(t.deletedAt)
    const tb = timeValue(existing.deletedAt)
    if (ta > tb || (ta === tb && t.deviceId > existing.deviceId)) tombstones.set(key, t)
  }

  const entityMap = new Map<string, LocalSyncEntityRecord>()
  for (const raw of localEntities) {
    const e = normalizeSyncEntity(raw)
    if (!e) continue
    entityMap.set(entityKey(e.kind, e.id), e)
  }
  const localCount = entityMap.size

  let localWins = 0
  let remoteWins = 0
  let revivedBlocked = 0
  const remoteKeySet = new Set<string>()
  for (const raw of remoteEntities) {
    const incoming = normalizeSyncEntity(raw)
    if (!incoming) continue
    const key = entityKey(incoming.kind, incoming.id)
    remoteKeySet.add(key)
    const existing = entityMap.get(key)
    if (!existing) {
      entityMap.set(key, incoming)
      remoteWins += 1
      continue
    }
    const cmp = compareVersions(incoming, existing)
    if (cmp !== 0) {
      const winner = cmp > 0 ? incoming : existing
      const loser = cmp > 0 ? existing : incoming
      const mergedPayload: Record<string, unknown> = { ...loser.payload }
      for (const [field, value] of Object.entries(winner.payload)) {
        if (value !== undefined) mergedPayload[field] = value
      }
      entityMap.set(key, { ...winner, payload: mergedPayload })
      if (cmp > 0) remoteWins += 1
      else localWins += 1
    } else {
      const mergedPayload: Record<string, unknown> = {}
      const fields = new Set([...Object.keys(existing.payload), ...Object.keys(incoming.payload)])
      for (const field of Array.from(fields).sort()) {
        const a = existing.payload[field]
        const b = incoming.payload[field]
        if (a === undefined) mergedPayload[field] = b
        else if (b === undefined) mergedPayload[field] = a
        else mergedPayload[field] = stableStringify(a) >= stableStringify(b) ? a : b
      }
      entityMap.set(key, { ...existing, payload: mergedPayload })
      localWins += 1
    }
  }

  // 删除墓碑不可复活：墓碑优先于任何实体版本
  const mergedEntities: LocalSyncEntityRecord[] = []
  for (const [key, entity] of entityMap) {
    const tombstone = tombstones.get(key)
    if (tombstone) {
      revivedBlocked += 1
      continue
    }
    mergedEntities.push(entity)
  }
  mergedEntities.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })

  const mergedTombstones = Array.from(tombstones.values()).sort((a, b) => {
    if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })

  return {
    merged: {
      schema: 1,
      deviceId: local.deviceId || remote.deviceId || 'merged',
      exportedAt: new Date(Math.max(timeValue(local.exportedAt), timeValue(remote.exportedAt)) || Date.now()).toISOString(),
      entities: mergedEntities,
      tombstones: mergedTombstones,
    },
    stats: {
      localEntities: localCount,
      remoteEntities: remoteKeySet.size,
      mergedEntities: mergedEntities.length,
      localWins,
      remoteWins,
      tombstones: mergedTombstones.length,
      revivedBlocked,
    },
  }
}

export function mergeManyLocalSyncEnvelopes(
  base: LocalSyncEnvelope,
  remotes: LocalSyncEnvelope[],
): { merged: LocalSyncEnvelope; stats: LocalSyncMergeStats } {
  let current = base
  let totals: LocalSyncMergeStats = {
    localEntities: base.entities.length,
    remoteEntities: 0,
    mergedEntities: base.entities.length,
    localWins: 0,
    remoteWins: 0,
    tombstones: base.tombstones.length,
    revivedBlocked: 0,
  }
  for (const remote of remotes) {
    const result = mergeLocalSyncEnvelope(current, remote)
    current = result.merged
    totals = {
      localEntities: totals.localEntities,
      remoteEntities: totals.remoteEntities + result.stats.remoteEntities,
      mergedEntities: result.stats.mergedEntities,
      localWins: totals.localWins + result.stats.localWins,
      remoteWins: totals.remoteWins + result.stats.remoteWins,
      tombstones: result.stats.tombstones,
      revivedBlocked: totals.revivedBlocked + result.stats.revivedBlocked,
    }
  }
  return { merged: current, stats: totals }
}

export async function decodeRemoteSyncFileAsync(
  raw: string,
  passphrase?: string | null,
): Promise<{ ok: true; envelope: LocalSyncEnvelope } | { ok: false; error: string; needsPassphrase?: boolean }> {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, error: '同步文件不是有效的 JSON' }
  }
  if (isEncryptedSyncEnvelope(parsed)) {
    if (!passphrase) return { ok: false, error: '同步文件已加密，需要配置同步口令', needsPassphrase: true }
    try {
      const envelope = await decryptSyncPayloadAsync(parsed as LocalSyncEncryptedEnvelope, passphrase)
      return { ok: true, envelope }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '同步包解密失败' }
    }
  }
  const rec = parsed as Partial<LocalSyncEnvelope> | null
  if (!rec || rec.schema !== 1 || !Array.isArray(rec.entities) || !Array.isArray(rec.tombstones)) {
    return { ok: false, error: '同步文件结构无效' }
  }
  return { ok: true, envelope: rec as LocalSyncEnvelope }
}

/* ------------------------------------------------------------------ */
/* Workspace (bookmark & tracking) <-> LocalSyncEntityRecord interop   */
/* ------------------------------------------------------------------ */

export interface SyncableWorkspaceSlice {
  savedArticles?: SavedArticleItem[]
  trackings?: Record<string, TopicTracking>
}

const TRACKING_STATUS_SET = new Set<TopicTrackingStatus>(['untracked', 'watching', 'paused', 'resolved', 'closed'])

export function bookmarkToSyncEntity(
  item: SavedArticleItem,
  deviceId: string,
  fallbackIso: string,
): LocalSyncEntityRecord | null {
  const id = String(item?.id ?? '').trim()
  if (!id) return null
  const updatedAt = item.readAt || item.savedAt || fallbackIso
  return {
    kind: 'bookmark',
    id,
    updatedAt,
    deviceId: deviceId || 'local-device',
    payload: sanitizeSyncPayload({
      url: String(item.url ?? ''),
      title: String(item.title ?? ''),
      excerpt: String(item.excerpt ?? ''),
      platform: String(item.platform ?? ''),
      publishedAt: String(item.publishedAt ?? ''),
      savedAt: String(item.savedAt ?? fallbackIso),
      ...(item.sourceLabel ? { sourceLabel: item.sourceLabel } : {}),
      ...(item.clusterId ? { clusterId: item.clusterId } : {}),
      ...(item.readAt ? { readAt: item.readAt } : {}),
      ...(Array.isArray(item.tags) ? { tags: item.tags.filter((t): t is string => typeof t === 'string') } : {}),
      ...(typeof item.note === 'string' && item.note ? { note: item.note } : {}),
    }),
  }
}

export function syncEntityToBookmark(entity: LocalSyncEntityRecord, fallbackIso: string): SavedArticleItem | null {
  if (entity.kind !== 'bookmark' || !entity.id) return null
  const p = entity.payload ?? {}
  const url = String(p.url ?? '').trim()
  if (!url) return null
  const tags = Array.isArray(p.tags)
    ? p.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : undefined
  return {
    id: entity.id,
    url,
    title: String(p.title ?? url),
    excerpt: String(p.excerpt ?? ''),
    platform: (String(p.platform ?? 'rss') || 'rss') as SavedArticleItem['platform'],
    publishedAt: String(p.publishedAt ?? ''),
    savedAt: String(p.savedAt ?? entity.updatedAt ?? fallbackIso),
    ...(typeof p.sourceLabel === 'string' && p.sourceLabel ? { sourceLabel: p.sourceLabel } : {}),
    ...(typeof p.clusterId === 'string' && p.clusterId ? { clusterId: p.clusterId } : {}),
    ...(typeof p.readAt === 'string' && p.readAt ? { readAt: p.readAt } : {}),
    ...(tags && tags.length > 0 ? { tags } : {}),
    ...(typeof p.note === 'string' && p.note ? { note: p.note } : {}),
  }
}

export function trackingToSyncEntity(
  tracking: TopicTracking,
  deviceId: string,
  fallbackIso: string,
): LocalSyncEntityRecord | null {
  const topicId = String(tracking?.topicId ?? '').trim()
  if (!topicId) return null
  const updatedAt = tracking.lastChangedAt || tracking.lastSeenAt || tracking.resolvedAt || tracking.createdAt || fallbackIso
  return {
    kind: 'tracking',
    id: topicId,
    updatedAt,
    deviceId: deviceId || 'local-device',
    payload: sanitizeSyncPayload({
      topicId,
      status: TRACKING_STATUS_SET.has(tracking.status) ? tracking.status : 'watching',
      pinned: Boolean(tracking.pinned),
      createdAt: String(tracking.createdAt ?? fallbackIso),
      ...(tracking.lastSeenAt ? { lastSeenAt: tracking.lastSeenAt } : {}),
      ...(tracking.lastChangedAt ? { lastChangedAt: tracking.lastChangedAt } : {}),
      ...(tracking.mutedUntil ? { mutedUntil: tracking.mutedUntil } : {}),
      ...(tracking.resolvedAt ? { resolvedAt: tracking.resolvedAt } : {}),
    }),
  }
}

export function syncEntityToTracking(entity: LocalSyncEntityRecord, fallbackIso: string): TopicTracking | null {
  if (entity.kind !== 'tracking' || !entity.id) return null
  const p = entity.payload ?? {}
  const rawStatus = String(p.status ?? 'watching') as TopicTrackingStatus
  const status: TopicTrackingStatus = TRACKING_STATUS_SET.has(rawStatus) ? rawStatus : 'watching'
  return {
    topicId: String(p.topicId ?? entity.id),
    status,
    pinned: Boolean(p.pinned),
    createdAt: String(p.createdAt ?? entity.updatedAt ?? fallbackIso),
    ...(typeof p.lastSeenAt === 'string' && p.lastSeenAt ? { lastSeenAt: p.lastSeenAt } : {}),
    ...(typeof p.lastChangedAt === 'string' && p.lastChangedAt ? { lastChangedAt: p.lastChangedAt } : {}),
    ...(typeof p.mutedUntil === 'string' && p.mutedUntil ? { mutedUntil: p.mutedUntil } : {}),
    ...(typeof p.resolvedAt === 'string' && p.resolvedAt ? { resolvedAt: p.resolvedAt } : {}),
  }
}

/**
 * 将合并后的 LocalSyncEnvelope 中的 bookmark / tracking 实体与墓碑合并回工作区切片（纯函数）。
 */
export function mergeWorkspaceFromSyncEnvelope(
  base: SyncableWorkspaceSlice | undefined,
  envelope: LocalSyncEnvelope,
  fallbackIso = new Date().toISOString(),
): { savedArticles: SavedArticleItem[]; trackings: Record<string, TopicTracking>; changed: boolean } {
  const bookmarkMap = new Map<string, SavedArticleItem>()
  for (const item of base?.savedArticles ?? []) {
    if (item?.id) bookmarkMap.set(item.id, item)
  }
  const trackingMap: Record<string, TopicTracking> = { ...(base?.trackings ?? {}) }
  let changed = false

  for (const raw of envelope.tombstones ?? []) {
    const t = normalizeSyncTombstone(raw)
    if (!t) continue
    if (t.kind === 'bookmark' && bookmarkMap.has(t.id)) {
      bookmarkMap.delete(t.id)
      changed = true
    } else if (t.kind === 'tracking' && t.id in trackingMap) {
      delete trackingMap[t.id]
      changed = true
    }
  }

  for (const raw of envelope.entities ?? []) {
    const e = normalizeSyncEntity(raw)
    if (!e) continue
    if (e.kind === 'bookmark') {
      const next = syncEntityToBookmark(e, fallbackIso)
      if (!next) continue
      const existing = bookmarkMap.get(next.id)
      // 保留本机离线缓存状态（offlineStatus/offlineSavedAt 不参与跨设备覆盖）
      const mergedItem: SavedArticleItem = existing
        ? {
            ...next,
            ...(existing.offlineStatus ? { offlineStatus: existing.offlineStatus } : {}),
            ...(existing.offlineSavedAt ? { offlineSavedAt: existing.offlineSavedAt } : {}),
          }
        : next
      if (!existing || stableStringify(existing) !== stableStringify(mergedItem)) {
        bookmarkMap.set(next.id, mergedItem)
        changed = true
      }
    } else if (e.kind === 'tracking') {
      const next = syncEntityToTracking(e, fallbackIso)
      if (!next) continue
      const existing = trackingMap[next.topicId]
      if (!existing || stableStringify(existing) !== stableStringify(next)) {
        trackingMap[next.topicId] = next
        changed = true
      }
    }
  }

  const savedArticles = Array.from(bookmarkMap.values()).sort((a, b) =>
    timeValue(b.savedAt) - timeValue(a.savedAt),
  )
  return { savedArticles, trackings: trackingMap, changed }
}
