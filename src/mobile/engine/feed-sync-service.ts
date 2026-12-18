/**
 * Stage A3 D5 — R21 FreshRSS (Google Reader API) & Miniflux v1 REST two-way sync for GlassNews Mobile.
 * Credentials live only in the Android Keystore (`feed-sync-secret:<accountId>`). Offline outbox is
 * flushed BEFORE pulling. Remote categories map to the local `feed_groups` folder tree. Single-account
 * isolated failure tolerance; never mutates the user's network mode.
 */
import { createFeedSyncClient, normalizeArticleUrl, sha256Hex } from '@/core'
import type {
  FeedSyncAccount,
  FeedSyncAccountInput,
  FeedSyncProvider,
  FeedSyncSecretPayload,
  FeedSyncSyncResult,
} from '@/contracts/r21'
import { createMobileFeedSyncFetchImpl } from '@/mobile/native/http-bridge'
import {
  createMobileVault,
  feedSyncSecretVaultKey,
  type MobileVaultClient,
} from '@/mobile/native/vault-bridge'
import type {
  MobileFeedGroupMemberRow,
  MobileFeedGroupRow,
  MobileFeedSyncAccountRow,
  MobileFeedSyncOutboxRow,
  MobileRepository,
  MobileSourceRow,
} from '@/mobile/storage'

