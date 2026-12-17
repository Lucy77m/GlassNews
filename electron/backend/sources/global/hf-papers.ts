import { fetchJson } from '../../../../src/core/http-fetch'
import { asArray, asNumber, asRecord, asString, normalizeRankEngagement, toIsoTimestamp } from '../cn/helpers'
import type { RawFeedItem, SourceAdapter } from '../types'

export const HF_DAILY_PAPERS_URL = 'https://huggingface.co/api/daily_papers?limit=25'

export function parseHuggingFaceDailyPapers(payload: unknown, fallbackNow?: Date): RawFeedItem[] {
  const items: RawFeedItem[] = []
  const seen = new Set<string>()
  for (const raw of asArray(payload)) {
    const entry = asRecord(raw)
    const paper = asRecord(entry.paper)
    const paperId = asString(paper.id) || asString(entry.id)
    const title = asString(entry.title) || asString(paper.title)
    if (!paperId || !title) continue
    const url = `https://huggingface.co/papers/${paperId}`
    if (seen.has(url)) continue
    seen.add(url)
    const rank = items.length + 1
    const summary = asString(entry.summary) || asString(paper.summary)
    const upvotes = asNumber(paper.upvotes ?? entry.upvotes, 0)
    const authors = asArray(paper.authors).map((author) => asString(asRecord(author).name)).filter(Boolean)
    const organization = asRecord(paper.organization)
    const orgName = asString(organization.name)
    const meta = [
      `▲ ${Math.round(upvotes)} upvotes`,
      authors.length > 0 ? `作者：${authors.slice(0, 3).join(', ')}${authors.length > 3 ? ' 等' : ''}` : '',
      orgName ? `机构：${orgName}` : '',
    ].filter(Boolean).join(' · ')
    items.push({
      externalId: paperId,
      title,
      excerpt: `${summary || title}${meta ? ` — ${meta}` : ''}`.slice(0, 600),
      url,
      authorHandle: authors[0] || 'Hugging Face Daily Papers',
      publishedAt: toIsoTimestamp(entry.publishedAt ?? paper.publishedAt, fallbackNow),
      sourceRank: rank,
      heatRaw: `HF ▲ ${upvotes}`,
      engagementScore: Math.max(normalizeRankEngagement(rank), Math.min(100, Math.round(upvotes * 2))),
    })
    if (items.length >= 25) break
  }
  return items
}

export const hfPapersAdapter: SourceAdapter = {
  id: 'hf_papers',
  label: 'Hugging Face Daily Papers',
  region: 'en',
  networkTier: 'global',
  defaultCategory: 'ai',
  defaultEnabled: false,
  hasFullText: false,
  packId: 'ai-research',
  async fetchItems(ctx) {
    const payload = await fetchJson<unknown>(HF_DAILY_PAPERS_URL, {
      fetchImpl: ctx?.fetchImpl,
      timeoutMs: ctx?.timeoutMs,
      retries: ctx?.retries,
      headers: { Accept: 'application/json' },
    })
    return parseHuggingFaceDailyPapers(payload, ctx?.now)
  },
}
