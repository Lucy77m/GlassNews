import type { RawFeedItem, SourceAdapter } from '../types'
import {
  asArray,
  asRecord,
  asString,
  decodeHtmlText,
  getText,
  normalizeRankEngagement,
  toIsoTimestamp,
} from './helpers'

const IFENG_HOME_URL = 'https://www.ifeng.com/'

export const ifengAdapter: SourceAdapter = {
  id: 'ifeng',
  label: '凤凰网',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'society',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const html = await getText(IFENG_HOME_URL, ctx)
    const match = html.match(/var\s+allData\s*=\s*(\{[\s\S]*?\});\s*\r?\n/)
    if (!match?.[1]) return []
    const root = asRecord(JSON.parse(match[1]))
    const list = asArray(root.hotNews1)
    const items: RawFeedItem[] = []

    list.forEach((raw, idx) => {
      const row = asRecord(raw)
      const title = decodeHtmlText(asString(row.title))
      const url = asString(row.url)
      if (!title || !url) return

      items.push({
        externalId: asString(row.id) || url,
        title,
        excerpt: title,
        url,
        publishedAt: toIsoTimestamp(row.newsTime, ctx?.now),
        sourceRank: idx + 1,
        engagementScore: normalizeRankEngagement(idx + 1),
        rawPayload: raw,
      })
    })

    return items
  },
}
