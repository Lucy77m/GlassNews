import { ipcMain } from 'electron'
import type {
  ArticleCommentsRequest,
  CommentSynthesisCommentInput,
  CommentSynthesisErrorCode,
  CommentSynthesisRequest,
  CommentSynthesisResult,
  FeedGroupAssignInput,
  TopicDiscussionsRequest,
} from '../../../src/contracts/r22'
import {
  fetchArticleComments,
  fetchTopicDiscussions,
  sanitizeCommentErrorMessage,
} from '../../backend/comments/aggregator'
import {
  COMMENT_SYNTHESIS_DISCLAIMER,
  resolveCommentSynthesisProvider,
  synthesizeComments,
} from '../../backend/comments/comment-synthesis'
import { getDatabase } from '../../backend/database'
import { assignFeedUrlToGroup, listFeedGroups } from '../../backend/feed-groups'
import { readDecryptedCredential, readStoredSettings } from '../../settings-service'
import type { MainIpcContext } from '../types'

import { runtime } from '../../stability/runtime'
function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function bounded(value: unknown, maxLen = 200): string {
  return String(value ?? '').trim().slice(0, maxLen)
}

export function parseR22ArticleCommentsRequest(input: unknown): ArticleCommentsRequest {
  const rec = asRecord(input)
  const sourceId = bounded(rec.sourceId, 160)
  const platform = bounded(rec.platform, 40)
  const externalItemId = bounded(rec.externalItemId, 200)
  const commentRssUrl = bounded(rec.commentRssUrl, 2048)
  const sourceLabel = bounded(rec.sourceLabel, 120)
  return {
    url: bounded(rec.url, 2048),
    ...(bounded(rec.title, 240) ? { title: bounded(rec.title, 240) } : {}),
    ...(sourceId ? { sourceId } : {}),
    ...(platform ? { platform } : {}),
    ...(externalItemId ? { externalItemId } : {}),
    ...(commentRssUrl ? { commentRssUrl } : {}),
    ...(sourceLabel ? { sourceLabel } : {}),
    forceRefresh: rec.forceRefresh === true,
    searchHackerNews: rec.searchHackerNews === true,
    allowLiveFetch: rec.allowLiveFetch !== false,
  }
}

export function parseR22TopicDiscussionsRequest(input: unknown): TopicDiscussionsRequest {
  const rec = asRecord(input)
  return {
    topicId: bounded(rec.topicId, 160),
    forceRefresh: rec.forceRefresh === true,
    searchHackerNews: rec.searchHackerNews === true,
    allowLiveFetch: rec.allowLiveFetch !== false,
  }
}

export function parseR22CommentSynthesisRequest(input: unknown): CommentSynthesisRequest {
  const rec = asRecord(input)
  const scope = rec.scope === 'topic' ? 'topic' : 'article'
  const targetId = bounded(rec.targetId, 160)
  const url = bounded(rec.url, 2048)
  const comments: CommentSynthesisCommentInput[] = []
  const rawComments = Array.isArray(rec.comments) ? rec.comments : []
  for (const item of rawComments.slice(0, 120)) {
    const row = asRecord(item)
    const id = bounded(row.id, 160)
    const body = bounded(row.body, 4000)
    if (!id || !body) continue
    const platformLabel = bounded(row.platformLabel, 80)
    const author = bounded(row.author, 80)
    const likeCountRaw = Number(row.likeCount)
    comments.push({
      id,
      body,
      ...(platformLabel ? { platformLabel } : {}),
      ...(author ? { author } : {}),
      ...(Number.isFinite(likeCountRaw) && likeCountRaw > 0
        ? { likeCount: Math.round(likeCountRaw) }
        : {}),
    })
  }
  return {
    scope,
    title: bounded(rec.title, 240),
    comments,
    ...(targetId ? { targetId } : {}),
    ...(url ? { url } : {}),
  }
}

function failedSynthesisResult(
  errorCode: CommentSynthesisErrorCode,
  errorMessage: string,
): CommentSynthesisResult {
  return {
    ok: false,
    status: 'failed',
    errorCode,
    errorMessage,
    disclaimer: COMMENT_SYNTHESIS_DISCLAIMER,
    summary: '',
    viewpoints: [],
    citations: [],
    citedCommentIds: [],
    promptTokens: 0,
    completionTokens: 0,
    usageEstimated: true,
    durationMs: 0,
  }
}

export function registerR22DiscussionsIpc(_ctx: MainIpcContext): void {
  ipcMain.handle('r22:feed-groups-list', () => listFeedGroups(getDatabase()))

  ipcMain.handle('r22:feed-groups-assign', (_event, input: unknown) => {
    const rec = asRecord(input)
    const payload: FeedGroupAssignInput = {
      feedUrl: typeof rec.feedUrl === 'string' ? rec.feedUrl : '',
      ...(typeof rec.feedTitle === 'string' ? { feedTitle: rec.feedTitle } : {}),
      ...(typeof rec.groupId === 'string' ? { groupId: rec.groupId } : {}),
      ...(typeof rec.groupName === 'string' ? { groupName: rec.groupName } : {}),
      ...(typeof rec.parentId === 'string' ? { parentId: rec.parentId } : {}),
    }
    return assignFeedUrlToGroup(getDatabase(), payload)
  })

  ipcMain.handle('r22:comments-fetch-article', async (_event, input: unknown) => {
    const request = parseR22ArticleCommentsRequest(input)
    try {
      if (runtime.safe) throw Error('safe-mode')
      return await fetchArticleComments(getDatabase(), request, {
        getGithubToken: () => readDecryptedCredential('github-pat') ?? undefined,
      })
    } catch (error) {
      return {
        ok: false,
        scope: 'article' as const,
        targetId: request.url,
        url: request.url,
        title: request.title ?? '',
        sources: [],
        comments: [],
        totalCount: 0,
        fromCache: false,
        fetchedAt: new Date().toISOString(),
        noticeCode: 'fetch_failed' as const,
        noticeMessage: '评论查询失败，已诚实降级，请稍后重试',
        error: sanitizeCommentErrorMessage(error),
      }
    }
  })

  ipcMain.handle('r22:comments-fetch-topic', async (_event, input: unknown) => {
    const request = parseR22TopicDiscussionsRequest(input)
    try {
      if (runtime.safe) throw Error('safe-mode')
      return await fetchTopicDiscussions(getDatabase(), request, {
        getGithubToken: () => readDecryptedCredential('github-pat') ?? undefined,
      })
    } catch (error) {
      return {
        ok: false,
        scope: 'topic' as const,
        topicId: request.topicId,
        headline: '',
        sources: [],
        comments: [],
        totalCount: 0,
        fromCache: false,
        fetchedAt: new Date().toISOString(),
        noticeCode: 'fetch_failed' as const,
        noticeMessage: '议题评论查询失败，已诚实降级，请稍后重试',
        error: sanitizeCommentErrorMessage(error),
      }
    }
  })

  ipcMain.handle('r22:comments-synthesize', async (_event, input: unknown) => {
    const request = parseR22CommentSynthesisRequest(input)
    try {
      const resolved = resolveCommentSynthesisProvider(
        readStoredSettings(),
        (providerId) => readDecryptedCredential(providerId),
      )
      if (!resolved.ok) {
        return failedSynthesisResult(resolved.errorCode, resolved.errorMessage)
      }
      return await synthesizeComments(request, resolved.provider)
    } catch (error) {
      return failedSynthesisResult(
        'provider_request',
        sanitizeCommentErrorMessage(error) || '评论观点提炼请求失败，请稍后重试',
      )
    }
  })
}
