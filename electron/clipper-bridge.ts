import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import {
  CLIP_INTENTS,
  CLIP_MAX_FEEDS,
  CLIP_QUOTE_MAX_LENGTH,
  CLIP_TITLE_MAX_LENGTH,
  CLIPPER_BRIDGE_DEFAULT_PORT,
  CLIPPER_BRIDGE_HOST,
  CLIPPER_BRIDGE_MAX_BODY_BYTES,
  CLIPPER_BRIDGE_MAX_PENDING,
  CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES,
  CLIPPER_BRIDGE_PORT_MAX,
  CLIPPER_BRIDGE_PORT_MIN,
  CLIPPER_BRIDGE_RATE_LIMIT_PER_MINUTE,
  CLIPPER_BRIDGE_TOKEN_HEADER,
  CLIPPER_BRIDGE_TOKEN_KEY,
  sanitizeClipperBridgePort,
  type ClipIncomingPayload,
  type ClipIntent,
  type ClipperBridgeClipRequest,
} from '../src/contracts/r37'
import { validatePublicArticleUrl } from './backend/public-url'

export { CLIPPER_BRIDGE_TOKEN_KEY } from '../src/contracts/r37'
export const CLIPPER_BRIDGE_RATE_WINDOW_MS = 60_000
export const CLIPPER_BRIDGE_EXTENSION_ORIGIN_PATTERN = /^(?:chrome|moz)-extension:\/\/[A-Za-z0-9._-]{1,128}$/
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/
const TOKEN_HEADER_LOWER = CLIPPER_BRIDGE_TOKEN_HEADER.toLowerCase()

export { sanitizeClipperBridgePort } from '../src/contracts/r37'

/** 常量时间比较：双方先归一为等长 SHA-256 摘要，再 timingSafeEqual。 */
export function timingSafeClipperTokenEqual(provided: string, expected: string): boolean {
  if (!provided || !expected) return false
  const a = createHash('sha256').update(provided, 'utf8').digest()
  const b = createHash('sha256').update(expected, 'utf8').digest()
  return timingSafeEqual(a, b)
}

export function isAllowedClipperExtensionOrigin(origin: string): boolean {
  return CLIPPER_BRIDGE_EXTENSION_ORIGIN_PATTERN.test(origin)
}

function cleanBoundedText(raw: unknown, maxLength: number): { ok: true; value?: string } | { ok: false } {
  if (raw === undefined || raw === null) return { ok: true }
  if (typeof raw !== 'string') return { ok: false }
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true }
  if (trimmed.length > maxLength || CONTROL_CHARS.test(trimmed)) return { ok: false }
  return { ok: true, value: trimmed }
}

export type ClipperClipPayloadCheck =
  | { ok: true; payload: ClipperBridgeClipRequest }
  | { ok: false; error: string }

