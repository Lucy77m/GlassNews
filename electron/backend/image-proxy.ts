import { isIP } from 'node:net'

function blockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/[\[\]]/g, '')
  if (host === 'localhost' || host.endsWith('.local') || host === 'metadata.google.internal') return true
  const version = isIP(host)
  if (version === 4) {
    const p = host.split('.').map(Number)
    return p[0] === 0 || p[0] === 10 || p[0] === 127 || (p[0] === 169 && p[1] === 254) || (p[0] === 192 && p[1] === 168) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31)
  }
  return version === 6 && (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:'))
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
      await response.body?.cancel()
      url = safeImageUrl(new URL(next, url).href)
      response = await request(url)
    }
    safeImageUrl(response.url || parsed.toString())
    if (!response.ok) return { ok: false, error: `图片代理返回状态 ${response.status}` }
    const contentType = (response.headers.get('content-type') || '').split(';')[0].toLowerCase()
    if (!['image/avif', 'image/webp', 'image/png', 'image/jpeg', 'image/gif'].includes(contentType)) return { ok: false, error: '图片代理仅允许常见图片类型' }
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength > 8 * 1024 * 1024) return { ok: false, error: '图片超过 8 MB 限制' }
    return { ok: true, contentType, dataUrl: `data:${contentType};base64,${Buffer.from(bytes).toString('base64')}` }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '图片代理失败' }
  }
}
