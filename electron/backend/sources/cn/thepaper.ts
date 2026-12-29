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

const THEPAPER_HOT_URL = 'https://cache.thepaper.cn/contentapi/wwwIndex/rightSidebar'

export const thepaperAdapter: SourceAdapter = {
  id: 'thepaper',
  label: '澎湃新闻',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'society',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const payload = await getJson(THEPAPER_HOT_URL, ctx?.desktop ? { ...ctx, retries: ctx.retries ?? 0 } : ctx, {
      Referer: 'https://www.thepaper.cn/',
    })
    const list = asArray(asRecord(asRecord(payload).data).hotNews)
    const items: RawFeedItem[] = []

    list.forEach((raw, idx) => {
      const row = asRecord(raw)
      const contId = asString(row.contId)
      const title = decodeHtmlText(asString(row.name))
      const url = contId ? `https://www.thepaper.cn/newsDetail_forward_${contId}` : ''
      if (!title || !url) return

      const praiseTimes = asNumber(row.praiseTimes, 0)
      const nodeInfo = asRecord(row.nodeInfo)
      const section = decodeHtmlText(asString(nodeInfo.name))
      const heatRaw = praiseTimes > 0 ? `${praiseTimes} 赞` : undefined

      items.push({
        externalId: contId,
        title,
        excerpt: [section, heatRaw].filter(Boolean).join(' · ') || '澎湃新闻热榜',
        url,
        publishedAt: toIsoTimestamp(row.pubTimeLong ?? (ctx?.desktop ? row.trackPublishTime ?? row.publishTime : null) ?? row.pubTime, ctx?.now),
        sourceRank: idx + 1,
        heatRaw,
        engagementScore: normalizeRankEngagement(idx + 1, praiseTimes),
        rawPayload: raw,
      })
    })

    return items
  },
}
