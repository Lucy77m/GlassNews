import { bytesToBase64 } from './sync-crypto-pure'
import { assertSafeSelfHostedUrl } from './url-safety'

const textEncoder = new TextEncoder()

export interface WebdavResponse {
  ok: boolean
  status: number
  text: string
  etag?: string | null
}

export interface WebdavFetchInit {
  method: string
  headers: Record<string, string>
  body?: string
  redirect: 'error'
  signal?: AbortSignal
}

export type WebdavFetchImpl = (url: string, init: WebdavFetchInit) => Promise<WebdavResponse>

export interface WebdavClientOptions {
  baseUrl: string
  username: string
  password: string
  remotePath?: string
  allowLanSelfHosted?: boolean
  fetchImpl?: WebdavFetchImpl
  timeoutMs?: number
}

export interface WebdavPutResult {
  ok: boolean
  status: number
  etag?: string | null
  conflict?: boolean
  error?: string
}

const defaultFetchImpl: WebdavFetchImpl = async (url, init) => {
  const response = await fetch(url, init as RequestInit)
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      text: await response.text(),
      etag: response.headers.get('etag'),
    }
  }
  return {
    ok: true,
    status: response.status,
    text: await response.text(),
    etag: response.headers.get('etag'),
  }
}

function normalizeRemotePath(raw: string): string {
  const segments = String(raw ?? '')
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s && s !== '.' && s !== '..' && !s.includes('://') && !s.includes('\\'))
  return segments.length > 0 ? `/${segments.join('/')}` : ''
}

function encodeBasicAuth(username: string, password: string): string {
  return `Basic ${bytesToBase64(textEncoder.encode(`${username}:${password}`))}`
}

/**
 * 纯 TypeScript WebDAV 客户端（RFC 4918，零 Node/Buffer 依赖）：
 * - 仅 `PROPFIND` / `MKCOL` / `GET` / `PUT` / `DELETE`；
 * - `ETag` / `If-Match` 乐观锁，412 显式返回冲突；
 * - 所有请求 `redirect: 'error'`，基址经 `assertSafeSelfHostedUrl` SSRF 护栏校验。
 */
export class WebdavClient {
  private readonly origin: string
  private readonly basePath: string
  private readonly remotePath: string
  private readonly authHeader: string
  private readonly fetchImpl: WebdavFetchImpl
  private readonly timeoutMs: number

  constructor(options: WebdavClientOptions) {
    const safe = assertSafeSelfHostedUrl(options.baseUrl, { allowLan: options.allowLanSelfHosted === true })
    this.origin = safe.origin
    this.basePath = safe.pathname.replace(/\/+$/, '')
    this.remotePath = normalizeRemotePath(options.remotePath ?? '/glassnews-sync')
    this.authHeader = encodeBasicAuth(options.username, options.password)
    this.fetchImpl = options.fetchImpl ?? defaultFetchImpl
    this.timeoutMs = options.timeoutMs ?? 15_000
  }

  private resolveUrl(relativePath: string): string {
    const clean = normalizeRemotePath(relativePath)
    return `${this.origin}${this.basePath}${this.remotePath}${clean}`
  }

  private async requestFullPath(
    fullPath: string,
    init: { method: string; headers?: Record<string, string>; body?: string },
  ): Promise<WebdavResponse> {
    const url = `${this.origin}${fullPath}`
    let signal: AbortSignal | undefined
    try {
      signal = AbortSignal.timeout(this.timeoutMs)
    } catch {
      signal = undefined
    }
    return this.fetchImpl(url, {
      method: init.method,
      headers: {
        Authorization: this.authHeader,
        ...(init.headers ?? {}),
      },
      ...(init.body !== undefined ? { body: init.body } : {}),
      redirect: 'error',
      signal,
    })
  }

  private async request(
    relativePath: string,
    init: { method: string; headers?: Record<string, string>; body?: string },
  ): Promise<WebdavResponse> {
    const clean = normalizeRemotePath(relativePath)
    return this.requestFullPath(`${this.basePath}${this.remotePath}${clean}`, init)
  }

  async ensureCollection(relativePath = ''): Promise<void> {
    const rootSegments = this.remotePath.split('/').filter(Boolean)
    const relSegments = normalizeRemotePath(relativePath).split('/').filter(Boolean)
    const allSegments = [...rootSegments, ...relSegments]
    let current = this.basePath
    for (const segment of allSegments) {
      current = `${current}/${segment}`
      const res = await this.requestFullPath(current, { method: 'MKCOL' })
      if (res.status === 201 || res.status === 200 || res.status === 204 || res.status === 405) continue
      if (res.status >= 300 && res.status < 400) {
        throw new Error(`WebDAV MKCOL 拒绝重定向（HTTP ${res.status}）`)
      }
      throw new Error(`WebDAV MKCOL 失败（HTTP ${res.status}）`)
    }
  }

  async getText(relativePath: string): Promise<{ text: string; etag: string | null; status: number } | null> {
    const res = await this.request(relativePath, { method: 'GET' })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`WebDAV GET 失败（HTTP ${res.status}）`)
    return { text: res.text, etag: res.etag ?? null, status: res.status }
  }

  async putText(
    relativePath: string,
    text: string,
    options: { ifMatch?: string | null; ifNoneMatch?: '*'; contentType?: string } = {},
  ): Promise<WebdavPutResult> {
    const headers: Record<string, string> = {
      'Content-Type': options.contentType ?? 'application/json; charset=utf-8',
    }
    if (options.ifMatch) headers['If-Match'] = options.ifMatch
    else if (options.ifNoneMatch) headers['If-None-Match'] = options.ifNoneMatch
    const res = await this.request(relativePath, { method: 'PUT', headers, body: text })
    if (res.status === 412) {
      return { ok: false, status: res.status, conflict: true, error: '远端同步文件已被其他设备修改（ETag 冲突）' }
    }
    if (!res.ok) {
      return { ok: false, status: res.status, error: `WebDAV PUT 失败（HTTP ${res.status}）` }
    }
    return { ok: true, status: res.status, etag: res.etag ?? null }
  }

  async propfind(relativePath = ''): Promise<Array<{ href: string; etag: string | null }>> {
    const res = await this.request(relativePath, {
      method: 'PROPFIND',
      headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
      body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/><d:resourcetype/></d:prop></d:propfind>',
    })
    if (!res.ok && res.status !== 207) throw new Error(`WebDAV PROPFIND 失败（HTTP ${res.status}）`)
    const entries: Array<{ href: string; etag: string | null }> = []
    for (const match of res.text.matchAll(/<(?:d:|D:)?response\b[\s\S]*?<\/(?:d:|D:)?response>/g)) {
      const block = match[0]
      const href = block.match(/<(?:d:|D:)?href>([\s\S]*?)<\/(?:d:|D:)?href>/)?.[1]?.trim() ?? ''
      const etag = block.match(/<(?:d:|D:)?getetag>([\s\S]*?)<\/(?:d:|D:)?getetag>/)?.[1]?.trim() ?? null
      if (href) entries.push({ href, etag })
    }
    return entries
  }

  async delete(relativePath: string): Promise<boolean> {
    const res = await this.request(relativePath, { method: 'DELETE' })
    return res.ok || res.status === 404
  }
}
