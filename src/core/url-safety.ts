/**
 * Pure TypeScript URL safety & SSRF guard (zero Node / Electron dependencies).
 * Shared by Desktop Electron main process, CLI/MCP, and Capacitor Mobile runtime.
 */
type IPv4Octets = [number, number, number, number]

function normalizeHost(rawHost: string): string {
  return String(rawHost ?? '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
}

function parseIPv4(host: string): IPv4Octets | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!match) return null
  const parts = match.slice(1).map(Number)
  if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null
  return parts as IPv4Octets
}

function isPrivateIPv4(octets: IPv4Octets): boolean {
  const [a, b] = octets
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  )
}

function parseIPv6(rawHost: string): number[] | null {
  let host = rawHost.split('%')[0] ?? ''
  if (!host.includes(':')) return null
  const lastColon = host.lastIndexOf(':')
  const tail = host.slice(lastColon + 1)
  if (tail.includes('.')) {
    const v4 = parseIPv4(tail)
    if (!v4) return null
    const high = ((v4[0] << 8) | v4[1]).toString(16)
    const low = ((v4[2] << 8) | v4[3]).toString(16)
    host = `${host.slice(0, lastColon + 1)}${high}:${low}`
  }
  const doubleColon = host.indexOf('::')
  if (doubleColon !== host.lastIndexOf('::')) return null
  const [headRaw, tailRaw] =
    doubleColon >= 0 ? [host.slice(0, doubleColon), host.slice(doubleColon + 2)] : [host, '']
  const head = headRaw ? headRaw.split(':') : []
  const tailParts = doubleColon >= 0 && tailRaw ? tailRaw.split(':') : []
  if (doubleColon < 0 && head.length !== 8) return null
  if (doubleColon >= 0 && head.length + tailParts.length > 7) return null
  const groups =
    doubleColon >= 0
      ? [...head, ...Array<string>(8 - head.length - tailParts.length).fill('0'), ...tailParts]
      : head
  if (groups.length !== 8) return null
  const bytes: number[] = []
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null
    const value = parseInt(group, 16)
    bytes.push((value >> 8) & 0xff, value & 0xff)
  }
  return bytes.length === 16 ? bytes : null
}

function isLoopbackIPv6(bytes: number[]): boolean {
  return bytes.slice(0, 15).every((byte) => byte === 0) && bytes[15] === 1
}

function embeddedIPv4(bytes: number[]): IPv4Octets | null {
  const mapped = bytes.slice(0, 10).every((byte) => byte === 0) && bytes[10] === 0xff && bytes[11] === 0xff
  const compatible = bytes.slice(0, 12).every((byte) => byte === 0)
  if (!mapped && !compatible) return null
  return [bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!]
}

function isPrivateIPv6(bytes: number[]): boolean {
  if (bytes.every((byte) => byte === 0)) return true
  if (isLoopbackIPv6(bytes)) return true
  const v4 = embeddedIPv4(bytes)
  if (v4) return isPrivateIPv4(v4)
  if ((bytes[0]! & 0xfe) === 0xfc) return true
  if (bytes[0] === 0xfe && (bytes[1]! & 0xc0) === 0x80) return true
  if (bytes[0] === 0xff) return true
  return false
}

export function isPrivateOrReservedHost(rawHost: string): boolean {
  const host = normalizeHost(rawHost)
  if (!host) return true
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    host.endsWith('.local')
  ) {
    return true
  }
  const v4 = parseIPv4(host)
  if (v4) return isPrivateIPv4(v4)
  const v6 = parseIPv6(host)
  if (v6) return isPrivateIPv6(v6)
  return false
}

export function isIpv6LiteralHost(rawHost: string): boolean {
  const trimmed = String(rawHost ?? '').trim()
  return trimmed.includes(':') || trimmed.startsWith('[')
}

export interface SelfHostedUrlOptions {
  /** 仅当用户显式勾选 allowLanSelfHosted 时才放行 RFC1918 私网地址。 */
  allowLan?: boolean
}

export type SelfHostedUrlCheck = { ok: true; url: URL } | { ok: false; error: string }

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1'])
const ALWAYS_BLOCKED_HOSTS = new Set([
  '169.254.169.254',
  '0.0.0.0',
  '::',
  'metadata.google.internal',
])

function stripBrackets(host: string): string {
  return normalizeHost(host)
}

function isIpv4MappedLoopback(v6: number[]): boolean {
  return v6[0] === 0 && v6[1] === 0 && v6[2] === 0 && v6[3] === 0 && v6[4] === 0 && v6[5] === 0xffff && (v6[6] >> 8) === 127
}

export function isLoopbackHost(rawHost: string): boolean {
  const host = normalizeHost(rawHost)
  if (!host) return false
  if (LOOPBACK_HOSTS.has(host) || host.endsWith('.localhost')) return true
  const v4 = parseIPv4(host)
  if (v4) return v4[0] === 127
  const v6 = parseIPv6(host)
  if (v6) return isLoopbackIPv6(v6) || isIpv4MappedLoopback(v6)
  return false
}

