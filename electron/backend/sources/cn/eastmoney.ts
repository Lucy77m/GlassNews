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

const EASTMONEY_FASTNEWS_URL =
  'https://np-listapi.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&sortEnd=&pageSize=25&req_trace=1'

export const eastmoneyAdapter: SourceAdapter = {
  id: 'eastmoney',
  label: '东方财富',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'finance',
  defaultEnabled: false,
  hasFullText: true,
  async fetchItems(ctx) {
    const payload = await getJson(EASTMONEY_FASTNEWS_URL, ctx, {
      Referer: 'https://kuaixun.eastmoney.com/',
    })
    const list = asArray(asRecord(asRecord(payload).data).fastNewsList)
    const items: RawFeedItem[] = []

    list.forEach((raw, idx) => {
      const row = asRecord(raw)
      const code = asString(row.code)
      const summary = decodeHtmlText(asString(row.summary))
      const title = decodeHtmlText(asString(row.title)) || summary.slice(0, 72)
      const url = asString(row.url) || (code ? `https://finance.eastmoney.com/a/${code}.html` : '')
      if (!title || !url) return

      items.push({
        externalId: code || undefined,
        title,
        excerpt: summary.slice(0, 400) || title,
        url,
        publishedAt: toIsoTimestamp(row.showTime, ctx?.now),
        sourceRank: idx + 1,
        engagementScore: normalizeRankEngagement(idx + 1),
        rawPayload: raw,
      })
    })

    return items
  },
}
