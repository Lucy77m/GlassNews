import type { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { toUrlReadKey } from '../../src/lib/read-state-keys'
import { getDatabaseRevision } from './database'

export type FeedSyncOutboxAction = 'mark_read' | 'mark_unread' | 'star' | 'unstar'

export interface FeedSyncIntent {
  id: string
  remoteId: string
  action: string
}

const READ_ACTIONS = "('mark_read', 'mark_unread')"
const STAR_ACTIONS = "('star', 'unstar')"
const isReadAction = (action: FeedSyncOutboxAction) => action === 'mark_read' || action === 'mark_unread'

/** Older test libraries may not have the sync tables. Every other failure is reported. */
function withoutTables(error: unknown): boolean {
  return error instanceof Error && /no such table/i.test(error.message)
}

/** All rows of one change are written, or none. Works inside a caller's transaction too. */
function atomically<T>(db: DatabaseSync, write: () => T): T {
  db.exec('SAVEPOINT feed_sync_outbox')
  try {
    const result = write()
    db.exec('RELEASE feed_sync_outbox')
    return result
  } catch (error) {
    db.exec('ROLLBACK TO feed_sync_outbox; RELEASE feed_sync_outbox')
    throw error
  }
}

/**
 * Keeps one unsent row per account, remote item and kind, holding the last choice.
 * A new choice always gets a new id, so a late reply to the old one cannot remove it.
 */
function replaceIntent(
  db: DatabaseSync,
  accountId: string,
  remoteId: string,
  action: FeedSyncOutboxAction,
  nowIso: string,
): boolean {
  const kind = isReadAction(action) ? READ_ACTIONS : STAR_ACTIONS
  const unsent = db
    .prepare(`SELECT action FROM feed_sync_outbox WHERE account_id = ? AND remote_id = ? AND action IN ${kind}`)
    .all(accountId, remoteId)
  if (unsent.length === 1 && unsent[0].action === action) return false
  db.prepare(`DELETE FROM feed_sync_outbox WHERE account_id = ? AND remote_id = ? AND action IN ${kind}`).run(accountId, remoteId)
  db.prepare(
    `INSERT INTO feed_sync_outbox (id, account_id, remote_id, action, payload_json, created_at)
     VALUES (?, ?, ?, ?, '{}', ?)`,
  ).run(randomUUID(), accountId, remoteId, action, nowIso)
  return true
}

/** Address without its query. Both spellings of an article share it. */
function addressBase(url: string): string {
  return url.split(/[?#]/, 1)[0].replace(/\/+$/, '')
}

/**
 * 本地已读/未读状态变化 → 写入 `feed_sync_outbox`（按 `feed_sync_item_map` 关联的启用账号）。
 * 纯 DB 写入，零网络。来源地址按已读键规则比较，原始地址不改写。
 */
export function enqueueOutboxForReadKeys(
  db: DatabaseSync,
  keys: string[],
  read: boolean,
  nowIso: string = new Date().toISOString(),
): number {
  if (!Array.isArray(keys) || keys.length === 0) return 0
  const wanted = new Set(
    keys.map((key) => toUrlReadKey(key.startsWith('url:') ? key.slice('url:'.length) : key)).filter(Boolean),
  )
  if (wanted.size === 0) return 0
  const bases = new Set([...wanted].map((key) => addressBase(key.slice('url:'.length))))
  try {
    // Only articles linked to an enabled account are read, never the whole library.
    const mapped = db
      .prepare(
        `SELECT m.account_id AS account_id, m.remote_id AS remote_id, s.url AS url
         FROM feed_sync_accounts a
         JOIN feed_sync_item_map m ON m.account_id = a.id
         JOIN sources s ON s.id = m.local_source_id
         WHERE a.enabled = 1`,
      )
      .all()
      .filter((row) => bases.has(addressBase(String(row.url))) && wanted.has(toUrlReadKey(String(row.url))))
    return atomically(db, () => mapped.filter((row) =>
      replaceIntent(db, String(row.account_id), String(row.remote_id), read ? 'mark_read' : 'mark_unread', nowIso)).length)
  } catch (error) {
    if (withoutTables(error)) return 0
    throw error
  }
}

export function enqueueOutboxForLocalSource(
  db: DatabaseSync,
  localSourceId: string,
  action: FeedSyncOutboxAction,
  nowIso: string = new Date().toISOString(),
): number {
  if (!localSourceId) return 0
  try {
    const rows = db
      .prepare(
        `SELECT m.account_id AS account_id, m.remote_id AS remote_id
         FROM feed_sync_item_map m
         JOIN feed_sync_accounts a ON a.id = m.account_id
         WHERE m.local_source_id = ? AND a.enabled = 1`,
      )
      .all(localSourceId)
    return atomically(db, () => rows.filter((row) =>
      replaceIntent(db, String(row.account_id), String(row.remote_id), action, nowIso)).length)
  } catch (error) {
    if (withoutTables(error)) return 0
    throw error
  }
}

/* Read changes that could not be written to the outbox. Kept until a later attempt succeeds. */
const unqueued = new WeakMap<DatabaseSync, { revision: number; changes: Map<string, boolean> }>()

function unqueuedChanges(db: DatabaseSync): Map<string, boolean> {
  const revision = getDatabaseRevision()
  const held = unqueued.get(db)
  // A restored workspace must not receive changes made in the previous one.
  if (held?.revision === revision) return held.changes
  const changes = new Map<string, boolean>()
  unqueued.set(db, { revision, changes })
  return changes
}

/** How many read changes are still missing from the outbox. */
export function countUnqueuedReadChanges(db: DatabaseSync): number {
  return unqueuedChanges(db).size
}

/** Queues read changes without ever failing the local change. Whatever is left over is retried later. */
export function queueReadChanges(
  db: DatabaseSync,
  keys: string[],
  read: boolean,
  nowIso: string = new Date().toISOString(),
): void {
  const changes = unqueuedChanges(db)
  for (const key of keys) changes.set(key, read)
  retryUnqueuedReadChanges(db, nowIso)
}

export function retryUnqueuedReadChanges(db: DatabaseSync, nowIso: string = new Date().toISOString()): number {
  const changes = unqueuedChanges(db)
  if (changes.size === 0) return 0
  try {
    for (const read of [true, false]) {
      const keys = [...changes].filter(([, value]) => value === read).map(([key]) => key)
      enqueueOutboxForReadKeys(db, keys, read, nowIso)
      for (const key of keys) changes.delete(key)
    }
  } catch (error) {
    console.warn('[feed-sync] read changes not queued', changes.size, error instanceof Error ? error.name : 'unknown')
  }
  return changes.size
}

/** Queues written by older versions can hold several rows for one item. Only the last choice counts. */
export function dropSupersededIntents(db: DatabaseSync, accountId: string): void {
  db.prepare(
    `DELETE FROM feed_sync_outbox WHERE account_id = ? AND EXISTS (
       SELECT 1 FROM feed_sync_outbox later
       WHERE later.account_id = feed_sync_outbox.account_id AND later.remote_id = feed_sync_outbox.remote_id
         AND (later.action IN ${READ_ACTIONS}) = (feed_sync_outbox.action IN ${READ_ACTIONS})
         AND (later.created_at, later.rowid) > (feed_sync_outbox.created_at, feed_sync_outbox.rowid)
     )`,
  ).run(accountId)
}

export function nextIntent(db: DatabaseSync, accountId: string): FeedSyncIntent | null {
  const row = db
    .prepare(
      `SELECT id, remote_id, action FROM feed_sync_outbox
       WHERE account_id = ? AND remote_id <> '' ORDER BY created_at ASC, rowid ASC LIMIT 1`,
    )
    .get(accountId)
  return row ? { id: String(row.id), remoteId: String(row.remote_id), action: String(row.action) } : null
}

/** Remote items whose read state was changed here and not sent yet. The local choice wins for them. */
export function pendingReadItems(db: DatabaseSync, accountId: string): Set<string> {
  const rows = db
    .prepare(`SELECT remote_id FROM feed_sync_outbox WHERE account_id = ? AND action IN ${READ_ACTIONS}`)
    .all(accountId)
  return new Set(rows.map((row) => String(row.remote_id)))
}
