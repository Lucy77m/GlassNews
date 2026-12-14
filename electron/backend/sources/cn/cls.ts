import { createHash } from 'node:crypto'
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

export function buildClsSign(params: Record<string, string | number>): string {
  const sorted = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&')
  const sha1Hex = createHash('sha1').update(sorted).digest('hex')
  return createHash('md5').update(sha1Hex).digest('hex')
}

export function buildClsRollUrl(limit = 20): string {
  const params: Record<string, string | number> = {
    app: 'CailianpressWeb',
    category: '',
    os: 'web',
    refresh_type: 1,
    rn: limit,
    sv: '8.4.6',
  }
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    search.set(key, String(value))
  }
  search.set('sign', buildClsSign(params))
  return `https://www.cls.cn/v1/roll/get_roll_list?${search.toString()}`
}

export const clsAdapter: SourceAdapter = {
  id: 'cls',
  label: '财联社电报',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'finance',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const payload = await getJson(buildClsRollUrl(25), ctx, {
      Referer: 'https://www.cls.cn/telegraph',
    })
    const root = asRecord(payload)
    const data = asRecord(root.data)
    const rows = asArray(data.roll_data)
    const items: RawFeedItem[] = []

    rows.forEach((raw, idx) => {
      const row = asRecord(raw)
      const id = asString(row.id)
      const brief = decodeHtmlText(asString(row.brief) || asString(row.content))
      const title = decodeHtmlText(asString(row.title)) || brief.slice(0, 72)
      const url = asString(row.shareurl) || (id ? `https://www.cls.cn/detail/${id}` : '')
      if (!title || !url) return
      const readingNum = asNumber(row.reading_num, 0)
      items.push({
        externalId: id || undefined,
        title,
        excerpt: brief.slice(0, 400) || title,
        url,
        publishedAt: toIsoTimestamp(row.ctime, ctx?.now),
        sourceRank: idx + 1,
        heatRaw: readingNum > 0 ? `${readingNum} 阅读` : undefined,
        engagementScore: normalizeRankEngagement(idx + 1, readingNum),
        rawPayload: raw,
      })
    })

    return items
  },
}