function newId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function rowToAccount(row: MobileFeedSyncAccountRow): FeedSyncAccount {
  return {
    id: row.id,
    provider: row.provider,
    name: row.name,
    baseUrl: row.base_url,
    username: row.username,
    enabled: row.enabled === 1,
    allowLanSelfHosted: row.allow_lan_self_hosted === 1,
    hasSecretConfigured: row.has_secret_configured === 1,
    ...(row.last_synced_at ? { lastSyncedAt: row.last_synced_at } : {}),
    ...(row.last_success_at ? { lastSuccessAt: row.last_success_at } : {}),
    ...(row.last_error ? { lastError: row.last_error } : {}),
    consecutiveFailures: row.consecutive_failures,
    itemCount: row.item_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function listMobileFeedSyncAccounts(
  repo: MobileRepository,
  vault: MobileVaultClient = createMobileVault(),
): Promise<FeedSyncAccount[]> {
  const rows = await repo.listFeedSyncAccounts()
  const out: FeedSyncAccount[] = []
  for (const row of rows) {
    const hasSecret = await vault.hasSecret(feedSyncSecretVaultKey(row.id)).catch(() => row.has_secret_configured === 1)
    out.push({ ...rowToAccount(row), hasSecretConfigured: hasSecret })
  }
  return out
}

export async function saveMobileFeedSyncAccount(
  repo: MobileRepository,
  input: FeedSyncAccountInput,
  nowIso: string = new Date().toISOString(),
): Promise<{ ok: boolean; account?: FeedSyncAccount; error?: string }> {
  const provider: FeedSyncProvider = input.provider === 'miniflux' ? 'miniflux' : 'freshrss'
  const baseUrl = (input.baseUrl ?? '').trim()
  if (!baseUrl) return { ok: false, error: '自托管服务地址不能为空' }
  if (!/^https:\/\//i.test(baseUrl)) return { ok: false, error: '仅允许 https:// 自托管地址（拒绝明文 HTTP）' }
  const priorRow = input.id ? (await repo.listFeedSyncAccounts()).find((a) => a.id === input.id) ?? null : null
  const id = input.id || newId('feed-sync')
  const row: MobileFeedSyncAccountRow = {
    id,
    provider,
    name: (input.name ?? '').trim().slice(0, 120) || baseUrl.replace(/^https:\/\//, '').slice(0, 120),
    base_url: baseUrl.slice(0, 500),
    username: (input.username ?? '').trim().slice(0, 200),
    enabled: input.enabled === false ? 0 : (priorRow?.enabled ?? 1),
    allow_lan_self_hosted: input.allowLanSelfHosted ? 1 : (priorRow?.allow_lan_self_hosted ?? 0),
    has_secret_configured: priorRow?.has_secret_configured ?? 0,
    last_synced_at: priorRow?.last_synced_at ?? null,
    last_success_at: priorRow?.last_success_at ?? null,
    last_error: priorRow?.last_error ?? null,
    consecutive_failures: priorRow?.consecutive_failures ?? 0,
    item_count: priorRow?.item_count ?? 0,
    created_at: priorRow?.created_at ?? nowIso,
    updated_at: nowIso,
  }
  await repo.upsertFeedSyncAccount(row)
  return { ok: true, account: rowToAccount(row) }
}

export async function saveMobileFeedSyncSecret(
  repo: MobileRepository,
  accountId: string,
  payload: FeedSyncSecretPayload,
  vault: MobileVaultClient = createMobileVault(),
): Promise<{ ok: boolean; masked?: string; error?: string }> {
  const account = (await repo.listFeedSyncAccounts()).find((a) => a.id === accountId)
  if (!account) return { ok: false, error: '账号不存在' }
  const secretText = JSON.stringify({ password: payload.password ?? '', apiToken: payload.apiToken ?? '' })
  await vault.setSecret(feedSyncSecretVaultKey(accountId), secretText)
  const has = await vault.hasSecret(feedSyncSecretVaultKey(accountId))
  await repo.upsertFeedSyncAccount({ ...account, has_secret_configured: has ? 1 : 0, updated_at: new Date().toISOString() })
  return { ok: true, masked: '••••' }
}

export async function deleteMobileFeedSyncSecret(
  repo: MobileRepository,
  accountId: string,
  vault: MobileVaultClient = createMobileVault(),
): Promise<{ ok: boolean }> {
  await vault.deleteSecret(feedSyncSecretVaultKey(accountId))
  const account = (await repo.listFeedSyncAccounts()).find((a) => a.id === accountId)
  if (account) {
    await repo.upsertFeedSyncAccount({ ...account, has_secret_configured: 0, updated_at: new Date().toISOString() })
  }
  return { ok: true }
}

export async function deleteMobileFeedSyncAccount(repo: MobileRepository, id: string): Promise<{ ok: boolean }> {
  await repo.deleteFeedSyncAccount(id)
  return { ok: true }
}

async function readSecret(vault: MobileVaultClient, accountId: string): Promise<FeedSyncSecretPayload | null> {
  const raw = await vault.getSecret(feedSyncSecretVaultKey(accountId))
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as FeedSyncSecretPayload
    return { password: parsed.password ?? '', apiToken: parsed.apiToken ?? '' }
  } catch {
    return null
  }
}

/** Queue an offline read/star action to be flushed on the next sync (single per remote item+action). */
export async function queueMobileFeedSyncOutbox(
  repo: MobileRepository,
  accountId: string,
  remoteItemId: string,
  action: 'read' | 'star',
  value: boolean,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  const existing = await repo.listFeedSyncOutbox(accountId)
  const match = existing.find((o) => o.remote_item_id === remoteItemId && o.action === action)
  const row: MobileFeedSyncOutboxRow = {
    id: match?.id ?? newId('outbox'),
    account_id: accountId,
    remote_item_id: remoteItemId,
    action,
    value: value ? 1 : 0,
    attempts: match?.attempts ?? 0,
    created_at: match?.created_at ?? nowIso,
  }
  await repo.upsertFeedSyncOutbox(row)
}

function itemToSourceRow(
  account: MobileFeedSyncAccountRow,
  item: { remoteId: string; title: string; url: string; summary: string; publishedAt?: string; feedTitle?: string; audioUrl?: string; audioMime?: string; audioDurationSec?: number },
  capturedAt: string,
): MobileSourceRow | null {
  let normalized: string
  try {
    normalized = normalizeArticleUrl(item.url)
  } catch {
    return null
  }
  const id = sha256Hex(`feed-sync:${account.id}:${normalized}`).slice(0, 24)
  return {
    id,
    url: item.url,
    normalized_url: normalized,
    platform: 'rss',
    region: 'cn',
    detected_lang: 'zh-CN',
    title: item.title.slice(0, 300),
    excerpt: item.summary.slice(0, 1200),
    author_handle: item.feedTitle ?? '',
    published_at: item.publishedAt ?? null,
    source_updated_at: null,
    captured_at: capturedAt,
    time_basis: item.publishedAt ? 'published' : 'unknown',
    category: 'general',
    source_rank: null,
    heat_raw: '',
    network_tier: 'global',
    engagement_score: 0,
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    source_label: item.feedTitle ?? account.name,
    content_hash: sha256Hex(`${item.title}\n${item.summary}`).slice(0, 24),
    raw_payload: JSON.stringify({ feedSyncAccountId: account.id, remoteItemId: item.remoteId }),
    external_item_id: item.remoteId.slice(0, 160),
    comment_rss_url: null,
    audio_url: item.audioUrl ?? null,
    audio_mime: item.audioMime ?? null,
    audio_duration_sec: item.audioDurationSec ?? null,
  }
}

async function upsertGroup(repo: MobileRepository, groupId: string, name: string, nowIso: string): Promise<void> {
  const existing = (await repo.listFeedGroups()).find((g) => g.id === groupId)
  const row: MobileFeedGroupRow = {
    id: groupId,
    name,
    parent_id: null,
    sort_order: existing?.sort_order ?? 0,
    source: 'sync',
    created_at: existing?.created_at ?? nowIso,
    updated_at: nowIso,
  }
  await repo.upsertFeedGroup(row)
}

/** Flush outbox, then pull subscriptions + items for a single account (isolated failure tolerance). */
export async function syncMobileFeedSyncAccount(
  repo: MobileRepository,
  accountId: string,
  options: { vault?: MobileVaultClient; now?: Date } = {},
): Promise<FeedSyncSyncResult> {
  const nowIso = (options.now ?? new Date()).toISOString()
  const vault = options.vault ?? createMobileVault()
  const account = (await repo.listFeedSyncAccounts()).find((a) => a.id === accountId)
  if (!account) return { ok: false, accountId, provider: 'freshrss', flushedOutbox: 0, imported: 0, updated: 0, markedRead: 0, markedStarred: 0, groups: 0, error: '账号不存在' }
  const provider = account.provider
  if (account.enabled !== 1) return { ok: false, accountId, provider, flushedOutbox: 0, imported: 0, updated: 0, markedRead: 0, markedStarred: 0, groups: 0, skippedReason: 'disabled' }
  const secret = await readSecret(vault, accountId)
  if (!secret) {
    await repo.upsertFeedSyncAccount({ ...account, last_error: '缺少凭据', updated_at: nowIso })
    return { ok: false, accountId, provider, flushedOutbox: 0, imported: 0, updated: 0, markedRead: 0, markedStarred: 0, groups: 0, skippedReason: 'missing_secret' }
  }

  let flushedOutbox = 0
  let markedRead = 0
  let markedStarred = 0
  let imported = 0
  let updated = 0
  let groups = 0

  try {
    const client = createFeedSyncClient(provider, {
      baseUrl: account.base_url,
      credentials: { username: account.username, password: secret.password, apiToken: secret.apiToken },
      allowLanSelfHosted: account.allow_lan_self_hosted === 1,
      fetchImpl: createMobileFeedSyncFetchImpl({ allowLanSelfHosted: account.allow_lan_self_hosted === 1 }),
    })

    // 1. Flush offline outbox BEFORE pulling.
    const outbox = await repo.listFeedSyncOutbox(accountId)
    const flushedIds: string[] = []
    for (const entry of outbox) {
      try {
        if (entry.action === 'read') {
          await client.markRead(entry.remote_item_id, entry.value === 1)
          markedRead += 1
        } else {
          await client.markStarred(entry.remote_item_id, entry.value === 1)
          markedStarred += 1
        }
        flushedIds.push(entry.id)
        flushedOutbox += 1
      } catch {
        // retain failed outbox entries for retry
      }
    }
    if (flushedIds.length > 0) await repo.deleteFeedSyncOutbox(flushedIds)

    // 2. Pull subscriptions -> feed_groups tree + members.
    const { feeds, categories } = await client.listSubscriptions()
    const groupIdByName = new Map<string, string>()
    for (const category of categories) {
      const groupId = `sync-group:${accountId}:${sha256Hex(category.name).slice(0, 12)}`
      groupIdByName.set(category.name, groupId)
      await upsertGroup(repo, groupId, category.name, nowIso)
      groups += 1
    }
    const existingMembers = new Map(
      (await repo.listFeedGroupMembers()).map((m) => [`${m.group_id}\u0000${m.feed_url}`, m]),
    )
    for (const feed of feeds) {
      const targetGroups = feed.categoryNames.length > 0 ? feed.categoryNames : ['未分类']
      for (const name of targetGroups) {
        const groupId = groupIdByName.get(name) ?? `sync-group:${accountId}:${sha256Hex(name).slice(0, 12)}`
        if (!groupIdByName.has(name)) {
          await upsertGroup(repo, groupId, name, nowIso)
          groupIdByName.set(name, groupId)
          groups += 1
        }
        const key = `${groupId}\u0000${feed.url}`
        if (!existingMembers.has(key)) {
          const member: MobileFeedGroupMemberRow = {
            group_id: groupId,
            feed_url: feed.url,
            feed_title: feed.title,
            created_at: nowIso,
          }
          await repo.upsertFeedGroupMember(member)
        }
      }
    }

    // 3. Pull items -> feed_sync_item_map + local source rows.
    const items = await client.listItems({ limit: 100 })
    const sourceRows: MobileSourceRow[] = []
    for (const item of items) {
      const mapped = await repo.getFeedSyncItemMap(accountId, item.remoteId)
      if (mapped) updated += 1
      else imported += 1
      await repo.upsertFeedSyncItemMap({
        account_id: accountId,
        remote_item_id: item.remoteId,
        local_normalized_url: safeNorm(item.url),
        title: item.title.slice(0, 300),
        published_at: item.publishedAt ?? null,
        mapped_at: nowIso,
      })
      const row = itemToSourceRow(account, item, nowIso)
      if (row) sourceRows.push(row)
    }
    if (sourceRows.length > 0) await repo.upsertSources(sourceRows)

    await repo.upsertFeedSyncAccount({
      ...account,
      last_synced_at: nowIso,
      last_success_at: nowIso,
      last_error: null,
      consecutive_failures: 0,
      item_count: items.length,
      updated_at: nowIso,
    })

    return { ok: true, accountId, provider, flushedOutbox, imported, updated, markedRead, markedStarred, groups }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await repo.upsertFeedSyncAccount({
      ...account,
      last_synced_at: nowIso,
      last_error: message.slice(0, 240),
      consecutive_failures: account.consecutive_failures + 1,
      updated_at: nowIso,
    })
    return { ok: false, accountId, provider, flushedOutbox, imported, updated, markedRead, markedStarred, groups, error: message }
  }
}

function safeNorm(raw: string): string {
  try {
    return normalizeArticleUrl(raw)
  } catch {
    return raw.trim()
  }
}

/** Sync every enabled account (single-account failure isolation); called after `syncMobileAll`. */
export async function syncAllMobileFeedSyncAccounts(
  repo: MobileRepository,
  options: { vault?: MobileVaultClient; now?: Date } = {},
): Promise<FeedSyncSyncResult[]> {
  const accounts = await repo.listFeedSyncAccounts()
  const results: FeedSyncSyncResult[] = []
  for (const account of accounts) {
    if (account.enabled !== 1) continue
    results.push(await syncMobileFeedSyncAccount(repo, account.id, options))
  }
  return results
}
