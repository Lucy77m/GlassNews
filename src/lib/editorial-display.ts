import { decodeHtmlEntities } from './html-entities'
import type { SourceItem } from '@/contracts/glassnews'
import { displaySourceName } from './format'

export function decodeDisplayEntities(text: string): string {
  if (!text.includes('&')) return text
  const decoded = decodeHtmlEntities(text)
  return text.includes('&amp;') ? decodeHtmlEntities(decoded) : decoded
}

function normalize(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\p{S}\s]/gu, '')
}

export function resolveDistinctSummary(headline: string, summary?: string | null): string | null {
  const text = decodeDisplayEntities(summary ?? '').trim()
  if (!text) return null
  const title = normalize(decodeDisplayEntities(headline))
  const lead = normalize(text)
  const heat = lead.replace(/^(?:热门事件|抖音热点|b站热搜|实时热点)/u, '')
  if (!lead || /^(?:热搜指数|热度|热)*\d+(?:[万亿kwm]\d+)*[万亿kwm]?(?:热搜指数|热度|热)?$/u.test(heat)) return null
  const [shorter, longer] = title.length <= lead.length ? [title, lead] : [lead, title]
  if (longer.includes(shorter) && shorter.length / longer.length >= 0.9) return null
  return text
}

export function formatCitationLabel(sourceId: string, sources: SourceItem[]): string {
  const index = sources.findIndex((source) => source.id === sourceId)
  if (index < 0) return '[S#]'
  return '[S' + (index + 1) + ' · ' + displaySourceName(sources[index]) + ']'
}
