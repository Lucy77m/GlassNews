import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  SearchProviderSettings,
  SearchWatchFeed,
  SearchWatchFeedInput,
  SearchWatchProviderId,
  SearchWatchSyncResult,
} from '../../src/contracts/r20'
import type { FetchLike } from './net-client'
import type { RouteTracker, SourceRoutingConfig } from '../../src/contracts/source-routing'
import type { CandidateIndex } from './clustering'
import { parseFeedXml } from './feed-parser'
import { ingestWatchItems } from './external-watch-ingest'
import { createRouteAwareFetch } from './net-client'
import { isProxyConfigured, resolveProxyMode, resolveSourceRoutePlan } from './source-routing'
import { assertSafeHttpsPublicUrl, assertSafeWatchUrl, fetchWatchText, parseSafePublishedDate } from './watch-net'
import {
  isSearchWatchProviderValue as isProvider,
  providerRequiresApiKey,
  searchWatchRowToFeed,
} from './r20-watch-rows'
import {
  applyFilters,
  buildRssProviderUrl,
  googleLocale,
  normalizeExcludeTerms,
  parseJsonResults,
  pickString,
  unwrapBingNewsLink,
  validateFreshness,
  validateQuota,
  validateTemplate,
  type NormalizedSearchItem,
} from '../../src/core/search-watch-pure'

export {
  applyFilters,
  buildRssProviderUrl,
  googleLocale,
  normalizeExcludeTerms,
  parseJsonResults,
  pickString,
  unwrapBingNewsLink,
  validateFreshness,
  validateQuota,
  validateTemplate,
} from '../../src/core/search-watch-pure'

export { SEARCH_PROVIDER_META, providerRequiresApiKey } from './r20-watch-rows'
export type { SearchProviderMeta } from './r20-watch-rows'

type Row = Record<string, unknown>

const ALLOWED_CATEGORIES = new Set(['ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'])
const DEFAULT_QUOTA = 20
const MAX_QUOTA = 200
const TAVILY_ENDPOINT = 'https://api.tavily.com/search'
const BRAVE_ENDPOINT = 'https://api.search.brave.com/res/v1/news/search'

export function listSearchWatchFeeds(db: DatabaseSync): SearchWatchFeed[] {
  try {
    const rows = db.prepare('SELECT * FROM search_watch_feeds ORDER BY updated_at DESC').all() as Row[]
    return rows.map(searchWatchRowToFeed)
  } catch {
    return []
  }
}

export function listEnabledSearchWatchIds(db: DatabaseSync): string[] {
  try {
    const rows = db.prepare('SELECT id FROM search_watch_feeds WHERE enabled = 1 ORDER BY updated_at DESC').all() as Row[]
    return rows.map((row) => String(row.id ?? '')).filter(Boolean)
  } catch {
    return []
  }
}

export function getSearchWatchFeed(db: DatabaseSync, id: string): SearchWatchFeed | null {
  try {
    const row = db.prepare('SELECT * FROM search_watch_feeds WHERE id = ?').get(id) as Row | undefined
    return row ? searchWatchRowToFeed(row) : null
  } catch {
    return null
  }
}

function normalizeName(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').slice(0, 80) : ''
}

