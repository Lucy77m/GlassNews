import { parseFeedXml } from '../../feed-parser'
import { NetHttpError } from '../../../../src/core/http-fetch'
import { getText, normalizeRankEngagement, toIsoTimestamp } from '../cn/helpers'
import type { RawFeedItem, SourceAdapter } from '../types'

const REDDIT_RSS_URL = 'https://www.reddit.com/r/technology+worldnews+MachineLearning/hot.rss?limit=25'
const REDDIT_POLITE_UA = 'desktop:GlassNews:v0.1.0 (local read-only news aggregator)'

export const redditAdapter: SourceAdapter = {
  id: 'reddit',
  label: 'Reddit',
  region: 'en',
  networkTier: 'global',
  defaultCategory: 'tech',
  // Verified via R3.0 probe: anonymous access returns HTTP 403/429 in restricted networks.
  // Keep disabled by default; users on eligible networks/proxies may enable it explicitly.
  defaultEnabled: false,
  hasFullText: false,
  async fetchItems(ctx) {
    try {
      const xml = await getText(REDDIT_RSS_URL, ctx, {
        'User-Agent': REDDIT_POLITE_UA,
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9',
      })
      const entries = parseFeedXml(xml)
      return entries.slice(0, 30).map((entry, idx): RawFeedItem => {
        const rank = idx + 1
        return {
          externalId: entry.id || entry.url,
          title: entry.title,
          excerpt: (entry.excerpt || entry.title).slice(0, 320),
          url: entry.url,
          authorHandle: entry.author || undefined,
          publishedAt: toIsoTimestamp(entry.publishedAt, ctx?.now),
          sourceRank: rank,
          heatRaw: `#${rank}`,
          engagementScore: normalizeRankEngagement(rank),
          rawPayload: entry,
        }
      })
    } catch (error) {
      if (error instanceof NetHttpError && (error.status === 401 || error.status === 403 || error.status === 429)) {
        throw new Error(`Reddit 公开接口限流或需验证 (HTTP ${error.status})，可通过代理或 RSS 订阅接入`)
      }
      throw error
    }
  },
}