/** 校验回环桥载荷：公网 URL、有界摘录/标题、意图白名单、RSS 候选与纯净快照边界。 */
export function parseClipperBridgeClipPayload(raw: unknown): ClipperClipPayloadCheck {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: '载荷必须为 JSON 对象' }
  }
  const rec = raw as Record<string, unknown>
  const urlCheck = validatePublicArticleUrl(rec.url)
  if (!urlCheck.ok) return { ok: false, error: urlCheck.error }
  const titleCheck = cleanBoundedText(rec.title, CLIP_TITLE_MAX_LENGTH)
  if (!titleCheck.ok) return { ok: false, error: '标题无效或过长' }
  const quoteCheck = cleanBoundedText(rec.quote, CLIP_QUOTE_MAX_LENGTH)
  if (!quoteCheck.ok) return { ok: false, error: '摘录无效或超过 1,200 字符' }
  let intent: ClipIntent | undefined
  if (rec.intent !== undefined && rec.intent !== null && rec.intent !== '') {
    if (typeof rec.intent !== 'string' || !(CLIP_INTENTS as readonly string[]).includes(rec.intent)) {
      return { ok: false, error: '剪藏意图无效' }
    }
    intent = rec.intent as ClipIntent
  }
  let feeds: string[] | undefined
  if (rec.feeds !== undefined && rec.feeds !== null) {
    if (!Array.isArray(rec.feeds)) return { ok: false, error: 'RSS 候选格式无效' }
    if (rec.feeds.length > CLIP_MAX_FEEDS) return { ok: false, error: 'RSS 候选超过上限' }
    const seen = new Set<string>()
    const checked: string[] = []
    for (const item of rec.feeds) {
      if (typeof item !== 'string') return { ok: false, error: 'RSS 候选格式无效' }
      const feedCheck = validatePublicArticleUrl(item)
      if (!feedCheck.ok) return { ok: false, error: `RSS 源链接无效：${feedCheck.error}` }
      if (!seen.has(feedCheck.url)) {
        seen.add(feedCheck.url)
        checked.push(feedCheck.url)
      }
    }
    if (checked.length > 0) feeds = checked
  }
  let snapshotHtml: string | undefined
  if (rec.snapshotHtml !== undefined && rec.snapshotHtml !== null && rec.snapshotHtml !== '') {
    if (typeof rec.snapshotHtml !== 'string') return { ok: false, error: '快照内容无效' }
    if (Buffer.byteLength(rec.snapshotHtml, 'utf8') > CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES) {
      return { ok: false, error: '快照超过 1.5 MB 上限' }
    }
    if (rec.snapshotHtml.includes('\u0000')) return { ok: false, error: '快照包含非法字符' }
    snapshotHtml = rec.snapshotHtml
  }
  return {
    ok: true,
    payload: {
      url: urlCheck.url,
      ...(titleCheck.value ? { title: titleCheck.value } : {}),
      ...(quoteCheck.value ? { quote: quoteCheck.value } : {}),
      ...(intent ? { intent } : {}),
      ...(feeds ? { feeds } : {}),
      ...(snapshotHtml ? { snapshotHtml } : {}),
    },
  }
}

type OriginCheck = { kind: 'none' } | { kind: 'extension'; origin: string } | { kind: 'invalid' }

function checkOriginHeader(req: IncomingMessage): OriginCheck {
  const values = req.headersDistinct?.origin
  if (!values || values.length === 0) return { kind: 'none' }
  if (values.length !== 1) return { kind: 'invalid' }
  const raw = values[0]?.trim() ?? ''
  if (!raw) return { kind: 'none' }
  if (!isAllowedClipperExtensionOrigin(raw)) return { kind: 'invalid' }
  return { kind: 'extension', origin: raw }
}

export interface ClipperBridgeOptions {
  /** 期望的配对 Token（由主进程从 safeStorage 读取）；未配置时所有端点一律 401。 */
  getToken: () => string | null
  /** 校验通过并进入待确认队列后回调（用于聚焦主窗并推送 `r37:clip-incoming`）。 */
  onClip?: (clip: ClipIncomingPayload) => void
  onError?: (error: unknown) => void
  now?: () => number
  host?: string
  maxPending?: number
  rateLimitPerMinute?: number
}

export interface ClipperBridgeStartResult {
  ok: boolean
  port: number
  url: string
  error?: string
}

/**
 * R37 本机回环接收端：仅绑定 127.0.0.1，默认关闭，全端点强制 Host / Origin / Token 校验；
 * 通过校验的剪藏只进入内存待确认队列并回调预填面板，绝不直接写库或代为联网。
 */
export class ClipperBridgeServer {
  private readonly options: ClipperBridgeOptions
  private readonly now: () => number
  private readonly maxPending: number
  private readonly rateLimit: number
  private server: Server | null = null
  private activePort: number = CLIPPER_BRIDGE_DEFAULT_PORT
  private listening = false
  private pending: ClipIncomingPayload[] = []
  private rateHits: number[] = []

  constructor(options: ClipperBridgeOptions) {
    if (options.host !== undefined && options.host !== CLIPPER_BRIDGE_HOST) {
      throw new Error(`剪藏回环接收端只允许绑定 ${CLIPPER_BRIDGE_HOST}，拒绝监听 ${options.host}。`)
    }
    this.options = options
    this.now = options.now ?? (() => Date.now())
    this.maxPending = options.maxPending ?? CLIPPER_BRIDGE_MAX_PENDING
    this.rateLimit = options.rateLimitPerMinute ?? CLIPPER_BRIDGE_RATE_LIMIT_PER_MINUTE
  }

  isRunning(): boolean {
    return this.listening
  }

  getPort(): number {
    return this.activePort
  }

  pendingCount(): number {
    return this.pending.length
  }

