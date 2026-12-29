import { parseFeedXml } from './feed-parser'
import { DEFAULT_BROWSER_UA, fetchResponseText, getBackendFetch, NetHttpError, RSS_READER_UA, type FetchLike, type NetRequestOptions } from './net-client'
import type { AdapterContext, SourceAdapter } from './sources/types'
import {
  ADAPTER_SOFT_TIMEOUT_MS, RSS_SOFT_TIMEOUT_MS, sourceSyncBudget, withSourceSyncDeadline,
} from '../../src/core/sync-backoff-pure'

/** Preserve transport/request cancellation while ensuring that no later request starts after the source deadline. */
function boundSourceFetch(signal: AbortSignal, base?: FetchLike, observe?: (response: Response) => void): FetchLike {
  return async (input, init) => {
    const transportSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    const combined = transportSignal && transportSignal !== signal ? AbortSignal.any([signal, transportSignal]) : signal
    combined.throwIfAborted()
    const url = input instanceof Request ? input.url : String(input)
    const response = await (base ?? getBackendFetch(url))(input, { ...init, signal: combined })
    if (combined.aborted) {
      void response.body?.cancel().catch(() => undefined)
      combined.throwIfAborted()
    }
    observe?.(response)
    return response
  }
}

export function requestRssFeed(url: string, options: NetRequestOptions = {}, maxEntries = 60) {
  const timeoutMs = sourceSyncBudget(RSS_SOFT_TIMEOUT_MS, options.timeoutMs)
  return withSourceSyncDeadline(timeoutMs, async (signal) => {
    const headers = {
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.1',
    }
    const deadline = Date.now() + timeoutMs
    const fetchImpl = boundSourceFetch(signal, options.fetchImpl)
    const fetchFeed = (agent: string) => fetchResponseText(url, {
      ...options, signal, fetchImpl,
      timeoutMs: Math.max(1, deadline - Date.now()),
      retries: options.retries ?? 0,
      headers: { ...headers, 'User-Agent': agent },
    })
    let response
    try {
      response = await fetchFeed(RSS_READER_UA)
    } catch (error) {
      signal.throwIfAborted()
      if (!(error instanceof NetHttpError) || ![403, 406].includes(error.status)) throw error
      response = await fetchFeed(DEFAULT_BROWSER_UA)
    }
    signal.throwIfAborted()
    return { response, entries: response.notModified ? [] : parseFeedXml(response.text, { maxEntries, geo: new URL(url).searchParams.get('geo') ?? undefined }) }
  }, options.signal)
}

export function requestAdapterItems(
  adapter: SourceAdapter,
  options: AdapterContext & { signal?: AbortSignal } = {},
  observe?: (response: Response) => void,
) {
  const timeoutMs = sourceSyncBudget(ADAPTER_SOFT_TIMEOUT_MS, options.timeoutMs)
  return withSourceSyncDeadline(timeoutMs, (signal) => adapter.fetchItems({
    ...options, timeoutMs, fetchImpl: boundSourceFetch(signal, options.fetchImpl, observe),
  }), options.signal)
}
