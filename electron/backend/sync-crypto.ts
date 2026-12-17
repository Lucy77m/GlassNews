import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import type { LocalSyncEncryptedEnvelope, LocalSyncEnvelope } from '../../src/contracts/r21'

const KDF_N = 16384
const KDF_R = 8
const KDF_P = 1
const KDF_MAXMEM = 64 * 1024 * 1024
const KEY_LEN = 32
const IV_LEN = 12
const TAG_LEN = 16
const SALT_LEN = 16

export class SyncCryptoError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SyncCryptoError'
  }
}

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return scryptSync(passphrase, salt, KEY_LEN, {
    N: KDF_N,
    r: KDF_R,
    p: KDF_P,
    maxmem: KDF_MAXMEM,
  })
}

/**
 * R21 端到端口令加密：`scryptSync` 派生 32B 密钥 + AES-256-GCM（12B IV + 16B AuthTag）。
 * 口令仅存本机 safeStorage，绝不写入同步包或设置文件。
 */
export function encryptSyncPayload(payload: LocalSyncEnvelope, passphrase: string): LocalSyncEncryptedEnvelope {
  const clean = String(passphrase ?? '')
  if (clean.length < 8) throw new SyncCryptoError('同步口令至少需要 8 个字符')
  const salt = randomBytes(SALT_LEN)
  const iv = randomBytes(IV_LEN)
  const key = deriveKey(clean, salt)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from('glassnews-sync-v1', 'utf8'))
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8')
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
  const authTag = cipher.getAuthTag()
  return {
    schema: 1,
    encrypted: true,
    algorithm: 'aes-256-gcm',
    kdf: 'scrypt',
    salt: salt.toString('hex'),
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
    ciphertext: ciphertext.toString('base64'),
  }
}

export function isEncryptedSyncEnvelope(value: unknown): value is LocalSyncEncryptedEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const rec = value as Record<string, unknown>
  return rec.encrypted === true && typeof rec.ciphertext === 'string' && typeof rec.salt === 'string'
}

export function decryptSyncPayload(envelope: LocalSyncEncryptedEnvelope, passphrase: string): LocalSyncEnvelope {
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
    const salt = Buffer.from(envelope.salt, 'hex')
    const iv = Buffer.from(envelope.iv, 'hex')
    const authTag = Buffer.from(envelope.authTag, 'hex')
    if (salt.length !== SALT_LEN || iv.length !== IV_LEN || authTag.length !== TAG_LEN) {
      throw new SyncCryptoError('同步包加密参数长度无效')
    }
    const key = deriveKey(clean, salt)
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(Buffer.from('glassnews-sync-v1', 'utf8'))
    decipher.setAuthTag(authTag)
    const plaintext = Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final()])
    const parsed = JSON.parse(plaintext.toString('utf8')) as LocalSyncEnvelope
    if (!parsed || parsed.schema !== 1 || !Array.isArray(parsed.entities) || !Array.isArray(parsed.tombstones)) {
      throw new SyncCryptoError('同步包明文结构无效')
    }
    return parsed
  } catch (error) {
    if (error instanceof SyncCryptoError) throw error
    throw new SyncCryptoError('同步包解密失败：口令错误或密文被篡改')
  }
}

export function serializeSyncEnvelope(
  envelope: LocalSyncEnvelope,
  passphrase?: string | null,
): string {
  const payload = passphrase ? encryptSyncPayload(envelope, passphrase) : envelope
  return JSON.stringify(payload, null, 2)
}
