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
import { getBackendFetch } from './net-client'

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
  return fetchWatchTextPure(initial.toString(), {
    ...options,
    fetchImpl: getBackendFetch(initial.toString()),
  })
}
