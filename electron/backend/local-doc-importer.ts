import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { ArticleBlock } from '../../src/contracts/backend'
import type {
  LocalDocFormat,
  LocalDocImportInput,
  LocalDocImportResult,
  LocalImportedDoc,
  LocalImportedDocMeta,
} from '../../src/contracts/r23'
import type { LocalDocsPageQuery, LocalDocsPageResult } from '../../src/contracts/r37'
import type { DbRow } from './database'
import { validatePublicArticleUrl } from './public-url'
import { deleteSearchDoc, upsertSearchDoc } from './search-index'
import {
  decodeLocalDocBytes,
  MAX_LOCAL_EML_BYTES,
  MAX_LOCAL_PDF_BYTES,
  parseEmlDocument,
  parsePdfDocument,
  type ParseDocOutcome,
  type ParsedLocalDoc,
} from './local-doc-parsers'

export const MAX_LOCAL_DOC_BYTES = 5 * 1024 * 1024
export { MAX_LOCAL_PDF_BYTES }
export const LOCAL_DOC_URL_PREFIX = 'local-doc://'
export const LOCAL_DOC_FORMATS: readonly LocalDocFormat[] = ['md', 'html', 'txt', 'pdf', 'eml']
const LOCAL_DOC_QUERY_MAX_LENGTH = 200
const LOCAL_DOC_QUERY_MAX_TERMS = 8
const LOCAL_DOC_PAGE_DEFAULT_LIMIT = 50
const LOCAL_DOC_PAGE_MAX_LIMIT = 100
const CLIP_ORIGIN_PATTERN = /^[a-z][a-z0-9-]{0,31}$/

const MAX_BLOCKS = 4000
const MAX_BLOCK_TEXT = 12000
const MAX_PLAIN_TEXT = 200000
const LOCAL_DOC_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/
const MARKER_CODE = '\u0001CODE'

const ENTITY_MAP: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === '#') {
      const code = entity[1] === 'x' || entity[1] === 'X'
        ? parseInt(entity.slice(2), 16)
        : parseInt(entity.slice(1), 10)
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return ''
      try {
        return String.fromCodePoint(code)
      } catch {
        return ''
      }
    }
    return ENTITY_MAP[entity.toLowerCase()] ?? match
  })
}

