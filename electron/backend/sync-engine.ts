import type { BackendAdapterSyncResult, BackendFeedSource, BackendSyncAllOptions, BackendSyncAllResult, BackendSyncResult, BackendSyncStatus, BackendTopicRefreshResult, FeedSubscription, SourceAdapterStatus } from '../../src/contracts/backend'
import type { NetworkMode, Platform } from '../../src/contracts/glassnews'
import { type DbRow } from './database'
import { classifyNetError, type FetchLike } from './net-client'
import { requestAdapterItems, requestRssFeed } from './source-requests'
import { ensureAdapterState, ensureFeedState, isSourceInCooldown, readSourceHealth, recordSourceHealth, sourceTelemetry } from './source-health'
import { getAdapterById, listRegisteredAdapters } from './sources/registry'
import type { AdapterContext } from './sources/types'
import { normalizeUrl, safeUrl, resolveSensitivityThreshold, type FeedSyncMeta, sourceFromEntry, sourceFromRawItem, db, runWithConcurrency, savePublisherBatch } from './source-utils'
import { loadMatchCandidates, saveSource, updateMetrics, getBackendTopicDetail } from './topic-store'
import { writeSnapshot } from './snapshots'
import type { CandidateIndex } from './clustering'

const SYNC_CONCURRENCY_LIMIT = 6
type BatchCandidates = { current?: CandidateIndex }

