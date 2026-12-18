import { scryptAsync } from '@noble/hashes/scrypt.js'
import type { LocalSyncEncryptedEnvelope, LocalSyncEnvelope } from '../contracts/r21'

const KDF_N = 16384
const KDF_R = 8
const KDF_P = 1
const KDF_MAXMEM = 64 * 1024 * 1024
const KEY_LEN = 32
const IV_LEN = 12
const TAG_LEN = 16
const SALT_LEN = 16

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder('utf-8')
const AAD_BYTES = textEncoder.encode('glassnews-sync-v1')

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export class SyncCryptoError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SyncCryptoError'
  }
}

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0')
  }
  return out
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim()
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new SyncCryptoError('同步包加密参数十六进制格式无效')
  }
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = ''
  const len = bytes.length
  let i = 0
  while (i < len) {
    const b0 = bytes[i++]!
    const hasB1 = i < len
    const b1 = hasB1 ? bytes[i++]! : 0
    const hasB2 = i < len
    const b2 = hasB2 ? bytes[i++]! : 0
    const triplet = (b0 << 16) | (b1 << 8) | b2
    out += BASE64_ALPHABET[(triplet >> 18) & 0x3f]
    out += BASE64_ALPHABET[(triplet >> 12) & 0x3f]
    out += hasB1 ? BASE64_ALPHABET[(triplet >> 6) & 0x3f] : '='
    out += hasB2 ? BASE64_ALPHABET[triplet & 0x3f] : '='
  }
  return out
}

export function base64ToBytes(raw: string): Uint8Array {
  const clean = raw.replace(/\s+/g, '')
  if (clean.length === 0) return new Uint8Array(0)
  if (clean.length % 4 !== 0) {
    throw new SyncCryptoError('同步包密文 Base64 长度无效')
  }
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0
  const outLen = (clean.length / 4) * 3 - padding
  const out = new Uint8Array(outLen)
  let outIdx = 0
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_ALPHABET.indexOf(clean[i]!)
    const c1 = BASE64_ALPHABET.indexOf(clean[i + 1]!)
    const c2 = clean[i + 2] === '=' ? 0 : BASE64_ALPHABET.indexOf(clean[i + 2]!)
    const c3 = clean[i + 3] === '=' ? 0 : BASE64_ALPHABET.indexOf(clean[i + 3]!)
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) {
      throw new SyncCryptoError('同步包密文 Base64 字符无效')
    }
    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3
    if (outIdx < outLen) out[outIdx++] = (triplet >> 16) & 0xff
    if (outIdx < outLen) out[outIdx++] = (triplet >> 8) & 0xff
    if (outIdx < outLen) out[outIdx++] = triplet & 0xff
  }
  return out
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function getWebCrypto(): Crypto {
  const c = globalThis.crypto
  if (!c || !c.subtle || typeof c.getRandomValues !== 'function') {
    throw new SyncCryptoError('当前运行环境缺少 WebCrypto（AES-GCM）支持')
  }
  return c
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const rawKey = await scryptAsync(textEncoder.encode(passphrase), salt, {
    N: KDF_N,
    r: KDF_R,
    p: KDF_P,
    dkLen: KEY_LEN,
    maxmem: KDF_MAXMEM,
  })
  return getWebCrypto().subtle.importKey(
    'raw',
    toArrayBuffer(rawKey),
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  )
}

export function isEncryptedSyncEnvelope(value: unknown): value is LocalSyncEncryptedEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const rec = value as Record<string, unknown>
  return rec.encrypted === true && typeof rec.ciphertext === 'string' && typeof rec.salt === 'string'
}

/**
 * 纯 TS / WebCrypto 端到端口令加密：
 * - scryptAsync(N=16384, r=8, p=1, dkLen=32, maxmem=64MB) + WebCrypto AES-256-GCM；
 * - 12B IV + 16B authTag + AAD='glassnews-sync-v1'，与桌面端 `electron/backend/sync-crypto.ts` 字节级双向互通。
 */
