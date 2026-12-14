import type { RawFeedItem, SourceAdapter } from '../types'
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  decodeHtmlText,
  getJson,
  normalizeRankEngagement,
  toIsoTimestamp,
} from './helpers'

const GEEKPARK_API_URL = 'https://mainssl.geekpark.net/api/v2'

export const geekparkAdapter: SourceAdapter = {
  id: 'geekpark',
  label: '极客公园',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'tech',
  defaultEnabled: false,
  hasFullText: true,
  async fetchItems(ctx) {
    const payload = await getJson(GEEKPARK_API_URL, ctx, {
      Referer: 'https://www.geekpark.net/',
    })
    const list = asArray(asRecord(payload).homepage_posts)
    const items: RawFeedItem[] = []

    list.forEach((raw, idx) => {
      const post = asRecord(asRecord(raw).post)
      const id = asString(post.id)
      const title = decodeHtmlText(asString(post.title))
      const url = id ? `https://www.geekpark.net/news/${id}` : ''
      if (!title || !url) return

      const views = asNumber(post.views, 0)
      const abstract = decodeHtmlText(asString(post.abstract))

      items.push({
        externalId: id,
        title,
        excerpt: abstract.slice(0, 400) || title,
        url,
        publishedAt: toIsoTimestamp(post.published_timestamp ?? post.created_at, ctx?.now),
        sourceRank: idx + 1,
        heatRaw: views > 0 ? `${views} 阅读` : undefined,
        engagementScore: normalizeRankEngagement(idx + 1, views),
        rawPayload: raw,
      })
    })

    return items
  },
}
