/**
 * Pure TS shared core: FreshRSS (Google Reader API) + Miniflux v1 REST clients.
 * Injected `FeedSyncFetchImpl`, `redirect: 'error'`, HTTPS-only via `assertSafeSelfHostedUrl`.
 * Zero Node / Electron / linkedom / Buffer / process — shared with the mobile app.
 */
import type { FeedSyncProvider } from '../../src/contracts/r21'
import { assertSafeSelfHostedUrl } from './url-safety'
import { bytesToBase64 } from './sync-crypto-pure'
import { assertTextWithinResponseBudget, capResponseByteBudget, readResponseTextWithinBudget } from './response-byte-budget'

export const FEED_SYNC_RESPONSE_MAX_BYTES = 4 * 1024 * 1024

export interface FeedSyncHttpResponse {
  ok: boolean
  status: number
  text: string
  headers?: { get?: (name: string) => string | null }
}

export interface FeedSyncFetchInit {
  method: string
  headers: Record<string, string>
  body?: string
  redirect: 'error'
  signal?: AbortSignal
  maxBytes?: number
}

export type FeedSyncFetchImpl = (
  url: string,
  init: FeedSyncFetchInit,
) => Promise<FeedSyncHttpResponse>

export interface RemoteFeed {
  remoteId: string
  title: string
  url: string
  htmlUrl?: string
  categoryNames: string[]
  categoryIds: string[]
}

export interface RemoteCategory {
  remoteId: string
  name: string
}

export interface RemoteItem {
  remoteId: string
  title: string
  url: string
  summary: string
  publishedAt?: string
  read: boolean
  starred: boolean
  feedTitle?: string
  audioUrl?: string
  audioMime?: string
  audioDurationSec?: number
}

export interface FeedSyncClient {
  provider: FeedSyncProvider
  listSubscriptions(): Promise<{ feeds: RemoteFeed[]; categories: RemoteCategory[] }>
  listItems(options?: { limit?: number }): Promise<RemoteItem[]>
  markRead(remoteId: string, read: boolean): Promise<void>
  markStarred(remoteId: string, starred: boolean): Promise<void>
}

export interface FeedSyncCredentials {
  username?: string
  password?: string
  apiToken?: string
}

export interface FeedSyncClientOptions {
  baseUrl: string
  credentials: FeedSyncCredentials
  allowLanSelfHosted?: boolean
  fetchImpl?: FeedSyncFetchImpl
  timeoutMs?: number
  /** Optional tighter response limit; never expands the default cap. */
  maxBytes?: number
}

export class FeedSyncHttpError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'FeedSyncHttpError'
    this.status = status
  }
}

const defaultFetchImpl: FeedSyncFetchImpl = async (url, init) => {
  const { maxBytes = FEED_SYNC_RESPONSE_MAX_BYTES, ...request } = init
  const response = await fetch(url, request as RequestInit)
  if (!response.ok) void response.body?.cancel().catch(() => undefined)
  return {
    ok: response.ok,
    status: response.status,
    text: response.ok ? await readResponseTextWithinBudget(response, maxBytes, init.signal) : '',
    headers: response.headers,
  }
}