export async function encryptSyncPayloadAsync(
  payload: LocalSyncEnvelope,
  passphrase: string,
): Promise<LocalSyncEncryptedEnvelope> {
  const clean = String(passphrase ?? '')
  if (clean.length < 8) throw new SyncCryptoError('同步口令至少需要 8 个字符')
  const webCrypto = getWebCrypto()
  const salt = new Uint8Array(SALT_LEN)
  const iv = new Uint8Array(IV_LEN)
  webCrypto.getRandomValues(salt)
  webCrypto.getRandomValues(iv)

  const key = await deriveAesKey(clean, salt)
  const plaintext = textEncoder.encode(JSON.stringify(payload))
  const combinedBuf = await webCrypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(AAD_BYTES),
      tagLength: TAG_LEN * 8,
    },
    key,
    toArrayBuffer(plaintext),
  )
  const combined = new Uint8Array(combinedBuf)
  if (combined.byteLength < TAG_LEN) {
    throw new SyncCryptoError('同步包加密输出异常')
  }
  const ciphertext = combined.subarray(0, combined.byteLength - TAG_LEN)
  const authTag = combined.subarray(combined.byteLength - TAG_LEN)

  return {
    schema: 1,
    encrypted: true,
    algorithm: 'aes-256-gcm',
    kdf: 'scrypt',
    salt: bytesToHex(salt),
    iv: bytesToHex(iv),
    authTag: bytesToHex(authTag),
    ciphertext: bytesToBase64(ciphertext),
  }
}

export async function decryptSyncPayloadAsync(
  envelope: LocalSyncEncryptedEnvelope,
  passphrase: string,
): Promise<LocalSyncEnvelope> {
  const clean = String(passphrase ?? '')
  if (!clean) throw new SyncCryptoError('缺少同步口令，无法解密同步包')
  try {
    if (
      envelope.algorithm !== 'aes-256-gcm' ||
      envelope.kdf !== 'scrypt' ||
      typeof envelope.salt !== 'string' ||
      typeof envelope.iv !== 'string' ||
      typeof envelope.authTag !== 'string' ||
      typeof envelope.ciphertext !== 'string'
    ) {
      throw new SyncCryptoError('同步包加密头格式无效')
    }
    const salt = hexToBytes(envelope.salt)
    const iv = hexToBytes(envelope.iv)
    const authTag = hexToBytes(envelope.authTag)
    if (salt.length !== SALT_LEN || iv.length !== IV_LEN || authTag.length !== TAG_LEN) {
      throw new SyncCryptoError('同步包加密参数长度无效')
    }
    const ciphertext = base64ToBytes(envelope.ciphertext)
    const combined = new Uint8Array(ciphertext.byteLength + authTag.byteLength)
    combined.set(ciphertext, 0)
    combined.set(authTag, ciphertext.byteLength)

    const key = await deriveAesKey(clean, salt)
    const plaintextBuf = await getWebCrypto().subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(AAD_BYTES),
        tagLength: TAG_LEN * 8,
      },
      key,
      toArrayBuffer(combined),
    )
    const parsed = JSON.parse(textDecoder.decode(new Uint8Array(plaintextBuf))) as LocalSyncEnvelope
    if (!parsed || parsed.schema !== 1 || !Array.isArray(parsed.entities) || !Array.isArray(parsed.tombstones)) {
      throw new SyncCryptoError('同步包明文结构无效')
    }
    return parsed
  } catch (error) {
    if (error instanceof SyncCryptoError) throw error
    throw new SyncCryptoError('同步包解密失败：口令错误或密文被篡改')
  }
}

export async function serializeSyncEnvelopeAsync(
  envelope: LocalSyncEnvelope,
  passphrase?: string | null,
): Promise<string> {
  const payload = passphrase ? await encryptSyncPayloadAsync(envelope, passphrase) : envelope
  return JSON.stringify(payload, null, 2)
}
