import type { SourceAdapter } from '../types'
import { getJson, toIsoTimestamp } from './helpers'

export const dongqiudiAdapter: SourceAdapter = {
  id: 'dongqiudi',
  label: '懂球帝',
  networkTier: 'cn-direct',
  defaultCategory: 'sports',
  defaultEnabled: true,
  hasFullText: true,
  region: 'cn',
  async fetchItems(ctx) {
    const data = await getJson<{articles: Array<{title: string; share: string; description?: string; published_at: string}>}>(
      'https://api.dongqiudi.com/app/tabs/android/1.json', ctx)
    const now = ctx?.now ?? new Date()
    return data.articles.filter(row => row.title && row.share?.startsWith('https://')).map((row, i) => {
      const date = toIsoTimestamp(row.published_at.replace(' ', 'T') + '+08:00', now)
      return {
        title: row.title, url: row.share, excerpt: row.description,
        publishedAt: Date.parse(date) > now.getTime() ? now.toISOString() : date,
        sourceRank: i + 1,
      }
    })
  },
}
