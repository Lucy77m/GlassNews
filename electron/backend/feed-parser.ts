import { decodeHtmlEntities } from '../../src/lib/html-entities'
import { parseItunesDuration, validatePodcastAudio } from './podcast-audio'
import { isSafePublicCommentRssUrl } from './url-safety'

export type FeedEntry = {
  id?: string
  title: string
  excerpt: string
  contentHtml?: string
  url: string
  author?: string
  publishedAt?: string
  /** R21：经白名单校验的播客音频附件。 */
  audioUrl?: string
  audioMime?: string
  audioDurationSec?: number
  /** R22：经公网 SSRF 校验的 `<wfw:commentRss>` / `<comments>` 评论源地址。 */
  commentRssUrl?: string
}

function readTagAttr(attrs: string, name: string): string {
  const match = attrs.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))
  return decodeHtmlEntities((match?.[1] ?? match?.[2] ?? '').trim())
}

function extractEntryAudio(block: string): { audioUrl: string; audioMime: string; audioDurationSec: number } | null {
  const durationSec = parseItunesDuration(rawTagValue(block, 'duration'))
  const candidates: Array<{ url: string; mime: string }> = []
  for (const match of block.matchAll(/<enclosure\b([^>]*)>/gi)) {
    const attrs = match[1] ?? ''
    candidates.push({ url: readTagAttr(attrs, 'url'), mime: readTagAttr(attrs, 'type') })
  }
  for (const match of block.matchAll(/<link\b([^>]*)>/gi)) {
    const attrs = match[1] ?? ''
    if (readTagAttr(attrs, 'rel').toLowerCase() === 'enclosure') {
      candidates.push({ url: readTagAttr(attrs, 'href') || readTagAttr(attrs, 'url'), mime: readTagAttr(attrs, 'type') })
    }
  }
  for (const match of block.matchAll(/<media:content\b([^>]*)>/gi)) {
    const attrs = match[1] ?? ''
    const mime = readTagAttr(attrs, 'type')
    if (readTagAttr(attrs, 'medium').toLowerCase() === 'audio' || mime.toLowerCase().startsWith('audio/') || /\.(mp3|m4a|ogg|opus|wav|aac)(\?|$)/i.test(readTagAttr(attrs, 'url'))) {
      candidates.push({ url: readTagAttr(attrs, 'url'), mime })
    }
  }
  for (const candidate of candidates) {
    const validated = validatePodcastAudio({
      url: candidate.url,
      mime: candidate.mime,
      durationSec,
    })
    if (validated) return validated
  }
  return null
}

function extractCommentRss(block: string): string | undefined {
  const candidate = (rawTagValue(block, 'commentRss') || rawTagValue(block, 'comments')).trim()
  if (!candidate || !isSafePublicCommentRssUrl(candidate)) return undefined
  try {
    return new URL(candidate).toString()
  } catch {
    return undefined
  }
}

function cleanText(value: string): string {
  const noCdata = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
  const strippedOnce = decodeHtmlEntities(noCdata)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
  const strippedTwice = decodeHtmlEntities(strippedOnce)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
  return strippedTwice.replace(/\s+/g, ' ').trim()
}

