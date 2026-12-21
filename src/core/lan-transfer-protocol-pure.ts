/**
 * Pure TS shared core (Mobile Stage A4): LAN transfer pairing protocol, `.gnxfer` encrypted
 * migration packages and a zero-dependency QR matrix/SVG generator.
 *
 * - Zero Node / Electron / DOM / linkedom / Buffer dependencies.
 * - Pairing URI strictly allows RFC1918 / Tailscale (100.64.0.0/10) private IPv4 literals only.
 * - `.gnxfer` uses PBKDF2-SHA256 + AES-256-GCM via WebCrypto, binding the plaintext header as AAD.
 * - Reuses base64 codecs from `sync-crypto-pure.ts`.
 */
import { base64ToBytes, bytesToBase64 } from './sync-crypto-pure'

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder('utf-8')

export class LanTransferProtocolError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'LanTransferProtocolError'
    this.code = code
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function getWebCrypto(): Crypto {
  const c = globalThis.crypto
  if (!c || !c.subtle || typeof c.getRandomValues !== 'function') {
    throw new LanTransferProtocolError('NO_WEBCRYPTO', '当前运行环境缺少 WebCrypto 支持')
  }
  return c
}

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i]!.toString(16).padStart(2, '0')
  return out
}

function hexToBytesStrict(hex: string, expectedBytes: number, label: string): Uint8Array {
  if (!new RegExp(`^[0-9a-fA-F]{${expectedBytes * 2}}$`).test(hex)) {
    throw new LanTransferProtocolError('INVALID_HEX', `${label} 十六进制长度或字符无效`)
  }
  const out = new Uint8Array(expectedBytes)
  for (let i = 0; i < expectedBytes; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

/* ------------------------------------------------------------------ */
/* Private IPv4 + pairing URI                                          */
/* ------------------------------------------------------------------ */

export const PAIRING_URI_SCHEME = 'gnpair'
export const PAIRING_URI_VERSION = 1
export const PAIRING_URI_PREFIX = 'gnpair://v1?'
export const PAIRING_CODE_MIN_LENGTH = 16
export const PAIRING_CODE_MAX_LENGTH = 64
export const PAIRING_PORT_MIN = 1024
export const PAIRING_PORT_MAX = 65535

/** Strict dotted-quad IPv4 literal parser (rejects leading zeros, shorthand, hostnames, IPv6). */
export function parseIpv4Octets(host: string): [number, number, number, number] | null {
  if (typeof host !== 'string') return null
  const clean = host.trim()
  if (!/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(clean)) return null
  const parts = clean.split('.')
  if (parts.length !== 4) return null
  const octets: number[] = []
  for (const part of parts) {
    const value = Number(part)
    if (!Number.isInteger(value) || value < 0 || value > 255) return null
    octets.push(value)
  }
  return octets as [number, number, number, number]
}

export function isRfc1918Ipv4(host: string): boolean {
  const octets = parseIpv4Octets(host)
  if (!octets) return false
  const [a, b] = octets
  if (a === 10) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  return false
}

/** Tailscale CGNAT range 100.64.0.0/10. */
export function isTailscaleIpv4(host: string): boolean {
  const octets = parseIpv4Octets(host)
  if (!octets) return false
  return octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127
}

export function isLoopbackIpv4(host: string): boolean {
  const octets = parseIpv4Octets(host)
  return octets !== null && octets[0] === 127
}

/** Private LAN transfer targets only: RFC1918 or Tailscale CGNAT, never loopback/link-local/public. */
export function isPrivateLanIpv4(host: string): boolean {
  if (isLoopbackIpv4(host)) return false
  return isRfc1918Ipv4(host) || isTailscaleIpv4(host)
}

function parsePortStrict(raw: unknown): number | null {
  const text = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : ''
  if (!/^\d{1,5}$/.test(text)) return null
  const port = Number(text)
  if (!Number.isInteger(port) || port < PAIRING_PORT_MIN || port > PAIRING_PORT_MAX) return null
  return port
}

const PAIRING_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** High-entropy pairing code: 16–64 chars from `[A-Za-z0-9_-]`, mixed classes, not a repeated block. */
export function validatePairingCode(code: unknown): boolean {
  if (typeof code !== 'string') return false
  const clean = code.trim()
  if (clean.length < PAIRING_CODE_MIN_LENGTH || clean.length > PAIRING_CODE_MAX_LENGTH) return false
  if (!/^[A-Za-z0-9_-]+$/.test(clean)) return false
  if (new Set(clean).size < 6) return false
  let classes = 0
  if (/[a-z]/.test(clean)) classes += 1
  if (/[A-Z]/.test(clean)) classes += 1
  if (/[0-9]/.test(clean)) classes += 1
  if (/[_-]/.test(clean)) classes += 1
  if (classes < 2) return false
  for (let period = 1; period <= 4; period += 1) {
    if (clean.length % period !== 0) continue
    const block = clean.slice(0, period)
    if (block.repeat(clean.length / period) === clean) return false
  }
  return true
}

/** Generates a 32-char (~160-bit) base32 pairing code from WebCrypto randomness. */
export function generatePairingCode(): string {
  const c = getWebCrypto()
  let encoded = ''
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const bytes = new Uint8Array(20)
    c.getRandomValues(bytes)
    let accumulator = 0
    let bitCount = 0
    encoded = ''
    for (let i = 0; i < bytes.length && encoded.length < 32; i += 1) {
      accumulator = (accumulator << 8) | bytes[i]!
      bitCount += 8
      while (bitCount >= 5 && encoded.length < 32) {
        bitCount -= 5
        encoded += PAIRING_CODE_ALPHABET[(accumulator >>> bitCount) & 0x1f]
      }
    }
    // Guarantee at least one digit so mixed classes are always present.
    if (!/[0-9]/.test(encoded)) {
      const digit = PAIRING_CODE_ALPHABET[24 + (encoded.charCodeAt(encoded.length - 1) % 8)]
      encoded = `${encoded.slice(0, -1)}${digit}`
    }
    if (validatePairingCode(encoded)) return encoded
  }
  return encoded
}

export interface LanPairingInfo {
  version: 1
  host: string
  port: number
  /** Lowercase 64-char SHA-256 hex fingerprint of the temporary TLS certificate (DER). */
  certFp: string
  code: string
  uri: string
}

export interface LanPairingInput {
  host: string
  port: number
  certFp: string
  code: string
}

export function formatPairingUri(input: LanPairingInput): string {
  const host = typeof input.host === 'string' ? input.host.trim() : ''
  if (!isPrivateLanIpv4(host)) {
    throw new LanTransferProtocolError('INVALID_HOST', '配对地址仅允许 RFC1918 或 Tailscale 私有 IPv4')
  }
  const port = parsePortStrict(input.port)
  if (port === null) {
    throw new LanTransferProtocolError('INVALID_PORT', '配对端口无效')
  }
  const certFp = typeof input.certFp === 'string' ? input.certFp.trim().toLowerCase() : ''
  if (!/^[0-9a-f]{64}$/.test(certFp)) {
    throw new LanTransferProtocolError('INVALID_FINGERPRINT', '证书指纹必须为 64 位十六进制 SHA-256')
  }
  const code = typeof input.code === 'string' ? input.code.trim() : ''
  if (!validatePairingCode(code)) {
    throw new LanTransferProtocolError('INVALID_CODE', '配对码长度、字符集或熵强度不足')
  }
  return `${PAIRING_URI_PREFIX}host=${encodeURIComponent(host)}&port=${port}&fp=${certFp}&code=${encodeURIComponent(code)}`
}

export function parsePairingUri(uri: string): LanPairingInfo {
  if (typeof uri !== 'string') {
    throw new LanTransferProtocolError('INVALID_URI', '配对码 URI 无效')
  }
  const clean = uri.trim()
  if (clean.length === 0 || clean.length > 512) {
    throw new LanTransferProtocolError('INVALID_URI', '配对码 URI 长度无效')
  }
  if (/[\u0000-\u001f\u007f\s]/.test(clean)) {
    throw new LanTransferProtocolError('INVALID_URI', '配对码 URI 含非法空白或控制字符')
  }
  if (!clean.startsWith(PAIRING_URI_PREFIX)) {
    throw new LanTransferProtocolError('INVALID_SCHEME', '配对码 URI 必须以 gnpair://v1? 开头')
  }
  if (clean.includes('#')) {
    throw new LanTransferProtocolError('INVALID_URI', '配对码 URI 不允许片段标识')
  }
  const query = clean.slice(PAIRING_URI_PREFIX.length)
  if (!query) {
    throw new LanTransferProtocolError('INVALID_URI', '配对码 URI 缺少查询参数')
  }
  const allowed = new Set(['host', 'port', 'fp', 'code'])
  const params = new Map<string, string>()
  for (const part of query.split('&')) {
    const eq = part.indexOf('=')
    if (eq <= 0) {
      throw new LanTransferProtocolError('INVALID_URI', '配对码 URI 参数格式无效')
    }
    const rawKey = part.slice(0, eq)
    const rawValue = part.slice(eq + 1)
    if (rawValue.length === 0) {
      throw new LanTransferProtocolError('INVALID_URI', '配对码 URI 参数值为空')
    }
    let key: string
    let value: string
    try {
      key = decodeURIComponent(rawKey)
      value = decodeURIComponent(rawValue)
    } catch {
      throw new LanTransferProtocolError('INVALID_URI', '配对码 URI 百分号编码无效')
    }
    if (!allowed.has(key) || params.has(key)) {
      throw new LanTransferProtocolError('INVALID_URI', '配对码 URI 含未知或重复参数')
    }
    params.set(key, value)
  }

  const host = (params.get('host') ?? '').trim()
  if (!parseIpv4Octets(host)) {
    throw new LanTransferProtocolError('INVALID_HOST', '配对主机必须为 IPv4 字面量')
  }
  if (isLoopbackIpv4(host)) {
    throw new LanTransferProtocolError('LOOPBACK_FORBIDDEN', '配对地址禁止回环地址')
  }
  if (!isPrivateLanIpv4(host)) {
    throw new LanTransferProtocolError('PUBLIC_HOST_FORBIDDEN', '配对地址仅允许 RFC1918 或 Tailscale 私有 IPv4')
  }
  const port = parsePortStrict(params.get('port'))
  if (port === null) {
    throw new LanTransferProtocolError('INVALID_PORT', '配对端口必须在 1024–65535 之间')
  }
  const fp = (params.get('fp') ?? '').trim().toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(fp)) {
    throw new LanTransferProtocolError('INVALID_FINGERPRINT', '证书指纹必须为 64 位十六进制 SHA-256')
  }
  const code = (params.get('code') ?? '').trim()
  if (!validatePairingCode(code)) {
    throw new LanTransferProtocolError('INVALID_CODE', '配对码长度、字符集或熵强度不足')
  }
  const canonical = formatPairingUri({ host, port, certFp: fp, code })
  return { version: PAIRING_URI_VERSION, host, port, certFp: fp, code, uri: canonical }
}

