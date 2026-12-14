import { parseFeedXml } from '../../feed-parser'
import { getText, normalizeRankEngagement, toIsoTimestamp } from '../cn/helpers'
import type { RawFeedItem, SourceAdapter } from '../types'

const PRODUCT_HUNT_FEED_URL = 'https://www.producthunt.com/feed'

export const producthuntAdapter: SourceAdapter = {
  id: 'producthunt',
  label: 'Product Hunt',
  region: 'en',
  networkTier: 'global',
  defaultCategory: 'tech',
  defaultEnabled: true,
  hasFullText: false,
  async fetchItems(ctx) {
    const xml = await getText(PRODUCT_HUNT_FEED_URL, ctx, {
      Accept: 'application/atom+xml, application/rss+xml, application/xml, text/xml;q=0.9',
    })
    const entries = parseFeedXml(xml)
    return entries.slice(0, 30).map((entry, idx): RawFeedItem => {
      const rank = idx + 1
      return {
        externalId: entry.id || entry.url,
        title: entry.title,
        excerpt: (entry.excerpt || entry.title).slice(0, 320),
        url: entry.url,
        authorHandle: entry.author || undefined,
        publishedAt: toIsoTimestamp(entry.publishedAt, ctx?.now),
        sourceRank: rank,
        heatRaw: `PH #${rank}`,
        engagementScore: normalizeRankEngagement(rank),
        rawPayload: entry,
      }
    })
  },
}
