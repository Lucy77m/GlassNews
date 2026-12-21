/**
 * Stage A4 — Desktop LAN transfer server & `.gnxfer` encrypted migration helper.
 * Zero new dependencies: ephemeral ECDSA P-256 self-signed X.509 v3 DER certificate built with
 * `node:crypto` ASN.1 primitives, HTTPS only on RFC1918/Tailscale private IPv4, random port,
 * application-layer AES-256-GCM keyed by the one-time pairing code + certificate fingerprint,
 * auto-close after 5 minutes or the first completed sync. `electron/main.ts` stays untouched.
 */
import { X509Certificate, createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { createServer, type Server } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { networkInterfaces } from 'node:os'
import type { LocalSyncEnvelope, LocalSyncMergeStats } from '../../src/contracts/r21'
import {
  createLanSessionRequestWindow,
  decodeGnxferPackage,
  decryptLanSessionBody,
  encodeGnxferPackage,
  encryptLanSessionBody,
  formatPairingUri,
  generatePairingCode,
  GNXFER_MAX_PLAINTEXT_BYTES,
  isPrivateLanIpv4,
  LAN_SESSION_REQUEST_MAX_AGE_MS,
  renderQrSvg,
  type GnxferCredentialSnapshot,
  type GnxferPayload,
} from '../../src/core/lan-transfer-protocol-pure'
import { mergeManyLocalSyncEnvelopes } from '../../src/core/local-sync-merge-pure'
import { selectGnxferBackup } from '../../src/core/gnxfer-backup-shape'

export const LAN_TRANSFER_DEFAULT_TTL_MS = 5 * 60 * 1000
export const LAN_TRANSFER_DEFAULT_MAX_BODY_BYTES = 4 * 1024 * 1024
export const LAN_TRANSFER_MAX_REQUEST_AGE_MS = LAN_SESSION_REQUEST_MAX_AGE_MS

/* ------------------------------------------------------------------ */
/* Minimal DER encoder for self-signed X.509 v3 certificate            */
/* ------------------------------------------------------------------ */

function derLength(length: number): Buffer {
  if (length < 0x80) return Buffer.from([length])
  const bytes: number[] = []
  let remaining = length
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff)
    remaining >>= 8
  }
  return Buffer.from([0x80 | bytes.length, ...bytes])
}

function der(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLength(content.length), content])
}

function derSequence(...items: Buffer[]): Buffer {
  return der(0x30, Buffer.concat(items))
}

function derSet(...items: Buffer[]): Buffer {
  const sorted = [...items].sort((a, b) => Buffer.compare(a, b))
  return der(0x31, Buffer.concat(sorted))
}

function derOid(oid: string): Buffer {
  const parts = oid.split('.').map((p) => Number(p))
  const first = parts[0] ?? 0
  const second = parts[1] ?? 0
  const bytes: number[] = [first * 40 + second]
  for (const part of parts.slice(2)) {
    if (part < 0x80) {
      bytes.push(part)
      continue
    }
    const chunks: number[] = []
    let value = part
    while (value > 0) {
      chunks.unshift(value & 0x7f)
      value >>= 7
    }
    for (let i = 0; i < chunks.length; i += 1) {
      bytes.push(i === chunks.length - 1 ? chunks[i]! : chunks[i]! | 0x80)
    }
  }
  return der(0x06, Buffer.from(bytes))
}

function derInteger(bytes: Buffer): Buffer {
  let start = 0
  while (start < bytes.length - 1 && bytes[start] === 0) start += 1
  let clean = bytes.subarray(start)
  if (clean.length === 0) clean = Buffer.from([0])
  if ((clean[0]! & 0x80) !== 0) clean = Buffer.concat([Buffer.from([0]), clean])
  return der(0x02, clean)
}

function derBoolean(value: boolean): Buffer {
  return der(0x01, Buffer.from([value ? 0xff : 0x00]))
}

