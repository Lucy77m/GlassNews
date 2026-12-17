import { parseHTML } from 'linkedom'
import type { DiscoveredFeedCandidate, FeedDiscoveryResult } from '../../src/contracts/provenance'
import { parseFeedXml } from './feed-parser'
import type { FetchLike } from './net-client'
import { normalizeUrl, safeUrl } from './source-utils'

const MAX_BODY_BYTES = 2 * 1024 * 1024 // 2 MB
const TIMEOUT_MS = 8_000 // 8s
const MAX_REDIRECTS = 3
const FALLBACK_PATHS = ['/feed', '/rss.xml', '/atom.xml'] as const

const FEED_MIME_SET = new Set([
  'application/rss+xml',
  'application/atom+xml',
  'application/xml',
  'text/xml',
  'application/rdf+xml',
  'application/feed+json',
])

export function assertSafeDiscoveryUrl(raw: string): URL {
  const parsed = safeUrl(raw.trim())
  if (parsed.username || parsed.password) {
    throw new Error('不允许在发现地址中携带凭据')
  }
  const host = parsed.hostname.toLowerCase()
  if (host.endsWith('.internal') || host.endsWith('.localhost') || host === '0.0.0.0') {
    throw new Error('为保护本机安全，不能访问本地或私有网络地址')
  }
  return parsed
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const lenHeader = response.headers.get('content-length')
  if (lenHeader && Number(lenHeader) > maxBytes) {
    await response.body?.cancel()
    throw new Error(`响应体超过 ${Math.round(maxBytes / (1024 * 1024))} MB 限制`)
  }
  if (!response.body) {
    const txt = await response.text()
    if (Buffer.byteLength(txt, 'utf8') > maxBytes) {
      throw new Error(`响应体超过 ${Math.round(maxBytes / (1024 * 1024))} MB 限制`)
    }
    return txt
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel()
        throw new Error(`响应体超过 ${Math.round(maxBytes / (1024 * 1024))} MB 限制`)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8')
}

async function safeFetchText(
  rawUrl: string,
  fetchImpl: FetchLike,
  timeoutMs: number,
  maxBytes: number,
): Promise<{ finalUrl: string; contentType: string; text: string }> {
  let current = assertSafeDiscoveryUrl(rawUrl)
  const signal = AbortSignal.timeout(timeoutMs)
  const headers = {
    accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.1',
    'user-agent': 'GlassNews/0.1.1 (+feed-discovery)',
  }
  let response = await fetchImpl(current.toString(), { redirect: 'manual', signal, headers })
  for (let hop = 0; hop < MAX_REDIRECTS && response.status >= 300 && response.status < 400; hop += 1) {
    const loc = response.headers.get('location')
    if (!loc) break
    await response.body?.cancel()
    current = assertSafeDiscoveryUrl(new URL(loc, current).toString())
    response = await fetchImpl(current.toString(), { redirect: 'manual', signal, headers })
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`HTTP ${response.status}`)
  }
  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  const text = await readBoundedText(response, maxBytes)
  return { finalUrl: current.toString(), contentType, text }
}

function extractAlternateLinks(html: string, baseUrl: string): Array<{ url: string; title?: string; type: string }> {
  const results: Array<{ url: string; title?: string; type: string }> = []
  const seen = new Set<string>()
  try {
    const { document } = parseHTML(html)
    const links = document.querySelectorAll('link[rel~="alternate"][href]')
    for (const el of links) {
      const type = (el.getAttribute('type') || '').split(';')[0].trim().toLowerCase()
      if (!FEED_MIME_SET.has(type)) continue
      const href = (el.getAttribute('href') || '').trim()
      if (!href) continue
      try {
        const resolved = assertSafeDiscoveryUrl(new URL(href, baseUrl).toString()).toString()
        const norm = normalizeUrl(resolved)
        if (seen.has(norm)) continue
        seen.add(norm)
        const title = (el.getAttribute('title') || '').trim() || undefined
        results.push({ url: resolved, title, type })
      } catch {
        // skip unsafe or invalid link href
      }
    }
  } catch {
    // ignore HTML parse errors
  }
  return results
}

