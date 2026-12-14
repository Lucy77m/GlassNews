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

const JIN10_FLASH_URL = 'https://www.jin10.com/flash_newest.js'

export const jin10Adapter: SourceAdapter = {
  id: 'jin10',
  label: '金十数据',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'finance',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const rawJs = await getText(JIN10_FLASH_URL, ctx, {
      Referer: 'https://www.jin10.com/',
    })
    const stripped = rawJs
      .trim()
      .replace(/^var\s+newest\s*=\s*/i, '')
      .replace(/;\s*$/, '')
    const list = asArray(JSON.parse(stripped))
    const items: RawFeedItem[] = []

    for (const raw of list.slice(0, 40)) {
      const row = asRecord(raw)
      const data = asRecord(row.data)
      const content = decodeHtmlText(asString(data.content) || asString(data.vip_title) || asString(row.title))
      if (!content) continue

      const match = content.match(/^【([^】]+)】(.*)$/)
      const title = match?.[1] ? match[1].trim() : content.slice(0, 72)
      const id = asString(row.id)
      const url = id ? `https://flash.jin10.com/detail/${id}` : 'https://www.jin10.com/'
      const rank = items.length + 1

      items.push({
        externalId: id || undefined,
        title,
        excerpt: content.slice(0, 400),
        url,
        publishedAt: toIsoTimestamp(row.time, ctx?.now),
        sourceRank: rank,
        engagementScore: normalizeRankEngagement(rank),
        rawPayload: raw,
      })
    }

    return items
  },
}