function derOctetString(bytes: Buffer): Buffer {
  return der(0x04, bytes)
}

function derBitString(bytes: Buffer, unusedBits = 0): Buffer {
  return der(0x03, Buffer.concat([Buffer.from([unusedBits]), bytes]))
}

function derUtf8String(text: string): Buffer {
  return der(0x0c, Buffer.from(text, 'utf8'))
}

function derUtcTime(date: Date): Buffer {
  const pad = (n: number) => String(n).padStart(2, '0')
  const text =
    pad(date.getUTCFullYear() % 100) +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z'
  return der(0x17, Buffer.from(text, 'ascii'))
}

function derContextConstructed(tagNumber: number, content: Buffer): Buffer {
  return der(0xa0 + tagNumber, content)
}

function derContextPrimitive(tagNumber: number, content: Buffer): Buffer {
  return der(0x80 + tagNumber, content)
}

function makeName(): Buffer {
  const commonName = derSequence(derOid('2.5.4.3'), derUtf8String('GlassNews LAN Transfer'))
  return derSequence(derSet(commonName))
}

function makeExtension(oid: string, critical: boolean, value: Buffer): Buffer {
  return derSequence(derOid(oid), ...(critical ? [derBoolean(true)] : []), derOctetString(value))
}

function pemEncode(label: string, derBytes: Buffer): string {
  const b64 = derBytes.toString('base64').match(/.{1,64}/g)?.join('\n') ?? ''
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----\n`
}

export interface GeneratedLanCertificate {
  certDer: Buffer
  certPem: string
  keyPem: string
  certFp: string
  host: string
  notBefore: Date
  notAfter: Date
}

export function generateLanSelfSignedCertificate(
  host: string,
  options: { now?: Date; validityDays?: number } = {},
): GeneratedLanCertificate {
  if (!isPrivateLanIpv4(host)) {
    throw new Error('LAN_TARGET_MUST_BE_PRIVATE_IPV4')
  }
  const octets = host.split('.').map((n) => Number(n))
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    throw new Error('INVALID_LAN_HOST')
  }
  const now = options.now ?? new Date()
  const validityDays = Math.max(1, Math.min(365, Math.floor(options.validityDays ?? 1)))
  const notBefore = new Date(now.getTime() - 5 * 60 * 1000)
  const notAfter = new Date(now.getTime() + validityDays * 24 * 60 * 60 * 1000)

  const keyPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const spkiDer = keyPair.publicKey.export({ type: 'spki', format: 'der' }) as Buffer
  const privateKeyPem = keyPair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string

  const algorithmIdentifier = derSequence(derOid('1.2.840.10045.4.3.2'))
  const serial = randomBytes(16)
  serial[0] = (serial[0]! & 0x7f) || 0x01
  const name = makeName()
  const validity = derSequence(derUtcTime(notBefore), derUtcTime(notAfter))

  const basicConstraints = makeExtension('2.5.29.19', true, derSequence())
  const keyUsage = makeExtension('2.5.29.15', true, derBitString(Buffer.from([0x80]), 7))
  const extKeyUsage = makeExtension('2.5.29.37', false, derSequence(derOid('1.3.6.1.5.5.7.3.1')))
  const san = makeExtension(
    '2.5.29.17',
    false,
    derSequence(derContextPrimitive(7, Buffer.from(octets))),
  )
  const extensions = derContextConstructed(3, derSequence(basicConstraints, keyUsage, extKeyUsage, san))
  const version = derContextConstructed(0, derInteger(Buffer.from([2])))

  const tbsCertificate = derSequence(
    version,
    derInteger(serial),
    algorithmIdentifier,
    name,
    validity,
    name,
    spkiDer,
    extensions,
  )
  const signature = sign('sha256', tbsCertificate, keyPair.privateKey)
  const certificateDer = derSequence(tbsCertificate, algorithmIdentifier, derBitString(signature, 0))
  const certFp = createHash('sha256').update(certificateDer).digest('hex')
  const parsed = new X509Certificate(certificateDer)
  const parsedFp = parsed.fingerprint256.replace(/:/g, '').toLowerCase()
  if (parsedFp !== certFp) {
    throw new Error('CERTIFICATE_FINGERPRINT_MISMATCH')
  }
  return {
    certDer: certificateDer,
    certPem: pemEncode('CERTIFICATE', certificateDer),
    keyPem: privateKeyPem,
    certFp,
    host,
    notBefore,
    notAfter,
  }
}

/* ------------------------------------------------------------------ */
/* LAN HTTPS server                                                    */
/* ------------------------------------------------------------------ */

export interface LanTransferDataProvider {
  buildEnvelope(nowIso: string): Promise<LocalSyncEnvelope> | LocalSyncEnvelope
  applyEnvelope(merged: LocalSyncEnvelope, nowIso: string): Promise<void> | void
}

export interface StartLanTransferServerOptions {
  host?: string
  port?: number
  ttlMs?: number
  autoCloseOnFirstSync?: boolean
  provider?: LanTransferDataProvider
  maxBodyBytes?: number
  /** Injectable clock/randomness for deterministic tests (pairing code generator). */
  code?: string
  now?: () => Date
}

export interface LanTransferSession {
  host: string
  port: number
  certFp: string
  code: string
  pairingUri: string
  qrSvg: string
  startedAt: string
  expiresAt: string
  getSyncCount(): number
  isClosed(): boolean
  stop(): Promise<void>
  waitForClose(timeoutMs?: number): Promise<boolean>
}

export function findPrivateLanIpv4(): string | null {
  const ifaces = networkInterfaces()
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name] ?? []) {
      if (info.family === 'IPv4' && !info.internal && isPrivateLanIpv4(info.address)) {
        return info.address
      }
    }
  }
  return null
}

async function loadDefaultDesktopProvider(): Promise<LanTransferDataProvider> {
  const [{ getDatabase }, { buildLocalSyncEnvelope, applyLocalSyncEnvelope }, interop] =
    await Promise.all([
      import('./database'),
      import('./local-sync-merge'),
      import('./mobile-workspace-interop'),
    ])
  return {
    buildEnvelope(nowIso: string): LocalSyncEnvelope {
      const db = getDatabase()
      return buildLocalSyncEnvelope(db, {
        deviceId: 'desktop-lan',
        now: nowIso,
        workspace: interop.readDesktopInteropSlice(interop.readDesktopInteropWorkspace(db)),
      })
    },
    applyEnvelope(merged: LocalSyncEnvelope, nowIso: string): void {
      const db = getDatabase()
      db.exec('SAVEPOINT mobile_lan_workspace')
      try {
        const raw = interop.readDesktopInteropWorkspace(db)
        applyLocalSyncEnvelope(db, merged, {
          now: nowIso, workspace: interop.readDesktopInteropSlice(raw),
          onWorkspaceMerged: ({ changed, savedArticles, trackings }) => {
            if (changed) interop.writeDesktopInteropSlice(db, raw, { savedArticles, trackings }, nowIso)
          },
        })
        db.exec('RELEASE SAVEPOINT mobile_lan_workspace')
      } catch (err) {
        db.exec('ROLLBACK TO SAVEPOINT mobile_lan_workspace; RELEASE SAVEPOINT mobile_lan_workspace')
        throw err
      }
    },
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown, closeConnection = false): void {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (closeConnection) res.setHeader('Connection', 'close')
  res.end(body)
}

async function readBody(req: IncomingMessage, maxBytes: number): Promise<string | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let total = 0
    let done = false
    const finish = (value: string | null) => {
      if (done) return
      done = true
      resolve(value)
    }
    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      total += buf.length
      if (total > maxBytes) {
        finish(null)
        req.destroy()
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => finish(Buffer.concat(chunks).toString('utf8')))
    req.on('error', () => finish(null))
    req.on('aborted', () => finish(null))
  })
}

function isValidEnvelopeShape(value: unknown): value is LocalSyncEnvelope {
  if (!value || typeof value !== 'object') return false
  const rec = value as Record<string, unknown>
  return (
    rec.schema === 1 &&
    Array.isArray(rec.entities) &&
    Array.isArray(rec.tombstones) &&
    rec.entities.length <= 10000 &&
    rec.tombstones.length <= 10000
  )
}

export async function startLanTransferServer(options: StartLanTransferServerOptions = {}): Promise<LanTransferSession> {
  const host = options.host ?? findPrivateLanIpv4()
  if (!host || !isPrivateLanIpv4(host)) {
    throw new Error('NO_PRIVATE_LAN_INTERFACE')
  }
  const cert = generateLanSelfSignedCertificate(host, { now: options.now?.() ?? new Date() })
  const code = options.code ?? generatePairingCode()
  const ttlMs = Math.max(1000, Math.min(60 * 60 * 1000, options.ttlMs ?? LAN_TRANSFER_DEFAULT_TTL_MS))
  const autoCloseOnFirstSync = options.autoCloseOnFirstSync !== false
  const maxBodyBytes = Math.max(1024, Math.min(GNXFER_MAX_PLAINTEXT_BYTES, options.maxBodyBytes ?? LAN_TRANSFER_DEFAULT_MAX_BODY_BYTES))
  const providerPromise = options.provider ? Promise.resolve(options.provider) : loadDefaultDesktopProvider()
  const nowFn = options.now ?? (() => new Date())
  const startedMs = nowFn().getTime()
  const startedAt = new Date(startedMs).toISOString()
  const expiresAt = new Date(startedMs + ttlMs).toISOString()
  let syncCount = 0
  let closed = false
  const requestWindow = createLanSessionRequestWindow()
  let closePromise: Promise<void> | null = null
  let resolveClosedSignal: () => void = () => {}
  const closedSignal = new Promise<void>((resolve) => {
    resolveClosedSignal = resolve
  })

  const server: Server = createServer(
    { key: cert.keyPem, cert: cert.certPem, minVersion: 'TLSv1.2' },
    (req, res) => {
      void (async () => {
        try {
          const method = (req.method ?? 'GET').toUpperCase()
          const path = (req.url ?? '').split('?')[0]
          if (method !== 'POST' || path !== '/v1/sync') {
            sendJson(res, method === 'POST' || method === 'GET' ? 404 : 405, { ok: false, error: 'NOT_FOUND' }, true)
            return
          }
          const contentType = String(req.headers['content-type'] ?? '').toLowerCase()
          if (!contentType.includes('application/json')) {
            sendJson(res, 415, { ok: false, error: 'UNSUPPORTED_MEDIA_TYPE' }, true)
            return
          }
          const rawBody = await readBody(req, maxBodyBytes)
          if (rawBody === null) {
            sendJson(res, 413, { ok: false, error: 'PAYLOAD_TOO_LARGE' }, true)
            return
          }
          let cipherBody: unknown
          try {
            cipherBody = JSON.parse(rawBody)
          } catch {
            sendJson(res, 400, { ok: false, error: 'INVALID_JSON' }, true)
            return
          }
          let plaintext: string
          try {
            plaintext = await decryptLanSessionBody(cipherBody, { code, certFp: cert.certFp })
          } catch {
            sendJson(res, 403, { ok: false, error: 'UNAUTHORIZED' }, true)
            return
          }
          let requestPlain: Record<string, unknown>
          try {
            const parsed = JSON.parse(plaintext)
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('bad')
            requestPlain = parsed as Record<string, unknown>
          } catch {
            sendJson(res, 400, { ok: false, error: 'INVALID_REQUEST' }, true)
            return
          }
          if (requestPlain.v !== 1) {
            sendJson(res, 400, { ok: false, error: 'UNSUPPORTED_PROTOCOL' }, true)
            return
          }
          if (!isValidEnvelopeShape(requestPlain.envelope)) {
            sendJson(res, 400, { ok: false, error: 'INVALID_ENVELOPE' }, true)
            return
          }
          if (closed) {
            sendJson(res, 409, { ok: false, error: 'SESSION_CLOSED' }, true)
            return
          }
          const receivedAt = nowFn()
          // Claim the validated, authenticated ID before any provider await.
          const claim = requestWindow.claim({ requestId: requestPlain.requestId, sentAt: requestPlain.sentAt }, receivedAt.getTime())
          if (claim !== 'accepted') {
            const status = claim === 'DUPLICATE_REQUEST' ? 409 : claim === 'REQUEST_LIMIT' ? 429 : 400
            sendJson(res, status, { ok: false, error: claim }, true)
            return
          }
          const requestEnvelope = requestPlain.envelope
          const syncedAt = receivedAt.toISOString()
          const provider = await providerPromise
          const localEnvelope = await provider.buildEnvelope(syncedAt)
          const { merged, stats } = mergeManyLocalSyncEnvelopes(localEnvelope, [requestEnvelope])
          await provider.applyEnvelope(merged, syncedAt)
          syncCount += 1
          const responsePlain = JSON.stringify({
            ok: true,
            syncedAt,
            envelope: merged,
            stats: {
              mergedEntities: stats.mergedEntities,
              remoteEntities: stats.remoteEntities,
              tombstones: stats.tombstones,
            } satisfies Partial<LocalSyncMergeStats>,
          })
          const responseCipher = await encryptLanSessionBody(responsePlain, { code, certFp: cert.certFp })
          sendJson(res, 200, responseCipher, autoCloseOnFirstSync)
          if (autoCloseOnFirstSync) {
            const timer = setTimeout(() => {
              void stop()
            }, 20)
            timer.unref?.()
          }
        } catch {
          if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'INTERNAL_ERROR' }, true)
          else res.end()
        }
      })()
    },
  )

  const requestedPort = options.port && options.port > 0 ? options.port : 0
  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => reject(err)
    server.once('error', onError)
    server.listen(requestedPort, host, () => {
      server.removeListener('error', onError)
      resolve()
    })
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    server.close()
    throw new Error('LAN_SERVER_ADDRESS_UNAVAILABLE')
  }
  const port = address.port
  if (port < 1024 || port > 65535) {
    server.close()
    throw new Error('LAN_SERVER_PORT_RANGE')
  }
  const finalPairingUri = formatPairingUri({ host, port, certFp: cert.certFp, code })
  const qrSvg = renderQrSvg(finalPairingUri, {
    moduleSize: 5,
    margin: 2,
    darkColor: '#111111',
    lightColor: '#ffffff',
    title: 'GlassNews LAN pairing',
  })

  let ttlTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    void stop()
  }, ttlMs)
  ttlTimer.unref?.()

  function stop(): Promise<void> {
    if (closePromise) return closePromise
    closed = true
    requestWindow.clear()
    if (ttlTimer) {
      clearTimeout(ttlTimer)
      ttlTimer = null
    }
    closePromise = new Promise<void>((resolve) => {
      try {
        server.close(() => {
          resolve()
          resolveClosedSignal()
        })
      } catch {
        resolve()
        resolveClosedSignal()
      }
      try {
        server.closeAllConnections?.()
      } catch {
        // ignore
      }
    })
    return closePromise
  }

  return {
    host,
    port,
    certFp: cert.certFp,
    code,
    pairingUri: finalPairingUri,
    qrSvg,
    startedAt,
    expiresAt,
    getSyncCount: () => syncCount,
    isClosed: () => closed,
    stop,
    waitForClose: async (timeoutMs = 2000) => {
      const timeoutPromise = new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), Math.max(10, timeoutMs))
        timer.unref?.()
      })
      return Promise.race([closedSignal.then(() => true), timeoutPromise])
    },
  }
}

/* ------------------------------------------------------------------ */
/* Desktop `.gnxfer` export / import                                   */
/* ------------------------------------------------------------------ */

const FORBIDDEN_KEY_PATTERN = /(api[-_]?key|secret|token|password|passwd|passphrase|cookie|credential|authorization|authheader|signingsecret|ssid)/i

function stripForbiddenKeysDeep(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value
  if (depth > 12) return undefined
  if (Array.isArray(value)) {
    return value.map((item) => stripForbiddenKeysDeep(item, depth + 1)).filter((item) => item !== undefined)
  }
  if (typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEY_PATTERN.test(key)) continue
    if (/^externalcommentcache/i.test(key.replace(/[_-]/g, ''))) continue
    const cleaned = stripForbiddenKeysDeep(child, depth + 1)
    if (cleaned !== undefined) out[key] = cleaned
  }
  return out
}

export interface DesktopGnxferExportOptions {
  passphrase: string
  includeCredentials?: boolean
  now?: Date
  settings?: Record<string, unknown>
  data?: Record<string, unknown>
  credentials?: GnxferCredentialSnapshot
  /** Lazy default credential collector override (tests / callers). */
  collectCredentials?: () => Promise<GnxferCredentialSnapshot | undefined> | GnxferCredentialSnapshot | undefined
}

export interface DesktopGnxferExportResult {
  ok: boolean
  packageText?: string
  byteSize: number
  includeCredentials: boolean
  error?: string
}

async function collectDefaultDesktopCredentials(): Promise<GnxferCredentialSnapshot | undefined> {
  try {
    const settingsService = await import('../settings-service')
    const root = settingsService.readStoredSettings() as Record<string, unknown> | null
    const sync = root && typeof root.sync === 'object' && root.sync && !Array.isArray(root.sync)
      ? (root.sync as Record<string, unknown>)
      : {}
    const webdavRaw = sync.webdav && typeof sync.webdav === 'object' && !Array.isArray(sync.webdav)
      ? (sync.webdav as Record<string, unknown>)
      : {}
    const snapshot: GnxferCredentialSnapshot = {}
    const webdavPassword = settingsService.readWebdavSyncSecret()
    const url = typeof webdavRaw.url === 'string' ? webdavRaw.url : ''
    if (webdavPassword && url) {
      const passphrase = settingsService.readSyncPassphrase()
      snapshot.webdav = {
        url,
        username: typeof webdavRaw.username === 'string' ? webdavRaw.username : '',
        password: webdavPassword,
        ...(typeof webdavRaw.remotePath === 'string' && webdavRaw.remotePath ? { remotePath: webdavRaw.remotePath } : {}),
        ...(passphrase ? { passphrase } : {}),
      }
    }
    try {
      const { getDatabase } = await import('./database')
      const { listFeedSyncAccounts } = await import('./feed-sync-engine')
      const db = getDatabase()
      const accounts = listFeedSyncAccounts(db, { hasSecret: (id: string) => Boolean(settingsService.readFeedSyncSecret(id)) })
      const feedSync: NonNullable<GnxferCredentialSnapshot['feedSync']> = []
      for (const account of accounts) {
        const rawSecret = settingsService.readFeedSyncSecret(account.id)
        if (!rawSecret) continue
        let secret = rawSecret
        try {
          const parsed = JSON.parse(rawSecret) as { password?: unknown; apiToken?: unknown }
          secret = account.provider === 'miniflux'
            ? String(parsed.apiToken ?? parsed.password ?? '')
            : String(parsed.password ?? parsed.apiToken ?? '')
        } catch {
          secret = rawSecret
        }
        if (!secret.trim()) continue
        feedSync.push({
          id: account.id,
          provider: account.provider === 'miniflux' ? 'miniflux' : 'freshrss',
          baseUrl: account.baseUrl,
          username: account.username ?? '',
          secret: secret.trim(),
        })
      }
      if (feedSync.length > 0) snapshot.feedSync = feedSync
    } catch {
      // ignore optional feed sync credential collection failures
    }
    return Object.keys(snapshot).length > 0 ? snapshot : undefined
  } catch {
    return undefined
  }
}

export async function exportDesktopGnxferPackage(
  options: DesktopGnxferExportOptions,
): Promise<DesktopGnxferExportResult> {
  const includeCredentials = options.includeCredentials === true
  try {
    const passphrase = String(options.passphrase ?? '')
    if (passphrase.length < 8) {
      return { ok: false, byteSize: 0, includeCredentials, error: 'Migration passphrase must be at least 8 characters' }
    }
    let settings: Record<string, unknown> = {}
    let data: Record<string, unknown> = {}
    if (options.settings) {
      settings = stripForbiddenKeysDeep(options.settings) as Record<string, unknown>
    } else {
      try {
        const settingsService = await import('../settings-service')
        const raw = settingsService.readStoredSettings()
        settings = stripForbiddenKeysDeep(raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}) as Record<string, unknown>
      } catch {
        settings = {}
      }
    }
    if (options.data) {
      data = stripForbiddenKeysDeep(options.data) as Record<string, unknown>
    } else {
      try {
        const { getDatabase } = await import('./database')
        const { buildFullWorkspaceBackup } = await import('../backup-export')
        const backup = buildFullWorkspaceBackup(getDatabase())
        data = stripForbiddenKeysDeep({ backup }) as Record<string, unknown>
      } catch {
        data = {}
      }
    }
    const payload: GnxferPayload = {
      schema: 1,
      exportedAt: (options.now ?? new Date()).toISOString(),
      source: 'desktop',
      settings,
      data,
    }
    if (includeCredentials) {
      const collected = options.collectCredentials
        ? await options.collectCredentials()
        : options.credentials ?? (await collectDefaultDesktopCredentials())
      payload.credentials = collected ?? {}
    }
    const packageText = await encodeGnxferPackage(payload, passphrase, { includeCredentials })
    if (packageText.length > 24 * 1024 * 1024) {
      return { ok: false, byteSize: packageText.length, includeCredentials, error: 'Migration package exceeds size limit' }
    }
    return { ok: true, packageText, byteSize: packageText.length, includeCredentials }
  } catch (error) {
    return {
      ok: false,
      byteSize: 0,
      includeCredentials,
      error: error instanceof Error ? error.message : 'Failed to export desktop migration package',
    }
  }
}

export interface DesktopGnxferImportOptions {
  now?: Date
  applyBackup?: (backup: unknown) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string }
  applyCredentials?: (
    credentials: GnxferCredentialSnapshot,
  ) => Promise<{ webdav: boolean; feedSync: number; byok: number }> | { webdav: boolean; feedSync: number; byok: number }
}

export interface DesktopGnxferImportResult {
  ok: boolean
  includeCredentials: boolean
  backupImported: boolean
  importedSettings: boolean
  importedRecordCount?: number
  credentialsApplied: { webdav: boolean; feedSync: number; byok: number }
  error?: string
}

async function applyDefaultDesktopCredentials(
  creds: GnxferCredentialSnapshot,
): Promise<{ webdav: boolean; feedSync: number; byok: number }> {
  const applied = { webdav: false, feedSync: 0, byok: 0 }
  const settingsService = await import('../settings-service')
  if (creds.webdav && creds.webdav.url && creds.webdav.password) {
    const saved = settingsService.saveWebdavSyncSecret(creds.webdav.password)
    if (saved.ok) applied.webdav = true
    if (creds.webdav.passphrase) settingsService.saveSyncPassphrase(creds.webdav.passphrase)
  }
  if (Array.isArray(creds.feedSync)) {
    for (const item of creds.feedSync.slice(0, 20)) {
      if (!item?.id || !item.secret) continue
      const payload = item.provider === 'miniflux' ? { apiToken: item.secret } : { password: item.secret }
      const saved = settingsService.saveFeedSyncSecret(item.id, JSON.stringify(payload))
      if (saved.ok) applied.feedSync += 1
    }
  }
  if (Array.isArray(creds.byok)) {
    for (const item of creds.byok.slice(0, 20)) {
      if (!item?.providerId || !item.apiKey) continue
      const saved = settingsService.saveCredential(item.providerId, item.apiKey)
      if (saved.ok) applied.byok += 1
    }
  }
  return applied
}

export async function importDesktopGnxferPackage(
  packageText: string,
  passphrase: string,
  options: DesktopGnxferImportOptions = {},
): Promise<DesktopGnxferImportResult> {
  const emptyApplied = { webdav: false, feedSync: 0, byok: 0 }
  let payload: GnxferPayload
  try {
    payload = await decodeGnxferPackage(packageText, String(passphrase ?? ''))
  } catch (error) {
    return {
      ok: false,
      includeCredentials: false,
      backupImported: false,
      importedSettings: false,
      credentialsApplied: emptyApplied,
      error: error instanceof Error ? error.message : 'Failed to decrypt migration package',
    }
  }
  try {
    let backupImported = false
    let importedSettings = false
    let importedRecordCount: number | undefined
    const selected = selectGnxferBackup(payload)
    if (!selected && (!payload.credentials || Object.keys(payload.data ?? {}).length > 0)) {
      throw new Error('No supported backup data in migration package')
    }
    if (selected?.kind === 'mobile') {
      const { importMobileBackupSubset } = await import('../backup-mobile-subset')
      const res = importMobileBackupSubset(selected.backup)
      if (!res.ok) throw new Error(res.error || 'Mobile backup import failed')
      importedRecordCount = res.mobileSubsetRecords
      backupImported = true
    } else if (selected?.kind === 'desktop') {
      const backup = selected.backup
      if (options.applyBackup) {
        const res = await options.applyBackup(backup)
        if (!res.ok) {
          return {
            ok: false,
            includeCredentials: Boolean(payload.credentials),
            backupImported: false,
            importedSettings: false,
            credentialsApplied: emptyApplied,
            error: res.error || 'Backup restore failed',
          }
        }
        backupImported = true
      } else {
        const { restoreFullWorkspaceBackupPayload } = await import('../backup-import')
        const res = await restoreFullWorkspaceBackupPayload(backup, {})
        if (!res.ok) {
          return {
            ok: false,
            includeCredentials: Boolean(payload.credentials),
            backupImported: false,
            importedSettings: false,
            credentialsApplied: emptyApplied,
            error: res.error || 'Backup restore failed',
          }
        }
        backupImported = true
      }
      importedSettings = selected.includesSettings
    }
    const credentialsApplied = payload.credentials
      ? options.applyCredentials
        ? await options.applyCredentials(payload.credentials)
        : await applyDefaultDesktopCredentials(payload.credentials)
      : emptyApplied
    if (!backupImported && !credentialsApplied.webdav && !credentialsApplied.feedSync && !credentialsApplied.byok) {
      throw new Error('Migration package did not apply any data')
    }
    return {
      ok: true,
      includeCredentials: Boolean(payload.credentials),
      backupImported,
      importedSettings,
      ...(importedRecordCount !== undefined ? { importedRecordCount } : {}),
      credentialsApplied,
    }
  } catch (error) {
    return {
      ok: false,
      includeCredentials: Boolean(payload.credentials),
      backupImported: false,
      importedSettings: false,
      credentialsApplied: emptyApplied,
      error: error instanceof Error ? error.message : 'Migration package import failed',
    }
  }
}
