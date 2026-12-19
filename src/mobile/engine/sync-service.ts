import {
  CandidateIndex,
  DEFAULT_CN_RSS_PRESETS,
  DEFAULT_GLOBAL_RSS_PRESETS,
  SOURCE_PACKS,
  classifyNetError,
  computeClusterHeat,
  fetchText,
  getAdapterById,
  guardRawItems,
  inferTopicCategory,
  listRegisteredAdapters,
  normalizeArticleUrl,
  parseFeedXml,
  resolveReportTime,
  sha256Hex,
  validatePodcastAudio,
  type FetchLike,
  type RawFeedItem,
  type SourceAdapter,
} from '@/core'
import type { Platform, SourceItem, TimeBasis } from '@/contracts/glassnews'
import { getMobileNetworkStatus, type MobileNetworkInfo } from '@/mobile/native/device-bridge'
import { createMobileFetch } from '@/mobile/native/http-bridge'
import { recordMobileReportRevisions } from './front-page-diff-service'
import { recomputeMobileRumorStates } from './rumor-desk-service'
import { queueFeedSyncOutboxForLocalUrl, syncAllMobileFeedSyncAccounts } from './feed-sync-service'
import { syncAllMobileWatches } from './watches-and-discovery-service'
import {
  consumeMobileBackgroundSyncInbox,
  evaluateMobileAutomationRulesAfterSync,
  saveMobileBackgroundSyncConfig,
} from './automation-rules-service'
import { refreshMobileWidgetSnapshot } from './widget-snapshot-service'
import {
  runMobileRetentionCleanup,
  type MobileAdapterStateRow,
  type MobileFeedRow,
  type MobileNetworkTier,
  type MobileRepository,
  type MobileSettings,
  type MobileSourceRow,
  type MobileTimeBasis,
  type MobileTopicRow,
  type MobileTopicSourceRow,
} from '@/mobile/storage'

export const MOBILE_DEFAULT_CONCURRENCY = 4
export const MOBILE_MAX_CONCURRENCY = 4

export interface MobileSyncTask {
  kind: 'adapter' | 'rss'
  id: string
  label: string
  category: string
  networkTier: MobileNetworkTier
  adapter?: SourceAdapter
  rssUrl?: string
  region?: string
}

export interface MobileFrontPageStory {
  topicId: string
  headline: string
  category: string
  heatIndex: number
  distinctPlatforms: number
  sourceCount: number
  updatedAt: string
}

export interface MobileSyncProgress {
  completed: number
  total: number
  currentLabel: string
}

export interface MobileSyncResult {
  syncedAt: string
  totalTasks: number
  succeededTasks: number
  failedTasks: number
  blockedDomainCount: number
  sourceCount: number
  topicCount: number
  frontPage: MobileFrontPageStory[]
  errors: Array<{ id: string; label: string; errorKind: string; message: string }>
}

export interface MobileSyncOptions {
  fetchImpl?: FetchLike
  concurrency?: number
  signal?: AbortSignal
  onProgress?: (progress: MobileSyncProgress) => void
  /** Override tasks directly for deterministic unit tests. */
  tasksOverride?: MobileSyncTask[]
  /** Skip background retention cleanup when false. */
  runRetention?: boolean
  /** Skip full topic rebuild when a targeted sync collected 0 new rows. */
  skipTopicsIfEmpty?: boolean
  /** Skip R17 revision/rank recording + R18 rumor recompute when false. */
  runDerived?: boolean
  /** Skip ecosystem (FreshRSS/Miniflux + Web/Search Watch) sync when false. */
  runEcosystem?: boolean
  /** Skip A4 local automation (background inbox, rule evaluation, widget snapshot) when false. */
  runAutomation?: boolean
}

function safeNormalizeUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  try {
    return normalizeArticleUrl(trimmed)
  } catch {
    return null
  }
}

function toMobileTimeBasis(basis: TimeBasis): MobileTimeBasis {
  if (basis === 'source-published') return 'published'
  if (basis === 'source-updated') return 'source_updated'
  return 'unknown'
}

