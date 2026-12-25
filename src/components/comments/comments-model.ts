import type { I18nKey } from '@/i18n'
import type { ArticleCommentsRequest, ArticleCommentsResult, CommentNoticeCode, CommentPlatformId, ExternalComment, TopicDiscussionsResult } from '@/contracts/r22'
import { getR22Bridge } from '@/platform/r22-bridge'
import { compareExternalComments, type ExternalCommentSortMode } from '@/lib/comment-sort'
import type { CommentThreadNode } from './CommentThreadItem'

export type CommentsResult = ArticleCommentsResult | TopicDiscussionsResult

export type SortMode = ExternalCommentSortMode

export type PlatformFilter = 'all' | CommentPlatformId

export interface PlatformTab {
  platform: CommentPlatformId
  label: string
  count: number
}

export const NOTICE_KEYS: Record<CommentNoticeCode, I18nKey> = {
  login_wall: 'r22.comments.notice.login_wall',
  no_comments: 'r22.comments.notice.no_comments',
  risk_control: 'r22.comments.notice.risk_control',
  rate_limited: 'r22.comments.notice.rate_limited',
  fetch_failed: 'r22.comments.notice.fetch_failed',
  cache_miss: 'r22.comments.notice.cache_miss',
  invalid_target: 'r22.comments.notice.invalid_target',
}

const LOGIN_PLATFORM_KEYS: Partial<Record<CommentPlatformId, I18nKey>> = {
  weibo: 'r22.comments.loginPlatform.weibo',
  zhihu: 'r22.comments.loginPlatform.zhihu',
  douyin: 'r22.comments.loginPlatform.douyin',
  xiaohongshu: 'r22.comments.loginPlatform.xiaohongshu',
  x: 'r22.comments.loginPlatform.x',
  reddit: 'r22.comments.loginPlatform.reddit',
}

export function loginPlatformKey(platform: CommentPlatformId): I18nKey | undefined {
  return LOGIN_PLATFORM_KEYS[platform]
}

export function buildThreads(comments: ExternalComment[], sort: SortMode): CommentThreadNode[] {
  const nodes = new Map<string, CommentThreadNode>()
  for (const comment of comments) nodes.set(comment.id, { comment, replies: [] })
  const roots: CommentThreadNode[] = []
  for (const node of nodes.values()) {
    const parent = node.comment.parentId ? nodes.get(node.comment.parentId) : undefined
    if (parent && parent.comment.depth < 2) parent.replies.push(node)
    else roots.push(node)
  }
  const sortLevel = (level: CommentThreadNode[]): void => {
    level.sort((a, b) => compareExternalComments(a.comment, b.comment, sort))
    for (const node of level) sortLevel(node.replies)
  }
  sortLevel(roots)
  return roots
}

export function buildCommentPlatformTabs(comments: ExternalComment[]): PlatformTab[] {
  const map = new Map<CommentPlatformId, { label: string; count: number }>()
  for (const comment of comments) {
    const existing = map.get(comment.platform)
    if (existing) existing.count += 1
    else map.set(comment.platform, { label: comment.platformLabel, count: 1 })
  }
  return [...map.entries()]
    .map(([platform, info]) => ({ platform, label: info.label, count: info.count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
}

export interface ExternalCommentsArticleTarget {
  url: string
  title?: string
  sourceId?: string
  platform?: string
  externalItemId?: string
  commentRssUrl?: string
  sourceLabel?: string
}

function buildArticleRequest(
  article: ExternalCommentsArticleTarget | undefined,
  forceRefresh: boolean,
  searchHackerNews: boolean,
): ArticleCommentsRequest {
  const target = article ?? { url: '' }
  return {
    url: target.url,
    forceRefresh,
    searchHackerNews,
    allowLiveFetch: true,
    ...(target.title ? { title: target.title } : {}),
    ...(target.sourceId ? { sourceId: target.sourceId } : {}),
    ...(target.platform ? { platform: target.platform } : {}),
    ...(target.externalItemId ? { externalItemId: target.externalItemId } : {}),
    ...(target.commentRssUrl ? { commentRssUrl: target.commentRssUrl } : {}),
    ...(target.sourceLabel ? { sourceLabel: target.sourceLabel } : {}),
  }
}

type CommentsLoadOutcome =
  | { ok: true; result: CommentsResult }
  | { ok: false; reason: 'unavailable' | 'fetch_failed' }

export async function loadComments(
  scope: 'article' | 'topic',
  article: ExternalCommentsArticleTarget | undefined,
  topic: string,
  options: { forceRefresh: boolean; searchHackerNews: boolean },
): Promise<CommentsLoadOutcome> {
  const bridge = getR22Bridge()
  if (!bridge) return { ok: false, reason: 'unavailable' }
  try {
    const result: CommentsResult = scope === 'article'
      ? await bridge.comments.fetchArticle(buildArticleRequest(article, options.forceRefresh, options.searchHackerNews))
      : await bridge.comments.fetchTopic({
          topicId: topic,
          forceRefresh: options.forceRefresh,
          searchHackerNews: options.searchHackerNews,
          allowLiveFetch: true,
        })
    return { ok: true, result }
  } catch {
    return { ok: false, reason: 'fetch_failed' }
  }
}
