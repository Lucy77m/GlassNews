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

const GELONGHUI_LIVES_URL =
  'https://www.gelonghui.com/api/live-channels/all/lives/v4?limit=25'

export const gelonghuiAdapter: SourceAdapter = {
  id: 'gelonghui',
  label: '格隆汇',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'finance',
  defaultEnabled: false,
  hasFullText: true,
  async fetchItems(ctx) {
    const payload = await getJson(GELONGHUI_LIVES_URL, ctx, {
      Referer: 'https://www.gelonghui.com/live',
    })
    const list = asArray(asRecord(payload).result)
    const items: RawFeedItem[] = []

    list.forEach((raw, idx) => {
      const row = asRecord(raw)
      const id = asString(row.id)
      const content = decodeHtmlText(asString(row.content))
      const title = decodeHtmlText(asString(row.title)) || content.slice(0, 72)
      const route = asString(row.route)
      let url = ''
      if (route) {
        try {
          url = new URL(route, 'https://www.gelonghui.com').toString()
        } catch {
          url = ''
        }
      }
      if (!url && id) url = `https://www.gelonghui.com/live/${id}`
      if (!title || !url) return

      items.push({
        externalId: id || undefined,
        title,
        excerpt: content.slice(0, 400) || title,
        url,
        publishedAt: toIsoTimestamp(row.createTimestamp ?? row.updateTimestamp, ctx?.now),
        sourceRank: idx + 1,
        engagementScore: normalizeRankEngagement(idx + 1),
        rawPayload: raw,
      })
    })

    return items
  },
}