function toContractTimeBasis(basis: MobileTimeBasis): TimeBasis {
  if (basis === 'published') return 'source-published'
  if (basis === 'source_updated') return 'source-updated'
  return 'unknown'
}

function detectSimpleLang(text: string): string {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja'
  if (/[\uac00-\ud7af]/.test(text)) return 'ko'
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh-CN'
  return 'en'
}

/**
 * Resolve active sync tasks for the given settings & custom feeds.
 * - cn-direct: 22 default adapters + 5 CN RSS presets = 27 default sources
 * - global: all default adapters + CN & global RSS presets = 56 default sources
 * - 11 opt-in packs: cn-direct packs run in both modes; global packs ONLY run in global mode (never mutates networkMode).
 */
export function buildMobileSyncPlan(
  settings: MobileSettings,
  customFeeds: MobileFeedRow[],
): MobileSyncTask[] {
  const disabledSet = new Set(settings.disabledAdapters)
  const tasks: MobileSyncTask[] = []
  const seenIds = new Set<string>()
  const seenRssUrls = new Set<string>()

  const pushTask = (task: MobileSyncTask) => {
    if (seenIds.has(task.id)) return
    if (task.rssUrl) {
      const norm = safeNormalizeUrl(task.rssUrl)
      if (!norm) return
      if (seenRssUrls.has(norm)) return
      seenRssUrls.add(norm)
    }
    seenIds.add(task.id)
    tasks.push(task)
  }

  // 1. Default built-in adapters
  const builtInAdapters = listRegisteredAdapters(settings.networkMode).filter(
    (a) => a.defaultEnabled !== false && !disabledSet.has(a.id),
  )
  for (const adapter of builtInAdapters) {
    pushTask({
      kind: 'adapter',
      id: adapter.id,
      label: adapter.label,
      category: adapter.defaultCategory,
      networkTier: adapter.networkTier,
      adapter,
      region: adapter.region,
    })
  }

  // 2. Default RSS presets
  const cnPresetIds = new Set(DEFAULT_CN_RSS_PRESETS.map((p) => p.id))
  const rssPresets =
    settings.networkMode === 'global'
      ? [...DEFAULT_CN_RSS_PRESETS, ...DEFAULT_GLOBAL_RSS_PRESETS]
      : [...DEFAULT_CN_RSS_PRESETS]
  for (const preset of rssPresets) {
    if (!preset.enabled) continue
    const id = `rss-preset:${preset.id}`
    if (disabledSet.has(id)) continue
    const isCn = cnPresetIds.has(preset.id)
    pushTask({
      kind: 'rss',
      id,
      label: preset.label,
      category: preset.category,
      networkTier: isCn ? 'cn-direct' : 'global',
      rssUrl: preset.url,
      region: isCn ? 'cn' : 'global',
    })
  }

  // 3. Opt-in dual-track source packs (strictly gated by current networkMode)
  const enabledPacks = new Set(settings.enabledSourcePacks)
  for (const pack of SOURCE_PACKS) {
    if (!enabledPacks.has(pack.id)) continue
    if (pack.networkMode === 'global' && settings.networkMode !== 'global') {
      continue
    }
    for (const adapterSpec of pack.adapters) {
      if (disabledSet.has(adapterSpec.id)) continue
      const adapter = getAdapterById(adapterSpec.id)
      if (!adapter) continue
      pushTask({
        kind: 'adapter',
        id: adapter.id,
        label: adapter.label,
        category: adapterSpec.category,
        networkTier: pack.networkMode,
        adapter,
        region: adapter.region,
      })
    }
    for (const feed of pack.feeds) {
      const id = `pack-feed:${feed.id}`
      if (disabledSet.has(id)) continue
      pushTask({
        kind: 'rss',
        id,
        label: feed.label,
        category: feed.category,
        networkTier: pack.networkMode,
        rssUrl: feed.url,
        region: feed.region ?? (pack.networkMode === 'cn-direct' ? 'cn' : 'global'),
      })
    }
  }

  // 4. User custom RSS feeds
  for (const feed of customFeeds) {
    if (feed.enabled !== 1) continue
    pushTask({
      kind: 'rss',
      id: `custom-feed:${feed.id}`,
      label: feed.title || feed.url,
      category: feed.category || 'general',
      networkTier: settings.networkMode,
      rssUrl: feed.url,
      region: settings.networkMode === 'cn-direct' ? 'cn' : 'global',
    })
  }

  return tasks
}

