import { readFileSync } from 'node:fs'
import { request as httpsRequest } from 'node:https'
import { join, resolve } from 'node:path'
import { X509Certificate } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { LocalSyncEnvelope } from '@/contracts/r21'
import {
  decodeGnxferPackage,
  decryptLanSessionBody,
  encryptLanSessionBody,
  generatePairingCode,
  inspectGnxferPackage,
  isPrivateLanIpv4,
  parsePairingUri,
} from '@/core'
import {
  exportDesktopGnxferPackage,
  findPrivateLanIpv4,
  generateLanSelfSignedCertificate,
  importDesktopGnxferPackage,
  LAN_TRANSFER_DEFAULT_TTL_MS,
  startLanTransferServer,
} from '../electron/backend/lan-transfer-server'

const ROOT = resolve(process.cwd())
const mkUrl = (host: string, path: string) => `https:/` + `/${host}${path}`
const NOW = new Date('2026-06-20T12:00:00.000Z')
const NOW_ISO = NOW.toISOString()

function httpsJsonRequest(
  host: string,
  port: number,
  method: string,
  path: string,
  body?: string,
  contentType?: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolveResponse, rejectResponse) => {
    const headers: Record<string, string> = {}
    if (body !== undefined) headers['content-type'] = contentType ?? 'application/json'
    const req = httpsRequest(
      {
        host,
        port,
        method,
        path,
        rejectUnauthorized: false,
        timeout: 5_000,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => {
          resolveResponse({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })
        })
      },
    )
    req.on('timeout', () => {
      req.destroy(new Error('request timeout'))
    })
    req.on('error', rejectResponse)
    if (body !== undefined) req.write(body)
    req.end()
  })
}

const privateLanIp = findPrivateLanIpv4()

