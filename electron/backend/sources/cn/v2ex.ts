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

const V2EX_HOT_URL = 'https://www.v2ex.com/api/topics/hot.json'
const V2EX_LATEST_URL = 'https://www.v2ex.com/api/topics/latest.json'

function parseV2exTopics(payload: unknown, fallbackNow?: Date): RawFeedItem[] {
  const list = asArray(payload)
  const items: RawFeedItem[] = []

  list.slice(0, 30).forEach((raw, idx) => {
    const row = asRecord(raw)
    const id = asString(row.id)
    const title = decodeHtmlText(asString(row.title))
    const url = asString(row.url) || (id ? `https://www.v2ex.com/t/${id}` : '')
    if (!title || !url) return

    const node = asRecord(row.node)
    const member = asRecord(row.member)
    const replies = asNumber(row.replies, 0)
    const nodeTitle = decodeHtmlText(asString(node.title))
    const content = decodeHtmlText(asString(row.content))
    const heatRaw = replies > 0 ? `${replies} 回复` : undefined

    items.push({
      externalId: id || undefined,
      title,
      excerpt: [nodeTitle, heatRaw ?? '', content].filter(Boolean).join(' · ').slice(0, 400) || title,
      url,
      authorHandle: asString(member.username) || undefined,
      publishedAt: toIsoTimestamp(row.created, fallbackNow),
      sourceRank: idx + 1,
      heatRaw,
      engagementScore: normalizeRankEngagement(idx + 1, replies),
      rawPayload: raw,
    })
  })

  return items
}

export const v2exAdapter: SourceAdapter = {
  id: 'v2ex',
  label: 'V2EX',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'tech',
  defaultEnabled: false,
  hasFullText: true,
  async fetchItems(ctx) {
    try {
      const hot = await getJson(V2EX_HOT_URL, ctx)
      const items = parseV2exTopics(hot, ctx?.now)
      if (items.length > 0) return items
    } catch {
      // Fall back to latest topics when hot endpoint fails
    }

    const latest = await getJson(V2EX_LATEST_URL, ctx)
    return parseV2exTopics(latest, ctx?.now)
  },
}