function stripHtml(value: string): string {
  return String(value ?? '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function epochToIso(value: unknown): string | undefined {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return undefined
  const ms = num > 1e12 ? num : num * 1000
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return undefined
  const now = Date.now()
  if (date.getTime() > now + 24 * 3600_000) return undefined
  return date.toISOString()
}

function isoOrUndefined(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return undefined
  if (parsed > Date.now() + 24 * 3600_000) return undefined
  return new Date(parsed).toISOString()
}

function parseAudioMime(value: unknown): string {
  const mime = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return mime.startsWith('audio/') ? mime : ''
}

function withTimeoutSignal(timeoutMs: number): AbortSignal | undefined {
  try {
    return AbortSignal.timeout(timeoutMs)
  } catch {
    return undefined
  }
}

/* ------------------------------------------------------------------ */
/* FreshRSS (Google Reader API)                                        */
/* ------------------------------------------------------------------ */

export class FreshRssClient implements FeedSyncClient {
  readonly provider = 'freshrss' as const
  private readonly baseUrl: string
  private readonly credentials: FeedSyncCredentials
  private readonly fetchImpl: FeedSyncFetchImpl
  private readonly timeoutMs: number
  private readonly maxBytes: number
  private authToken: string | null = null
  private writeToken: string | null = null

  constructor(options: FeedSyncClientOptions) {
    const safe = assertSafeSelfHostedUrl(options.baseUrl, { allowLan: options.allowLanSelfHosted === true })
    let pathname = safe.pathname.replace(/\/+$/, '')
    if (!pathname.endsWith('/api/greader.php')) pathname = `${pathname}/api/greader.php`.replace(/\/{2,}/g, '/')
    this.baseUrl = `${safe.origin}${pathname}`
    this.credentials = options.credentials
    this.fetchImpl = options.fetchImpl ?? defaultFetchImpl
    this.timeoutMs = options.timeoutMs ?? 10_000
    this.maxBytes = capResponseByteBudget(FEED_SYNC_RESPONSE_MAX_BYTES, options.maxBytes)
  }

  private async request(
    path: string,
    init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  ): Promise<string> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: init.method ?? 'GET',
      headers: { Accept: 'application/json, text/plain, */*', ...(init.headers ?? {}) },
      ...(init.body !== undefined ? { body: init.body } : {}),
      redirect: 'error',
      signal: withTimeoutSignal(this.timeoutMs),
      maxBytes: this.maxBytes,
    })
    if (!response.ok) {
      throw new FeedSyncHttpError(`FreshRSS 请求失败（HTTP ${response.status}）`, response.status)
    }
    if (this.fetchImpl !== defaultFetchImpl) assertTextWithinResponseBudget(response.text, this.maxBytes)
    return response.text
  }

  private async ensureAuth(): Promise<string> {
    if (this.authToken) return this.authToken
    const username = this.credentials.username ?? ''
    const password = this.credentials.password ?? this.credentials.apiToken ?? ''
    if (!username || !password) throw new Error('缺少 FreshRSS 账号或密码')
    const body = `Email=${encodeURIComponent(username)}&Passwd=${encodeURIComponent(password)}`
    const text = await this.request('/accounts/ClientLogin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    })
    const match = text.match(/(?:^|\n)Auth=([^\r\n]+)/)
    if (!match?.[1]) throw new Error('FreshRSS 登录失败：未返回 Auth 令牌')
    this.authToken = match[1].trim()
    return this.authToken
  }

  private async authHeaders(): Promise<Record<string, string>> {
    const token = await this.ensureAuth()
    return { Authorization: `GoogleLogin auth=${token}` }
  }

  private async ensureWriteToken(): Promise<string> {
    if (this.writeToken) return this.writeToken
    const headers = await this.authHeaders()
    const token = (await this.request('/reader/api/0/token', { headers })).trim()
    if (!token) throw new Error('FreshRSS 未返回写入令牌')
    this.writeToken = token
    return token
  }

  async listSubscriptions(): Promise<{ feeds: RemoteFeed[]; categories: RemoteCategory[] }> {
    const headers = await this.authHeaders()
    const text = await this.request('/reader/api/0/subscription/list?output=json', { headers })
    const parsed = JSON.parse(text) as {
      subscriptions?: Array<{
        id?: string
        title?: string
        url?: string
        htmlUrl?: string
        categories?: Array<{ id?: string; label?: string }>
      }>
    }
    const categories: RemoteCategory[] = []
    const seenCats = new Set<string>()
    const feeds: RemoteFeed[] = []
    for (const sub of parsed.subscriptions ?? []) {
      const url = typeof sub.url === 'string' ? sub.url.trim() : ''
      if (!url) continue
      const categoryNames: string[] = []
      const categoryIds: string[] = []
      for (const cat of sub.categories ?? []) {
        const label = typeof cat.label === 'string' ? cat.label.trim() : ''
        const id = typeof cat.id === 'string' ? cat.id.trim() : label
        if (!label && !id) continue
        const name = label || id
        categoryNames.push(name)
        categoryIds.push(id || name)
        if (!seenCats.has(name)) {
          seenCats.add(name)
          categories.push({ remoteId: id || name, name })
        }
      }
      feeds.push({
        remoteId: typeof sub.id === 'string' ? sub.id : url,
        title: (sub.title ?? url).trim().slice(0, 160),
        url,
        ...(sub.htmlUrl ? { htmlUrl: sub.htmlUrl } : {}),
        categoryNames,
        categoryIds,
      })
    }
    return { feeds, categories }
  }

  async listItems(options?: { limit?: number }): Promise<RemoteItem[]> {
    const headers = await this.authHeaders()
    const limit = Math.min(500, Math.max(1, options?.limit ?? 100))
    const text = await this.request(
      `/reader/api/0/stream/contents/reading-list?output=json&n=${limit}&r=n`,
      { headers },
    )
    const parsed = JSON.parse(text) as {
      items?: Array<{
        id?: string
        title?: string
        canonical?: Array<{ href?: string }>
        alternate?: Array<{ href?: string }>
        summary?: { content?: string }
        published?: number
        updated?: number
        categories?: string[]
        origin?: { title?: string }
        enclosure?: Array<{ href?: string; type?: string }>
        enclosureLink?: string
      }>
    }
    const items: RemoteItem[] = []
    for (const item of parsed.items ?? []) {
      const remoteId = typeof item.id === 'string' ? item.id : ''
      const url = item.canonical?.[0]?.href ?? item.alternate?.[0]?.href ?? ''
      if (!remoteId || !url) continue
      const categories = Array.isArray(item.categories) ? item.categories : []
      const enclosure = Array.isArray(item.enclosure) ? item.enclosure[0] : undefined
      const audioHref = enclosure?.href ?? item.enclosureLink
      const audioMime = parseAudioMime(enclosure?.type)
      items.push({
        remoteId,
        title: (item.title ?? url).trim().slice(0, 300),
        url,
        summary: stripHtml(item.summary?.content ?? '').slice(0, 1200),
        publishedAt: epochToIso(item.published) ?? epochToIso(item.updated),
        read: categories.includes('user/-/state/com.google/read'),
        starred: categories.includes('user/-/state/com.google/starred'),
        ...(item.origin?.title ? { feedTitle: item.origin.title.slice(0, 120) } : {}),
        ...(audioHref ? { audioUrl: audioHref } : {}),
        ...(audioMime ? { audioMime } : {}),
      })
    }
    return items
  }

  private async editTag(remoteId: string, tag: string, add: boolean): Promise<void> {
    const headers = await this.authHeaders()
    const token = await this.ensureWriteToken()
    const body = new URLSearchParams()
    body.set('i', remoteId)
    body.set(add ? 'a' : 'r', tag)
    body.set('T', token)
    await this.request('/reader/api/0/edit-tag', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    })
  }

  async markRead(remoteId: string, read: boolean): Promise<void> {
    await this.editTag(remoteId, 'user/-/state/com.google/read', read)
  }

  async markStarred(remoteId: string, starred: boolean): Promise<void> {
    await this.editTag(remoteId, 'user/-/state/com.google/starred', starred)
  }
}

