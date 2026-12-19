import { promises as dnsPromises } from 'node:dns'
import { isLoopbackHost } from '../../src/core/url-safety'

/**
 * R27 · S-02：域名解析后 SSRF 复核。
 *
 * 只拦截：127.0.0.0/8、::1、169.254.0.0/16、fe80::/10、云元数据地址、0.0.0.0/::，
 * 以及上述地址的 IPv4-mapped / IPv4-compatible 形式。
 * 明确放行 RFC1918、100.64/10 与 198.18/15（兼容 Clash fake-ip / TUN）。
 * DNS 解析失败或超时不拦截，交给实际 fetch 报错；代理路径（route=proxy）不做本地解析。
 *
 * 残余风险：Chromium 在实际连接时会再次解析主机，存在 TOCTOU 窗口；本检查提高门槛，
 * 但不能替代网络层隔离，详见 docs/adr/r27-dns-guard-and-session-policy.md。
 */
export interface DnsResolvedAddress {
  address: string
  family?: number
}

export type DnsLookup = (
  hostname: string,
  options: { all: true; verbatim: true },
) => Promise<DnsResolvedAddress[]>

export interface ResolvedHostGuardOptions {
  route?: 'direct' | 'proxy' | string
  allowLoopback?: boolean
  lookup?: DnsLookup
  timeoutMs?: number
  cacheTtlMs?: number
  now?: () => number
}

export const DNS_GUARD_TIMEOUT_MS = 3_000
export const DNS_GUARD_CACHE_TTL_MS = 60_000

const MAX_CACHE_ENTRIES = 256
const BLOCKED_ERROR_MESSAGE = '为保护本机安全，不能访问解析到本地或私有网络地址的主机'

const METADATA_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata',
  'instance-data',
  'metadata.azure.com',
])

const AWS_IPV6_METADATA = [0xfd, 0x00, 0x0e, 0xc2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x02, 0x54]

type IPv4Octets = [number, number, number, number]

const realLookup: DnsLookup = async (hostname, options) => {
  const result = await dnsPromises.lookup(hostname, { all: options.all, verbatim: options.verbatim })
  return result as unknown as DnsResolvedAddress[]
}

let lookupOverride: DnsLookup | null = null
const resolvedHostCache = new Map<string, { expiresAt: number; addresses: DnsResolvedAddress[] }>()

export function setDnsGuardLookupForTests(lookup: DnsLookup | null): void {
  lookupOverride = lookup
  resolvedHostCache.clear()
}

export function hasDnsGuardLookupOverride(): boolean {
  return lookupOverride !== null
}

export function clearDnsGuardCache(): void {
  resolvedHostCache.clear()
}

function blockedHostError(): Error {
  return new Error(BLOCKED_ERROR_MESSAGE)
}

function normalizeHost(rawHost: string): string {
  return String(rawHost ?? '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
}

function parseIPv4(host: string): IPv4Octets | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!match) return null
  const parts = match.slice(1).map(Number)
  if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null
  return parts as IPv4Octets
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

function isBlockedIPv4(octets: IPv4Octets): boolean {
  const [a, b] = octets
  return (
    a === 0 ||
    a === 127 ||
    (a === 169 && b === 254)
  )
}

function embeddedIPv4(bytes: number[]): IPv4Octets | null {
  const mapped = bytes.slice(0, 10).every((byte) => byte === 0) && bytes[10] === 0xff && bytes[11] === 0xff
  const compatible = bytes.slice(0, 12).every((byte) => byte === 0)
  if (!mapped && !compatible) return null
  return [bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!]
}

function isLoopbackIPv6(bytes: number[]): boolean {
  return bytes.slice(0, 15).every((byte) => byte === 0) && bytes[15] === 1
}

function isBlockedIPv6(bytes: number[]): boolean {
  if (bytes.every((byte) => byte === 0)) return true
  if (isLoopbackIPv6(bytes)) return true
  const v4 = embeddedIPv4(bytes)
  if (v4) return isBlockedIPv4(v4)
  if (bytes[0] === 0xfe && (bytes[1]! & 0xc0) === 0x80) return true
  if (bytes.every((byte, index) => byte === AWS_IPV6_METADATA[index])) return true
  return false
}

