import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type {
  ArticleCommentsRequest,
  ArticleCommentsResult,
  CommentSourceResult,
  TopicDiscussionsRequest,
  TopicDiscussionsResult,
} from '../../../src/contracts/r22'
import {
  SOURCE_DIRECTORY,
  filterSourceDirectory,
  type SourceCapability,
  type SourceDirectoryFilters,
  type SourceDirectoryLanguage,
} from '../../../src/contracts/desktop-source-directory'
import { fetchArticleComments, fetchTopicDiscussions } from '../../backend/comments/aggregator'
import {
  TOPIC_CATEGORIES,
  ToolFailure,
  asString,
  clampInt,
  type HandlerHost,
} from './shared'

export const PUBLIC_COMMENT_DISCLAIMER = '外部真实网友公开评论 · 均来自第三方原站公开接口，不代表本应用立场'

const SOURCE_CAPABILITIES = new Set<SourceCapability>(['comments', 'podcast', 'fulltext', 'official'])
const SOURCE_LANGUAGES = new Set<SourceDirectoryLanguage>(['zh', 'en', 'ja', 'ko'])

function openCommentsDb(host: HandlerHost): DatabaseSync | null {
  const dbPath = host.getDbPath()
  if (!existsSync(dbPath)) return null
  let db: DatabaseSync | null = null
  try {
    db = new DatabaseSync(dbPath)
    db.exec('PRAGMA busy_timeout = 5000;')
    try {
      db.exec('PRAGMA journal_mode = WAL;')
    } catch {
      // read-only media or busy writer
    }
    return db
  } catch {
    try {
      db?.close()
    } catch {
      // ignore close failures
    }
    return null
  }
}

function compactSource(source: CommentSourceResult): Record<string, unknown> {
  return {
    platform: source.platform,
    platformLabel: source.platformLabel,
    status: source.status,
    ...(source.role ? { role: source.role } : {}),
    ...(source.noticeCode ? { noticeCode: source.noticeCode } : {}),
    ...(source.noticeMessage ? { noticeMessage: source.noticeMessage } : {}),
    ...(source.sourceUrl ? { sourceUrl: source.sourceUrl } : {}),
    ...(source.sourceLabel ? { sourceLabel: source.sourceLabel } : {}),
    totalCount: source.totalCount,
    truncated: source.truncated,
    fromCache: source.fromCache,
    fetchedAt: source.fetchedAt,
    ...(source.error ? { error: source.error } : {}),
  }
}

function formatCommentsPayload(
  result: ArticleCommentsResult | TopicDiscussionsResult,
  options: { platformFilter: string; limit: number; allowLiveFetch: boolean },
): Record<string, unknown> {
  const filter = options.platformFilter.trim().toLowerCase()
  const matched = filter
    ? result.comments.filter((comment) => comment.platform.toLowerCase() === filter)
    : result.comments
  const returned = matched.slice(0, options.limit)
  const target = result.scope === 'article'
    ? { targetId: result.targetId, url: result.url, title: result.title }
    : { topicId: result.topicId, headline: result.headline }
  return {
    ok: result.ok,
    scope: result.scope,
    ...target,
    fromCache: result.fromCache,
    fetchedAt: result.fetchedAt,
    totalCount: result.totalCount,
    matchedCount: matched.length,
    returnedCount: returned.length,
    ...(result.noticeCode ? { noticeCode: result.noticeCode } : {}),
    ...(result.noticeMessage ? { noticeMessage: result.noticeMessage } : {}),
    ...(result.loginWall ? { loginWall: true } : {}),
    ...(result.error ? { error: result.error } : {}),
    cacheMode: options.allowLiveFetch ? 'live-or-cache' : 'cache-only',
    allowLiveFetch: options.allowLiveFetch,
    ...(filter ? { platformFilter: filter } : {}),
    disclaimer: PUBLIC_COMMENT_DISCLAIMER,
    sources: result.sources.map(compactSource),
    ...(result.hackerNewsSearch ? { hackerNewsSearch: compactSource(result.hackerNewsSearch) } : {}),
    comments: returned,
  }
}

function parseCommentOptions(args: Record<string, unknown>): {
  allowLiveFetch: boolean
  searchHackerNews: boolean
  platformFilter: string
  limit: number
} {
  return {
    allowLiveFetch: args.allowLiveFetch === true,
    searchHackerNews: args.searchHackerNews === true,
    platformFilter: asString(args.platform).trim().slice(0, 40),
    limit: clampInt(args.limit, 50, 1, 120),
  }
}

function missingDbArticleResult(url: string, nowMs: number): ArticleCommentsResult {
  return {
    ok: false,
    scope: 'article',
    targetId: url,
    url,
    title: '',
    sources: [],
    comments: [],
    totalCount: 0,
    fromCache: false,
    fetchedAt: new Date(nowMs).toISOString(),
    noticeCode: 'cache_miss',
    noticeMessage: '本机尚未初始化 GlassNews 本地数据库，暂无评论缓存。',
    error: 'cache_miss',
  }
}

function missingDbTopicResult(topicId: string, nowMs: number): TopicDiscussionsResult {
  return {
    ok: false,
    scope: 'topic',
    topicId,
    headline: '',
    sources: [],
    comments: [],
    totalCount: 0,
    fromCache: false,
    fetchedAt: new Date(nowMs).toISOString(),
    noticeCode: 'cache_miss',
    noticeMessage: '本机尚未初始化 GlassNews 本地数据库，暂无评论缓存。',
    error: 'cache_miss',
  }
}

