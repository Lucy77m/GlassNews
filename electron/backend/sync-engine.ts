import { cleanBatch } from './source-hygiene'
import './dom-parser-node'
import { recordObservationRun, recordTopicObservations, type ObservedSource } from './observation-history'
import type { BackendAdapterSyncResult, BackendFeedSource, BackendSyncAllOptions, BackendSyncAllResult, BackendSyncProgress, BackendSyncResult, BackendSyncStatus, BackendTopicRefreshResult, FeedSubscription, SourceAdapterStatus } from '../../src/contracts/backend'
import type { NetworkMode, Platform } from '../../src/contracts/glassnews'
import { captureDatabaseCancellation, getDatabaseRevision, type DbRow } from './database'
import { runtime } from '../stability/runtime'
import { classifyNetError, type FetchLike } from './net-client'
import { guardRawItems } from './domain-guard'
import { createSourceSyncFetch } from './source-sync-fetch'
import type { RouteTracker, SourceRoutingConfig } from '../../src/contracts/source-routing'
import { requestAdapterItems, requestRssFeed } from './source-requests'
import { ensureAdapterState, ensureFeedState, isSourceInCooldown, readSourceHealth, recordSourceHealth, resetSourceBackoff, sourceTelemetry } from './source-health'
import { getAdapterById, listRegisteredAdapters } from './sources/desktop-registry'
import type { AdapterContext } from './sources/types'
import { normalizeFeedUrl, safeUrl, resolveSensitivityThreshold, type FeedSyncMeta, sourceFromEntry, sourceFromRawItem, db, runWithConcurrency, savePublisherBatch } from './source-utils'
import { loadMatchCandidates, reconcileEmbeddingReranks, saveSource, updateMetrics, getBackendTopicDetail, type EmbeddingReconcileOptions } from './topic-store'
import { EMBEDDING_DEFAULT_MAX_CALLS_PER_SYNC, EmbeddingRerankQuota } from './embedding-rerank-runtime'
import { captureAdapterBoard, recordAdapterBoardObservation, type BoardObservation } from './lifecycle'
import { writeSnapshot } from './snapshots'
import { refreshProvenanceForTopics } from './rumor-engine'
import type { CandidateIndex } from './clustering'
import { listEnabledWebWatchIds, syncWebWatchSource } from './web-watch-engine'
import { listEnabledSearchWatchIds, syncSearchWatchFeed } from './search-watch-engine'
import { syncFeedSyncAccount } from './feed-sync-engine'
import { applySourceAudioColumns, validatePodcastAudio } from './podcast-audio'
import { createSyncProgressTracker } from '../../src/core/state-honesty-pure'
import { readStoredSettings } from '../settings-service'
import { syncLimit } from './sync-limit'

function concurrency() {
  try { return syncLimit(readStoredSettings()) }
  catch { return syncLimit(undefined) }
}
type BatchCandidates = { current?: CandidateIndex }
type SyncControl = {
  shouldCancel?: () => boolean
  sourceRouting?: SourceRoutingConfig
  embeddingRerank?: EmbeddingReconcileOptions
  rerankQuota?: EmbeddingRerankQuota
  onSyncProgress?: (progress: BackendSyncProgress) => void
}
const canceledSync = {
  ok: false as const, imported: 0, updated: 0,
  error: '工作台正在恢复或关闭，本次同步已取消。',
}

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
  control: SyncControl = {},
): Promise<BackendTopicRefreshResult> {
  const shouldCancel = captureDatabaseCancellation(control.shouldCancel)
  const syncResults = await syncBackendFeeds(urls, undefined, undefined, { ...control, shouldCancel })
  if (shouldCancel()) return { ok: false, syncResults, error: canceledSync.error }
  const detail = getBackendTopicDetail(topicId)
  return {
    ok: Boolean(detail) && syncResults.every((result) => result.ok),
    detail: getBackendTopicDetail(topicId) ?? detail ?? undefined,
    syncResults,
    error: detail ? undefined : '议题不存在',
  }
}

const running = new Map<string,Promise<unknown>>()
function once<T>(sourceKey: string, start: () => Promise<T>, shouldCancel?: () => boolean): Promise<T> {
  if (shouldCancel?.()) return start()
  const key = `${getDatabaseRevision()}:${sourceKey}`
  const existing = running.get(key)
  if (existing) return existing as Promise<T>
  const task = start().finally(()=>running.delete(key))
  running.set(key,task)
  return task
}
export function hasRunningSync(){ return running.size > 0 }

