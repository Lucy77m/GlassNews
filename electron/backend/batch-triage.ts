import type { DatabaseSync } from 'node:sqlite'
import type {
  BatchMarkReadRequest,
  BatchOfflineCacheRequest,
  BatchTriageResult,
} from '../../src/contracts/r21'
import { toTopicReadKey, toUrlReadKey } from '../../src/lib/read-state-keys'
import type { DbRow } from './database'
import { addDossierItem, createDossier, getDossier } from './dossier-store'
import { markReadItems } from './read-state'

function safeAll<T = DbRow>(db: DatabaseSync, sql: string, ...params: Array<string | number | null>): T[] {
  try {
    return db.prepare(sql).all(...params) as T[]
  } catch {
    return []
  }
}

function cutoffIso(now: Date, hours: number): string {
  return new Date(now.getTime() - hours * 3_600_000).toISOString()
}

export function collectBatchReadKeys(
  db: DatabaseSync,
  request: BatchMarkReadRequest,
  now: Date = new Date(),
): string[] {
  if (Array.isArray(request.itemKeys) && request.itemKeys.length > 0) {
    return request.itemKeys.filter((k): k is string => typeof k === 'string' && Boolean(k.trim()))
  }
  const feedUrls = Array.isArray(request.feedUrls)
    ? Array.from(new Set(request.feedUrls.filter((u): u is string => typeof u === 'string' && Boolean(u.trim())).map((u) => u.trim())))
    : []
  if (feedUrls.length > 0) {
    const keys = new Set<string>()
    const placeholders = feedUrls.map(() => '?').join(', ')
    const rows = safeAll<{ url: string }>(
      db,
      `SELECT DISTINCT s.url FROM sources s
       JOIN feed_sources fs ON fs.source_id = s.id
       JOIN feeds f ON f.id = fs.feed_id
       WHERE f.url IN (${placeholders})`,
      ...feedUrls,
    )
    for (const row of rows) {
      const key = toUrlReadKey(String(row.url ?? ''))
      if (key) keys.add(key)
    }
    return Array.from(keys)
  }
  const keys = new Set<string>()
  const addSources = (where: string, params: Array<string | number>) => {
    for (const row of safeAll<{ url: string }>(db, `SELECT url FROM sources WHERE ${where}`, ...params)) {
      const key = toUrlReadKey(String(row.url ?? ''))
      if (key) keys.add(key)
    }
  }
  const addTopics = (where: string, params: Array<string | number>) => {
    for (const row of safeAll<{ id: string }>(db, `SELECT id FROM topics WHERE ${where}`, ...params)) {
      const key = toTopicReadKey(String(row.id ?? ''))
      if (key) keys.add(key)
    }
  }
  if (request.scope === 'all') {
    addSources('1 = 1', [])
    addTopics('1 = 1', [])
  } else if (request.scope === 'older_than_24h') {
    const cutoff = cutoffIso(now, 24)
    addSources('COALESCE(published_at, captured_at) < ?', [cutoff])
    addTopics('updated_at < ?', [cutoff])
  } else if (request.scope === 'older_than_7d') {
    const cutoff = cutoffIso(now, 24 * 7)
    addSources('COALESCE(published_at, captured_at) < ?', [cutoff])
    addTopics('updated_at < ?', [cutoff])
  } else if (request.scope === 'channel') {
    const channel = String(request.channel ?? '').trim()
    if (channel) {
      addSources('COALESCE(source_label, platform) = ? OR platform = ?', [channel, channel])
    }
  } else if (request.scope === 'category') {
    const category = String(request.category ?? '').trim()
    if (category) {
      addSources('category = ?', [category])
      addTopics('category = ?', [category])
    }
  }
  return Array.from(keys)
}

/** R21 批量标已读：按全部 / 24h 前 / 7 天前 / 频道 / 分类 / 指定键，同时写入自托管同步 outbox。 */
export function batchMarkRead(
  db: DatabaseSync,
  request: BatchMarkReadRequest,
  now: Date = new Date(),
): BatchTriageResult {
  try {
    const keys = collectBatchReadKeys(db, request, now)
    const applied = markReadItems(keys, db, now.toISOString())
    return { ok: true, affected: applied.length }
  } catch (error) {
    return { ok: false, affected: 0, error: error instanceof Error ? error.message : String(error) }
  }
}

export interface BatchDossierRequest {
  itemKeys: string[]
  dossierId?: string
  title?: string
}

