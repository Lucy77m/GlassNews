import type { RawFeedItem, SourceAdapter } from '../types'
import {
  asArray,
  asRecord,
  asString,
  decodeHtmlText,
  normalizeRankEngagement,
  postJson,
  toIsoTimestamp,
} from './helpers'

const KR36_NEWSFLASH_URL = 'https://gateway.36kr.com/api/mis/nav/newsflash/flow'

export const kr36Adapter: SourceAdapter = {
  id: 'kr36',
  label: '36氪快讯',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'tech',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const payload = await postJson(
      KR36_NEWSFLASH_URL,
      {
        partner_id: 'web',
        timestamp: Date.now(),
        param: { pageSize: 25, pageEvent: 0, siteId: 1, platformId: 2 },
      },
      ctx,
      {
        Referer: 'https://36kr.com/',
      },
    )
    const list = asArray(asRecord(asRecord(payload).data).itemList)
    const items: RawFeedItem[] = []

    list.forEach((raw, idx) => {
      const row = asRecord(raw)
      const mat = asRecord(row.templateMaterial)
      const itemId = asString(row.itemId) || asString(mat.itemId)
      const title = decodeHtmlText(asString(mat.widgetTitle))
      const url = itemId ? `https://36kr.com/newsflashes/${itemId}` : ''
      if (!title || !url) return

      const content = decodeHtmlText(asString(mat.widgetContent))
      items.push({
        externalId: itemId,
        title,
        excerpt: content.slice(0, 400) || title,
        url,
        publishedAt: toIsoTimestamp(mat.publishTime, ctx?.now),
        sourceRank: idx + 1,
        engagementScore: normalizeRankEngagement(idx + 1),
        rawPayload: raw,
      })
    })

    return items
  },
}