/** 判断单个解析后地址是否属于必须拦截的窄集合（不含 RFC1918 / 100.64/10 / 198.18/15）。 */
export function isBlockedResolvedAddress(rawAddress: string): boolean {
  const address = normalizeHost(rawAddress)
  if (!address) return false
  if (isLoopbackHost(address)) return true
  if (METADATA_HOSTNAMES.has(address)) return true
  const v4 = parseIPv4(address)
  if (v4) return isBlockedIPv4(v4)
  const v6 = parseIPv6(address)
  if (v6) return isBlockedIPv6(v6)
  return false
}

function isLoopbackAddress(rawAddress: string): boolean {
  const address = normalizeHost(rawAddress)
  return Boolean(address) && isLoopbackHost(address)
}

function selectLookup(options: ResolvedHostGuardOptions): DnsLookup | null {
  if (typeof options.lookup === 'function') return options.lookup
  if (lookupOverride) return lookupOverride
  // 单元测试未注入假 resolver 时不做真实外网 DNS，避免测试受本机网络与 DNS 延迟影响；
  // 注入 override 或生产运行始终执行解析复核。
  if (process.env.VITEST) return null
  return realLookup
}

async function lookupWithTimeout(
  lookup: DnsLookup,
  hostname: string,
  timeoutMs: number,
): Promise<DnsResolvedAddress[]> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      lookup(hostname, { all: true, verbatim: true }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('DNS 查询超时')), timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function readCache(key: string, now: number): DnsResolvedAddress[] | null {
  const entry = resolvedHostCache.get(key)
  if (!entry) return null
  if (entry.expiresAt <= now) {
    resolvedHostCache.delete(key)
    return null
  }
  return entry.addresses
}

function writeCache(key: string, addresses: DnsResolvedAddress[], expiresAt: number): void {
  if (resolvedHostCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = resolvedHostCache.keys().next().value
    if (typeof oldest === 'string') resolvedHostCache.delete(oldest)
  }
  resolvedHostCache.set(key, { expiresAt, addresses })
}

/**
 * 解析并复核主机地址；命中拦截集合时抛错。字面 IP 与 localhost 走本机字面校验，
 * 域名经 dns.lookup(all:true, verbatim:true) 解析后逐个检查（成功结果缓存 60s，失败不缓存）。
 */
export async function assertResolvedPublicHost(
  hostname: string,
  options: ResolvedHostGuardOptions = {},
): Promise<void> {
  if (options.route === 'proxy') return
  const host = normalizeHost(hostname)
  if (!host) return
  const allowLoopback = options.allowLoopback === true

  if (isLoopbackHost(host)) {
    if (allowLoopback) return
    throw blockedHostError()
  }
  if (METADATA_HOSTNAMES.has(host)) throw blockedHostError()
  const literalV4 = parseIPv4(host)
  if (literalV4) {
    if (isBlockedIPv4(literalV4)) throw blockedHostError()
    return
  }
  const literalV6 = parseIPv6(host)
  if (literalV6) {
    if (isBlockedIPv6(literalV6) && !(allowLoopback && isLoopbackIPv6(literalV6))) {
      throw blockedHostError()
    }
    return
  }

  const lookup = selectLookup(options)
  if (!lookup) return
  const now = options.now ?? Date.now
  const nowMs = now()
  const ttlMs = options.cacheTtlMs ?? DNS_GUARD_CACHE_TTL_MS
  const cached = readCache(host, nowMs)
  let addresses: DnsResolvedAddress[]
  if (cached) {
    addresses = cached
  } else {
    try {
      addresses = await lookupWithTimeout(lookup, host, options.timeoutMs ?? DNS_GUARD_TIMEOUT_MS)
    } catch {
      // DNS 失败或超时不拦截，交由实际 fetch 返回真实网络错误。
      return
    }
  }
  if (!Array.isArray(addresses) || addresses.length === 0) return

  for (const entry of addresses) {
    const address = normalizeHost(typeof entry === 'string' ? entry : entry?.address ?? '')
    if (!address) continue
    if (isBlockedResolvedAddress(address)) {
      if (allowLoopback && isLoopbackAddress(address)) continue
      throw blockedHostError()
    }
  }
  if (!cached) {
    writeCache(host, addresses, nowMs + ttlMs)
  }
}
