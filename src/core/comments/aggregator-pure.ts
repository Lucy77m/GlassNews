import type {
  ArticleCommentsRequest,
  ArticleCommentsResult,
  CommentNoticeCode,
  CommentSourceResult,
  ExternalComment,
  TopicDiscussionsRequest,
  TopicDiscussionsResult,
} from '../../contracts/r22'
import type { FetchLike } from '../http-fetch'
import {
  buildCommentCacheKey,
  createSingleFlight,
  normalizeCommentTargetUrl,
  type CommentCacheAdapter,
} from './cache-pure'
import {
  CommentHttpError,
  createCommentHttpClient,
  type CommentFetchTextImpl,
} from './fetcher'
import { CN_COMMENT_PROVIDERS } from './providers-cn'
import { GLOBAL_COMMENT_PROVIDERS, searchHackerNewsDiscussions } from './providers-global'
import { assertSafePublicCommentUrl, sanitizeCommentThread } from './sanitize'
import {
  buildLoginWallSourceResult,
  CommentNoticeError,
  detectLoginWallPlatform,
  LOGIN_WALL_MESSAGE,
  type CommentArticleTarget,
  type CommentHttpClient,
  type CommentProvider,
  type CommentProviderMatch,
  type CommentProviderRuntime,
} from './types'

export const PUBLIC_COMMENT_PROVIDERS: readonly CommentProvider[] = [
  ...CN_COMMENT_PROVIDERS,
  ...GLOBAL_COMMENT_PROVIDERS,
]

const DEFAULT_MAX_SIBLING_SOURCES = 8
const MAX_CONCURRENT_PROVIDER_TASKS = 4

export interface CommentSourceRecord {
  id: string
  url: string
  platform: string
  sourceLabel: string
  externalItemId: string
  commentRssUrl: string
  title: string
}

export interface CommentSourceStoreAdapter {
  loadArticleSource?(request: ArticleCommentsRequest): Promise<CommentSourceRecord | null> | CommentSourceRecord | null
  loadSiblingSources?(sourceId: string, primaryUrl: string, limit: number): Promise<CommentSourceRecord[]> | CommentSourceRecord[]
  loadTopicInfo?(topicId: string): Promise<{ exists: boolean; headline: string }> | { exists: boolean; headline: string }
  loadTopicSources?(topicId: string): Promise<CommentSourceRecord[]> | CommentSourceRecord[]
}

export interface CommentsAggregatorPureOptions {
  fetchImpl?: FetchLike
  fetchTextImpl?: CommentFetchTextImpl
  http?: CommentHttpClient
  cache?: CommentCacheAdapter
  sourceStore?: CommentSourceStoreAdapter
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  getGithubToken?: () => string | undefined
  minDomainIntervalMs?: number
  maxSiblingSources?: number
}

interface CommentTask {
  provider: CommentProvider
  match: CommentProviderMatch
  target: CommentArticleTarget
  role: 'primary' | 'sibling' | 'search'
}

const articleFlights = createSingleFlight<ArticleCommentsResult>()
const topicFlights = createSingleFlight<TopicDiscussionsResult>()

function bounded(value: unknown, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen)
}

function sourceToTarget(source: CommentSourceRecord, fallbackTitle = ''): CommentArticleTarget {
  return {
    url: source.url,
    ...(source.title || fallbackTitle ? { title: source.title || fallbackTitle } : {}),
    ...(source.platform ? { platform: source.platform } : {}),
    ...(source.externalItemId ? { externalItemId: source.externalItemId } : {}),
    ...(source.commentRssUrl ? { commentRssUrl: source.commentRssUrl } : {}),
    ...(source.sourceLabel ? { sourceLabel: source.sourceLabel } : {}),
  }
}

function createRuntime(options: CommentsAggregatorPureOptions): CommentProviderRuntime {
  const now = options.now ?? (() => Date.now())
  const http =
    options.http ??
    createCommentHttpClient({
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.fetchTextImpl ? { fetchTextImpl: options.fetchTextImpl } : {}),
      now,
      ...(options.sleep ? { sleep: options.sleep } : {}),
      ...(options.minDomainIntervalMs !== undefined
        ? { minDomainIntervalMs: options.minDomainIntervalMs }
        : {}),
    })
  let token = ''
  try {
    token = String(options.getGithubToken?.() ?? '').trim()
  } catch {
    token = ''
  }
  return {
    http,
    now,
    ...(token ? { githubToken: token } : {}),
  }
}

