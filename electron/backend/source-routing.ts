import type { NetworkMode } from '../../src/contracts/glassnews'
import type { RouteKind, RoutePlan, SourceProxyMode, SourceRoutingConfig } from '../../src/contracts/source-routing'

export type {
  RouteKind,
  RoutePlan,
  SourceProxyMode,
  SourceRoutingConfig,
} from '../../src/contracts/source-routing'

export interface RouteSourceInput {
  id?: string
  url?: string
  networkTier?: NetworkMode
  proxyMode?: SourceProxyMode
}

function isPrivateIpv4(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!match) return false
  const octets = match.slice(1).map((part) => Number(part))
  if (octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false
  const [a, b] = octets
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  return a >= 224
}

function isLocalIpv6(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, '').toLowerCase()
  if (bare === '::1' || bare === '::') return true
  const mapped = bare.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/)
  if (mapped) return isPrivateIpv4(mapped[1])
  const firstHextet = bare.split(':')[0] ?? ''
  const value = Number.parseInt(firstHextet, 16)
  if (!Number.isFinite(value)) return false
  if ((value & 0xfe00) === 0xfc00) return true // fc00::/7 unique local
  if ((value & 0xffc0) === 0xfe80) return true // fe80::/10 link local
  return false
}

/**
 * 判断目标地址是否为本机回环 / 局域网 / 私网。
 * 这些地址必须恒走直连通路且没有代理 fallback，避免本机 Ollama、局域网 NAS 或自建 RSS 被代理劫持。
 * 无法解析的 URL 同样视为仅直连（不参与自动切换）。
 */
export function isLocalOrPrivateUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return true
  let host: string
  try {
    const parsed = new URL(rawUrl.trim())
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true
    host = parsed.hostname.toLowerCase()
  } catch {
    return true
  }
  if (!host) return true
  const bare = host.replace(/^\[|\]$/g, '')
  if (bare === 'localhost' || bare.endsWith('.localhost') || bare.endsWith('.local') || bare.endsWith('.internal')) {
    return true
  }
  if (bare.includes(':')) return isLocalIpv6(host)
  if (isPrivateIpv4(bare)) return true
  // 无点的单主机名（如 nas / router）按局域网处理。
  return !bare.includes('.')
}

export function isProxyConfigured(proxyUrl?: string): boolean {
  const trimmed = typeof proxyUrl === 'string' ? proxyUrl.trim() : ''
  if (!trimmed) return false
  try {
    const parsed = new URL(trimmed)
    return ['http:', 'https:', 'socks5:', 'socks4:'].includes(parsed.protocol) && Boolean(parsed.hostname)
  } catch {
    return false
  }
}

/**
 * 计算单源路由计划：
 * - 未配置代理或本地/私网目标：仅直连，无 fallback；
 * - 已配置代理：direct 首选直连，proxy 首选代理，两者互为唯一备选；
 * - auto：global 档首选代理，cn-direct 档首选直连，另一通路作为唯一备选。
 */
export function resolveSourceRoutePlan(source: RouteSourceInput, proxyConfigured: boolean): RoutePlan {
  if (!proxyConfigured || !source.url || isLocalOrPrivateUrl(source.url)) {
    return { preferred: 'direct' }
  }
  const mode: SourceProxyMode = source.proxyMode === 'direct' || source.proxyMode === 'proxy' ? source.proxyMode : 'auto'
  if (mode === 'direct') return { preferred: 'direct', fallback: 'proxy' }
  if (mode === 'proxy') return { preferred: 'proxy', fallback: 'direct' }
  const preferred: RouteKind = source.networkTier === 'global' ? 'proxy' : 'direct'
  return { preferred, fallback: preferred === 'direct' ? 'proxy' : 'direct' }
}

const NON_TRANSPORT_ERROR_PATTERN =
  /NetHttpError|请求返回状态\s*\d{3}|parse_empty|未解析到|返回\s*0\s*条|Unexpected token|JSON|超过\s*\d+\s*MB|仅支持\s*http|私有网络|invalid url|ERR_INVALID_URL|Unsupported protocol/i

const TRANSPORT_ERROR_PATTERN =
  /timeout|timed out|ETIMEDOUT|超时|ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN|EPIPE|ERR_CONNECTION_RESET|ERR_CONNECTION_REFUSED|ERR_CONNECTION_CLOSED|ERR_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED|ERR_TIMED_OUT|ERR_PROXY_CONNECTION_FAILED|ERR_TUNNEL_CONNECTION_FAILED|ERR_SSL|ERR_TLS|ERR_CERT|TLS|SSL|certificate|socket hang up|fetch failed|ERR_NETWORK_CHANGED|UND_ERR_SOCKET|UND_ERR_CONNECT_TIMEOUT|网络错误|连接失败|无法连接/i

function errorText(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as Error & { cause?: unknown }).cause
    const code = (error as Error & { code?: unknown }).code
    return [error.name, error.message, typeof code === 'string' ? code : '', cause ? errorText(cause) : ''].join(' ')
  }
  return String(error ?? '')
}

/**
 * 仅传输层故障（超时 / 网络不可达 / TLS / 连接重置 / DNS）允许切换另一通路重试一次。
 * HTTP 4xx/5xx 与空解析结果代表源站语义回应，严禁切换通路或重试掩盖。
 */
export function shouldFailoverRoute(error: unknown): boolean {
  if (!error) return false
  const candidate = error as { name?: unknown; status?: unknown }
  if (candidate.name === 'NetHttpError' || typeof candidate.status === 'number') return false
  const text = errorText(error)
  if (NON_TRANSPORT_ERROR_PATTERN.test(text)) return false
  return TRANSPORT_ERROR_PATTERN.test(text)
}

export function resolveProxyMode(modes: Record<string, SourceProxyMode> | undefined, keys: string[]): SourceProxyMode {
  if (!modes) return 'auto'
  for (const key of keys) {
    const candidate = modes[key]
    if (candidate === 'direct' || candidate === 'proxy' || candidate === 'auto') return candidate
  }
  return 'auto'
}