export function listBackendFeeds(): FeedSubscription[] {
  return (db().prepare("SELECT feeds.*, (SELECT COUNT(*) FROM feed_sources WHERE feed_id=feeds.id) AS item_count FROM feeds ORDER BY url").all() as DbRow[]).map((row) => ({
    ...sourceTelemetry(row),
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
    ...feed,
    feedId: feed.id,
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

const running = new Map<string,Promise<unknown>>()
function once<T>(key:string, start:()=>Promise<T>):Promise<T> {
  const existing = running.get(key)
  if (existing) return existing as Promise<T>
  const task = start().finally(()=>running.delete(key))
  running.set(key,task)
  return task
}
export function hasRunningSync(){ return running.size > 0 }

export function syncBackendFeed(...args:Parameters<typeof fetchFeed>) {
  return once('rss:'+args[0].trim(),()=>fetchFeed(...args))
}
async function fetchFeed(
  url: string,
  meta?: FeedSyncMeta,
  options: { bypassCooldown?: boolean; fetchImpl?: FetchLike; timeoutMs?: number; retries?: number; batch?: BatchCandidates } = {},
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
  const database = db()
  const feedId = ensureFeedState(canonical, meta?.sourceLabel)
  const target = { table: 'feeds', key: canonical } as const
  const state = readSourceHealth(target)
  const empty = () => ({
    feedId: String(state?.id ?? feedId), imported: 0, updated: 0,
    clusters: Number(database.prepare('SELECT COUNT(*) AS n FROM topics').get()?.n ?? 0),
  })
  if (!options.bypassCooldown && isSourceInCooldown(state?.cooldown_until)) {
    return { ...empty(), ok: false, skipped: true, skippedReason: 'cooldown' }
  }
  const started = Date.now()
  let httpStatus: number | undefined
  try {
    const etag = typeof state?.etag === 'string' ? state.etag : undefined
    const lastModified = typeof state?.last_modified === 'string' ? state.last_modified : undefined
    const { response, entries } = await requestRssFeed(canonical, {
      fetchImpl: options.fetchImpl, timeoutMs: options.timeoutMs, retries: options.retries, etag, lastModified,
    }, 30)
    httpStatus = response.status
    const telemetry = {
      ok: true, httpStatus, latencyMs: Date.now() - started,
      errorKind: response.notModified ? 'not_modified' as const : 'ok' as const,
    }
    if (response.notModified) {
      savePublisherBatch(() => {
        recordSourceHealth(target, telemetry)
        database.prepare('UPDATE feeds SET etag = ?, last_modified = ? WHERE url = ?')
          .run(response.etag ?? etag ?? null, response.lastModified ?? lastModified ?? null, canonical)
      })
      return { ...empty(), ...telemetry, notModified: true }
    }
    if (!entries.length) throw new Error('未解析到 RSS/Atom 条目')
    return savePublisherBatch(() => {
      let imported = 0
      let updated = 0
      const affected = new Set<string>()
      const nowIso = new Date().toISOString()
      const candidates = options.batch ? options.batch.current ??= loadMatchCandidates() : loadMatchCandidates()
      for (const [idx, entry] of entries.entries()) {
        const result = saveSource(
          sourceFromEntry(entry, canonical, nowIso, meta, idx + 1),
          entry,
          undefined,
          false,
          meta?.sensitivity ?? 0.24,
          candidates,
        )
        database.prepare('INSERT OR IGNORE INTO feed_sources VALUES (?,?)').run(String(state?.id ?? feedId),result.sourceId)
        if (result.inserted) imported += 1
        else if (result.changed) updated += 1
        if (result.inserted || result.changed) affected.add(result.topicId)
      }
      for (const topicId of affected) {
        updateMetrics(topicId)
        writeSnapshot(topicId, 'feed_sync')
      }
      recordSourceHealth(target, telemetry)
      database.prepare('UPDATE feeds SET title = COALESCE(?, title), etag = ?, last_modified = ? WHERE url = ?')
        .run(meta?.sourceLabel ?? null, response.etag ?? null, response.lastModified ?? null, canonical)
      return { ...empty(), ...telemetry, imported, updated }
    })
  } catch (error) {
    if (options.batch) options.batch.current = undefined
    const message = error instanceof Error ? error.message : '订阅同步失败'
    const result = { ...empty(), ...classifyNetError(error, httpStatus), ok: false, latencyMs: Date.now() - started, error: message }
    recordSourceHealth(target, result)
    return result
  }
}

export async function syncBackendFeeds(urls: string[], singleSource?: BackendFeedSource, sensitivity?: number): Promise<BackendSyncResult[]> {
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
  return runWithConcurrency(targets, SYNC_CONCURRENCY_LIMIT, (url) => syncBackendFeed(url, {...meta,sensitivity}, { bypassCooldown: true }))
}

export function listBackendAdapterStatuses(networkMode?: NetworkMode): SourceAdapterStatus[] {
  const database = db()
  const stateRows = database.prepare('SELECT * FROM source_adapters_state').all() as DbRow[]
  const stateMap = new Map<string, DbRow>(stateRows.map((row) => [String(row.adapter_id), row]))

  return listRegisteredAdapters(networkMode).map((adapter) => {
    const state = stateMap.get(adapter.id)
    return {
      ...sourceTelemetry(state),
      adapterId: adapter.id,
      label: adapter.label,
      networkTier: adapter.networkTier,
      defaultCategory: adapter.defaultCategory,
      enabled: state ? Boolean(state.enabled) : adapter.defaultEnabled,
      hasFullText: adapter.hasFullText,
      lastSyncedAt: state?.last_synced_at ? String(state.last_synced_at) : undefined,
      lastError: state?.last_error ? String(state.last_error) : undefined,
      itemCount: state ? Number(state.item_count) : 0,
    }
  })
}

export function syncBackendAdapter(...args:Parameters<typeof fetchAdapter>) {
  return once('adapter:'+args[0],()=>fetchAdapter(...args))
}
async function fetchAdapter(
  adapterId: Platform,
  options: AdapterContext & { sensitivity?: number; bypassCooldown?: boolean; batch?: BatchCandidates } = {},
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

  const nowIso = (options.now ?? new Date()).toISOString()
  const target = { table: 'source_adapters_state', key: adapter.id } as const
  ensureAdapterState(adapter.id, adapter.defaultEnabled, adapter.networkTier)
  const state = readSourceHealth(target)
  const empty = { adapterId, imported: 0, updated: 0, itemCount: 0 }
  if (!options.bypassCooldown && isSourceInCooldown(state?.cooldown_until)) {
    return { ...empty, ok: false, durationMs: 0, skipped: true, skippedReason: 'cooldown' }
  }
  let httpStatus: number | undefined
  try {
    const rawItems = await requestAdapterItems(adapter, options, (response) => {
      httpStatus = response.status
    })
    if (rawItems.length === 0) {
      throw new Error(`${adapter.label} 返回 0 条数据`)
    }

    return savePublisherBatch(() => {
      let imported = 0
      let updated = 0
      const affectedTopics = new Set<string>()
      const candidates = options.batch ? options.batch.current ??= loadMatchCandidates() : loadMatchCandidates()
      db().prepare('DELETE FROM current_board WHERE platform=?').run(adapter.id)
      for (const raw of rawItems) {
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
        db().prepare('INSERT OR REPLACE INTO current_board VALUES (?,?,?)').run(adapter.id,saved.sourceId,nowIso)
        if (saved.inserted) imported += 1
        else if (saved.changed) updated += 1
        if (saved.inserted || saved.changed) affectedTopics.add(saved.topicId)
      }

      for (const topicId of affectedTopics) {
        updateMetrics(topicId)
        writeSnapshot(topicId, 'feed_sync')
      }

      const durationMs = Date.now() - started
      const telemetry = { ok: true, httpStatus, errorKind: 'ok' as const, latencyMs: durationMs }
      recordSourceHealth(target, telemetry)
      db().prepare('UPDATE source_adapters_state SET item_count = ? WHERE adapter_id = ?')
        .run(rawItems.length, adapterId)
      return {
        ...telemetry, adapterId, imported, updated,
        itemCount: rawItems.length, durationMs,
      }
    })
  } catch (error) {
    if (options.batch) options.batch.current = undefined
    const message = error instanceof Error ? error.message : `${adapter.label} 同步失败`
    const durationMs = Date.now() - started
    const result = { ...empty, ...classifyNetError(error, httpStatus), ok: false, durationMs, latencyMs: durationMs, error: message }
    recordSourceHealth(target, result)
    return result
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
  const batch: BatchCandidates = {}
  const tasks = [
    ...targets.map(adapter => () => syncBackendAdapter(adapter.id, {
      fetchImpl: options.fetchImpl, timeoutMs: options.timeoutMs,
      retries: options.retries, now: options.now, sensitivity, batch,
    })),
    ...feeds.map(feed => () => syncBackendFeed(feed.url, feed.meta, { ...options, batch })),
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
