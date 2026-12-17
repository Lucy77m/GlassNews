import type {
  CommentNoticeCode,
  CommentProviderId,
  CommentSourceResult,
  CommentSourceStatus,
  LoginWallPlatformId,
} from '../../../src/contracts/r22'
import { sanitizeCommentThread, type RawExternalCommentInput } from './sanitize'

export type {
  ArticleCommentsRequest,
  ArticleCommentsResult,
  CommentSynthesisCitation,
  CommentSynthesisCommentInput,
  CommentSynthesisErrorCode,
  CommentSynthesisRequest,
  CommentSynthesisResult,
  CommentSynthesisStance,
  CommentSynthesisViewpoint,
  CommentSourceResult,
  CommentSourceStatus,
  ExternalComment,
  TopicDiscussionsRequest,
  TopicDiscussionsResult,
} from '../../../src/contracts/r22'

export type CommentNetworkTier = 'cn-direct' | 'global' | 'standard'

export interface CommentFetchRequestOptions {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
  timeoutMs?: number
  maxBytes?: number
}

export interface CommentFetchResponse {
  finalUrl: string
  status: number
  contentType: string
  text: string
  bytes: number
}

/** 经公网 SSRF 护栏、单域限流与 singleflight 包装后的评论抓取客户端。 */
export interface CommentHttpClient {
  requestText(url: string, options?: CommentFetchRequestOptions): Promise<CommentFetchResponse>
  requestJson<T = unknown>(url: string, options?: CommentFetchRequestOptions): Promise<T>
}

export interface CommentProviderRuntime {
  http: CommentHttpClient
  now: () => number
  githubToken?: string
  sourceLabel?: string
}

export interface CommentArticleTarget {
  url: string
  title?: string
  platform?: string
  externalItemId?: string
  commentRssUrl?: string
  sourceLabel?: string
}

export interface CommentProviderMatch {
  /** 用于构造评论接口地址的外部条目 ID（如 V2EX topic id、HN item id、issue 号等）。 */
  externalId: string
  /** 可选补充（如 Lemmy 实例 origin、GitHub owner/repo#number）。 */
  baseUrl?: string
}

export interface CommentProvider {
  readonly id: CommentProviderId
  readonly label: string
  readonly networkTier: CommentNetworkTier
  match(target: CommentArticleTarget): CommentProviderMatch | null
  fetchComments(
    match: CommentProviderMatch,
    runtime: CommentProviderRuntime,
    target: CommentArticleTarget,
  ): Promise<CommentSourceResult>
}

/** Provider 需要诚实降级（风控/登录墙/限流）时抛出，由聚合器映射为结构化结果。 */
export class CommentNoticeError extends Error {
  readonly noticeCode: CommentNoticeCode
  readonly status: CommentSourceStatus
  readonly noticeMessage: string

  constructor(
    noticeCode: CommentNoticeCode,
    noticeMessage: string,
    status: CommentSourceStatus = 'error',
  ) {
    super(noticeMessage)
    this.name = 'CommentNoticeError'
    this.noticeCode = noticeCode
    this.noticeMessage = noticeMessage
    this.status = status
  }
}

export interface LoginWallPlatform {
  id: LoginWallPlatformId
  label: string
  hosts: readonly string[]
  aliases: readonly string[]
}

export const LOGIN_WALL_MESSAGE = '该平台评论需登录后查看 · GlassNews 不绕过登录墙'

/** L3 登录墙防火墙：只识别并诚实说明，绝不读取 Cookie 或绕过登录。 */
export const LOGIN_WALL_PLATFORMS: readonly LoginWallPlatform[] = [
  { id: 'weibo', label: '微博', hosts: ['weibo.com', 'weibo.cn'], aliases: ['weibo'] },
  { id: 'zhihu', label: '知乎', hosts: ['zhihu.com'], aliases: ['zhihu'] },
  { id: 'douyin', label: '抖音', hosts: ['douyin.com'], aliases: ['douyin'] },
  {
    id: 'xiaohongshu',
    label: '小红书',
    hosts: ['xiaohongshu.com', 'xhslink.com'],
    aliases: ['xiaohongshu'],
  },
  { id: 'x', label: 'X (Twitter)', hosts: ['x.com', 'twitter.com'], aliases: ['x', 'twitter'] },
  { id: 'reddit', label: 'Reddit', hosts: ['reddit.com', 'redd.it'], aliases: ['reddit'] },
]

