import type { SearchWatchFeed, SearchWatchProviderId, WebWatchSource } from '../../src/contracts/r20'
import { SEARCH_WATCH_BYOK_PROVIDERS, SEARCH_WATCH_ZERO_KEY_PROVIDERS } from '../../src/contracts/r20'

type Row = Record<string, unknown>

const ALLOWED_CATEGORIES = new Set(['ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'])
const DEFAULT_QUOTA = 20

export interface SearchProviderMeta {
  id: SearchWatchProviderId
  kind: 'zero-key' | 'byok'
  requiresApiKey: boolean
}

export const SEARCH_PROVIDER_META: readonly SearchProviderMeta[] = [
  { id: 'bing-news-rss', kind: 'zero-key', requiresApiKey: false },
  { id: 'google-news-rss', kind: 'zero-key', requiresApiKey: false },
  { id: 'custom-rss-template', kind: 'zero-key', requiresApiKey: false },
  { id: 'tavily', kind: 'byok', requiresApiKey: true },
  { id: 'brave', kind: 'byok', requiresApiKey: true },
  { id: 'deepseek-web', kind: 'byok', requiresApiKey: true },
  { id: 'custom-search-api', kind: 'byok', requiresApiKey: true },
]

export function providerRequiresApiKey(provider: SearchWatchProviderId): boolean {
  return (SEARCH_WATCH_BYOK_PROVIDERS as readonly string[]).includes(provider)
}

export function isSearchWatchProviderValue(value: unknown): value is SearchWatchProviderId {
  return (
    typeof value === 'string' &&
    ((SEARCH_WATCH_ZERO_KEY_PROVIDERS as readonly string[]).includes(value) ||
      (SEARCH_WATCH_BYOK_PROVIDERS as readonly string[]).includes(value))
  )
}

export function parseExcludedTerms(raw: unknown): string[] {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
    } catch {
      return []
    }
  }
  return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : []
}

/** 纯行映射（零 Electron 依赖），供主进程引擎与离线 MCP/CLI 共用。 */
export function webWatchRowToSource(row: Row): WebWatchSource {
  const source: WebWatchSource = {
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    pageUrl: String(row.page_url ?? ''),
    itemSelector: String(row.item_selector ?? ''),
    titleSelector: String(row.title_selector ?? ''),
    linkSelector: String(row.link_selector ?? ''),
    summarySelector: String(row.summary_selector ?? ''),
    dateSelector: String(row.date_selector ?? ''),
    category: (ALLOWED_CATEGORIES.has(String(row.category)) ? String(row.category) : 'hot') as WebWatchSource['category'],
    region: String(row.region) === 'global' ? 'global' : 'cn',
    enabled: Number(row.enabled ?? 1) === 1,
    consecutiveFailures: Number(row.consecutive_failures ?? 0),
    itemCount: Number(row.item_count ?? 0),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  }
  if (row.last_synced_at != null) source.lastSyncedAt = String(row.last_synced_at)
  if (row.last_success_at != null) source.lastSuccessAt = String(row.last_success_at)
  if (row.last_error != null) source.lastError = String(row.last_error)
  if (row.cooldown_until != null) source.cooldownUntil = String(row.cooldown_until)
  return source
}

export function searchWatchRowToFeed(row: Row): SearchWatchFeed {
  const feed: SearchWatchFeed = {
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    query: String(row.query ?? ''),
    excludeTerms: parseExcludedTerms(row.exclude_terms_json),
    provider: isSearchWatchProviderValue(row.provider) ? row.provider : 'bing-news-rss',
    customTemplateUrl: String(row.custom_template_url ?? ''),
    language: String(row.language ?? 'zh-CN'),
    freshnessDays: Number(row.freshness_days ?? 7),
    category: (ALLOWED_CATEGORIES.has(String(row.category)) ? String(row.category) : 'hot') as SearchWatchFeed['category'],
    region: String(row.region) === 'global' ? 'global' : 'cn',
    enabled: Number(row.enabled ?? 1) === 1,
    dailyQuotaLimit: Number(row.daily_quota_limit ?? DEFAULT_QUOTA),
    dailyRequestsUsed: Number(row.daily_requests_used ?? 0),
    quotaDate: String(row.quota_date ?? ''),
    consecutiveFailures: Number(row.consecutive_failures ?? 0),
    itemCount: Number(row.item_count ?? 0),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  }
  if (row.last_synced_at != null) feed.lastSyncedAt = String(row.last_synced_at)
  if (row.last_success_at != null) feed.lastSuccessAt = String(row.last_success_at)
  if (row.last_error != null) feed.lastError = String(row.last_error)
  if (row.cooldown_until != null) feed.cooldownUntil = String(row.cooldown_until)
  return feed
}
