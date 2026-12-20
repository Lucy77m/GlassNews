import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import type { SavedArticleItem, TopicTracking } from '../src/contracts/workspace'
import { assertSafePublicUrl } from '../src/core/url-safety'
import { normalizeReadItemKey, normalizeReadUrl } from '../src/lib/read-state-keys'
import { getDatabase } from './backend/database'
import { readDesktopInteropSlice, readDesktopInteropWorkspace, writeDesktopInteropSlice } from './backend/mobile-workspace-interop'
import { parseArticleHighlights, parseDossiersBlock, type ParseResult } from './backup-import-r16-r20'
import { parseR21Block } from './backup-import-r21-r23'
import { BACKUP_FORMAT, isPlainObject, redactNullableSecretText, sanitizeBackupUrl } from './backup-sanitize'
import type { BackupImportResult } from './backup-types'

export function isMobileBackupV4(raw: unknown): raw is Record<string, unknown> {
  return isPlainObject(raw) && raw.format === BACKUP_FORMAT && raw.source === 'glassnews-mobile'
    && raw.schemaVersion === 4 && raw.version === 4 && raw.secretFree === true
}

const str = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const text = (value: unknown) => redactNullableSecretText(str(value)) ?? ''
const bit = (value: unknown) => value === 1 || value === true ? 1 : 0
const iso = (value: unknown, fallback: string) => {
  const parsed = Date.parse(str(value))
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback
}
const safeUrl = (value: unknown) => {
  try { return sanitizeBackupUrl(assertSafePublicUrl(str(value)).href) } catch { return '' }
}

function rows(data: Record<string, unknown>, key: string, required = true): Record<string, unknown>[] {
  const value = data[key]
  if (!required && value === undefined) return []
  if (!Array.isArray(value) || !value.every(isPlainObject)) throw new Error('Invalid mobile backup section: ' + key)
  return value
}
function optionalBlock(data: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = data[key]
  if (value === undefined) return {}
  if (!isPlainObject(value)) throw new Error('Invalid mobile backup section: ' + key)
  return value
}
function parsed<T>(result: ParseResult<T>): T {
  if (!result.ok) throw new Error(result.error)
  return result.value
}
const importColumns = {
  feeds: 'id,url,title,enabled,last_synced_at,last_error',
  read_items: 'item_key,kind,read_at',
  article_highlights: 'id,article_url,normalized_url,article_title,platform,source_label,block_index,start_offset,end_offset,quote_text,prefix_text,suffix_text,color,note,category,created_at,updated_at',
  feed_groups: 'id,name,parent_id,sort_order,source,created_at,updated_at',
  feed_group_members: 'group_id,feed_url,feed_title,created_at',
  audio_playback_state: 'audio_url,kind,position_sec,duration_sec,rate,updated_at',
  weekly_reviews: 'id,week_key,range_start,range_end,generated_at,payload_json,topic_ids_json',
  topic_dossiers: 'id,title,angle_note,status,target_platform,created_at,updated_at',
  dossier_items: 'id,dossier_id,item_kind,entity_id,title,url,excerpt,user_note,sort_order,added_at',
} as const

function insertRows<T>(
  db: DatabaseSync, table: keyof typeof importColumns, entries: T[],
  values: (row: T) => SQLInputValue[] | null,
): number {
  if (!entries.length) return 0
  if (typeof table !== 'string' || !Object.hasOwn(importColumns, table)) throw new Error('Unknown import table')
  const columns = importColumns[table]
  const names = columns.split(',')
  const stmt = db.prepare(`INSERT INTO ${table}(${columns}) VALUES (${names.map(() => '?').join(',')})
    ON CONFLICT DO NOTHING`)
  let inserted = 0
  for (const row of entries) {
    const params = values(row)
    if (params) inserted += Number(stmt.run(...params).changes)
  }
  return inserted
}