/** 错误信息硬脱敏：绝不回显 GitHub PAT、Bearer Token 等凭据。 */
export function sanitizeCommentErrorMessage(error: unknown, secrets: string[] = []): string {
  let message = error instanceof Error ? error.message : String(error ?? '')
  for (const secret of secrets) {
    if (secret && secret.length >= 4) {
      message = message.split(secret).join('[REDACTED]')
    }
  }
  message = message
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{8,})\b/g, '[REDACTED]')
    .replace(/\b(github_pat_[A-Za-z0-9_]{8,})\b/g, '[REDACTED]')
  return message.slice(0, 200)
}

function buildSourceErrorResult(
  provider: Pick<CommentProvider, 'id' | 'label'>,
  target: CommentArticleTarget,
  nowMs: number,
  role: 'primary' | 'sibling' | 'search',
  error: unknown,
  secrets: string[],
): CommentSourceResult {
  const base = {
    platform: provider.id,
    platformLabel: provider.label,
    sourceUrl: target.url,
    ...(target.sourceLabel ? { sourceLabel: target.sourceLabel } : {}),
    role,
    comments: [] as ExternalComment[],
    totalCount: 0,
    truncated: false,
    fromCache: false,
    fetchedAt: new Date(nowMs).toISOString(),
  }
  if (error instanceof CommentNoticeError) {
    return {
      ...base,
      status: error.status,
      noticeCode: error.noticeCode,
      noticeMessage: error.noticeMessage,
      error: sanitizeCommentErrorMessage(error, secrets),
    }
  }
  if (error instanceof CommentHttpError && (error.status === 429 || error.status === 403)) {
    return {
      ...base,
      status: 'rate_limited',
      noticeCode: 'rate_limited',
      noticeMessage: '评论接口触发限流或访问受限，请稍后重试 · GlassNews 不做账号或风控绕过',
      error: sanitizeCommentErrorMessage(error, secrets),
    }
  }
  return {
    ...base,
    status: 'error',
    noticeCode: 'fetch_failed',
    noticeMessage: '评论拉取失败，已诚实降级，请稍后重试',
    error: sanitizeCommentErrorMessage(error, secrets),
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  const runners = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await worker(items[index])
    }
  })
  await Promise.all(runners)
  return results
}

function collectComments(sources: CommentSourceResult[], extra: CommentSourceResult[]): ExternalComment[] {
  const seen = new Set<string>()
  const combined: ExternalComment[] = []
  for (const source of [...sources, ...extra]) {
    for (const comment of source.comments) {
      if (seen.has(comment.id)) continue
      seen.add(comment.id)
      combined.push(comment)
    }
  }
  return combined
}

function resanitizeCombinedComments(comments: ExternalComment[], nowMs: number): ExternalComment[] {
  if (comments.length === 0) return comments
  const byPlatform = new Map<string, ExternalComment[]>()
  for (const comment of comments) {
    const group = byPlatform.get(comment.platform) ?? []
    group.push(comment)
    byPlatform.set(comment.platform, group)
  }
  const safe: ExternalComment[] = []
  const seen = new Set<string>()
  for (const group of byPlatform.values()) {
    const first = group[0]
    const platformPrefix = `${first.platform}:`
    const sanitized = sanitizeCommentThread(
      group.map((comment) => ({
        externalId: comment.externalId,
        parentId:
          comment.parentId && comment.parentId.startsWith(platformPrefix)
            ? comment.parentId.slice(platformPrefix.length)
            : comment.parentId,
        author: comment.author,
        authorUrl: comment.authorUrl,
        body: comment.body,
        publishedAt: comment.publishedAt,
        likeCount: comment.likeCount,
        replyCount: comment.replyCount,
        depth: comment.depth,
        url: comment.url,
      })),
      { platform: first.platform, platformLabel: first.platformLabel, nowMs },
    )
    for (const comment of sanitized.comments) {
      if (seen.has(comment.id)) continue
      seen.add(comment.id)
      safe.push(comment)
    }
  }
  return safe
}

