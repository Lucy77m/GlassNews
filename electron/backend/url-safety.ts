/**
 * 纯 Node 网络安全判定（零 Electron 依赖），供主进程引擎与离线 CLI/MCP 核心服务共用。
 */
export function isPrivateOrReservedHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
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
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)) return true
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) return true
  if (/^(?:::ffff:)?(?:127\.|10\.|192\.168\.|169\.254\.)/.test(host)) return true
  return false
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
  return host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
}

function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host)
}

function isAlwaysBlockedHost(host: string): boolean {
  if (!host) return true
  if (ALWAYS_BLOCKED_HOSTS.has(host)) return true
  if (host.startsWith('fe80:') || host.startsWith('fe80::')) return true
  if (host.startsWith('fc') || host.startsWith('fd')) return true
  if (/^169\.254\./.test(host)) return true
  if (host.endsWith('.internal') || host.endsWith('.local') || host.endsWith('.localhost')) return true
  return false
}

function isRfc1918Host(host: string): boolean {
  if (/^10\./.test(host)) return true
  if (/^192\.168\./.test(host)) return true
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)) return true
  return false
}

/**
 * R21 自托管端点安全校验（FreshRSS / Miniflux / WebDAV / Embedding）：
 * - 仅允许 `https://` 公网与显式本机 loopback（`127.0.0.1` / `localhost` / `[::1]`，可 http/https）；
 * - 仅当 `allowLan === true` 时放行 RFC1918 私网（必须 https）；
 * - 永远硬拒绝 `169.254.169.254`、`0.0.0.0`、`fe80::`、`fc/fd`、`.internal`、`.local` 与 `file:`/`javascript:`/`data:`/`gopher:`。
 */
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
