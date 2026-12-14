import type { BackendAdapterSyncResult, BackendFeedSource, BackendSyncAllOptions, BackendSyncAllResult, BackendSyncResult, BackendSyncStatus, BackendTopicRefreshResult, FeedSubscription, SourceAdapterStatus } from '../../src/contracts/backend'
import type { NetworkMode, Platform } from '../../src/contracts/glassnews'
import { type DbRow } from './database'
import { parseFeedXml } from './feed-parser'
import { fetchText } from './net-client'
import { getAdapterById, listRegisteredAdapters } from './sources/registry'
import type { AdapterContext } from './sources/types'
import { hash, normalizeUrl, safeUrl, resolveSensitivityThreshold, type FeedSyncMeta, sourceFromEntry, sourceFromRawItem, db, runWithConcurrency, savePublisherBatch } from './source-utils'
import { loadMatchCandidates, saveSource, updateMetrics, getBackendTopicDetail } from './topic-store'
import { writeSnapshot } from './snapshots'

export const feedPayloadCache = new Map<string, string>()

const SYNC_CONCURRENCY_LIMIT = 6

async function fetchFeed(url: string): Promise<string> {
  const parsed = safeUrl(url)
  const cacheKey = parsed.toString()
  let failure: unknown
  const deadline = Date.now() + 10_000
  for (const delay of [0, 250, 750]) {
    if (Date.now() + delay >= deadline) break
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
    try {
      const text = await fetchText(parsed.toString(), {
        retries: 0,
        timeoutMs: Math.max(1, deadline - Date.now()),
        maxBytes: 4_000_000,
        headers: {
          Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.1',
        },
      })
      feedPayloadCache.set(cacheKey, text)
      return text
    } catch (error) {
      failure = error
      if (error instanceof Error && /Body is unusable/i.test(error.message) && feedPayloadCache.has(cacheKey)) {
        return feedPayloadCache.get(cacheKey)!
      }
      if (error instanceof Error && /返回状态 4\d\d|超过 .* 限制|不能访问|仅支持/.test(error.message)) {
        break
      }
    }
  }
  throw failure instanceof Error ? failure : new Error('订阅同步失败')
}

export function listBackendFeeds(): FeedSubscription[] {
  return (db().prepare("SELECT feeds.*, (SELECT COUNT(*) FROM sources WHERE platform='rss' AND source_label=feeds.title) AS item_count FROM feeds ORDER BY url").all() as DbRow[]).map((row) => ({
    id: String(row.id),
    url: String(row.url),
    itemCount: Number(row.item_count),
    title: row.title ? String(row.title) : undefined,
    enabled: Boolean(row.enabled),
    lastSyncedAt: row.last_synced_at ? String(row.last_synced_at) : undefined,
    lastError: row.last_error ? String(row.last_error) : undefined,
  }))
}

export function listBackendSyncStatus(): BackendSyncStatus[] {
  return listBackendFeeds().map((feed) => ({
    feedId: feed.id,
    url: feed.url,
    lastSyncedAt: feed.lastSyncedAt,
    lastError: feed.lastError,
  }))
}

export async function refreshBackendTopic(
  topicId: string,
  urls: string[],
): Promise<BackendTopicRefreshResult> {
  const syncResults = await syncBackendFeeds(urls)
  const detail = getBackendTopicDetail(topicId)
  return {
    ok: Boolean(detail) && syncResults.every((result) => result.ok),
    detail: getBackendTopicDetail(topicId) ?? detail ?? undefined,
    syncResults,
    error: detail ? undefined : '议题不存在',
  }
}

