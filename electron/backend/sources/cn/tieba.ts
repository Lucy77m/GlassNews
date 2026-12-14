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

const TIEBA_TOPIC_URL = 'https://tieba.baidu.com/hottopic/browse/topicList'

export const tiebaAdapter: SourceAdapter = {
  id: 'tieba',
  label: '百度贴吧',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'culture',
  defaultEnabled: true,
  hasFullText: false,
  async fetchItems(ctx) {
    const payload = await getJson(TIEBA_TOPIC_URL, ctx, {
      Referer: 'https://tieba.baidu.com/',
    })
    const list = asArray(asRecord(asRecord(asRecord(payload).data).bang_topic).topic_list)
    const items: RawFeedItem[] = []

    list.forEach((raw, idx) => {
      const row = asRecord(raw)
      const title = decodeHtmlText(asString(row.topic_name))
      const url = asString(row.topic_url)
      if (!title || !url) return

      const discussNum = asNumber(row.discuss_num, 0)
      const heatRaw = discussNum > 0 ? `${discussNum} 讨论` : undefined
      const desc = decodeHtmlText(asString(row.topic_desc))

      items.push({
        externalId: asString(row.topic_id) || title,
        title,
        excerpt: [heatRaw ?? '', desc].filter(Boolean).join(' · ').slice(0, 400) || title,
        url,
        publishedAt: toIsoTimestamp(row.create_time, ctx?.now),
        sourceRank: idx + 1,
        heatRaw,
        engagementScore: normalizeRankEngagement(idx + 1, discussNum),
        rawPayload: raw,
      })
    })

    return items
  },
}
