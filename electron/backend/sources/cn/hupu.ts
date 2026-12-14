import { parseHTML } from 'linkedom'
import type { RawFeedItem, SourceAdapter } from '../types'
import { decodeHtmlText, getText, normalizeRankEngagement } from './helpers'

const HUPU_GAMBIA_URL = 'https://bbs.hupu.com/all-gambia'

export const hupuAdapter: SourceAdapter = {
  id: 'hupu',
  label: '虎扑步行街',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'sports',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const html = await getText(HUPU_GAMBIA_URL, ctx, {
      Referer: 'https://bbs.hupu.com/',
    })
    const { document } = parseHTML(html)
    const seen = new Set<string>()
    const items: RawFeedItem[] = []
    const nowIso = (ctx?.now ?? new Date()).toISOString()

    for (const anchor of document.querySelectorAll('a[href*=".html"]')) {
      const href = anchor.getAttribute('href')?.trim() ?? ''
      let resolvedUrl: string
      try {
        resolvedUrl = new URL(href, 'https://bbs.hupu.com').toString()
      } catch {
        continue
      }
      if (!/bbs\.hupu\.com\/\d+\.html$/i.test(resolvedUrl) || seen.has(resolvedUrl)) continue
      const title = decodeHtmlText(anchor.textContent ?? '')
      if (title.length < 4) continue

      seen.add(resolvedUrl)
      const idMatch = resolvedUrl.match(/\/(\d+)\.html$/)
      const rank = items.length + 1
      items.push({
        externalId: idMatch?.[1] ?? resolvedUrl,
        title,
        excerpt: `虎扑步行街 · ${title}`,
        url: resolvedUrl,
        publishedAt: nowIso,
        sourceRank: rank,
        engagementScore: normalizeRankEngagement(rank),
      })
      if (items.length >= 30) break
    }

    return items
  },
}
