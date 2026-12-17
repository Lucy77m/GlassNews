import { createHash } from 'node:crypto'
import { decodeHtmlEntities } from '../../../src/lib/html-entities'
import type { CommentPlatformId, ExternalComment } from '../../../src/contracts/r22'
import { isPrivateOrReservedHost } from '../url-safety'

export const MAX_COMMENT_CHARS = 2000
export const MAX_THREAD_COMMENTS = 120
export const MAX_THREAD_DEPTH = 3
export const MAX_COMMENT_AUTHOR_CHARS = 80
export const MAX_COMMENT_URL_CHARS = 2048

const ANONYMOUS_AUTHOR = '匿名网友'

function removeDangerousBlocks(input: string): string {
  return input
    .replace(
      /<(script|style|noscript|iframe|object|embed|template|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
      ' ',
    )
    .replace(/<(script|style|noscript|iframe|object|embed|template|svg|math)\b[^>]*\/?>/gi, ' ')
}

/**
 * 评论正文唯一净化通道：移除脚本/样式/嵌入标签与危险协议，解码实体后再次剥离标签，
 * 输出永不包含 HTML 标签的纯文本（渲染层只允许 React 文本节点）。
 */
export function stripHtmlToPlainText(raw: string): string {
  let text = String(raw ?? '')
  if (!text) return ''
  text = text.replace(/\u0000/g, '').replace(/\r\n?/g, '\n')
  text = removeDangerousBlocks(text)
  text = text
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote|section|article)\s*>/gi, '\n')
  text = text.replace(/<[^>]*>/g, ' ')
  text = decodeHtmlEntities(text)
  text = removeDangerousBlocks(text)
  text = text.replace(/<[^>]*>/g, ' ')
  text = text.replace(/\b(?:javascript|vbscript)\s*:/gi, '')
  text = text.replace(
    /\bdata\s*:\s*(?:text\/html|image\/svg\+xml|application\/xhtml\+xml|text\/javascript)/gi,
    '',
  )
  text = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
  text = text
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text
}

export function sanitizeCommentAuthor(raw: string | undefined | null): string {
  const text = stripHtmlToPlainText(String(raw ?? '')).replace(/\s+/g, ' ').trim()
  if (!text) return ANONYMOUS_AUTHOR
  return text.slice(0, MAX_COMMENT_AUTHOR_CHARS)
}

export function sanitizeCommentBody(raw: string | undefined | null): string {
  return stripHtmlToPlainText(String(raw ?? '')).slice(0, MAX_COMMENT_CHARS)
}

/** 评论文本内链接仅保留 http/https 且移除凭据，其余（javascript:/data:/file:）一律丢弃。 */
export function sanitizeHttpUrl(raw: string | undefined | null): string | undefined {
  const value = String(raw ?? '').trim()
  if (!value || value.length > MAX_COMMENT_URL_CHARS) return undefined
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined
    parsed.username = ''
    parsed.password = ''
    parsed.hash = ''
    return parsed.toString()
  } catch {
    return undefined
  }
}

/**
 * R22 评论请求统一公网 SSRF 护栏：
 * 硬拒回环/私网/云元数据（169.254.169.254、0.0.0.0、fe80:: 等）、IPv6 字面量、
 * 非 http/https 协议（file:/javascript:/data:）、内嵌凭据与非 80/443 端口。
 */
export function assertSafePublicCommentUrl(rawUrl: string): URL {
  const raw = String(rawUrl ?? '').trim()
  if (!raw) throw new Error('评论地址不能为空')
  if (raw.length > MAX_COMMENT_URL_CHARS) throw new Error('评论地址过长')
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error('评论地址格式无效')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('评论地址仅允许 http/https')
  }
  if (parsed.username || parsed.password) {
    throw new Error('评论地址不得包含凭据')
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!host) throw new Error('评论地址缺少主机名')
  if (host.includes(':')) throw new Error('禁止访问 IPv6 字面量地址')
  if (host === 'localhost' || host === '0.0.0.0' || host === '169.254.169.254') {
    throw new Error('禁止访问回环、私网或云元数据地址')
  }
  if (isPrivateOrReservedHost(host)) {
    throw new Error('禁止访问回环、私网或云元数据地址')
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new Error('评论地址仅允许标准 HTTP(S) 端口')
  }
  return parsed
}

export function isSafePublicCommentUrl(rawUrl: string): boolean {
  try {
    assertSafePublicCommentUrl(rawUrl)
    return true
  } catch {
    return false
  }
}

/** R17 时间诚实：缺失/非法/超 24h 未来或早于 1995 年的时间一律按未知处理。 */
export function parseCommentTimestamp(raw: unknown, nowMs = Date.now()): string | undefined {
  let ms = Number.NaN
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    ms = raw > 1e12 ? raw : raw > 1e9 ? raw * 1000 : Number.NaN
  } else if (typeof raw === 'string') {
    const value = raw.trim()
    if (!value) return undefined
    if (/^\d{10,13}$/.test(value)) {
      const numeric = Number(value)
      ms = numeric > 1e12 ? numeric : numeric * 1000
    } else {
      ms = Date.parse(value)
    }
  } else if (raw instanceof Date) {
    ms = raw.getTime()
  }
  if (!Number.isFinite(ms)) return undefined
  if (ms > nowMs + 24 * 3_600_000) return undefined
  if (ms < Date.UTC(1995, 0, 1)) return undefined
  return new Date(ms).toISOString()
}

function safeCount(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(1_000_000_000, Math.round(n))
}

function safeExternalId(raw: string | undefined, fallbackSeed: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_.:-]+/g, '_')
    .slice(0, 120)
  if (cleaned) return cleaned
  return createHash('sha1').update(fallbackSeed.slice(0, 1000)).digest('hex').slice(0, 12)
}