/* ------------------------------------------------------------------ */
/* Miniflux v1 REST                                                    */
/* ------------------------------------------------------------------ */

export class MinifluxClient implements FeedSyncClient {
  readonly provider = 'miniflux' as const
  private readonly baseUrl: string
  private readonly headers: Record<string, string>
  private readonly fetchImpl: FeedSyncFetchImpl
  private readonly timeoutMs: number
  private readonly maxBytes: number

  constructor(options: FeedSyncClientOptions) {
    const safe = assertSafeSelfHostedUrl(options.baseUrl, { allowLan: options.allowLanSelfHosted === true })
    this.baseUrl = `${safe.origin}${safe.pathname.replace(/\/+$/, '')}`
    const apiToken = options.credentials.apiToken?.trim()
    if (apiToken) {
      this.headers = { 'X-Auth-Token': apiToken }
    } else {
      const username = options.credentials.username ?? ''
      const password = options.credentials.password ?? ''
      if (!username || !password) throw new Error('缺少 Miniflux API Token 或账号密码')
      this.headers = { Authorization: `Basic ${bytesToBase64(new TextEncoder().encode(`${username}:${password}`))}` }
    }
    this.fetchImpl = options.fetchImpl ?? defaultFetchImpl
    this.timeoutMs = options.timeoutMs ?? 10_000
    this.maxBytes = capResponseByteBudget(FEED_SYNC_RESPONSE_MAX_BYTES, options.maxBytes)
  }

