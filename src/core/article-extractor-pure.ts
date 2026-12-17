import { Readability } from '@mozilla/readability'
import type { ArticleBlock } from '../contracts/backend'
import { sha256Hex } from './crypto-hash'
import { parseHtmlDocument, type HtmlElementLike } from './dom-parser'
import { safePublicHttpUrl } from './url-safety'

/**
 * Pure TypeScript article extraction core (zero Electron / Node / linkedom imports).
 * Uses runtime-agnostic parseHtmlDocument (native DOMParser in WebView, linkedom in Node).
 */

export const ARTICLE_CACHE_TTL_MS = 24 * 60 * 60 * 1000

export const FULLTEXT_PLATFORMS = new Set<string>([
  'cls',
  'thepaper',
  'ithome',
  'sspai',
  'juejin',
  'qbitai',
  'aibase',
  'wallstreetcn',
  'qqnews',
  'netease',
  'kr36',
  'jin10',
  'gelonghui',
  'eastmoney',
  'ifeng',
  'chinanews',
  'v2ex',
  'geekpark',
  'hupu',
  'smzdm',
  'rss',
  'hn',
  'anthropic',
])

export const LOGIN_WALL_HOSTS = new Set<string>([
  'weibo.com',
  'www.weibo.com',
  's.weibo.com',
  'm.weibo.cn',
  'x.com',
  'www.x.com',
  'twitter.com',
  'www.twitter.com',
  'douyin.com',
  'www.douyin.com',
  'reddit.com',
  'www.reddit.com',
  'old.reddit.com',
])

export function hashUrl(url: string): string {
  return sha256Hex(url).slice(0, 24)
}

export function normalizeArticleUrl(rawUrl: string): string {
  const parsed = safePublicHttpUrl(rawUrl.trim())
  parsed.hash = ''
  parsed.hostname = parsed.hostname.toLowerCase()
  return parsed.toString()
}

export function isLoginWallHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  if (LOGIN_WALL_HOSTS.has(host)) return true
  return host.endsWith('.weibo.com') || host.endsWith('.weibo.cn') || host.endsWith('.x.com')
}

export function isRedirectedToLoginOrVerify(finalUrl: string): boolean {
  const lower = finalUrl.toLowerCase()
  return (
    lower.includes('passport.') ||
    lower.includes('/login') ||
    lower.includes('/signin') ||
    lower.includes('captcha') ||
    lower.includes('/verify')
  )
}

export function cleanInlineText(value: string): string {
  return value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()
}