  consumePending(): ClipIncomingPayload[] {
    return this.pending.splice(0, this.pending.length)
  }

  start(port: number = CLIPPER_BRIDGE_DEFAULT_PORT): Promise<ClipperBridgeStartResult> {
    if (this.listening && this.server) {
      return Promise.resolve({ ok: true, port: this.activePort, url: `http://${CLIPPER_BRIDGE_HOST}:${this.activePort}` })
    }
    const requested = Number(port)
    if (!Number.isInteger(requested) || (requested !== 0 && (requested < CLIPPER_BRIDGE_PORT_MIN || requested > CLIPPER_BRIDGE_PORT_MAX))) {
      return Promise.resolve({
        ok: false,
        port: CLIPPER_BRIDGE_DEFAULT_PORT,
        url: '',
        error: '端口须在 1024–65535 之间',
      })
    }
    const server = createServer((req, res) => {
      void this.handleRequest(req, res).catch((error) => {
        this.options.onError?.(error)
        if (!res.headersSent) this.sendJson(res, 500, { ok: false, error: 'internal_error' })
        else {
          try { res.end() } catch { /* ignore */ }
        }
      })
    })
    server.requestTimeout = 15_000
    server.headersTimeout = 10_000

    return new Promise<ClipperBridgeStartResult>((resolve) => {
      let settled = false
      const onError = (error: NodeJS.ErrnoException) => {
        if (settled) return
        settled = true
        server.removeListener('listening', onListening)
        try { server.close() } catch { /* ignore */ }
        resolve({
          ok: false,
          port: requested === 0 ? CLIPPER_BRIDGE_DEFAULT_PORT : requested,
          url: '',
          error: error.code === 'EADDRINUSE'
            ? `回环端口 ${requested} 已被占用，请更换端口后重试。`
            : `本机回环接收端启动失败：${error.message}`,
        })
      }
      const onListening = () => {
        if (settled) return
        settled = true
        server.removeListener('error', onError)
        const address = server.address()
        this.activePort = address && typeof address === 'object' ? address.port : requested
        this.server = server
        this.listening = true
        resolve({ ok: true, port: this.activePort, url: `http://${CLIPPER_BRIDGE_HOST}:${this.activePort}` })
      }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(requested, CLIPPER_BRIDGE_HOST)
    })
  }

  async close(): Promise<void> {
    const server = this.server
    this.server = null
    this.listening = false
    this.rateHits = []
    if (!server) return
    try {
      server.closeAllConnections?.()
    } catch {
      // ignore
    }
    await new Promise<void>((resolve) => {
      try {
        server.close(() => resolve())
      } catch {
        resolve()
      }
    })
  }

  private sendJson(res: ServerResponse, status: number, payload: unknown, extraHeaders?: Record<string, string>): void {
    if (res.headersSent) return
    const body = JSON.stringify(payload)
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Connection', 'close')
    if (extraHeaders) {
      for (const [key, value] of Object.entries(extraHeaders)) res.setHeader(key, value)
    }
    res.end(body)
  }

  private reject(res: ServerResponse, status: number, error: string, extraHeaders?: Record<string, string>): void {
    this.sendJson(res, status, { ok: false, error }, extraHeaders)
  }

  private checkHost(req: IncomingMessage): boolean {
    const values = req.headersDistinct?.host
    if (!values || values.length !== 1) return false
    const host = values[0]?.toLowerCase()
    return host === `${CLIPPER_BRIDGE_HOST}:${this.activePort}`
  }

  private checkToken(req: IncomingMessage): boolean {
    const values = req.headersDistinct?.[TOKEN_HEADER_LOWER]
    if (!values || values.length !== 1) return false
    const provided = values[0]?.trim() ?? ''
    if (!provided) return false
    const expected = this.options.getToken()
    if (!expected) return false
    return timingSafeClipperTokenEqual(provided, expected)
  }