async function executeTask(
  task: CommentTask,
  runtime: CommentProviderRuntime,
  secrets: string[],
): Promise<CommentSourceResult> {
  const nowMs = runtime.now()
  try {
    const result = await task.provider.fetchComments(task.match, runtime, task.target)
    return {
      ...result,
      role: task.role,
      ...(task.target.sourceLabel ? { sourceLabel: task.target.sourceLabel } : {}),
    }
  } catch (error) {
    return buildSourceErrorResult(task.provider, task.target, nowMs, task.role, error, secrets)
  }
}

async function runHackerNewsSearch(
  query: string,
  runtime: CommentProviderRuntime,
  target: { url?: string; sourceLabel?: string },
): Promise<CommentSourceResult> {
  const nowMs = runtime.now()
  try {
    return await searchHackerNewsDiscussions(query, runtime, nowMs, target)
  } catch (error) {
    return buildSourceErrorResult(
      { id: 'hackernews', label: 'Hacker News' },
      { url: target.url ?? '', ...(target.sourceLabel ? { sourceLabel: target.sourceLabel } : {}) },
      nowMs,
      'search',
      error,
      runtime.githubToken ? [runtime.githubToken] : [],
    )
  }
}

interface NoticeSummary {
  noticeCode?: CommentNoticeCode
  noticeMessage?: string
}

function deriveNotice(
  sources: CommentSourceResult[],
  totalCount: number,
  noMatchMessage: string,
): NoticeSummary {
  if (totalCount > 0) return {}
  const loginWall = sources.find((source) => source.status === 'login_wall')
  if (loginWall) {
    return { noticeCode: 'login_wall', noticeMessage: loginWall.noticeMessage ?? LOGIN_WALL_MESSAGE }
  }
  const risk = sources.find((source) => source.status === 'risk_control')
  if (risk) return { noticeCode: 'risk_control', noticeMessage: risk.noticeMessage }
  const limited = sources.find((source) => source.status === 'rate_limited')
  if (limited) return { noticeCode: 'rate_limited', noticeMessage: limited.noticeMessage }
  if (sources.length > 0 && sources.every((source) => source.status === 'error')) {
    return {
      noticeCode: 'fetch_failed',
      noticeMessage: '公开评论接口暂不可用，已诚实降级，请稍后重试',
    }
  }
  if (sources.length === 0) {
    return { noticeCode: 'no_comments', noticeMessage: noMatchMessage }
  }
  return { noticeCode: 'no_comments', noticeMessage: '该内容暂无公开评论' }
}

function markArticleCached(payload: ArticleCommentsResult): ArticleCommentsResult {
  return {
    ...payload,
    fromCache: true,
    sources: payload.sources.map((source) => ({ ...source, fromCache: true })),
    ...(payload.hackerNewsSearch
      ? { hackerNewsSearch: { ...payload.hackerNewsSearch, fromCache: true } }
      : {}),
  }
}

function markTopicCached(payload: TopicDiscussionsResult): TopicDiscussionsResult {
  return {
    ...payload,
    fromCache: true,
    sources: payload.sources.map((source) => ({ ...source, fromCache: true })),
    ...(payload.hackerNewsSearch
      ? { hackerNewsSearch: { ...payload.hackerNewsSearch, fromCache: true } }
      : {}),
  }
}

export function mapProvidersForTarget(
  target: CommentArticleTarget,
): { provider: CommentProvider; match: CommentProviderMatch } | null {
  for (const provider of PUBLIC_COMMENT_PROVIDERS) {
    try {
      const match = provider.match(target)
      if (match) return { provider, match }
    } catch {
      /* 单个 provider matcher 异常不影响其它 provider */
    }
  }
  return null
}

function validPublicUrl(raw: string): boolean {
  try {
    assertSafePublicCommentUrl(raw)
    return true
  } catch {
    return false
  }
}

/**
 * 纯 TS 文章外部公开评论聚合器（L1 12 路 + L2 兄弟源 + 可选 HN 反查 + L3 登录墙诚实降级）。
 */
