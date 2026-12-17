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

export function parseFeedXml(xml: string, { maxEntries = 60 }: { maxEntries?: number } = {}): FeedEntry[] {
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
    const excerpt = tagValue(block, 'description') || tagValue(block, 'summary') || tagValue(block, 'encoded') || tagValue(block, 'content')
    const url = atomLink(block)
    const id = tagValue(block, 'guid') || tagValue(block, 'id') || url
    if (title && (url || id)) {
      const audio = extractEntryAudio(block)
      const commentRssUrl = extractCommentRss(block)
      entries.push({
        id,
        title,
        excerpt: excerpt.slice(0, 1200),
        ...(contentHtml ? { contentHtml } : {}),
        url: url || id || '',
        author: tagValue(block, 'creator') || tagValue(block, 'author'),
        publishedAt: tagValue(block, 'pubDate') || tagValue(block, 'published') || tagValue(block, 'updated') ||
          tagValue(block, 'date') || tagValue(block, 'created'),
        ...(audio ? audio : {}),
        ...(commentRssUrl ? { commentRssUrl } : {}),
      })
      if (entries.length >= maxEntries) break
    }
  }
  return entries
}