  private async readBody(req: IncomingMessage): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
    return new Promise((resolve) => {
      let size = 0
      const chunks: Buffer[] = []
      let settled = false
      const finish = (value: { ok: true; text: string } | { ok: false; status: number; error: string }) => {
        if (settled) return
        settled = true
        resolve(value)
      }
      req.on('data', (chunk: Buffer) => {
        if (settled) return
        size += chunk.length
        if (size > CLIPPER_BRIDGE_MAX_BODY_BYTES) {
          finish({ ok: false, status: 413, error: 'payload_too_large' })
          req.resume()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => finish({ ok: true, text: Buffer.concat(chunks).toString('utf8') }))
      req.on('error', () => finish({ ok: false, status: 400, error: 'bad_request' }))
      req.on('aborted', () => finish({ ok: false, status: 400, error: 'bad_request' }))
    })
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // 1) Host 必须精确为 127.0.0.1:<activePort>，阻断 DNS 重绑定与 localhost/外部 Host。
    if (!this.checkHost(req)) {
      this.reject(res, 403, 'forbidden')
      return
    }
    // 2) Origin 仅放行空值或浏览器扩展 Origin；硬拒 http(s)/null/file 等网页来源。
    const origin = checkOriginHeader(req)
    if (origin.kind === 'invalid') {
      this.reject(res, 403, 'forbidden')
      return
    }
    if (origin.kind === 'extension') {
      res.setHeader('Access-Control-Allow-Origin', origin.origin)
      res.setHeader('Vary', 'Origin')
    }
    const method = (req.method ?? 'GET').toUpperCase()
    let pathname = '/'
    try {
      pathname = new URL(req.url ?? '/', `http://${CLIPPER_BRIDGE_HOST}`).pathname
    } catch {
      this.reject(res, 400, 'bad_request')
      return
    }
    // 浏览器扩展预检（自定义头会触发）：仅允许合法扩展 Origin，不要求携带 Token。
    if (method === 'OPTIONS') {
      if (origin.kind !== 'extension') {
        this.reject(res, 403, 'forbidden')
        return
      }
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', `Content-Type, ${CLIPPER_BRIDGE_TOKEN_HEADER}`)
      res.setHeader('Access-Control-Max-Age', '600')
      this.sendJson(res, 204, {})
      return
    }
    // 3) 全端点（含 GET /v1/ping）强校配对 Token；未配置口令时一律 401。
    if (!this.checkToken(req)) {
      this.reject(res, 401, 'unauthorized')
      return
    }
    if (method === 'GET' && pathname === '/v1/ping') {
      this.sendJson(res, 200, {
        ok: true,
        service: 'glassnews-clipper-bridge',
        version: 1,
        pendingCount: this.pending.length,
      })
      return
    }
    if (pathname === '/v1/clip') {
      if (method !== 'POST') {
        this.reject(res, 405, 'method_not_allowed')
        return
      }
      await this.handleClip(req, res)
      return
    }
    this.reject(res, 404, 'not_found')
  }

  private async handleClip(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const contentType = String(req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') {
      this.reject(res, 415, 'unsupported_media_type')
      return
    }
    const nowMs = this.now()
    while (this.rateHits.length > 0 && nowMs - this.rateHits[0]! >= CLIPPER_BRIDGE_RATE_WINDOW_MS) {
      this.rateHits.shift()
    }
    if (this.rateHits.length >= this.rateLimit) {
      const retryAfter = Math.max(1, Math.ceil((CLIPPER_BRIDGE_RATE_WINDOW_MS - (nowMs - this.rateHits[0]!)) / 1000))
      this.reject(res, 429, 'rate_limited', { 'Retry-After': String(retryAfter) })
      return
    }
    if (this.pending.length >= this.maxPending) {
      this.reject(res, 429, 'queue_full')
      return
    }
    this.rateHits.push(nowMs)
    const body = await this.readBody(req)
    if (!body.ok) {
      this.reject(res, body.status, body.error)
      return
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(body.text)
    } catch {
      this.reject(res, 400, 'invalid_json')
      return
    }
    const checked = parseClipperBridgeClipPayload(parsed)
    if (!checked.ok) {
      this.reject(res, 400, 'invalid_payload', { 'X-GlassNews-Error': 'invalid' })
      return
    }
    const clip: ClipIncomingPayload = {
      id: `clip-${randomUUID()}`,
      source: 'bridge',
      ...checked.payload,
      receivedAt: new Date(nowMs).toISOString(),
    }
    this.pending.push(clip)
    try {
      this.options.onClip?.(clip)
    } catch (error) {
      this.options.onError?.(error)
    }
    this.sendJson(res, 202, { ok: true, id: clip.id, pendingCount: this.pending.length })
  }
}
