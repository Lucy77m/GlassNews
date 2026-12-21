import { assertSafePublicUrl } from '@/core/url-safety'

export function safeReaderImageOriginal(raw: string): string | undefined {
  if (!/^https:\/\//i.test(raw) || /[\\\s\u0000-\u001f\u007f]/.test(raw)) return undefined
  try {
    const url = assertSafePublicUrl(raw, { requireHttps: true })
    if (!url.hostname.includes('.') || url.hostname.endsWith('.') || url.port) return undefined
    return url.href
  } catch {
    return undefined
  }
}