export async function getArticleCommentsRead(
  host: HandlerHost,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const url = asString(args.url).trim().slice(0, 2048)
  if (!url) throw new ToolFailure('INVALID_ARGUMENT', 'url 必填。')
  const options = parseCommentOptions(args)
  const db = openCommentsDb(host)
  if (!db) {
    if (options.allowLiveFetch) {
      throw new ToolFailure('NOT_FOUND', '本机尚未初始化 GlassNews 本地数据库；请先运行桌面端完成一次同步后再实时拉取评论。')
    }
    return formatCommentsPayload(missingDbArticleResult(url, host.nowMs()), options)
  }
  try {
    const request: ArticleCommentsRequest = {
      url,
      allowLiveFetch: options.allowLiveFetch,
      ...(options.searchHackerNews ? { searchHackerNews: true } : {}),
    }
    const result = await fetchArticleComments(db, request, {
      ...(host.options.fetchImpl ? { fetchImpl: host.options.fetchImpl } : {}),
      now: () => host.nowMs(),
    })
    return formatCommentsPayload(result, options)
  } finally {
    try {
      db.close()
    } catch {
      // ignore close failures
    }
  }
}

export async function getTopicDiscussionsRead(
  host: HandlerHost,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const topicId = asString(args.topicId).trim().slice(0, 160)
  if (!topicId) throw new ToolFailure('INVALID_ARGUMENT', 'topicId 必填。')
  const options = parseCommentOptions(args)
  const db = openCommentsDb(host)
  if (!db) {
    if (options.allowLiveFetch) {
      throw new ToolFailure('NOT_FOUND', '本机尚未初始化 GlassNews 本地数据库；请先运行桌面端完成一次同步后再实时拉取评论。')
    }
    return formatCommentsPayload(missingDbTopicResult(topicId, host.nowMs()), options)
  }
  try {
    const request: TopicDiscussionsRequest = {
      topicId,
      allowLiveFetch: options.allowLiveFetch,
      ...(options.searchHackerNews ? { searchHackerNews: true } : {}),
    }
    const result = await fetchTopicDiscussions(db, request, {
      ...(host.options.fetchImpl ? { fetchImpl: host.options.fetchImpl } : {}),
      now: () => host.nowMs(),
    })
    return formatCommentsPayload(result, options)
  } finally {
    try {
      db.close()
    } catch {
      // ignore close failures
    }
  }
}

function parseDirectoryFilters(args: Record<string, unknown>): {
  filters: SourceDirectoryFilters
  packId: string
  limit: number
} {
  const query = asString(args.query).trim().slice(0, 120)
  const tierRaw = asString(args.tier).trim()
  if (tierRaw && tierRaw !== 'all' && tierRaw !== 'cn-direct' && tierRaw !== 'global') {
    throw new ToolFailure('INVALID_ARGUMENT', 'tier 仅支持 all / cn-direct / global。')
  }
  const categoryRaw = asString(args.category).trim()
  if (categoryRaw && categoryRaw !== 'all' && !TOPIC_CATEGORIES.has(categoryRaw)) {
    throw new ToolFailure('INVALID_ARGUMENT', 'category 参数非法。')
  }
  const capabilityRaw = asString(args.capability).trim()
  if (capabilityRaw && capabilityRaw !== 'all' && !SOURCE_CAPABILITIES.has(capabilityRaw as SourceCapability)) {
    throw new ToolFailure('INVALID_ARGUMENT', 'capability 仅支持 all / comments / podcast / fulltext / official。')
  }
  const languageRaw = asString(args.language).trim()
  if (languageRaw && languageRaw !== 'all' && !SOURCE_LANGUAGES.has(languageRaw as SourceDirectoryLanguage)) {
    throw new ToolFailure('INVALID_ARGUMENT', 'language 仅支持 all / zh / en / ja / ko。')
  }
  return {
    filters: {
      ...(query ? { query } : {}),
      tier: (tierRaw || 'all') as SourceDirectoryFilters['tier'],
      category: (categoryRaw || 'all') as SourceDirectoryFilters['category'],
      capability: (capabilityRaw || 'all') as SourceDirectoryFilters['capability'],
      language: (languageRaw || 'all') as SourceDirectoryFilters['language'],
    },
    packId: asString(args.packId).trim().slice(0, 80),
    limit: clampInt(args.limit, 100, 1, 200),
  }
}

export function browseSourceDirectoryRead(
  _host: HandlerHost,
  args: Record<string, unknown>,
): Record<string, unknown> {
  const { filters, packId, limit } = parseDirectoryFilters(args)
  const filtered = filterSourceDirectory(SOURCE_DIRECTORY, filters)
    .filter((entry) => !packId || entry.packId === packId)
  const entries = filtered.slice(0, limit)
  return {
    total: SOURCE_DIRECTORY.length,
    matched: filtered.length,
    returned: entries.length,
    truncated: filtered.length > entries.length,
    filters: {
      ...(filters.query ? { query: filters.query } : {}),
      tier: filters.tier ?? 'all',
      category: filters.category ?? 'all',
      capability: filters.capability ?? 'all',
      language: filters.language ?? 'all',
      ...(packId ? { packId } : {}),
    },
    entries,
  }
}
