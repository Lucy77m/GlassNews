import { randomBytes } from 'node:crypto'
import { resolveStoredSwarmProvider } from '../backend/swarm-provider'
import { readStoredSettings, writeStoredSettings } from '../settings-service'
import { getDatabase } from '../backend/database'
import { createSearchWatchFeed, getSearchWatchFeed, updateSearchWatchFeed } from '../backend/search-watch-engine'
import { isSearchWatchProviderId, type SearchWatchFeedInput } from '../../src/contracts/r20'
import { readStoredWorkspace, writeStoredWorkspace } from '../workspace-service'
import { type ToolEnvelope } from '../mcp/core-service'
import { type JsonRecord, asRecord, fail } from './agent-settings'

export function resolveModelProvider(settings: unknown, explicitProviderId: unknown, slotKey: 'fastDebateModel' | 'swarmAgentModel') {
  const byok = asRecord(asRecord(settings).byok)
  const slots = asRecord(byok.slots)
  const slot = asRecord(slots[slotKey])
  const providerId = typeof explicitProviderId === 'string' && explicitProviderId.trim()
    ? explicitProviderId.trim()
    : typeof slot.providerId === 'string' ? slot.providerId.trim() : ''
  const modelFromSlot = typeof slot.model === 'string' ? slot.model.trim() : ''
  if (!providerId) return null
  const stored = resolveStoredSwarmProvider(settings, providerId)
  if (!stored) return null
  const providers = Array.isArray(byok.providers) ? byok.providers : []
  let model = modelFromSlot
  let name = providerId
  for (const entry of providers) {
    const provider = asRecord(entry)
    if (String(provider.id ?? '') !== providerId) continue
    if (!model && Array.isArray(provider.models)) {
      const first = provider.models.find((item): item is string => typeof item === 'string' && Boolean(item.trim()))
      model = first?.trim() ?? ''
    }
    if (typeof provider.name === 'string' && provider.name.trim()) name = provider.name.trim()
    break
  }
  if (!model) return null
  return { id: stored.id, name, kind: stored.kind, baseUrl: stored.baseUrl, model }
}

export function toggleBookmark(args: JsonRecord): ToolEnvelope {
  const url = typeof args.url === 'string' ? args.url.trim() : ''
  if (!/^https?:\/\//i.test(url)) return fail('INVALID_ARGUMENT', 'url 必须是 http/https 地址')
  const now = new Date().toISOString()
  const current = asRecord(readStoredWorkspace())
  const saved = Array.isArray(current.savedArticles) ? [...current.savedArticles] : []
  const existingIndex = saved.findIndex((entry) => asRecord(entry).url === url)
  let bookmarked = false
  if (existingIndex >= 0) {
    saved.splice(existingIndex, 1)
  } else {
    const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim().slice(0, 300) : url
    const note = typeof args.note === 'string' ? args.note.trim().slice(0, 1000) : undefined
    saved.unshift({
      id: `saved_${randomBytes(6).toString('hex')}`,
      url,
      title,
      excerpt: title,
      platform: 'rss',
      publishedAt: now,
      savedAt: now,
      ...(note ? { note } : {}),
    })
    bookmarked = true
  }
  const next = { ...current, version: 1, updatedAt: now, savedArticles: saved }
  writeStoredWorkspace(next)
  return { ok: true, data: { url, bookmarked, savedCount: saved.length } }
}

export function updateKeywordFilters(args: JsonRecord): ToolEnvelope {
  const raw = readStoredSettings()
  const root = asRecord(raw)
  const sources = { ...asRecord(root.sources) }
  const cleanList = (value: unknown): string[] | undefined => {
    if (!Array.isArray(value)) return undefined
    return Array.from(new Set(value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim().slice(0, 60))
      .filter(Boolean))).slice(0, 100)
  }
  const muted = cleanList(args.mutedKeywords)
  const boost = cleanList(args.boostKeywords)
  if (muted) sources.mutedKeywords = muted
  if (boost) sources.boostKeywords = boost
  void writeStoredSettings({ ...root, sources })
  return { ok: true, data: { mutedKeywords: sources.mutedKeywords ?? [], boostKeywords: sources.boostKeywords ?? [] } }
}