function rawItemToMobileSourceRow(
  item: RawFeedItem,
  task: MobileSyncTask,
  capturedAt: string,
): MobileSourceRow | null {
  const platform: Platform = task.kind === 'adapter' && task.adapter ? task.adapter.id : 'rss'
  const normalizedUrl = safeNormalizeUrl(item.url ?? '')
  if (!normalizedUrl) return null
  const id = sha256Hex(`${platform}:${normalizedUrl}`).slice(0, 24)
  const resolved = resolveReportTime({
    platform,
    declaredPublishedAt: item.publishedAt,
    declaredUpdatedAt: item.sourceUpdatedAt,
    capturedAt,
  })
  const timeBasis = toMobileTimeBasis(resolved.timeBasis)
  const publishedAt = timeBasis === 'unknown' ? null : resolved.publishedAt
  const title = (item.title ?? '').trim()
  const excerpt = (item.excerpt ?? '').trim()
  const detectedLang = detectSimpleLang(`${title} ${excerpt}`)
  const category = inferTopicCategory(`${title} ${excerpt}`, task.category as never) || task.category
  const contentHash = sha256Hex(`${title}\n${excerpt}`).slice(0, 24)
  const rawRec = item as unknown as Record<string, unknown>
  const externalItemId =
    typeof rawRec.externalItemId === 'string' && rawRec.externalItemId.trim()
      ? rawRec.externalItemId.trim().slice(0, 160)
      : null
  const commentRssUrl =
    typeof rawRec.commentRssUrl === 'string' && rawRec.commentRssUrl.trim()
      ? rawRec.commentRssUrl.trim().slice(0, 512)
      : null
  const validatedAudio = validatePodcastAudio({
    url: typeof rawRec.audioUrl === 'string' ? rawRec.audioUrl : undefined,
    mime: typeof rawRec.audioMime === 'string' ? rawRec.audioMime : undefined,
    durationSec: typeof rawRec.audioDurationSec === 'number' ? rawRec.audioDurationSec : undefined,
  })

  return {
    id,
    url: item.url,
    normalized_url: normalizedUrl,
    platform,
    region: task.region ?? 'cn',
    detected_lang: detectedLang,
    title,
    excerpt,
    author_handle: item.authorHandle ?? '',
    published_at: publishedAt,
    source_updated_at: resolved.sourceUpdatedAt ?? null,
    captured_at: capturedAt,
    time_basis: timeBasis,
    category,
    source_rank: typeof item.sourceRank === 'number' ? item.sourceRank : null,
    heat_raw: item.heatRaw ?? '',
    network_tier: task.networkTier,
    engagement_score: typeof item.engagementScore === 'number' ? item.engagementScore : 0,
    is_ai_related: category === 'ai' ? 1 : 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    source_label: task.label,
    content_hash: contentHash,
    raw_payload: JSON.stringify({ channelId: task.id }),
    external_item_id: externalItemId,
    comment_rss_url: commentRssUrl,
    audio_url: validatedAudio?.audioUrl ?? null,
    audio_mime: validatedAudio?.audioMime ?? null,
    audio_duration_sec: validatedAudio ? validatedAudio.audioDurationSec : null,
  }
}

function rowToClusterSourceItem(row: MobileSourceRow): SourceItem {
  return {
    id: row.id,
    platform: row.platform as Platform,
    region: (row.region as SourceItem['region']) || 'cn',
    detectedLang: row.detected_lang,
    title: row.title,
    excerpt: row.excerpt,
    url: row.url,
    authorHandle: row.author_handle,
    sentiment: 'neutral',
    publishedAt: row.published_at ?? row.captured_at,
    capturedAt: row.captured_at,
    timeBasis: toContractTimeBasis(row.time_basis),
    sourceUpdatedAt: row.source_updated_at ?? undefined,
    sourceRank: row.source_rank ?? undefined,
    heatRaw: row.heat_raw || undefined,
    engagementScore: row.engagement_score,
    sourceLabel: row.source_label,
  }
}

