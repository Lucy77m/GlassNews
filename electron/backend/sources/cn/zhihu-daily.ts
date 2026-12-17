import { asArray, asNumber, asRecord, asString, decodeHtmlText, getJson, normalizeRankEngagement } from './helpers'
import type { RawFeedItem, SourceAdapter } from '../types'

export const ZHIHU_DAILY_URL = 'https://news-at.zhihu.com/api/4/news/latest'

export function parseZhihuDailyStories(payload: unknown): RawFeedItem[] {
  const root = asRecord(payload)
  const merged = [...asArray(root.top_stories), ...asArray(root.stories)]
  const items: RawFeedItem[] = []
  const seen = new Set<string>()
  for (const raw of merged) {
    const entry = asRecord(raw)
    const id = asString(entry.id)
    const title = decodeHtmlText(asString(entry.title))
    if (!id || !title) continue
    const url = `https://daily.zhihu.com/story/${id}`
    if (seen.has(url)) continue
    seen.add(url)
    const rank = items.length + 1
    const hint = decodeHtmlText(asString(entry.hint))
    items.push({
      externalId: id,
      title,
      excerpt: (hint || title).slice(0, 400),
      url,
      sourceRank: rank,
      engagementScore: normalizeRankEngagement(rank),
      rawPayload: { id, hint, gaPrefix: asString(entry.ga_prefix), type: asNumber(entry.type, 0), date: asString(root.date) },
    })
  }
  return items
}

export const zhihuDailyAdapter: SourceAdapter = {
  id: 'zhihu_daily',
  label: '知乎日报',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'culture',
  defaultEnabled: false,
  hasFullText: false,
  packId: 'cn-culture-community',
  async fetchItems(ctx) {
    const payload = await getJson(ZHIHU_DAILY_URL, ctx)
    return parseZhihuDailyStories(payload)
  },
}
