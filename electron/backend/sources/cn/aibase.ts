import { parseHtmlDocument } from '../../../../src/core/dom-parser'
import type { RawFeedItem, SourceAdapter } from '../types'
import { decodeHtmlText, getText, normalizeRankEngagement, toIsoTimestamp } from './helpers'

const AIBASE_NEWS_URL = 'https://www.aibase.com/zh/news'

function cleanAibaseTitle(raw: string): string {
  return decodeHtmlText(raw)
    .replace(/^(?:刚刚|\d+\s*(?:分钟|小时|天)前|今天|昨天|前天)?\s*[·.]?\s*AIbase\s*/i, '')
    .trim()
}

export function readAibaseDate(text: string, now: Date): string {
  const time = text.trim()
  const relative = time.match(/^(\d+)\s*(分钟|小时|天)前/)
  if (relative) {
    const minutes = relative[2] === '天' ? 1440 : relative[2] === '小时' ? 60 : 1
    return new Date(now.getTime() - Number(relative[1]) * minutes * 60_000).toISOString()
  }
  const date = time.match(/^(\d{4}[-/]\d{1,2}[-/]\d{1,2})(?:[ T]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?)?/)
  if (date) return toIsoTimestamp(date[0], now)
  const day = time.match(/^(今天|昨天|前天)/)?.[1]
  const daysAgo = day === '前天' ? 2 : day === '昨天' ? 1 : 0
  return new Date(now.getTime() - daysAgo * 86_400_000).toISOString()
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
    const document = parseHtmlDocument(html, AIBASE_NEWS_URL)
    const seen = new Set<string>()
    const items: RawFeedItem[] = []
    const now = ctx?.now ?? new Date()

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
      const time = anchor.querySelector('time, [class*="time"], [class*="date"]')

      seen.add(resolvedUrl)
      const rank = items.length + 1
      items.push({
        externalId: idMatch?.[1] ?? resolvedUrl,
        title,
        excerpt: desc && desc !== title ? desc.slice(0, 400) : title,
        url: resolvedUrl,
        publishedAt: readAibaseDate(time?.getAttribute('datetime') || time?.textContent || anchor.textContent || '', now),
        sourceRank: rank,
        engagementScore: normalizeRankEngagement(rank),
      })
      if (items.length >= 25) break
    }

    return items
  },
}