/* ------------------------------------------------------------------ */
/* .gnxfer encrypted migration package                                 */
/* ------------------------------------------------------------------ */

export const GNXFER_MAGIC = 'GNXFER/1'
export const GNXFER_VERSION = 1
export const GNXFER_KDF = 'pbkdf2-sha256'
export const GNXFER_PBKDF2_ITERATIONS = 210_000
export const GNXFER_MIN_ITERATIONS = 100_000
export const GNXFER_MAX_ITERATIONS = 600_000
export const GNXFER_SALT_BYTES = 16
export const GNXFER_IV_BYTES = 12
export const GNXFER_MAX_PLAINTEXT_BYTES = 8 * 1024 * 1024
export const GNXFER_MAX_CIPHERTEXT_CHARS = 24 * 1024 * 1024

export interface GnxferWebdavCredential {
  url: string
  username: string
  password: string
  passphrase?: string
  remotePath?: string
}

export interface GnxferFeedSyncCredential {
  id: string
  provider: 'freshrss' | 'miniflux'
  baseUrl: string
  username: string
  /** FreshRSS API password or Miniflux API token; only stored inside the encrypted body. */
  secret: string
}

export interface GnxferByokCredential {
  providerId: string
  apiKey: string
}

export interface GnxferCredentialSnapshot {
  webdav?: GnxferWebdavCredential
  feedSync?: GnxferFeedSyncCredential[]
  byok?: GnxferByokCredential[]
}