export function buildMobileTopicsFromSources(
  rows: MobileSourceRow[],
  nowIso: string = new Date().toISOString(),
): { topics: MobileTopicRow[]; links: MobileTopicSourceRow[]; frontPage: MobileFrontPageStory[] } {
  const clusters: Array<{ id: string; headline: string; items: MobileSourceRow[]; contractItems: SourceItem[] }> = []
  const index = new CandidateIndex([])

  for (const row of rows) {
    const publishedAt = row.published_at ?? row.captured_at
    const match = index.match({
      title: row.title,
      excerpt: row.excerpt,
      url: row.normalized_url,
      publishedAt,
    })

    if (match) {
      const target = clusters.find((c) => c.id === match.id)
      if (target) {
        target.items.push(row)
        target.contractItems.push(rowToClusterSourceItem(row))
        index.upsert({
          id: target.id,
          headline: target.headline,
          neutralSummary: target.items[0]?.excerpt ?? '',
          sourceUrls: target.items.map((i) => i.normalized_url),
          updatedAt: nowIso,
        })
        continue
      }
    }

    const topicId = `topic-${sha256Hex(row.normalized_url).slice(0, 16)}`
    const contractItem = rowToClusterSourceItem(row)
    clusters.push({
      id: topicId,
      headline: row.title,
      items: [row],
      contractItems: [contractItem],
    })
    index.upsert({
      id: topicId,
      headline: row.title,
      neutralSummary: row.excerpt,
      sourceUrls: [row.normalized_url],
      updatedAt: nowIso,
    })
  }

  const nowMs = Date.parse(nowIso) || Date.now()
  const topics: MobileTopicRow[] = []
  const links: MobileTopicSourceRow[] = []

  for (const c of clusters) {
    const heatIndex = computeClusterHeat(c.contractItems, nowMs)
    const primary = c.items[0]!
    const hasCn = c.items.some((i) => i.region === 'cn')
    const hasGlobal = c.items.some((i) => i.region !== 'cn')
    const tempGap = hasCn && hasGlobal ? 50 : 0
    const latestUpdated = c.items.reduce(
      (max, item) => ((item.published_at ?? item.captured_at) > max ? (item.published_at ?? item.captured_at) : max),
      primary.published_at ?? primary.captured_at,
    )

    topics.push({
      id: c.id,
      headline: c.headline,
      neutral_summary: primary.excerpt.slice(0, 220),
      category: primary.category,
      tags_json: JSON.stringify(Array.from(new Set(c.items.map((i) => i.source_label || i.platform))).slice(0, 6)),
      heat_index: heatIndex,
      temperature_gap_score: tempGap,
      temperature_gap_label: hasCn && hasGlobal ? 'cross-region' : '',
      is_ai_related: c.items.some((i) => i.is_ai_related === 1) ? 1 : 0,
      ai_tags_json: '[]',
      culture_tags_json: '[]',
      updated_at: latestUpdated,
    })

    for (const item of c.items) {
      links.push({ topic_id: c.id, source_id: item.id })
    }
  }

  topics.sort((a, b) => b.heat_index - a.heat_index)

  // Deterministic Zero-AI Front Page (<= 3 stories)
  const frontPage: MobileFrontPageStory[] = clusters
    .map((c) => {
      const topic = topics.find((t) => t.id === c.id)!
      const distinctPlatforms = new Set(c.items.map((i) => i.source_label || i.platform)).size
      return {
        topicId: topic.id,
        headline: topic.headline,
        category: topic.category,
        heatIndex: topic.heat_index,
        distinctPlatforms,
        sourceCount: c.items.length,
        updatedAt: topic.updated_at,
      }
    })
    .sort((a, b) => b.distinctPlatforms - a.distinctPlatforms || b.heatIndex - a.heatIndex)
    .slice(0, 3)

  return { topics, links, frontPage }
}

