import type { FetchLike } from './backend/net-client'
import { getBackendFetch } from './backend/net-client'
import {
  bingCnWebProvider,
  edgeTranslateProvider,
  googleGtxProvider,
  mapGoogleTargetLang,
  mapMicrosoftTargetLang,
  resetBingTokenCacheForTests,
  runFreeDirectTranslation as runFreeDirectTranslationCore,
  type FreeTranslationProvider,
  type FreeTranslationRequest,
  type FreeTranslationRunResult,
  type FreeTranslationUnit,
} from '../src/core/free-translation-core'

export {
  bingCnWebProvider,
  edgeTranslateProvider,
  googleGtxProvider,
  mapGoogleTargetLang,
  mapMicrosoftTargetLang,
  resetBingTokenCacheForTests,
  type FreeTranslationProvider,
  type FreeTranslationRequest,
  type FreeTranslationRunResult,
  type FreeTranslationUnit,
}

const defaultDesktopFetch: FetchLike = (input, init) => {
  const targetUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  return getBackendFetch(targetUrl)(input, init)
}

export async function runFreeDirectTranslation(
  req: FreeTranslationRequest,
  opts: { providers?: FreeTranslationProvider[]; fetchImpl?: FetchLike } = {},
): Promise<FreeTranslationRunResult> {
  return runFreeDirectTranslationCore(req, {
    ...opts,
    fetchImpl: opts.fetchImpl ?? defaultDesktopFetch,
  })
}
