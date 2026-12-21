import { readResponseBytesWithinBudget, ResponseByteBudgetError } from '../../src/core/response-byte-budget'
import { isPrivateOrReservedHost } from './url-safety'

const IMAGE_PROXY_MAX_BYTES = 8 * 1024 * 1024

function blockedHost(hostname: string): boolean {
  return isPrivateOrReservedHost(hostname)
}

export function safeImageUrl(raw: string): URL {
  const parsed = new URL(raw)
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('仅支持 http:// 或 https:// 地址')
  if (blockedHost(parsed.hostname)) throw new Error('为保护本机安全，不能访问本地或私有网络地址')
  return parsed
}

export async function proxyImage(rawUrl: string, fetcher = globalThis.fetch): Promise<{ ok: boolean; dataUrl?: string; contentType?: string; error?: string }> {
  try {
    const parsed = safeImageUrl(rawUrl)
    const signal = AbortSignal.timeout(15_000)
    const request = (url: URL) => fetcher(url, { redirect: 'manual', signal, headers: { accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.1' } })
    let url = parsed
    let response = await request(url)
    for (let hops = 0; hops < 5 && response.status >= 300 && response.status < 400; hops += 1) {
      const next = response.headers.get('location')
      if (!next) break
      void response.body?.cancel().catch(() => {})
      url = safeImageUrl(new URL(next, url).href)
      response = await request(url)
    }
    safeImageUrl(response.url || parsed.toString())
    if (!response.ok) {
      void response.body?.cancel().catch(() => {})
      return { ok: false, error: `图片代理返回状态 ${response.status}` }
    }
    const contentType = (response.headers.get('content-type') || '').split(';')[0].toLowerCase()
    if (!['image/avif', 'image/webp', 'image/png', 'image/jpeg', 'image/gif'].includes(contentType)) {
      void response.body?.cancel().catch(() => {})
      return { ok: false, error: '图片代理仅允许常见图片类型' }
    }
    const bytes = await readResponseBytesWithinBudget(response, IMAGE_PROXY_MAX_BYTES, signal)
    const base64 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
    return { ok: true, contentType, dataUrl: `data:${contentType};base64,${base64}` }
  } catch (error) {
    if (error instanceof ResponseByteBudgetError) return { ok: false, error: '图片超过 8 MB 限制' }
    return { ok: false, error: error instanceof Error ? error.message : '图片代理失败' }
  }
}