export interface GnxferPayload {
  schema: 1
  exportedAt: string
  source?: 'desktop' | 'mobile'
  /** Non-secret preferences only; credential-like keys are rejected anywhere under settings/data. */
  settings?: Record<string, unknown>
  data?: Record<string, unknown>
  /** Optional credential snapshot; only persisted inside the encrypted body when included explicitly. */
  credentials?: GnxferCredentialSnapshot
}

export interface GnxferEncodeOptions {
  includeCredentials?: boolean
}

export interface GnxferHeaderInfo {
  version: number
  includeCredentials: boolean
  iterations: number
}

const FORBIDDEN_DATA_KEYS = new Set([
  'externalcommentcache',
  'externalcommentcaches',
])

const FORBIDDEN_CREDENTIAL_KEYS = new Set([
  'password',
  'passphrase',
  'apikey',
  'apitoken',
  'token',
  'secret',
  'authheader',
  'signingsecret',
  'webdavpassword',
  'byokapikey',
  'webhooksecret',
  'cookie',
  'sessioncookie',
  'ssid',
])

function normalizeKeyName(key: string): string {
  return key.toLowerCase().replace(/[_-]/g, '')
}

function assertNoForbiddenMigrationData(value: unknown, path: string, depth = 0, seen = new WeakSet<object>()): void {
  if (value === null || value === undefined) return
  if (typeof value !== 'object') return
  if (depth > 20) {
    throw new LanTransferProtocolError('PAYLOAD_TOO_DEEP', '迁移包数据结构嵌套过深')
  }
  if (seen.has(value as object)) {
    throw new LanTransferProtocolError('PAYLOAD_CYCLE', '迁移包数据存在循环引用')
  }
  seen.add(value as object)
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertNoForbiddenMigrationData(value[i], `${path}[${i}]`, depth + 1, seen)
    }
    seen.delete(value as object)
    return
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const normalized = normalizeKeyName(key)
    if (FORBIDDEN_DATA_KEYS.has(normalized)) {
      throw new LanTransferProtocolError('FORBIDDEN_DATA', '迁移包禁止包含外部评论缓存')
    }
    if (FORBIDDEN_CREDENTIAL_KEYS.has(normalized)) {
      throw new LanTransferProtocolError('FORBIDDEN_CREDENTIAL', '迁移包非凭据区禁止包含密钥或口令字段')
    }
    assertNoForbiddenMigrationData(child, `${path}.${key}`, depth + 1, seen)
  }
  seen.delete(value as object)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function validateGnxferPayloadStructure(payload: unknown): GnxferPayload {
  if (!isPlainObject(payload)) {
    throw new LanTransferProtocolError('INVALID_PAYLOAD', '迁移包明文载荷必须为对象')
  }
  if (payload.schema !== 1) {
    throw new LanTransferProtocolError('UNSUPPORTED_SCHEMA', '迁移包载荷 schema 版本不受支持')
  }
  if (typeof payload.exportedAt !== 'string' || !payload.exportedAt.trim()) {
    throw new LanTransferProtocolError('INVALID_PAYLOAD', '迁移包载荷缺少导出时间')
  }
  if (payload.source !== undefined && payload.source !== 'desktop' && payload.source !== 'mobile') {
    throw new LanTransferProtocolError('INVALID_PAYLOAD', '迁移包来源字段无效')
  }
  if (payload.settings !== undefined && !isPlainObject(payload.settings)) {
    throw new LanTransferProtocolError('INVALID_PAYLOAD', '迁移包 settings 字段必须为对象')
  }
  if (payload.data !== undefined && !isPlainObject(payload.data)) {
    throw new LanTransferProtocolError('INVALID_PAYLOAD', '迁移包 data 字段必须为对象')
  }
  if (payload.settings !== undefined) assertNoForbiddenMigrationData(payload.settings, 'payload.settings')
  if (payload.data !== undefined) assertNoForbiddenMigrationData(payload.data, 'payload.data')
  if (payload.credentials !== undefined) {
    if (!isPlainObject(payload.credentials)) {
      throw new LanTransferProtocolError('INVALID_PAYLOAD', '迁移包凭据快照格式无效')
    }
    if (payload.credentials.webdav !== undefined && !isPlainObject(payload.credentials.webdav)) {
      throw new LanTransferProtocolError('INVALID_PAYLOAD', 'WebDAV 凭据快照格式无效')
    }
    if (payload.credentials.feedSync !== undefined && !Array.isArray(payload.credentials.feedSync)) {
      throw new LanTransferProtocolError('INVALID_PAYLOAD', 'FreshRSS/Miniflux 凭据快照格式无效')
    }
    if (payload.credentials.byok !== undefined && !Array.isArray(payload.credentials.byok)) {
      throw new LanTransferProtocolError('INVALID_PAYLOAD', '加密凭据快照格式无效')
    }
  }
  return payload as unknown as GnxferPayload
}

function gnxferHeaderAad(flags: string, iterations: number, saltHex: string, ivHex: string): Uint8Array {
  return textEncoder.encode(
    `${GNXFER_MAGIC}\nflags=${flags}\nkdf=${GNXFER_KDF}\niter=${iterations}\nsalt=${saltHex}\niv=${ivHex}`,
  )
}

async function deriveGnxferKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const subtle = getWebCrypto().subtle
  const baseKey = await subtle.importKey('raw', toArrayBuffer(textEncoder.encode(passphrase)), 'PBKDF2', false, [
    'deriveKey',
  ])
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/**
 * Encodes a passphrase-encrypted `.gnxfer` migration package.
 * Plaintext header (magic/version/flags/salt/iv) is bound as AES-GCM AAD.
 */
