import type { GlossaryEntry, TranslationBatchResultItem, TranslationTargetLang } from '../contracts/translation'
import type { NetworkMode } from '../contracts/glassnews'
import { DEFAULT_BROWSER_UA, type FetchLike } from './http-fetch'

export interface FreeTranslationUnit {
  unitId: string
  text: string
  fieldKind: 'title' | 'excerpt' | 'quote' | 'paragraph'
  sourceLangHint?: string
  contextHeadline?: string
}

export interface FreeTranslationRequest {
  targetLang: TranslationTargetLang
  glossary: GlossaryEntry[]
  networkMode?: NetworkMode
  units: FreeTranslationUnit[]
  signal?: AbortSignal
}

export interface FreeTranslationProvider {
  readonly id: string
  readonly displayName: string
  readonly offlineCapable?: boolean
  translate(req: FreeTranslationRequest, fetchImpl?: FetchLike): Promise<TranslationBatchResultItem[]>
}

export type FreeTranslationRunResult =
  | {
      ok: true
      engineLabel: string
      engineTier: 'free'
      providerId: string
      items: TranslationBatchResultItem[]
    }
  | {
      ok: false
      errorCode: 'rate_limited' | 'network_error'
      message: string
    }

class FreeTranslateRateLimitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FreeTranslateRateLimitError'
  }
}

function resolveFetch(fetchImpl?: FetchLike): FetchLike {
  return fetchImpl ?? globalThis.fetch
}

function combineTimeoutSignal(ms: number, external?: AbortSignal): AbortSignal {
  const timeoutSig = AbortSignal.timeout(ms)
  if (!external) return timeoutSig
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([timeoutSig, external])
  }
  return external
}

export function mapMicrosoftTargetLang(targetLang: TranslationTargetLang): string {
  switch (targetLang) {
    case 'zh-CN':
      return 'zh-Hans'
    case 'zh-TW':
      return 'zh-Hant'
    case 'en':
      return 'en'
    case 'ja':
      return 'ja'
    case 'ko':
      return 'ko'
  }
}

function mapMicrosoftSourceLang(hint?: string): string | undefined {
  switch (hint) {
    case 'zh':
      return 'zh-Hans'
    case 'en':
      return 'en'
    case 'ja':
      return 'ja'
    case 'ko':
      return 'ko'
    default:
      return undefined
  }
}