function rawTagValue(block: string, tag: string): string {
  const match = block.match(new RegExp(`<(?:(?:[\\w-]+):)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:(?:[\\w-]+):)?${tag}>`, 'i'))
  return (match?.[1] ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1').trim()
}

function tagValue(block: string, tag: string): string {
  return cleanText(rawTagValue(block, tag))
}

function attrValue(block: string, tag: string, attr: string): string {
  const match = block.match(new RegExp(`<(?:(?:[\\w-]+):)?${tag}[^>]*\\b${attr}=["']([^"']+)["']`, 'i'))
  return cleanText(match?.[1] ?? '')
}

function atomLink(block: string): string {
  const links = [...block.matchAll(/<(?:(?:[\w-]+):)?link\b([^>]*)>/gi)].map((match) => ({ rel: attrValue(match[0], 'link', 'rel'), href: attrValue(match[0], 'link', 'href') }))
  return links.find((link) => link.href && (!link.rel || link.rel.toLowerCase() === 'alternate'))?.href ?? tagValue(block, 'link')
}

const FEED_TIMEZONE_OFFSETS: Record<string, string> = {
  UTC: '+00:00', GMT: '+00:00',
  KST: '+09:00', JST: '+09:00', HKT: '+08:00', SGT: '+08:00',
  AEST: '+10:00', AEDT: '+11:00', ACST: '+09:30', AWST: '+08:00', NZST: '+12:00', NZDT: '+13:00',
  CET: '+01:00', CEST: '+02:00', EET: '+02:00', EEST: '+03:00', BST: '+01:00',
  EST: '-05:00', EDT: '-04:00', CST: '-06:00', CDT: '-05:00',
  MST: '-07:00', MDT: '-06:00', PST: '-08:00', PDT: '-07:00',
  AKST: '-09:00', AKDT: '-08:00', HST: '-10:00', MSK: '+03:00',
  SAST: '+02:00', WAT: '+01:00', CAT: '+02:00', EAT: '+03:00',
}

function normalizeFeedDate(raw: string): string {
  const value = raw.trim()
  if (!value) return ''
  let candidate = value
    .replace(/^(\d{4})[./](\d{1,2})[./](\d{1,2})/, (_m, y: string, mo: string, d: string) =>
      `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`)
    .replace(/^(\d{4})年(\d{1,2})月(\d{1,2})日/, (_m, y: string, mo: string, d: string) =>
      `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`)
  if (candidate === value && Number.isFinite(Date.parse(value))) return value
  const tzMatch = candidate.match(/\s*\(?([A-Z]{2,5})\)?\s*$/)
  const tzOffset = tzMatch ? FEED_TIMEZONE_OFFSETS[tzMatch[1]] : undefined
  if (tzMatch && tzOffset) {
    candidate = `${candidate.slice(0, tzMatch.index).trimEnd()} ${tzOffset}`
  }
  candidate = candidate.replace(/(\d{2}:\d{2}(?::\d{2})?)\s*([+-]\d{2})$/, '$1$2:00')
  if (Number.isFinite(Date.parse(candidate))) return candidate
  return value
}

function pickPublishedAt(block: string): string {
  const tags = ['pubDate', 'published', 'updated', 'issued', 'date', 'modified', 'created']
  let firstRaw = ''
  for (const tag of tags) {
    const raw = tagValue(block, tag)
    if (!raw) continue
    if (!firstRaw) firstRaw = raw
    const normalized = normalizeFeedDate(raw)
    if (Number.isFinite(Date.parse(normalized))) return normalized
  }
  return firstRaw
}

function trendArticle(block: string, link: string, title: string, geo: string) {
  if (!/^https?:\/\/trends\.google\.com\//i.test(link)) return
  const news = [...block.matchAll(/<ht:news_item>[^]*?<\/ht:news_item>/gi)].map(([item]) => ({
    url: tagValue(item, 'news_item_url'),
    text: [tagValue(item, 'news_item_source'), tagValue(item, 'news_item_title')].filter(Boolean).join(' · '),
  }))
  const fallback = new URL('https://trends.google.com/trends/explore')
  fallback.searchParams.set('geo', geo)
  fallback.searchParams.set('q', title)
  return {
    url: news.find(item => isSafePublicCommentRssUrl(item.url))?.url || fallback.href,
    excerpt: news.map(item => item.text).filter(Boolean).join(' ｜ '),
  }
}

export function parseFeedXml(xml: string, { maxEntries = 60, geo }: { maxEntries?: number; geo?: string } = {}): FeedEntry[] {
  const entries: FeedEntry[] = []
  if (maxEntries <= 0) return entries
  for (const match of xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)) {
    const block = match[0]
    const title = tagValue(block, 'title')
    const rawContentCandidates = [
      rawTagValue(block, 'encoded'),
      rawTagValue(block, 'content'),
      rawTagValue(block, 'description'),
      rawTagValue(block, 'summary'),
    ].filter((s) => s.length > 200)
    const longestRaw = rawContentCandidates.sort((a, b) => b.length - a.length)[0]
    const normalizedRawHtml =
      longestRaw &&
      !/<(?:p|div|article|img|br)\b/i.test(longestRaw) &&
      /&lt;(?:p|div|img|br|h[1-6]|ul|ol|blockquote)\b/i.test(longestRaw)
        ? decodeHtmlEntities(longestRaw)
        : longestRaw
    const contentHtml = normalizedRawHtml ? normalizedRawHtml.slice(0, 60_000) : undefined
    const link = atomLink(block)
    const trend = geo ? trendArticle(block, link, title, geo) : undefined
    const excerpt = trend?.excerpt || tagValue(block, 'description') || tagValue(block, 'summary') || tagValue(block, 'encoded') || tagValue(block, 'content')
    const url = trend?.url || link
    const id = trend?.url || tagValue(block, 'guid') || tagValue(block, 'id') || url
    if (title && (url || id)) {
      const audio = extractEntryAudio(block)
      const commentRssUrl = extractCommentRss(block)
      if (trend && entries.some(entry => entry.url === url)) continue
      entries.push({
        id,
        title,
        excerpt: excerpt.slice(0, 1200),
        ...(contentHtml ? { contentHtml } : {}),
        url: url || id || '',
        author: tagValue(block, 'creator') || tagValue(block, 'author'),
        publishedAt: pickPublishedAt(block),
        ...(audio ? audio : {}),
        ...(commentRssUrl ? { commentRssUrl } : {}),
      })
      if (entries.length >= maxEntries) break
    }
  }
  return entries
}
