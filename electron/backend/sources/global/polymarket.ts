import { fetchJson } from '../../../../src/core/http-fetch'
import { asArray, asNumber, asRecord, asString, normalizeRankEngagement, toIsoTimestamp } from '../cn/helpers'
import type { RawFeedItem, SourceAdapter } from '../types'

export const POLYMARKET_EVENTS_URL =
  'https://gamma-api.polymarket.com/events?active=true&closed=false&archived=false&limit=10&order=volume24hr&ascending=false'

function parseStringifiedArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((item) => String(item ?? ''))
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (Array.isArray(parsed)) return parsed.map((item) => String(item ?? ''))
    } catch {
      return []
    }
  }
  return []
}

function formatVolume(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0'
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`
  return String(Math.round(value))
}

function extractTopProbability(event: Record<string, unknown>): { probability?: number; question?: string } {
  let best: { probability?: number; question?: string } = {}
  for (const rawMarket of asArray(event.markets)) {
    const market = asRecord(rawMarket)
    if (market.closed === true || market.active === false) continue
    const outcomes = parseStringifiedArray(market.outcomes)
    const prices = parseStringifiedArray(market.outcomePrices).map((price) => Number(price))
    if (outcomes.length === 0 || prices.length === 0) continue
    const index = outcomes.findIndex((outcome) => outcome.trim().toLowerCase() === 'yes')
    const price = index >= 0 ? prices[index] ?? Number.NaN : Math.max(...prices)
    if (!Number.isFinite(price) || price < 0 || price > 1) continue
    if (best.probability == null || price > best.probability) {
      best = {
        probability: price,
        question: asString(market.groupItemTitle) || asString(market.question) || undefined,
      }
    }
  }
  return best
}

export function parsePolymarketEvents(payload: unknown, fallbackNow?: Date): RawFeedItem[] {
  const items: RawFeedItem[] = []
  const seen = new Set<string>()
  for (const raw of asArray(payload)) {
    const event = asRecord(raw)
    const title = asString(event.title)
    const slug = asString(event.slug) || asString(event.id)
    if (!title || !slug) continue
    const url = `https://polymarket.com/event/${slug}`
    if (seen.has(url)) continue
    seen.add(url)
    const rank = items.length + 1
    const top = extractTopProbability(event)
    const volume24hr = asNumber(event.volume24hr, 0)
    const probabilityText = top.probability != null ? `${Math.round(top.probability * 100)}%` : '—'
    const probabilityLabel = top.question ? `${top.question} ` : ''
    const description = asString(event.description)
    const excerptParts = [
      `隐含概率 ${probabilityText}${top.question ? `（${probabilityLabel.trim()}）` : ''}`,
      `24h 成交量 $${formatVolume(volume24hr)}`,
      description ? description.slice(0, 180) : '',
    ].filter(Boolean)
    items.push({
      externalId: slug,
      title,
      excerpt: excerptParts.join(' · ').slice(0, 600),
      url,
      authorHandle: 'Polymarket',
      publishedAt: toIsoTimestamp(event.startDate ?? event.createdAt, fallbackNow),
      sourceRank: rank,
      heatRaw: `Vol24h $${formatVolume(volume24hr)}`,
      engagementScore: Math.min(100, Math.round(normalizeRankEngagement(rank) * 0.6 + Math.min(40, Math.log10(Math.max(1, volume24hr)) * 6))),
    })
    if (items.length >= 25) break
  }
  return items
}

export const polymarketAdapter: SourceAdapter = {
  id: 'polymarket',
  label: 'Polymarket 预测市场',
  region: 'en',
  networkTier: 'global',
  defaultCategory: 'finance',
  defaultEnabled: false,
  hasFullText: false,
  packId: 'macro-markets',
  async fetchItems(ctx) {
    const payload = await fetchJson<unknown>(POLYMARKET_EVENTS_URL, {
      fetchImpl: ctx?.fetchImpl,
      timeoutMs: ctx?.timeoutMs,
      retries: ctx?.retries,
      maxBytes: 6 * 1024 * 1024,
      headers: { Accept: 'application/json' },
    })
    return parsePolymarketEvents(payload, ctx?.now)
  },
}
