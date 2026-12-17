import { Readability } from '@mozilla/readability'
import { parseHTML } from 'linkedom'
import type { ArticleBlock } from '../../src/contracts/backend'
import { safeImageUrl } from './image-proxy'

/**
 * 正文 HTML 清洗与块级提取：Readability 主路径、linkedom 块收集、图片安全代理与 HTML 片段转换。
 */

export function cleanInlineText(value: string): string {
  return value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()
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
    safeImageUrl(resolved)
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
  node: LinkedomElementLike,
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

export function extractArticleBlocksFromHtml(
  rawHtml: string,
  baseUrl: string,
  fallbackTitle = '',
): ExtractedArticlePayload | null {
  const html = /<html[\s>]/i.test(rawHtml)
    ? rawHtml
    : `<!doctype html><html><head><title>${fallbackTitle}</title></head><body>${rawHtml}</body></html>`

  const { document } = parseHTML(html)
  if (!document?.documentElement) return null

  const reader = new Readability(
    document as unknown as ConstructorParameters<typeof Readability>[0],
    { charThreshold: 120 },
  )
  const parsed = reader.parse()
  if (!parsed || !parsed.content) return null

  const contentDom = parseHTML(`<!doctype html><html><body>${parsed.content}</body></html>`)
  const body = contentDom.document.body as unknown as LinkedomElementLike | null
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

  const plainText = blocks
    .map((block) => {
      if (block.type === 'list') return block.items.join('\n')
      if (block.type === 'image') return block.alt ?? ''
      return block.text
    })
    .filter(Boolean)
    .join('\n\n')
    .trim()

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
  const { document } = parseHTML(`<!doctype html><html><body>${normalizedHtml}</body></html>`)
  const body = document.body as unknown as LinkedomElementLike | null
  const blocks: ArticleBlock[] = []
  if (body) {
    for (const child of body.childNodes ?? []) {
      collectBlocksFromNode(child, baseUrl, blocks)
    }
  }
  return blocks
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
