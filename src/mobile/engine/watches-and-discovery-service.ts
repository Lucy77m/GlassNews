/**
 * Stage A3 D5 — R18 on-demand feed discovery + R20 declarative Web Watch & zero-key Search Watch
 * for GlassNews Mobile. Every request is user-triggered (never a background scan), strictly SSRF
 * guarded, script-free (static DOMParser only, never executes page JS, never reads reader-web cookies).
 */
import {
  applyFilters,
  buildPreviewTree,
  buildRssProviderUrl,
  buildSelectorResult,
  discoverFeedsForUrl,
  fetchText,
  normalizeArticleUrl,
  normalizeExcludeTerms,
  parseFeedXml,
  sanitizeWatchHtml,
  sha256Hex,
  unwrapBingNewsLink,
  validateFreshness,
  validateQuota,
  validateTemplate,
  type NormalizedSearchItem,
} from '@/core'
import type {
  DiscoveredFeedCandidate,
  FeedDiscoveryResult,
} from '@/contracts/provenance'
import type {
  SearchWatchFeed,
  SearchWatchFeedInput,
  SearchWatchProviderId,
  SearchWatchSyncResult,
  WebWatchPreviewResult,
  WebWatchSelectorTestResult,
  WebWatchSource,
  WebWatchSourceInput,
  WebWatchSyncResult,
} from '@/contracts/r20'
import { createMobileFetch } from '@/mobile/native/http-bridge'
import type {
  MobileRepository,
  MobileSearchWatchFeedRow,
  MobileSourceRow,
  MobileWebWatchSourceRow,
} from '@/mobile/storage'

function newId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/* ------------------------------------------------------------------ */
/* R18 on-demand feed discovery                                        */
/* ------------------------------------------------------------------ */

export async function discoverMobileFeeds(targetUrl: string): Promise<FeedDiscoveryResult> {
  return discoverFeedsForUrl(targetUrl, { fetchImpl: createMobileFetch({ requireHttps: true }) })
}

export function describeDiscoveredCandidates(candidates: DiscoveredFeedCandidate[]): string {
  if (candidates.length === 0) return '未发现可订阅的 RSS/Atom/JSON Feed'
  return candidates.map((c) => `${c.title}（${c.format.toUpperCase()} · ${c.itemCount} 条）`).join('\n')
}

/* ------------------------------------------------------------------ */
/* R20 Web Watch                                                       */
/* ------------------------------------------------------------------ */

