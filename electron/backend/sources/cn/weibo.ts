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

const WEIBO_HOT_SEARCH_URL = 'https://weibo.com/ajax/side/hotSearch'

export const weiboAdapter: SourceAdapter = {
  id: 'weibo',
  label: '微博热搜',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'hot',
  defaultEnabled: true,
  hasFullText: false,
  async fetchItems(ctx) {
    // Compliance boundary: only fetch public hot-search terms, rank, heat and category;
    // never crawl login-walled user timelines or comment threads.
    const payload = await getJson(WEIBO_HOT_SEARCH_URL, ctx, {
      Referer: 'https://weibo.com/',
    })
    const list = asArray(asRecord(asRecord(payload).data).realtime)
    const nowIso = (ctx?.now ?? new Date()).toISOString()
    const items: RawFeedItem[] = []

    list.forEach((raw, idx) => {
      const row = asRecord(raw)
      if (row.is_ad === 1 || row.is_ad === true) return
      const word = decodeHtmlText(asString(row.word) || asString(row.note))
      if (!word) return

      const num = asNumber(row.num, 0)
      const category = decodeHtmlText(asString(row.category))
      const labelName = decodeHtmlText(asString(row.label_name))
      const heatRaw = num > 0 ? `热度 ${num}` : undefined

      items.push({
        externalId: asString(row.mid) || word,
        title: word,
        excerpt: [category, labelName, heatRaw].filter(Boolean).join(' · ') || '微博实时热搜词',
        url: `https://s.weibo.com/weibo?q=${encodeURIComponent(`#${word}#`)}`,
        publishedAt: nowIso,
        sourceRank: idx + 1,
        heatRaw,
        engagementScore: normalizeRankEngagement(idx + 1, num),
        rawPayload: raw,
      })
    })

    return items
  },
}
