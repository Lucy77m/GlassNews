export interface FeedGroupMemberView {
  feedUrl: string
  feedTitle: string
}

export interface FeedGroupNode {
  id: string
  name: string
  parentId?: string
  /** 嵌套路径，以 " / " 连接各级文件夹名。 */
  path: string
  depth: number
  sortOrder: number
  memberCount: number
  members: FeedGroupMemberView[]
}

export interface FeedGroupsListResult {
  groups: FeedGroupNode[]
}

export interface FeedGroupAssignInput {
  feedUrl: string
  feedTitle?: string
  groupId?: string
  groupName?: string
  parentId?: string
}

export interface FeedGroupAssignResult {
  ok: boolean
  groupId?: string
  groupPath?: string
  error?: string
}

export type CommentProviderId =
  | 'v2ex'
  | 'sspai'
  | 'juejin'
  | 'thepaper'
  | 'dongqiudi'
  | 'bilibili'
  | 'hackernews'
  | 'lobsters'
  | 'devto'
  | 'lemmy'
  | 'github'
  | 'commentrss'

export type LoginWallPlatformId = 'weibo' | 'zhihu' | 'douyin' | 'xiaohongshu' | 'x' | 'reddit'

export type CommentPlatformId = CommentProviderId | LoginWallPlatformId

export type CommentNoticeCode =
  | 'login_wall'
  | 'no_comments'
  | 'risk_control'
  | 'rate_limited'
  | 'fetch_failed'
  | 'cache_miss'
  | 'invalid_target'

export type CommentSourceStatus =
  | 'ok'
  | 'empty'
  | 'login_wall'
  | 'risk_control'
  | 'rate_limited'
  | 'error'
  | 'skipped'

/** 外部公开评论（纯文本净化后，仅以 React 文本节点渲染）。 */
export interface ExternalComment {
  id: string
  platform: CommentPlatformId
  platformLabel: string
  externalId: string
  parentId?: string
  author: string
  authorUrl?: string
  body: string
  /** 仅在来源给出可信时间时存在；未知时不伪造。 */
  publishedAt?: string
  likeCount: number
  replyCount: number
  /** 0 起始，最多 2（对应最多 3 层嵌套）。 */
  depth: number
  url?: string
}

export interface CommentSourceResult {
  platform: CommentPlatformId
  platformLabel: string
  status: CommentSourceStatus
  noticeCode?: CommentNoticeCode
  noticeMessage?: string
  sourceUrl?: string
  sourceLabel?: string
  /** primary=文章本身或话题直接来源；sibling=同事件跨平台兄弟来源；search=按需 HN 反查。 */
  role?: 'primary' | 'sibling' | 'search'
  comments: ExternalComment[]
  totalCount: number
  truncated: boolean
  fromCache: boolean
  fetchedAt: string
  error?: string
}

export interface ArticleCommentsRequest {
  url: string
  title?: string
  sourceId?: string
  platform?: string
  externalItemId?: string
  commentRssUrl?: string
  sourceLabel?: string
  forceRefresh?: boolean
  /** 仅在用户显式点击「检索全网公开讨论（HN）」时置真。 */
  searchHackerNews?: boolean
  /** 默认 true；MCP/CLI 只读缓存时传 false。 */
  allowLiveFetch?: boolean
}

export interface TopicDiscussionsRequest {
  topicId: string
  forceRefresh?: boolean
  searchHackerNews?: boolean
  allowLiveFetch?: boolean
}

export interface ArticleCommentsResult {
  ok: boolean
  scope: 'article'
  targetId: string
  url: string
  title: string
  sources: CommentSourceResult[]
  comments: ExternalComment[]
  totalCount: number
  fromCache: boolean
  fetchedAt: string
  noticeCode?: CommentNoticeCode
  noticeMessage?: string
  loginWall?: boolean
  hackerNewsSearch?: CommentSourceResult
  error?: string
}

export interface TopicDiscussionsResult {
  ok: boolean
  scope: 'topic'
  topicId: string
  headline: string
  sources: CommentSourceResult[]
  comments: ExternalComment[]
  totalCount: number
  fromCache: boolean
  fetchedAt: string
  noticeCode?: CommentNoticeCode
  noticeMessage?: string
  loginWall?: boolean
  hackerNewsSearch?: CommentSourceResult
  error?: string
}

export interface CommentSynthesisCommentInput {
  id: string
  platformLabel?: string
  author?: string
  body: string
  likeCount?: number
}

export interface CommentSynthesisRequest {
  scope: 'article' | 'topic'
  targetId?: string
  url?: string
  title: string
  comments: CommentSynthesisCommentInput[]
}

export type CommentSynthesisStance = 'support' | 'oppose' | 'neutral' | 'question'

export interface CommentSynthesisViewpoint {
  label: string
  summary: string
  stance: CommentSynthesisStance
  citedCommentIds: string[]
}

export interface CommentSynthesisCitation {
  commentId: string
  label: string
}

export type CommentSynthesisErrorCode =
  | 'no_provider'
  | 'no_api_key'
  | 'no_comments'
  | 'invalid_citation'
  | 'parse_failed'
  | 'aborted'
  | 'provider_request'
  | 'provider_timeout'

export interface CommentSynthesisResult {
  ok: boolean
  status: 'completed' | 'failed'
  errorCode?: CommentSynthesisErrorCode
  errorMessage?: string
  disclaimer: string
  summary: string
  viewpoints: CommentSynthesisViewpoint[]
  citations: CommentSynthesisCitation[]
  citedCommentIds: string[]
  promptTokens: number
  completionTokens: number
  usageEstimated: boolean
  model?: string
  providerId?: string
  durationMs: number
}

export interface R22Bridge {
  feedGroups: {
    list: () => Promise<FeedGroupsListResult>
    assign: (input: FeedGroupAssignInput) => Promise<FeedGroupAssignResult>
  }
  comments: {
    fetchArticle: (request: ArticleCommentsRequest) => Promise<ArticleCommentsResult>
    fetchTopic: (request: TopicDiscussionsRequest) => Promise<TopicDiscussionsResult>
    synthesize: (request: CommentSynthesisRequest) => Promise<CommentSynthesisResult>
  }
}