export function manageRssFeed(args: JsonRecord): ToolEnvelope {
  const action = typeof args.action === 'string' ? args.action : ''
  const url = typeof args.url === 'string' ? args.url.trim() : ''
  if (!['add', 'remove', 'enable', 'disable'].includes(action)) return fail('INVALID_ARGUMENT', 'action 必须是 add/remove/enable/disable')
  if (!/^https?:\/\//i.test(url)) return fail('INVALID_ARGUMENT', 'url 必须是合法 http/https 地址')
  const raw = readStoredSettings()
  const root = asRecord(raw)
  const sources = { ...asRecord(root.sources) }
  const existing = Array.isArray(sources.customRssUrls) ? sources.customRssUrls.filter((item): item is string => typeof item === 'string') : []
  const disabled = new Set(Array.isArray(sources.disabledCustomRssUrls) ? sources.disabledCustomRssUrls.filter((item): item is string => typeof item === 'string') : [])
  let nextUrls = existing
  if (action === 'add') {
    if (!existing.includes(url)) nextUrls = [...existing, url]
    disabled.delete(url)
  } else if (action === 'remove') {
    nextUrls = existing.filter((item) => item !== url)
    disabled.delete(url)
  } else if (action === 'enable') {
    if (!existing.includes(url)) nextUrls = [...existing, url]
    disabled.delete(url)
  } else {
    if (!existing.includes(url)) nextUrls = [...existing, url]
    disabled.add(url)
  }
  sources.customRssUrls = nextUrls
  const nextUrlSet = new Set(nextUrls)
  sources.disabledCustomRssUrls = Array.from(disabled).filter((item) => nextUrlSet.has(item))
  void writeStoredSettings({ ...root, sources })
  return { ok: true, data: { action, url, customRssUrls: nextUrls, disabledCustomRssUrls: sources.disabledCustomRssUrls, enabled: !disabled.has(url) } }
}

export function saveSearchWatchFeed(args: JsonRecord): ToolEnvelope {
  for (const key of Object.keys(args)) {
    if (/(api[-_]?key|secret|token|password|credential|authorization)/i.test(key)) {
      return fail('INVALID_ARGUMENT', 'save_search_watch 不接受任何 API Key、令牌或凭据字段。')
    }
  }
  const feedId = typeof args.feedId === 'string' ? args.feedId.trim().slice(0, 120) : ''
  const name = typeof args.name === 'string' ? args.name.trim().slice(0, 80) : ''
  const query = typeof args.query === 'string' ? args.query.trim().slice(0, 200) : ''
  const patch: SearchWatchFeedInput = { name, query }
  if (args.provider !== undefined) {
    if (!isSearchWatchProviderId(args.provider)) return fail('INVALID_ARGUMENT', 'provider 不受支持')
    patch.provider = args.provider
  }
  if (typeof args.customTemplateUrl === 'string') patch.customTemplateUrl = args.customTemplateUrl.trim().slice(0, 512)
  if (Array.isArray(args.excludeTerms)) {
    patch.excludeTerms = args.excludeTerms
      .filter((term): term is string => typeof term === 'string')
      .map((term) => term.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 20)
  }
  if (typeof args.language === 'string') patch.language = args.language.trim().slice(0, 16)
  if (typeof args.freshnessDays === 'number' && Number.isFinite(args.freshnessDays)) patch.freshnessDays = args.freshnessDays
  if (typeof args.category === 'string') patch.category = args.category as SearchWatchFeedInput['category']
  if (args.region === 'cn' || args.region === 'global') patch.region = args.region
  if (typeof args.enabled === 'boolean') patch.enabled = args.enabled
  if (typeof args.dailyQuotaLimit === 'number' && Number.isFinite(args.dailyQuotaLimit)) {
    patch.dailyQuotaLimit = args.dailyQuotaLimit
  }
  const db = getDatabase()
  if (feedId) {
    const existing = getSearchWatchFeed(db, feedId)
    if (!existing) return fail('NOT_FOUND', `未找到搜索追踪源：${feedId}`)
    if (!name) patch.name = existing.name
    if (!query) patch.query = existing.query
    const result = updateSearchWatchFeed(db, feedId, patch)
    if (!result.ok) return fail('INVALID_ARGUMENT', result.error)
    return { ok: true, data: { feed: result.feed, created: false } }
  }
  if (!name) return fail('INVALID_ARGUMENT', '创建搜索追踪源时 name 必填')
  if (!query) return fail('INVALID_ARGUMENT', '创建搜索追踪源时 query 必填')
  const result = createSearchWatchFeed(db, patch)
  if (!result.ok) return fail('INVALID_ARGUMENT', result.error)
  return { ok: true, data: { feed: result.feed, created: true } }
}
