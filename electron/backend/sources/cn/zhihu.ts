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

const ZHIHU_HOT_LIST_URL = 'https://api.zhihu.com/topstory/hot-list?limit=30'

export const zhihuAdapter: SourceAdapter = {
  id: 'zhihu',
  label: '知乎热榜',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'hot',
  defaultEnabled: true,
  hasFullText: false,
  async fetchItems(ctx) {
    const payload = await getJson(ZHIHU_HOT_LIST_URL, ctx)
    const list = asArray(asRecord(payload).data)
    const items: RawFeedItem[] = []

    list.forEach((raw, idx) => {
      const row = asRecord(raw)
      const target = asRecord(row.target)
      const titleArea = asRecord(target.title_area)
      const excerptArea = asRecord(target.excerpt_area)
      const metricsArea = asRecord(target.metrics_area)
      const link = asRecord(target.link)
      const id = asString(target.id)

      const title = decodeHtmlText(asString(target.title) || asString(titleArea.text))
      const rawUrl = asString(link.url) || asString(target.url)
      const url = rawUrl
        ? rawUrl.replace('api.zhihu.com/questions', 'www.zhihu.com/question')
        : id
          ? `https://www.zhihu.com/question/${id}`
          : ''
      if (!title || !url) return

      const heatRaw = decodeHtmlText(asString(metricsArea.text) || asString(row.detail_text))
      const excerpt = decodeHtmlText(asString(excerptArea.text) || asString(target.excerpt))

      items.push({
        externalId: id || undefined,
        title,
        excerpt: [heatRaw, excerpt].filter(Boolean).join(' · ').slice(0, 400) || title,
        url,
        publishedAt: toIsoTimestamp(target.created, ctx?.now),
        sourceRank: idx + 1,
        heatRaw: heatRaw || undefined,
        engagementScore: normalizeRankEngagement(idx + 1),
        rawPayload: raw,
      })
    })

    return items
  },
}
