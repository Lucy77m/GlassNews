import { parseHTML } from 'linkedom'
import type { RawFeedItem, SourceAdapter } from '../types'
import { decodeHtmlText, getText, normalizeRankEngagement } from './helpers'

const AIBASE_NEWS_URL = 'https://www.aibase.com/zh/news'

function cleanAibaseTitle(raw: string): string {
  return decodeHtmlText(raw)
    .replace(/^(?:刚刚|\d+\s*(?:分钟|小时|天)前|今天|昨天|前天)?\s*[·.]?\s*AIbase\s*/i, '')
    .trim()
}

export const aibaseAdapter: SourceAdapter = {
  id: 'aibase',
  label: 'AIbase 快讯',
  region: 'cn',
  networkTier: 'cn-direct',
  defaultCategory: 'ai',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const html = await getText(AIBASE_NEWS_URL, ctx, {
      Referer: 'https://www.aibase.com/zh',
    })
    const { document } = parseHTML(html)
    const seen = new Set<string>()
    const items: RawFeedItem[] = []
    const nowIso = (ctx?.now ?? new Date()).toISOString()

    for (const anchor of document.querySelectorAll('a[href*="/news/"]')) {
      const href = anchor.getAttribute('href')?.trim() ?? ''
      if (!/\/news\/\d+/.test(href)) continue
      let resolvedUrl: string
      try {
        resolvedUrl = new URL(href, 'https://www.aibase.com').toString()
      } catch {
        continue
      }
      if (seen.has(resolvedUrl)) continue

      const headingEl = anchor.querySelector('h1, h2, h3, h4, .title, [class*="title"]')
      const rawTitle = headingEl?.textContent || anchor.textContent || ''
      const title = cleanAibaseTitle(rawTitle)
      if (title.length < 6) continue

      const descEl = anchor.querySelector('p, .desc, [class*="desc"], [class*="summary"]')
      const desc = descEl ? decodeHtmlText(descEl.textContent ?? '') : ''
      const idMatch = resolvedUrl.match(/\/news\/(\d+)/)

      seen.add(resolvedUrl)
      const rank = items.length + 1
      items.push({
        externalId: idMatch?.[1] ?? resolvedUrl,
        title,
        excerpt: desc && desc !== title ? desc.slice(0, 400) : title,
        url: resolvedUrl,
        publishedAt: nowIso,
        sourceRank: rank,
        engagementScore: normalizeRankEngagement(rank),
      })
      if (items.length >= 25) break
    }

    return items
  },
}
