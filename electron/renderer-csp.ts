import { session } from 'electron'
import { join } from 'node:path'

export function installRendererCsp(isDev: boolean): void {
  const devRendererUrl = isDev ? process.env.ELECTRON_RENDERER_URL : undefined
  let devOrigin: string | null = null
  if (devRendererUrl) {
    try {
      devOrigin = new URL(devRendererUrl).origin
    } catch {
      devOrigin = null
    }
  }

  const cspDirectives = isDev
    ? [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
        "worker-src 'self' blob:",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self' data: blob: http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*",
        "media-src 'self' data: blob:",
        "object-src 'none'",
        "base-uri 'self'",
      ].join('; ')
    : [
        "default-src 'self'",
        "script-src 'self' blob:",
        "worker-src 'self' blob:",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self' data: blob:",
        "media-src 'self' data: blob:",
        "object-src 'none'",
        "base-uri 'self'",
      ].join('; ')

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const isLocalRenderer =
      details.url.startsWith('file://') ||
      (devOrigin !== null && details.url.startsWith(devOrigin))
    if (!isLocalRenderer) {
      callback({ responseHeaders: details.responseHeaders })
      return
    }
    const headers: Record<string, string[]> = { ...(details.responseHeaders ?? {}) }
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === 'content-security-policy') {
        delete headers[key]
      }
    }
    headers['Content-Security-Policy'] = [cspDirectives]
    callback({ responseHeaders: headers })
  })
}
