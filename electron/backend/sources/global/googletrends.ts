import { canonicalizeArticleUrl } from '../../source-canonical'
import type { SourceAdapter } from '../types'
import { getText } from '../cn/helpers'
import { parseFeedXml } from '../../feed-parser'

export const googletrendsAdapter: SourceAdapter = {
  id: 'googletrends',
  label: 'Google Trends US',
  networkTier: 'global',
  defaultCategory: 'hot',
  defaultEnabled: true,
  hasFullText: false,
  region: 'en',
  async fetchItems(ctx) {
    const xml = await getText('https://trends.google.com/trending/rss?geo=US', ctx)
    const seen = new Set<string>()
    return Array.from(xml.matchAll(/<item\b[^]*?<\/item>/gi)).flatMap(([block], i) => {
      const entry = parseFeedXml(block, ctx?.desktop ? { geo: 'US' } : {})[0]
      if (!entry) return []
      const url = ctx?.desktop ? canonicalizeArticleUrl(entry.url) : entry.url
      if (ctx?.desktop && seen.has(url)) return []
      seen.add(url)
      const heatRaw = block.match(/<ht:approx_traffic>([^<]+)/i)?.[1]
      return [{
        ...entry, url, sourceRank: i + 1, heatRaw,
        engagementScore: Number(heatRaw?.replace(/\D/g, '') || 0),
      }]
    })
  },
}
