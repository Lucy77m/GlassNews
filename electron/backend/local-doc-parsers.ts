import PostalMime from 'postal-mime'
import { extractText, getDocumentProxy, getMeta } from 'unpdf'
import type { ArticleBlock } from '../../src/contracts/backend'
import { pdfCMapOptions } from './pdf-cmaps'

export const MAX_LOCAL_PDF_BYTES = 20 * 1024 * 1024
export const MAX_LOCAL_EML_BYTES = 5 * 1024 * 1024
export const MIN_PDF_NET_CHARS = 40
export const SCANNED_PDF_ERROR =
  '该 PDF 可能是扫描图片版，暂不含可提取文字层，未上传云端 OCR'

const MAX_PARSED_BLOCKS = 4000
const MAX_BLOCK_TEXT = 12000

const UNSUBSCRIBE_LINE_PATTERNS: readonly RegExp[] = [
  /\bclick\s+(?:here|below|(?:the|this)\s+link)\b[^.!?]{0,40}\bunsubscribe\b/i,
  /\bto\s+unsubscribe\s*[,:]/i,
  /\bunsubscribe\s+(?:here|from\s+(?:this|these|our|all))\b/i,
  /\bmanage\s+(?:your\s+)?(?:email\s+)?preferences\b/i,
  /\bupdate\s+(?:your\s+)?(?:subscription|preferences)\b/i,
  /\bno\s+longer\s+wish\s+to\s+receive\b/i,
  /\bview\s+(?:this\s+email\s+)?in\s+(?:your\s+)?browser\b/i,
  /\byou(?:'re|\s+are)\s+receiving\s+this\s+email\s+because\b/i,
  /(?:点此|点[击按](?:此处|这里|下方|以下|链接))[^。！？\n]{0,12}(?:退订|取消订阅)/,
  /(?:退订|取消订阅)(?:本|此|该)(?:邮件|简报|通知|列表)/,
  /管理订阅偏好/,
  /如果您不想再收到|如不希望继续接收/,
]

/** 单独出现的「退订 / Unsubscribe」链接文字；去掉它与连接词后若仍有实义内容，就是正文而非页脚。 */
const UNSUBSCRIBE_LINK_WORDS =
  /unsubscribe|preferences|privacy|policy|email|newsletter|here|退订|取消订阅|隐私政策|偏好设置|邮件|简报|[\s\p{P}\p{S}]/giu
const UNSUBSCRIBE_WORD = /\bunsubscribe\b|退订|取消订阅/i

export interface ParsedLocalDoc {
  blocks: ArticleBlock[]
  titleHint?: string
  author?: string
  publishedAt?: string
  pageCount?: number
  sourceMeta?: Record<string, string | number | boolean>
}

export type ParseDocOutcome =
  | { ok: true; parsed: ParsedLocalDoc }
  | { ok: false; error: string }

export function decodeLocalDocBytes(
  content: string,
  encoding: 'utf8' | 'base64' = 'utf8',
  limit?: { bytes: number; error: string },
): { ok: true; buffer: Buffer } | { ok: false; error: string } {
  if (typeof content !== 'string') return { ok: false, error: '文档内容无效' }
  if (encoding === 'base64') {
    const cleaned = content.replace(/\s+/g, '')
    if (!cleaned) return { ok: false, error: '文档内容为空' }
    const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0
    const remainder = cleaned.length % 4
    if (remainder === 1 || (padding && remainder !== 0) || !/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) {
      return { ok: false, error: '文档 Base64 编码无效' }
    }
    // Check the exact decoded length before allocating the buffer or copying it to a worker.
    if (limit && Math.floor(cleaned.length * 3 / 4) - padding > limit.bytes) {
      return { ok: false, error: limit.error }
    }
    const buffer = Buffer.from(cleaned, 'base64')
    if (buffer.byteLength === 0) return { ok: false, error: '文档内容为空' }
    return { ok: true, buffer }
  }
  if (limit && Buffer.byteLength(content, 'utf8') > limit.bytes) return { ok: false, error: limit.error }
  const buffer = Buffer.from(content, 'utf8')
  if (buffer.byteLength === 0) return { ok: false, error: '文档内容为空' }
  return { ok: true, buffer }
}

function normalizeIsoDate(raw: unknown): string | undefined {
  if (raw instanceof Date && Number.isFinite(raw.getTime())) {
    return raw.toISOString()
  }
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const parsed = Date.parse(trimmed)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined
}

function cleanMetaString(raw: unknown, maxLen = 200): string | undefined {
  if (typeof raw !== 'string') return undefined
  const clean = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return clean ? clean.slice(0, maxLen) : undefined
}

function splitPageIntoParagraphs(rawPageText: string): string[] {
  const normalized = rawPageText.replace(/\r\n?/g, '\n').trim()
  if (!normalized) return []
  const chunks = normalized.split(/\n{2,}/)
  const out: string[] = []
  for (const chunk of chunks) {
    const lines = chunk
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .filter(Boolean)
    if (lines.length === 0) continue
    let current = ''
    for (const line of lines) {
      if (!current) {
        current = line
      } else if (current.length + line.length + 1 <= 600 && !/[。！？.!?：:]$/.test(current)) {
        const joiner = /[\u4e00-\u9fff]$/.test(current) && /^[\u4e00-\u9fff]/.test(line) ? '' : ' '
        current = `${current}${joiner}${line}`
      } else {
        out.push(current.slice(0, MAX_BLOCK_TEXT))
        current = line
      }
    }
    if (current) out.push(current.slice(0, MAX_BLOCK_TEXT))
  }
  return out
}

export async function parsePdfDocument(buffer: Buffer, options: { cMapDir?: string } = {}): Promise<ParseDocOutcome> {
  if (buffer.byteLength === 0) return { ok: false, error: 'PDF 文档内容为空' }
  if (buffer.byteLength > MAX_LOCAL_PDF_BYTES) {
    return { ok: false, error: 'PDF 文档超过 20 MB 上限' }
  }
  const headerProbe = buffer.subarray(0, Math.min(buffer.byteLength, 32)).toString('latin1')
  if (!headerProbe.trimStart().startsWith('%PDF-')) {
    return { ok: false, error: '文件头不是合法的 PDF（缺少 %PDF- 标识）' }
  }

  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null
  try {
    // 未嵌入 ToUnicode 的中日韩 PDF 依赖预定义 CMap，缺少时会被误判为扫描件。
    pdf = await getDocumentProxy(new Uint8Array(buffer), options.cMapDir ? pdfCMapOptions(options.cMapDir) : {})
    const [metaRes, textRes] = await Promise.all([
      getMeta(pdf, { parseDates: true }).catch(() => null),
      extractText(pdf, { mergePages: false }),
    ])
    const pages = Array.isArray(textRes.text) ? textRes.text : [String(textRes.text ?? '')]
    const totalPages = Math.max(Number(textRes.totalPages) || 0, pages.length)
    const netChars = pages.join('').replace(/\s+/g, '').length
    if (netChars < MIN_PDF_NET_CHARS) {
      return { ok: false, error: SCANNED_PDF_ERROR }
    }

    const blocks: ArticleBlock[] = []
    for (let idx = 0; idx < pages.length && blocks.length < MAX_PARSED_BLOCKS; idx += 1) {
      const paragraphs = splitPageIntoParagraphs(pages[idx] ?? '')
      if (paragraphs.length === 0) continue
      if (totalPages > 1 && blocks.length < MAX_PARSED_BLOCKS) {
        blocks.push({ type: 'heading', level: 2, text: `第 ${idx + 1} 页` })
      }
      for (const paragraph of paragraphs) {
        if (blocks.length >= MAX_PARSED_BLOCKS) break
        blocks.push({ type: 'paragraph', text: paragraph })
      }
    }
    if (blocks.length === 0) {
      return { ok: false, error: SCANNED_PDF_ERROR }
    }

    const info = metaRes?.info
    const titleHint = cleanMetaString(info?.Title, 200)
    const author = cleanMetaString(info?.Author, 160)
    // PDF 的日期是文件生成时间，不是内容发布时间。
    const fileDate = normalizeIsoDate(info?.CreationDate) ?? normalizeIsoDate(info?.ModDate)
    const producer = cleanMetaString(info?.Producer, 120)
    const subject = cleanMetaString(info?.Subject, 160)
    const sourceMeta: Record<string, string | number | boolean> = {
      pages: totalPages,
      ...(fileDate ? { fileDate } : {}),
      ...(producer ? { producer } : {}),
      ...(subject ? { subject } : {}),
    }

    return {
      ok: true,
      parsed: { blocks, titleHint, author, pageCount: totalPages, sourceMeta },
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    if (/password/i.test(detail)) {
      return { ok: false, error: '该 PDF 受密码保护，暂不支持解密导入' }
    }
    return { ok: false, error: 'PDF 解析失败，请确认文件完整未损坏' }
  } finally {
    try {
      await (pdf as { destroy?: () => Promise<void> } | null)?.destroy?.()
    } catch {
      // ignore pdf proxy cleanup failure
    }
  }
}

function isTrackingPixelTag(tag: string): boolean {
  const lower = tag.toLowerCase()
  const tinyDim =
    /\b(?:width|height)\s*=\s*["']?\s*[01](?:px)?\s*["']?/i.test(lower) ||
    /(?:width|height)\s*:\s*[01]px\b/i.test(lower) ||
    /display\s*:\s*none/i.test(lower)
  const trackerUrl = /(?:open\.gif|\/open\?|\/track\/|pixel\.gif|beacon|list-manage\.com\/track|mailchimp|substack\.com\/open)/i.test(lower)
  return tinyDim || trackerUrl
}

function isUnsubscribeNoise(text: string): boolean {
  const clean = text.trim()
  if (!clean || clean.length > 360) return false
  if (UNSUBSCRIBE_LINE_PATTERNS.some((pattern) => pattern.test(clean))) return true
  return UNSUBSCRIBE_WORD.test(clean) && clean.replace(UNSUBSCRIBE_LINK_WORDS, '') === ''
}

function cleanNewsletterHtml(rawHtml: string): string {
  let html = String(rawHtml ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|iframe|object|embed|svg|canvas|template|form|select|button|textarea|input)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<img\b[^>]*>/gi, (tag) => (isTrackingPixelTag(tag) ? ' ' : ' '))
  // 剔除典型邮件退订/页脚容器（仅当内容短且命中退订特征，避免误删正文）。
  html = html.replace(/<(footer|div|p|td|section)\b[^>]*>([\s\S]*?)<\/\1>/gi, (full, _tag: string, inner: string) => {
    const plain = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    if (plain.length > 0 && plain.length <= 360 && isUnsubscribeNoise(plain)) {
      return ' '
    }
    return full
  })
  return html
}

function filterNewsletterBlocks(blocks: ArticleBlock[]): ArticleBlock[] {
  const filtered: ArticleBlock[] = []
  for (const block of blocks) {
    if (block.type === 'paragraph' || block.type === 'blockquote') {
      if (isUnsubscribeNoise(block.text)) continue
    } else if (block.type === 'list') {
      const items = block.items.filter((item) => !isUnsubscribeNoise(item))
      if (items.length === 0) continue
      filtered.push({ ...block, items })
      continue
    }
    filtered.push(block)
  }
  return filtered
}

function formatFromAddress(from: { name?: string; address?: string } | undefined): {
  label?: string
  address?: string
} {
  if (!from) return {}
  const name = cleanMetaString(from.name, 100)
  const address = cleanMetaString(from.address, 120)
  if (name && address) return { label: `${name} <${address}>`, address }
  if (address) return { label: address, address }
  if (name) return { label: name }
  return {}
}

export async function parseEmlDocument(
  buffer: Buffer,
  htmlToBlocks: (html: string) => { blocks: ArticleBlock[]; titleHint?: string },
  plainTextToBlocks: (text: string) => ArticleBlock[],
): Promise<ParseDocOutcome> {
  if (buffer.byteLength === 0) return { ok: false, error: '邮件内容为空' }
  if (buffer.byteLength > MAX_LOCAL_EML_BYTES) {
    return { ok: false, error: '邮件文档超过 5 MB 上限' }
  }
  try {
    const email = await PostalMime.parse(new Uint8Array(buffer))
    const subject = cleanMetaString(email.subject, 200)
    const fromRaw = email.from && 'address' in email.from ? email.from : email.from?.group?.[0]
    const fromInfo = formatFromAddress(fromRaw)
    const publishedAt = normalizeIsoDate(email.date)

    let blocks: ArticleBlock[] = []
    let htmlTitle: string | undefined
    if (typeof email.html === 'string' && email.html.trim()) {
      const cleanedHtml = cleanNewsletterHtml(email.html)
      const parsedHtml = htmlToBlocks(cleanedHtml)
      blocks = filterNewsletterBlocks(parsedHtml.blocks)
      htmlTitle = parsedHtml.titleHint
    }
    if (blocks.length === 0 && typeof email.text === 'string' && email.text.trim()) {
      blocks = filterNewsletterBlocks(plainTextToBlocks(email.text))
    }
    if (blocks.length === 0) {
      return { ok: false, error: '未能从邮件中提取可用正文' }
    }

    const sourceMeta: Record<string, string | number | boolean> = {
      ...(fromInfo.address ? { from: fromInfo.address } : {}),
      ...(email.messageId ? { messageId: cleanMetaString(email.messageId, 120) ?? '' } : {}),
      ...(Array.isArray(email.attachments) && email.attachments.length > 0
        ? { attachmentCount: email.attachments.length }
        : {}),
    }

    return {
      ok: true,
      parsed: {
        blocks,
        titleHint: subject || htmlTitle,
        author: fromInfo.label,
        publishedAt,
        sourceMeta,
      },
    }
  } catch {
    return { ok: false, error: '邮件（.eml）解析失败，请确认 MIME 格式完整' }
  }
}