export async function encodeGnxferPackage(
  payload: GnxferPayload,
  passphrase: string,
  options: GnxferEncodeOptions = {},
): Promise<string> {
  const secret = String(passphrase ?? '')
  if (secret.length < 8) {
    throw new LanTransferProtocolError('WEAK_PASSPHRASE', '迁移包口令至少需要 8 个字符')
  }
  if (!isPlainObject(payload)) {
    throw new LanTransferProtocolError('INVALID_PAYLOAD', '迁移包载荷必须为对象')
  }
  validateGnxferPayloadStructure(payload)
  const includeCredentials = options.includeCredentials === true

  const out: GnxferPayload = {
    schema: 1,
    exportedAt: payload.exportedAt,
    ...(payload.source ? { source: payload.source } : {}),
    ...(payload.settings !== undefined ? { settings: payload.settings } : {}),
    data: payload.data ?? {},
  }
  if (includeCredentials) {
    if (!isPlainObject(payload.credentials)) {
      throw new LanTransferProtocolError('MISSING_CREDENTIALS', '已勾选包含凭据但缺少凭据快照')
    }
    out.credentials = payload.credentials
  } else {
    // Credentials are intentionally omitted from non-credential exports.
  }

  const plaintext = textEncoder.encode(JSON.stringify(out))
  if (plaintext.byteLength > GNXFER_MAX_PLAINTEXT_BYTES) {
    throw new LanTransferProtocolError('PAYLOAD_TOO_LARGE', '迁移包明文体积超过上限')
  }

  const webCrypto = getWebCrypto()
  const salt = new Uint8Array(GNXFER_SALT_BYTES)
  const iv = new Uint8Array(GNXFER_IV_BYTES)
  webCrypto.getRandomValues(salt)
  webCrypto.getRandomValues(iv)
  const saltHex = bytesToHex(salt)
  const ivHex = bytesToHex(iv)
  const flags = includeCredentials ? '1' : '0'
  const iterations = GNXFER_PBKDF2_ITERATIONS
  const key = await deriveGnxferKey(secret, salt, iterations)
  const aad = gnxferHeaderAad(flags, iterations, saltHex, ivHex)
  const combinedBuf = await webCrypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
      tagLength: 128,
    },
    key,
    toArrayBuffer(plaintext),
  )
  const combined = new Uint8Array(combinedBuf)
  if (combined.byteLength < 16) {
    throw new LanTransferProtocolError('ENCRYPT_FAILED', '迁移包加密输出异常')
  }
  const ciphertextBase64 = bytesToBase64(combined)
  return [
    GNXFER_MAGIC,
    `flags=${flags}`,
    `kdf=${GNXFER_KDF}`,
    `iter=${iterations}`,
    `salt=${saltHex}`,
    `iv=${ivHex}`,
    ciphertextBase64,
  ].join('\n')
}

interface ParsedGnxferEnvelope {
  flags: string
  includeCredentials: boolean
  iterations: number
  saltHex: string
  ivHex: string
  salt: Uint8Array
  iv: Uint8Array
  ciphertext: Uint8Array
}

function parseGnxferEnvelope(text: string): ParsedGnxferEnvelope {
  if (typeof text !== 'string') {
    throw new LanTransferProtocolError('INVALID_PACKAGE', '迁移包内容无效')
  }
  const normalized = text.replace(/\r\n/g, '\n').replace(/\n+$/, '')
  if (normalized.length > GNXFER_MAX_CIPHERTEXT_CHARS) {
    throw new LanTransferProtocolError('PACKAGE_TOO_LARGE', '迁移包体积超过上限')
  }
  const lines = normalized.split('\n')
  if (lines.length !== 7) {
    throw new LanTransferProtocolError('INVALID_PACKAGE', '迁移包头部或密文结构无效')
  }
  const [magic, flagsLine, kdfLine, iterLine, saltLine, ivLine, ciphertextLine] = lines as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ]
  if (magic !== GNXFER_MAGIC) {
    throw new LanTransferProtocolError('INVALID_PACKAGE', '迁移包魔数或版本不匹配')
  }
  const flagsMatch = /^flags=([01])$/.exec(flagsLine)
  const kdfMatch = /^kdf=([a-z0-9-]+)$/.exec(kdfLine)
  const iterMatch = /^iter=(\d{1,7})$/.exec(iterLine)
  const saltMatch = /^salt=([0-9a-f]{32})$/.exec(saltLine)
  const ivMatch = /^iv=([0-9a-f]{24})$/.exec(ivLine)
  if (!flagsMatch || !kdfMatch || !iterMatch || !saltMatch || !ivMatch) {
    throw new LanTransferProtocolError('INVALID_PACKAGE', '迁移包明文头字段无效')
  }
  if (kdfMatch[1] !== GNXFER_KDF) {
    throw new LanTransferProtocolError('UNSUPPORTED_KDF', '迁移包密钥派生算法不受支持')
  }
  const flags = flagsMatch[1]!
  const iterations = Number(iterMatch[1])
  if (!Number.isInteger(iterations) || iterations < GNXFER_MIN_ITERATIONS || iterations > GNXFER_MAX_ITERATIONS) {
    throw new LanTransferProtocolError('INVALID_PACKAGE', '迁移包 PBKDF2 迭代次数超出允许范围')
  }
  const saltHex = saltMatch[1]!
  const ivHex = ivMatch[1]!
  const salt = hexToBytesStrict(saltHex, GNXFER_SALT_BYTES, 'salt')
  const iv = hexToBytesStrict(ivHex, GNXFER_IV_BYTES, 'iv')
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(ciphertextLine) || ciphertextLine.length % 4 !== 0) {
    throw new LanTransferProtocolError('INVALID_PACKAGE', '迁移包密文 Base64 无效')
  }
  let ciphertext: Uint8Array
  try {
    ciphertext = base64ToBytes(ciphertextLine)
  } catch {
    throw new LanTransferProtocolError('INVALID_PACKAGE', '迁移包密文 Base64 无效')
  }
  if (ciphertext.byteLength < 17) {
    throw new LanTransferProtocolError('INVALID_PACKAGE', '迁移包密文长度不足')
  }
  return {
    flags,
    includeCredentials: flags === '1',
    iterations,
    saltHex,
    ivHex,
    salt,
    iv,
    ciphertext,
  }
}

/** Reads the unencrypted package header without touching the passphrase or ciphertext body. */
export function inspectGnxferPackage(text: string): GnxferHeaderInfo {
  const env = parseGnxferEnvelope(text)
  return {
    version: GNXFER_VERSION,
    includeCredentials: env.includeCredentials,
    iterations: env.iterations,
  }
}

