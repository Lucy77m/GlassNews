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

const JUEJIN_HOT_URL =
  'https://api.juejin.cn/content_api/v1/content/article_rank?category_id=1&type=hot'

export const juejinAdapter: SourceAdapter = {
  id: 'juejin',
  label: '掘金',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'tech',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const payload = await getJson(JUEJIN_HOT_URL, ctx, {
      Referer: 'https://juejin.cn/',
    })
    const list = asArray(asRecord(payload).data)
    const items: RawFeedItem[] = []

    list.slice(0, 30).forEach((raw, idx) => {
      const row = asRecord(raw)
      const content = asRecord(row.content)
      const counter = asRecord(row.content_counter)
      const author = asRecord(row.author)
      const id = asString(content.content_id)
      const title = decodeHtmlText(asString(content.title))
      const url = id ? `https://juejin.cn/post/${id}` : ''
      if (!title || !url) return

      const brief = decodeHtmlText(asString(content.brief))
      const hotRank = asNumber(counter.hot_rank, 0)
      const heatRaw = hotRank > 0 ? `热度 ${hotRank}` : undefined

      items.push({
        externalId: id,
        title,
        excerpt: brief.slice(0, 400) || heatRaw || title,
        url,
        authorHandle: decodeHtmlText(asString(author.name)) || undefined,
        publishedAt: toIsoTimestamp(content.ctime, ctx?.now),
        sourceRank: idx + 1,
        heatRaw,
        engagementScore: normalizeRankEngagement(idx + 1, hotRank),
        rawPayload: raw,
      })
    })

    return items
  },
}