function detectFeedFormat(xml: string, contentType: string): DiscoveredFeedCandidate['format'] {
  if (contentType.includes('json')) return 'json'
  if (contentType.includes('atom') || /<feed\b[^>]*xmlns=["'][^"']*atom/i.test(xml)) return 'atom'
  return 'rss'
}

export interface DiscoverFeedsOptions {
  fetchImpl?: FetchLike
  timeoutMs?: number
  maxBytes?: number
}

/**
 * 按需点击触发的网站 RSS/Atom 发现器（严格 SSRF 护栏、≤2MB、≤8s、≤3 路径探测）。
 * 绝不在后台静默批量爬取。
 */
export async function discoverFeedsForUrl(
  inputUrl: string,
  options: DiscoverFeedsOptions = {},
): Promise<FeedDiscoveryResult> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const timeoutMs = Math.min(options.timeoutMs ?? TIMEOUT_MS, TIMEOUT_MS)
  const maxBytes = Math.min(options.maxBytes ?? MAX_BODY_BYTES, MAX_BODY_BYTES)

  let normalizedInput = inputUrl.trim()
  if (normalizedInput && !/^https?:\/\//i.test(normalizedInput) && !/^[a-z][a-z0-9+.-]*:/i.test(normalizedInput)) {
    normalizedInput = `https://${normalizedInput}`
  }

  let target: URL
  try {
    target = assertSafeDiscoveryUrl(normalizedInput)
  } catch (error) {
    return {
      ok: false,
      targetUrl: inputUrl,
      candidates: [],
      blockedByGuard: true,
      error: error instanceof Error ? error.message : '地址无效',
    }
  }

  const candidates: DiscoveredFeedCandidate[] = []
  const seenCandidateUrls = new Set<string>()

  const pushVerifiedCandidate = (
    url: string,
    xml: string,
    contentType: string,
    fallbackTitle?: string,
  ): boolean => {
    const entries = parseFeedXml(xml, { maxEntries: 15 })
    if (!entries.length) return false
    const norm = normalizeUrl(url)
    if (seenCandidateUrls.has(norm)) return true
    seenCandidateUrls.add(norm)
    const feedTitleMatch = xml.match(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)
    const parsedTitle = feedTitleMatch?.[1]?.replace(/<[^>]+>/g, '').trim()
    candidates.push({
      url,
      title: fallbackTitle || parsedTitle || new URL(url).hostname,
      format: detectFeedFormat(xml, contentType),
      itemCount: entries.length,
      sampleTitles: entries.slice(0, 3).map((e) => e.title),
    })
    return true
  }

  let finalUrl = target.toString()
  try {
    const initial = await safeFetchText(finalUrl, fetchImpl, timeoutMs, maxBytes)
    finalUrl = initial.finalUrl

    if (pushVerifiedCandidate(finalUrl, initial.text, initial.contentType)) {
      return { ok: true, targetUrl: finalUrl, candidates }
    }

    const altLinks = extractAlternateLinks(initial.text, finalUrl).slice(0, 4)
    const probeAltLink = async (index: number): Promise<void> => {
      if (index >= altLinks.length) return
      const alt = altLinks[index]
      if (!seenCandidateUrls.has(normalizeUrl(alt.url))) {
        try {
          const res = await safeFetchText(alt.url, fetchImpl, timeoutMs, maxBytes)
          pushVerifiedCandidate(res.finalUrl, res.text, res.contentType || alt.type, alt.title)
        } catch {
          // ignore failed alternate candidate
        }
      }
      await probeAltLink(index + 1)
    }
    await probeAltLink(0)

    if (candidates.length === 0) {
      const origin = new URL(finalUrl).origin
      const probeFallbackPath = async (index: number): Promise<void> => {
        if (index >= FALLBACK_PATHS.length) return
        const probeUrl = `${origin}${FALLBACK_PATHS[index]}`
        try {
          const res = await safeFetchText(probeUrl, fetchImpl, Math.min(timeoutMs, 5_000), maxBytes)
          if (pushVerifiedCandidate(res.finalUrl, res.text, res.contentType)) return
        } catch {
          // continue next path probe
        }
        await probeFallbackPath(index + 1)
      }
      await probeFallbackPath(0)
    }

    return { ok: candidates.length > 0, targetUrl: finalUrl, candidates }
  } catch (error) {
    const message = error instanceof Error ? error.message : '源发现失败'
    const blockedByGuard = /安全|凭据|http:\/\/ 或 https:\/\//.test(message)
    return {
      ok: false,
      targetUrl: finalUrl,
      candidates,
      blockedByGuard: blockedByGuard || undefined,
      error: message,
    }
  }
}
