import { parseFeedXml } from './feed-parser'
import { DEFAULT_BROWSER_UA, fetchResponseText, getBackendFetch, NetHttpError, RSS_READER_UA, type NetRequestOptions } from './net-client'
import type { AdapterContext, SourceAdapter } from './sources/types'

export async function requestRssFeed(url: string, options: NetRequestOptions = {}, maxEntries = 60) {
  const headers = {
    Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.1',
  }
  const deadline = Date.now() + (options.timeoutMs ?? 10_000)
  const fetchFeed = (agent: string) => fetchResponseText(url, {
    ...options,
    timeoutMs: Math.max(1, deadline - Date.now()),
    retries: options.retries ?? 0,
    headers: { ...headers, 'User-Agent': agent },
  })
  let response
  try {
    response = await fetchFeed(RSS_READER_UA)
  } catch (error) {
    if (!(error instanceof NetHttpError) || ![403, 406].includes(error.status)) throw error
    response = await fetchFeed(DEFAULT_BROWSER_UA)
  }
  return { response, entries: response.notModified ? [] : parseFeedXml(response.text, { maxEntries }) }
}

export async function requestAdapterItems(
  adapter: SourceAdapter,
  options: AdapterContext = {},
  observe?: (response: Response) => void,
) {
  return adapter.fetchItems({
    ...options,
    fetchImpl: async (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      const response = await (options.fetchImpl ?? getBackendFetch(url))(input, init)
      observe?.(response)
      return response
    },
  })
}
