import { parseHtmlDocument } from '../../../../src/core/dom-parser'
import type { RawFeedItem, SourceAdapter } from '../types'
import { decodeHtmlText, normalizeRankEngagement, toIsoTimestamp } from '../cn/helpers'
import { fetchText } from '../../../../src/core/http-fetch'

const ANTHROPIC_NEWS_URL = 'https://www.anthropic.com/news'

const NAV_ANCHOR_SLUGS = new Set([
  'announcements',
  'policy',
  'product',
  'research',
  'company',
  'safety',
  'engineering',
])

export function parseAnthropicNewsHtml(html: string, fallbackNow?: Date): RawFeedItem[] {
  const document = parseHtmlDocument(html, ANTHROPIC_NEWS_URL)
  const seen = new Set<string>()
  const items: RawFeedItem[] = []
  const nowIso = (fallbackNow ?? new Date()).toISOString()

  for (const anchor of document.querySelectorAll('a[href^="/news/"]')) {
    const href = anchor.getAttribute('href')?.trim() ?? ''
    const match = href.match(/^\/news\/([^/?#]+)\/?$/)
    if (!match) continue
    const slug = match[1].toLowerCase()
    if (NAV_ANCHOR_SLUGS.has(slug)) continue

    const url = `https://www.anthropic.com/news/${match[1]}`
    if (seen.has(url)) continue

    const headingEl = anchor.querySelector('h1, h2, h3, h4, [class*="title"]')
    const title = decodeHtmlText(headingEl?.textContent || anchor.textContent || '')
    if (title.length < 12) continue

    const summaryEl = anchor.querySelector('p')
    const summary = summaryEl ? decodeHtmlText(summaryEl.textContent ?? '') : ''
    const time = anchor.querySelector('time') ?? anchor.parentElement?.querySelector('time')
    const date = time?.getAttribute('datetime') || time?.textContent?.trim()

    seen.add(url)
    const rank = items.length + 1
    items.push({
      externalId: match[1],
      title,
      excerpt: summary && summary !== title ? summary.slice(0, 400) : title,
      url,
      authorHandle: 'Anthropic',
      publishedAt: date ? toIsoTimestamp(date, fallbackNow) : nowIso,
      sourceRank: rank,
      engagementScore: normalizeRankEngagement(rank),
    })
    if (items.length >= 25) break
  }

  return items
}

export const anthropicAdapter: SourceAdapter = {
  id: 'anthropic',
  label: 'Anthropic News',
  region: 'en',
  networkTier: 'global',
  defaultCategory: 'ai',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const html = await fetchText(ANTHROPIC_NEWS_URL, {
      fetchImpl: ctx?.fetchImpl,
      timeoutMs: ctx?.timeoutMs,
      retries: ctx?.retries,
      headers: {
        Referer: 'https://www.anthropic.com/',
      },
    })
    return parseAnthropicNewsHtml(html, ctx?.now)
  },
}