async function runSingleTask(
  task: MobileSyncTask,
  fetchImpl: FetchLike,
  signal?: AbortSignal,
): Promise<{ rows: MobileSourceRow[]; blockedDomainCount: number }> {
  const capturedAt = new Date().toISOString()

  if (task.kind === 'adapter' && task.adapter) {
    const rawItems = await task.adapter.fetchItems({
      fetchImpl,
      now: new Date(capturedAt),
    })
    const guarded = guardRawItems(task.adapter.id, rawItems)
    const rows = guarded.items
      .filter((i) => i.title?.trim() && i.url?.trim())
      .map((item) => rawItemToMobileSourceRow(item, task, capturedAt))
      .filter((row): row is MobileSourceRow => row !== null)
    return { rows, blockedDomainCount: guarded.blockedDomainCount }
  }

  if (task.kind === 'rss' && task.rssUrl) {
    const xml = await fetchText(task.rssUrl, {
      fetchImpl,
      signal,
      timeoutMs: 12_000,
      manualRedirectGuard: true,
    })
    const entries = parseFeedXml(xml, { maxEntries: 30 })
    const rawItems: RawFeedItem[] = entries.map((entry, idx) => ({
      title: entry.title,
      excerpt: entry.excerpt,
      url: entry.url,
      authorHandle: entry.author ?? task.label,
      publishedAt: entry.publishedAt,
      sourceRank: idx + 1,
      ...(entry.commentRssUrl ? { commentRssUrl: entry.commentRssUrl } : {}),
      ...(entry.audioUrl ? { audioUrl: entry.audioUrl } : {}),
      ...(entry.audioMime ? { audioMime: entry.audioMime } : {}),
      ...(typeof entry.audioDurationSec === 'number' ? { audioDurationSec: entry.audioDurationSec } : {}),
    }))
    const guarded = guardRawItems('rss', rawItems)
    const rows = guarded.items
      .filter((i) => i.title?.trim() && i.url?.trim())
      .map((item) => rawItemToMobileSourceRow(item, task, capturedAt))
      .filter((row): row is MobileSourceRow => row !== null)
    return { rows, blockedDomainCount: guarded.blockedDomainCount }
  }

  return { rows: [], blockedDomainCount: 0 }
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  const limit = Math.max(1, Math.min(concurrency, MOBILE_MAX_CONCURRENCY))
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor
      cursor += 1
      await worker(items[idx]!)
    }
  })
  await Promise.all(runners)
}