export async function decodeGnxferPackage(text: string, passphrase: string): Promise<GnxferPayload> {
  const secret = String(passphrase ?? '')
  if (!secret) {
    throw new LanTransferProtocolError('MISSING_PASSPHRASE', '缺少迁移包口令')
  }
  const env = parseGnxferEnvelope(text)
  const key = await deriveGnxferKey(secret, env.salt, env.iterations)
  const aad = gnxferHeaderAad(env.flags, env.iterations, env.saltHex, env.ivHex)
  let plaintextBuf: ArrayBuffer
  try {
    plaintextBuf = await getWebCrypto().subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(env.iv),
        additionalData: toArrayBuffer(aad),
        tagLength: 128,
      },
      key,
      toArrayBuffer(env.ciphertext),
    )
  } catch {
    throw new LanTransferProtocolError('DECRYPT_FAILED', '迁移包解密失败：口令错误或密文被篡改')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(textDecoder.decode(new Uint8Array(plaintextBuf)))
  } catch {
    throw new LanTransferProtocolError('INVALID_PAYLOAD', '迁移包明文不是合法 JSON')
  }
  const payload = validateGnxferPayloadStructure(parsed)
  if (!env.includeCredentials && payload.credentials !== undefined) {
    throw new LanTransferProtocolError('FLAG_MISMATCH', '迁移包声明不含凭据但检测到凭据快照')
  }
  return payload
}

/* ------------------------------------------------------------------ */
/* Zero-dependency QR matrix + lightweight SVG                         */
/* ------------------------------------------------------------------ */

export class QrCodeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'QrCodeError'
  }
}

/** Byte-mode capacity lookup for QR versions 1..10 at error-correction level M. */
const QR_TOTAL_CODEWORDS: readonly number[] = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346]
const QR_ECC_PER_BLOCK_M: readonly number[] = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26]
const QR_NUM_BLOCKS_M: readonly number[] = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5]
const QR_MAX_VERSION = 10
const QR_ALIGN_POSITIONS: ReadonlyArray<readonly number[]> = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
]

export interface QrMatrix {
  version: number
  size: number
  mask: number
  modules: boolean[][]
}

function qrDataCodewords(version: number): number {
  return QR_TOTAL_CODEWORDS[version]! - QR_ECC_PER_BLOCK_M[version]! * QR_NUM_BLOCKS_M[version]!
}

function qrByteCapacity(version: number): number {
  const countBits = version <= 9 ? 8 : 16
  return Math.floor((qrDataCodewords(version) * 8 - 4 - countBits) / 8)
}

function qrGfMultiply(x: number, y: number): number {
  let z = 0
  for (let i = 7; i >= 0; i -= 1) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z & 0xff
}

function qrReedSolomonDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0)
  result[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < degree; j += 1) {
      result[j] = qrGfMultiply(result[j]!, root)
      if (j + 1 < degree) result[j] = result[j]! ^ result[j + 1]!
    }
    root = qrGfMultiply(root, 0x02)
  }
  return result
}

function qrReedSolomonRemainder(data: readonly number[], divisor: readonly number[]): number[] {
  const result = new Array<number>(divisor.length).fill(0)
  for (const byte of data) {
    const factor = byte ^ result.shift()!
    result.push(0)
    for (let i = 0; i < divisor.length; i += 1) {
      result[i] = result[i]! ^ qrGfMultiply(divisor[i]!, factor)
    }
  }
  return result
}

function qrAppendBits(bits: number[], value: number, length: number): void {
  for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1)
}

function qrBuildCodewords(bytes: Uint8Array, version: number): number[] {
  const dataCapacity = qrDataCodewords(version)
  const countBits = version <= 9 ? 8 : 16
  const bits: number[] = []
  qrAppendBits(bits, 0b0100, 4)
  qrAppendBits(bits, bytes.length, countBits)
  for (let i = 0; i < bytes.length; i += 1) qrAppendBits(bits, bytes[i]!, 8)
  const capacityBits = dataCapacity * 8
  const terminator = Math.min(4, capacityBits - bits.length)
  for (let i = 0; i < terminator; i += 1) bits.push(0)
  while (bits.length % 8 !== 0) bits.push(0)
  const dataCodewords: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let value = 0
    for (let j = 0; j < 8; j += 1) value = (value << 1) | bits[i + j]!
    dataCodewords.push(value)
  }
  let padToggle = 0xec
  while (dataCodewords.length < dataCapacity) {
    dataCodewords.push(padToggle)
    padToggle = padToggle === 0xec ? 0x11 : 0xec
  }

  const numBlocks = QR_NUM_BLOCKS_M[version]!
  const eccLen = QR_ECC_PER_BLOCK_M[version]!
  const shortBlockLen = Math.floor(dataCapacity / numBlocks)
  const longBlockCount = dataCapacity % numBlocks
  const divisor = qrReedSolomonDivisor(eccLen)
  const dataBlocks: number[][] = []
  const eccBlocks: number[][] = []
  let offset = 0
  for (let b = 0; b < numBlocks; b += 1) {
    const len = shortBlockLen + (b >= numBlocks - longBlockCount ? 1 : 0)
    const block = dataCodewords.slice(offset, offset + len)
    offset += len
    dataBlocks.push(block)
    eccBlocks.push(qrReedSolomonRemainder(block, divisor))
  }
  const result: number[] = []
  const maxDataLen = shortBlockLen + (longBlockCount > 0 ? 1 : 0)
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) result.push(block[i]!)
    }
  }
  for (let i = 0; i < eccLen; i += 1) {
    for (const block of eccBlocks) result.push(block[i]!)
  }
  return result
}

function qrGetBit(value: number, index: number): boolean {
  return ((value >>> index) & 1) !== 0
}

class QrBuilder {
  readonly size: number
  readonly modules: boolean[][]
  readonly isFunction: boolean[][]