  private async request(
    path: string,
    init: { method?: string; body?: string } = {},
  ): Promise<string> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: init.method ?? 'GET',
      headers: { Accept: 'application/json', ...this.headers },
      ...(init.body !== undefined ? { body: init.body } : {}),
      redirect: 'error',
      signal: withTimeoutSignal(this.timeoutMs),
      maxBytes: this.maxBytes,
    })
    if (!response.ok) {
      throw new FeedSyncHttpError(`Miniflux 请求失败（HTTP ${response.status}）`, response.status)
    }
    if (this.fetchImpl !== defaultFetchImpl) assertTextWithinResponseBudget(response.text, this.maxBytes)
    return response.text
  }

  async listSubscriptions(): Promise<{ feeds: RemoteFeed[]; categories: RemoteCategory[] }> {
    const catRaw = JSON.parse(await this.request('/v1/categories')) as
      | Array<{ id?: number | string; title?: string }>
      | { categories?: Array<{ id?: number | string; title?: string }> }
    const categoryList = Array.isArray(catRaw) ? catRaw : (catRaw.categories ?? [])
    const categories: RemoteCategory[] = []
    const catNameById = new Map<string, string>()
    for (const cat of categoryList) {
      const id = String(cat.id ?? '').trim()
      const name = (cat.title ?? '').trim()
      if (!id || !name) continue
      catNameById.set(id, name)
      categories.push({ remoteId: id, name })
    }
    const feedsRaw = JSON.parse(await this.request('/v1/feeds')) as
      | Array<{
          id?: number | string
          title?: string
          feed_url?: string
          site_url?: string
          category?: { id?: number | string; title?: string }
        }>
      | {
          feeds?: Array<{
            id?: number | string
            title?: string
            feed_url?: string
            site_url?: string
            category?: { id?: number | string; title?: string }
          }>
        }
    const feedList = Array.isArray(feedsRaw) ? feedsRaw : (feedsRaw.feeds ?? [])
    const feeds: RemoteFeed[] = []
    for (const feed of feedList) {
      const url = typeof feed.feed_url === 'string' ? feed.feed_url.trim() : ''
      if (!url) continue
      const catId = String(feed.category?.id ?? '').trim()
      const catName = (feed.category?.title ?? catNameById.get(catId) ?? '').trim()
      if (catId && catName && !catNameById.has(catId)) {
        catNameById.set(catId, catName)
        categories.push({ remoteId: catId, name: catName })
      }
      feeds.push({
        remoteId: String(feed.id ?? url),
        title: (feed.title ?? url).trim().slice(0, 160),
        url,
        ...(feed.site_url ? { htmlUrl: feed.site_url } : {}),
        categoryNames: catName ? [catName] : [],
        categoryIds: catId ? [catId] : [],
      })
    }
    return { feeds, categories }
  }

  async listItems(options?: { limit?: number }): Promise<RemoteItem[]> {
    const limit = Math.min(500, Math.max(1, options?.limit ?? 100))
    const text = await this.request(`/v1/entries?limit=${limit}&order=published_at&direction=desc`)
    const parsed = JSON.parse(text) as {
      entries?: Array<{
        id?: number | string
        title?: string
        url?: string
        content?: string
        published_at?: string
        status?: string
        starred?: boolean
        feed?: { title?: string }
        enclosure?: { url?: string; mime_type?: string } | null
      }>
    }
    const items: RemoteItem[] = []
    for (const entry of parsed.entries ?? []) {
      const remoteId = String(entry.id ?? '').trim()
      const url = typeof entry.url === 'string' ? entry.url.trim() : ''
      if (!remoteId || !url) continue
      const audioMime = parseAudioMime(entry.enclosure?.mime_type)
      items.push({
        remoteId,
        title: (entry.title ?? url).trim().slice(0, 300),
        url,
        summary: stripHtml(entry.content ?? '').slice(0, 1200),
        publishedAt: isoOrUndefined(entry.published_at),
        read: entry.status === 'read',
        starred: entry.starred === true,
        ...(entry.feed?.title ? { feedTitle: entry.feed.title.slice(0, 120) } : {}),
        ...(entry.enclosure?.url ? { audioUrl: entry.enclosure.url } : {}),
        ...(audioMime ? { audioMime } : {}),
      })
    }
    return items
  }

  async markRead(remoteId: string, read: boolean): Promise<void> {
    const numeric = Number(remoteId)
    const entryId = Number.isInteger(numeric) && numeric > 0 ? numeric : remoteId
    await this.request('/v1/entries', {
      method: 'PUT',
      body: JSON.stringify({ entry_ids: [entryId], status: read ? 'read' : 'unread' }),
    })
  }

  async markStarred(remoteId: string, starred: boolean): Promise<void> {
    await this.request(`/v1/entries/${encodeURIComponent(remoteId)}/bookmark`, {
      method: 'PUT',
      body: JSON.stringify({ bookmarked: starred }),
    })
  }
}

export function createFeedSyncClient(
  provider: FeedSyncProvider,
  options: FeedSyncClientOptions,
): FeedSyncClient {
  if (provider === 'miniflux') return new MinifluxClient(options)
  return new FreshRssClient(options)
}