/** Import the supported, credential-free rows. Existing desktop rows and unsupported domains are not replaced. */
export function importMobileBackupSubset(raw: unknown, dbInstance?: DatabaseSync): BackupImportResult {
  if (!isMobileBackupV4(raw) || !isPlainObject(raw.data)) {
    return { ok: false, error: '不是有效的 GlassNews 手机版 v4 备份' }
  }
  let inTransaction = false
  let db: DatabaseSync | undefined
  try {
    const data = raw.data
    const feeds = rows(data, 'feeds')
    const bookmarks = rows(data, 'bookmarks')
    const trackings = rows(data, 'trackings')
    const reads = rows(data, 'readItems')
    const highlights = parsed(parseArticleHighlights(rows(data, 'highlights')))
    const r21 = parsed(parseR21Block({
      feedGroups: rows(data, 'feedGroups'),
      feedGroupMembers: rows(data, 'feedGroupMembers'),
      audioPlaybackState: rows(data, 'audioStates'),
      weeklyReviews: rows(optionalBlock(data, 'r21'), 'weeklyReviews', false),
      // Parse compatible sections only; this object is not a full backup or restore.
      feedSyncAccounts: [],
      localSyncTombstones: [],
    }))!
    const dossier = optionalBlock(data, 'dossiers')
    const dossiers = parsed(parseDossiersBlock({
      topicDossiers: rows(dossier, 'dossiers', false).map((row) => ({ ...row, angle_note: row.angle })),
      dossierItems: rows(dossier, 'items', false),
      dossierDrafts: [],
    }))!
    const now = new Date().toISOString()

    db = dbInstance ?? getDatabase()
    db.exec('BEGIN IMMEDIATE')
    inTransaction = true
    const isDeleted = db.prepare('SELECT 1 FROM local_sync_tombstones WHERE entity_kind=? AND entity_id=?')
    const target = readDesktopInteropWorkspace(db)
    const slice = readDesktopInteropSlice(target)
    const savedArticles = [...(slice.savedArticles ?? [])]
    const trackingMap = new Map(Object.entries(slice.trackings ?? {}))
    const existingIds = new Set(savedArticles.map((item) => item.id))
    const existingUrls = new Set(savedArticles.map((item) => normalizeReadUrl(item.url)))
    let workspaceCount = 0
    for (const row of bookmarks) {
      const id = str(row.item_key)
      const url = safeUrl(row.url)
      const key = normalizeReadUrl(url)
      if (!id || !key || existingIds.has(id) || existingUrls.has(key) || isDeleted.get('bookmark', id)) continue
      existingIds.add(id)
      existingUrls.add(key)
      savedArticles.push({
        id, url, title: text(row.title) || url, excerpt: text(row.excerpt),
        platform: (str(row.platform) || 'rss') as SavedArticleItem['platform'],
        publishedAt: '', savedAt: iso(row.created_at, now),
        ...(str(row.topic_id) ? { clusterId: str(row.topic_id) } : {}),
      })
      workspaceCount++
    }
    for (const row of trackings) {
      const topicId = str(row.topic_id)
      if (!topicId || trackingMap.has(topicId) || isDeleted.get('tracking', topicId)) continue
      const updatedAt = iso(row.updated_at, now)
      const status: TopicTracking['status'] = row.status === 'archived' ? 'closed' : 'watching'
      trackingMap.set(topicId, { topicId, status, pinned: Boolean(bit(row.pinned)), createdAt: updatedAt, lastChangedAt: updatedAt })
      workspaceCount++
    }
    const feedCount = insertRows(db, 'feeds', feeds, (r) => {
      const id = str(r.id), url = safeUrl(r.url)
      return id && url ? [id,url,text(r.title),r.enabled === 0 ? 0 : 1,null,null] : null
    })
    const readCount = insertRows(db, 'read_items', reads, (r) => {
      const key = str(r.item_key)
      const link = /^(?:url:)?https?:/i.test(key) ? safeUrl(key.replace(/^url:/, '')) : ''
      const item = normalizeReadItemKey(link || (key.startsWith('topic:') ? key : ''))
      return item && !isDeleted.get('read_state', item.key) ? [item.key,item.kind,iso(r.read_at,now)] : null
    })
    const highlightCount = insertRows(db, 'article_highlights',
      highlights, (r) => {
        const url = safeUrl(r.article_url)
        return r.id && url && !isDeleted.get('highlight', r.id) ? [
          r.id,url,normalizeReadUrl(url),text(r.article_title),r.platform,r.source_label == null ? null : text(r.source_label),
          r.block_index,r.start_offset,r.end_offset,text(r.quote_text),text(r.prefix_text),text(r.suffix_text),r.color,r.note,
          r.category ?? 'quote',r.created_at,r.updated_at,
        ] : null
      })
    const groupCount = insertRows(db, 'feed_groups',
      r21.feedGroups, (r) => r.id && !isDeleted.get('feed_group', r.id)
        ? [r.id,r.name,r.parent_id,r.sort_order,r.source,r.created_at,r.updated_at] : null)
    const hasGroup = db.prepare('SELECT 1 FROM feed_groups WHERE id=?')
    const memberCount = insertRows(db, 'feed_group_members', r21.feedGroupMembers, (r) => {
      const url = safeUrl(r.feed_url)
      return url && hasGroup.get(r.group_id) && !isDeleted.get('feed_group_member', r.group_id + '|' + url)
        ? [r.group_id,url,r.feed_title,r.created_at] : null
    })
    const audioCount = insertRows(db, 'audio_playback_state',
      r21.audioPlaybackState, (r) => {
        const url = safeUrl(r.audio_url)
        return url && !isDeleted.get('audio_state', url) ? [url,r.kind,r.position_sec,r.duration_sec,r.rate,r.updated_at] : null
      })
    const reviewCount = insertRows(db, 'weekly_reviews',
      r21.weeklyReviews, (r) => r.id && r.week_key
        ? [r.id,r.week_key,r.range_start,r.range_end,r.generated_at,r.payload_json,r.topic_ids_json] : null)
    const dossierCount = insertRows(db, 'topic_dossiers',
      dossiers.topicDossiers, (r) => r.id && !isDeleted.get('dossier', r.id)
        ? [r.id,text(r.title),r.angle_note,r.status,r.target_platform,r.created_at,r.updated_at] : null)
    const hasDossier = db.prepare('SELECT 1 FROM topic_dossiers WHERE id=?')
    const itemCount = insertRows(db, 'dossier_items',
      dossiers.dossierItems, (r) => r.id && hasDossier.get(r.dossier_id) && !isDeleted.get('dossier_item', r.id)
        ? [r.id,r.dossier_id,r.item_kind,r.entity_id,text(r.title),safeUrl(r.url) || null,r.excerpt,r.user_note,r.sort_order,r.added_at] : null)
    if (workspaceCount) writeDesktopInteropSlice(db,target,{ savedArticles, trackings: Object.fromEntries(trackingMap) },now)
    db.exec('COMMIT')
    inTransaction = false
    return {
      ok: true, restoredAt: now,
      mobileSubsetRecords: workspaceCount + feedCount + readCount + highlightCount + groupCount + memberCount
        + audioCount + reviewCount + dossierCount + itemCount,
    }
  } catch {
    let rolledBack = false
    if (inTransaction) {
      try { db?.exec('ROLLBACK'); rolledBack = true } catch { /* report rollback not confirmed */ }
    }
    return { ok: false, rolledBack, error: '无法选择性导入手机版备份' }
  }
}
