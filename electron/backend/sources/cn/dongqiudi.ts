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
    const data = await getJson<{articles: Array<{id?: string | number; title: string; share: string; is_business_ad?: number; author_name?: string; b_description?: string; share_title?: string; description?: string; published_at: string}>}>(
      'https://api.dongqiudi.com/app/tabs/android/1.json', ctx)
    const now = ctx?.now ?? new Date()
    return (data.articles ?? []).filter(row => (!ctx?.desktop || !row.is_business_ad) && row.title && (row.share?.startsWith('https://') || ctx?.desktop && /^\d+$/.test(String(row.id)))).map((row, i) => {
      const date = toIsoTimestamp((row.published_at ?? '').replace(' ', 'T') + '+08:00', now)
      const externalId = row.id == null ? '' : String(row.id).trim()
      return {
        ...(externalId ? { externalId } : {}),
        title: row.title,
        url: row.share?.startsWith('https://') ? row.share : 'https://www.dongqiudi.com/article/' + externalId,
        ...(ctx?.desktop ? { authorHandle: row.author_name } : {}),
        excerpt: !ctx?.desktop ? row.description : row.description || row.b_description || (row.share_title !== row.title ? row.share_title : undefined),
        publishedAt: Date.parse(date) > now.getTime() ? now.toISOString() : date,
        sourceRank: i + 1,
      }
    })
  },
}
