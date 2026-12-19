import type { DatabaseSync } from 'node:sqlite'
import type {
  ArticleCommentsRequest,
  ArticleCommentsResult,
  TopicDiscussionsRequest,
  TopicDiscussionsResult,
} from '../../../src/contracts/r22'
import {
  fetchArticleCommentsPure,
  fetchTopicDiscussionsPure,
  sanitizeCommentErrorMessage,
  type CommentSourceRecord,
  type CommentSourceStoreAdapter,
} from '../../../src/core/comments/aggregator-pure'
import type { CommentCacheAdapter } from '../../../src/core/comments/cache-pure'
import { assertSafePublicCommentUrl } from '../../../src/core/comments/sanitize'
import type { CommentHttpClient } from '../../../src/core/comments/types'
import type { FetchLike } from '../net-client'
import { fetchWatchText } from '../watch-net'
import { readCommentCache, writeCommentCache } from './cache-store'

export { sanitizeCommentErrorMessage }

type Row = Record<string, unknown>

export interface CommentsAggregatorOptions {
  fetchImpl?: FetchLike
  http?: CommentHttpClient
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  getGithubToken?: () => string | undefined
  minDomainIntervalMs?: number
  maxSiblingSources?: number
}

function record(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {}
}

function bounded(value: unknown, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen)
}

function toSourceRecord(row: unknown): CommentSourceRecord {
  const value = record(row)
  return {
    id: bounded(value.id, 160),
    url: bounded(value.url, 2048),
    platform: bounded(value.platform, 40),
    sourceLabel: bounded(value.source_label, 120),
    externalItemId: bounded(value.external_item_id, 200),
    commentRssUrl: bounded(value.comment_rss_url, 2048),
    title: bounded(value.title, 240),
  }
}

function createSqliteCommentAdapters(db: DatabaseSync): {
  cache: CommentCacheAdapter
  sourceStore: CommentSourceStoreAdapter
} {
  const cache: CommentCacheAdapter = {
    read: (cacheKey, nowMs) => readCommentCache(db, cacheKey, nowMs),
    write: (input) => writeCommentCache(db, input),
  }

  const sourceStore: CommentSourceStoreAdapter = {
    loadArticleSource(request) {
      try {
        if (request.sourceId) {
          const byId = db
            .prepare(
              `SELECT id, url, platform, source_label, external_item_id, comment_rss_url, title
               FROM sources WHERE id = ? LIMIT 1`,
            )
            .get(String(request.sourceId)) as unknown
          if (byId) return toSourceRecord(byId)
        }
        const byUrl = db
          .prepare(
            `SELECT id, url, platform, source_label, external_item_id, comment_rss_url, title
             FROM sources WHERE url = ? LIMIT 1`,
          )
          .get(String(request.url ?? '')) as unknown
        return byUrl ? toSourceRecord(byUrl) : null
      } catch {
        return null
      }
    },

    loadSiblingSources(sourceId, primaryUrl, limit) {
      try {
        const rows = db
          .prepare(
            `SELECT s.id, s.url, s.platform, s.source_label, s.external_item_id, s.comment_rss_url, s.title
             FROM topic_sources ts
             JOIN sources s ON s.id = ts.source_id
             WHERE ts.topic_id IN (SELECT topic_id FROM topic_sources WHERE source_id = ?)
               AND s.id <> ?
             ORDER BY s.id ASC
             LIMIT 20`,
          )
          .all(sourceId, sourceId) as unknown[]
        const seenUrl = new Set<string>([primaryUrl])
        const siblings: CommentSourceRecord[] = []
        for (const row of rows) {
          if (siblings.length >= limit) break
          const source = toSourceRecord(row)
          if (!source.url || !source.id) continue
          if (seenUrl.has(source.url)) continue
          try {
            assertSafePublicCommentUrl(source.url)
          } catch {
            continue
          }
          seenUrl.add(source.url)
          siblings.push(source)
        }
        return siblings
      } catch {
        return []
      }
    },

    loadTopicInfo(topicId) {
      try {
        const topicRow = db
          .prepare('SELECT headline FROM topics WHERE id = ? LIMIT 1')
          .get(topicId) as unknown
        if (topicRow) {
          return { exists: true, headline: bounded(record(topicRow).headline, 240) }
        }
        const exists = Boolean(db.prepare('SELECT id FROM topics WHERE id = ? LIMIT 1').get(topicId))
        return { exists, headline: '' }
      } catch {
        return { exists: false, headline: '' }
      }
    },

    loadTopicSources(topicId) {
      try {
        const rows = db
          .prepare(
            `SELECT s.id, s.url, s.platform, s.source_label, s.external_item_id, s.comment_rss_url, s.title
             FROM topic_sources ts
             JOIN sources s ON s.id = ts.source_id
             WHERE ts.topic_id = ?
             ORDER BY s.id ASC
             LIMIT 20`,
          )
          .all(topicId) as unknown[]
        return rows.map(toSourceRecord).filter((source) => Boolean(source.url) && Boolean(source.id))
      } catch {
        return []
      }
    },
  }

  return { cache, sourceStore }
}

export async function fetchArticleComments(
  db: DatabaseSync,
  rawRequest: ArticleCommentsRequest,
  options: CommentsAggregatorOptions = {},
): Promise<ArticleCommentsResult> {
  const { cache, sourceStore } = createSqliteCommentAdapters(db)
  return fetchArticleCommentsPure(rawRequest, {
    ...options,
    fetchTextImpl: fetchWatchText,
    cache,
    sourceStore,
  })
}

export async function fetchTopicDiscussions(
  db: DatabaseSync,
  rawRequest: TopicDiscussionsRequest,
  options: CommentsAggregatorOptions = {},
): Promise<TopicDiscussionsResult> {
  const { cache, sourceStore } = createSqliteCommentAdapters(db)
  return fetchTopicDiscussionsPure(rawRequest, {
    ...options,
    fetchTextImpl: fetchWatchText,
    cache,
    sourceStore,
  })
}
