import type { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import type {
  FeedSyncAccount,
  FeedSyncAccountInput,
  FeedSyncProvider,
  FeedSyncSecretPayload,
  FeedSyncSyncResult,
  OpmlFeedNode,
  OpmlFolderNode,
  OpmlParseTreeResult,
  OpmlTreeNode,
} from '../../src/contracts/r21'
import { FEED_SYNC_PROVIDERS } from '../../src/contracts/r21'
import { toUrlReadKey } from '../../src/lib/read-state-keys'
import type { DbRow } from './database'
import { ingestWatchItems } from './external-watch-ingest'
import {
  createFeedSyncClient,
  type FeedSyncClient,
  type FeedSyncCredentials,
  type FeedSyncFetchImpl,
  type RemoteItem,
} from './feed-sync-protocols'
import { markReadItems } from './read-state'
import { hash, normalizeUrl } from './source-utils'
import { checkSafeSelfHostedUrl } from './url-safety'

export interface FeedSyncSyncOptions {
  secret?: string | FeedSyncSecretPayload | null
  readSecret?: (accountId: string) => string | null
  fetchImpl?: FeedSyncFetchImpl
  now?: Date
  limit?: number
  timeoutMs?: number
}

function safeIdPart(raw: string): string {
  return createHash('sha256').update(raw).digest('hex').slice(0, 12)
}

function isProvider(value: unknown): value is FeedSyncProvider {
  return typeof value === 'string' && (FEED_SYNC_PROVIDERS as readonly string[]).includes(value)
}

function mapAccountRow(row: DbRow, hasSecret: boolean): FeedSyncAccount {
  return {
    id: String(row.id ?? ''),
    provider: isProvider(row.provider) ? row.provider : 'freshrss',
    name: String(row.name ?? ''),
    baseUrl: String(row.base_url ?? ''),
    username: String(row.username ?? ''),
    enabled: Number(row.enabled ?? 1) === 1,
    allowLanSelfHosted: Number(row.allow_lan_self_hosted ?? 0) === 1,
    hasSecretConfigured: hasSecret,
    ...(row.last_synced_at == null ? {} : { lastSyncedAt: String(row.last_synced_at) }),
    ...(row.last_success_at == null ? {} : { lastSuccessAt: String(row.last_success_at) }),
    ...(row.last_error == null ? {} : { lastError: String(row.last_error) }),
    consecutiveFailures: Number(row.consecutive_failures ?? 0),
    itemCount: Number(row.item_count ?? 0),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  }
}

export function listFeedSyncAccounts(
  db: DatabaseSync,
  options: { hasSecret?: (accountId: string) => boolean } = {},
): FeedSyncAccount[] {
  const rows = db
    .prepare('SELECT * FROM feed_sync_accounts ORDER BY updated_at DESC, id ASC')
    .all() as DbRow[]
  return rows.map((row) => mapAccountRow(row, options.hasSecret?.(String(row.id ?? '')) ?? false))
}

export function getFeedSyncAccount(
  db: DatabaseSync,
  accountId: string,
  options: { hasSecret?: (accountId: string) => boolean } = {},
): FeedSyncAccount | null {
  const row = db.prepare('SELECT * FROM feed_sync_accounts WHERE id = ?').get(accountId) as DbRow | undefined
  if (!row) return null
  return mapAccountRow(row, options.hasSecret?.(accountId) ?? false)
}

export function saveFeedSyncAccount(
  db: DatabaseSync,
  input: FeedSyncAccountInput,
  nowIso: string = new Date().toISOString(),
): { ok: true; account: FeedSyncAccount } | { ok: false; error: string } {
  if (!input || !isProvider(input.provider)) return { ok: false, error: '不支持的同步提供方' }
  const allowLanSelfHosted = input.allowLanSelfHosted === true
  const check = checkSafeSelfHostedUrl(input.baseUrl ?? '', { allowLan: allowLanSelfHosted })
  if (!check.ok) return { ok: false, error: check.error }
  const baseUrl = check.url.toString().replace(/\/+$/, '')
  const cleanId = typeof input.id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(input.id.trim()) ? input.id.trim() : ''
  const id = cleanId || randomUUID()
  const name = (typeof input.name === 'string' && input.name.trim() ? input.name.trim() : new URL(baseUrl).hostname).slice(0, 80)
  const username = typeof input.username === 'string' ? input.username.trim().slice(0, 120) : ''
  const enabled = input.enabled === false ? 0 : 1
  const existing = db.prepare('SELECT created_at FROM feed_sync_accounts WHERE id = ?').get(id) as DbRow | undefined
  db.prepare(
    `INSERT INTO feed_sync_accounts (id, provider, name, base_url, username, enabled, allow_lan_self_hosted, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       provider = excluded.provider, name = excluded.name, base_url = excluded.base_url,
       username = excluded.username, enabled = excluded.enabled,
       allow_lan_self_hosted = excluded.allow_lan_self_hosted, updated_at = excluded.updated_at`,
  ).run(id, input.provider, name, baseUrl, username, enabled, allowLanSelfHosted ? 1 : 0, String(existing?.created_at ?? nowIso), nowIso)
  const account = getFeedSyncAccount(db, id)
  if (!account) return { ok: false, error: '同步账号保存失败' }
  return { ok: true, account }
}

export function deleteFeedSyncAccount(db: DatabaseSync, accountId: string): { ok: boolean } {
  const res = db.prepare('DELETE FROM feed_sync_accounts WHERE id = ?').run(accountId)
  return { ok: Number(res.changes ?? 0) >= 0 }
}

function resolveCredentials(account: FeedSyncAccount, raw: string | FeedSyncSecretPayload): FeedSyncCredentials {
  if (typeof raw === 'object' && raw !== null) {
    return {
      username: account.username,
      password: typeof raw.password === 'string' ? raw.password : undefined,
      apiToken: typeof raw.apiToken === 'string' ? raw.apiToken : undefined,
    }
  }
  const text = String(raw ?? '').trim()
  if (!text) return { username: account.username }
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as FeedSyncSecretPayload
      return {
        username: account.username,
        password: typeof parsed.password === 'string' ? parsed.password : undefined,
        apiToken: typeof parsed.apiToken === 'string' ? parsed.apiToken : undefined,
      }
    } catch {
      // fall through to plain secret handling
    }
  }
  if (account.provider === 'miniflux') return { username: account.username, apiToken: text }
  return { username: account.username, password: text }
}