export async function syncMobileAll(
  repo: MobileRepository,
  options: MobileSyncOptions = {},
): Promise<MobileSyncResult> {
  const syncedAt = new Date().toISOString()
  const [settings, customFeeds, adapterStateList] = await Promise.all([
    repo.getSettings(),
    repo.listFeeds(),
    repo.listAdapterStates(),
  ])
  const existingStates = new Map(adapterStateList.map((s) => [s.adapter_id, s]))
  const tasks = options.tasksOverride ?? buildMobileSyncPlan(settings, customFeeds)
  const fetchImpl = options.fetchImpl ?? createMobileFetch()
  const concurrency = Math.min(options.concurrency ?? MOBILE_DEFAULT_CONCURRENCY, MOBILE_MAX_CONCURRENCY)

  const collectedRows: MobileSourceRow[] = []
  const errors: MobileSyncResult['errors'] = []
  let succeededTasks = 0
  let failedTasks = 0
  let blockedDomainCount = 0
  let completed = 0

  await runWithConcurrency(tasks, concurrency, async (task) => {
    if (options.signal?.aborted) return
    const prev = existingStates.get(task.id)
    try {
      const result = await runSingleTask(task, fetchImpl, options.signal)
      collectedRows.push(...result.rows)
      blockedDomainCount += result.blockedDomainCount
      if (result.rows.length > 0) succeededTasks += 1
      const nextState: MobileAdapterStateRow = {
        adapter_id: task.id,
        enabled: 1,
        network_tier: task.networkTier,
        last_synced_at: syncedAt,
        last_success_at: result.rows.length > 0 ? syncedAt : prev?.last_success_at ?? null,
        last_error: null,
        consecutive_failures: 0,
        item_count: result.rows.length,
        error_kind: null,
      }
      await repo.upsertAdapterState(nextState)
    } catch (err) {
      failedTasks += 1
      const classified = classifyNetError(err)
      const message = err instanceof Error ? err.message : String(err)
      errors.push({
        id: task.id,
        label: task.label,
        errorKind: classified.errorKind,
        message,
      })
      const nextState: MobileAdapterStateRow = {
        adapter_id: task.id,
        enabled: 1,
        network_tier: task.networkTier,
        last_synced_at: syncedAt,
        last_success_at: prev?.last_success_at ?? null,
        last_error: message.slice(0, 240),
        consecutive_failures: (prev?.consecutive_failures ?? 0) + 1,
        item_count: prev?.item_count ?? 0,
        error_kind: classified.errorKind,
      }
      await repo.upsertAdapterState(nextState)
    } finally {
      completed += 1
      options.onProgress?.({ completed, total: tasks.length, currentLabel: task.label })
    }
  })

  if (collectedRows.length > 0) {
    await repo.upsertSources(collectedRows)
  }

  let topics: MobileTopicRow[] = []
  let frontPage: MobileFrontPageStory[] = []
  if (collectedRows.length === 0) {
    topics = await repo.listTopics()
  } else {
    const allSources = await repo.listSources()
    const built = buildMobileTopicsFromSources(allSources, syncedAt)
    topics = built.topics
    frontPage = built.frontPage
    await repo.replaceTopicsAndLinks(built.topics, built.links)
  }

  if (options.runRetention !== false) {
    try {
      await runMobileRetentionCleanup(repo, settings.retentionDays)
    } catch {
      // Non-fatal: retention cleanup failure must not fail sync
    }
  }

  if (options.runDerived !== false) {
    try {
      await recordMobileReportRevisions(repo, syncedAt)
      await recomputeMobileRumorStates(repo, syncedAt)
    } catch {
      // Non-fatal: derived R17/R18 computation must not fail the base sync
    }
  }

  if (options.runEcosystem !== false) {
    try {
      await syncAllMobileFeedSyncAccounts(repo, { now: new Date(syncedAt) })
    } catch {
      // Non-fatal: single-account feed sync isolated
    }
    try {
      await syncAllMobileWatches(repo, syncedAt)
    } catch {
      // Non-fatal: watch sync isolated
    }
  }

  if (options.runAutomation !== false) {
    try {
      const inbox = await consumeMobileBackgroundSyncInbox(repo, { now: new Date(syncedAt) })
      if (inbox.insertedSources > 0) {
        const allSources = await repo.listSources()
        const rebuilt = buildMobileTopicsFromSources(allSources, syncedAt)
        topics = rebuilt.topics
        frontPage = rebuilt.frontPage
        await repo.replaceTopicsAndLinks(rebuilt.topics, rebuilt.links)
      }
    } catch {
      // Non-fatal: background inbox validation/merge must never fail base sync
    }
    try {
      await evaluateMobileAutomationRulesAfterSync(repo, { now: new Date(syncedAt) })
    } catch {
      // Non-fatal: local rule evaluation is isolated
    }
    try {
      await saveMobileBackgroundSyncConfig(repo, { now: new Date(syncedAt) })
    } catch {
      // Non-fatal: native background probe config refresh
    }
    try {
      await refreshMobileWidgetSnapshot(repo, { now: new Date(syncedAt) })
    } catch {
      // Non-fatal: widget snapshot refresh
    }
  }

  return {
    syncedAt,
    totalTasks: tasks.length,
    succeededTasks,
    failedTasks,
    blockedDomainCount,
    sourceCount: collectedRows.length,
    topicCount: topics.length,
    frontPage,
    errors,
  }
}

