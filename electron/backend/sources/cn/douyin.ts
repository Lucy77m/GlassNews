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

const DOUYIN_IES_URL = 'https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/'
const DOUYIN_SNSSDK_URL = 'https://aweme.snssdk.com/aweme/v1/hot/search/list/'

function parseWordList(list: unknown[], fallbackNow?: Date): RawFeedItem[] {
  const nowIso = (fallbackNow ?? new Date()).toISOString()
  const items: RawFeedItem[] = []

  list.forEach((raw, idx) => {
    const row = asRecord(raw)
    const word = decodeHtmlText(asString(row.word))
    if (!word) return
    const sentenceId = asString(row.sentence_id)
    const hotValue = asNumber(row.hot_value, 0)
    const heatRaw = hotValue > 0 ? `热度 ${hotValue}` : undefined
    const url = sentenceId
      ? `https://www.douyin.com/hot/${encodeURIComponent(sentenceId)}`
      : `https://www.douyin.com/search/${encodeURIComponent(word)}`

    items.push({
      externalId: sentenceId || word,
      title: word,
      excerpt: heatRaw ? `抖音热点 · ${heatRaw}` : '抖音实时热点',
      url,
      publishedAt: nowIso,
      sourceRank: idx + 1,
      heatRaw,
      engagementScore: normalizeRankEngagement(idx + 1, hotValue),
      rawPayload: raw,
    })
  })

  return items
}

export const douyinAdapter: SourceAdapter = {
  id: 'douyin',
  label: '抖音热点',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'hot',
  defaultEnabled: true,
  hasFullText: false,
  async fetchItems(ctx) {
    try {
      const payload = await getJson(DOUYIN_IES_URL, ctx, {
        Referer: 'https://www.douyin.com/hot',
      })
      const items = parseWordList(asArray(asRecord(payload).word_list), ctx?.now)
      if (items.length > 0) return items
    } catch {
      // Fall back to snssdk hot search endpoint
    }

    const fallback = await getJson(DOUYIN_SNSSDK_URL, ctx)
    return parseWordList(asArray(asRecord(asRecord(fallback).data).word_list), ctx?.now)
  },
}
