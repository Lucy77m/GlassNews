import type { RawFeedItem, SourceAdapter } from '../types'
import {
  asArray,
  asRecord,
  asString,
  decodeHtmlText,
  getJson,
  normalizeRankEngagement,
  toIsoTimestamp,
} from './helpers'

const WSCN_LIVES_URL =
  'https://api-one-wscn.awtmt.com/apiv1/content/lives?channel=global-channel&limit=25'

export const wallstreetcnAdapter: SourceAdapter = {
  id: 'wallstreetcn',
  label: '华尔街见闻',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'finance',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const payload = await getJson(WSCN_LIVES_URL, ctx, {
      Referer: 'https://wallstreetcn.com/',
    })
    const list = asArray(asRecord(asRecord(payload).data).items)
    const items: RawFeedItem[] = []

    list.forEach((raw, idx) => {
      const row = asRecord(raw)
      const id = asString(row.id)
      const contentText = decodeHtmlText(asString(row.content_text) || (ctx?.desktop ? asString(row.content).replace(/<[^>]+>/g, ' ').trim() : asString(row.content)))
      const title = decodeHtmlText(asString(row.title) || (ctx?.desktop ? asString(row.highlight_title) : '')) || contentText.slice(0, 72)
      const url = asString(row.uri) || (id ? `https://wallstreetcn.com/livenews/${id}` : '')
      if (!title || !url) return

      items.push({
        externalId: id || undefined,
        title,
        excerpt: contentText.slice(0, 400) || title,
        url,
        publishedAt: toIsoTimestamp(row.display_time, ctx?.now),
        sourceRank: idx + 1,
        engagementScore: normalizeRankEngagement(idx + 1),
        rawPayload: raw,
      })
    })

    return items
  },
}