  constructor(readonly version: number) {
    this.size = version * 4 + 17
    this.modules = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false))
    this.isFunction = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false))
  }

  private setFunctionModule(x: number, y: number, isDark: boolean): void {
    this.modules[y]![x] = isDark
    this.isFunction[y]![x] = true
  }

  private drawFinderPattern(cx: number, cy: number): void {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const distance = Math.max(Math.abs(dx), Math.abs(dy))
        const x = cx + dx
        const y = cy + dy
        if (x >= 0 && x < this.size && y >= 0 && y < this.size) {
          this.setFunctionModule(x, y, distance !== 2 && distance !== 4)
        }
      }
    }
  }

  private drawAlignmentPattern(cx: number, cy: number): void {
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        this.setFunctionModule(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
      }
    }
  }

  drawFunctionPatterns(): void {
    for (let i = 0; i < this.size; i += 1) {
      this.setFunctionModule(6, i, i % 2 === 0)
      this.setFunctionModule(i, 6, i % 2 === 0)
    }
    this.drawFinderPattern(3, 3)
    this.drawFinderPattern(this.size - 4, 3)
    this.drawFinderPattern(3, this.size - 4)

    const positions = QR_ALIGN_POSITIONS[this.version] ?? []
    const count = positions.length
    for (let i = 0; i < count; i += 1) {
      for (let j = 0; j < count; j += 1) {
        const skipCorner =
          (i === 0 && j === 0) ||
          (i === 0 && j === count - 1) ||
          (i === count - 1 && j === 0)
        if (!skipCorner) this.drawAlignmentPattern(positions[i]!, positions[j]!)
      }
    }
    this.drawFormatBits(0)
    this.drawVersionBits()
  }

  private drawFormatBits(mask: number): void {
    // Error-correction level M indicator bits = 00; 5-bit data = (0 << 3) | mask.
    const data = mask
    let rem = data
    for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    const bits = ((data << 10) | rem) ^ 0x5412
    for (let i = 0; i <= 5; i += 1) this.setFunctionModule(8, i, qrGetBit(bits, i))
    this.setFunctionModule(8, 7, qrGetBit(bits, 6))
    this.setFunctionModule(8, 8, qrGetBit(bits, 7))
    this.setFunctionModule(7, 8, qrGetBit(bits, 8))
    for (let i = 9; i < 15; i += 1) this.setFunctionModule(14 - i, 8, qrGetBit(bits, i))
    for (let i = 0; i < 8; i += 1) this.setFunctionModule(this.size - 1 - i, 8, qrGetBit(bits, i))
    for (let i = 8; i < 15; i += 1) this.setFunctionModule(8, this.size - 15 + i, qrGetBit(bits, i))
    this.setFunctionModule(8, this.size - 8, true)
  }

  private drawVersionBits(): void {
    if (this.version < 7) return
    let rem = this.version
    for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
    const bits = (this.version << 12) | rem
    for (let i = 0; i < 18; i += 1) {
      const bit = qrGetBit(bits, i)
      const a = this.size - 11 + (i % 3)
      const b = Math.floor(i / 3)
      this.setFunctionModule(a, b, bit)
      this.setFunctionModule(b, a, bit)
    }
  }

  drawCodewords(codewords: readonly number[]): void {
    let bitIndex = 0
    const totalBits = codewords.length * 8
    for (let right = this.size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5
      for (let vert = 0; vert < this.size; vert += 1) {
        for (let j = 0; j < 2; j += 1) {
          const x = right - j
          const upward = ((right + 1) & 2) === 0
          const y = upward ? this.size - 1 - vert : vert
          if (!this.isFunction[y]![x] && bitIndex < totalBits) {
            this.modules[y]![x] = qrGetBit(codewords[bitIndex >>> 3]!, 7 - (bitIndex & 7))
            bitIndex += 1
          }
        }
      }
    }
  }

  applyMask(mask: number): void {
    for (let y = 0; y < this.size; y += 1) {
      for (let x = 0; x < this.size; x += 1) {
        if (this.isFunction[y]![x]) continue
        let invert = false
        switch (mask) {
          case 0:
            invert = (x + y) % 2 === 0
            break
          case 1:
            invert = y % 2 === 0
            break
          case 2:
            invert = x % 3 === 0
            break
          case 3:
            invert = (x + y) % 3 === 0
            break
          case 4:
            invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0
            break
          case 5:
            invert = ((x * y) % 2) + ((x * y) % 3) === 0
            break
          case 6:
            invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0
            break
          case 7:
            invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
            break
          default:
            break
        }
        if (invert) this.modules[y]![x] = !this.modules[y]![x]
      }
    }
  }

  private penaltyScore(): number {
    let penalty = 0
    const size = this.size
    // Rule 1: runs of five or more same-colored modules in rows/columns.
    for (let y = 0; y < size; y += 1) {
      let runColor = false
      let runLength = 0
      for (let x = 0; x < size; x += 1) {
        const color = this.modules[y]![x]!
        if (x === 0 || color !== runColor) {
          runColor = color
          runLength = 1
        } else {
          runLength += 1
        }
        if (runLength === 5) penalty += 3
        else if (runLength > 5) penalty += 1
      }
    }
    for (let x = 0; x < size; x += 1) {
      let runColor = false
      let runLength = 0
      for (let y = 0; y < size; y += 1) {
        const color = this.modules[y]![x]!
        if (y === 0 || color !== runColor) {
          runColor = color
          runLength = 1
        } else {
          runLength += 1
        }
        if (runLength === 5) penalty += 3
        else if (runLength > 5) penalty += 1
      }
    }
    // Rule 2: 2x2 blocks of same color.
    for (let y = 0; y < size - 1; y += 1) {
      for (let x = 0; x < size - 1; x += 1) {
        const color = this.modules[y]![x]!
        if (
          color === this.modules[y]![x + 1] &&
          color === this.modules[y + 1]![x] &&
          color === this.modules[y + 1]![x + 1]
        ) {
          penalty += 3
        }
      }
    }
    // Rule 3: finder-like 1:1:3:1:1 patterns with four light modules on one side.
    const patternA = [true, false, true, true, true, false, true, false, false, false, false]
    const patternB = [false, false, false, false, true, false, true, true, true, false, true]
    const matches = (line: boolean[], start: number, pattern: boolean[]): boolean => {
      for (let i = 0; i < 11; i += 1) if (line[start + i] !== pattern[i]) return false
      return true
    }
    for (let y = 0; y < size; y += 1) {
      const line: boolean[] = [false, false, false, false]
      for (let x = 0; x < size; x += 1) line.push(this.modules[y]![x]!)
      line.push(false, false, false, false)
      for (let i = 0; i <= line.length - 11; i += 1) {
        if (matches(line, i, patternA) || matches(line, i, patternB)) penalty += 40
      }
    }
    for (let x = 0; x < size; x += 1) {
      const line: boolean[] = [false, false, false, false]
      for (let y = 0; y < size; y += 1) line.push(this.modules[y]![x]!)
      line.push(false, false, false, false)
      for (let i = 0; i <= line.length - 11; i += 1) {
        if (matches(line, i, patternA) || matches(line, i, patternB)) penalty += 40
      }
    }
    // Rule 4: dark/light balance.
    let dark = 0
    for (const row of this.modules) for (const cell of row) if (cell) dark += 1
    const total = size * size
    const k = Math.floor(Math.abs(dark * 20 - total * 10) / total)
    penalty += k * 10
    return penalty
  }

  selectBestMask(): number {
    let bestMask = 0
    let bestPenalty = Number.POSITIVE_INFINITY
    for (let mask = 0; mask < 8; mask += 1) {
      this.applyMask(mask)
      this.drawFormatBits(mask)
      const penalty = this.penaltyScore()
      if (penalty < bestPenalty) {
        bestPenalty = penalty
        bestMask = mask
      }
      this.applyMask(mask)
    }
    this.applyMask(bestMask)
    this.drawFormatBits(bestMask)
    return bestMask
  }
}

