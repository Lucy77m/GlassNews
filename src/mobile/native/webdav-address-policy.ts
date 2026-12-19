import { checkSafeSelfHostedUrl, isLoopbackHost } from '@/core/url-safety'

export const WEBDAV_UNSAFE_ADDRESS = 'webdav_unsafe_address'

/** Base URLs contain only scheme, authority and path; WebdavClient never uses search or hash. */
export function parseMobileWebdavAddress(raw: string): URL | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  if (!value || value.includes('?') || value.includes('#') || /[\u0000-\u0020\u007f]/.test(value)) return null
  const checked = checkSafeSelfHostedUrl(value, { allowLan: true })
  if (!checked.ok || checked.url.protocol !== 'https:' || isLoopbackHost(checked.url.hostname)) return null
  return checked.url
}

export function safeMobileWebdavAddressForExport(raw: unknown): string {
  return typeof raw === 'string' && parseMobileWebdavAddress(raw) ? raw.trim() : ''
}
