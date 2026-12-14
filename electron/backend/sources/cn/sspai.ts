import { parseFeedXml } from '../../feed-parser'
import type { RawFeedItem, SourceAdapter } from '../types'
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  decodeHtmlText,
  getJson,
  getText,
  normalizeRankEngagement,
  toIsoTimestamp,
} from './helpers'

const SSPAI_HOT_API_URL =
  'https://sspai.com/api/v1/article/tag/page/get?limit=20&offset=0&tag=%E7%83%AD%E9%97%A8%E6%96%87%E7%AB%A0&released=false'
const SSPAI_RSS_URL = 'https://sspai.com/feed'

function parseHotApi(payload: unknown, fallbackNow?: Date): RawFeedItem[] {
  const list = asArray(asRecord(payload).data)
  const items: RawFeedItem[] = []

  list.forEach((raw, idx) => {
    const row = asRecord(raw)
    const id = asString(row.id)
    const title = decodeHtmlText(asString(row.title))
    const url = id ? `https://sspai.com/post/${id}` : ''
    if (!title || !url) return

    const author = decodeHtmlText(asString(asRecord(row.author).nickname))
    const summary = decodeHtmlText(asString(row.summary))
    const likes = asNumber(row.like_count, 0)

    items.push({
      externalId: id,
      title,
      excerpt: summary.slice(0, 400) || title,
      url,
      authorHandle: author || undefined,
      publishedAt: toIsoTimestamp(row.released_time, fallbackNow),
      sourceRank: idx + 1,
      heatRaw: likes > 0 ? `${likes} 充电` : undefined,
      engagementScore: normalizeRankEngagement(idx + 1, likes),
      rawPayload: raw,
    })
  })

  return items
}

export const sspaiAdapter: SourceAdapter = {
  id: 'sspai',
  label: '少数派',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'tech',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    try {
      const payload = await getJson(SSPAI_HOT_API_URL, ctx, {
        Referer: 'https://sspai.com/',
      })
      const items = parseHotApi(payload, ctx?.now)
      if (items.length > 0) return items
    } catch {
      // Fall back to sspai RSS feed
    }

    const xml = await getText(SSPAI_RSS_URL, ctx)
    return parseFeedXml(xml).slice(0, 20).map((entry, idx) => ({
      externalId: entry.id || entry.url,
      title: entry.title,
      excerpt: entry.excerpt || entry.title,
      url: entry.url,
      authorHandle: entry.author || undefined,
      publishedAt: toIsoTimestamp(entry.publishedAt, ctx?.now),
      sourceRank: idx + 1,
      engagementScore: normalizeRankEngagement(idx + 1),
      rawPayload: entry,
    }))
  },
}