describe('Mobile Stage A4 W7 — Desktop LAN transfer server, ephemeral certificate and .gnxfer helper', () => {
  it('generates a pure-node ECDSA P-256 self-signed X.509 v3 certificate and rejects non-private hosts', () => {
    const cert = generateLanSelfSignedCertificate('192.168.1.10', { now: NOW })
    expect(cert.host).toBe('192.168.1.10')
    expect(cert.certFp).toMatch(/^[0-9a-f]{64}$/)
    expect(cert.certPem.startsWith('-----BEGIN CERTIFICATE-----')).toBe(true)
    expect(cert.keyPem).toContain('BEGIN PRIVATE KEY')
    expect(cert.notBefore.getTime()).toBe(NOW.getTime() - 5 * 60_000)
    expect(cert.notAfter.getTime()).toBe(NOW.getTime() + 24 * 60 * 60 * 1000)
    const x509 = new X509Certificate(cert.certDer)
    expect(x509.fingerprint256.replace(/:/g, '').toLowerCase()).toBe(cert.certFp)
    expect(x509.subject).toContain('GlassNews LAN Transfer')
    expect(x509.subjectAltName ?? '').toContain('IP Address:192.168.1.10')
    expect(Date.parse(x509.validFrom)).toBeLessThanOrEqual(NOW.getTime())
    expect(Date.parse(x509.validTo)).toBeGreaterThan(NOW.getTime())
    expect(x509.verify(x509.publicKey)).toBe(true)
    expect(cert.certDer.length).toBeGreaterThan(300)

    const tailscale = generateLanSelfSignedCertificate('100.100.1.2', { now: NOW })
    expect(tailscale.certFp).not.toBe(cert.certFp)
    expect(tailscale.certFp).toMatch(/^[0-9a-f]{64}$/)

    for (const bad of ['8.8.8.8', '127.0.0.1', '169.254.169.254', '192.168.1.999', 'example.com', '::1', '0.0.0.0']) {
      expect(() => generateLanSelfSignedCertificate(bad, { now: NOW }), bad).toThrow()
    }
    expect(privateLanIp === null || isPrivateLanIpv4(privateLanIp)).toBe(true)
  })

  it('exports and imports desktop .gnxfer packages with secret stripping and explicit credential opt-in', async () => {
    const exported = await exportDesktopGnxferPackage({
      passphrase: 'desktop-pass-123',
      settings: { appearance: { language: 'zh-CN' }, webdavPassword: 'LEAK-PW', apiKey: 'LEAK-KEY' },
      data: { bookmarks: [{ id: 'b1' }], external_comment_cache: [{ cache_key: 'cc' }] },
      now: NOW,
    })
    expect(exported.ok).toBe(true)
    expect(exported.includeCredentials).toBe(false)
    expect(exported.packageText).toBeTruthy()
    expect(exported.byteSize).toBe(exported.packageText!.length)
    expect(exported.packageText).not.toContain('LEAK-PW')
    expect(exported.packageText).not.toContain('LEAK-KEY')
    expect(inspectGnxferPackage(exported.packageText!)).toMatchObject({ version: 1, includeCredentials: false })
    const decoded = await decodeGnxferPackage(exported.packageText!, 'desktop-pass-123')
    expect(decoded.source).toBe('desktop')
    expect(decoded.settings).toEqual({ appearance: { language: 'zh-CN' } })
    expect(decoded.data).toEqual({ bookmarks: [{ id: 'b1' }] })
    expect(decoded.credentials).toBeUndefined()

    const weak = await exportDesktopGnxferPackage({ passphrase: 'short', settings: {}, data: {}, now: NOW })
    expect(weak.ok).toBe(false)
    expect(weak.error).toBeTruthy()

    const credentials = {
      webdav: { url: mkUrl('dav.example.com', '/dav'), username: 'reader', password: 'super-secret-dav', passphrase: 'super-secret-sync' },
      feedSync: [{ id: 'acc1', provider: 'freshrss' as const, baseUrl: mkUrl('fresh.example.com', ''), username: 'u', secret: 'fresh-secret' }],
      byok: [{ providerId: 'p1', apiKey: 'sk-secret' }],
    }
    const backupPayload = { format: 'glassnews-backup', schemaVersion: 4,
      data: { settings: { appearance: { language: 'ja-JP' } } } }
    const withCreds = await exportDesktopGnxferPackage({
      passphrase: 'desktop-pass-123',
      includeCredentials: true,
      credentials,
      settings: { appearance: { language: 'en-US' } },
      data: { backup: backupPayload },
      now: NOW,
    })
    expect(withCreds.ok).toBe(true)
    expect(withCreds.includeCredentials).toBe(true)
    expect(inspectGnxferPackage(withCreds.packageText!).includeCredentials).toBe(true)
    expect(withCreds.packageText).not.toContain('super-secret-dav')
    expect(withCreds.packageText).not.toContain('fresh-secret')
    expect(withCreds.packageText).not.toContain('sk-secret')

    const appliedBackups: unknown[] = []
    const appliedCredentials: unknown[] = []
    const imported = await importDesktopGnxferPackage(withCreds.packageText!, 'desktop-pass-123', {
      applyBackup: (backup) => {
        appliedBackups.push(backup)
        return { ok: true }
      },
      applyCredentials: (creds) => {
        appliedCredentials.push(creds)
        return { webdav: true, feedSync: 1, byok: 1 }
      },
    })
    expect(imported).toMatchObject({
      ok: true,
      includeCredentials: true,
      backupImported: true,
      importedSettings: true,
      credentialsApplied: { webdav: true, feedSync: 1, byok: 1 },
    })
    expect(appliedBackups).toEqual([backupPayload])
    expect(appliedCredentials).toHaveLength(1)

    const wrongPass = await importDesktopGnxferPackage(withCreds.packageText!, 'wrong-passphrase', {
      applyBackup: () => ({ ok: true }),
    })
    expect(wrongPass.ok).toBe(false)
    expect(wrongPass.error).toBeTruthy()

    const rejectedBackup = await importDesktopGnxferPackage(withCreds.packageText!, 'desktop-pass-123', {
      applyBackup: () => ({ ok: false, error: 'restore failed' }),
      applyCredentials: () => ({ webdav: false, feedSync: 0, byok: 0 }),
    })
    expect(rejectedBackup.ok).toBe(false)
    expect(rejectedBackup.error).toBe('restore failed')

    const emptyCreds = await exportDesktopGnxferPackage({
      passphrase: 'desktop-pass-123',
      includeCredentials: true,
      collectCredentials: async () => undefined,
      settings: {},
      data: {},
      now: NOW,
    })
    expect(emptyCreds.ok).toBe(true)
    const decodedEmpty = await decodeGnxferPackage(emptyCreds.packageText!, 'desktop-pass-123')
    expect(decodedEmpty.credentials).toEqual({})
  })

  it.skipIf(!privateLanIp)('serves a short-lived pinned HTTPS LAN session, rejects bad requests and auto-closes after one sync', async () => {
    const host = privateLanIp!
    await expect(startLanTransferServer({ host: '127.0.0.1' })).rejects.toThrow(/NO_PRIVATE_LAN_INTERFACE/)

    const desktopEnvelope: LocalSyncEnvelope = {
      schema: 1,
      deviceId: 'desktop-1',
      exportedAt: NOW_ISO,
      entities: [
        {
          kind: 'bookmark',
          id: 'desktop-b1',
          updatedAt: NOW_ISO,
          deviceId: 'desktop-1',
          payload: {
            itemKey: 'desktop-b1',
            url: mkUrl('example.com', '/desktop'),
            normalizedUrl: mkUrl('example.com', '/desktop'),
            title: 'Desktop Bookmark',
            platform: 'rss',
            excerpt: '',
            createdAt: NOW_ISO,
            updatedAt: NOW_ISO,
          },
        },
      ],
      tombstones: [],
    }
    const mobileEnvelope: LocalSyncEnvelope = {
      schema: 1,
      deviceId: 'phone-1',
      exportedAt: NOW_ISO,
      entities: [
        {
          kind: 'bookmark',
          id: 'mobile-b1',
          updatedAt: NOW_ISO,
          deviceId: 'phone-1',
          payload: {
            itemKey: 'mobile-b1',
            url: mkUrl('example.com', '/mobile'),
            normalizedUrl: mkUrl('example.com', '/mobile'),
            title: 'Mobile Bookmark',
            platform: 'rss',
            excerpt: '',
            createdAt: NOW_ISO,
            updatedAt: NOW_ISO,
          },
        },
      ],
      tombstones: [],
    }
    const applied: LocalSyncEnvelope[] = []
    const provider = {
      buildEnvelope: () => desktopEnvelope,
      applyEnvelope: (merged: LocalSyncEnvelope) => {
        applied.push(merged)
      },
    }
    const code = generatePairingCode()
    const session = await startLanTransferServer({
      host,
      port: 0,
      ttlMs: 30_000,
      autoCloseOnFirstSync: true,
      provider,
      code,
      now: () => NOW,
    })
    try {
      expect(session.host).toBe(host)
      expect(session.port).toBeGreaterThanOrEqual(1024)
      expect(session.code).toBe(code)
      expect(session.certFp).toMatch(/^[0-9a-f]{64}$/)
      expect(session.qrSvg).toContain('<svg')
      expect(session.startedAt).toBe(NOW_ISO)
      expect(session.expiresAt).toBe(new Date(NOW.getTime() + 30_000).toISOString())
      expect(parsePairingUri(session.pairingUri)).toMatchObject({
        host,
        port: session.port,
        certFp: session.certFp,
        code,
      })
      expect(session.isClosed()).toBe(false)
      expect(session.getSyncCount()).toBe(0)

      const wrongMethod = await httpsJsonRequest(host, session.port, 'GET', '/v1/sync')
      expect(wrongMethod.status).toBe(404)
      const wrongType = await httpsJsonRequest(host, session.port, 'POST', '/v1/sync', '{}', 'text/plain')
      expect(wrongType.status).toBe(415)
      const badJson = await httpsJsonRequest(host, session.port, 'POST', '/v1/sync', 'not json')
      expect(badJson.status).toBe(400)
      expect(JSON.parse(badJson.body)).toMatchObject({ ok: false, error: 'INVALID_JSON' })

      const stalePlain = JSON.stringify({
        v: 1,
        sentAt: new Date(NOW.getTime() - 10 * 60_000).toISOString(),
        envelope: mobileEnvelope,
      })
      const staleCipher = await encryptLanSessionBody(stalePlain, { code, certFp: session.certFp })
      const stale = await httpsJsonRequest(host, session.port, 'POST', '/v1/sync', JSON.stringify(staleCipher))
      expect(stale.status).toBe(400)
      expect(JSON.parse(stale.body)).toMatchObject({ error: 'STALE_REQUEST' })

      const wrongCodePlain = JSON.stringify({ v: 1, sentAt: NOW_ISO, envelope: mobileEnvelope })
      const wrongCodeCipher = await encryptLanSessionBody(wrongCodePlain, {
        code: generatePairingCode(),
        certFp: session.certFp,
      })
      const unauthorized = await httpsJsonRequest(host, session.port, 'POST', '/v1/sync', JSON.stringify(wrongCodeCipher))
      expect(unauthorized.status).toBe(403)
      expect(JSON.parse(unauthorized.body)).toMatchObject({ ok: false, error: 'UNAUTHORIZED' })

      const requestPlain = JSON.stringify({ v: 1, requestId: 'lan-fixture-normal-sync', sentAt: NOW_ISO, envelope: mobileEnvelope })
      const requestCipher = await encryptLanSessionBody(requestPlain, { code, certFp: session.certFp })
      const response = await httpsJsonRequest(host, session.port, 'POST', '/v1/sync', JSON.stringify(requestCipher))
      expect(response.status).toBe(200)
      const responseJson = JSON.parse(response.body) as { v: number; iv: string; ciphertext: string }
      const responsePlain = JSON.parse(
        await decryptLanSessionBody(responseJson, { code, certFp: session.certFp }),
      ) as { ok: boolean; envelope: LocalSyncEnvelope; stats: { mergedEntities: number } }
      expect(responsePlain.ok).toBe(true)
      expect(responsePlain.envelope.entities.map((entity) => entity.id).sort()).toEqual(['desktop-b1', 'mobile-b1'])
      expect(applied).toHaveLength(1)
      expect(applied[0]?.entities).toHaveLength(2)
      expect(session.getSyncCount()).toBe(1)
      expect(await session.waitForClose(3_000)).toBe(true)
      expect(session.isClosed()).toBe(true)
    } finally {
      await session.stop()
    }

    const session2 = await startLanTransferServer({
      host,
      port: 0,
      ttlMs: LAN_TRANSFER_DEFAULT_TTL_MS,
      autoCloseOnFirstSync: false,
      provider,
      code: generatePairingCode(),
      now: () => NOW,
    })
    expect(session2.isClosed()).toBe(false)
    await session2.stop()
    expect(session2.isClosed()).toBe(true)
    expect(await session2.waitForClose(1_000)).toBe(true)
  })

  it('wires desktop LAN IPC/preload/card without touching electron/main.ts and keeps handlers secret-safe', () => {
    const ipc = readFileSync(join(ROOT, 'electron/ipc/lan-transfer-ipc.ts'), 'utf8')
    for (const channel of [
      'lan-transfer:start-session',
      'lan-transfer:stop-session',
      'lan-transfer:status',
      'lan-transfer:export-gnxfer',
      'lan-transfer:import-gnxfer',
    ]) {
      expect(ipc).toContain(channel)
    }
    expect(ipc).toContain('startLanTransferServer')
    expect(ipc).toContain('exportDesktopGnxferPackage')
    expect(ipc).toContain('importDesktopGnxferPackage')
    expect(ipc).toContain('stopActiveSession')
    expect(ipc).not.toContain('console.log')

    const mainTs = readFileSync(join(ROOT, 'electron/main.ts'), 'utf8')
    expect(mainTs.split(/\r?\n/).length).toBeLessThanOrEqual(350)
    expect(mainTs).not.toContain('lan-transfer')
    const ipcIndex = readFileSync(join(ROOT, 'electron/ipc/index.ts'), 'utf8')
    expect(ipcIndex).toContain("import { registerLanTransferIpc } from './lan-transfer-ipc'")
    expect(ipcIndex).toContain('registerLanTransferIpc(ctx)')

    const preload = readFileSync(join(ROOT, 'electron/preload.ts'), 'utf8')
    expect(preload).toContain('lanTransfer: {')
    expect(preload).toContain("ipcRenderer.invoke('lan-transfer:start-session')")
    expect(preload).toContain("ipcRenderer.invoke('lan-transfer:stop-session')")
    expect(preload).toContain("ipcRenderer.invoke('lan-transfer:status')")
    expect(preload).toContain("ipcRenderer.invoke('lan-transfer:export-gnxfer', input)")
    expect(preload).toContain("ipcRenderer.invoke('lan-transfer:import-gnxfer', input)")
    expect(preload).toContain('satisfies LanTransferBridge')

    const contracts = readFileSync(join(ROOT, 'src/contracts/lan-transfer.ts'), 'utf8')
    for (const method of ['startSession', 'stopSession', 'status', 'exportGnxfer', 'importGnxfer']) {
      expect(contracts).toContain(method)
    }
    const platform = readFileSync(join(ROOT, 'src/platform/index.ts'), 'utf8')
    expect(platform).toContain('getDesktopLanTransferBridge')
    expect(platform).toContain('glassNewsDesktop?.lanTransfer')

    const card = readFileSync(join(ROOT, 'src/components/settings/sections/LanMobileTransferCard.tsx'), 'utf8')
    expect(card.split(/\r?\n/).length).toBeLessThanOrEqual(400)
    expect(card).toContain('getDesktopLanTransferBridge')
    expect(card).toContain('data-lan-transfer-card')
    expect(card).toContain('session.qrSvg')
    expect(card).toContain('exportGnxfer')
    expect(card).toContain('importGnxfer')
    expect(card).toContain('downloadPackageText')
    expect(card).not.toContain('localStorage')
    expect(card).not.toContain('sessionStorage')
    expect(card).toContain('includeCredentials')
  })
})