export function isWafChallengeHtml(html: string): boolean {
  const lower = html.slice(0, 6000).toLowerCase()
  const titleMatch = lower.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  const title = titleMatch?.[1]?.trim() ?? ''
  if (
    title.includes('访问验证') ||
    title.includes('安全验证') ||
    title.includes('just a moment') ||
    title.includes('access denied') ||
    title.includes('请登录')
  ) {
    return true
  }
  if (
    (lower.includes('aliyun') && lower.includes('waf')) ||
    lower.includes('renderwaf') ||
    lower.includes('__waf')
  ) {
    return true
  }
  const textOnly = cleanInlineText(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
  return (
    textOnly.length < 300 &&
    (lower.includes('waf') ||
      lower.includes('captcha') ||
      lower.includes('访问验证') ||
      lower.includes('安全验证') ||
      lower.includes('请先登录'))
  )
}

function isTrackingPixel(el: { getAttribute: (name: string) => string | null }, src: string): boolean {
  const w = Number(el.getAttribute('width') ?? '')
  const h = Number(el.getAttribute('height') ?? '')
  if ((Number.isFinite(w) && w > 0 && w <= 2) || (Number.isFinite(h) && h > 0 && h <= 2)) {
    return true
  }
  return /(?:1x1|pixel|spacer|beacon|track\.gif)/i.test(src)
}

function resolveSafeArticleImage(
  el: { getAttribute: (name: string) => string | null },
  baseUrl: string,
): ArticleBlock | null {
  const rawSrc =
    el.getAttribute('src') ||
    el.getAttribute('data-src') ||
    el.getAttribute('data-original') ||
    ''
  const trimmed = rawSrc.trim()
  if (!trimmed || /^data:|^javascript:/i.test(trimmed)) return null

  let resolved: string
  try {
    resolved = new URL(trimmed, baseUrl).toString()
    safePublicHttpUrl(resolved)
  } catch {
    return null
  }

  if (isTrackingPixel(el, resolved)) return null
  const alt = cleanInlineText(el.getAttribute('alt') ?? '')
  return {
    type: 'image',
    proxyUrl: '',
    originalUrl: resolved,
    ...(alt ? { alt } : {}),
  }
}

export interface LinkedomElementLike {
  nodeType: number
  tagName?: string
  textContent: string | null
  childNodes?: Iterable<LinkedomElementLike>
  getAttribute(name: string): string | null
  querySelectorAll(selector: string): Iterable<LinkedomElementLike>
}

const ARTICLE_BLOCK_TAGS = new Set([
  'p', 'div', 'section', 'article', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'blockquote', 'pre', 'figure', 'img',
])

export function collectBlocksFromNode(
  node: LinkedomElementLike | HtmlElementLike,
  baseUrl: string,
  blocks: ArticleBlock[],
): void {
  if (node.nodeType !== 1 || !node.tagName) return
  const tag = node.tagName.toLowerCase()

  if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'iframe' || tag === 'svg') {
    return
  }

  if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
    const text = cleanInlineText(node.textContent ?? '')
    if (text) {
      const level: 2 | 3 = tag === 'h1' || tag === 'h2' ? 2 : 3
      blocks.push({ type: 'heading', level, text })
    }
    return
  }

  if (tag === 'blockquote') {
    const text = cleanInlineText(node.textContent ?? '')
    if (text) blocks.push({ type: 'blockquote', text })
    return
  }

  if (tag === 'pre') {
    const text = (node.textContent ?? '').replace(/\u00a0/g, ' ').trim()
    if (text) blocks.push({ type: 'code', text })
    return
  }

  if (tag === 'ul' || tag === 'ol') {
    const items: string[] = []
    for (const child of node.childNodes ?? []) {
      if (child.nodeType === 1 && child.tagName?.toLowerCase() === 'li') {
        const itemText = cleanInlineText(child.textContent ?? '')
        if (itemText) items.push(itemText)
      }
    }
    if (items.length > 0) {
      blocks.push({ type: 'list', ordered: tag === 'ol', items })
    }
    return
  }

  if (tag === 'img') {
    const imgBlock = resolveSafeArticleImage(node, baseUrl)
    if (imgBlock) blocks.push(imgBlock)
    return
  }

  if (tag === 'p') {
    for (const img of node.querySelectorAll('img')) {
      const imgBlock = resolveSafeArticleImage(img, baseUrl)
      if (imgBlock) blocks.push(imgBlock)
    }
    const text = cleanInlineText(node.textContent ?? '')
    if (text) blocks.push({ type: 'paragraph', text })
    return
  }

  const children = Array.from(node.childNodes ?? [])
  const hasBlockChildren = children.some(
    (c) => c.nodeType === 1 && ARTICLE_BLOCK_TAGS.has((c.tagName ?? '').toLowerCase()),
  )

  if (hasBlockChildren) {
    for (const child of children) {
      if (child.nodeType === 1) {
        collectBlocksFromNode(child, baseUrl, blocks)
      } else if (child.nodeType === 3) {
        const text = cleanInlineText(child.textContent ?? '')
        if (text.length >= 20) {
          blocks.push({ type: 'paragraph', text })
        }
      }
    }
    return
  }

  const text = cleanInlineText(node.textContent ?? '')
  if (text) {
    blocks.push({ type: 'paragraph', text })
  }
}

