import {
  asArray,
  asNumber,
  asRecord,
  asString,
  decodeHtmlText,
  getJson,
  normalizeRankEngagement,
  toIsoTimestamp,
} from '../cn/helpers'
import type { AdapterContext, RawFeedItem, SourceAdapter } from '../types'

const HN_ALGOLIA_URL = 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30'
const HN_FIREBASE_TOP_URL = 'https://hacker-news.firebaseio.com/v0/topstories.json'

async function fetchFromAlgolia(ctx?: AdapterContext): Promise<RawFeedItem[]> {
  const root = asRecord(await getJson(HN_ALGOLIA_URL, ctx))
  const hits = asArray(root.hits)
  const items: RawFeedItem[] = []

  for (const [idx, raw] of hits.entries()) {
    const r = asRecord(raw)
    const id = asString(r.objectID)
    const title = decodeHtmlText(asString(r.title))
    if (!title) continue
    const url = asString(r.url) || (id ? `https://news.ycombinator.com/item?id=${id}` : '')
    if (!url) continue

    const points = asNumber(r.points, 0)
    const comments = asNumber(r.num_comments, 0)
    const author = asString(r.author)
    const excerptText = decodeHtmlText(asString(r.story_text))
    const heatParts = [
      points > 0 ? `${points} pts` : '',
      comments > 0 ? `${comments} 评论` : '',
    ].filter(Boolean)
    const rank = idx + 1

    items.push({
      externalId: id || url,
      title,
      excerpt: excerptText ? excerptText.slice(0, 320) : heatParts.join(' · ') || title,
      url,
      authorHandle: author || undefined,
      publishedAt: toIsoTimestamp(r.created_at, ctx?.now),
      sourceRank: rank,
      heatRaw: heatParts.join(' · ') || undefined,
      engagementScore: points > 0 ? points : normalizeRankEngagement(rank),
      rawPayload: raw,
    })
  }

  return items
}

async function fetchFromFirebase(ctx?: AdapterContext): Promise<RawFeedItem[]> {
  const rawIds = asArray(await getJson(HN_FIREBASE_TOP_URL, ctx)).slice(0, 20)
  const settled = await Promise.allSettled(
    rawIds.map(async (rawId, idx) => {
      const id = asString(rawId)
      if (!id) return null
      const item = asRecord(
        await getJson(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, ctx),
      )
      const title = decodeHtmlText(asString(item.title))
      if (!title) return null
      const url = asString(item.url) || `https://news.ycombinator.com/item?id=${id}`
      const score = asNumber(item.score, 0)
      const descendants = asNumber(item.descendants, 0)
      const author = asString(item.by)
      const rank = idx + 1
      const heatParts = [
        score > 0 ? `${score} pts` : '',
        descendants > 0 ? `${descendants} 评论` : '',
      ].filter(Boolean)

      const mapped: RawFeedItem = {
        externalId: id,
        title,
        excerpt: decodeHtmlText(asString(item.text)).slice(0, 320) || heatParts.join(' · ') || title,
        url,
        authorHandle: author || undefined,
        publishedAt: toIsoTimestamp(item.time, ctx?.now),
        sourceRank: rank,
        heatRaw: heatParts.join(' · ') || undefined,
        engagementScore: score > 0 ? score : normalizeRankEngagement(rank),
        rawPayload: item,
      }
      return mapped
    }),
  )

  return settled
    .filter((res): res is PromiseFulfilledResult<RawFeedItem | null> => res.status === 'fulfilled')
    .map((res) => res.value)
    .filter((item): item is RawFeedItem => item !== null)
}

export const hnAdapter: SourceAdapter = {
  id: 'hn',
  label: 'Hacker News',
  region: 'en',
  networkTier: 'global',
  defaultCategory: 'tech',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    try {
      const algolia = await fetchFromAlgolia(ctx)
      if (algolia.length > 0) return algolia
    } catch {
      // Fallback to official Firebase topstories API when Algolia times out
    }
    return fetchFromFirebase(ctx)
  },
}
