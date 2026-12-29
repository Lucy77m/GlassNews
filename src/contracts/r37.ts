import type { LocalDocFormat, LocalImportedDocMeta } from './r23'
export type { LocalDocFormat } from './r23'

/**
 * R37：外部网页到本机资料库采集闭环契约。
 * 浏览器伴侣扩展、`glassnews://clip` 与本机回环桥共享同一组有界字段；
 * 所有外部传入只预填确认面板，由用户点击确认后才会写库。
 */

export const CLIP_INTENTS = ['read', 'later', 'dossier', 'feed'] as const
export type ClipIntent = (typeof CLIP_INTENTS)[number]

export const CLIP_MAX_URL_LENGTH = 4096
export const CLIP_TITLE_MAX_LENGTH = 200
export const CLIP_QUOTE_MAX_LENGTH = 1200
export const CLIP_MAX_FEEDS = 10

export const CLIPPER_BRIDGE_HOST = '127.0.0.1' as const
export const CLIPPER_BRIDGE_DEFAULT_PORT = 47621
export const CLIPPER_BRIDGE_PORT_MIN = 1024
export const CLIPPER_BRIDGE_PORT_MAX = 65535
export const CLIPPER_BRIDGE_MAX_BODY_BYTES = 2 * 1024 * 1024
export const CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES = 1.5 * 1024 * 1024
export const CLIPPER_BRIDGE_RATE_LIMIT_PER_MINUTE = 15
export const CLIPPER_BRIDGE_MAX_PENDING = 20
export const CLIPPER_BRIDGE_TOKEN_HEADER = 'X-GlassNews-Clipper-Token'
export const CLIPPER_BRIDGE_TOKEN_KEY = 'clipper-bridge-token:default'

export function sanitizeClipperBridgePort(raw: unknown, fallback: number = CLIPPER_BRIDGE_DEFAULT_PORT): number {
  const value = Number(raw)
  if (!Number.isInteger(value) || value < CLIPPER_BRIDGE_PORT_MIN || value > CLIPPER_BRIDGE_PORT_MAX) {
    return fallback
  }
  return value
}


export interface ClipperBridgeSettings {
  enabled: boolean
  port: number
}

export const DEFAULT_CLIPPER_BRIDGE_SETTINGS: ClipperBridgeSettings = Object.freeze({
  enabled: false,
  port: CLIPPER_BRIDGE_DEFAULT_PORT,
})

/** 回环桥 `/v1/clip` 的对外载荷（由扩展或本机测试客户端发送）。 */
export interface ClipperBridgeClipRequest {
  url: string
  title?: string
  quote?: string
  intent?: ClipIntent
  feeds?: string[]
  snapshotHtml?: string
}

/** 推入渲染进程预填确认面板的待确认剪藏（`r37:clip-incoming` / consumePending）。 */
export interface ClipIncomingPayload {
  id: string
  source: 'bridge'
  url: string
  title?: string
  quote?: string
  intent?: ClipIntent
  feeds?: string[]
  snapshotHtml?: string
  receivedAt: string
}

export interface ClipperBridgeStatus {
  enabled: boolean
  running: boolean
  host: typeof CLIPPER_BRIDGE_HOST
  port: number
  url: string | null
  tokenConfigured: boolean
  pendingCount: number
  lastError?: string
}

export interface ClipperBridgeConfigureInput {
  enabled?: boolean
  port?: number
}

export interface ClipperBridgeTokenResult {
  ok: boolean
  tokenConfigured: boolean
  /** 仅 copy-token 在首次生成口令时返回，口令明文永不回传渲染进程。 */
  generated?: boolean
  error?: string
}

export interface ClipperBridgeActionResult {
  ok: boolean
  path?: string
  error?: string
}

export type LocalDocFormatFilter = LocalDocFormat | 'all'

export interface LocalDocsPageQuery {
  /** 标题 / 文件名 / 作者的不区分大小写子串检索（空格分隔多词须同时满足）。 */
  query?: string
  format?: LocalDocFormatFilter
  /** 默认 50，范围 1–100。 */
  limit?: number
  offset?: number
}

export interface LocalDocsPageResult {
  items: LocalImportedDocMeta[]
  total: number
  formatCounts: Record<LocalDocFormat, number>
  hasMore: boolean
}

export interface R37Bridge {
  clipperBridge: {
    status: () => Promise<ClipperBridgeStatus>
    configure: (input: ClipperBridgeConfigureInput) => Promise<ClipperBridgeStatus>
    rotateToken: () => Promise<ClipperBridgeTokenResult>
    copyToken: () => Promise<ClipperBridgeTokenResult>
    openExtensionDir: () => Promise<ClipperBridgeActionResult>
    consumePending: () => Promise<ClipIncomingPayload[]>
    onClipIncoming: (listener: (payload: ClipIncomingPayload) => void) => () => void
  }
  localDocs: {
    queryPage: (query?: LocalDocsPageQuery) => Promise<LocalDocsPageResult>
  }
}
