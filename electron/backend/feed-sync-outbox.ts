import type { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { toUrlReadKey } from '../../src/lib/read-state-keys'

export type FeedSyncOutboxAction = 'mark_read' | 'mark_unread' | 'star' | 'unstar'

const ACTION_BY_READ: Record<'read' | 'unread', FeedSyncOutboxAction> = {
  read: 'mark_read',
  unread: 'mark_unread',
}

/**
 * 本地已读/未读状态变化 → 自动写入 `feed_sync_outbox`（按 `feed_sync_item_map` 关联的启用账号）。
 * 纯 DB 写入，零网络，可在事务外安全调用。
 */
export function enqueueOutboxForReadKeys(
  db: DatabaseSync,
  keys: string[],
  read: boolean,
  nowIso: string = new Date().toISOString(),
): number {
  if (!Array.isArray(keys) || keys.length === 0) return 0
  const action = ACTION_BY_READ[read ? 'read' : 'unread']
  let enqueued = 0
  try {
    const findMap = db.prepare(
      `SELECT m.account_id AS account_id, m.remote_id AS remote_id
       FROM feed_sync_item_map m
       JOIN feed_sync_accounts a ON a.id = m.account_id
       JOIN sources s ON s.id = m.local_source_id
       WHERE s.url = ? AND a.enabled = 1`,
    )
    const insert = db.prepare(
      `INSERT INTO feed_sync_outbox (id, account_id, remote_id, action, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    const dedupe = db.prepare(
      `SELECT id FROM feed_sync_outbox
       WHERE account_id = ? AND remote_id = ? AND action = ?
         AND created_at >= datetime('now', '-1 day')`,
    )
    for (const rawKey of keys) {
      const normalized = toUrlReadKey(rawKey) || (rawKey.startsWith('url:') ? rawKey : '')
      if (!normalized) continue
      const url = normalized.slice('url:'.length)
      const rows = findMap.all(url) as Array<{ account_id?: string; remote_id?: string }>
      for (const row of rows) {
        const accountId = String(row.account_id ?? '')
        const remoteId = String(row.remote_id ?? '')
        if (!accountId || !remoteId) continue
        if (dedupe.get(accountId, remoteId, action)) continue
        insert.run(randomUUID(), accountId, remoteId, action, '{}', nowIso)
        enqueued += 1
      }
    }
  } catch {
    // 旧测试库可能尚未迁移到 v20，或缺少相关表
  }
  return enqueued
}

export function enqueueOutboxForLocalSource(
  db: DatabaseSync,
  localSourceId: string,
  action: FeedSyncOutboxAction,
  nowIso: string = new Date().toISOString(),
): number {
  if (!localSourceId) return 0
  let enqueued = 0
  try {
    const rows = db
      .prepare(
        `SELECT m.account_id AS account_id, m.remote_id AS remote_id
         FROM feed_sync_item_map m
         JOIN feed_sync_accounts a ON a.id = m.account_id
         WHERE m.local_source_id = ? AND a.enabled = 1`,
      )
      .all(localSourceId) as Array<{ account_id?: string; remote_id?: string }>
    const insert = db.prepare(
      `INSERT INTO feed_sync_outbox (id, account_id, remote_id, action, payload_json, created_at)
       VALUES (?, ?, ?, ?, '{}', ?)`,
    )
    for (const row of rows) {
      const accountId = String(row.account_id ?? '')
      const remoteId = String(row.remote_id ?? '')
      if (!accountId || !remoteId) continue
      insert.run(randomUUID(), accountId, remoteId, action, nowIso)
      enqueued += 1
    }
  } catch {
    // ignore
  }
  return enqueued
}
