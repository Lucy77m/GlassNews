/**
 * Pure TS shared core: R20 zero-key topic-search URL building (bing-news-rss /
 * google-news-rss / custom-rss-template) + exclude/freshness/dedupe filtering.
 * Zero Node / Electron / linkedom / Buffer / process — shared with the mobile app.
 */
import type { SearchProviderSettings, SearchWatchFeed } from '../../src/contracts/r20'
import { assertSafeWatchUrl } from './watch-net-pure'

const MAX_QUOTA = 200

export interface NormalizedSearchItem {
  title: string
  url: string
  excerpt: string
  publishedAt?: string
}

export function normalizeExcludeTerms(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const term of raw) {
    if (typeof term !== 'string') continue
    const clean = term.trim().slice(0, 40)
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length >= 20) break
  }
  return out
}

export function validateTemplate(template: string): string | null {
  const value = template.trim()
  if (!value) return '自定义 RSS 模板不能为空'
  if (!value.includes('{query}')) return '自定义 RSS 模板必须包含 {query} 占位符'
  const rendered = value.replaceAll('{query}', 'test')
  try {
    assertSafeWatchUrl(rendered)
  } catch (error) {
    return error instanceof Error ? error.message : '自定义 RSS 模板地址无效'
  }
  return null
}

export function validateQuota(raw: unknown, fallback: number): number {
  const numeric = Number(raw)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(MAX_QUOTA, Math.max(1, Math.round(numeric)))
}

export function validateFreshness(raw: unknown, fallback: number): number {
  const numeric = Number(raw)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(30, Math.max(1, Math.round(numeric)))
}

export function googleLocale(feed: SearchWatchFeed): { hl: string; gl: string; ceid: string } {
  const lang = feed.language.toLowerCase()
  if (feed.region === 'global' && !lang.startsWith('zh')) {
    if (lang.startsWith('ja')) return { hl: 'ja', gl: 'JP', ceid: 'JP:ja' }
    if (lang.startsWith('ko')) return { hl: 'ko', gl: 'KR', ceid: 'KR:ko' }
    return { hl: 'en-US', gl: 'US', ceid: 'US:en' }
  }
  if (lang.startsWith('en') && feed.region === 'global') return { hl: 'en-US', gl: 'US', ceid: 'US:en' }
  if (lang.startsWith('ja')) return { hl: 'ja', gl: 'JP', ceid: 'JP:ja' }
  if (lang.startsWith('ko')) return { hl: 'ko', gl: 'KR', ceid: 'KR:ko' }
  return { hl: 'zh-CN', gl: 'CN', ceid: 'CN:zh-Hans' }
}

export function unwrapBingNewsLink(rawLink: string): string {
  const value = String(rawLink ?? '').trim()
  if (!value) return ''
  try {
    const parsed = new URL(value)
    if (/(^|\.)bing\.com$/i.test(parsed.hostname)) {
      const target = parsed.searchParams.get('url')
      if (target) {
        try {
          const candidate = assertSafeWatchUrl(target)
          return candidate.toString()
        } catch {
          return ''
        }
      }
    }
    return value
  } catch {
    return ''
  }
}

export function buildRssProviderUrl(feed: SearchWatchFeed, settings?: SearchProviderSettings): string {
  if (feed.provider === 'bing-news-rss') {
    return `https://www.bing.com/news/search?q=${encodeURIComponent(feed.query)}&format=rss`
  }
  if (feed.provider === 'google-news-rss') {
    const locale = googleLocale(feed)
    return `https://news.google.com/rss/search?q=${encodeURIComponent(feed.query)}&hl=${locale.hl}&gl=${locale.gl}&ceid=${locale.ceid}`
  }
  const template = feed.customTemplateUrl.trim() || settings?.customTemplateUrl?.trim() || ''
  const err = validateTemplate(template)
  if (err) throw new Error(err)
  return template.replaceAll('{query}', encodeURIComponent(feed.query))
}

export function parseJsonResults(raw: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(raw)) return raw.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
  if (raw && typeof raw === 'object') {
    const rec = raw as Record<string, unknown>
    for (const key of ['results', 'data', 'items', 'articles', 'web']) {
      const value = rec[key]
      if (Array.isArray(value)) return value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    }
  }
  return []
}

export function pickString(rec: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = rec[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

export function applyFilters(items: NormalizedSearchItem[], feed: SearchWatchFeed, nowMs: number): NormalizedSearchItem[] {
  const excludes = feed.excludeTerms.map((term) => term.toLowerCase()).filter(Boolean)
  const freshnessMs = feed.freshnessDays * 86_400_000
  const seen = new Set<string>()
  const out: NormalizedSearchItem[] = []
  for (const item of items) {
    const haystack = `${item.title} ${item.excerpt}`.toLowerCase()
    if (excludes.some((term) => haystack.includes(term))) continue
    if (item.publishedAt) {
      const ts = Date.parse(item.publishedAt)
      if (Number.isFinite(ts) && ts < nowMs - freshnessMs) continue
    }
    let normalizedUrl: string
    try {
      const parsed = assertSafeWatchUrl(item.url)
      parsed.hash = ''
      normalizedUrl = parsed.toString()
    } catch {
      continue
    }
    if (seen.has(normalizedUrl)) continue
    seen.add(normalizedUrl)
    out.push({
      title: item.title.trim().slice(0, 300),
      url: normalizedUrl,
      excerpt: item.excerpt.trim().slice(0, 1200) || item.title.trim().slice(0, 1200),
      ...(item.publishedAt ? { publishedAt: item.publishedAt } : {}),
    })
  }
  return out
}