export function syncBackendFeed(...args:Parameters<typeof fetchFeed>) {
  const rawUrl = args[0].trim()
  let key = rawUrl
  try { key = normalizeFeedUrl(safeUrl(rawUrl).toString()) } catch { /* fetchFeed returns the existing invalid-URL result */ }
  return once('rss:' + key, () => fetchFeed(...args), args[2]?.shouldCancel)
}
async function fetchFeed(
  url: string,
  meta?: FeedSyncMeta,
  options: SyncControl & { bypassCooldown?: boolean; fetchImpl?: FetchLike; timeoutMs?: number; retries?: number; batch?: BatchCandidates } = {},
): Promise<BackendSyncResult> {
  const shouldCancel = captureDatabaseCancellation(options.shouldCancel)
  const canceled = { ...canceledSync, clusters: 0 }
  if (shouldCancel()) return canceled
  const normalized = url.trim()
  if (!normalized) {
    return { ok: false, imported: 0, updated: 0, clusters: Number(db().prepare('SELECT COUNT(*) AS n FROM topics').get()?.n ?? 0), error: '订阅地址为空' }
  }
  let canonical: string
  try {
    canonical = normalizeFeedUrl(safeUrl(normalized).toString())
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
  if (options.bypassCooldown !== true && isSourceInCooldown(state?.cooldown_until)) {
    return { ...empty(), ok: false, skipped: true, skippedReason: 'cooldown' }
  }
  if (options.bypassCooldown === true) resetSourceBackoff(target)
  const started = Date.now()
  let httpStatus: number | undefined
  const tracker: RouteTracker = {}
  const routeFetch = options.fetchImpl ?? createSourceSyncFetch(
    { url: canonical, networkTier: meta?.networkTier ?? 'cn-direct' }, options.sourceRouting,
    { keys: [canonical, normalized], tracker, isAborted: shouldCancel },
  )
  const feedBoard = `feed:${String(state?.id ?? feedId)}`
  const feedTier = meta?.networkTier ?? 'cn-direct'
  const rerankSourceIds: string[] = []
  try {
    const etag = typeof state?.etag === 'string' ? state.etag : undefined
    const lastModified = typeof state?.last_modified === 'string' ? state.last_modified : undefined
    const { response, entries: incoming } = await requestRssFeed(canonical, {
      fetchImpl: routeFetch, timeoutMs: options.timeoutMs, retries: options.retries, etag, lastModified,
    }, 30)
    if (shouldCancel() || !database.isOpen) return canceled
    httpStatus = response.status
    const telemetry = {
      ok: true, httpStatus, latencyMs: Date.now() - started,
      errorKind: response.notModified ? 'not_modified' as const : 'ok' as const,
    }
    if (response.notModified) {
      savePublisherBatch(() => {
        recordSourceHealth(target, telemetry)
        recordObservationRun(database, feedBoard, new Date().toISOString(), feedTier, 'unchanged')
        database.prepare('UPDATE feeds SET etag = ?, last_modified = ? WHERE url = ?')
          .run(response.etag ?? etag ?? null, response.lastModified ?? lastModified ?? null, canonical)
      })
      return {
        ...empty(), ...telemetry, notModified: true,
        routeUsed: tracker.routeUsed, switchedFrom: tracker.switchedFrom,
      }
    }
    const entries = cleanBatch(incoming, 'rss')
    if (!entries.length) throw new Error('未解析到 RSS/Atom 条目')
    const outcome = savePublisherBatch(() => {
      let imported = 0
      let updated = 0
      const affected = new Set<string>()
      const nowIso = new Date().toISOString()
      const boardKey = feedBoard
      const previousBoard = captureAdapterBoard(database, boardKey)
      database.prepare('DELETE FROM current_board WHERE platform=?').run(boardKey)
      const observations: BoardObservation[] = []
      const history: ObservedSource[] = []
      const candidates = options.batch ? options.batch.current ??= loadMatchCandidates() : loadMatchCandidates()
      const previousEntry = database.prepare(`
        SELECT s.id FROM sources s JOIN feed_sources fs ON fs.source_id = s.id
        WHERE fs.feed_id = ? AND s.url = ? AND json_valid(s.raw_payload)
          AND json_extract(s.raw_payload, '$.id') = ? LIMIT 2
      `)
      for (const [idx, entry] of entries.entries()) {
        const source = sourceFromEntry(entry, canonical, nowIso, meta, idx + 1)
        if (entry.id && entry.url) {
          const matches = previousEntry.all(String(state?.id ?? feedId), source.url, entry.id)
          if (matches.length === 1) source.id = String(matches[0].id)
        }
        const result = saveSource(
          source,
          entry,
          undefined,
          false,
          meta?.sensitivity ?? 0.24,
          candidates,
        )
        if (entry.audioUrl) {
          const audio = validatePodcastAudio({
            url: entry.audioUrl,
            mime: entry.audioMime,
            durationSec: entry.audioDurationSec,
          })
          if (audio) applySourceAudioColumns(database, result.sourceId, audio)
        }
        database.prepare('INSERT OR IGNORE INTO feed_sources VALUES (?,?)').run(String(state?.id ?? feedId),result.sourceId)
        database.prepare('INSERT OR REPLACE INTO current_board VALUES (?,?,?)').run(boardKey, result.sourceId, nowIso)
        history.push({ ...result, source, publishedAt: entry.publishedAt })
        observations.push({ sourceId: result.sourceId, rank: source.sourceRank, heatRaw: source.heatRaw, engagementScore: source.engagementScore })
        if (result.inserted) imported += 1
        else if (result.changed) updated += 1
        if (result.inserted || result.changed) {
          affected.add(result.topicId)
          rerankSourceIds.push(result.sourceId)
        }
      }
      recordAdapterBoardObservation(database, boardKey, observations, `${boardKey}:${nowIso}`, nowIso, previousBoard)
      recordTopicObservations(database, boardKey, nowIso, feedTier, history, previousBoard)
      const affectedTopics = [...affected].sort()
      for (const topicId of affectedTopics) {
        updateMetrics(topicId)
        writeSnapshot(topicId, 'feed_sync')
      }
      refreshProvenanceForTopics(database, affected, nowIso)
      recordSourceHealth(target, telemetry)
      database.prepare('UPDATE feeds SET title = COALESCE(?, title), etag = ?, last_modified = ? WHERE url = ?')
        .run(meta?.sourceLabel ?? null, response.etag ?? null, response.lastModified ?? null, canonical)
      return {
        ...empty(), ...telemetry, imported, updated,
        routeUsed: tracker.routeUsed, switchedFrom: tracker.switchedFrom,
      }
    })
    if (rerankSourceIds.length && !shouldCancel() && database.isOpen) {
      await reconcileEmbeddingReranks(rerankSourceIds, {
        ...options.embeddingRerank,
        quota: options.rerankQuota ?? options.embeddingRerank?.quota,
        candidates: options.batch?.current,
      })
    }
    return outcome
  } catch (error) {
    if (shouldCancel() || !database.isOpen) return canceled
    if (options.batch) options.batch.current = undefined
    const message = error instanceof Error ? error.message : '订阅同步失败'
    const result = {
      ...empty(), ...classifyNetError(error, httpStatus), ok: false,
      latencyMs: Date.now() - started, error: message,
      routeUsed: tracker.routeUsed, switchedFrom: tracker.switchedFrom,
    }
    recordSourceHealth(target, result)
    recordObservationRun(database, feedBoard, new Date().toISOString(), feedTier, 'failed')
    return result
  }
}

export async function syncBackendFeeds(urls: string[], singleSource?: BackendFeedSource, sensitivity?: number, control: SyncControl = {}): Promise<BackendSyncResult[]> {
  const shouldCancel = captureDatabaseCancellation(control.shouldCancel)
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
  const rerankQuota = control.rerankQuota ?? new EmbeddingRerankQuota(control.embeddingRerank?.maxCallsPerSync ?? EMBEDDING_DEFAULT_MAX_CALLS_PER_SYNC)
  return runWithConcurrency(targets, concurrency(), (url) => syncBackendFeed(url, {...meta,sensitivity}, {
    bypassCooldown: true, shouldCancel, sourceRouting: control.sourceRouting,
    embeddingRerank: control.embeddingRerank, rerankQuota,
  }))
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
  return once('adapter:'+args[0],()=>fetchAdapter(...args),args[1]?.shouldCancel)
}
async function fetchAdapter(
  adapterId: Platform,
  options: AdapterContext & SyncControl & { sensitivity?: number; bypassCooldown?: boolean; batch?: BatchCandidates } = {},
): Promise<BackendAdapterSyncResult> {
  const shouldCancel = captureDatabaseCancellation(options.shouldCancel)
  const started = Date.now()
  const canceled = () => ({ ...canceledSync, adapterId, itemCount: 0, durationMs: Date.now() - started })
  if (shouldCancel()) return canceled()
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

  const target = { table: 'source_adapters_state', key: adapter.id } as const
  ensureAdapterState(adapter.id, adapter.defaultEnabled, adapter.networkTier)
  const state = readSourceHealth(target)
  const empty = { adapterId, imported: 0, updated: 0, itemCount: 0 }
  if (options.bypassCooldown !== true && isSourceInCooldown(state?.cooldown_until)) {
    return { ...empty, ok: false, durationMs: 0, skipped: true, skippedReason: 'cooldown' }
  }
  if (options.bypassCooldown === true) resetSourceBackoff(target)
  let httpStatus: number | undefined
  let blockedDomainCount = 0
  const rerankSourceIds: string[] = []
  const tracker: RouteTracker = {}
  const routeFetch = options.fetchImpl ?? createSourceSyncFetch(
    { id: adapter.id, networkTier: adapter.networkTier }, options.sourceRouting,
    { keys: [adapter.id], tracker, isAborted: shouldCancel },
  )
  try {
    const rawItems = await requestAdapterItems(adapter, { ...options, fetchImpl: routeFetch }, (response) => {
      httpStatus = response.status
    })
    if (shouldCancel()) return canceled()
    if (rawItems.length === 0) {
      throw new Error(`${adapter.label} 返回 0 条数据`)
    }
    const guarded = guardRawItems(adapter.id === 'googletrends' ? 'rss' : adapter.id, rawItems)
    blockedDomainCount = guarded.blockedDomainCount
    const cleaned = cleanBatch(guarded.items, adapter.id)
    if (cleaned.length === 0) {
      throw new Error(`${adapter.label} 未解析到条目（域名白名单拦截 ${blockedDomainCount} 条异常链接）`)
    }

    const outcome = savePublisherBatch(() => {
      const nowIso = (options.now ?? new Date()).toISOString()
      let imported = 0
      let updated = 0
      const affectedTopics = new Set<string>()
      const candidates = options.batch ? options.batch.current ??= loadMatchCandidates() : loadMatchCandidates()
      const database = db()
      const previousBoard = captureAdapterBoard(database, adapter.id)
      database.prepare('DELETE FROM current_board WHERE platform=?').run(adapter.id)
      const observations: BoardObservation[] = []
      const history: ObservedSource[] = []
      for (const raw of cleaned) {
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
        database.prepare('INSERT OR REPLACE INTO current_board VALUES (?,?,?)').run(adapter.id,saved.sourceId,nowIso)
        history.push({ ...saved, source, publishedAt: raw.publishedAt })
        observations.push({ sourceId: saved.sourceId, rank: source.sourceRank, heatRaw: source.heatRaw, engagementScore: source.engagementScore })
        if (saved.inserted) imported += 1
        else if (saved.changed) updated += 1
        if (saved.inserted || saved.changed) {
          affectedTopics.add(saved.topicId)
          rerankSourceIds.push(saved.sourceId)
        }
      }
      recordAdapterBoardObservation(database, adapter.id, observations, `adapter:${adapter.id}:${nowIso}`, nowIso, previousBoard)

      recordTopicObservations(database, adapter.id, nowIso, adapter.networkTier, history, previousBoard)
      for (const topicId of [...affectedTopics].sort()) {
        updateMetrics(topicId)
        writeSnapshot(topicId, 'feed_sync')
      }
      refreshProvenanceForTopics(database, affectedTopics, nowIso)

      const durationMs = Date.now() - started
      const telemetry = { ok: true, httpStatus, errorKind: 'ok' as const, latencyMs: durationMs }
      recordSourceHealth(target, telemetry)
      db().prepare('UPDATE source_adapters_state SET item_count = ? WHERE adapter_id = ?')
        .run(guarded.items.length, adapterId)
      return {
        ...telemetry, adapterId, imported, updated,
        itemCount: guarded.items.length, durationMs,
        routeUsed: tracker.routeUsed, switchedFrom: tracker.switchedFrom, blockedDomainCount,
      }
    })
    if (rerankSourceIds.length && !shouldCancel()) {
      await reconcileEmbeddingReranks(rerankSourceIds, {
        ...options.embeddingRerank,
        quota: options.rerankQuota ?? options.embeddingRerank?.quota,
        candidates: options.batch?.current,
      })
    }
    return outcome
  } catch (error) {
    if (shouldCancel()) return canceled()
    if (options.batch) options.batch.current = undefined
    const message = error instanceof Error ? error.message : `${adapter.label} 同步失败`
    const durationMs = Date.now() - started
    const result = {
      ...empty, ...classifyNetError(error, httpStatus), ok: false, durationMs, latencyMs: durationMs, error: message,
      routeUsed: tracker.routeUsed, switchedFrom: tracker.switchedFrom, blockedDomainCount,
    }
    recordSourceHealth(target, result)
    recordObservationRun(db(), adapter.id, (options.now ?? new Date()).toISOString(), adapter.networkTier, 'failed')
    return result
  }
}

export async function syncBackendAll(
  options: BackendSyncAllOptions & AdapterContext & SyncControl & {
    sensitivity?: number
    feedSyncSecretLookup?: (accountId: string) => string | null
    maxEmbeddingCallsPerSync?: number
  } = {},
): Promise<BackendSyncAllResult> {
  const shouldCancel = captureDatabaseCancellation(options.shouldCancel)
  const networkMode: NetworkMode = options.networkMode ?? 'cn-direct'
  const canceled = (): BackendSyncAllResult => ({
    ok: false, networkMode, syncedAt: new Date().toISOString(),
    adapterResults: [], feedResults: [], totalImported: 0, clusters: 0,
  })
  if (shouldCancel()) return canceled()
  const sensitivity = options.sensitivity ?? resolveSensitivityThreshold(options.clusterSensitivity)
  const registered = listRegisteredAdapters(networkMode)
  const enabledSet = options.enabledAdapterIds ? new Set(options.enabledAdapterIds) : null
  const targets = registered.filter((adapter) =>
    enabledSet ? enabledSet.has(adapter.id) : adapter.defaultEnabled,
  )


  const feeds: Array<{url: string; meta: FeedSyncMeta}> = []
  const seenFeedUrls = new Set<string>()
  const pushFeed = (url: string, meta: FeedSyncMeta) => {
    const trimmed = url.trim()
    if (!trimmed || seenFeedUrls.has(trimmed)) return
    seenFeedUrls.add(trimmed)
    feeds.push({ url: trimmed, meta })
  }
  for (const url of options.customRssUrls ?? []) {
    pushFeed(url, {sensitivity})
  }
  for (const feed of options.cnRssFeeds ?? []) {
    pushFeed(feed.url, {region: 'cn', networkTier: 'cn-direct', defaultCategory: feed.category ?? 'tech', sourceLabel: feed.label, sensitivity})
  }
  if (networkMode === 'global') {
    for (const feed of options.globalRssFeeds ?? []) {
      pushFeed(feed.url, {region: 'en', networkTier: 'global', defaultCategory: feed.category ?? 'hot', sourceLabel: feed.label, sensitivity})
    }
  }
  // Share one six-slot queue. Slow adapters must not block the first RSS request.
  const batch: BatchCandidates = {}
  const rerankQuota = options.rerankQuota ?? new EmbeddingRerankQuota(
    options.maxEmbeddingCallsPerSync ?? options.embeddingRerank?.maxCallsPerSync ?? EMBEDDING_DEFAULT_MAX_CALLS_PER_SYNC,
  )
  const watchDatabase = db()
  const webWatchIds = runtime.safe ? [] : listEnabledWebWatchIds(watchDatabase)
  const searchWatchIds = listEnabledSearchWatchIds(watchDatabase)
  type WatchEnvelope = {
    __watchKind: 'web_watch' | 'search_watch' | 'feed_sync'
    result: import('../../src/contracts/r20').WebWatchSyncResult | import('../../src/contracts/r20').SearchWatchSyncResult | import('../../src/contracts/r21').FeedSyncSyncResult
  }
  let feedSyncAccountIds: string[] = []
  try {
    feedSyncAccountIds = (watchDatabase.prepare('SELECT id FROM feed_sync_accounts WHERE enabled = 1').all() as DbRow[])
      .map((row) => String(row.id ?? ''))
      .filter(Boolean)
  } catch {
    feedSyncAccountIds = []
  }
  const tasks: Array<() => Promise<BackendAdapterSyncResult | BackendSyncResult | WatchEnvelope>> = [
    ...targets.map(adapter => () => syncBackendAdapter(adapter.id, {
      fetchImpl: options.fetchImpl, timeoutMs: options.timeoutMs,
      retries: options.retries, now: options.now, sensitivity, batch, shouldCancel,
      bypassCooldown: options.bypassCooldown === true, sourceRouting: options.sourceRouting,
      embeddingRerank: options.embeddingRerank, rerankQuota,
    })),
    ...feeds.map(feed => () => syncBackendFeed(feed.url, feed.meta, {
      ...options, batch, shouldCancel, embeddingRerank: options.embeddingRerank, rerankQuota,
    })),
    ...webWatchIds.map(id => async (): Promise<WatchEnvelope> => ({
      __watchKind: 'web_watch',
      result: await syncWebWatchSource(watchDatabase, id, {
        fetchImpl: options.fetchImpl, timeoutMs: options.timeoutMs, now: options.now,
        shouldCancel, sensitivity, sourceRouting: options.sourceRouting, batch,
      }),
    })),
    ...searchWatchIds.map(id => async (): Promise<WatchEnvelope> => ({
      __watchKind: 'search_watch',
      result: await syncSearchWatchFeed(watchDatabase, id, {
        fetchImpl: options.fetchImpl, timeoutMs: options.timeoutMs, now: options.now,
        shouldCancel, sensitivity, sourceRouting: options.sourceRouting, batch,
      }),
    })),
    ...feedSyncAccountIds.map(id => async (): Promise<WatchEnvelope> => ({
      __watchKind: 'feed_sync',
      result: await syncFeedSyncAccount(watchDatabase, id, {
        readSecret: options.feedSyncSecretLookup,
        bypassCooldown: options.bypassCooldown === true,
        shouldCancel,
        fetchImpl: options.fetchImpl as unknown as import('./feed-sync-protocols').FeedSyncFetchImpl | undefined,
        now: options.now,
        timeoutMs: options.timeoutMs,
      }),
    })),
  ]
  const taskLabels: string[] = [
    ...targets.map(adapter => adapter.label),
    ...feeds.map(feed => feed.meta?.sourceLabel?.trim() || feed.url),
    ...webWatchIds.map(id => `web-watch:${id}`),
    ...searchWatchIds.map(id => `search-watch:${id}`),
    ...feedSyncAccountIds.map(id => `feed-sync:${id}`),
  ]
  const totalTasks = tasks.length
  const progressTracker = createSyncProgressTracker(networkMode, totalTasks, options.onSyncProgress)
  if (totalTasks > 0) progressTracker.start(taskLabels[0])
  const results = await runWithConcurrency(
    tasks.map((task, index) => ({ task, label: taskLabels[index] ?? '' })),
    concurrency(),
    async ({ task, label }) => {
      try {
        return await task()
      } finally {
        progressTracker.step(label)
      }
    },
  )
  if (shouldCancel && shouldCancel()) return canceled()
  progressTracker.finish()
  if (shouldCancel()) return canceled()
  const watchEnvelopes = results.filter((r): r is WatchEnvelope => '__watchKind' in r)
  const settled = results.filter((r): r is BackendAdapterSyncResult => 'adapterId' in r)
  const feedResults = results.filter((r): r is BackendSyncResult => !('adapterId' in r) && !('__watchKind' in r))

  const clientsCount = Number((db().prepare('SELECT COUNT(*) as cnt FROM topics').get() as DbRow | undefined)?.cnt ?? 0)
  for (const envelope of watchEnvelopes) {
    if (envelope.__watchKind === 'feed_sync') {
      const fsResult = envelope.result as import('../../src/contracts/r21').FeedSyncSyncResult
      feedResults.push({
        ok: fsResult.ok,
        feedId: fsResult.accountId,
        imported: fsResult.imported,
        updated: fsResult.updated,
        clusters: clientsCount,
        ...(fsResult.skippedReason ? { skipped: true } : {}),
        ...(fsResult.skippedReason === 'cooldown' ? { skippedReason: 'cooldown' as const } : {}),
        ...(fsResult.error ? { error: fsResult.error } : {}),
      })
      continue
    }
    const result = envelope.result as import('../../src/contracts/r20').WebWatchSyncResult | import('../../src/contracts/r20').SearchWatchSyncResult
    feedResults.push({
      ok: result.ok,
      feedId: result.feedId,
      imported: result.imported,
      updated: result.updated,
      clusters: clientsCount,
      ...(result.error ? { error: result.error } : {}),
    })
  }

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
