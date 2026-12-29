import { resolve } from 'node:path'
import { app as electronApp } from 'electron'
import type {
  DeepLinkEventPayload,
  DeepLinkProtocolStatus,
  DeepLinkRoute,
} from '../src/contracts/r23'
import {
  CLIP_INTENTS,
  CLIP_MAX_URL_LENGTH,
  CLIP_QUOTE_MAX_LENGTH,
  type ClipIntent,
} from '../src/contracts/r37'
import { validatePublicArticleUrl } from './backend/public-url'
import { isPortableBuild } from './release-config'
import { GLASSNEWS_PROTOCOL, isSafeDeepLinkId } from './deep-link-format'

export { validatePublicArticleUrl } from './backend/public-url'

export type DeepLinkParseResult =
  | { ok: true; route: DeepLinkRoute }
  | { ok: false; error: string }

const MAX_URL_LENGTH = 2048
const CONTROL_OR_SPACE = /[\s\u0000-\u001f\u007f]/
const QUOTE_CONTROL = /[\u0000-\u001f\u007f]/
const MAX_PENDING = 30

function isClipRouteRaw(raw: string): boolean {
  return new RegExp(`^${GLASSNEWS_PROTOCOL}://clip(?:[/?#]|$)`, 'i').test(raw)
}

function parseClipExtras(parsed: URL): { ok: true; extras: Pick<Extract<DeepLinkRoute, { kind: 'clip' }>, 'quote' | 'intent' | 'feed'> } | { ok: false; error: string } {
  const extras: Pick<Extract<DeepLinkRoute, { kind: 'clip' }>, 'quote' | 'intent' | 'feed'> = {}
  const quoteRaw = parsed.searchParams.get('quote')
  if (quoteRaw !== null && quoteRaw !== '') {
    const quote = quoteRaw.trim()
    if (!quote || quote.length > CLIP_QUOTE_MAX_LENGTH || QUOTE_CONTROL.test(quote)) {
      return { ok: false, error: '摘录无效（须不超过 1,200 字符且不含控制字符）' }
    }
    extras.quote = quote
  }
  const intentRaw = parsed.searchParams.get('intent')
  if (intentRaw !== null && intentRaw !== '') {
    if (!(CLIP_INTENTS as readonly string[]).includes(intentRaw)) {
      return { ok: false, error: '剪藏意图无效' }
    }
    extras.intent = intentRaw as ClipIntent
  }
  const feedRaw = parsed.searchParams.get('feed')
  if (feedRaw !== null && feedRaw !== '') {
    const feedCheck = validatePublicArticleUrl(feedRaw)
    if (!feedCheck.ok) return { ok: false, error: `RSS 源链接无效：${feedCheck.error}` }
    extras.feed = feedCheck.url
  }
  return { ok: true, extras }
}

function cleanRouteText(raw: string, maxLen: number): string | null {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > maxLen) return null
  if (/[\u0000-\u001f\u007f<>]/.test(trimmed)) return null
  return trimmed
}