export function mapGoogleTargetLang(targetLang: TranslationTargetLang): string {
  switch (targetLang) {
    case 'zh-CN':
      return 'zh-CN'
    case 'zh-TW':
      return 'zh-TW'
    case 'en':
      return 'en'
    case 'ja':
      return 'ja'
    case 'ko':
      return 'ko'
  }
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function prepareGlossaryPlaceholders(
  text: string,
  glossary: GlossaryEntry[],
): { text: string; replacements: Array<{ index: number; target: string }> } {
  const mapped = glossary
    .filter((entry) => Boolean(entry.source.trim() && entry.target?.trim()))
    .sort((a, b) => b.source.length - a.source.length)

  if (mapped.length === 0) {
    return { text, replacements: [] }
  }

  let working = text
  const replacements: Array<{ index: number; target: string }> = []

  for (const entry of mapped) {
    const source = entry.source.trim()
    const target = entry.target?.trim() ?? ''
    if (!source || !target) continue

    const prefix = /^[A-Za-z0-9]/.test(source) ? '\\b' : ''
    const suffix = /[A-Za-z0-9]$/.test(source) ? '\\b' : ''
    const regex = new RegExp(`${prefix}${escapeRegExp(source)}${suffix}`, 'gi')
    const index = replacements.length
    const token = `[[GN${index}]]`
    let matched = false
    working = working.replace(regex, () => {
      matched = true
      return token
    })
    if (matched) {
      replacements.push({ index, target })
    }
  }

  return { text: working, replacements }
}

function restoreGlossaryPlaceholders(
  translated: string,
  replacements: Array<{ index: number; target: string }>,
): string {
  let out = translated
  for (const item of replacements) {
    const regex = new RegExp(`(?:\\[\\[|【【)\\s*GN\\s*${item.index}\\s*(?:\\]\\]|】】)`, 'gi')
    out = out.replace(regex, item.target)
  }
  return out.trim()
}

export const edgeTranslateProvider: FreeTranslationProvider = {
  id: 'edge-translatetext',
  displayName: 'Edge',
  offlineCapable: false,
  async translate(req, fetchImpl) {
    const to = mapMicrosoftTargetLang(req.targetLang)
    const prepared = req.units.map((unit) => ({
      unit,
      ...prepareGlossaryPlaceholders(unit.text, req.glossary),
    }))

    const results: TranslationBatchResultItem[] = []
    const translateChunk = async (offset: number): Promise<void> => {
      if (offset >= prepared.length) return
      if (req.signal?.aborted) throw new Error('aborted')
      const slice = prepared.slice(offset, offset + 10)
      const hints = new Set(slice.map((item) => mapMicrosoftSourceLang(item.unit.sourceLangHint)).filter(Boolean))
      const from = hints.size === 1 ? Array.from(hints)[0] : undefined
      const params = new URLSearchParams()
      if (from) params.set('from', from)
      params.set('to', to)
      params.set('isEnterpriseClient', 'false')

      const endpoint = `https://edge.microsoft.com/translate/translatetext?${params.toString()}`
      const response = await resolveFetch(fetchImpl)(endpoint, {
        method: 'POST',
        headers: {
          'User-Agent': DEFAULT_BROWSER_UA,
          'Content-Type': 'application/json',
          Referer: 'https://www.bing.com/',
        },
        body: JSON.stringify(slice.map((item) => item.text)),
        signal: combineTimeoutSignal(12_000, req.signal),
      })

      if (response.status === 429) {
        throw new FreeTranslateRateLimitError('Edge 免费翻译触发限流 (429)')
      }
      if (!response.ok) {
        throw new Error(`Edge 免费翻译返回状态 ${response.status}`)
      }

      const payload = (await response.json()) as Array<{
        translations?: Array<{ text?: string }>
      }>
      if (!Array.isArray(payload) || payload.length === 0) {
        throw new Error('Edge 免费翻译返回空结果')
      }

      for (let i = 0; i < slice.length; i += 1) {
        const raw = payload[i]?.translations?.[0]?.text
        if (typeof raw === 'string' && raw.trim()) {
          results.push({
            unitId: slice[i]!.unit.unitId,
            translatedText: restoreGlossaryPlaceholders(raw, slice[i]!.replacements),
          })
        }
      }
      await translateChunk(offset + 10)
    }
    await translateChunk(0)

    if (results.length === 0) {
      throw new Error('Edge 免费翻译未解析出有效译文')
    }
    return results
  },
}

interface BingTokenState {
  ig: string
  iid: string
  key: string
  token: string
  cookie: string
  expiresAt: number
}

let bingTokenCache: BingTokenState | null = null

export function resetBingTokenCacheForTests(): void {
  bingTokenCache = null
}

async function acquireBingToken(
  forceRefresh: boolean,
  fetchImpl?: FetchLike,
  signal?: AbortSignal,
): Promise<BingTokenState> {
  if (!forceRefresh && bingTokenCache && Date.now() < bingTokenCache.expiresAt) {
    return bingTokenCache
  }

  const pageUrl = 'https://cn.bing.com/translator'
  const res = await resolveFetch(fetchImpl)(pageUrl, {
    method: 'GET',
    headers: {
      'User-Agent': DEFAULT_BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    },
    signal: combineTimeoutSignal(10_000, signal),
  })
  if (res.status === 429) {
    throw new FreeTranslateRateLimitError('Bing 翻译页面触发限流 (429)')
  }
  if (!res.ok) {
    throw new Error(`获取 Bing 翻译令牌失败 (${res.status})`)
  }

  const html = await res.text()
  const ig = html.match(/IG:"([A-F0-9]+)"/i)?.[1] ?? ''
  const iid = html.match(/data-iid="([^"]+)"/i)?.[1] ?? 'translator.5028'
  const abuseMatch = html.match(/params_AbusePreventionHelper\s*=\s*\[(\d+),"([^"]+)",(\d+)\]/)
  if (!ig || !abuseMatch) {
    throw new Error('未能从 Bing 翻译页面提取访问令牌')
  }

  const [, key, token, rawTtl] = abuseMatch
  const ttlMs = Math.max(30_000, Number(rawTtl) || 600_000)
  const cacheDuration = Math.min(10 * 60_000, Math.round(ttlMs * 0.8))
  const setCookie = res.headers.get('set-cookie') ?? ''
  const cookie = setCookie ? setCookie.split(';')[0]?.trim() ?? '' : ''

  bingTokenCache = {
    ig,
    iid,
    key: key!,
    token: token!,
    cookie,
    expiresAt: Date.now() + cacheDuration,
  }
  return bingTokenCache
}