export async function syncBackendFeed(
  url: string,
  meta?: FeedSyncMeta,
): Promise<BackendSyncResult> {
  const normalized = url.trim()
  if (!normalized) {
    return { ok: false, imported: 0, updated: 0, clusters: Number(db().prepare('SELECT COUNT(*) AS n FROM topics').get()?.n ?? 0), error: '订阅地址为空' }
  }
  let canonical: string
  try {
    canonical = normalizeUrl(safeUrl(normalized).toString())
  } catch (error) {
    return {
      ok: false,
      imported: 0,
      updated: 0,
      clusters: Number(db().prepare('SELECT COUNT(*) AS n FROM topics').get()?.n ?? 0),
      error: error instanceof Error ? error.message : '订阅地址无效',
    }
  }
  const feedId = `feed_${hash(canonical)}`
  const database = db()
  database
    .prepare('INSERT OR IGNORE INTO feeds(id, url, title, enabled) VALUES (?, ?, ?, 1)')
    .run(feedId, canonical, meta?.sourceLabel ?? null)
  try {
    const entries = parseFeedXml(await fetchFeed(canonical))
    if (!entries.length) throw new Error('未解析到 RSS/Atom 条目')
    return savePublisherBatch(() => {
      let imported = 0
      const affected = new Set<string>()
      const nowIso = new Date().toISOString()
      const candidates = loadMatchCandidates()
      const limitedEntries = entries.slice(0, 30)
      for (const [idx, entry] of limitedEntries.entries()) {
        const result = saveSource(
          sourceFromEntry(entry, canonical, nowIso, meta, idx + 1),
          entry,
          undefined,
          false,
          meta?.sensitivity ?? 0.24,
          candidates,
        )
        affected.add(result.topicId)
        if (result.inserted) imported += 1
      }
      for (const topicId of affected) {
        updateMetrics(topicId)
        writeSnapshot(topicId, 'feed_sync')
      }
      database
        .prepare('UPDATE feeds SET last_synced_at = ?, last_error = NULL, title = COALESCE(?, title) WHERE id = ?')
        .run(new Date().toISOString(), meta?.sourceLabel ?? null, feedId)
      return {
        ok: true,
        feedId,
        imported,
        updated: limitedEntries.length - imported,
        clusters: Number(db().prepare('SELECT COUNT(*) AS n FROM topics').get()?.n ?? 0),
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : '订阅同步失败'
    database.prepare('UPDATE feeds SET last_error = ? WHERE id = ?').run(message, feedId)
    return {
      ok: false,
      feedId,
      imported: 0,
      updated: 0,
      clusters: Number(db().prepare('SELECT COUNT(*) AS n FROM topics').get()?.n ?? 0),
      error: message,
    }
  }
}

export async function syncBackendFeeds(urls: string[], singleSource?: BackendFeedSource): Promise<BackendSyncResult[]> {
  const targets = [...new Set(urls.map((url) => url.trim()).filter(Boolean))]
  const label = typeof singleSource?.sourceLabel === 'string' ? singleSource.sourceLabel.trim().slice(0, 200) : ''
  const networkTier = singleSource?.networkTier === 'global' ? 'global' : 'cn-direct'
  const category = singleSource?.category
  const meta: FeedSyncMeta | undefined = targets.length === 1 && label ? {
    sourceLabel: label,
    region: networkTier === 'global' ? 'en' : 'cn',
    networkTier,
    defaultCategory: category && ['ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'].includes(category) ? category : 'hot',
  } : undefined
  return runWithConcurrency(targets, SYNC_CONCURRENCY_LIMIT, (url) => syncBackendFeed(url, meta))
}

export function listBackendAdapterStatuses(networkMode?: NetworkMode): SourceAdapterStatus[] {
  const database = db()
  const stateRows = database.prepare('SELECT * FROM source_adapters_state').all() as DbRow[]
  const stateMap = new Map<string, DbRow>(stateRows.map((row) => [String(row.adapter_id), row]))

  return listRegisteredAdapters(networkMode).map((adapter) => {
    const state = stateMap.get(adapter.id)
    return {
      adapterId: adapter.id,
      label: adapter.label,
      networkTier: adapter.networkTier,
      defaultCategory: adapter.defaultCategory,
      enabled: state ? Boolean(state.enabled) : adapter.defaultEnabled,
      hasFullText: adapter.hasFullText,
      lastSyncedAt: state?.last_synced_at ? String(state.last_synced_at) : undefined,
      lastSuccessAt: state?.last_success_at ? String(state.last_success_at) : undefined,
      lastError: state?.last_error ? String(state.last_error) : undefined,
      consecutiveFailures: state ? Number(state.consecutive_failures) : 0,
      itemCount: state ? Number(state.item_count) : 0,
    }
  })
}

export async function syncBackendAdapter(
  adapterId: Platform,
  options: AdapterContext & { sensitivity?: number } = {},
): Promise<BackendAdapterSyncResult> {
  const started = Date.now()
  const adapter = getAdapterById(adapterId)
  if (!adapter) {
    return {
      adapterId,
      ok: false,
      imported: 0,
      updated: 0,
      itemCount: 0,
      durationMs: 0,
      error: `未找到适配器 ${adapterId}`,
    }
  }

  const database = db()
  const nowIso = new Date().toISOString()
  const existingState = database
    .prepare('SELECT consecutive_failures, enabled FROM source_adapters_state WHERE adapter_id = ?')
    .get(adapter.id) as DbRow | undefined

  try {
    const rawItems = await adapter.fetchItems(options)
    if (rawItems.length === 0) {
      throw new Error(`${adapter.label} 返回 0 条数据`)
    }

    return savePublisherBatch(() => {
      let imported = 0
      const affectedTopics = new Set<string>()
      const candidates = loadMatchCandidates()
      for (const raw of rawItems.slice(0, 60)) {
        const source = sourceFromRawItem(
          raw,
          adapter.id,
          adapter.region,
          adapter.networkTier,
          adapter.defaultCategory,
          nowIso,
        )
        const saved = saveSource(
          source,
          raw.rawPayload ?? raw,
          undefined,
          true,
          options.sensitivity ?? 0.24,
          candidates,
        )
        affectedTopics.add(saved.topicId)
        if (saved.inserted) imported += 1
      }

      for (const topicId of affectedTopics) {
        updateMetrics(topicId)
        writeSnapshot(topicId, 'feed_sync')
      }

      database
        .prepare(
          `INSERT OR REPLACE INTO source_adapters_state
            (adapter_id, enabled, network_tier, last_synced_at, last_success_at, last_error, consecutive_failures, item_count)
           VALUES (?, ?, ?, ?, ?, NULL, 0, ?)`,
        )
        .run(
          adapter.id,
          existingState ? Number(existingState.enabled) : adapter.defaultEnabled ? 1 : 0,
          adapter.networkTier,
          nowIso,
          nowIso,
          rawItems.length,
        )

      return {
        adapterId: adapter.id,
        ok: true,
        imported,
        updated: Math.max(0, rawItems.length - imported),
        itemCount: rawItems.length,
        durationMs: Date.now() - started,
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : `${adapter.label} 同步失败`
    const failures = Number(existingState?.consecutive_failures ?? 0) + 1
    database
      .prepare(
        `INSERT INTO source_adapters_state
          (adapter_id, enabled, network_tier, last_synced_at, last_success_at, last_error, consecutive_failures, item_count)
         VALUES (?, ?, ?, ?, NULL, ?, ?, 0)
         ON CONFLICT(adapter_id) DO UPDATE SET
           last_synced_at = excluded.last_synced_at,
           last_error = excluded.last_error,
           consecutive_failures = ?`,
      )
      .run(
        adapter.id,
        existingState ? Number(existingState.enabled) : adapter.defaultEnabled ? 1 : 0,
        adapter.networkTier,
        nowIso,
        message,
        failures,
        failures,
      )

    return {
      adapterId: adapter.id,
      ok: false,
      imported: 0,
      updated: 0,
      itemCount: 0,
      durationMs: Date.now() - started,
      error: message,
    }
  }
}

export async function syncBackendAll(
  options: BackendSyncAllOptions & AdapterContext & { sensitivity?: number } = {},
): Promise<BackendSyncAllResult> {
  const networkMode: NetworkMode = options.networkMode ?? 'cn-direct'
  const sensitivity = options.sensitivity ?? resolveSensitivityThreshold(options.clusterSensitivity)
  const registered = listRegisteredAdapters(networkMode)
  const enabledSet = options.enabledAdapterIds ? new Set(options.enabledAdapterIds) : null
  const targets = registered.filter((adapter) =>
    enabledSet ? enabledSet.has(adapter.id) : adapter.defaultEnabled,
  )


  const feeds: Array<{url: string; meta: FeedSyncMeta}> = []
  for (const url of new Set(options.customRssUrls?.map(url => url.trim()).filter(Boolean))) {
    feeds.push({url, meta: {sensitivity}})
  }
  for (const feed of options.cnRssFeeds ?? []) {
    feeds.push({url: feed.url, meta: {region: 'cn', networkTier: 'cn-direct', defaultCategory: feed.category ?? 'tech', sourceLabel: feed.label, sensitivity}})
  }
  if (networkMode === 'global') {
    for (const feed of options.globalRssFeeds ?? []) {
      feeds.push({url: feed.url, meta: {region: 'en', networkTier: 'global', defaultCategory: feed.category ?? 'hot', sourceLabel: feed.label, sensitivity}})
    }
  }
  // Share one six-slot queue. Slow adapters must not block the first RSS request.
  const tasks = [
    ...targets.map(adapter => () => syncBackendAdapter(adapter.id, {
      fetchImpl: options.fetchImpl, timeoutMs: options.timeoutMs,
      retries: options.retries, now: options.now, sensitivity,
    })),
    ...feeds.map(feed => () => syncBackendFeed(feed.url, feed.meta)),
  ]
  const results = await runWithConcurrency(tasks, SYNC_CONCURRENCY_LIMIT, async task => await task())
  const settled = results.filter((r): r is BackendAdapterSyncResult => 'adapterId' in r)
  const feedResults = results.filter((r): r is BackendSyncResult => !('adapterId' in r))

  const totalImported =
    settled.reduce((sum, item) => sum + item.imported, 0) +
    feedResults.reduce((sum, item) => sum + item.imported, 0)

  const clusters = (db().prepare('SELECT COUNT(*) as cnt FROM topics').get() as DbRow | undefined)?.cnt
  const anyOk = settled.some((r) => r.ok) || feedResults.some((r) => r.ok)

  return {
    ok: anyOk,
    networkMode,
    syncedAt: new Date().toISOString(),
    adapterResults: settled,
    feedResults,
    totalImported,
    clusters: Number(clusters ?? 0),
  }
}