function upsertFeedGroup(
  db: DatabaseSync,
  id: string,
  name: string,
  sortOrder: number,
  nowIso: string,
): void {
  db.prepare(
    `INSERT INTO feed_groups (id, name, parent_id, sort_order, source, created_at, updated_at)
     VALUES (?, ?, NULL, ?, 'sync', ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, sort_order = excluded.sort_order, updated_at = excluded.updated_at`,
  ).run(id, name.slice(0, 120), sortOrder, nowIso, nowIso)
}

function syncRemoteGroups(
  db: DatabaseSync,
  account: FeedSyncAccount,
  client: FeedSyncClient,
  nowIso: string,
): Promise<number> {
  return client.listSubscriptions().then(({ feeds, categories }) => {
    let count = 0
    const feedsByCategory = new Map<string, typeof feeds>()
    for (const feed of feeds) {
      if (feed.categoryIds.length === 0) {
        const list = feedsByCategory.get('__uncategorized__') ?? []
        list.push(feed)
        feedsByCategory.set('__uncategorized__', list)
        continue
      }
      for (const catId of feed.categoryIds) {
        const list = feedsByCategory.get(catId) ?? []
        list.push(feed)
        feedsByCategory.set(catId, list)
      }
    }
    const categoryNameById = new Map(categories.map((c) => [c.remoteId, c.name]))
    const orderedCategories = [
      ...categories,
      ...(feedsByCategory.has('__uncategorized__')
        ? [{ remoteId: '__uncategorized__', name: '未分组' }]
        : []),
    ]
    let order = 0
    for (const cat of orderedCategories) {
      const catFeeds = feedsByCategory.get(cat.remoteId) ?? []
      const groupId = `sync:${account.id}:${cat.remoteId === '__uncategorized__' ? 'uncategorized' : safeIdPart(cat.remoteId)}`
      const name = categoryNameById.get(cat.remoteId) ?? cat.name
      upsertFeedGroup(db, groupId, name, order, nowIso)
      order += 1
      count += 1
      db.prepare('DELETE FROM feed_group_members WHERE group_id = ?').run(groupId)
      const insertMember = db.prepare(
        `INSERT OR IGNORE INTO feed_group_members (group_id, feed_url, feed_title, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      for (const feed of catFeeds) {
        insertMember.run(groupId, feed.url, feed.title.slice(0, 160), nowIso)
      }
    }
    return count
  })
}

async function flushOutbox(
  db: DatabaseSync,
  accountId: string,
  client: FeedSyncClient,
): Promise<{ flushed: number; error?: string }> {
  const rows = db
    .prepare(
      'SELECT id, remote_id, action, attempts FROM feed_sync_outbox WHERE account_id = ? ORDER BY created_at ASC, id ASC LIMIT 200',
    )
    .all(accountId) as DbRow[]
  let flushed = 0
  const flushRow = async (index: number): Promise<{ flushed: number; error?: string } | null> => {
    if (index >= rows.length) return null
    const row = rows[index]
    const id = String(row.id ?? '')
    const remoteId = String(row.remote_id ?? '')
    const action = String(row.action ?? '')
    if (!id || !remoteId) return flushRow(index + 1)
    try {
      if (action === 'mark_read') await client.markRead(remoteId, true)
      else if (action === 'mark_unread') await client.markRead(remoteId, false)
      else if (action === 'star') await client.markStarred(remoteId, true)
      else if (action === 'unstar') await client.markStarred(remoteId, false)
      db.prepare('DELETE FROM feed_sync_outbox WHERE id = ?').run(id)
      flushed += 1
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      db.prepare('UPDATE feed_sync_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?').run(
        message.slice(0, 300),
        id,
      )
      return { flushed, error: `同步出站队列失败：${message}` }
    }
    return flushRow(index + 1)
  }
  const failed = await flushRow(0)
  return failed ?? { flushed }
}

function localSourceIdForItem(db: DatabaseSync, item: RemoteItem): string | null {
  let normalized = ''
  try {
    normalized = normalizeUrl(item.url)
  } catch {
    return null
  }
  const byUrl = db.prepare('SELECT id FROM sources WHERE url = ?').get(normalized) as DbRow | undefined
  if (byUrl?.id) return String(byUrl.id)
  const candidate = `src_${hash(`rss|${normalized}|${item.title.slice(0, 300)}`)}`
  const byId = db.prepare('SELECT id FROM sources WHERE id = ?').get(candidate) as DbRow | undefined
  return byId?.id ? String(byId.id) : candidate
}

function regionForTitle(title: string): 'cn' | 'global' {
  return /[\u3400-\u9fff]/.test(title) ? 'cn' : 'global'
}

function recordAccountFailure(
  db: DatabaseSync,
  account: FeedSyncAccount,
  message: string,
  nowIso: string,
): void {
  const failures = account.consecutiveFailures + 1
  const cooldownUntil = failures >= 3 ? new Date(Date.parse(nowIso) + 5 * 60_000).toISOString() : null
  db.prepare(
    `UPDATE feed_sync_accounts
     SET last_synced_at = ?, last_error = ?, consecutive_failures = ?, cooldown_until = ?, updated_at = ?
     WHERE id = ?`,
  ).run(nowIso, message.slice(0, 300), failures, cooldownUntil, nowIso, account.id)
}

export async function syncFeedSyncAccount(
  db: DatabaseSync,
  accountId: string,
  options: FeedSyncSyncOptions = {},
): Promise<FeedSyncSyncResult> {
  const now = options.now ?? new Date()
  const nowIso = now.toISOString()
  const account = getFeedSyncAccount(db, accountId)
  const baseResult: FeedSyncSyncResult = {
    ok: false,
    accountId,
    provider: account?.provider ?? 'freshrss',
    flushedOutbox: 0,
    imported: 0,
    updated: 0,
    markedRead: 0,
    markedStarred: 0,
    groups: 0,
  }
  if (!account) return { ...baseResult, error: '同步账号不存在' }
  if (!account.enabled) return { ...baseResult, skippedReason: 'disabled' }
  const rawSecret =
    options.secret !== undefined
      ? options.secret
      : (options.readSecret?.(accountId) ?? null)
  if (!rawSecret) return { ...baseResult, skippedReason: 'missing_secret' }

  let client: FeedSyncClient
  try {
    client = createFeedSyncClient(account.provider, {
      baseUrl: account.baseUrl,
      credentials: resolveCredentials(account, rawSecret),
      allowLanSelfHosted: account.allowLanSelfHosted,
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    recordAccountFailure(db, account, message, nowIso)
    return { ...baseResult, error: message }
  }

  try {
    const flushResult = await flushOutbox(db, accountId, client)
    if (flushResult.error) {
      recordAccountFailure(db, account, flushResult.error, nowIso)
      return { ...baseResult, flushedOutbox: flushResult.flushed, error: flushResult.error }
    }

    const groups = await syncRemoteGroups(db, account, client, nowIso)
    const remoteItems = await client.listItems({ limit: options.limit ?? 100 })
    const ingest = ingestWatchItems({
      boardKey: `feedsync:${accountId}`,
      sourceLabel: account.name || account.provider,
      region: regionForTitle(remoteItems[0]?.title ?? ''),
      networkTier: 'global',
      category: 'hot',
      items: remoteItems.map((item) => ({
        id: item.remoteId,
        title: item.title,
        url: item.url,
        excerpt: item.summary,
        ...(item.publishedAt ? { publishedAt: item.publishedAt } : {}),
        ...(item.audioUrl ? { audioUrl: item.audioUrl } : {}),
        ...(item.audioMime ? { audioMime: item.audioMime } : {}),
        ...(item.audioDurationSec ? { audioDurationSec: item.audioDurationSec } : {}),
      })),
      now,
      dbInfo: db,
    })

    const upsertMap = db.prepare(
      `INSERT INTO feed_sync_item_map (account_id, remote_id, local_source_id, remote_state, synced_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(account_id, remote_id) DO UPDATE SET
         local_source_id = excluded.local_source_id,
         remote_state = excluded.remote_state,
         synced_at = excluded.synced_at`,
    )
    const readKeys: string[] = []
    let markedStarred = 0
    for (const item of remoteItems) {
      const localSourceId = localSourceIdForItem(db, item)
      if (!localSourceId) continue
      upsertMap.run(accountId, item.remoteId, localSourceId, item.read ? 'read' : 'unread', nowIso)
      if (item.read) {
        const key = toUrlReadKey(item.url)
        if (key) readKeys.push(key)
      }
      if (item.starred) markedStarred += 1
    }
    if (readKeys.length > 0) {
      markReadItems(readKeys, db, nowIso, { skipFeedSyncOutbox: true })
    }

    db.prepare(
      `UPDATE feed_sync_accounts
       SET last_synced_at = ?, last_success_at = ?, last_error = NULL, consecutive_failures = 0,
           cooldown_until = NULL, item_count = ?, updated_at = ?
       WHERE id = ?`,
    ).run(nowIso, nowIso, remoteItems.length, nowIso, accountId)

    return {
      ok: true,
      accountId,
      provider: account.provider,
      flushedOutbox: flushResult.flushed,
      imported: ingest.imported,
      updated: ingest.updated,
      markedRead: readKeys.length,
      markedStarred,
      groups,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    recordAccountFailure(db, account, message, nowIso)
    return { ...baseResult, error: message }
  }
}

export async function syncAllEnabledFeedSyncAccounts(
  db: DatabaseSync,
  options: FeedSyncSyncOptions = {},
): Promise<FeedSyncSyncResult[]> {
  const rows = db
    .prepare('SELECT id FROM feed_sync_accounts WHERE enabled = 1 ORDER BY updated_at ASC')
    .all() as DbRow[]
  const results: FeedSyncSyncResult[] = []
  for (const row of rows) {
    const id = String(row.id ?? '')
    if (!id) continue
    try {
      results.push(await syncFeedSyncAccount(db, id, options))
    } catch (error) {
      results.push({
        ok: false,
        accountId: id,
        provider: 'freshrss',
        flushedOutbox: 0,
        imported: 0,
        updated: 0,
        markedRead: 0,
        markedStarred: 0,
        groups: 0,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  return results
}

/* ------------------------------------------------------------------ */
/* OPML 2.0 tree ↔ SQLite feed_groups                                  */
/* ------------------------------------------------------------------ */

function opmlGroupId(parentId: string | null, name: string, index: number): string {
  return `opml:${hash(`${parentId ?? 'root'}|${name}|${index}`)}`
}

function insertOpmlNodes(
  db: DatabaseSync,
  nodes: OpmlTreeNode[],
  parentId: string | null,
  source: string,
  nowIso: string,
  counters: { folders: number; feeds: number },
): void {
  let index = 0
  for (const node of nodes) {
    if (node.kind === 'folder') {
      const groupId = opmlGroupId(parentId, node.title, index)
      db.prepare(
        `INSERT INTO feed_groups (id, name, parent_id, sort_order, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, parent_id = excluded.parent_id,
           sort_order = excluded.sort_order, source = excluded.source, updated_at = excluded.updated_at`,
      ).run(groupId, node.title.slice(0, 120), parentId, index, source, nowIso, nowIso)
      counters.folders += 1
      insertOpmlNodes(db, node.children, groupId, source, nowIso, counters)
    } else {
      if (parentId) {
        db.prepare(
          `INSERT OR IGNORE INTO feed_group_members (group_id, feed_url, feed_title, created_at)
           VALUES (?, ?, ?, ?)`,
        ).run(parentId, node.url, node.title.slice(0, 160), nowIso)
      }
      counters.feeds += 1
    }
    index += 1
  }
}

export function importOpmlTreeToDb(
  db: DatabaseSync,
  tree: OpmlParseTreeResult,
  nowIso: string = new Date().toISOString(),
): { folders: number; feeds: number } {
  const counters = { folders: 0, feeds: 0 }
  insertOpmlNodes(db, [...tree.folders, ...tree.feeds], null, 'opml', nowIso, counters)
  return counters
}

export function exportOpmlTreeFromDb(
  db: DatabaseSync,
  extraRootFeeds: OpmlFeedNode[] = [],
): { groups: Array<{ name: string; children: OpmlTreeNode[] }>; feeds: OpmlFeedNode[] } {
  const groupRows = db
    .prepare('SELECT id, name, parent_id, sort_order FROM feed_groups ORDER BY sort_order ASC, id ASC')
    .all() as DbRow[]
  const memberRows = db
    .prepare('SELECT group_id, feed_url, feed_title FROM feed_group_members ORDER BY created_at ASC, feed_url ASC')
    .all() as DbRow[]
  const membersByGroup = new Map<string, OpmlFeedNode[]>()
  for (const row of memberRows) {
    const groupId = String(row.group_id ?? '')
    if (!groupId) continue
    const list = membersByGroup.get(groupId) ?? []
    list.push({
      kind: 'feed',
      title: String(row.feed_title || row.feed_url || '').slice(0, 120),
      url: String(row.feed_url ?? ''),
    })
    membersByGroup.set(groupId, list)
  }
  const childrenByParent = new Map<string, DbRow[]>()
  for (const row of groupRows) {
    const parentId = row.parent_id == null ? '__root__' : String(row.parent_id)
    const list = childrenByParent.get(parentId) ?? []
    list.push(row)
    childrenByParent.set(parentId, list)
  }
  const buildNodes = (parentKey: string): OpmlTreeNode[] => {
    const out: OpmlTreeNode[] = []
    for (const row of childrenByParent.get(parentKey) ?? []) {
      const id = String(row.id ?? '')
      const folder: OpmlFolderNode = {
        kind: 'folder',
        title: String(row.name ?? '未命名分组'),
        children: [...(membersByGroup.get(id) ?? []), ...buildNodes(id)],
      }
      out.push(folder)
    }
    return out
  }
  const rootNodes = buildNodes('__root__')
  const groups: Array<{ name: string; children: OpmlTreeNode[] }> = []
  const feeds: OpmlFeedNode[] = []
  for (const node of rootNodes) {
    if (node.kind === 'folder') groups.push({ name: node.title, children: node.children })
    else feeds.push(node)
  }
  for (const feed of extraRootFeeds) {
    if (feed.url && !feeds.some((f) => f.url === feed.url)) feeds.push(feed)
  }
  return { groups, feeds }
}
