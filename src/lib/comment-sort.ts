import type { ExternalComment } from '@/contracts/r22'

/** 外部评论客户端排序（零网络开销）：默认 / 最高赞 / 最新 / 最多回复。 */
export type ExternalCommentSortMode = 'default' | 'most-liked' | 'latest' | 'most-replies'

export const EXTERNAL_COMMENT_HIGH_LIKE_THRESHOLD = 3

export const EXTERNAL_COMMENT_SORT_MODES: readonly ExternalCommentSortMode[] = [
  'default',
  'most-liked',
  'latest',
  'most-replies',
]

export interface ExternalCommentFilterOptions {
  platform?: string
  keyword?: string
  onlyHighLikes?: boolean
  highLikeThreshold?: number
}

function commentTimestamp(comment: ExternalComment): number {
  const ms = comment.publishedAt ? Date.parse(comment.publishedAt) : Number.NaN
  return Number.isFinite(ms) ? ms : 0
}

export function compareExternalComments(
  a: ExternalComment,
  b: ExternalComment,
  sort: ExternalCommentSortMode,
): number {
  if (sort === 'most-liked') {
    if (b.likeCount !== a.likeCount) return b.likeCount - a.likeCount
    if (b.replyCount !== a.replyCount) return b.replyCount - a.replyCount
    return commentTimestamp(b) - commentTimestamp(a)
  }
  if (sort === 'latest') {
    const diff = commentTimestamp(b) - commentTimestamp(a)
    if (diff !== 0) return diff
    return b.likeCount - a.likeCount
  }
  if (sort === 'most-replies') {
    if (b.replyCount !== a.replyCount) return b.replyCount - a.replyCount
    if (b.likeCount !== a.likeCount) return b.likeCount - a.likeCount
    return commentTimestamp(b) - commentTimestamp(a)
  }
  return 0
}

export function filterExternalComments(
  comments: ExternalComment[],
  options: ExternalCommentFilterOptions = {},
): ExternalComment[] {
  const platform = options.platform && options.platform !== 'all' ? options.platform : null
  const keyword = (options.keyword ?? '').trim().toLowerCase()
  const threshold = Number.isFinite(Number(options.highLikeThreshold))
    ? Number(options.highLikeThreshold)
    : EXTERNAL_COMMENT_HIGH_LIKE_THRESHOLD
  return comments.filter((comment) => {
    if (platform && comment.platform !== platform) return false
    if (options.onlyHighLikes && comment.likeCount < threshold) return false
    if (keyword) {
      const haystack = `${comment.body}\n${comment.author}\n${comment.platformLabel}`.toLowerCase()
      if (!haystack.includes(keyword)) return false
    }
    return true
  })
}