export function createSearchWatchFeed(
  db: DatabaseSync,
  input: SearchWatchFeedInput,
  nowIso = new Date().toISOString(),
): { ok: true; feed: SearchWatchFeed } | { ok: false; error: string } {
  const name = normalizeName(input?.name)
  if (!name) return { ok: false, error: '请填写搜索追踪名称' }
  const query = typeof input?.query === 'string' ? input.query.trim().slice(0, 200) : ''
  if (!query) return { ok: false, error: '请填写搜索关键词' }
  const provider: SearchWatchProviderId = isProvider(input?.provider) ? input.provider : 'bing-news-rss'
  const customTemplateUrl = provider === 'custom-rss-template' ? String(input?.customTemplateUrl ?? '').trim() : ''
  if (provider === 'custom-rss-template') {
    const err = validateTemplate(customTemplateUrl)
    if (err) return { ok: false, error: err }
  }
  const excludeTerms = normalizeExcludeTerms(input?.excludeTerms)
  const language = typeof input?.language === 'string' && input.language.trim() ? input.language.trim().slice(0, 16) : 'zh-CN'
  const freshnessDays = validateFreshness(input?.freshnessDays, 7)
  const category = ALLOWED_CATEGORIES.has(String(input?.category)) ? String(input?.category) : 'hot'
  const region = input?.region === 'global' ? 'global' : 'cn'
  const enabled = input?.enabled === false ? 0 : 1
  const dailyQuotaLimit = validateQuota(input?.dailyQuotaLimit, DEFAULT_QUOTA)
  const id = `sf-${randomUUID()}`
  try {
    db.prepare(`
      INSERT INTO search_watch_feeds (
        id, name, query, exclude_terms_json, provider, custom_template_url, language, freshness_days,
        category, region, enabled, daily_quota_limit, daily_requests_used, quota_date, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?)
    `).run(
      id, name, query, JSON.stringify(excludeTerms), provider, customTemplateUrl, language, freshnessDays,
      category, region, enabled, dailyQuotaLimit, nowIso, nowIso,
    )
  } catch {
    return { ok: false, error: '创建搜索追踪失败' }
  }
  const feed = getSearchWatchFeed(db, id)
  return feed ? { ok: true, feed } : { ok: false, error: '创建搜索追踪失败' }
}

export function updateSearchWatchFeed(
  db: DatabaseSync,
  id: string,
  patch: Partial<SearchWatchFeedInput>,
  nowIso = new Date().toISOString(),
): { ok: true; feed: SearchWatchFeed } | { ok: false; error: string } {
  const existing = getSearchWatchFeed(db, id)
  if (!existing) return { ok: false, error: '搜索追踪不存在' }
  const name = patch.name !== undefined ? normalizeName(patch.name) : existing.name
  if (!name) return { ok: false, error: '请填写搜索追踪名称' }
  const query = patch.query !== undefined ? String(patch.query).trim().slice(0, 200) : existing.query
  if (!query) return { ok: false, error: '请填写搜索关键词' }
  const provider: SearchWatchProviderId =
    patch.provider !== undefined && isProvider(patch.provider) ? patch.provider : existing.provider
  const customTemplateUrl =
    provider === 'custom-rss-template'
      ? (patch.customTemplateUrl !== undefined ? String(patch.customTemplateUrl).trim() : existing.customTemplateUrl)
      : ''
  if (provider === 'custom-rss-template') {
    const err = validateTemplate(customTemplateUrl)
    if (err) return { ok: false, error: err }
  }
  const excludeTerms = patch.excludeTerms !== undefined ? normalizeExcludeTerms(patch.excludeTerms) : existing.excludeTerms
  const language = patch.language !== undefined ? String(patch.language).trim().slice(0, 16) || 'zh-CN' : existing.language
  const freshnessDays = patch.freshnessDays !== undefined ? validateFreshness(patch.freshnessDays, existing.freshnessDays) : existing.freshnessDays
  const category =
    patch.category !== undefined && ALLOWED_CATEGORIES.has(String(patch.category))
      ? String(patch.category)
      : existing.category
  const region = patch.region !== undefined ? (patch.region === 'global' ? 'global' : 'cn') : existing.region
  const enabled = patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled ? 1 : 0
  const dailyQuotaLimit =
    patch.dailyQuotaLimit !== undefined ? validateQuota(patch.dailyQuotaLimit, existing.dailyQuotaLimit) : existing.dailyQuotaLimit
  try {
    db.prepare(`
      UPDATE search_watch_feeds SET name = ?, query = ?, exclude_terms_json = ?, provider = ?,
        custom_template_url = ?, language = ?, freshness_days = ?, category = ?, region = ?, enabled = ?,
        daily_quota_limit = ?, updated_at = ?
      WHERE id = ?
    `).run(
      name, query, JSON.stringify(excludeTerms), provider, customTemplateUrl, language, freshnessDays,
      category, region, enabled, dailyQuotaLimit, nowIso, id,
    )
  } catch {
    return { ok: false, error: '更新搜索追踪失败' }
  }
  const feed = getSearchWatchFeed(db, id)
  return feed ? { ok: true, feed } : { ok: false, error: '更新搜索追踪失败' }
}

