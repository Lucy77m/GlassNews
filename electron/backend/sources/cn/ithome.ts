import { parseFeedXml } from '../../feed-parser'
import type { RawFeedItem, SourceAdapter } from '../types'
import { getText, normalizeRankEngagement, toIsoTimestamp } from './helpers'

const ITHOME_RSS_URL = 'https://www.ithome.com/rss/'

export const ithomeAdapter: SourceAdapter = {
  id: 'ithome',
  label: 'IT之家',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'tech',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const xml = await getText(ITHOME_RSS_URL, ctx)
    const entries = parseFeedXml(xml)
    const items: RawFeedItem[] = []

    entries.slice(0, 40).forEach((entry, idx) => {
      if (!entry.title || !entry.url) return
      items.push({
        externalId: entry.id || entry.url,
        title: entry.title,
        excerpt: entry.excerpt || entry.title,
        url: entry.url,
        authorHandle: entry.author || undefined,
        publishedAt: toIsoTimestamp(entry.publishedAt, ctx?.now),
        sourceRank: idx + 1,
        engagementScore: normalizeRankEngagement(idx + 1),
        rawPayload: entry,
      })
    })

    return items
  },
}
