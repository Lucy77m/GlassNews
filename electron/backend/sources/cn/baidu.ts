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
} from './helpers'

const BAIDU_BOARD_HTML_URL = 'https://top.baidu.com/board?tab=realtime'
const BAIDU_WISE_API_URL = 'https://top.baidu.com/api/board?platform=wise&tab=realtime'

function parseBaiduCards(cards: unknown[], fallbackNow?: Date): RawFeedItem[] {
  const first = asRecord(cards[0])
  const content = asArray(first.content)
  const nested =
    content.length > 0 && Array.isArray(asRecord(content[0]).content)
      ? asArray(asRecord(content[0]).content)
      : content
  const nowIso = (fallbackNow ?? new Date()).toISOString()
  const items: RawFeedItem[] = []

  nested.forEach((raw, idx) => {
    const row = asRecord(raw)
    if (row.isTop === true && items.length === 0 && !asString(row.hotScore)) {
      // Keep pinned item too if it has valid word/url
    }
    const word = decodeHtmlText(asString(row.word) || asString(row.query))
    if (!word) return
    const url =
      asString(row.url) ||
      asString(row.rawUrl) ||
      `https://www.baidu.com/s?wd=${encodeURIComponent(word)}`
    const desc = decodeHtmlText(asString(row.desc))
    const hotScore = asNumber(row.hotScore, 0)
    const heatRaw = hotScore > 0 ? `热搜指数 ${hotScore}` : undefined

    items.push({
      externalId: word,
      title: word,
      excerpt: desc || heatRaw || '百度实时热搜',
      url,
      publishedAt: nowIso,
      sourceRank: idx + 1,
      heatRaw,
      engagementScore: normalizeRankEngagement(idx + 1, hotScore),
      rawPayload: raw,
    })
  })

  return items
}

export const baiduAdapter: SourceAdapter = {
  id: 'baidu',
  label: '百度热搜',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'hot',
  defaultEnabled: true,
  hasFullText: false,
  async fetchItems(ctx) {
    try {
      const html = await getText(BAIDU_BOARD_HTML_URL, ctx)
      const match = html.match(/<!--s-data:([\s\S]*?)-->/)
      if (match?.[1]) {
        const parsed = JSON.parse(match[1]) as unknown
        const items = parseBaiduCards(asArray(asRecord(asRecord(parsed).data).cards), ctx?.now)
        if (items.length > 0) return items
      }
    } catch {
      // Fall back to wise JSON API
    }

    const payload = await getJson(BAIDU_WISE_API_URL, ctx, {
      Referer: 'https://top.baidu.com/board?tab=realtime',
    })
    return parseBaiduCards(asArray(asRecord(asRecord(payload).data).cards), ctx?.now)
  },
}