export function deleteSearchWatchFeed(db: DatabaseSync, id: string): { ok: boolean } {
  try {
    const result = db.prepare('DELETE FROM search_watch_feeds WHERE id = ?').run(id)
    return { ok: Number(result.changes ?? 0) > 0 }
  } catch {
    return { ok: false }
  }
}

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------

export interface SearchWatchSyncOptions {
  fetchImpl?: FetchLike
  timeoutMs?: number
  now?: Date
  shouldCancel?: () => boolean
  sensitivity?: number
  sourceRouting?: SourceRoutingConfig
  bypassCooldown?: boolean
  batch?: { current?: CandidateIndex }
  readApiKey?: (provider: SearchWatchProviderId) => string | null
  searchProviders?: SearchProviderSettings
}

function isInCooldown(cooldownUntil: string | undefined, nowMs: number): boolean {
  if (!cooldownUntil) return false
  const until = Date.parse(cooldownUntil)
  return Number.isFinite(until) && until > nowMs
}

function nextCooldown(nowMs: number, failures: number): string {
  const minutes = Math.min(60, Math.max(1, 2 ** Math.min(4, failures) * 2))
  return new Date(nowMs + minutes * 60_000).toISOString()
}

async function fetchRssItems(
  feed: SearchWatchFeed,
  options: SearchWatchSyncOptions,
  nowMs: number,
  routeFetch?: FetchLike,
  settings?: SearchProviderSettings,
): Promise<NormalizedSearchItem[]> {
  const url = buildRssProviderUrl(feed, settings)
  assertSafeWatchUrl(url)
  const fetched = await fetchWatchText(url, {
    fetchImpl: routeFetch,
    timeoutMs: options.timeoutMs,
    headers: { accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.1' },
  })
  if (fetched.status < 200 || fetched.status >= 300) throw new Error(`搜索提供方返回状态 ${fetched.status}`)
  const entries = parseFeedXml(fetched.text, { maxEntries: 30 })
  const items: NormalizedSearchItem[] = []
  for (const entry of entries) {
    let link = String(entry.url ?? '').trim()
    if (feed.provider === 'bing-news-rss') link = unwrapBingNewsLink(link)
    if (!link) continue
    try {
      link = assertSafeWatchUrl(link).toString()
    } catch {
      continue
    }
    const publishedAt = parseSafePublishedDate(entry.publishedAt, nowMs)
    items.push({
      title: entry.title,
      url: link,
      excerpt: entry.excerpt || entry.title,
      ...(publishedAt ? { publishedAt } : {}),
    })
  }
  return items
}

async function fetchJsonApiItems(
  feed: SearchWatchFeed,
  options: SearchWatchSyncOptions,
  nowMs: number,
  apiKey: string,
  routeFetch?: FetchLike,
): Promise<NormalizedSearchItem[]> {
  let endpoint: string
  let method: 'GET' | 'POST'
  let headers: Record<string, string>
  let body: string | undefined

  if (feed.provider === 'tavily') {
    endpoint = TAVILY_ENDPOINT
    method = 'POST'
    headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', accept: 'application/json' }
    body = JSON.stringify({
      query: feed.query,
      topic: 'news',
      days: feed.freshnessDays,
      max_results: 10,
      search_depth: 'basic',
    })
  } else if (feed.provider === 'brave') {
    type BraveParams = { q: string; count: string; freshness: string; extra: string }
    const params: BraveParams = {
      q: feed.query,
      count: '10',
      freshness: feed.freshnessDays <= 1 ? 'pd' : feed.freshnessDays <= 7 ? 'pw' : 'pm',
      extra: '',
    }
    const url = new URL(BRAVE_ENDPOINT)
    url.searchParams.set('q', params.q)
    url.searchParams.set('count', params.count)
    url.searchParams.set('freshness', params.freshness)
    endpoint = url.toString()
    method = 'GET'
    headers = { 'X-Subscription-Token': apiKey, accept: 'application/json' }
  } else {
    const configured = String(options.searchProviders?.customSearchEndpoint ?? '').trim()
    if (!configured) throw new Error('尚未在设置中配置自定义搜索 API 端点')
    const parsed = assertSafeHttpsPublicUrl(configured)
    endpoint = parsed.toString()
    method = 'POST'
    headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', accept: 'application/json' }
    body = JSON.stringify({ query: feed.query, days: feed.freshnessDays, limit: 10 })
  }

  const fetched = await fetchWatchText(endpoint, {
    fetchImpl: routeFetch,
    timeoutMs: options.timeoutMs,
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
    requireHttps: true,
  })
  if (fetched.status === 401 || fetched.status === 403) throw new Error('搜索 API 密钥鉴权失败')
  if (fetched.status === 429) throw new Error('搜索 API 触发速率限制（429）')
  if (fetched.status < 200 || fetched.status >= 300) throw new Error(`搜索 API 返回状态 ${fetched.status}`)
  let payload: unknown
  try {
    payload = JSON.parse(fetched.text)
  } catch {
    throw new Error('搜索 API 返回了无法解析的 JSON')
  }
  const results = parseJsonResults(payload)
  const items: NormalizedSearchItem[] = []
  for (const rec of results) {
    const urlRaw = pickString(rec, ['url', 'link', 'href'])
    if (!urlRaw) continue
    let url: string
    try {
      url = assertSafeWatchUrl(urlRaw).toString()
    } catch {
      continue
    }
    const title = pickString(rec, ['title', 'name', 'headline'])
    if (!title) continue
    const excerpt = pickString(rec, ['content', 'snippet', 'description', 'body', 'summary']) || title
    const rawDate = pickString(rec, ['published_date', 'publishedAt', 'published', 'page_age', 'date', 'pubDate'])
    const publishedAt = parseSafePublishedDate(rawDate, nowMs)
    items.push({ title, url, excerpt, ...(publishedAt ? { publishedAt } : {}) })
  }
  return items
}

function updateSearchFeedHealth(
  db: DatabaseSync,
  id: string,
  patch: {
    lastSyncedAt: string
    lastSuccessAt?: string | null
    lastError: string | null
    consecutiveFailures: number
    cooldownUntil: string | null
    itemCount?: number
  },
): void {
  try {
    db.prepare(`
      UPDATE search_watch_feeds
      SET last_synced_at = ?, last_success_at = COALESCE(?, last_success_at), last_error = ?,
          consecutive_failures = ?, cooldown_until = ?, item_count = COALESCE(?, item_count), updated_at = ?
      WHERE id = ?
    `).run(
      patch.lastSyncedAt,
      patch.lastSuccessAt ?? null,
      patch.lastError,
      patch.consecutiveFailures,
      patch.cooldownUntil,
      patch.itemCount ?? null,
      patch.lastSyncedAt,
      id,
    )
  } catch {
    // ignore health write failure
  }
}

export async function syncSearchWatchFeed(
  db: DatabaseSync,
  id: string,
  options: SearchWatchSyncOptions = {},
): Promise<SearchWatchSyncResult> {
  const now = options.now ?? new Date()
  const nowIso = now.toISOString()
  const today = nowIso.slice(0, 10)
  const base = { feedId: id, imported: 0, updated: 0 }
  const feed = getSearchWatchFeed(db, id)
  if (!feed) return { ...base, provider: 'bing-news-rss', ok: false, error: '搜索追踪不存在' }
  const baseWithProvider = { ...base, provider: feed.provider }
  if (!feed.enabled) return { ...baseWithProvider, ok: false, skippedReason: 'disabled', itemCount: 0 }
  if (!options.bypassCooldown && isInCooldown(feed.cooldownUntil, now.getTime())) {
    return { ...baseWithProvider, ok: false, skippedReason: 'cooldown', itemCount: feed.itemCount }
  }
  if (options.shouldCancel?.()) return { ...baseWithProvider, ok: false, error: '同步已取消' }

  const requiresKey = providerRequiresApiKey(feed.provider)
  let apiKey = ''
  if (requiresKey) {
    const resolved = options.readApiKey?.(feed.provider)
    if (!resolved || !resolved.trim()) {
      return {
        ...baseWithProvider,
        ok: false,
        skippedReason: 'missing_api_key',
        error: '该搜索提供方需要先在设置中保存 API Key（仅存本机 safeStorage）',
        quotaRemaining: Math.max(0, feed.dailyQuotaLimit - (feed.quotaDate === today ? feed.dailyRequestsUsed : 0)),
      }
    }
    apiKey = resolved.trim()
  }

  // 单日请求配额硬上限（所有提供方统一执行，按自然日复位）
  const usedToday = feed.quotaDate === today ? feed.dailyRequestsUsed : 0
  if (usedToday >= feed.dailyQuotaLimit) {
    return {
      ...baseWithProvider,
      ok: false,
      skippedReason: 'quota_exceeded',
      error: `已达到单日请求配额上限（${feed.dailyQuotaLimit} 次），将于明日自动复位`,
      quotaRemaining: 0,
    }
  }
  const nextUsed = usedToday + 1
  try {
    db.prepare('UPDATE search_watch_feeds SET daily_requests_used = ?, quota_date = ? WHERE id = ?').run(nextUsed, today, id)
  } catch {
    // ignore quota write failure
  }
  const quotaRemaining = Math.max(0, feed.dailyQuotaLimit - nextUsed)

  const networkTier = feed.region === 'global' ? 'global' : 'cn-direct'
  const routing = options.sourceRouting
  const tracker: RouteTracker = {}
  let routeFetch = options.fetchImpl
  if (!routeFetch && routing) {
    routeFetch = createRouteAwareFetch(
      resolveSourceRoutePlan(
        {
          id: `searchwatch:${id}`,
          networkTier,
          proxyMode: resolveProxyMode(routing.sourceProxyModes, [`searchwatch:${id}`]),
        },
        isProxyConfigured(routing.customProxyUrl),
      ),
      { tracker, isAborted: () => Boolean(options.shouldCancel?.()) },
    )
  }

  try {
    let rawItems: NormalizedSearchItem[]
    if (requiresKey) {
      rawItems = await fetchJsonApiItems(feed, options, now.getTime(), apiKey, routeFetch)
    } else {
      rawItems = await fetchRssItems(feed, options, now.getTime(), routeFetch, options.searchProviders)
    }
    const items = applyFilters(rawItems, feed, now.getTime())
    if (items.length === 0) throw new Error('未获取到符合过滤条件的搜索结果')
    const ingested = ingestWatchItems({
      boardKey: `searchwatch:${id}`,
      sourceLabel: `搜索追踪 · ${feed.name}`,
      region: feed.region === 'global' ? 'en' : 'cn',
      networkTier,
      category: feed.category as Exclude<import('../../src/contracts/glassnews').TopicCategory, 'all'>,
      items,
      sensitivity: options.sensitivity,
      batch: options.batch,
      now,
      dbInfo: db,
    })
    updateSearchFeedHealth(db, id, {
      lastSyncedAt: nowIso,
      lastSuccessAt: nowIso,
      lastError: null,
      consecutiveFailures: 0,
      cooldownUntil: null,
      itemCount: ingested.itemCount,
    })
    return {
      ...baseWithProvider,
      ok: true,
      imported: ingested.imported,
      updated: ingested.updated,
      itemCount: ingested.itemCount,
      quotaRemaining,
    }
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 300)
    const failures = feed.consecutiveFailures + 1
    updateSearchFeedHealth(db, id, {
      lastSyncedAt: nowIso,
      lastError: message,
      consecutiveFailures: failures,
      cooldownUntil: nextCooldown(now.getTime(), failures),
    })
    return { ...baseWithProvider, ok: false, error: message, quotaRemaining }
  }
}
