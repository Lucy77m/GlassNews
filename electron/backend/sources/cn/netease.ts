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

const NETEASE_HOT_URL = 'https://m.163.com/fe/api/hot/news/flow'

export const neteaseAdapter: SourceAdapter = {
  id: 'netease',
  label: '网易新闻',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'society',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const payload = await getJson(NETEASE_HOT_URL, ctx, {
      Referer: 'https://m.163.com/',
    })
    const list = asArray(asRecord(asRecord(payload).data).list)
    const items: RawFeedItem[] = []

    list.slice(0, 35).forEach((raw, idx) => {
      const row = asRecord(raw)
      const docid = asString(row.docid)
      const title = decodeHtmlText(asString(row.title))
      const url = asString(row.url) || (docid ? `https://www.163.com/dy/article/${docid}.html` : '')
      if (!title || !url) return

      const sourceName = decodeHtmlText(asString(row.source))
      const hotScore = asNumber(row.hotScore, 0)
      const heatRaw = hotScore > 0 ? `热度 ${hotScore}` : undefined
      const digest = decodeHtmlText(asString(row.digest))

      items.push({
        externalId: docid || undefined,
        title,
        excerpt: [sourceName, heatRaw ?? '', digest].filter(Boolean).join(' · ').slice(0, 400) || title,
        url,
        authorHandle: sourceName || undefined,
        publishedAt: toIsoTimestamp(row.ptime, ctx?.now),
        sourceRank: idx + 1,
        heatRaw,
        engagementScore: normalizeRankEngagement(idx + 1, hotScore),
        rawPayload: raw,
      })
    })

    return items
  },
}
