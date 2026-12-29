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

const QQNEWS_HOT_URL =
  'https://r.inews.qq.com/gw/event/pc_hot_ranking_list?ids_hash=&offset=0&page_size=30'

export const qqnewsAdapter: SourceAdapter = {
  id: 'qqnews',
  label: '腾讯新闻',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'society',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const payload = await getJson(QQNEWS_HOT_URL, ctx, {
      Referer: 'https://news.qq.com/',
    })
    const idlist = asArray(asRecord(payload).idlist)
    const newslist = asArray(asRecord(idlist[0]).newslist)
    const items: RawFeedItem[] = []

    for (const raw of newslist) {
      const row = asRecord(raw)
      const id = asString(row.id)
      const title = decodeHtmlText(asString(row.title))
      if (!title || id.startsWith('TIP')) continue
      if (title.includes('腾讯新闻用户最关注的热点')) continue

      const url = asString(row.url) || asString(row.surl) || (id ? `https://new.qq.com/rain/a/${id}` : '')
      if (!url) continue

      const hotEvent = asRecord(row.hotEvent)
      const hotScore = asNumber(hotEvent.hotScore, 0)
      const heatRaw = hotScore > 0 ? `热度 ${hotScore}` : undefined
      const abstract = decodeHtmlText(asString(row.abstract) || (ctx?.desktop ? asString(row.nlpContentAbstract) || asString(row.nlpAbstract) : ''))
      const rank = items.length + 1

      items.push({
        externalId: id || undefined,
        title,
        excerpt: [heatRaw ?? '', abstract].filter(Boolean).join(' · ').slice(0, 400) || title,
        url,
        authorHandle: decodeHtmlText(asString(row.chlname)) || undefined,
        publishedAt: toIsoTimestamp(row.timestamp ?? row.time, ctx?.now),
        sourceRank: rank,
        heatRaw,
        engagementScore: normalizeRankEngagement(rank, hotScore),
        rawPayload: raw,
      })
    }

    return items
  },
}