/** Encodes UTF-8 text into a byte-mode QR matrix (versions 1..10, EC level M). */
export function encodeQrMatrix(text: string): QrMatrix {
  const input = typeof text === 'string' ? text : String(text ?? '')
  const bytes = textEncoder.encode(input)
  if (bytes.length === 0) {
    throw new QrCodeError('QR payload must not be empty')
  }
  let version = 0
  for (let v = 1; v <= QR_MAX_VERSION; v += 1) {
    if (bytes.length <= qrByteCapacity(v)) {
      version = v
      break
    }
  }
  if (version === 0) {
    throw new QrCodeError('QR payload too long for version 10 (EC level M)')
  }
  const builder = new QrBuilder(version)
  builder.drawFunctionPatterns()
  const codewords = qrBuildCodewords(bytes, version)
  builder.drawCodewords(codewords)
  const mask = builder.selectBestMask()
  return {
    version,
    size: builder.size,
    mask,
    modules: builder.modules.map((row) => row.slice()),
  }
}

export interface QrSvgOptions {
  moduleSize?: number
  margin?: number
  darkColor?: string
  lightColor?: string
  title?: string
}

function sanitizeSvgColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const clean = value.trim()
  if (!clean || clean.length > 32) return fallback
  if (!/^[#(),.%\sa-zA-Z0-9-]+$/.test(clean)) return fallback
  return clean
}

function escapeSvgAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Renders a QR matrix as a compact single-path SVG (quiet zone defaults to 4 modules). */
export function renderQrMatrixSvg(matrix: QrMatrix, options: QrSvgOptions = {}): string {
  const moduleSize = Number.isFinite(options.moduleSize) && Number(options.moduleSize) > 0
    ? Math.min(32, Math.max(1, Math.round(Number(options.moduleSize))))
    : 6
  const margin = Number.isFinite(options.margin) && Number(options.margin) >= 0
    ? Math.min(16, Math.max(0, Math.round(Number(options.margin))))
    : 4
  const darkColor = sanitizeSvgColor(options.darkColor, 'rgb(17, 17, 17)')
  const lightColor = sanitizeSvgColor(options.lightColor, 'rgb(255, 255, 255)')
  const totalModules = matrix.size + margin * 2
  const px = totalModules * moduleSize
  let path = ''
  for (let y = 0; y < matrix.size; y += 1) {
    const row = matrix.modules[y]!
    let x = 0
    while (x < matrix.size) {
      if (!row[x]) {
        x += 1
        continue
      }
      let run = 1
      while (x + run < matrix.size && row[x + run]) run += 1
      path += `M${x + margin} ${y + margin}h${run}v1h-${run}z`
      x += run
    }
  }
  const label = options.title ? ` role="img" aria-label="${escapeSvgAttr(options.title)}"` : ' aria-hidden="true"'
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} ${totalModules}" ` +
    `width="${px}" height="${px}"${label} shape-rendering="crispEdges">` +
    `<rect width="${totalModules}" height="${totalModules}" fill="${lightColor}"/>` +
    `<path d="${path}" fill="${darkColor}"/></svg>`
  )
}

/** Convenience helper: encode text and render the QR SVG in one call. */
export function renderQrSvg(text: string, options: QrSvgOptions = {}): string {
  return renderQrMatrixSvg(encodeQrMatrix(text), options)
}

/* ------------------------------------------------------------------ */
/* LAN session application-layer encryption (AES-256-GCM)              */
/* ------------------------------------------------------------------ */

export const LAN_SESSION_PROTOCOL_VERSION = 1
export const LAN_SESSION_PBKDF2_ITERATIONS = 120_000
export const LAN_SESSION_MAX_BODY_CHARS = 8 * 1024 * 1024
export const LAN_SESSION_REQUEST_MAX_AGE_MS = 5 * 60 * 1000
export const LAN_SESSION_SEEN_REQUEST_LIMIT = 512

type LanSessionRequestDecision = 'accepted' | 'STALE_REQUEST' | 'INVALID_REQUEST' | 'DUPLICATE_REQUEST' | 'REQUEST_LIMIT'

function readLanSessionRequestTime(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return null
  const instant = Date.parse(value)
  if (!Number.isFinite(instant)) return null
  const normalized = value.length === 20 ? value.slice(0, -1) + '.000Z' : value
  return new Date(instant).toISOString() === normalized ? instant : null
}