async function translateSingleWithBing(
  text: string,
  fromLang: string,
  toLang: string,
  tokenState: BingTokenState,
  fetchImpl?: FetchLike,
  signal?: AbortSignal,
): Promise<string> {
  const endpoint = `https://cn.bing.com/ttranslatev3?isVertical=1&&IG=${encodeURIComponent(tokenState.ig)}&IID=${encodeURIComponent(tokenState.iid)}.1`
  const form = new URLSearchParams({
    fromLang,
    to: toLang,
    text,
    tryFetchingGenderDebiasedTranslations: 'true',
    token: tokenState.token,
    key: tokenState.key,
  })

  const res = await resolveFetch(fetchImpl)(endpoint, {
    method: 'POST',
    headers: {
      'User-Agent': DEFAULT_BROWSER_UA,
      'Content-Type': 'application/x-www-form-urlencoded',
      Referer: 'https://cn.bing.com/translator',
      ...(tokenState.cookie ? { Cookie: tokenState.cookie } : {}),
    },
    body: form.toString(),
    signal: combineTimeoutSignal(10_000, signal),
  })

  if (res.status === 429) {
    throw new FreeTranslateRateLimitError('Bing 翻译接口触发限流 (429)')
  }
  if (!res.ok) {
    throw new Error(`Bing 翻译返回状态 ${res.status}`)
  }

  const payload = (await res.json()) as unknown
  if (
    payload &&
    typeof payload === 'object' &&
    !Array.isArray(payload) &&
    ('statusCode' in payload || 'ShowCaptcha' in payload)
  ) {
    throw new Error('Bing 翻译令牌已过期或受限')
  }

  const first = Array.isArray(payload)
    ? (payload[0] as { translations?: Array<{ text?: string }> } | undefined)
    : undefined
  const translated = first?.translations?.[0]?.text
  if (typeof translated !== 'string' || !translated.trim()) {
    throw new Error('Bing 翻译返回空译文')
  }
  return translated.trim()
}