function hostMatches(host: string, candidate: string): boolean {
  return host === candidate || host.endsWith(`.${candidate}`)
}

export function detectLoginWallPlatform(target: {
  url?: string
  platform?: string
}): LoginWallPlatform | null {
  const platform = String(target.platform ?? '').trim().toLowerCase()
  let host = ''
  try {
    host = new URL(String(target.url ?? '').trim()).hostname.toLowerCase()
  } catch {
    host = ''
  }
  for (const entry of LOGIN_WALL_PLATFORMS) {
    if (platform && entry.aliases.includes(platform)) return entry
    if (host && entry.hosts.some((candidate) => hostMatches(host, candidate))) return entry
  }
  return null
}

export function buildLoginWallSourceResult(
  target: { url?: string; sourceLabel?: string },
  platform: LoginWallPlatform,
  nowMs: number,
  role: 'primary' | 'sibling' | 'search' = 'primary',
): CommentSourceResult {
  return {
    platform: platform.id,
    platformLabel: platform.label,
    status: 'login_wall',
    noticeCode: 'login_wall',
    noticeMessage: LOGIN_WALL_MESSAGE,
    sourceUrl: target.url,
    ...(target.sourceLabel ? { sourceLabel: target.sourceLabel } : {}),
    role,
    comments: [],
    totalCount: 0,
    truncated: false,
    fromCache: false,
    fetchedAt: new Date(nowMs).toISOString(),
  }
}

export function finalizeCommentSource(input: {
  provider: Pick<CommentProvider, 'id' | 'label'>
  raw: RawExternalCommentInput[]
  runtime: Pick<CommentProviderRuntime, 'now'>
  target: { url?: string; sourceLabel?: string }
  role?: 'primary' | 'sibling' | 'search'
  sourceUrl?: string
  labelOverride?: string
  platformIdOverride?: CommentProvider['id']
}): CommentSourceResult {
  const nowMs = input.runtime.now()
  const platform = input.platformIdOverride ?? input.provider.id
  const label = input.labelOverride ?? input.provider.label
  const sanitized = sanitizeCommentThread(input.raw, {
    platform,
    platformLabel: label,
    nowMs,
  })
  const empty = sanitized.comments.length === 0
  return {
    platform,
    platformLabel: label,
    status: empty ? 'empty' : 'ok',
    ...(empty
      ? { noticeCode: 'no_comments' as const, noticeMessage: '该内容暂无公开评论' }
      : {}),
    sourceUrl: input.sourceUrl ?? input.target.url,
    ...(input.target.sourceLabel ? { sourceLabel: input.target.sourceLabel } : {}),
    role: input.role ?? 'primary',
    comments: sanitized.comments,
    totalCount: sanitized.comments.length,
    truncated: sanitized.truncated,
    fromCache: false,
    fetchedAt: new Date(nowMs).toISOString(),
  }
}

export function emptySourceResult(
  provider: Pick<CommentProvider, 'id' | 'label'>,
  target: { url?: string; sourceLabel?: string },
  nowMs: number,
  role: 'primary' | 'sibling' | 'search' = 'primary',
): CommentSourceResult {
  return {
    platform: provider.id,
    platformLabel: provider.label,
    status: 'ok',
    sourceUrl: target.url,
    ...(target.sourceLabel ? { sourceLabel: target.sourceLabel } : {}),
    role,
    comments: [],
    totalCount: 0,
    truncated: false,
    fromCache: false,
    fetchedAt: new Date(nowMs).toISOString(),
  }
}
