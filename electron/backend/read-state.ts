import type { DatabaseSync } from 'node:sqlite'
import { normalizeReadItemKey, normalizeReadUrl } from '../../src/lib/read-state-keys'
import { getDatabase, type DbRow } from './database'
import { enqueueOutboxForReadKeys } from './feed-sync-outbox'

export { normalizeReadUrl }

export interface ReadItemInput {
  key: string
  kind?: 'topic' | 'url'
}

export function listReadItemKeys(dbInstance?: DatabaseSync): string[] {
  const db = dbInstance ?? getDatabase()
  const rows = db
    .prepare('SELECT item_key FROM read_items ORDER BY read_at DESC')
    .all() as DbRow[]
  return rows
    .map((row) => String(row.item_key ?? '').trim())
    .filter(Boolean)
}

export function markReadItems(
  items: Array<string | ReadItemInput>,
  dbInstance?: DatabaseSync,
  nowIso: string = new Date().toISOString(),
  options?: { skipFeedSyncOutbox?: boolean },
): string[] {
  if (!Array.isArray(items) || items.length === 0) return []
  const normalized: Array<{ key: string; kind: 'topic' | 'url' }> = []
  const seen = new Set<string>()

  for (const entry of items) {
    const rawKey = typeof entry === 'string' ? entry : entry?.key
    if (typeof rawKey !== 'string') continue
    const parsed = normalizeReadItemKey(rawKey)
    if (!parsed || seen.has(parsed.key)) continue
    seen.add(parsed.key)
    normalized.push(parsed)
  }

  if (normalized.length === 0) return []

  const db = dbInstance ?? getDatabase()
  const stmt = db.prepare(
    `INSERT INTO read_items(item_key, kind, read_at)
     VALUES (?, ?, ?)
     ON CONFLICT(item_key) DO UPDATE SET read_at = excluded.read_at, kind = excluded.kind`,
  )

  db.exec('BEGIN')
  try {
    for (const item of normalized) {
      stmt.run(item.key, item.kind, nowIso)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  const keys = normalized.map((item) => item.key)
  if (!options?.skipFeedSyncOutbox) {
    try {
      enqueueOutboxForReadKeys(db, keys, true, nowIso)
    } catch {
      // 自托管同步队列写入失败不得影响本地已读状态
    }
  }
  return keys
}

export function markUnreadItems(
  keys: string[],
  dbInstance?: DatabaseSync,
  options?: { skipFeedSyncOutbox?: boolean },
): string[] {
  if (!Array.isArray(keys) || keys.length === 0) return []
  const normalized: string[] = []
  const seen = new Set<string>()

  for (const rawKey of keys) {
    if (typeof rawKey !== 'string') continue
    const parsed = normalizeReadItemKey(rawKey)
    if (!parsed || seen.has(parsed.key)) continue
    seen.add(parsed.key)
    normalized.push(parsed.key)
  }

  if (normalized.length === 0) return []

  const db = dbInstance ?? getDatabase()
  const stmt = db.prepare('DELETE FROM read_items WHERE item_key = ?')

  db.exec('BEGIN')
  try {
    for (const key of normalized) {
      stmt.run(key)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  if (!options?.skipFeedSyncOutbox) {
    try {
      enqueueOutboxForReadKeys(db, normalized, false)
    } catch {
      // ignore
    }
  }
  return normalized
}
