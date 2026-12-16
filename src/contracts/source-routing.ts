import type { NetworkMode } from './glassnews'
import type { SourceErrorKind } from './r9'

/** 单源代理路由策略：auto 按 networkTier 自动选择，direct / proxy 优先指定通路并可回退。 */
export type SourceProxyMode = 'auto' | 'direct' | 'proxy'

/** 实际通路：direct 使用强制直连的 glassnews-direct 会话，proxy 使用 glassnews-net 会话。 */
export type RouteKind = 'direct' | 'proxy'

export interface RoutePlan {
  preferred: RouteKind
  fallback?: RouteKind
}

export interface SourceRoutingConfig {
  customProxyUrl?: string
  sourceProxyModes?: Record<string, SourceProxyMode>
}

export interface RouteTracker {
  routeUsed?: RouteKind
  switchedFrom?: RouteKind
}

export type SourceConnectivityTarget =
  | 'all'
  | { kind: 'adapter'; id: string }
  | { kind: 'rss'; id: string; url?: string }

export interface SourceConnectivityRequest {
  target?: SourceConnectivityTarget
  networkMode?: NetworkMode
  customProxyUrl?: string
  sourceProxyModes?: Record<string, SourceProxyMode>
}

export interface SourceConnectivityItem {
  id: string
  key: string
  kind: 'adapter' | 'rss'
  label: string
  url?: string
  enabled: boolean
  networkTier: NetworkMode
  proxyMode: SourceProxyMode
  status: 'ok' | 'empty' | 'failed'
  elapsedMs: number
  itemCount: number
  routeUsed?: RouteKind
  switchedFrom?: RouteKind
  blockedDomainCount: number
  httpStatus?: number
  errorKind?: SourceErrorKind
  error?: string
  hint?: string
}

export interface SourceConnectivitySummary {
  total: number
  ok: number
  empty: number
  failed: number
  switched: number
  blockedDomains: number
}

export interface SourceConnectivityResult {
  probedAt: string
  target: SourceConnectivityTarget
  items: SourceConnectivityItem[]
  summary: SourceConnectivitySummary
}

export function isSourceProxyMode(value: unknown): value is SourceProxyMode {
  return value === 'auto' || value === 'direct' || value === 'proxy'
}
