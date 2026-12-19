import { parseHtmlDocument } from '../../../../src/core/dom-parser'
import { getText, normalizeRankEngagement } from '../cn/helpers'
import type { RawFeedItem, SourceAdapter } from '../types'

const GITHUB_TRENDING_URL = 'https://github.com/trending?since=daily'

export function parseGitHubTrendingHtml(html: string, now = new Date()): RawFeedItem[] {
  const document = parseHtmlDocument(html, GITHUB_TRENDING_URL)
  const rows = Array.from(document.querySelectorAll('article.Box-row'))
  const items: RawFeedItem[] = []

  for (const [idx, row] of rows.entries()) {
    const linkEl = row.querySelector('h2 a')
    const href = linkEl?.getAttribute('href')?.trim() ?? ''
    if (!href) continue
    const repoPath = href.replace(/^\/+/, '')
    if (!repoPath) continue

    const desc = (row.querySelector('p')?.textContent ?? '').replace(/\s+/g, ' ').trim()
    const lang = (row.querySelector('[itemprop="programmingLanguage"]')?.textContent ?? '').trim()
    const todayMatch = (row.textContent ?? '').match(/([\d,]+)\s+stars\s+today/i)
    const todayStarsNum = todayMatch?.[1] ? Number(todayMatch[1].replace(/,/g, '')) : 0
    const totalStarsEl = row.querySelector(`a[href="/${repoPath}/stargazers"]`)
    const totalStars = (totalStarsEl?.textContent ?? '').replace(/\s+/g, ' ').trim()

    const heatParts = [
      lang || null,
      todayMatch?.[1] ? `+${todayMatch[1]} stars today` : null,
      totalStars ? `${totalStars} stars` : null,
    ].filter(Boolean)

    const rank = idx + 1
    items.push({
      externalId: repoPath,
      title: repoPath,
      excerpt: [heatParts.join(' · '), desc].filter(Boolean).join(' — ').slice(0, 320) || repoPath,
      url: `https://github.com/${repoPath}`,
      authorHandle: lang || undefined,
      publishedAt: now.toISOString(),
      sourceRank: rank,
      heatRaw: todayMatch?.[1] ? `+${todayMatch[1]} stars` : totalStars ? `${totalStars} stars` : undefined,
      engagementScore: normalizeRankEngagement(rank, todayStarsNum > 0 ? todayStarsNum : undefined),
      rawPayload: { repoPath, lang, desc, todayStars: todayStarsNum, totalStars },
    })
  }

  return items
}

export const githubAdapter: SourceAdapter = {
  id: 'github',
  label: 'GitHub Trending',
  region: 'en',
  networkTier: 'global',
  defaultCategory: 'tech',
  defaultEnabled: true,
  hasFullText: true,
  async fetchItems(ctx) {
    const html = await getText(GITHUB_TRENDING_URL, ctx, {
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    })
    return parseGitHubTrendingHtml(html, ctx?.now)
  },
}
