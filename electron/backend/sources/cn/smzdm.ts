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

const SMZDM_RANK_URL = 'https://post.smzdm.com/rank/json_more/?unit=1&p=1'

export const smzdmAdapter: SourceAdapter = {
  id: 'smzdm',
  label: '什么值得买',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'culture',
  defaultEnabled: false,
  hasFullText: true,
  async fetchItems(ctx) {
    const payload = await getJson(SMZDM_RANK_URL, ctx, {
      Referer: 'https://post.smzdm.com/',
    })
    const list = asArray(asRecord(payload).data)
    const items: RawFeedItem[] = []

    list.slice(0, 30).forEach((raw, idx) => {
      const row = asRecord(raw)
      const title = decodeHtmlText(asString(row.title))
      const url = asString(row.article_url) || asString(row.url)
      if (!title || !url) return

      const content = decodeHtmlText(asString(row.content))
      const nickname = decodeHtmlText(asString(row.nickname))
      const collection = asString(row.collection_count)

      items.push({
        externalId: asString(row.article_id) || url,
        title,
        excerpt: [nickname, content].filter(Boolean).join(' · ').slice(0, 400) || title,
        url,
        authorHandle: nickname || undefined,
        publishedAt: toIsoTimestamp(row.publish_date_lt ?? row.publish_date, ctx?.now),
        sourceRank: idx + 1,
        heatRaw: collection ? `${collection} 收藏` : undefined,
        engagementScore: normalizeRankEngagement(idx + 1),
        rawPayload: raw,
      })
    })

    return items
  },
}
