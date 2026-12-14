import type { RawFeedItem, SourceAdapter } from '../types'
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  decodeHtmlText,
  getJson,
  normalizeRankEngagement,
} from './helpers'

const TOUTIAO_HOT_URL = 'https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc'

export const toutiaoAdapter: SourceAdapter = {
  id: 'toutiao',
  label: '今日头条热榜',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'hot',
  defaultEnabled: true,
  hasFullText: false,
  async fetchItems(ctx) {
    const payload = await getJson(TOUTIAO_HOT_URL, ctx, {
      Referer: 'https://www.toutiao.com/',
    })
    const list = asArray(asRecord(payload).data)
    const nowIso = (ctx?.now ?? new Date()).toISOString()
    const items: RawFeedItem[] = []

    list.forEach((raw, idx) => {
      const row = asRecord(raw)
      const title = decodeHtmlText(asString(row.Title))
      const url = asString(row.Url)
      if (!title || !url) return

      const hotValue = asNumber(row.HotValue, 0)
      const labelDesc = decodeHtmlText(asString(row.LabelDesc))
      const heatRaw = hotValue > 0 ? `热度 ${hotValue}` : undefined

      items.push({
        externalId: asString(row.ClusterId) || undefined,
        title,
        excerpt: [labelDesc, heatRaw].filter(Boolean).join(' · ') || '今日头条热榜',
        url,
        publishedAt: nowIso,
        sourceRank: idx + 1,
        heatRaw,
        engagementScore: normalizeRankEngagement(idx + 1, hotValue),
        rawPayload: raw,
      })
    })

    return items
  },
}