export interface RawExternalCommentInput {
  externalId?: string | null
  parentId?: string | null
  author?: string | null
  authorUrl?: string | null
  body?: string | null
  publishedAt?: string | number | Date | null
  likeCount?: number | null
  replyCount?: number | null
  depth?: number | null
  url?: string | null
}

export interface NormalizeCommentContext {
  platform: CommentPlatformId
  platformLabel: string
  nowMs?: number
  maxDepth?: number
}

export function normalizeExternalComment(
  raw: RawExternalCommentInput,
  ctx: NormalizeCommentContext,
): ExternalComment | null {
  const body = sanitizeCommentBody(raw.body)
  if (!body) return null
  const platform = ctx.platform
  const rawExt = String(raw.externalId ?? '').trim()
  const externalId = safeExternalId(rawExt, `${platform}|${body}|${raw.author ?? ''}`)
  const id = `${platform}:${externalId}`
  const maxDepth = Math.max(1, Math.min(MAX_THREAD_DEPTH, ctx.maxDepth ?? MAX_THREAD_DEPTH))
  const rawDepth = typeof raw.depth === 'number' && Number.isFinite(raw.depth) ? Math.floor(raw.depth) : 0
  const depth = Math.max(0, Math.min(maxDepth - 1, rawDepth))
  const parentExt = String(raw.parentId ?? '').trim()
  const parentId = parentExt
    ? `${platform}:${safeExternalId(parentExt, `${platform}|parent|${parentExt}`)}`
    : undefined
  const authorUrl = sanitizeHttpUrl(raw.authorUrl ?? undefined)
  const url = sanitizeHttpUrl(raw.url ?? undefined)
  const publishedAt = parseCommentTimestamp(raw.publishedAt ?? undefined, ctx.nowMs ?? Date.now())
  return {
    id,
    platform,
    platformLabel: ctx.platformLabel,
    externalId,
    ...(parentId && parentId !== id ? { parentId } : {}),
    author: sanitizeCommentAuthor(raw.author),
    ...(authorUrl ? { authorUrl } : {}),
    body,
    ...(publishedAt ? { publishedAt } : {}),
    likeCount: safeCount(raw.likeCount),
    replyCount: safeCount(raw.replyCount),
    depth,
    ...(url ? { url } : {}),
  }
}

export interface SanitizedThreadResult {
  comments: ExternalComment[]
  truncated: boolean
}

/**
 * 线程级硬约束：单条 ≤ 2000 字符、单线程 ≤ 120 条、嵌套 ≤ 3 层。
 * 超过 3 层的深层回复重挂到最近的第 2 层祖先下（仍保留内容，但不突破层级上限）。
 */
export function sanitizeCommentThread(
  rawComments: RawExternalCommentInput[],
  ctx: NormalizeCommentContext,
  options: { maxComments?: number } = {},
): SanitizedThreadResult {
  const maxComments = Math.max(1, Math.min(MAX_THREAD_COMMENTS, options.maxComments ?? MAX_THREAD_COMMENTS))
  const normalized = rawComments
    .map((item) => normalizeExternalComment(item, ctx))
    .filter((item): item is ExternalComment => Boolean(item))
  const map = new Map<string, ExternalComment>()
  for (const comment of normalized) {
    if (!map.has(comment.id)) map.set(comment.id, comment)
  }
  const items = [...map.values()]
  const depthCache = new Map<string, number>()
  const resolveDepth = (id: string, stack: Set<string>): number => {
    const cached = depthCache.get(id)
    if (cached !== undefined) return cached
    const comment = map.get(id)
    if (!comment || !comment.parentId) {
      depthCache.set(id, 0)
      return 0
    }
    if (stack.has(id)) {
      depthCache.set(id, 0)
      return 0
    }
    const parent = map.get(comment.parentId)
    if (!parent) {
      depthCache.set(id, 0)
      return 0
    }
    stack.add(id)
    const depth = resolveDepth(parent.id, stack) + 1
    stack.delete(id)
    depthCache.set(id, depth)
    return depth
  }
  const ancestorAtDepth = (comment: ExternalComment, targetDepth: number): ExternalComment | null => {
    let current: ExternalComment | undefined = comment
    let guard = 0
    while (current?.parentId && guard < 16) {
      guard += 1
      const parent: ExternalComment | undefined = map.get(current.parentId)
      if (!parent) return null
      const parentDepth = resolveDepth(parent.id, new Set())
      if (parentDepth === targetDepth) return parent
      if (parentDepth < targetDepth) return null
      current = parent
    }
    return null
  }
  const maxDepth = Math.max(1, Math.min(MAX_THREAD_DEPTH, ctx.maxDepth ?? MAX_THREAD_DEPTH))
  const resolved: ExternalComment[] = items.map((comment) => {
    const rawDepth = resolveDepth(comment.id, new Set())
    if (rawDepth < maxDepth) {
      const parent = comment.parentId ? map.get(comment.parentId) : undefined
      return {
        ...comment,
        depth: rawDepth,
        ...(parent ? {} : { parentId: undefined }),
      }
    }
    const targetAncestorDepth = maxDepth - 2
    const ancestor = targetAncestorDepth >= 0 ? ancestorAtDepth(comment, targetAncestorDepth) : null
    if (ancestor && ancestor.id !== comment.id) {
      return { ...comment, depth: maxDepth - 1, parentId: ancestor.id }
    }
    return { ...comment, depth: maxDepth - 1, parentId: undefined }
  })
  const truncated = resolved.length > maxComments
  const comments = resolved.slice(0, maxComments).map((comment) => ({
    ...comment,
    replyCount: Math.max(comment.replyCount, resolved.filter((c) => c.parentId === comment.id).length),
  }))
  return { comments, truncated }
}