function cleanInline(raw: string): string {
  let text = String(raw ?? '')
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, (_m, alt: string) => {
    const label = String(alt ?? '').trim()
    return label ? `[图片：${label}]` : ''
  })
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  text = text.replace(/<[^>]*>/g, ' ')
  text = text.replace(/`([^`]*)`/g, '$1')
  text = text.replace(/(\*\*|__)(.*?)\1/g, '$2')
  text = text.replace(/(\*|_)(.*?)\1/g, '$2')
  text = text.replace(/~~(.*?)~~/g, '$1')
  return decodeEntities(text).replace(/\s+/g, ' ').trim()
}

function parseMarkdownBlocks(markdown: string, codeChunks: string[] = []): ArticleBlock[] {
  const blocks: ArticleBlock[] = []
  const push = (block: ArticleBlock) => {
    if (blocks.length < MAX_BLOCKS) blocks.push(block)
  }
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n')
  let paragraph: string[] = []
  const flushParagraph = () => {
    if (paragraph.length === 0) return
    const joined = paragraph.join(' ')
    paragraph = []
    const text = cleanInline(joined).slice(0, MAX_BLOCK_TEXT)
    if (text) push({ type: 'paragraph', text })
  }
  let i = 0
  while (i < lines.length && blocks.length < MAX_BLOCKS) {
    const line = lines[i]!
    const trimmed = line.trim()
    if (!trimmed) {
      flushParagraph()
      i += 1
      continue
    }
    if (trimmed.startsWith(MARKER_CODE) && trimmed.endsWith('\u0001')) {
      flushParagraph()
      const index = Number(trimmed.slice(MARKER_CODE.length, -1))
      const text = Number.isInteger(index) ? (codeChunks[index] ?? '') : ''
      if (text.trim()) push({ type: 'code', text: text.slice(0, MAX_BLOCK_TEXT) })
      i += 1
      continue
    }
    if (/^```/.test(trimmed)) {
      flushParagraph()
      const codeLines: string[] = []
      i += 1
      while (i < lines.length && !/^```/.test(lines[i]!.trim())) {
        codeLines.push(lines[i]!)
        i += 1
      }
      if (i < lines.length) i += 1
      const text = codeLines.join('\n').slice(0, MAX_BLOCK_TEXT).trim()
      if (text) push({ type: 'code', text })
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed)
    if (heading) {
      flushParagraph()
      const text = cleanInline(heading[2]!).slice(0, 300)
      if (text) push({ type: 'heading', level: heading[1]!.length <= 2 ? 2 : 3, text })
      i += 1
      continue
    }
    if (/^>\s?/.test(trimmed)) {
      flushParagraph()
      const quote: string[] = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i]!)) {
        quote.push(lines[i]!.replace(/^\s*>\s?/, ''))
        i += 1
      }
      const text = cleanInline(quote.join(' ')).slice(0, MAX_BLOCK_TEXT)
      if (text) push({ type: 'blockquote', text })
      continue
    }
    if (/^(?:[-*+]|\d+[.)])\s+/.test(trimmed)) {
      flushParagraph()
      const ordered = /^\d/.test(trimmed)
      const items: string[] = []
      while (i < lines.length) {
        const item = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]!)
        if (!item) break
        const cleaned = cleanInline(item[1]!).slice(0, 2000)
        if (cleaned) items.push(cleaned)
        i += 1
      }
      if (items.length > 0) push({ type: 'list', ordered, items: items.slice(0, 200) })
      continue
    }
    if (/^([-*_])(?:\s*\1){2,}$/.test(trimmed)) {
      flushParagraph()
      i += 1
      continue
    }
    paragraph.push(trimmed)
    i += 1
  }
  flushParagraph()
  return blocks
}

function parsePlainTextBlocks(text: string): ArticleBlock[] {
  const blocks: ArticleBlock[] = []
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  for (const line of lines) {
    if (blocks.length >= MAX_BLOCKS) break
    const trimmed = decodeEntities(line).replace(/[ \t]+/g, ' ').trim()
    if (trimmed) blocks.push({ type: 'paragraph', text: trimmed.slice(0, MAX_BLOCK_TEXT) })
  }
  return blocks
}

function stripHtmlTags(input: string): string {
  return decodeEntities(input.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function parseHtmlBlocks(html: string): { blocks: ArticleBlock[]; titleHint?: string } {
  let source = String(html ?? '').replace(/\u0000/g, '').replace(/\u0001/g, '')
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(source)
  const titleHint = titleMatch ? stripHtmlTags(titleMatch[1]!).slice(0, 200) : undefined
  const codeChunks: string[] = []
  source = source
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|iframe|object|embed|svg|canvas|template|form|select|button|textarea)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
  source = source.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner: string) => {
    const text = decodeEntities(
      inner.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''),
    ).trim()
    codeChunks.push(text.slice(0, MAX_BLOCK_TEXT))
    return `\n\n${MARKER_CODE}${codeChunks.length - 1}\u0001\n\n`
  })
  source = source
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level: string, inner: string) =>
      `\n\n${Number(level) <= 2 ? '##' : '###'} ${stripHtmlTags(inner)}\n\n`)
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) =>
      `\n\n> ${stripHtmlTags(inner)}\n\n`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => `\n- ${stripHtmlTags(inner)}\n`)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|header|main|tr|ul|ol|table|dd|dt)>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
  source = decodeEntities(source)
  return { blocks: parseMarkdownBlocks(source, codeChunks), titleHint }
}

export function detectLocalDocFormat(fileName: string): LocalDocFormat | null {
  const lower = String(fileName ?? '').trim().toLowerCase()
  if (/\.(md|markdown)$/.test(lower)) return 'md'
  if (/\.(html|htm)$/.test(lower)) return 'html'
  if (/\.txt$/.test(lower)) return 'txt'
  if (/\.pdf$/.test(lower)) return 'pdf'
  if (/\.eml$/.test(lower)) return 'eml'
  return null
}

export function cleanLocalDocFileName(raw: string): string | null {
  const base = String(raw ?? '').split(/[\\/]/).pop() ?? ''
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
  return cleaned || null
}

export function blocksToPlainText(blocks: ArticleBlock[]): string {
  const parts: string[] = []
  for (const block of blocks) {
    if (block.type === 'heading' || block.type === 'paragraph' || block.type === 'blockquote' || block.type === 'code') {
      if (block.text.trim()) parts.push(block.text.trim())
    } else if (block.type === 'list') {
      const listText = block.items.map((item) => item.trim()).filter(Boolean).join('\n')
      if (listText) parts.push(listText)
    }
  }
  return parts.join('\n\n').slice(0, MAX_PLAIN_TEXT)
}

function resolveDocTitle(
  fileName: string,
  blocks: ArticleBlock[],
  titleHint?: string,
): string {
  if (titleHint && titleHint.trim()) return titleHint.trim().slice(0, 200)
  const heading = blocks.find((block) => block.type === 'heading')
  if (heading && heading.type === 'heading' && heading.text.trim()) {
    return heading.text.trim().slice(0, 200)
  }
  const base = fileName.replace(/\.[^.]+$/, '').replace(/\s+/g, ' ').trim()
  return (base || '本地文档').slice(0, 200)
}

function buildLocalDocId(fileName: string, content: string | Buffer): string {
  const digest = createHash('sha256')
    .update(`${fileName.toLowerCase()}\n`)
    .update(content)
    .digest('hex')
    .slice(0, 16)
  return `local-${digest}`
}

function parseSourceMetaJson(raw: unknown): Record<string, string | number | boolean> | undefined {
  if (typeof raw !== 'string' || !raw.trim() || raw.trim() === '{}') return undefined
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    const out: Record<string, string | number | boolean> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        out[key] = value
      }
    }
    return Object.keys(out).length > 0 ? out : undefined
  } catch {
    return undefined
  }
}

function metaFromRow(row: DbRow): LocalImportedDocMeta {
  const author = row.author == null ? undefined : String(row.author).trim() || undefined
  const recordedAt = row.published_at == null ? undefined : String(row.published_at).trim() || undefined
  // R34 曾把 PDF 元信息日期存进 published_at；读取时一律按文件日期处理。
  const isPdf = String(row.format) === 'pdf'
  const publishedAt = isPdf ? undefined : recordedAt
  const pageCount =
    row.page_count != null && Number.isFinite(Number(row.page_count))
      ? Math.max(0, Math.floor(Number(row.page_count)))
      : undefined
  const storedMeta = parseSourceMetaJson(row.source_meta_json)
  const sourceMeta = isPdf && recordedAt && !storedMeta?.fileDate ? { ...storedMeta, fileDate: recordedAt } : storedMeta
  return {
    id: String(row.id),
    docUrl: String(row.doc_url),
    fileName: String(row.file_name),
    format: String(row.format) as LocalDocFormat,
    title: String(row.title),
    byteSize: Number(row.byte_size) || 0,
    ...(author ? { author } : {}),
    ...(publishedAt ? { publishedAt } : {}),
    ...(pageCount !== undefined ? { pageCount } : {}),
    ...(sourceMeta ? { sourceMeta } : {}),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function sanitizeStoredBlocks(raw: unknown): ArticleBlock[] {
  if (!Array.isArray(raw)) return []
  const blocks: ArticleBlock[] = []
  for (const item of raw.slice(0, MAX_BLOCKS)) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const type = String(rec.type ?? '')
    if (type === 'heading') {
      const text = String(rec.text ?? '').trim()
      const level = rec.level === 3 ? 3 : 2
      if (text) blocks.push({ type: 'heading', level, text })
    } else if (type === 'paragraph') {
      const text = String(rec.text ?? '')
      if (text.trim()) blocks.push({ type: 'paragraph', text })
    } else if (type === 'blockquote') {
      const text = String(rec.text ?? '')
      if (text.trim()) blocks.push({ type: 'blockquote', text })
    } else if (type === 'code') {
      const text = String(rec.text ?? '')
      if (text.trim()) blocks.push({ type: 'code', text })
    } else if (type === 'list' && Array.isArray(rec.items)) {
      const items = rec.items
        .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
        .slice(0, 200)
      if (items.length > 0) blocks.push({ type: 'list', ordered: rec.ordered === true, items })
    }
  }
  return blocks
}

interface NormalizedClipMeta {
  author?: string
  publishedAt?: string
  sourceMeta?: Record<string, string | number | boolean>
}

function cleanClipAuthor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160)
  return cleaned || undefined
}

/**
 * R37 时间诚实校验：只接受明确的 ISO 日期/带时区时间；无效或未提供时返回 undefined，
 * 绝不回退到导入时刻充当发布时间。
 */
export function normalizeClipPublishedAt(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 40) return undefined
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (dateOnly) {
    const year = Number(dateOnly[1])
    const month = Number(dateOnly[2])
    const day = Number(dateOnly[3])
    if (year < 1990 || year > 2100) return undefined
    const date = new Date(Date.UTC(year, month - 1, day))
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined
    return `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.exec(trimmed)
  if (!iso) return undefined
  const year = Number(iso[1])
  const month = Number(iso[2])
  const day = Number(iso[3])
  if (year < 1990 || year > 2100) return undefined
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined
  const hour = Number(iso[4])
  const minute = Number(iso[5])
  const second = Number(iso[6] ?? '0')
  if (hour > 23 || minute > 59 || second > 59) return undefined
  const timestamp = Date.parse(trimmed)
  if (!Number.isFinite(timestamp)) return undefined
  return new Date(timestamp).toISOString()
}

function normalizeClipImportFields(
  input: LocalDocImportInput,
  nowIso: string,
): { ok: true; meta: NormalizedClipMeta } | { ok: false; error: string } {
  const meta: NormalizedClipMeta = {}
  let sourceUrl: string | undefined
  let clipOrigin: string | undefined
  if (typeof input.sourceUrl === 'string' && input.sourceUrl.trim()) {
    const checked = validatePublicArticleUrl(input.sourceUrl)
    if (!checked.ok) return { ok: false, error: `来源链接无效：${checked.error}` }
    sourceUrl = checked.url
  }
  if (typeof input.clipOrigin === 'string' && input.clipOrigin.trim()) {
    const origin = input.clipOrigin.trim()
    if (!CLIP_ORIGIN_PATTERN.test(origin)) return { ok: false, error: '剪藏来源标识无效' }
    clipOrigin = origin
  }
  const author = cleanClipAuthor(input.author)
  if (author) meta.author = author
  const publishedAt = normalizeClipPublishedAt(input.publishedAt)
  if (publishedAt) meta.publishedAt = publishedAt
  const hasClipInput =
    sourceUrl !== undefined ||
    clipOrigin !== undefined ||
    author !== undefined ||
    (typeof input.publishedAt === 'string' && input.publishedAt.trim().length > 0)
  if (hasClipInput) {
    meta.sourceMeta = {
      ...(sourceUrl ? { sourceUrl } : {}),
      ...(clipOrigin ? { clipOrigin } : {}),
      capturedAt: nowIso,
    }
  }
  return { ok: true, meta }
}

function persistParsedLocalDoc(
  params: {
    fileName: string
    format: LocalDocFormat
    hashInput: string | Buffer
    byteSize: number
    parsed: ParsedLocalDoc
    nowIso: string
    clip?: NormalizedClipMeta
  },
  db: DatabaseSync,
): LocalDocImportResult {
  const { fileName, format, hashInput, byteSize, parsed, nowIso, clip } = params
  if (parsed.blocks.length === 0) {
    return { ok: false, error: '未能从文档中提取可用正文' }
  }
  const title = resolveDocTitle(fileName, parsed.blocks, parsed.titleHint)
  const plainText = blocksToPlainText(parsed.blocks)
  const docId = buildLocalDocId(fileName, hashInput)
  const docUrl = `${LOCAL_DOC_URL_PREFIX}${docId}`

  const existing = db
    .prepare('SELECT id, created_at, updated_at FROM local_imported_docs WHERE doc_url = ? LIMIT 1')
    .get(docUrl) as DbRow | undefined
  const finalId = existing?.id ? String(existing.id) : docId
  const createdAt = existing?.created_at ? String(existing.created_at) : nowIso
  const updatedAt = nowIso
  const finalAuthor = clip?.author ?? parsed.author
  const finalPublishedAt = clip?.publishedAt ?? parsed.publishedAt
  const mergedSourceMeta: Record<string, string | number | boolean> = {
    ...(parsed.sourceMeta ?? {}),
    ...(clip?.sourceMeta ?? {}),
  }
  const sourceMetaJson = JSON.stringify(mergedSourceMeta)

  db.prepare(
    `INSERT INTO local_imported_docs
      (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, author, published_at, page_count, source_meta_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(doc_url) DO UPDATE SET
       file_name = excluded.file_name,
       format = excluded.format,
       title = excluded.title,
       blocks_json = excluded.blocks_json,
       plain_text = excluded.plain_text,
       byte_size = excluded.byte_size,
       author = excluded.author,
       published_at = excluded.published_at,
       page_count = excluded.page_count,
       source_meta_json = excluded.source_meta_json,
       updated_at = excluded.updated_at`,
  ).run(
    finalId,
    docUrl,
    fileName,
    format,
    title,
    JSON.stringify(parsed.blocks),
    plainText,
    byteSize,
    finalAuthor ?? null,
    finalPublishedAt ?? null,
    parsed.pageCount ?? null,
    sourceMetaJson,
    createdAt,
    updatedAt,
  )

  try {
    upsertSearchDoc(
      {
        docId: `local_doc:${finalId}`,
        kind: 'local_doc',
        entityId: finalId,
        title,
        body: plainText,
        tags: `${format} ${fileName} ${finalAuthor ?? ''} local_doc`.trim(),
        platform: 'local',
        sourceLabel: fileName,
        url: docUrl,
        publishedAt: finalPublishedAt ?? createdAt,
        updatedAt,
      },
      db,
    )
  } catch {
    // 索引失败不回滚已落盘文档；下次重建检索索引会补齐。
  }

  return {
    ok: true,
    doc: {
      id: finalId,
      docUrl,
      fileName,
      format,
      title,
      byteSize,
      ...(finalAuthor ? { author: finalAuthor } : {}),
      ...(finalPublishedAt ? { publishedAt: finalPublishedAt } : {}),
      ...(parsed.pageCount !== undefined ? { pageCount: parsed.pageCount } : {}),
      ...(Object.keys(mergedSourceMeta).length > 0 ? { sourceMeta: mergedSourceMeta } : {}),
      createdAt,
      updatedAt,
    },
  }
}

export function importLocalDoc(
  input: LocalDocImportInput,
  db: DatabaseSync,
  options: { now?: Date } = {},
): LocalDocImportResult {
  const rawFileName = typeof input?.fileName === 'string' ? input.fileName : ''
  const fileName = cleanLocalDocFileName(rawFileName)
  if (!fileName) return { ok: false, error: '缺少本地文档文件名' }
  const format = detectLocalDocFormat(fileName)
  if (!format) return { ok: false, error: '仅支持导入 .md / .html / .txt / .pdf / .eml 本地文档' }
  if (format === 'pdf' || format === 'eml') {
    return { ok: false, error: 'PDF 与 .eml 须通过异步导入入口解析' }
  }
  if (typeof input?.content !== 'string') return { ok: false, error: '文档内容无效' }
  const content = input.content
  const byteSize = Buffer.byteLength(content, 'utf8')
  if (byteSize === 0) return { ok: false, error: '文档内容为空' }
  if (byteSize > MAX_LOCAL_DOC_BYTES) return { ok: false, error: '本地文档超过 5 MB 上限' }

  const nowIso = (options.now ?? new Date()).toISOString()
  const clipMeta = normalizeClipImportFields(input, nowIso)
  if (!clipMeta.ok) return { ok: false, error: clipMeta.error }

  let parsed: ParsedLocalDoc
  if (format === 'md') {
    parsed = { blocks: parseMarkdownBlocks(content) }
  } else if (format === 'html') {
    const htmlParsed = parseHtmlBlocks(content)
    parsed = { blocks: htmlParsed.blocks, titleHint: htmlParsed.titleHint }
  } else {
    parsed = { blocks: parsePlainTextBlocks(content) }
  }
  return persistParsedLocalDoc(
    { fileName, format, hashInput: content, byteSize, parsed, nowIso, clip: clipMeta.meta },
    db,
  )
}

export async function importLocalDocAsync(
  input: LocalDocImportInput,
  db: DatabaseSync,
  options: { now?: Date; parsePdf?: (buffer: Buffer) => Promise<ParseDocOutcome> } = {},
): Promise<LocalDocImportResult> {
  const rawFileName = typeof input?.fileName === 'string' ? input.fileName : ''
  const fileName = cleanLocalDocFileName(rawFileName)
  if (!fileName) return { ok: false, error: '缺少本地文档文件名' }
  const format = detectLocalDocFormat(fileName)
  if (!format) return { ok: false, error: '仅支持导入 .md / .html / .txt / .pdf / .eml 本地文档' }
  if (typeof input?.content !== 'string') return { ok: false, error: '文档内容无效' }

  const encoding = input.encoding === 'base64' ? 'base64' : 'utf8'
  const limit = format === 'pdf'
    ? { bytes: MAX_LOCAL_PDF_BYTES, error: 'PDF 文档超过 20 MB 上限' }
    : format === 'eml'
      ? { bytes: MAX_LOCAL_EML_BYTES, error: '邮件文档超过 5 MB 上限' }
      : { bytes: MAX_LOCAL_DOC_BYTES, error: '本地文档超过 5 MB 上限' }
  const decoded = decodeLocalDocBytes(input.content, encoding, limit)
  if (!decoded.ok) return { ok: false, error: decoded.error }
  const buffer = decoded.buffer
  const byteSize = buffer.byteLength

  const nowIso = (options.now ?? new Date()).toISOString()
  const clipMeta = normalizeClipImportFields(input, nowIso)
  if (!clipMeta.ok) return { ok: false, error: clipMeta.error }

  if (format === 'md' || format === 'html' || format === 'txt') {
    const text = encoding === 'base64' ? buffer.toString('utf8') : input.content
    return importLocalDoc({ ...input, fileName, content: text }, db, options)
  }

  const outcome =
    format === 'pdf'
      ? await (options.parsePdf ?? parsePdfDocument)(buffer)
      : await parseEmlDocument(buffer, parseHtmlBlocks, parsePlainTextBlocks)
  if (!outcome.ok) return { ok: false, error: outcome.error }

  return persistParsedLocalDoc(
    { fileName, format, hashInput: buffer, byteSize, parsed: outcome.parsed, nowIso, clip: clipMeta.meta },
    db,
  )
}

export function listLocalDocs(db: DatabaseSync): LocalImportedDocMeta[] {
  const rows = db
    .prepare(
      `SELECT id, doc_url, file_name, format, title, byte_size, author, published_at, page_count, source_meta_json, created_at, updated_at
       FROM local_imported_docs ORDER BY updated_at DESC LIMIT 200`,
    )
    .all() as DbRow[]
  return rows.map(metaFromRow)
}

/**
 * R37：本地文档库分页筛选查询（突破 `listLocalDocs()` 的 200 条上限）。
 * query 在标题/文件名/作者上做不区分大小写子串匹配，空格分隔的多词须同时满足；
 * formatCounts 为全库 5 种格式的真实计数（不随 query/format 变化）。
 */
export function queryLocalDocsPage(query: LocalDocsPageQuery | undefined, db: DatabaseSync): LocalDocsPageResult {
  const rawQuery = typeof query?.query === 'string' ? query.query.trim() : ''
  const terms = rawQuery
    ? rawQuery
        .slice(0, LOCAL_DOC_QUERY_MAX_LENGTH)
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, LOCAL_DOC_QUERY_MAX_TERMS)
    : []
  const format: LocalDocFormat | 'all' =
    typeof query?.format === 'string' && (LOCAL_DOC_FORMATS as readonly string[]).includes(query.format)
      ? (query.format as LocalDocFormat)
      : 'all'
  const rawLimit = Number(query?.limit)
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1
    ? Math.min(LOCAL_DOC_PAGE_MAX_LIMIT, Math.floor(rawLimit))
    : LOCAL_DOC_PAGE_DEFAULT_LIMIT
  const rawOffset = Number(query?.offset)
  const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? Math.floor(rawOffset) : 0

  const where: string[] = []
  const params: Array<string | number> = []
  if (format !== 'all') {
    where.push('format = ?')
    params.push(format)
  }
  for (const term of terms) {
    where.push(
      "(instr(lower(title), lower(?)) > 0 OR instr(lower(file_name), lower(?)) > 0 OR instr(lower(COALESCE(author, '')), lower(?)) > 0)",
    )
    params.push(term, term, term)
  }
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS c FROM local_imported_docs ${whereSql}`)
    .get(...params) as DbRow | undefined
  const total = Math.max(0, Number(totalRow?.c ?? 0))
  const rows = db
    .prepare(
      `SELECT id, doc_url, file_name, format, title, byte_size, author, published_at, page_count, source_meta_json, created_at, updated_at
       FROM local_imported_docs ${whereSql}
       ORDER BY updated_at DESC, id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as DbRow[]
  const formatCounts: Record<LocalDocFormat, number> = { md: 0, html: 0, txt: 0, pdf: 0, eml: 0 }
  const countRows = db
    .prepare('SELECT format, COUNT(*) AS c FROM local_imported_docs GROUP BY format')
    .all() as DbRow[]
  for (const row of countRows) {
    const key = String(row.format ?? '')
    if ((LOCAL_DOC_FORMATS as readonly string[]).includes(key)) {
      formatCounts[key as LocalDocFormat] = Math.max(0, Number(row.c ?? 0))
    }
  }
  return {
    items: rows.map(metaFromRow),
    total,
    formatCounts,
    hasMore: offset + rows.length < total,
  }
}