/** 解析只读 `glassnews://` 路由；`clip` 仅返回路由数据，绝不写库或抓网。 */
export function parseGlassNewsDeepLink(rawUrl: unknown): DeepLinkParseResult {
  const raw = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!raw) return { ok: false, error: '缺少深度链接' }
  const maxRawLength = isClipRouteRaw(raw) ? CLIP_MAX_URL_LENGTH : MAX_URL_LENGTH
  if (raw.length > maxRawLength) return { ok: false, error: '深度链接过长' }
  if (!new RegExp(`^${GLASSNEWS_PROTOCOL}://`, 'i').test(raw)) {
    return { ok: false, error: '仅支持 glassnews:// 协议' }
  }
  if (CONTROL_OR_SPACE.test(raw)) return { ok: false, error: '深度链接包含非法字符' }
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return { ok: false, error: '深度链接格式无效' }
  }
  if (parsed.protocol !== `${GLASSNEWS_PROTOCOL}:`) {
    return { ok: false, error: '仅支持 glassnews:// 协议' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: '深度链接不得包含凭据' }
  }
  // 拒绝点段与编码斜杠，避免 URL 规范化把 `../` 折叠成看似合法的路由 ID。
  const rawPath = raw.replace(new RegExp(`^${GLASSNEWS_PROTOCOL}://[^/?#]*`, 'i'), '').split(/[?#]/)[0] ?? ''
  for (const segment of rawPath.split('/')) {
    if (!segment) continue
    let decodedSegment: string
    try {
      decodedSegment = decodeURIComponent(segment)
    } catch {
      return { ok: false, error: '深度链接编码无效' }
    }
    if (
      decodedSegment === '.' ||
      decodedSegment === '..' ||
      decodedSegment.includes('/') ||
      decodedSegment.includes('\\')
    ) {
      return { ok: false, error: '深度链接包含非法路径段' }
    }
  }
  const host = parsed.hostname.toLowerCase()
  const segments = parsed.pathname.split('/').filter(Boolean)

  const readSingleId = (): string | null => {
    if (segments.length !== 1) return null
    let decoded: string
    try {
      decoded = decodeURIComponent(segments[0]!)
    } catch {
      return null
    }
    return isSafeDeepLinkId(decoded) ? decoded.trim() : null
  }

  if (host === 'topic') {
    const id = readSingleId()
    return id ? { ok: true, route: { kind: 'topic', id } } : { ok: false, error: '议题 ID 无效' }
  }
  if (host === 'dossier') {
    const id = readSingleId()
    return id ? { ok: true, route: { kind: 'dossier', id } } : { ok: false, error: '选题单 ID 无效' }
  }
  if (host === 'entity') {
    if (segments.length === 0) return { ok: false, error: '实体名称无效' }
    let decoded: string
    try {
      decoded = decodeURIComponent(segments.join('/'))
    } catch {
      return { ok: false, error: '实体名称编码无效' }
    }
    const name = cleanRouteText(decoded, 120)
    return name ? { ok: true, route: { kind: 'entity', name } } : { ok: false, error: '实体名称无效' }
  }
  if (host === 'rumors' || host === 'radar') {
    if (segments.length > 0) return { ok: false, error: '该只读路由不接受子路径' }
    return { ok: true, route: { kind: host } }
  }
  if (host === 'search') {
    const q = cleanRouteText(parsed.searchParams.get('q') ?? '', 200)
    return q ? { ok: true, route: { kind: 'search', q } } : { ok: false, error: '检索词为空或无效' }
  }
  if (host === 'article' || host === 'clip') {
    const urlCheck = validatePublicArticleUrl(parsed.searchParams.get('url') ?? '')
    if (!urlCheck.ok) return { ok: false, error: urlCheck.error }
    const titleRaw = parsed.searchParams.get('title') ?? ''
    const title = titleRaw ? cleanRouteText(titleRaw, 200) ?? undefined : undefined
    if (host === 'article') {
      return { ok: true, route: { kind: 'article', url: urlCheck.url, ...(title ? { title } : {}) } }
    }
    const extras = parseClipExtras(parsed)
    if (!extras.ok) return extras
    const route: DeepLinkRoute = {
      kind: 'clip',
      url: urlCheck.url,
      ...(title ? { title } : {}),
      ...extras.extras,
    }
    return { ok: true, route }
  }
  return { ok: false, error: '未知的 glassnews 路由' }
}

export function extractDeepLinkFromArgv(argv: readonly string[] | null | undefined): string | null {
  if (!Array.isArray(argv)) return null
  for (const arg of argv) {
    if (typeof arg !== 'string') continue
    const trimmed = arg.trim().replace(/^["']|["']$/g, '')
    if (new RegExp(`^${GLASSNEWS_PROTOCOL}://`, 'i').test(trimmed)) return trimmed
  }
  return null
}

export interface ProtocolAppLike {
  setAsDefaultProtocolClient: (protocol: string, path?: string, args?: string[]) => boolean
  removeAsDefaultProtocolClient: (protocol: string) => boolean
}

export interface ProtocolRegistrationOptions {
  enabled?: boolean
  env?: NodeJS.ProcessEnv
  isPackaged?: boolean
  appLike?: ProtocolAppLike
}

/**
 * 注册 / 注销 `glassnews://` 系统协议：
 * 便携版（`isPortableBuild()`）严禁调用 `setAsDefaultProtocolClient` 或写注册表，直接返回未注册状态。
 */
export function registerGlassNewsProtocolHandler(
  options: ProtocolRegistrationOptions = {},
): DeepLinkProtocolStatus {
  const env = options.env ?? process.env
  const portable = isPortableBuild(env)
  const enabled = options.enabled !== false
  if (portable) {
    return { portable: true, supported: false, enabled, registered: false }
  }
  const target: ProtocolAppLike = options.appLike ?? electronApp
  const isPackaged = options.isPackaged ?? electronApp.isPackaged === true
  try {
    if (!enabled) {
      target.removeAsDefaultProtocolClient(GLASSNEWS_PROTOCOL)
      return { portable: false, supported: true, enabled: false, registered: false }
    }
    let ok = false
    if (!isPackaged && process.defaultApp === true && process.argv[1]) {
      ok = target.setAsDefaultProtocolClient(GLASSNEWS_PROTOCOL, process.execPath, [resolve(process.argv[1])])
    } else {
      ok = target.setAsDefaultProtocolClient(GLASSNEWS_PROTOCOL)
    }
    return { portable: false, supported: true, enabled: true, registered: Boolean(ok) }
  } catch {
    return { portable: false, supported: true, enabled, registered: false }
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function readEnabledFlag(rawSettings: unknown): boolean {
  const desktop = asRecord(asRecord(rawSettings).desktop)
  return desktop.enableProtocolHandler !== false
}

export function getDefaultDeepLinkStatus(rawSettings?: unknown): DeepLinkProtocolStatus {
  const portable = isPortableBuild()
  return {
    portable,
    supported: !portable,
    enabled: readEnabledFlag(rawSettings),
    registered: false,
  }
}

export interface DeepLinkRuntimeDeps {
  appLike?: ProtocolAppLike
  getSettings?: () => unknown
  isAppReady?: () => boolean
  focusMainWindow?: () => void
  sendToRenderer?: (payload: DeepLinkEventPayload) => void
  env?: NodeJS.ProcessEnv
  isPackaged?: boolean
  now?: () => Date
  logger?: (message: string, error?: unknown) => void
}

/**
 * 深度链接收件箱与运行时：负责冷启动 argv、`second-instance`、macOS `open-url` 的
 * 统一排队、去重与渲染进程投递；渲染进程尚未就绪时只入队，由 `consumePending` 一次取走。
 */
export class DeepLinkRuntime {
  private pending: DeepLinkEventPayload[] = []
  private rendererReady = false
  private status: DeepLinkProtocolStatus
  private readonly deps: DeepLinkRuntimeDeps

  constructor(deps: DeepLinkRuntimeDeps = {}) {
    this.deps = deps
    const env = deps.env ?? process.env
    const portable = isPortableBuild(env)
    this.status = {
      portable,
      supported: !portable,
      enabled: readEnabledFlag(deps.getSettings?.()),
      registered: false,
    }
  }

  getStatus(): DeepLinkProtocolStatus {
    return { ...this.status }
  }

  getPendingCount(): number {
    return this.pending.length
  }

  configureRegistration(prefetchedSettings?: unknown): DeepLinkProtocolStatus {
    const settings = prefetchedSettings ?? this.deps.getSettings?.()
    this.status = registerGlassNewsProtocolHandler({
      enabled: readEnabledFlag(settings),
      env: this.deps.env,
      isPackaged: this.deps.isPackaged,
      appLike: this.deps.appLike,
    })
    return this.getStatus()
  }

  bootstrapArgv(argv: readonly string[]): DeepLinkEventPayload | null {
    const url = extractDeepLinkFromArgv(argv)
    if (!url) return null
    const parsed = parseGlassNewsDeepLink(url)
    if (!parsed.ok) {
      this.deps.logger?.('ignored invalid glassnews deep link from argv', parsed.error)
      return null
    }
    const payload = this.buildPayload(parsed.route, url)
    this.enqueue(payload)
    return payload
  }

  handleSecondInstance(argv: readonly string[]): DeepLinkParseResult | null {
    const url = extractDeepLinkFromArgv(argv)
    if (!url) return null
    return this.handleIncomingUrl(url)
  }

  handleIncomingUrl(rawUrl: unknown): DeepLinkParseResult {
    const parsed = parseGlassNewsDeepLink(rawUrl)
    if (!parsed.ok) {
      this.deps.logger?.('ignored invalid glassnews deep link', parsed.error)
      return parsed
    }
    const payload = this.buildPayload(parsed.route, String(rawUrl).trim())
    this.emit(payload)
    this.tryFocus()
    return parsed
  }

  markRendererUnavailable(): void {
    this.rendererReady = false
  }

  consumePending(): DeepLinkEventPayload[] {
    this.rendererReady = true
    return this.pending.splice(0, this.pending.length)
  }

  private buildPayload(route: DeepLinkRoute, rawUrl: string): DeepLinkEventPayload {
    const now = this.deps.now ? this.deps.now() : new Date()
    const maxRaw = route.kind === 'clip' ? CLIP_MAX_URL_LENGTH : MAX_URL_LENGTH
    return { route, rawUrl: rawUrl.slice(0, maxRaw), receivedAt: now.toISOString() }
  }

  private enqueue(payload: DeepLinkEventPayload): void {
    if (this.rendererReady) {
      this.trySend(payload)
      return
    }
    this.pending.push(payload)
    if (this.pending.length > MAX_PENDING) {
      this.pending.splice(0, this.pending.length - MAX_PENDING)
    }
  }

  private emit(payload: DeepLinkEventPayload): void {
    this.enqueue(payload)
  }

  private trySend(payload: DeepLinkEventPayload): void {
    try {
      this.deps.sendToRenderer?.(payload)
    } catch (error) {
      this.pending.push(payload)
      this.deps.logger?.('failed to send deep link to renderer', error)
    }
  }

  private tryFocus(): void {
    try {
      if (this.deps.isAppReady && !this.deps.isAppReady()) return
      this.deps.focusMainWindow?.()
    } catch (error) {
      this.deps.logger?.('failed to focus main window for deep link', error)
    }
  }
}

let runtimeSingleton: DeepLinkRuntime | null = null

export function initializeDeepLinkRuntime(
  deps: DeepLinkRuntimeDeps = {},
  argv: readonly string[] = process.argv,
): DeepLinkRuntime {
  const runtime = new DeepLinkRuntime(deps)
  runtime.bootstrapArgv(argv)
  const emitter = deps.appLike as unknown as
    | { on?: (event: string, listener: (...args: any[]) => void) => unknown }
    | undefined
  if (emitter && typeof emitter.on === 'function') {
    emitter.on('open-url', (event: { preventDefault?: () => void }, url: unknown) => {
      try {
        if (event && typeof event.preventDefault === 'function') event.preventDefault()
      } catch {
        // ignore
      }
      if (typeof url === 'string' && url) runtime.handleIncomingUrl(url)
    })
  }
  runtimeSingleton = runtime
  return runtime
}

export function getDeepLinkRuntime(): DeepLinkRuntime | null {
  return runtimeSingleton
}

export function resetDeepLinkRuntimeForTests(): void {
  runtimeSingleton = null
}
