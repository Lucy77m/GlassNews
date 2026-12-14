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

const POPULAR_URL = 'https://api.bilibili.com/x/web-interface/popular?ps=25&pn=1'
const HOTWORD_URL = 'https://s.search.bilibili.com/main/hotword?limit=30'

function parsePopular(payload: unknown, fallbackNow?: Date): RawFeedItem[] {
  const list = asArray(asRecord(asRecord(payload).data).list)
  const items: RawFeedItem[] = []

  list.forEach((raw, idx) => {
    const row = asRecord(raw)
    const owner = asRecord(row.owner)
    const stat = asRecord(row.stat)
    const bvid = asString(row.bvid)
    const title = decodeHtmlText(asString(row.title))
    const url = asString(row.short_link_v2) || (bvid ? `https://www.bilibili.com/video/${bvid}` : '')
    if (!title || !url) return

    const view = asNumber(stat.view, 0)
    const author = decodeHtmlText(asString(owner.name))
    const desc = decodeHtmlText(asString(row.desc))
    const heatRaw = view > 0 ? `${Math.round(view / 10000)} 万播放` : undefined

    items.push({
      externalId: bvid || undefined,
      title,
      excerpt: [author ? `UP主: ${author}` : '', heatRaw ?? '', desc].filter(Boolean).join(' · ').slice(0, 400) || title,
      url,
      authorHandle: author || undefined,
      publishedAt: toIsoTimestamp(row.pubdate, fallbackNow),
      sourceRank: idx + 1,
      heatRaw,
      engagementScore: normalizeRankEngagement(idx + 1, view),
      rawPayload: raw,
    })
  })

  return items
}

function parseHotword(payload: unknown, fallbackNow?: Date): RawFeedItem[] {
  const list = asArray(asRecord(payload).list)
  const items: RawFeedItem[] = []

  list.forEach((raw, idx) => {
    const row = asRecord(raw)
    const keyword = decodeHtmlText(asString(row.keyword))
    const title = decodeHtmlText(asString(row.show_name)) || keyword
    if (!title) return
    const heatScore = asNumber(row.heat_score, 0)
    items.push({
      externalId: keyword || undefined,
      title,
      excerpt: heatScore > 0 ? `B站热搜 · 热度 ${heatScore}` : 'B站热搜榜',
      url: `https://search.bilibili.com/all?keyword=${encodeURIComponent(keyword || title)}`,
      publishedAt: (fallbackNow ?? new Date()).toISOString(),
      sourceRank: idx + 1,
      heatRaw: heatScore > 0 ? String(heatScore) : undefined,
      engagementScore: normalizeRankEngagement(idx + 1, heatScore),
      rawPayload: raw,
    })
  })

  return items
}

export const bilibiliAdapter: SourceAdapter = {
  id: 'bilibili',
  label: 'B站热门',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'culture',
  defaultEnabled: true,
  hasFullText: false,
  async fetchItems(ctx) {
    try {
      const popular = await getJson(POPULAR_URL, ctx, {
        Referer: 'https://www.bilibili.com/',
      })
      const items = parsePopular(popular, ctx?.now)
      if (items.length > 0) return items
    } catch {
      // Fall back to bilibili hotword API when popular feed fails
    }

    const hotword = await getJson(HOTWORD_URL, ctx, {
      Referer: 'https://www.bilibili.com/',
    })
    return parseHotword(hotword, ctx?.now)
  },
}
