import { createHash } from 'node:crypto'
import { parseFeedXml } from '../feed-parser'
import { isSafePublicCommentRssUrl } from '../url-safety'
import { CommentHttpError } from './fetcher'
import {
  parseCommentTimestamp,
  sanitizeHttpUrl,
  type RawExternalCommentInput,
} from './sanitize'
import {
  CommentNoticeError,
  finalizeCommentSource,
  type CommentArticleTarget,
  type CommentProvider,
  type CommentProviderRuntime,
  type CommentSourceResult,
} from './types'

type Row = Record<string, unknown>

function record(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {}
}

function text(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function count(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function parseUrl(raw: string | undefined): URL | null {
  if (!raw) return null
  try {
    return new URL(raw)
  } catch {
    return null
  }
}

function hostMatches(url: URL | null, host: string): boolean {
  if (!url) return false
  const name = url.hostname.toLowerCase()
  return name === host || name.endsWith(`.${host}`)
}

function platformIs(target: CommentArticleTarget, ...names: string[]): boolean {
  const platform = String(target.platform ?? '').trim().toLowerCase()
  return Boolean(platform) && names.includes(platform)
}

function digits(value: unknown): string {
  const raw = text(value)
  return /^\d{1,15}$/.test(raw) ? raw : ''
}

function flattenHackerNewsChildren(
  children: unknown[],
  depth: number,
  parentId: string | undefined,
  itemId: string,
  out: RawExternalCommentInput[],
): void {
  for (const child of children) {
    const row = record(child)
    const id = text(row.id) || text(row.objectID)
    const body = text(row.text)
    if (body && body !== '[deleted]' && body !== '[dead]') {
      out.push({
        externalId: id || undefined,
        parentId,
        author: text(row.author),
        body,
        publishedAt: (row.created_at ?? null) as RawExternalCommentInput['publishedAt'],
        likeCount: 0,
        replyCount: list(row.children).length,
        depth,
        url: `https://news.ycombinator.com/item?id=${id || itemId}`,
      })
    }
    const nested = list(row.children)
    if (nested.length > 0) {
      flattenHackerNewsChildren(nested, Math.min(depth + 1, 2), id || parentId, itemId, out)
    }
  }
}

export const HACKERNEWS_COMMENT_PROVIDER: CommentProvider = {
  id: 'hackernews',
  label: 'Hacker News',
  networkTier: 'standard',
  match(target) {
    const url = parseUrl(target.url)
    if (
      !platformIs(target, 'hn', 'hackernews') &&
      !hostMatches(url, 'news.ycombinator.com')
    ) {
      return null
    }
    const fromExt = digits(target.externalItemId)
    const fromQuery =
      url && hostMatches(url, 'news.ycombinator.com')
        ? digits(url.searchParams.get('id') ?? '')
        : ''
    const fromPath = url ? digits(url.pathname.match(/^\/item\/(\d+)/)?.[1] ?? '') : ''
    const id = fromExt || fromQuery || fromPath
    return id ? { externalId: id } : null
  },
  async fetchComments(match, runtime, target) {
    const payload = await runtime.http.requestJson<Row>(
      `https://hn.algolia.com/api/v1/items/${encodeURIComponent(match.externalId)}`,
      { headers: { referer: 'https://news.ycombinator.com/' } },
    )
    const raw: RawExternalCommentInput[] = []
    flattenHackerNewsChildren(list(payload.children), 0, undefined, match.externalId, raw)
    return finalizeCommentSource({
      provider: HACKERNEWS_COMMENT_PROVIDER,
      raw,
      runtime,
      target,
      sourceUrl: `https://news.ycombinator.com/item?id=${match.externalId}`,
    })
  },
}

/**
 * 按需「检索全网公开讨论（HN）」：仅在用户显式触发时调用 Algolia URL/关键词反查，
 * 绝不后台静默批量扫描。
 */
export async function searchHackerNewsDiscussions(
  query: string,
  runtime: Pick<CommentProviderRuntime, 'http' | 'now'>,
  nowMs: number,
  target: { url?: string; sourceLabel?: string } = {},
): Promise<CommentSourceResult> {
  const keyword = String(query ?? '').trim().slice(0, 240)
  if (!keyword) {
    return finalizeCommentSource({
      provider: { id: 'hackernews', label: 'Hacker News' },
      raw: [],
      runtime: { now: () => nowMs },
      target,
      role: 'search',
    })
  }
  const encoded = encodeURIComponent(keyword)
  const payload = await runtime.http.requestJson<Row>(
    `https://hn.algolia.com/api/v1/search?query=${encoded}&tags=comment&hitsPerPage=20`,
    { headers: { referer: 'https://hn.algolia.com/' } },
  )
  const raw: RawExternalCommentInput[] = list(payload.hits).map((hit) => {
    const row = record(hit)
    const objectId = text(row.objectID)
    const storyId = text(row.story_id) || objectId
    return {
      externalId: objectId || undefined,
      author: text(row.author),
      body: text(row.comment_text),
      publishedAt: (row.created_at ?? null) as RawExternalCommentInput['publishedAt'],
      likeCount: 0,
      replyCount: 0,
      depth: 0,
      url: `https://news.ycombinator.com/item?id=${storyId}`,
    }
  })
  const result = finalizeCommentSource({
    provider: { id: 'hackernews', label: 'Hacker News' },
    raw,
    runtime: { now: () => nowMs },
    target,
    role: 'search',
    sourceUrl: `https://hn.algolia.com/?q=${encoded}`,
  })
  return { ...result, role: 'search' }
}

export const LOBSTERS_COMMENT_PROVIDER: CommentProvider = {
  id: 'lobsters',
  label: 'Lobsters',
  networkTier: 'global',
  match(target) {
    const url = parseUrl(target.url)
    if (!platformIs(target, 'lobsters') && !hostMatches(url, 'lobste.rs')) return null
    const fromExt = text(target.externalItemId)
    const fromPath = url ? url.pathname.match(/^\/s\/([A-Za-z0-9]+)/)?.[1] ?? '' : ''
    const id = /^[A-Za-z0-9]{1,20}$/.test(fromExt) ? fromExt : fromPath
    return id ? { externalId: id } : null
  },
  async fetchComments(match, runtime, target) {
    const payload = await runtime.http.requestJson<Row>(
      `https://lobste.rs/s/${encodeURIComponent(match.externalId)}.json`,
      { headers: { referer: `https://lobste.rs/s/${match.externalId}` } },
    )
    const raw: RawExternalCommentInput[] = list(payload.comments).map((item) => {
      const row = record(item)
      const shortId = text(row.short_id) || text(row.id)
      return {
        externalId: shortId || undefined,
        author: text(row.user) || text(row.username),
        body: text(row.comment_plain) || text(row.comment),
        publishedAt: (row.created_at ?? null) as RawExternalCommentInput['publishedAt'],
        likeCount: count(row.score),
        depth: Math.min(2, count(row.depth ?? row.indent_level)),
        url: `https://lobste.rs/c/${shortId}`,
      }
    })
    return finalizeCommentSource({
      provider: LOBSTERS_COMMENT_PROVIDER,
      raw,
      runtime,
      target,
      sourceUrl: `https://lobste.rs/s/${match.externalId}`,
    })
  },
}

function flattenDevtoChildren(
  rows: unknown[],
  depth: number,
  parentId: string | undefined,
  out: RawExternalCommentInput[],
): void {
  for (const item of rows) {
    const row = record(item)
    const user = record(row.user)
    const id = text(row.id_code) || text(row.id)
    const body = text(row.body_html) || text(row.body)
    if (body) {
      out.push({
        externalId: id || undefined,
        parentId,
        author: text(user.name) || text(row.username),
        body,
        publishedAt: (row.created_at ?? null) as RawExternalCommentInput['publishedAt'],
        likeCount: count(row.positive_reactions_count ?? row.reactions),
        replyCount: list(row.children).length,
        depth,
      })
    }
    const children = list(row.children)
    if (children.length > 0) {
      flattenDevtoChildren(children, Math.min(depth + 1, 2), id || parentId, out)
    }
  }
}

export const DEVTO_COMMENT_PROVIDER: CommentProvider = {
  id: 'devto',
  label: 'DEV.to',
  networkTier: 'global',
  match(target) {
    const url = parseUrl(target.url)
    if (!platformIs(target, 'devto') && !hostMatches(url, 'dev.to')) return null
    const fromExt = text(target.externalItemId)
    const fromPath = url ? url.pathname.match(/-([A-Za-z0-9]{2,20})\/?$/)?.[1] ?? '' : ''
    const id = /^[A-Za-z0-9]{2,20}$/.test(fromExt) ? fromExt : fromPath
    return id ? { externalId: id } : null
  },
  async fetchComments(match, runtime, target) {
    const payload = await runtime.http.requestJson<unknown>(
      `https://dev.to/api/comments?a_id=${encodeURIComponent(match.externalId)}`,
      { headers: { referer: 'https://dev.to/' } },
    )
    const raw: RawExternalCommentInput[] = []
    flattenDevtoChildren(list(payload), 0, undefined, raw)
    return finalizeCommentSource({
      provider: DEVTO_COMMENT_PROVIDER,
      raw,
      runtime,
      target,
    })
  },
}

const LEMMY_KNOWN_HOSTS = new Set([
  'lemmy.world',
  'lemmy.ml',
  'feddit.org',
  'feddit.uk',
  'sh.itjust.works',
  'programming.dev',
  'lemmy.dbzer0.com',
])

function isLemmyHost(url: URL | null): boolean {
  if (!url) return false
  const host = url.hostname.toLowerCase()
  if (LEMMY_KNOWN_HOSTS.has(host)) return true
  return host.includes('lemmy') || host.startsWith('feddit.')
}

export const LEMMY_COMMENT_PROVIDER: CommentProvider = {
  id: 'lemmy',
  label: 'Lemmy',
  networkTier: 'global',
  match(target) {
    const url = parseUrl(target.url)
    if (!platformIs(target, 'lemmy') && !isLemmyHost(url)) return null
    const fromPath = url ? url.pathname.match(/^\/post\/(\d+)/)?.[1] ?? '' : ''
    const id = digits(target.externalItemId) || fromPath
    if (!id || !url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return null
    return { externalId: id, baseUrl: url.origin }
  },
  async fetchComments(match, runtime, target) {
    const origin = match.baseUrl || parseUrl(target.url)?.origin
    if (!origin) {
      throw new CommentNoticeError('invalid_target', 'Lemmy 实例地址无效', 'error')
    }
    const payload = await runtime.http.requestJson<Row>(
      `${origin}/api/v3/comment/list?post_id=${encodeURIComponent(match.externalId)}&sort=Top&max_depth=3&limit=50`,
      { headers: { referer: target.url ?? origin } },
    )
    const raw: RawExternalCommentInput[] = list(payload.comments).map((item) => {
      const row = record(item)
      const comment = record(row.comment)
      const creator = record(row.creator)
      const counts = record(row.counts)
      const commentId = text(comment.id)
      const path = text(comment.path)
      const parts = path ? path.split('.').filter((part) => part && part !== '0') : []
      const depth = Math.max(0, Math.min(2, parts.length - 1))
      const parentCandidate = parts.length >= 2 ? parts[parts.length - 2] : ''
      return {
        externalId: commentId || undefined,
        parentId: parentCandidate && parentCandidate !== commentId ? parentCandidate : undefined,
        author: text(creator.display_name) || text(creator.name),
        body: text(comment.content),
        publishedAt: (comment.published ?? null) as RawExternalCommentInput['publishedAt'],
        likeCount: count(counts.score ?? comment.score),
        replyCount: count(counts.child_count),
        depth,
        url: commentId ? `${origin}/comment/${commentId}` : target.url,
      }
    })
    return finalizeCommentSource({
      provider: LEMMY_COMMENT_PROVIDER,
      raw,
      runtime,
      target,
      sourceUrl: target.url,
    })
  },
}

export const GITHUB_COMMENT_PROVIDER: CommentProvider = {
  id: 'github',
  label: 'GitHub Issues',
  networkTier: 'standard',
  match(target) {
    const url = parseUrl(target.url)
    if (url && hostMatches(url, 'github.com')) {
      const parts = url.pathname.split('/').filter(Boolean)
      if (parts.length >= 4 && parts[2] === 'issues' && /^\d+$/.test(parts[3])) {
        const owner = parts[0]
        const repo = parts[1]
        if (/^[A-Za-z0-9_.-]+$/.test(owner) && /^[A-Za-z0-9_.-]+$/.test(repo)) {
          return { externalId: `${owner}/${repo}#${parts[3]}`, baseUrl: `https://github.com/${owner}/${repo}` }
        }
      }
    }
    if (platformIs(target, 'github')) {
      const match = text(target.externalItemId).match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#(\d+)$/)
      if (match) {
        return { externalId: `${match[1]}/${match[2]}#${match[3]}`, baseUrl: `https://github.com/${match[1]}/${match[2]}` }
      }
    }
    return null
  },
  async fetchComments(match, runtime, target) {
    const matchParts = match.externalId.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#(\d+)$/)
    if (!matchParts) {
      throw new CommentNoticeError('invalid_target', 'GitHub Issue 地址无效', 'error')
    }
    const [, owner, repo, number] = matchParts
    const headers: Record<string, string> = {
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      referer: `https://github.com/${owner}/${repo}`,
    }
    if (runtime.githubToken) {
      headers.authorization = `Bearer ${runtime.githubToken}`
    }
    try {
      const payload = await runtime.http.requestJson<unknown>(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${number}/comments?per_page=50`,
        { headers },
      )
      if (!Array.isArray(payload)) {
        throw new Error('GitHub Issues 评论响应格式无效')
      }
      const raw: RawExternalCommentInput[] = payload.map((item) => {
        const row = record(item)
        const user = record(row.user)
        const reactions = record(row.reactions)
        return {
          externalId: text(row.id) || undefined,
          author: text(user.login),
          body: text(row.body),
          publishedAt: (row.created_at ?? null) as RawExternalCommentInput['publishedAt'],
          likeCount: count(reactions.total_count),
          depth: 0,
          url: sanitizeHttpUrl(text(row.html_url)),
        }
      })
      return finalizeCommentSource({
        provider: GITHUB_COMMENT_PROVIDER,
        raw,
        runtime,
        target,
        sourceUrl: `https://github.com/${owner}/${repo}/issues/${number}`,
      })
    } catch (error) {
      if (error instanceof CommentHttpError) {
        if (error.status === 404 || error.status === 410) {
          return finalizeCommentSource({
            provider: GITHUB_COMMENT_PROVIDER,
            raw: [],
            runtime,
            target,
            sourceUrl: `https://github.com/${owner}/${repo}/issues/${number}`,
          })
        }
        if (error.status === 403 || error.status === 429) {
          throw new CommentNoticeError(
            'rate_limited',
            'GitHub API 访问受限或触发速率限制，已诚实降级 · 请稍后重试',
            'rate_limited',
          )
        }
        if (error.status === 401) {
          throw new Error('GitHub API 鉴权失败（匿名公开读取或本地 GitHub PAT 均未通过）')
        }
        throw new Error(`GitHub Issues 评论接口返回状态 ${error.status}`)
      }
      if (error instanceof CommentNoticeError) throw error
      throw new Error('GitHub Issues 评论拉取失败')
    }
  },
}

function commentRssFeedKey(feedUrl: string): string {
  return createHash('sha1').update(feedUrl.trim()).digest('hex').slice(0, 12)
}

export const COMMENT_RSS_PROVIDER: CommentProvider = {
  id: 'commentrss',
  label: '评论 RSS',
  networkTier: 'standard',
  match(target) {
    const feedUrl = String(target.commentRssUrl ?? '').trim()
    if (!feedUrl || !isSafePublicCommentRssUrl(feedUrl)) return null
    return { externalId: `commentrss:${commentRssFeedKey(feedUrl)}`, baseUrl: feedUrl }
  },
  async fetchComments(match, runtime, target) {
    const feedUrl = match.baseUrl || String(target.commentRssUrl ?? '').trim()
    const feedKey = commentRssFeedKey(feedUrl)
    const response = await runtime.http.requestText(feedUrl, {
      headers: {
        accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.8',
      },
    })
    let entries: ReturnType<typeof parseFeedXml>
    try {
      entries = parseFeedXml(response.text)
    } catch {
      throw new Error('评论 RSS 解析失败')
    }
    const nowMs = runtime.now()
    const raw: RawExternalCommentInput[] = entries.map((entry) => {
      const fallbackKey = entry.url || `${entry.title}|${entry.publishedAt ?? ''}`
      return {
        externalId: entry.id ? `${feedKey}:${entry.id}` : fallbackKey ? `${feedKey}:${fallbackKey}` : undefined,
        author: entry.author,
        body: entry.contentHtml || entry.excerpt || entry.title,
        publishedAt: parseCommentTimestamp(entry.publishedAt, nowMs) ?? null,
        likeCount: 0,
        replyCount: 0,
        depth: 0,
        url: sanitizeHttpUrl(entry.url),
      }
    })
    const result = finalizeCommentSource({
      provider: COMMENT_RSS_PROVIDER,
      raw,
      runtime,
      target,
      sourceUrl: feedUrl,
    })
    return { ...result, platformLabel: '评论 RSS', sourceLabel: target.sourceLabel ?? result.sourceLabel }
  },
}

export const GLOBAL_COMMENT_PROVIDERS: readonly CommentProvider[] = [
  HACKERNEWS_COMMENT_PROVIDER,
  LOBSTERS_COMMENT_PROVIDER,
  DEVTO_COMMENT_PROVIDER,
  LEMMY_COMMENT_PROVIDER,
  GITHUB_COMMENT_PROVIDER,
  COMMENT_RSS_PROVIDER,
]