export function getLocalDoc(id: string, db: DatabaseSync): LocalImportedDoc | null {
  const cleanId = String(id ?? '').trim()
  if (!LOCAL_DOC_ID_PATTERN.test(cleanId)) return null
  const row = db
    .prepare(
      `SELECT id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, author, published_at, page_count, source_meta_json, created_at, updated_at
       FROM local_imported_docs WHERE id = ? LIMIT 1`,
    )
    .get(cleanId) as DbRow | undefined
  if (!row) return null
  let blocks: ArticleBlock[] = []
  try {
    blocks = sanitizeStoredBlocks(JSON.parse(String(row.blocks_json ?? '[]')))
  } catch {
    blocks = []
  }
  return {
    ...metaFromRow(row),
    blocks,
    plainText: String(row.plain_text ?? ''),
  }
}

export function removeLocalDoc(id: string, db: DatabaseSync): { ok: boolean } {
  const cleanId = String(id ?? '').trim()
  if (!LOCAL_DOC_ID_PATTERN.test(cleanId)) return { ok: false }
  const result = db.prepare('DELETE FROM local_imported_docs WHERE id = ?').run(cleanId)
  try {
    deleteSearchDoc(`local_doc:${cleanId}`, db)
  } catch {
    // ignore index cleanup failure
  }
  return { ok: Number(result.changes) > 0 }
}