/** R21 批量入选题单：未指定 dossierId 时自动创建「批量整理」选题单并幂等追加素材。 */
export function batchAddToDossier(
  db: DatabaseSync,
  request: BatchDossierRequest,
  now: Date = new Date(),
): { ok: boolean; affected: number; dossierId?: string; error?: string } {
  try {
    const keys = Array.isArray(request.itemKeys)
      ? request.itemKeys.filter((k): k is string => typeof k === 'string' && Boolean(k.trim())).slice(0, 100)
      : []
    if (keys.length === 0) return { ok: false, affected: 0, error: '没有可加入选题单的条目' }
    let dossierId = typeof request.dossierId === 'string' ? request.dossierId.trim() : ''
    if (dossierId) {
      if (!getDossier(db, dossierId)) return { ok: false, affected: 0, error: '选题单不存在' }
    } else {
      const title = (request.title?.trim() || `批量整理 ${now.toISOString().slice(0, 10)}`).slice(0, 120)
      dossierId = createDossier(db, { title, targetPlatform: 'wechat', status: 'inbox' }).id
    }
    let affected = 0
    for (const rawKey of keys) {
      const key = rawKey.trim()
      if (key.startsWith('topic:')) {
        const topicId = key.slice('topic:'.length)
        const topic = db.prepare('SELECT headline FROM topics WHERE id = ?').get(topicId) as DbRow | undefined
        addDossierItem(db, dossierId, {
          itemKind: 'topic',
          entityId: topicId,
          title: topic ? String(topic.headline ?? topicId) : topicId,
        })
        affected += 1
        continue
      }
      const url = key.startsWith('url:') ? key.slice('url:'.length) : key
      if (!/^https?:\/\//i.test(url)) continue
      const source = db
        .prepare('SELECT id, title, excerpt, source_label FROM sources WHERE url = ? LIMIT 1')
        .get(url) as DbRow | undefined
      addDossierItem(db, dossierId, {
        itemKind: 'saved',
        entityId: source?.id ? String(source.id) : url,
        url,
        title: source?.title ? String(source.title) : url,
        ...(source?.excerpt ? { excerpt: String(source.excerpt) } : {}),
      })
      affected += 1
    }
    return { ok: true, affected, dossierId }
  } catch (error) {
    return { ok: false, affected: 0, error: error instanceof Error ? error.message : String(error) }
  }
}

export function resolveBatchOfflineUrls(
  db: DatabaseSync,
  request: BatchOfflineCacheRequest,
): string[] {
  if (Array.isArray(request.itemKeys) && request.itemKeys.length > 0) {
    return request.itemKeys
      .map((key) => (key.startsWith('url:') ? key.slice('url:'.length) : key))
      .filter((url) => /^https?:\/\//i.test(url))
      .slice(0, 50)
  }
  const limit = Math.min(50, Math.max(1, Math.floor(request.limit ?? 20)))
  const read = new Set(safeAll<{ item_key: string }>(db, "SELECT item_key FROM read_items WHERE kind = 'url'").map((row) => row.item_key))
  const urls: string[] = []
  for (const { url } of db.prepare('SELECT url FROM sources ORDER BY engagement_score DESC, published_at DESC').iterate()) {
    const address = String(url ?? '')
    if (/^https?:\/\//i.test(address) && !read.has(`url:${address}`) && !read.has(toUrlReadKey(address))) urls.push(address)
    if (urls.length === limit) break
  }
  return urls
}

/** R21 一键停用死链源：连续失败 ≥ 3 次的适配器与 RSS 订阅停用（本地可恢复）。 */
export function disableDeadSources(db: DatabaseSync): { ok: boolean; disabled: string[]; error?: string } {
  const disabled: string[] = []
  const failures: string[] = []
  try {
    const adapters = safeAll<{ adapter_id: string }>(
      db,
      'SELECT adapter_id FROM source_adapters_state WHERE enabled = 1 AND consecutive_failures >= 3',
    )
    for (const row of adapters) {
      const id = String(row.adapter_id ?? '')
      if (!id) continue
      db.prepare('UPDATE source_adapters_state SET enabled = 0 WHERE adapter_id = ?').run(id)
      disabled.push(id)
    }
  } catch (error) {
    failures.push(`adapters: ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    const feeds = safeAll<{ id: string; url: string }>(
      db,
      'SELECT id, url FROM feeds WHERE enabled = 1 AND consecutive_failures >= 3',
    )
    for (const row of feeds) {
      const id = String(row.id ?? '')
      const url = String(row.url ?? '')
      if (!id) continue
      db.prepare('UPDATE feeds SET enabled = 0 WHERE id = ?').run(id)
      disabled.push(url || id)
    }
  } catch (error) {
    failures.push(`feeds: ${error instanceof Error ? error.message : String(error)}`)
  }
  return {
    ok: failures.length === 0,
    disabled,
    ...(failures.length > 0 ? { error: `部分死链源停用失败：${failures.join('；')}` } : {}),
  }
}