export interface ExtractedArticlePayload {
  title: string
  byline?: string
  siteName?: string
  publishedAt?: string
  blocks: ArticleBlock[]
  plainText: string
  excerpt?: string
}

export function blocksToPlainText(blocks: ArticleBlock[]): string {
  return blocks
    .map((block) => {
      if (block.type === 'list') return block.items.join('\n')
      if (block.type === 'image') return block.alt ?? ''
      return block.text
    })
    .filter(Boolean)
    .join('\n\n')
    .trim()
}

export function extractArticleBlocksFromHtml(
  rawHtml: string,
  baseUrl: string,
  fallbackTitle = '',
): ExtractedArticlePayload | null {
  const html = /<html[\s>]/i.test(rawHtml)
    ? rawHtml
    : `<!doctype html><html><head><title>${fallbackTitle}</title></head><body>${rawHtml}</body></html>`

  const document = parseHtmlDocument(html, baseUrl)
  if (!document?.documentElement) return null

  const reader = new Readability(
    document as unknown as ConstructorParameters<typeof Readability>[0],
    { charThreshold: 120 },
  )
  const parsed = reader.parse()
  if (!parsed || !parsed.content) return null

  const contentDoc = parseHtmlDocument(`<!doctype html><html><body>${parsed.content}</body></html>`, baseUrl)
  const body = contentDoc.body
  const blocks: ArticleBlock[] = []
  if (body) {
    for (const child of body.childNodes ?? []) {
      collectBlocksFromNode(child, baseUrl, blocks)
    }
  }

  if (blocks.length === 0) {
    const fallbackText = cleanInlineText(parsed.textContent ?? '')
    if (fallbackText) {
      blocks.push({ type: 'paragraph', text: fallbackText })
    }
  }

  const plainText = blocksToPlainText(blocks)
  if (blocks.length === 0 || !plainText) return null

  return {
    title: cleanInlineText(parsed.title || fallbackTitle || '未命名文章'),
    byline: parsed.byline ? cleanInlineText(parsed.byline) : undefined,
    siteName: parsed.siteName ? cleanInlineText(parsed.siteName) : undefined,
    publishedAt: parsed.publishedTime ? cleanInlineText(parsed.publishedTime) : undefined,
    blocks,
    plainText,
    excerpt: parsed.excerpt ? cleanInlineText(parsed.excerpt) : plainText.slice(0, 240),
  }
}

export function htmlFragmentToBlocks(rawContent: string, baseUrl: string): ArticleBlock[] {
  const trimmed = rawContent.trim()
  if (!trimmed) return []
  const hasHtmlTags = /<(?:p|div|br|h[1-6]|ul|ol|li|blockquote|pre|img|figure|section|article)\b/i.test(
    trimmed,
  )
  if (!hasHtmlTags) {
    return trimmed
      .split(/\r?\n+/)
      .map((line) => cleanInlineText(line))
      .filter(Boolean)
      .map((text) => ({ type: 'paragraph', text }) as ArticleBlock)
  }

  const normalizedHtml =
    !/<p\b/i.test(trimmed) && /<br\s*\/?>/i.test(trimmed)
      ? `<p>${trimmed.replace(/<br\s*\/?>/gi, '</p><p>')}</p>`
      : trimmed
  const document = parseHtmlDocument(`<!doctype html><html><body>${normalizedHtml}</body></html>`, baseUrl)
  const body = document.body
  const blocks: ArticleBlock[] = []
  if (body) {
    for (const child of body.childNodes ?? []) {
      collectBlocksFromNode(child, baseUrl, blocks)
    }
  }
  return blocks
}