export async function fetchArticleCommentsPure(
  rawRequest: ArticleCommentsRequest,
  options: CommentsAggregatorPureOptions = {},
): Promise<ArticleCommentsResult> {
  const now = options.now ?? (() => Date.now())
  const request = (rawRequest ?? {}) as Partial<ArticleCommentsRequest>
  const rawUrl = String(request.url ?? '').trim()
  const title = bounded(request.title, 240)
  const allowLiveFetch = request.allowLiveFetch !== false
  const forceRefresh = request.forceRefresh === true
  const searchHn = request.searchHackerNews === true

  let safeUrl: URL
  try {
    safeUrl = assertSafePublicCommentUrl(rawUrl)
  } catch (error) {
    return {
      ok: false,
      scope: 'article',
      targetId: rawUrl.slice(0, 2048),
      url: rawUrl,
      title,
      sources: [],
      comments: [],
      totalCount: 0,
      fromCache: false,
      fetchedAt: new Date(now()).toISOString(),
      noticeCode: 'invalid_target',
      noticeMessage: '文章地址无效或不是可公开访问的 http/https 地址，无法查询外部评论',
      error: sanitizeCommentErrorMessage(error),
    }
  }

  const normalizedUrl = normalizeCommentTargetUrl(safeUrl)
  const targetId = searchHn ? `${normalizedUrl}|hn-search` : normalizedUrl
  const cacheKey = buildCommentCacheKey('article', targetId)

  if (!forceRefresh && options.cache) {
    const cached = await options.cache.read<ArticleCommentsResult>(cacheKey, now())
    if (cached) return markArticleCached(cached.payload)
  }
  if (!allowLiveFetch) {
    return {
      ok: false,
      scope: 'article',
      targetId: normalizedUrl,
      url: safeUrl.toString(),
      title,
      sources: [],
      comments: [],
      totalCount: 0,
      fromCache: false,
      fetchedAt: new Date(now()).toISOString(),
      noticeCode: 'cache_miss',
      noticeMessage: '本地暂无该文章的评论缓存；请显式允许实时拉取（应用内点击刷新）',
      error: 'cache_miss',
    }
  }

  const flightKey = `article:${cacheKey}:${forceRefresh ? 'force' : 'auto'}`
  return articleFlights.run(flightKey, async () => {
    const runtime = createRuntime(options)
    const secrets = runtime.githubToken ? [runtime.githubToken] : []
    const sourceRow = options.sourceStore?.loadArticleSource
      ? await options.sourceStore.loadArticleSource(request as ArticleCommentsRequest)
      : null
    const target: CommentArticleTarget = {
      url: bounded(request.url, 2048) || sourceRow?.url || safeUrl.toString(),
      ...(bounded(request.title, 240) || sourceRow?.title || title
        ? { title: bounded(request.title, 240) || sourceRow?.title || title }
        : {}),
      platform: bounded(request.platform, 40) || sourceRow?.platform || undefined,
      externalItemId:
        bounded(request.externalItemId, 200) || sourceRow?.externalItemId || undefined,
      commentRssUrl:
        bounded(request.commentRssUrl, 2048) || sourceRow?.commentRssUrl || undefined,
      sourceLabel:
        bounded(request.sourceLabel, 120) || sourceRow?.sourceLabel || undefined,
    }

    const loginPlatform = detectLoginWallPlatform({
      url: target.url,
      platform: target.platform,
    })
    if (loginPlatform) {
      const loginSource = buildLoginWallSourceResult(
        { url: target.url, sourceLabel: target.sourceLabel },
        loginPlatform,
        runtime.now(),
        'primary',
      )
      const result: ArticleCommentsResult = {
        ok: true,
        scope: 'article',
        targetId: normalizedUrl,
        url: safeUrl.toString(),
        title: target.title ?? title,
        sources: [loginSource],
        comments: [],
        totalCount: 0,
        fromCache: false,
        fetchedAt: new Date(runtime.now()).toISOString(),
        noticeCode: 'login_wall',
        noticeMessage: LOGIN_WALL_MESSAGE,
        loginWall: true,
      }
      if (options.cache) {
        await options.cache.write({
          cacheKey,
          scopeKind: 'article',
          targetId,
          payload: result,
          commentCount: 0,
          nowMs: runtime.now(),
        })
      }
      return result
    }

    const tasks: CommentTask[] = []
    const matched = mapProvidersForTarget(target)
    if (matched) {
      tasks.push({
        provider: matched.provider,
        match: matched.match,
        target,
        role: 'primary',
      })
    }

    if (sourceRow?.id && options.sourceStore?.loadSiblingSources) {
      const maxSiblings = Math.max(
        0,
        options.maxSiblingSources ?? DEFAULT_MAX_SIBLING_SOURCES,
      )
      const siblingSeen = new Set<string>(
        matched ? [`${matched.provider.id}|${matched.match.externalId}`] : [],
      )
      const siblings = await options.sourceStore.loadSiblingSources(sourceRow.id, target.url, maxSiblings)
      for (const sibling of siblings) {
        const siblingTarget = sourceToTarget(sibling, target.title ?? '')
        try {
          assertSafePublicCommentUrl(siblingTarget.url)
        } catch {
          continue
        }
        if (detectLoginWallPlatform({ url: siblingTarget.url, platform: siblingTarget.platform })) {
          continue
        }
        const siblingMatch = mapProvidersForTarget(siblingTarget)
        if (!siblingMatch) continue
        const key = `${siblingMatch.provider.id}|${siblingMatch.match.externalId}`
        if (siblingSeen.has(key)) continue
        siblingSeen.add(key)
        tasks.push({
          provider: siblingMatch.provider,
          match: siblingMatch.match,
          target: siblingTarget,
          role: 'sibling',
        })
      }
    }

    const sources = await mapWithConcurrency(tasks, MAX_CONCURRENT_PROVIDER_TASKS, (task) =>
      executeTask(task, runtime, secrets),
    )

    let hackerNewsSearch: CommentSourceResult | undefined
    if (searchHn) {
      hackerNewsSearch = await runHackerNewsSearch(
        bounded(safeUrl.toString(), 500),
        runtime,
        { url: target.url, ...(target.sourceLabel ? { sourceLabel: target.sourceLabel } : {}) },
      )
    }

    const extra = hackerNewsSearch ? [hackerNewsSearch] : []
    const rawCombined = collectComments(sources, extra)
    const combined = resanitizeCombinedComments(rawCombined, runtime.now())
    const totalCount = combined.length
    const notice = deriveNotice(
      [...sources, ...extra],
      totalCount,
      '该来源未提供公开评论接口；GlassNews 不会伪造评论或绕过登录墙。',
    )
    const fetchedAt = new Date(runtime.now()).toISOString()
    const result: ArticleCommentsResult = {
      ok: true,
      scope: 'article',
      targetId: normalizedUrl,
      url: safeUrl.toString(),
      title: target.title ?? title,
      sources,
      comments: combined,
      totalCount,
      fromCache: false,
      fetchedAt,
      ...(notice.noticeCode ? { noticeCode: notice.noticeCode } : {}),
      ...(notice.noticeMessage ? { noticeMessage: notice.noticeMessage } : {}),
      ...(hackerNewsSearch ? { hackerNewsSearch } : {}),
    }
    if (options.cache) {
      await options.cache.write({
        cacheKey,
        scopeKind: 'article',
        targetId,
        payload: result,
        commentCount: totalCount,
        nowMs: runtime.now(),
      })
    }
    return result
  })
}