function isAlwaysBlockedHost(host: string): boolean {
  if (!host) return true
  if (ALWAYS_BLOCKED_HOSTS.has(host)) return true
  if (host.endsWith('.internal') || host.endsWith('.local') || host.endsWith('.localhost')) return true
  const v4 = parseIPv4(host)
  if (v4) {
    // Allow 127.0.0.1 for desktop loopback callers (mobile WebDAV separately rejects all loopback via isLoopbackHost),
    // but hard-block the rest of 127.0.0.0/8 (e.g. 127.0.0.2) to prevent loopback SSRF bypasses.
    if (v4[0] === 127 && host !== '127.0.0.1') return true
    return v4[0] === 0 || (v4[0] === 169 && v4[1] === 254) || v4[0] >= 224
  }
  const v6 = parseIPv6(host)
  if (v6) {
    if (isLoopbackIPv6(v6)) return false
    if (isIpv4MappedLoopback(v6)) return true
    return isPrivateIPv6(v6)
  }
  return false
}

/** 局域网自托管允许范围：RFC1918 私网段 + Tailscale/CGNAT (100.64.0.0/10)，仅在显式 allowLan=true 且 https:// 下放行。 */
function isRfc1918Host(host: string): boolean {
  const v4 = parseIPv4(host)
  if (!v4) return false
  const [a, b] = v4
  return (
    a === 10 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 100 && b >= 64 && b <= 127)
  )
}

export function checkSafeSelfHostedUrl(
  rawUrl: string,
  options: SelfHostedUrlOptions = {},
): SelfHostedUrlCheck {
  const raw = String(rawUrl ?? '').trim()
  if (!raw) return { ok: false, error: '地址不能为空' }
  if (raw.length > 2048) return { ok: false, error: '地址过长' }
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return { ok: false, error: '地址格式无效' }
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: '仅允许 https 地址（本机回环可使用 http）' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: '地址中不得内嵌用户名或密码' }
  }
  const host = stripBrackets(parsed.hostname)
  if (!host) return { ok: false, error: '地址缺少主机名' }
  if (isAlwaysBlockedHost(host)) {
    return { ok: false, error: '禁止访问该保留地址或元数据地址' }
  }
  if (isLoopbackHost(host)) {
    return { ok: true, url: parsed }
  }
  if (isRfc1918Host(host)) {
    if (options.allowLan !== true) {
      return { ok: false, error: '默认禁止访问局域网地址；请显式开启「允许局域网自托管」' }
    }
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: '局域网自托管地址必须使用 https' }
    }
    return { ok: true, url: parsed }
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: '公网地址必须使用 https' }
  }
  return { ok: true, url: parsed }
}

export function assertSafeSelfHostedUrl(rawUrl: string, options: SelfHostedUrlOptions = {}): URL {
  const result = checkSafeSelfHostedUrl(rawUrl, options)
  if (!result.ok) throw new Error(result.error)
  return result.url
}

/** 播客音频 URL 白名单校验：仅 https:// 公网，禁止私网、回环与本地协议。 */
export function isSafePodcastAudioUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(String(rawUrl ?? '').trim())
    if (parsed.protocol !== 'https:') return false
    if (parsed.username || parsed.password) return false
    const host = stripBrackets(parsed.hostname)
    if (!host || isLoopbackHost(host) || isPrivateOrReservedHost(host)) return false
    return true
  } catch {
    return false
  }
}

/**
 * R22 评论源地址校验（标准 RSS `<wfw:commentRss>` / `<comments>`）：
 * 仅允许 `http:`/`https:` 公网地址，禁止凭据、回环、私网与元数据保留地址。
 */
export function isSafePublicCommentRssUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(String(rawUrl ?? '').trim())
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
    if (parsed.username || parsed.password) return false
    const host = stripBrackets(parsed.hostname)
    if (!host || isLoopbackHost(host) || isAlwaysBlockedHost(host) || isPrivateOrReservedHost(host)) return false
    return true
  } catch {
    return false
  }
}

/**
 * 基础公网 http/https 校验（与桌面 safeImageUrl 等价，保留既有兼容性）。
 */
export function safePublicHttpUrl(raw: string): URL {
  const parsed = new URL(raw)
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('仅支持 http:// 或 https:// 地址')
  }
  if (isPrivateOrReservedHost(parsed.hostname)) {
    throw new Error('为保护本机安全，不能访问本地或私有网络地址')
  }
  return parsed
}

/**
 * 严格公网 SSRF 校验（供移动端逐跳重定向与外部抓取使用）：
 * - 仅允许 http: / https:（当 requireHttps=true 时仅允许 https:）；
 * - 拒绝用户名/密码内嵌凭据；
 * - 拒绝 IPv6 字面量、回环、私网、云元数据与保留域名；
 * - 仅允许标准 80/443 端口（或省略端口）。
 */
export function assertSafePublicUrl(
  rawUrl: string,
  options: { requireHttps?: boolean } = {},
): URL {
  const trimmed = String(rawUrl ?? '').trim()
  if (!trimmed) throw new Error('地址不能为空')
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('地址格式无效')
  }
  if (options.requireHttps) {
    if (parsed.protocol !== 'https:') {
      throw new Error('仅支持 https:// 安全地址')
    }
  } else if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持 http:// 或 https:// 地址')
  }
  if (parsed.username || parsed.password) {
    throw new Error('为保护本机安全，地址中不得包含凭据')
  }
  if (isIpv6LiteralHost(parsed.hostname)) {
    throw new Error('为保护本机安全，不能访问 IPv6 字面量地址')
  }
  const host = normalizeHost(parsed.hostname)
  if (!host || isLoopbackHost(host) || isAlwaysBlockedHost(host) || isPrivateOrReservedHost(host)) {
    throw new Error('为保护本机安全，不能访问本地或私有网络地址')
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new Error('仅允许标准 80/443 端口访问公网地址')
  }
  return parsed
}