function collectJsonStringByKeys(
  node: unknown,
  keys: Set<string>,
  minLength: number,
  out: string[],
  depth = 0,
): void {
  if (depth > 8 || out.length >= 6 || !node) return
  if (typeof node === 'string') return
  if (Array.isArray(node)) {
    for (const item of node) {
      collectJsonStringByKeys(item, keys, minLength, out, depth + 1)
    }
    return
  }
  if (typeof node === 'object') {
    const rec = node as Record<string, unknown>
    for (const [k, v] of Object.entries(rec)) {
      if (keys.has(k) && typeof v === 'string' && v.trim().length >= minLength) {
        out.push(v.trim())
      } else if (v && typeof v === 'object') {
        collectJsonStringByKeys(v, keys, minLength, out, depth + 1)
      }
    }
  }
}

function extractJsonLdMeta(node: unknown): { headline?: string; author?: string; datePublished?: string } {
  if (!node) return {}
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = extractJsonLdMeta(item)
      if (hit.headline || hit.author) return hit
    }
    return {}
  }
  if (typeof node === 'object') {
    const rec = node as Record<string, unknown>
    const headline = typeof rec.headline === 'string' ? cleanInlineText(rec.headline) : undefined
    const datePublished =
      typeof rec.datePublished === 'string' ? cleanInlineText(rec.datePublished) : undefined
    let author: string | undefined
    if (typeof rec.author === 'string') {
      author = cleanInlineText(rec.author)
    } else if (rec.author && typeof rec.author === 'object' && !Array.isArray(rec.author)) {
      const name = (rec.author as Record<string, unknown>).name
      if (typeof name === 'string') author = cleanInlineText(name)
    }
    if (headline || author || datePublished) {
      return { headline, author, datePublished }
    }
    if (rec['@graph']) {
      return extractJsonLdMeta(rec['@graph'])
    }
  }
  return {}
}

export function extractStructuredFallbackFromHtml(
  rawHtml: string,
  baseUrl: string,
  fallbackTitle = '',
): { payload: ExtractedArticlePayload | null; ogDescription?: string } {
  const document = parseHtmlDocument(rawHtml, baseUrl)
  const ogDesc =
    document.querySelector('meta[property="og:description"]')?.getAttribute('content') ??
    document.querySelector('meta[name="description"]')?.getAttribute('content') ??
    ''
  const cleanOgDesc = cleanInlineText(ogDesc) || undefined

  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    const text = script.textContent?.trim()
    if (!text) continue
    try {
      const parsed = JSON.parse(text) as unknown
      const candidates: string[] = []
      collectJsonStringByKeys(parsed, new Set(['articleBody', 'text']), 120, candidates)
      for (const candidate of candidates) {
        const blocks = htmlFragmentToBlocks(candidate, baseUrl)
        const plainText = blocksToPlainText(blocks)
        if (plainText.length >= 120) {
          const meta = extractJsonLdMeta(parsed)
          return {
            ogDescription: cleanOgDesc,
            payload: {
              title: meta.headline || cleanInlineText(fallbackTitle) || '未命名文章',
              byline: meta.author,
              publishedAt: meta.datePublished,
              blocks,
              plainText,
              excerpt: cleanOgDesc ?? plainText.slice(0, 240),
            },
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD block
    }
  }

  const nextDataEl = document.querySelector('script#__NEXT_DATA__')
  const nextRaw = nextDataEl?.textContent?.trim()
  if (nextRaw) {
    try {
      const parsed = JSON.parse(nextRaw) as unknown
      const candidates: string[] = []
      collectJsonStringByKeys(
        parsed,
        new Set(['articleBody', 'contentHtml', 'content', 'body']),
        160,
        candidates,
      )
      for (const candidate of candidates) {
        const blocks = htmlFragmentToBlocks(candidate, baseUrl)
        const plainText = blocksToPlainText(blocks)
        if (plainText.length >= 120) {
          return {
            ogDescription: cleanOgDesc,
            payload: {
              title: cleanInlineText(fallbackTitle) || '未命名文章',
              blocks,
              plainText,
              excerpt: cleanOgDesc ?? plainText.slice(0, 240),
            },
          }
        }
      }
    } catch {
      // Ignore malformed __NEXT_DATA__
    }
  }

  return { payload: null, ogDescription: cleanOgDesc }
}