export const bingCnWebProvider: FreeTranslationProvider = {
  id: 'bing-cn-web',
  displayName: 'Bing',
  offlineCapable: false,
  async translate(req, fetchImpl) {
    const toLang = mapMicrosoftTargetLang(req.targetLang)
    const items: TranslationBatchResultItem[] = []
    let tokenState = await acquireBingToken(false, fetchImpl, req.signal)

    for (const unit of req.units) {
      if (req.signal?.aborted) throw new Error('aborted')
      const fromLang = mapMicrosoftSourceLang(unit.sourceLangHint) ?? 'auto-detect'
      const prepared = prepareGlossaryPlaceholders(unit.text, req.glossary)

      let rawTranslated: string
      try {
        rawTranslated = await translateSingleWithBing(
          prepared.text,
          fromLang,
          toLang,
          tokenState,
          fetchImpl,
          req.signal,
        )
      } catch (err) {
        if (err instanceof FreeTranslateRateLimitError || req.signal?.aborted) throw err
        tokenState = await acquireBingToken(true, fetchImpl, req.signal)
        rawTranslated = await translateSingleWithBing(
          prepared.text,
          fromLang,
          toLang,
          tokenState,
          fetchImpl,
          req.signal,
        )
      }

      items.push({
        unitId: unit.unitId,
        translatedText: restoreGlossaryPlaceholders(rawTranslated, prepared.replacements),
      })
    }

    if (items.length === 0) {
      throw new Error('Bing 免费翻译未返回有效译文')
    }
    return items
  },
}

export const googleGtxProvider: FreeTranslationProvider = {
  id: 'google-gtx',
  displayName: 'Google',
  offlineCapable: false,
  async translate(req, fetchImpl) {
    const tl = mapGoogleTargetLang(req.targetLang)
    const items: TranslationBatchResultItem[] = []

    const translateUnit = async (index: number): Promise<void> => {
      if (index >= req.units.length) return
      if (req.signal?.aborted) throw new Error('aborted')
      const unit = req.units[index]!
      const prepared = prepareGlossaryPlaceholders(unit.text, req.glossary)
      const endpoint = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(prepared.text)}`
      const res = await resolveFetch(fetchImpl)(endpoint, {
        method: 'GET',
        headers: { 'User-Agent': DEFAULT_BROWSER_UA },
        signal: combineTimeoutSignal(5_000, req.signal),
      })
      if (res.status === 429) {
        throw new FreeTranslateRateLimitError('Google gtx 翻译触发限流 (429)')
      }
      if (!res.ok) {
        throw new Error(`Google gtx 返回状态 ${res.status}`)
      }
      const parsed = (await res.json()) as unknown
      const segments = Array.isArray(parsed) && Array.isArray(parsed[0]) ? parsed[0] : []
      const translated = segments
        .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
        .join('')
      if (!translated.trim()) {
        throw new Error('Google gtx 返回空译文')
      }
      items.push({
        unitId: unit.unitId,
        translatedText: restoreGlossaryPlaceholders(translated, prepared.replacements),
      })
      await translateUnit(index + 1)
    }
    await translateUnit(0)

    return items
  },
}

export async function runFreeDirectTranslation(
  req: FreeTranslationRequest,
  opts: { providers?: FreeTranslationProvider[]; fetchImpl?: FetchLike } = {},
): Promise<FreeTranslationRunResult> {
  if (req.signal?.aborted) {
    return { ok: false, errorCode: 'network_error', message: '翻译已取消' }
  }
  const providers =
    opts.providers ?? [
      edgeTranslateProvider,
      bingCnWebProvider,
      ...(req.networkMode === 'global' ? [googleGtxProvider] : []),
    ]

  let lastWasRateLimit = false
  for (const provider of providers) {
    if (req.signal?.aborted) {
      return { ok: false, errorCode: 'network_error', message: '翻译已取消' }
    }
    try {
      const items = await provider.translate(req, opts.fetchImpl)
      if (items.length > 0) {
        return {
          ok: true,
          engineLabel: `免费直译 · ${provider.displayName}`,
          engineTier: 'free',
          providerId: provider.id,
          items,
        }
      }
    } catch (err) {
      if (req.signal?.aborted) {
        return { ok: false, errorCode: 'network_error', message: '翻译已取消' }
      }
      if (err instanceof FreeTranslateRateLimitError) {
        lastWasRateLimit = true
      }
    }
  }

  return {
    ok: false,
    errorCode: lastWasRateLimit ? 'rate_limited' : 'network_error',
    message: '免费直译通道暂时不可用，请稍后重试或切换为「AI 精译」。',
  }
}