function rowToWebWatch(row: MobileWebWatchSourceRow): WebWatchSource {
  return {
    id: row.id,
    name: row.name,
    pageUrl: row.page_url,
    itemSelector: row.item_selector,
    titleSelector: row.title_selector,
    linkSelector: row.link_selector,
    summarySelector: row.summary_selector,
    dateSelector: row.date_selector,
    category: row.category as WebWatchSource['category'],
    region: row.region === 'global' ? 'global' : 'cn',
    enabled: row.enabled === 1,
    ...(row.last_synced_at ? { lastSyncedAt: row.last_synced_at } : {}),
    ...(row.last_success_at ? { lastSuccessAt: row.last_success_at } : {}),
    ...(row.last_error ? { lastError: row.last_error } : {}),
    consecutiveFailures: row.consecutive_failures,
    itemCount: row.item_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function listMobileWebWatches(repo: MobileRepository): Promise<WebWatchSource[]> {
  return (await repo.listWebWatchSources()).map(rowToWebWatch)
}

export async function saveMobileWebWatch(
  repo: MobileRepository,
  input: WebWatchSourceInput,
  nowIso: string = new Date().toISOString(),
): Promise<{ ok: boolean; source?: WebWatchSource; error?: string }> {
  const pageUrl = (input.pageUrl ?? '').trim()
  if (!/^https:\/\//i.test(pageUrl)) return { ok: false, error: '网页监测源仅允许 https:// 地址' }
  if (!input.itemSelector || !input.titleSelector || !input.linkSelector) {
    return { ok: false, error: '条目/标题/链接选择器均不能为空' }
  }
  const prior = input.id ? (await repo.listWebWatchSources()).find((s) => s.id === input.id) ?? null : null
  const row: MobileWebWatchSourceRow = {
    id: input.id || newId('web-watch'),
    name: (input.name ?? '').trim().slice(0, 120) || pageUrl,
    page_url: pageUrl.slice(0, 1000),
    item_selector: input.itemSelector.slice(0, 400),
    title_selector: input.titleSelector.slice(0, 400),
    link_selector: input.linkSelector.slice(0, 400),
    summary_selector: (input.summarySelector ?? '').slice(0, 400),
    date_selector: (input.dateSelector ?? '').slice(0, 400),
    category: input.category ?? prior?.category ?? 'hot',
    region: input.region ?? (prior?.region === 'global' ? 'global' : 'cn'),
    enabled: input.enabled === false ? 0 : (prior?.enabled ?? 1),
    last_synced_at: prior?.last_synced_at ?? null,
    last_success_at: prior?.last_success_at ?? null,
    last_error: prior?.last_error ?? null,
    consecutive_failures: prior?.consecutive_failures ?? 0,
    item_count: prior?.item_count ?? 0,
    created_at: prior?.created_at ?? nowIso,
    updated_at: nowIso,
  }
  await repo.upsertWebWatchSource(row)
  return { ok: true, source: rowToWebWatch(row) }
}

export async function deleteMobileWebWatch(repo: MobileRepository, id: string): Promise<{ ok: boolean }> {
  await repo.deleteWebWatchSource(id)
  await repo.recordTombstone({ entity_kind: 'web_watch', entity_id: id, deleted_at: new Date().toISOString(), device_id: await repo.getOrCreateDeviceId() })
  return { ok: true }
}

async function fetchHtml(pageUrl: string): Promise<string> {
  return fetchText(pageUrl, { fetchImpl: createMobileFetch({ requireHttps: true }), timeoutMs: 8000, maxBytes: 2 * 1024 * 1024 })
}

/** Static, script-free preview of a monitored page (DOM tree only, no JS execution). */
export async function previewMobileWebWatch(pageUrl: string): Promise<WebWatchPreviewResult> {
  try {
    if (!/^https:\/\//i.test(pageUrl)) {
      return { ok: false, nodes: [], itemCount: 0, strippedCounts: emptyStripped(), error: '仅允许 https:// 地址' }
    }
    const html = await fetchHtml(pageUrl)
    const sanitized = sanitizeWatchHtml(html)
    const nodes = buildPreviewTree(sanitized.document, pageUrl, null)
    return {
      ok: true,
      pageUrl,
      nodes,
      itemCount: 0,
      strippedCounts: sanitized.strippedCounts,
      bytes: new TextEncoder().encode(html).byteLength,
    }
  } catch (error) {
    return {
      ok: false,
      nodes: [],
      itemCount: 0,
      strippedCounts: emptyStripped(),
      error: error instanceof Error ? error.message : '网页抓取失败',
    }
  }
}

function emptyStripped() {
  return { scripts: 0, iframes: 0, forms: 0, eventAttrs: 0, unsafeLinks: 0, metaRefresh: 0 }
}

export async function testMobileWebWatchSelectors(input: {
  pageUrl: string
  itemSelector: string
  titleSelector: string
  linkSelector: string
  summarySelector?: string
  dateSelector?: string
}): Promise<WebWatchSelectorTestResult> {
  try {
    if (!/^https:\/\//i.test(input.pageUrl)) {
      return selectorError('仅允许 https:// 地址', input)
    }
    const html = await fetchHtml(input.pageUrl)
    const sanitized = sanitizeWatchHtml(html)
    return buildSelectorResult(sanitized.document, input.pageUrl, {
      itemSelector: input.itemSelector,
      titleSelector: input.titleSelector,
      linkSelector: input.linkSelector,
      summarySelector: input.summarySelector,
      dateSelector: input.dateSelector,
    })
  } catch (error) {
    return selectorError(error instanceof Error ? error.message : '抓取失败', input)
  }
}

function selectorError(message: string, input: { itemSelector: string; titleSelector: string; linkSelector: string; summarySelector?: string; dateSelector?: string }): WebWatchSelectorTestResult {
  return {
    ok: false,
    itemSelector: input.itemSelector,
    titleSelector: input.titleSelector,
    linkSelector: input.linkSelector,
    summarySelector: input.summarySelector ?? '',
    dateSelector: input.dateSelector ?? '',
    matchedCount: 0,
    totalCandidates: 0,
    coverage: 0,
    items: [],
    warnings: [],
    error: message,
  }
}

/** Sync a single Web Watch source: static fetch, sanitized parse, import items (never JS/cookies). */
export async function syncMobileWebWatch(
  repo: MobileRepository,
  id: string,
  nowIso: string = new Date().toISOString(),
): Promise<WebWatchSyncResult> {
  const row = (await repo.listWebWatchSources()).find((s) => s.id === id)
  if (!row) return { ok: false, feedId: id, provider: 'web-watch', imported: 0, updated: 0, error: '监测源不存在' }
  if (row.enabled !== 1) return { ok: false, feedId: id, provider: 'web-watch', imported: 0, updated: 0, skippedReason: 'disabled' }
  try {
    const html = await fetchHtml(row.page_url)
    const sanitized = sanitizeWatchHtml(html)
    const result = buildSelectorResult(sanitized.document, row.page_url, {
      itemSelector: row.item_selector,
      titleSelector: row.title_selector,
      linkSelector: row.link_selector,
      summarySelector: row.summary_selector,
      dateSelector: row.date_selector,
    })
    if (!result.ok) {
      await repo.upsertWebWatchSource({ ...row, last_synced_at: nowIso, last_error: result.error ?? '未提取到条目', consecutive_failures: row.consecutive_failures + 1, updated_at: nowIso })
      return { ok: false, feedId: id, provider: 'web-watch', imported: 0, updated: 0, error: result.error }
    }
    const rows: MobileSourceRow[] = []
    for (const item of result.items) {
      const source = webWatchItemToSource(row, item, nowIso)
      if (source) rows.push(source)
    }
    if (rows.length > 0) await repo.upsertSources(rows)
    await repo.upsertWebWatchSource({ ...row, last_synced_at: nowIso, last_success_at: nowIso, last_error: null, consecutive_failures: 0, item_count: rows.length, updated_at: nowIso })
    return { ok: true, feedId: id, provider: 'web-watch', imported: rows.length, updated: 0, itemCount: rows.length }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await repo.upsertWebWatchSource({ ...row, last_synced_at: nowIso, last_error: message.slice(0, 240), consecutive_failures: row.consecutive_failures + 1, updated_at: nowIso })
    return { ok: false, feedId: id, provider: 'web-watch', imported: 0, updated: 0, error: message }
  }
}

function webWatchItemToSource(
  row: MobileWebWatchSourceRow,
  item: { title: string; link: string; summary: string; date?: string },
  capturedAt: string,
): MobileSourceRow | null {
  if (!item.link) return null
  let normalized: string
  try {
    normalized = normalizeArticleUrl(item.link)
  } catch {
    return null
  }
  const parsedDate = parseHonestDate(item.date)
  return {
    id: sha256Hex(`web-watch:${row.id}:${normalized}`).slice(0, 24),
    url: item.link,
    normalized_url: normalized,
    platform: 'rss',
    region: row.region === 'global' ? 'global' : 'cn',
    detected_lang: /[\u4e00-\u9fff]/.test(item.title) ? 'zh-CN' : 'en',
    title: item.title.slice(0, 300),
    excerpt: item.summary.slice(0, 1200),
    author_handle: row.name,
    published_at: parsedDate,
    source_updated_at: null,
    captured_at: capturedAt,
    time_basis: parsedDate ? 'published' : 'unknown',
    category: row.category,
    source_rank: null,
    heat_raw: '',
    network_tier: row.region === 'global' ? 'global' : 'cn-direct',
    engagement_score: 0,
    is_ai_related: row.category === 'ai' ? 1 : 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    source_label: row.name,
    content_hash: sha256Hex(`${item.title}\n${item.summary}`).slice(0, 24),
    raw_payload: JSON.stringify({ webWatchId: row.id }),
  }
}

function parseHonestDate(raw?: string): string | null {
  if (!raw) return null
  const ts = Date.parse(raw)
  if (!Number.isFinite(ts)) return null
  if (ts > Date.now() + 24 * 3_600_000) return null
  return new Date(ts).toISOString()
}

/* ------------------------------------------------------------------ */
/* R20 Search Watch                                                    */
/* ------------------------------------------------------------------ */

const ZERO_KEY_PROVIDERS: SearchWatchProviderId[] = ['bing-news-rss', 'google-news-rss', 'custom-rss-template']

function rowToSearchWatch(row: MobileSearchWatchFeedRow): SearchWatchFeed {
  return {
    id: row.id,
    name: row.name,
    query: row.query,
    excludeTerms: safeJsonArray(row.exclude_terms_json),
    provider: row.provider as SearchWatchProviderId,
    customTemplateUrl: row.custom_template_url,
    language: row.language,
    freshnessDays: row.freshness_days,
    category: row.category as SearchWatchFeed['category'],
    region: row.region === 'global' ? 'global' : 'cn',
    enabled: row.enabled === 1,
    dailyQuotaLimit: row.daily_quota_limit,
    dailyRequestsUsed: row.daily_requests_used,
    quotaDate: row.quota_date,
    ...(row.last_synced_at ? { lastSyncedAt: row.last_synced_at } : {}),
    ...(row.last_success_at ? { lastSuccessAt: row.last_success_at } : {}),
    ...(row.last_error ? { lastError: row.last_error } : {}),
    consecutiveFailures: row.consecutive_failures,
    itemCount: row.item_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function safeJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

export async function listMobileSearchWatches(repo: MobileRepository): Promise<SearchWatchFeed[]> {
  return (await repo.listSearchWatchFeeds()).map(rowToSearchWatch)
}

export async function saveMobileSearchWatch(
  repo: MobileRepository,
  input: SearchWatchFeedInput,
  nowIso: string = new Date().toISOString(),
): Promise<{ ok: boolean; feed?: SearchWatchFeed; error?: string }> {
  const query = (input.query ?? '').trim()
  if (!query) return { ok: false, error: '搜索关键词不能为空' }
  const provider = (input.provider ?? 'bing-news-rss') as SearchWatchProviderId
  if (provider === 'custom-rss-template') {
    const templateError = validateTemplate(input.customTemplateUrl ?? '')
    if (templateError) return { ok: false, error: templateError }
  }
  const prior = input.id ? (await repo.listSearchWatchFeeds()).find((f) => f.id === input.id) ?? null : null
  const row: MobileSearchWatchFeedRow = {
    id: input.id || newId('search-watch'),
    name: (input.name ?? '').trim().slice(0, 120) || query.slice(0, 120),
    query: query.slice(0, 200),
    exclude_terms_json: JSON.stringify(normalizeExcludeTerms(input.excludeTerms ?? [])),
    provider,
    custom_template_url: (input.customTemplateUrl ?? '').slice(0, 1000),
    language: (input.language ?? 'zh-CN').slice(0, 20),
    freshness_days: validateFreshness(input.freshnessDays, 7),
    category: input.category ?? prior?.category ?? 'hot',
    region: input.region ?? (prior?.region === 'global' ? 'global' : 'cn'),
    enabled: input.enabled === false ? 0 : (prior?.enabled ?? 1),
    daily_quota_limit: validateQuota(input.dailyQuotaLimit, 20),
    daily_requests_used: prior?.daily_requests_used ?? 0,
    quota_date: prior?.quota_date ?? '',
    last_synced_at: prior?.last_synced_at ?? null,
    last_success_at: prior?.last_success_at ?? null,
    last_error: prior?.last_error ?? null,
    consecutive_failures: prior?.consecutive_failures ?? 0,
    item_count: prior?.item_count ?? 0,
    created_at: prior?.created_at ?? nowIso,
    updated_at: nowIso,
  }
  await repo.upsertSearchWatchFeed(row)
  return { ok: true, feed: rowToSearchWatch(row) }
}

export async function deleteMobileSearchWatch(repo: MobileRepository, id: string): Promise<{ ok: boolean }> {
  await repo.deleteSearchWatchFeed(id)
  await repo.recordTombstone({ entity_kind: 'search_watch', entity_id: id, deleted_at: new Date().toISOString(), device_id: await repo.getOrCreateDeviceId() })
  return { ok: true }
}

function todayKey(nowIso: string): string {
  return nowIso.slice(0, 10)
}

/** Sync a zero-key Search Watch feed (bing / google news RSS / custom RSS template). BYOK providers are refused here. */
export async function syncMobileSearchWatch(
  repo: MobileRepository,
  id: string,
  nowIso: string = new Date().toISOString(),
): Promise<SearchWatchSyncResult> {
  const row = (await repo.listSearchWatchFeeds()).find((f) => f.id === id)
  if (!row) return { ok: false, feedId: id, provider: 'bing-news-rss', imported: 0, updated: 0, error: '搜索源不存在' }
  const provider = row.provider as SearchWatchProviderId
  if (row.enabled !== 1) return { ok: false, feedId: id, provider, imported: 0, updated: 0, skippedReason: 'disabled' }
  if (!ZERO_KEY_PROVIDERS.includes(provider)) {
    return { ok: false, feedId: id, provider, imported: 0, updated: 0, skippedReason: 'missing_api_key', error: 'BYOK 搜索源需在设置中配置并提供密钥，移动端此处仅支持零 Key 源' }
  }
  const quotaDate = todayKey(nowIso)
  let used = row.daily_requests_used
  if (row.quota_date !== quotaDate) used = 0
  if (used >= row.daily_quota_limit) {
    return { ok: false, feedId: id, provider, imported: 0, updated: 0, skippedReason: 'quota_exceeded', quotaRemaining: 0 }
  }
  try {
    const feedObj = rowToSearchWatch(row)
    const url = buildRssProviderUrl(feedObj)
    const xml = await fetchText(url, { fetchImpl: createMobileFetch({ requireHttps: true }), timeoutMs: 12000, maxBytes: 2 * 1024 * 1024 })
    const entries = parseFeedXml(xml, { maxEntries: 30 })
    const normalized: NormalizedSearchItem[] = entries.map((e) => ({
      title: e.title,
      url: unwrapBingNewsLink(e.url) || e.url,
      excerpt: e.excerpt,
      ...(e.publishedAt ? { publishedAt: e.publishedAt } : {}),
    }))
    const filtered = applyFilters(normalized, feedObj, Date.now())
    const rows: MobileSourceRow[] = []
    for (const item of filtered) {
      const source = searchItemToSource(row, item, nowIso)
      if (source) rows.push(source)
    }
    if (rows.length > 0) await repo.upsertSources(rows)
    const nextUsed = used + 1
    await repo.upsertSearchWatchFeed({
      ...row,
      daily_requests_used: nextUsed,
      quota_date: quotaDate,
      last_synced_at: nowIso,
      last_success_at: nowIso,
      last_error: null,
      consecutive_failures: 0,
      item_count: rows.length,
      updated_at: nowIso,
    })
    return { ok: true, feedId: id, provider, imported: rows.length, updated: 0, itemCount: rows.length, quotaRemaining: Math.max(0, row.daily_quota_limit - nextUsed) }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await repo.upsertSearchWatchFeed({ ...row, last_synced_at: nowIso, last_error: message.slice(0, 240), consecutive_failures: row.consecutive_failures + 1, updated_at: nowIso })
    return { ok: false, feedId: id, provider, imported: 0, updated: 0, error: message }
  }
}

function searchItemToSource(
  row: MobileSearchWatchFeedRow,
  item: NormalizedSearchItem,
  capturedAt: string,
): MobileSourceRow | null {
  let normalized: string
  try {
    normalized = normalizeArticleUrl(item.url)
  } catch {
    return null
  }
  return {
    id: sha256Hex(`search-watch:${row.id}:${normalized}`).slice(0, 24),
    url: item.url,
    normalized_url: normalized,
    platform: 'rss',
    region: row.region === 'global' ? 'global' : 'cn',
    detected_lang: /[\u4e00-\u9fff]/.test(item.title) ? 'zh-CN' : 'en',
    title: item.title.slice(0, 300),
    excerpt: item.excerpt.slice(0, 1200),
    author_handle: row.name,
    published_at: item.publishedAt ?? null,
    source_updated_at: null,
    captured_at: capturedAt,
    time_basis: item.publishedAt ? 'published' : 'unknown',
    category: row.category,
    source_rank: null,
    heat_raw: '',
    network_tier: row.region === 'global' ? 'global' : 'cn-direct',
    engagement_score: 0,
    is_ai_related: row.category === 'ai' ? 1 : 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    source_label: row.name,
    content_hash: sha256Hex(`${item.title}\n${item.excerpt}`).slice(0, 24),
    raw_payload: JSON.stringify({ searchWatchId: row.id }),
  }
}

/** Sync all enabled Web Watch + Search Watch sources (single-source failure isolation). */
export async function syncAllMobileWatches(
  repo: MobileRepository,
  nowIso: string = new Date().toISOString(),
): Promise<{ webWatch: WebWatchSyncResult[]; searchWatch: SearchWatchSyncResult[] }> {
  const webWatch: WebWatchSyncResult[] = []
  const searchWatch: SearchWatchSyncResult[] = []
  for (const row of await repo.listWebWatchSources()) {
    if (row.enabled !== 1) continue
    webWatch.push(await syncMobileWebWatch(repo, row.id, nowIso))
  }
  for (const row of await repo.listSearchWatchFeeds()) {
    if (row.enabled !== 1) continue
    searchWatch.push(await syncMobileSearchWatch(repo, row.id, nowIso))
  }
  return { webWatch, searchWatch }
}