export async function syncSingleChannel(
  repo: MobileRepository,
  channelId: string,
  options: Pick<MobileSyncOptions, 'fetchImpl' | 'signal'> = {},
): Promise<{ ok: boolean; itemCount: number; error?: string }> {
  const [settings, customFeeds] = await Promise.all([repo.getSettings(), repo.listFeeds()])
  const plan = buildMobileSyncPlan(settings, customFeeds)
  const task = plan.find((t) => t.id === channelId || (t.kind === 'adapter' && t.adapter?.id === channelId))
  if (!task) {
    return { ok: false, itemCount: 0, error: `Channel not found: ${channelId}` }
  }
  const result = await syncMobileAll(repo, {
    fetchImpl: options.fetchImpl,
    signal: options.signal,
    tasksOverride: [task],
    concurrency: 1,
    runRetention: false,
    skipTopicsIfEmpty: true,
    runEcosystem: false,
    runAutomation: false,
  })
  if (result.failedTasks > 0) {
    return { ok: false, itemCount: 0, error: result.errors[0]?.message ?? 'Sync failed' }
  }
  return { ok: true, itemCount: result.sourceCount }
}

export const WIFI_AUTO_REFRESH_DEBOUNCE_MS = 15 * 60 * 1000
const AUTO_REFRESH_KV_KEY = 'last_auto_refresh_at'

/**
 * Cold-start Wi-Fi-first auto-refresh gate with 15-minute debounce (Stage A2 D8).
 */
export async function shouldAutoRefreshOnLaunch(
  repo: MobileRepository,
  options: {
    nowMs?: number
    networkInfo?: MobileNetworkInfo
    debounceMs?: number
  } = {},
): Promise<{ shouldRefresh: boolean; reason: 'ok' | 'disabled' | 'offline' | 'cellular' | 'debounced' }> {
  const settings = await repo.getSettings()
  if (!settings.wifiAutoRefreshOnLaunch) {
    return { shouldRefresh: false, reason: 'disabled' }
  }
  const network = options.networkInfo ?? (await getMobileNetworkStatus())
  if (!network.connected) {
    return { shouldRefresh: false, reason: 'offline' }
  }
  if (!network.isWifi) {
    return { shouldRefresh: false, reason: 'cellular' }
  }
  const nowMs = options.nowMs ?? Date.now()
  const debounceMs = options.debounceMs ?? WIFI_AUTO_REFRESH_DEBOUNCE_MS
  const lastRaw = await repo.getKv(AUTO_REFRESH_KV_KEY)
  if (lastRaw) {
    const lastMs = Date.parse(lastRaw)
    if (Number.isFinite(lastMs) && nowMs - lastMs < debounceMs) {
      return { shouldRefresh: false, reason: 'debounced' }
    }
  }
  return { shouldRefresh: true, reason: 'ok' }
}

export async function recordAutoRefreshTimestamp(
  repo: MobileRepository,
  nowMs: number = Date.now(),
): Promise<void> {
  await repo.setKv(AUTO_REFRESH_KV_KEY, new Date(nowMs).toISOString())
}

/**
 * Batch mark multiple item keys as read and clear their read_state tombstones.
 */
export async function markSourcesReadBatch(
  repo: MobileRepository,
  itemKeys: string[],
  readAt: string = new Date().toISOString(),
): Promise<number> {
  const uniqueKeys = Array.from(new Set(itemKeys.map((k) => k.trim()).filter(Boolean)))
  if (uniqueKeys.length === 0) return 0
  await repo.markReadBatch(uniqueKeys.map((item_key) => ({ item_key, read_at: readAt })))
  await Promise.all(uniqueKeys.map((key) => repo.clearTombstone('read_state', key)))
  await Promise.all(uniqueKeys.map((key) => queueFeedSyncOutboxForLocalUrl(repo, key, 'read', true).catch(() => 0)))
  return uniqueKeys.length
}

/**
 * Batch mark all sources older than 24 hours (or all sources when `all = true`) as read.
 */
export async function markMobileSourcesReadByScope(
  repo: MobileRepository,
  scope: 'older-24h' | 'all',
  nowMs: number = Date.now(),
): Promise<number> {
  const cutoffIso = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString()
  const sources = await repo.listSources()
  const targetKeys: string[] = []
  for (const src of sources) {
    if (scope === 'all') {
      targetKeys.push(src.normalized_url || src.id)
    } else {
      const ts = src.published_at || src.captured_at
      if (ts && ts <= cutoffIso) {
        targetKeys.push(src.normalized_url || src.id)
      }
    }
  }
  return markSourcesReadBatch(repo, targetKeys, new Date(nowMs).toISOString())
}