/** Authenticated v1 request metadata, scoped to one pairing session. */
export function createLanSessionRequestWindow(maximumEntries = LAN_SESSION_SEEN_REQUEST_LIMIT) {
  const capacity = Number.isSafeInteger(maximumEntries)
    ? Math.max(1, Math.min(LAN_SESSION_SEEN_REQUEST_LIMIT, maximumEntries))
    : LAN_SESSION_SEEN_REQUEST_LIMIT
  const seenRequestIds = new Map<string, number>()
  let lastClock = Number.NEGATIVE_INFINITY
  return {
    claim({ requestId, sentAt }: { requestId?: unknown; sentAt?: unknown }, nowMs: number): LanSessionRequestDecision {
      if (!Number.isFinite(nowMs)) return 'STALE_REQUEST'
      // A clock correction must not reopen a previously expired request window.
      const now = lastClock = Math.max(lastClock, nowMs)
      const sentMs = readLanSessionRequestTime(sentAt)
      if (sentMs === null || Math.abs(now - sentMs) > LAN_SESSION_REQUEST_MAX_AGE_MS) return 'STALE_REQUEST'
      if (typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(requestId)) return 'INVALID_REQUEST'

      for (const [id, validThrough] of seenRequestIds) {
        if (validThrough < now) seenRequestIds.delete(id)
      }
      if (seenRequestIds.has(requestId)) return 'DUPLICATE_REQUEST'
      // Do not evict still-valid receipts to make room for a new request.
      if (seenRequestIds.size >= capacity) return 'REQUEST_LIMIT'
      seenRequestIds.set(requestId, sentMs + LAN_SESSION_REQUEST_MAX_AGE_MS)
      return 'accepted'
    },
    clear() { seenRequestIds.clear() },
    get size() { return seenRequestIds.size },
  }
}

export interface LanSessionCipherEnvelope {
  v: 1
  iv: string
  ciphertext: string
}

export interface LanSessionKeyMaterial {
  code: string
  certFp: string
}

function normalizeSessionMaterial(material: LanSessionKeyMaterial): {
  code: string
  certFp: string
  salt: Uint8Array
  aad: Uint8Array
} {
  const code = typeof material?.code === 'string' ? material.code.trim() : ''
  if (!validatePairingCode(code)) {
    throw new LanTransferProtocolError('INVALID_CODE', '配对码无效')
  }
  const certFp = typeof material?.certFp === 'string' ? material.certFp.trim().toLowerCase() : ''
  if (!/^[0-9a-f]{64}$/.test(certFp)) {
    throw new LanTransferProtocolError('INVALID_FINGERPRINT', '证书指纹无效')
  }
  const salt = hexToBytesStrict(certFp.slice(0, 32), 16, 'certFp')
  const aad = textEncoder.encode(`gnlan/v${LAN_SESSION_PROTOCOL_VERSION}|${certFp}`)
  return { code, certFp, salt, aad }
}

async function deriveLanSessionKey(material: LanSessionKeyMaterial): Promise<CryptoKey> {
  const { code, salt } = normalizeSessionMaterial(material)
  const subtle = getWebCrypto().subtle
  const baseKey = await subtle.importKey('raw', toArrayBuffer(textEncoder.encode(code)), 'PBKDF2', false, ['deriveKey'])
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: LAN_SESSION_PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/** Encrypts a LAN sync JSON body with a key derived from the one-time pairing code + cert fingerprint. */
export async function encryptLanSessionBody(
  plaintext: string,
  material: LanSessionKeyMaterial,
): Promise<LanSessionCipherEnvelope> {
  const text = typeof plaintext === 'string' ? plaintext : ''
  if (!text || text.length > LAN_SESSION_MAX_BODY_CHARS) {
    throw new LanTransferProtocolError('INVALID_BODY', '局域网同步请求体无效或过大')
  }
  const { aad } = normalizeSessionMaterial(material)
  const key = await deriveLanSessionKey(material)
  const webCrypto = getWebCrypto()
  const iv = new Uint8Array(12)
  webCrypto.getRandomValues(iv)
  const encrypted = await webCrypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
      tagLength: 128,
    },
    key,
    toArrayBuffer(textEncoder.encode(text)),
  )
  return {
    v: LAN_SESSION_PROTOCOL_VERSION,
    iv: bytesToHex(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  }
}

/** Decrypts a LAN sync cipher envelope; any tampering or wrong code raises `DECRYPT_FAILED`. */
export async function decryptLanSessionBody(
  envelope: unknown,
  material: LanSessionKeyMaterial,
): Promise<string> {
  if (!envelope || typeof envelope !== 'object') {
    throw new LanTransferProtocolError('INVALID_BODY', '局域网同步密文格式无效')
  }
  const rec = envelope as Record<string, unknown>
  if (rec.v !== LAN_SESSION_PROTOCOL_VERSION) {
    throw new LanTransferProtocolError('UNSUPPORTED_VERSION', '局域网同步协议版本不受支持')
  }
  const ivHex = typeof rec.iv === 'string' ? rec.iv : ''
  const ciphertextB64 = typeof rec.ciphertext === 'string' ? rec.ciphertext : ''
  if (!/^[0-9a-f]{24}$/.test(ivHex)) {
    throw new LanTransferProtocolError('INVALID_BODY', '局域网同步 IV 无效')
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(ciphertextB64) || ciphertextB64.length > LAN_SESSION_MAX_BODY_CHARS) {
    throw new LanTransferProtocolError('INVALID_BODY', '局域网同步密文无效')
  }
  const { aad } = normalizeSessionMaterial(material)
  let ciphertext: Uint8Array
  try {
    ciphertext = base64ToBytes(ciphertextB64)
  } catch {
    throw new LanTransferProtocolError('INVALID_BODY', '局域网同步密文编码无效')
  }
  if (ciphertext.byteLength < 17) {
    throw new LanTransferProtocolError('INVALID_BODY', '局域网同步密文长度不足')
  }
  const key = await deriveLanSessionKey(material)
  const iv = hexToBytesStrict(ivHex, 12, 'iv')
  try {
    const plainBuf = await getWebCrypto().subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(aad),
        tagLength: 128,
      },
      key,
      toArrayBuffer(ciphertext),
    )
    return textDecoder.decode(new Uint8Array(plainBuf))
  } catch {
    throw new LanTransferProtocolError('DECRYPT_FAILED', '局域网同步密文解密失败：配对码错误或数据被篡改')
  }
}
