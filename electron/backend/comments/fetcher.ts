import {
  COMMENT_DOMAIN_MIN_INTERVAL_MS,
  COMMENT_FETCH_MAX_BYTES,
  COMMENT_FETCH_TIMEOUT_MS,
  CommentHttpError,
  createCommentHttpClient as createCommentHttpClientPure,
  type CommentHttpClientOptions,
} from '../../../src/core/comments/fetcher'
import type { CommentHttpClient } from '../../../src/core/comments/types'
import { fetchWatchText } from '../watch-net'

export {
  COMMENT_DOMAIN_MIN_INTERVAL_MS,
  COMMENT_FETCH_MAX_BYTES,
  COMMENT_FETCH_TIMEOUT_MS,
  CommentHttpError,
  type CommentHttpClientOptions,
}

export function createCommentHttpClient(options: CommentHttpClientOptions = {}): CommentHttpClient {
  return createCommentHttpClientPure({
    fetchTextImpl: fetchWatchText,
    ...options,
  })
}