/**
 * 纯 TS 话题簇外部公开讨论聚合器。
 */
export async function fetchTopicDiscussionsPure(
  rawRequest: TopicDiscussionsRequest,
  options: CommentsAggregatorPureOptions = {},
): Promise<TopicDiscussionsResult> {
  const now = options.now ?? (() => Date.now())
  const request = (rawRequest ?? {}) as Partial<TopicDiscussionsRequest>
  const topicId = bounded(request.topicId, 160)
  const allowLiveFetch = request.allowLiveFetch !== false
  const forceRefresh = request.forceRefresh === true
  const searchHn = request.searchHackerNews === true

  if (!topicId) {
    return {
      ok: false,
      scope: 'topic',
      topicId: '',
      headline: '',
      sources: [],
      comments: [],
      totalCount: 0,
      fromCache: false,
      fetchedAt: new Date(now()).toISOString(),
      noticeCode: 'invalid_target',
      noticeMessage: '话题 ID 无效',
      error: 'invalid_target',
    }
  }

  let headline = ''
  if (options.sourceStore?.loadTopicInfo) {
    const info = await options.sourceStore.loadTopicInfo(topicId)
    if (!info.exists) {
      return {
        ok: false,
        scope: 'topic',
        topicId,
        headline: '',
        sources: [],
        comments: [],
        totalCount: 0,
        fromCache: false,
        fetchedAt: new Date(now()).toISOString(),
        noticeCode: 'invalid_target',
        noticeMessage: '议题不存在或已被清理',
        error: 'invalid_target',
      }
    }
    headline = bounded(info.headline, 240)
  }

  const targetId = searchHn ? `${topicId}|hn-search` : topicId
  const cacheKey = buildCommentCacheKey('topic', targetId)

  if (!forceRefresh && options.cache) {
    const cached = await options.cache.read<TopicDiscussionsResult>(cacheKey, now())
    if (cached) return markTopicCached(cached.payload)
  }
  if (!allowLiveFetch) {
    return {
      ok: false,
      scope: 'topic',
      topicId,
      headline,
      sources: [],
      comments: [],
      totalCount: 0,
      fromCache: false,
      fetchedAt: new Date(now()).toISOString(),
      noticeCode: 'cache_miss',
      noticeMessage: '本地暂无该议题的评论缓存；请显式允许实时拉取（应用内点击刷新）',
      error: 'cache_miss',
    }
  }

  const flightKey = `topic:${cacheKey}:${forceRefresh ? 'force' : 'auto'}`
  return topicFlights.run(flightKey, async () => {
    const runtime = createRuntime(options)
    const secrets = runtime.githubToken ? [runtime.githubToken] : []
    const sourceRows = options.sourceStore?.loadTopicSources
      ? await options.sourceStore.loadTopicSources(topicId)
      : []
    const sources: CommentSourceResult[] = []
    const tasks: CommentTask[] = []
    const seen = new Set<string>()
    let firstSearchTarget: { url?: string; sourceLabel?: string } = {}

    for (const source of sourceRows) {
      if (!validPublicUrl(source.url)) continue
      const target = sourceToTarget(source, headline)
      const loginPlatform = detectLoginWallPlatform({ url: target.url, platform: target.platform })
      if (loginPlatform) {
        const key = `login:${loginPlatform.id}|${target.url}`
        if (seen.has(key)) continue
        seen.add(key)
        const loginSource = buildLoginWallSourceResult(
          { url: target.url, sourceLabel: target.sourceLabel },
          loginPlatform,
          runtime.now(),
          'primary',
        )
        sources.push(loginSource)
        continue
      }
      const match = mapProvidersForTarget(target)
      if (!match) continue
      const key = `${match.provider.id}|${match.match.externalId}`
      if (seen.has(key)) continue
      seen.add(key)
      if (!firstSearchTarget.url) {
        firstSearchTarget = {
          url: target.url,
          ...(target.sourceLabel ? { sourceLabel: target.sourceLabel } : {}),
        }
      }
      tasks.push({ provider: match.provider, match: match.match, target, role: 'primary' })
    }

    const liveResults = await mapWithConcurrency(tasks, MAX_CONCURRENT_PROVIDER_TASKS, (task) =>
      executeTask(task, runtime, secrets),
    )
    const allSources = [...sources, ...liveResults]

    let hackerNewsSearch: CommentSourceResult | undefined
    if (searchHn) {
      const query = bounded(firstSearchTarget.url || headline || topicId, 500)
      hackerNewsSearch = await runHackerNewsSearch(query, runtime, {
        ...(firstSearchTarget.url ? { url: firstSearchTarget.url } : {}),
        ...(firstSearchTarget.sourceLabel ? { sourceLabel: firstSearchTarget.sourceLabel } : {}),
      })
    }

    const extra = hackerNewsSearch ? [hackerNewsSearch] : []
    const rawCombined = collectComments(allSources, extra)
    const combined = resanitizeCombinedComments(rawCombined, runtime.now())
    const totalCount = combined.length
    const notice = deriveNotice(
      [...allSources, ...extra],
      totalCount,
      '该议题暂无可公开获取的网友评论；GlassNews 不会伪造评论或绕过登录墙。',
    )
    const hasLoginWall = allSources.some((source) => source.status === 'login_wall')
    const result: TopicDiscussionsResult = {
      ok: true,
      scope: 'topic',
      topicId,
      headline,
      sources: allSources,
      comments: combined,
      totalCount,
      fromCache: false,
      fetchedAt: new Date(runtime.now()).toISOString(),
      ...(notice.noticeCode ? { noticeCode: notice.noticeCode } : {}),
      ...(notice.noticeMessage ? { noticeMessage: notice.noticeMessage } : {}),
      ...(hasLoginWall || notice.noticeCode === 'login_wall' ? { loginWall: true } : {}),
      ...(hackerNewsSearch ? { hackerNewsSearch } : {}),
    }
    if (options.cache) {
      await options.cache.write({
        cacheKey,
        scopeKind: 'topic',
        targetId,
        payload: result,
        commentCount: totalCount,
        nowMs: runtime.now(),
      })
    }
    return result
  })
}
