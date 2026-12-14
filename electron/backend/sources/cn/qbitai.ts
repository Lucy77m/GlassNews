import { parseFeedXml } from '../../feed-parser'
import type { RawFeedItem, SourceAdapter } from '../types'
import { getText, normalizeRankEngagement, toIsoTimestamp } from './helpers'

const QBITAI_FEED_URL = 'https://www.qbitai.com/feed'

export const qbitaiAdapter: SourceAdapter = {
  id: 'qbitai',
  label: '量子位',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'ai',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const xml = await getText(QBITAI_FEED_URL, ctx, {
      Referer: 'https://www.qbitai.com/',
    })
    const entries = parseFeedXml(xml)
    const items: RawFeedItem[] = []

    entries.slice(0, 25).forEach((entry, idx) => {
      if (!entry.title || !entry.url) return
      items.push({
        externalId: entry.id || entry.url,
        title: entry.title,
        excerpt: entry.excerpt || entry.title,
        url: entry.url,
        authorHandle: entry.author || '量子位',
        publishedAt: toIsoTimestamp(entry.publishedAt, ctx?.now),
        sourceRank: idx + 1,
        engagementScore: normalizeRankEngagement(idx + 1),
        rawPayload: entry,
      })
    })

    return items
  },
}
