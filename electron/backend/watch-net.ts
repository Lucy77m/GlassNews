import {
  assertSafeHttpsPublicUrl,
  assertSafeWatchUrl,
  fetchWatchText as fetchWatchTextPure,
  isPrivateOrReservedHost,
  parseSafePublishedDate,
  readBoundedText,
  type SafeFetchTextOptions,
  type SafeFetchTextResult,
} from '../../src/core/watch-net-pure'

export {
  assertSafeHttpsPublicUrl,
  assertSafeWatchUrl,
  isPrivateOrReservedHost,
  parseSafePublishedDate,
  readBoundedText,
  type SafeFetchTextOptions,
  type SafeFetchTextResult,
}

export async function fetchWatchText(
  rawUrl: string,
  options: SafeFetchTextOptions = {},
): Promise<SafeFetchTextResult> {
  if (options.fetchImpl) {
    return fetchWatchTextPure(rawUrl, options)
  }
  const validator = options.validateUrl ?? (options.requireHttps ? assertSafeHttpsPublicUrl : assertSafeWatchUrl)
  const initial = validator(rawUrl)
  const net = await import('./net-client')
  return fetchWatchTextPure(initial.toString(), {
    ...options,
    fetchImpl: net.getBackendFetch(initial.toString()),
  })
}
