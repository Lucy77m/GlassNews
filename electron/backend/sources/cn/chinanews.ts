import { parseFeedXml } from '../../feed-parser'
import type { RawFeedItem, SourceAdapter } from '../types'
import { getText, normalizeRankEngagement, toIsoTimestamp } from './helpers'

const CHINANEWS_IMPORT_RSS = 'https://www.chinanews.com.cn/rss/importnews.xml'

export const chinanewsAdapter: SourceAdapter = {
  id: 'chinanews',
  label: '中新网',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'society',
  defaultEnabled: false,
  hasFullText: true,
  async fetchItems(ctx) {
    const xml = await getText(CHINANEWS_IMPORT_RSS, ctx, {
      Referer: 'https://www.chinanews.com.cn/',
    })
    const entries = parseFeedXml(xml)
    const items: RawFeedItem[] = []

    entries.slice(0, 30).forEach((entry, idx) => {
      if (!entry.title || !entry.url) return
      items.push({
        externalId: entry.id || entry.url,
        title: entry.title,
        excerpt: entry.excerpt || entry.title,
        url: entry.url,
        authorHandle: entry.author || '中新网',
        publishedAt: toIsoTimestamp(entry.publishedAt, ctx?.now),
        sourceRank: idx + 1,
        engagementScore: normalizeRankEngagement(idx + 1),
        rawPayload: entry,
      })
    })

    return items
  },
}
